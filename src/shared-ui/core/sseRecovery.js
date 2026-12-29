const MAX_RETRY_MS = 30_000;
const MAX_SERVER_WAIT_MS = 5 * 60_000;
const STABLE_MS = 10_000;
const POLL_MS = 60_000;

function serverWait(value, now) {
  const text = String(value ?? '').trim();
  if (!text) return 0;
  const ms = /^\d+(\.\d+)?$/.test(text) ? Number(text) * 1000 : Date.parse(text) - now;
  return Math.max(0, Math.min(MAX_SERVER_WAIT_MS, ms || 0));
}

// One owner per stream, across socket attempts. A proxy may accept the
// handshake, send headers or even one snapshot, and immediately disconnect.
// Report a useful frame as live immediately, but forgive earlier failures
// only after a sustained connection.
export function createSseRecovery({ poll, firstPollMs = POLL_MS, now = Date.now, random = Math.random } = {}) {
  let failures = 0;
  let liveSince = null;
  let resumeAt = 0;
  let pending = null;

  function cancelPoll() {
    const job = pending;
    pending = null;
    if (!job) return;
    clearTimeout(job.timer);
    job.controller.abort();
  }

  function schedulePoll(delay = firstPollMs) {
    if (pending || !poll) return;
    const job = { controller: new AbortController() };
    pending = job;
    const isCurrent = () => pending === job;
    const run = async () => {
      if (!isCurrent()) return;
      const remaining = resumeAt - now();
      if (remaining > 0) {
        pending = null;
        schedulePoll(remaining);
        return;
      }
      try {
        await poll({ signal: job.controller.signal, isCurrent });
      } catch {
        // The stream owns connection diagnostics. Never retry a failed
        // fallback read faster than the normal polling cadence.
      } finally {
        if (isCurrent()) {
          pending = null;
          schedulePoll(POLL_MS);
        }
      }
    };
    job.timer = setTimeout(run, Math.max(delay, resumeAt - now()));
    job.timer.unref?.();
  }

  function disconnected({ status, retryAfter } = {}) {
    const at = now();
    if (liveSince !== null && at - liveSince >= STABLE_MS) failures = 0;
    liveSince = null;
    failures++;
    const ceiling = Math.min(MAX_RETRY_MS, 1200 * 2 ** Math.min(5, failures - 1));
    const jittered = Math.round(ceiling * (2 + random()) / 3);
    const denied = status === 401 || status === 403;
    const wait = Math.max(serverWait(retryAfter, at), denied ? MAX_RETRY_MS : 0);
    resumeAt = at + wait;
    if (denied) cancelPoll();
    else schedulePoll();
    return Math.max(jittered, wait);
  }

  function received() {
    liveSince ??= now();
    resumeAt = 0;
    cancelPoll();
  }

  function reset() {
    failures = 0;
    liveSince = null;
    resumeAt = 0;
    cancelPoll();
  }

  return {
    get attempt() { return liveSince === null ? failures : 0; },
    disconnected, received, reset, schedulePoll
  };
}
