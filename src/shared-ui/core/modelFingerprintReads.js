// Read lifetimes are shorter than the owner's session. Suspending a window
// cancels these GETs without invalidating an already submitted command.
export function createFingerprintReader(request, active) {
  const inflight = new Map();
  let generation = 0;

  function cancel(key) {
    const entry = inflight.get(key);
    if (!entry) return;
    inflight.delete(key);
    entry.controller.abort();
  }

  function cancelAll() {
    generation++;
    for (const key of inflight.keys()) cancel(key);
  }

  function get(key, path, { force = false } = {}) {
    const seen = inflight.get(key);
    if (seen && !force) return seen.promise;
    if (seen) {
      // A refresh after a write needs a read started after that write.
      // Concurrent refreshes join the same follow-up, even after a failure.
      return seen.promise.catch(() => {}).then(() => {
        if (seen.generation !== generation || seen.controller.signal.aborted || !active()) {
          throw Object.assign(new Error('Read cancelled'), { name: 'AbortError' });
        }
        return get(key, path);
      });
    }
    const controller = new AbortController();
    const entry = { controller, generation };
    inflight.set(key, entry);
    entry.promise = (async () => {
      try {
        const data = await request(path, { method: 'GET', signal: controller.signal });
        // Some transports still resolve a cancelled read. This also covers a
        // single retired detail while the rest of the page remains active.
        controller.signal.throwIfAborted();
        return data;
      } finally {
        if (inflight.get(key) === entry) inflight.delete(key);
      }
    })();
    return entry.promise;
  }

  return { get, cancel, cancelAll, pending: key => inflight.has(key), get generation() { return generation; } };
}

export const STATUS_INTERVAL_MS = 15_000;
export const FAST_RUN_POLL_MS = 2_000;
export const SLOW_RUN_POLL_MS = 5_000;
const FAST_RUN_WINDOW_MS = 30_000;
const MAX_BACKOFF_MS = 300_000;

// One timer for status and one for jobs. The progress endpoint has its own
// retry limit. Legacy detail reads back off independently per job.
export function createFingerprintPolling({ timers = globalThis, now, canPoll, pollStatus, pollRun, useProgress, pollProgress }) {
  let statusTimer = null;
  let runTimer = null;
  let runTimerAt = Infinity;
  let progressRead = null;
  const runs = new Map();
  const backoff = new Map();

  function noteFailure(key, info) {
    if (info.code === 'aborted') return;
    const failures = (backoff.get(key)?.failures || 0) + 1;
    const serverDelay = info.retryAfterSeconds > 0;
    const delay = serverDelay
      ? info.retryAfterSeconds * 1000
      : Math.min(MAX_BACKOFF_MS, 1000 * (2 ** Math.min(failures, 8)));
    backoff.set(key, { failures, until: now() + delay, serverDelay });
  }

  function delayFor(key, interval) {
    const entry = backoff.get(key);
    return entry ? Math.max(interval, entry.until - now()) : interval;
  }

  function clearStatus() {
    if (statusTimer !== null) timers.clearTimeout(statusTimer);
    statusTimer = null;
  }

  function scheduleStatus() {
    clearStatus();
    if (!canPoll()) return;
    statusTimer = timers.setTimeout(() => {
      statusTimer = null;
      void pollStatus();
    }, delayFor('status', STATUS_INTERVAL_MS));
  }

  function interval(poll) {
    return now() - poll.startedAt < FAST_RUN_WINDOW_MS ? FAST_RUN_POLL_MS : SLOW_RUN_POLL_MS;
  }

  function dueAt(poll) {
    const shared = useProgress(poll.id, runs.size);
    if (shared && progressRead) return Infinity;
    const key = shared ? 'progress' : 'runDetail:' + poll.id;
    return Math.max(poll.nextAt, backoff.get(key)?.until || 0);
  }

  function scheduleRuns() {
    let next = Infinity;
    if (canPoll()) {
      for (const poll of runs.values()) next = Math.min(next, dueAt(poll));
    }
    if (next === runTimerAt) return;
    if (runTimer !== null) timers.clearTimeout(runTimer);
    runTimer = null;
    runTimerAt = next;
    if (Number.isFinite(next)) runTimer = timers.setTimeout(tick, Math.max(0, next - now()));
  }

  async function readRuns(group, shared) {
    for (const poll of group) poll.nextAt = Infinity;
    const current = poll => runs.get(poll.id) === poll;
    try {
      if (shared) {
        // Jobs added or reopened during this request must never be declared
        // finished based on a snapshot that predates them.
        progressRead = group;
        await pollProgress(() => group.filter(current).map(poll => poll.id));
      } else {
        await pollRun(group[0].id);
      }
    } finally {
      if (progressRead === group) progressRead = null;
      for (const poll of group) {
        if (current(poll)) poll.nextAt = now() + interval(poll);
      }
      scheduleRuns();
    }
  }

  function tick() {
    runTimer = null;
    runTimerAt = Infinity;
    if (!canPoll()) return;
    const at = now();
    const batch = [];
    for (const poll of runs.values()) {
      if (useProgress(poll.id, runs.size)) {
        if (Number.isFinite(poll.nextAt)) batch.push(poll);
      } else if (dueAt(poll) <= at) {
        void readRuns([poll], false);
      }
    }
    // A single snapshot covers all jobs, even if their deadlines differ by a few ms.
    if (batch.some(poll => dueAt(poll) <= at)) void readRuns(batch, true);
    scheduleRuns();
  }

  function watchRun(runId, { fresh = false } = {}) {
    const previous = runs.get(runId);
    if (!runId || !canPoll() || (previous && !fresh)) return;
    const poll = { id: runId, startedAt: previous?.startedAt ?? now(), nextAt: now() };
    if (fresh) poll.nextAt += interval(poll);
    runs.set(runId, poll);
    scheduleRuns();
  }

  function stopRun(runId) {
    if (!runs.delete(runId)) return false;
    backoff.delete('runDetail:' + runId);
    scheduleRuns();
    return true;
  }

  function pause() {
    clearStatus();
    progressRead = null;
    runs.clear();
    scheduleRuns();
  }

  function reset() {
    pause();
    backoff.clear();
  }

  return {
    pause, reset, scheduleStatus, watchRun, stopRun, noteFailure,
    noteSuccess: key => backoff.delete(key),
    canRetry: (key, { manual = false } = {}) => (manual && !backoff.get(key)?.serverDelay) || delayFor(key, 0) === 0
  };
}
