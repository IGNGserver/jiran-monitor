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
        return await request(path, { method: 'GET', signal: controller.signal });
      } finally {
        if (inflight.get(key) === entry) inflight.delete(key);
      }
    })();
    return entry.promise;
  }

  return { get, cancel, cancelAll, get generation() { return generation; } };
}

export const STATUS_INTERVAL_MS = 15_000;
export const FAST_RUN_POLL_MS = 2_000;
export const SLOW_RUN_POLL_MS = 5_000;
const FAST_RUN_WINDOW_MS = 30_000;
const MAX_BACKOFF_MS = 300_000;

// The status feed and each active run have separate clocks and retry limits.
// A new timer starts only after the previous read settles.
export function createFingerprintPolling({ timers = globalThis, now, canPoll, pollStatus, pollRun }) {
  let statusTimer = null;
  const runs = new Map();
  const backoff = new Map();

  function noteFailure(key, info) {
    if (info.code === 'aborted') return;
    const failures = (backoff.get(key)?.failures || 0) + 1;
    const delay = info.retryAfterSeconds > 0
      ? info.retryAfterSeconds * 1000
      : Math.min(MAX_BACKOFF_MS, 1000 * (2 ** Math.min(failures, 8)));
    backoff.set(key, { failures, until: now() + delay });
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

  function watchRun(runId) {
    if (!runId || !canPoll() || runs.has(runId)) return;
    const poll = { startedAt: now(), timer: null };
    runs.set(runId, poll);
    async function tick() {
      poll.timer = null;
      if (!canPoll() || runs.get(runId) !== poll) return;
      await pollRun(runId);
      // The response can finish the run, or the owner may have left and
      // returned to this run while a cancelled transport was settling.
      if (!canPoll() || runs.get(runId) !== poll) return;
      const interval = now() - poll.startedAt < FAST_RUN_WINDOW_MS ? FAST_RUN_POLL_MS : SLOW_RUN_POLL_MS;
      poll.timer = timers.setTimeout(tick, delayFor('runDetail:' + runId, interval));
    }
    poll.timer = timers.setTimeout(tick, 0);
  }

  function stopRun(runId) {
    const poll = runs.get(runId);
    if (!poll) return false;
    if (poll.timer !== null) timers.clearTimeout(poll.timer);
    return runs.delete(runId);
  }

  function pause() {
    clearStatus();
    for (const runId of runs.keys()) stopRun(runId);
  }

  function reset() {
    pause();
    backoff.clear();
  }

  return {
    pause, reset, scheduleStatus, watchRun, stopRun, noteFailure,
    noteSuccess: key => backoff.delete(key),
    canRetry: key => delayFor(key, 0) === 0
  };
}
