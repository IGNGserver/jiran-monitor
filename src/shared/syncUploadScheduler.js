'use strict';

const { carryUsageHistory } = require('./syncHistory');
const { normalizeSyncUploadIntervalMs } = require('./syncUploadInterval');
const { parseRetryAfterHeader } = require('./limitsRetryPolicy');

const DEFAULT_RETRY_BASE_MS = 1000;
const DEFAULT_RETRY_MAX_MS = 30 * 1000;
// The Hub rate limit has a 60 s window. Permit a longer server-directed
// pause than the network backoff, but bound a bad proxy hint or clock skew.
const MAX_UPLOAD_RETRY_AFTER_MS = 5 * 60 * 1000;
const DEFAULT_FLUSH_TIMEOUT_MS = 15 * 1000;
// A response that is neither retryable nor a configuration error (e.g. a 413 from
// an older Hub with a smaller body cap, or a 403 injected by a proxy) used to stop
// uploading for good: `failureCode` only clears on success and the terminal path
// armed no timer, so a long-running agent silently stopped reporting until the
// process was restarted. Re-attempt at a slow fixed cadence instead; a genuinely
// wrong configuration (`NON_RETRYABLE_UPLOAD_CODES`) still retries nothing.
const DEFAULT_TERMINAL_RETRY_MS = 15 * 60 * 1000;
const NON_RETRYABLE_UPLOAD_CODES = new Set([
  'hub_not_configured',
  'hub_transport_unavailable',
  'insecure_hub_transport'
]);

function positiveMs(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function statusOf(error) {
  const status = error?.status ?? error?.statusCode ?? error?.response?.status;
  const parsed = Number(status);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function retryAfterMsOf(error, now) {
  const direct = Number(error?.retryAfterMs);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const header = error?.headers?.get?.('retry-after')
    ?? error?.response?.headers?.get?.('retry-after')
    ?? error?.headers?.['retry-after']
    ?? error?.response?.headers?.['retry-after'];
  return parseRetryAfterHeader(header, now);
}

function uploadResponseError(response, message, now = Date.now()) {
  const error = new Error(message);
  error.status = Number(response.status);
  // Only pass the retry hint to the scheduler. It never needs the body,
  // cookies or any other response headers.
  const delay = retryAfterMsOf(response, now);
  if (delay > 0) error.retryAfterMs = Math.min(MAX_UPLOAD_RETRY_AFTER_MS, delay);
  return error;
}

function isRetryableUploadFailure(error) {
  const code = String(error?.code || error?.cause?.code || '').trim().toLowerCase();
  if (NON_RETRYABLE_UPLOAD_CODES.has(code)) return false;
  const status = statusOf(error);
  if (status === null) return true; // DNS/refused/timeout/transport errors.
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function failureCodeOf(error, status) {
  if (status !== null) {
    if (status === 401) return 'unauthorized';
    if (status === 403) return 'forbidden';
    if (status === 408) return 'request_timeout';
    if (status === 425) return 'too_early';
    if (status === 429) return 'rate_limited';
    if (status >= 500) return 'hub_server_error';
    if (status >= 400) return 'hub_client_error';
  }
  const code = String(error?.code || '').trim().toLowerCase();
  if (code === 'aborted' || code === 'abort_err' || code === 'aborterror') return 'aborted';
  if (code === 'request_timeout' || code === 'etimedout' || code === 'timeout') return 'request_timeout';
  return code.replace(/[^a-z0-9_-]/g, '_').slice(0, 64) || 'upload_failed';
}

function fullJitterDelay(attempt, {
  baseMs = DEFAULT_RETRY_BASE_MS,
  maxMs = DEFAULT_RETRY_MAX_MS,
  random = Math.random,
  retryAfterMs = null
} = {}) {
  const safeAttempt = Math.max(1, Math.floor(Number(attempt) || 1));
  const exponential = Math.min(maxMs, baseMs * (2 ** (safeAttempt - 1)));
  const jittered = Math.floor(Math.max(0, Math.min(1, Number(random()) || 0)) * exponential);
  return Math.max(jittered, Math.min(MAX_UPLOAD_RETRY_AFTER_MS, Math.max(0, Number(retryAfterMs) || 0)));
}

function isWatchReason(meta) {
  const reason = typeof meta?.reason === 'string' ? meta.reason : '';
  return reason === 'watch' || reason.startsWith('watch:');
}

// The scheduler owns only one latest snapshot. A failed snapshot stays pending
// until a later snapshot replaces it, a bounded flush delivers it, or the
// scheduler is stopped. This is deliberately independent from file-watch events:
// an upload failure must recover even when no new usage event arrives.
function createSyncUploadScheduler(options = {}) {
  const intervalMs = normalizeSyncUploadIntervalMs(options.intervalMs);
  const watchIntervalMs = normalizeSyncUploadIntervalMs(options.watchIntervalMs, 0);
  const now = options.now || Date.now;
  const setTimer = options.setTimer || options.setTimeout || setTimeout;
  const clearTimer = options.clearTimer || options.clearTimeout || clearTimeout;
  const upload = options.upload;
  if (typeof upload !== 'function') throw new TypeError('upload must be a function');
  const random = options.random || Math.random;
  const retryBaseMs = positiveMs(options.retryBaseMs, DEFAULT_RETRY_BASE_MS);
  const retryMaxMs = Math.max(retryBaseMs, positiveMs(options.retryMaxMs, DEFAULT_RETRY_MAX_MS));
  const flushTimeoutMs = positiveMs(options.flushTimeoutMs, DEFAULT_FLUSH_TIMEOUT_MS);
  const terminalRetryMs = positiveMs(options.terminalRetryMs, DEFAULT_TERMINAL_RETRY_MS);

  let stopped = false;
  let generation = 1;
  let sequence = 0;
  let pending = null;
  let active = null;
  let timer = null;
  // Why the pending timer exists. A failure backoff or a slow terminal retry must
  // survive an arriving snapshot (otherwise a steady stream of updates would keep
  // pushing the retry back, or clear it entirely); a plain interval wait may be
  // reset so new data goes out promptly.
  let timerReason = null;
  let lastUploadAt = null;
  let lastAttemptAt = null;
  let lastSuccessAt = null;
  let failureCode = null;
  let failureStatus = null;
  let consecutiveFailures = 0;
  let retryAttempt = 0;
  let nextRetryAt = null;
  let failureRetryable = false;
  let state = 'idle';

  function emitError(error) {
    try { options.onError?.(error); } catch (_) {}
  }

  function clearScheduledTimer() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    timerReason = null;
    nextRetryAt = null;
  }

  function updateState() {
    if (stopped) state = 'stopped';
    else if (active) state = 'uploading';
    else if (timer !== null) state = 'waiting';
    else if (failureCode) state = failureRetryable ? 'backoff' : 'failed';
    else state = 'idle';
  }

  function diagnostics() {
    const at = Number(now());
    return {
      state,
      lastAttemptAt,
      lastSuccessAt,
      failureCode,
      status: failureStatus,
      consecutiveFailures,
      nextRetryAt,
      pendingRevision: pending?.revision ?? null,
      inFlightAgeMs: active ? Math.max(0, at - active.startedAt) : 0
    };
  }

  function schedule(delayMs, reason = 'retry') {
    if (stopped || !pending) return;
    clearScheduledTimer();
    const delay = Math.max(0, Number(delayMs) || 0);
    nextRetryAt = new Date(Number(now()) + delay).toISOString();
    timerReason = reason;
    timer = setTimer(() => {
      timer = null;
      timerReason = null;
      nextRetryAt = null;
      if (stopped || !pending || active) {
        updateState();
        return;
      }
      void startUpload(pending, reason).catch(() => {});
    }, delay);
    timer?.unref?.();
    updateState();
  }

  function effectiveIntervalMs(isWatch = false) {
    return isWatch ? Math.max(intervalMs, watchIntervalMs) : intervalMs;
  }

  function shouldThrottle(isWatch = false) {
    const cadence = effectiveIntervalMs(isWatch);
    return cadence > 0 && lastUploadAt !== null && Number(now()) - lastUploadAt < cadence;
  }

  function replacePending(summary, revision = null, meta = null) {
    const isWatch = isWatchReason(meta);
    pending = {
      summary: carryUsageHistory(pending?.summary, summary),
      revision: revision ?? ++sequence,
      meta: meta && typeof meta === 'object' ? meta : null,
      isWatch,
      // A newer watch may replace the data for an explicit refresh or a
      // retry, but must never cancel that delivery.
      canSkip: isWatch && meta?.source !== 'limits' && pending?.canSkip !== false
    };
    return pending;
  }

  function retainForRetry(item) {
    if (!pending) pending = item;
    else pending.summary = carryUsageHistory(item.summary, pending.summary);
    pending.canSkip = false;
  }

  function skipUnchanged(item) {
    if (!item.canSkip || !options.shouldSkipWatch?.(item.summary)) return false;
    pending = null;
    updateState();
    return true;
  }

  function retryDelayFor(error) {
    retryAttempt += 1;
    return fullJitterDelay(retryAttempt, {
      baseMs: retryBaseMs,
      maxMs: retryMaxMs,
      random,
      retryAfterMs: retryAfterMsOf(error, Number(now()))
    });
  }

  async function startUpload(item, reason = 'enqueue') {
    if (stopped || active || !item) return { skipped: true, reason: stopped ? 'stopped' : 'active' };
    if (pending !== item) return { skipped: true, reason: 'superseded' };
    clearScheduledTimer();
    // Compare the final coalesced value with the most recent successful
    // upload. A skipped POST must not advance the heartbeat or diagnostics.
    if (skipUnchanged(item)) {
      return { queued: false, skipped: true, reason: 'unchanged_watch', revision: item.revision };
    }
    pending = null;
    const controller = new AbortController();
    const startedAt = Number(now());
    const currentGeneration = generation;
    const attemptAt = new Date(startedAt).toISOString();
    lastAttemptAt = attemptAt;
    active = {
      item,
      controller,
      startedAt,
      generation: currentGeneration,
      promise: null
    };
    updateState();
    let attempt;
    try {
      // Invoke the uploader synchronously after reserving the active slot. This
      // keeps a zero-delay retry observable in the same turn while Promise.resolve
      // still normalizes synchronous return values and throws.
      attempt = Promise.resolve(upload(item.summary, {
        signal: controller.signal,
        revision: item.revision,
        reason,
        attempt: retryAttempt + 1,
        meta: item.meta
      }));
    } catch (error) {
      attempt = Promise.reject(error);
    }
    active.promise = attempt;
    try {
      const result = await attempt;
      if (stopped || currentGeneration !== generation || controller.signal.aborted) {
        if (active?.item === item) active = null;
        // An uploader may resolve after an abort instead of rejecting it (some
        // fetch-compatible adapters do exactly that). Treat that outcome like
        // the abort path below: clear the active slot and retain the item for a
        // bounded manual retry when this generation is still alive.
        if (!stopped && currentGeneration === generation) retainForRetry(item);
        updateState();
        return { ok: false, superseded: true, result };
      }
      // A custom uploader may return a Response rather than throw. Treat a
      // non-2xx response exactly like postToHub's normal error path.
      const responseStatus = Number(result?.status ?? result?.response?.status);
      if (Number.isInteger(responseStatus) && (responseStatus < 200 || responseStatus >= 300)) {
        throw uploadResponseError(result?.status != null ? result : result.response,
          `upload returned ${responseStatus}`, Number(now()));
      }
      lastUploadAt = Number(now());
      lastSuccessAt = new Date(lastUploadAt).toISOString();
      failureCode = null;
      failureStatus = null;
      consecutiveFailures = 0;
      retryAttempt = 0;
      failureRetryable = false;
      if (active?.item === item) active = null;
      updateState();
      if (pending) {
        const cadence = effectiveIntervalMs(pending.isWatch);
        if (cadence === 0 || !shouldThrottle(pending.isWatch)) void startUpload(pending, 'trailing').catch(() => {});
        else schedule(cadence - (Number(now()) - lastUploadAt), 'trailing');
      }
      return { ok: true, delivered: true, revision: item.revision, result };
    } catch (error) {
      const superseded = stopped || currentGeneration !== generation || controller.signal.aborted;
      if (active?.item === item) active = null;
      if (superseded) {
        // Manual recovery may abort a half-open request without changing the
        // scheduler generation. Keep the item available so retryNow() can
        // immediately issue a bounded replacement attempt. A stopped or
        // superseded generation must still discard its private snapshot.
        if (!stopped && currentGeneration === generation) retainForRetry(item);
        updateState();
        return { ok: false, superseded: true, error };
      }
      const status = statusOf(error);
      failureStatus = status;
      failureCode = failureCodeOf(error, status);
      failureRetryable = isRetryableUploadFailure(error);
      consecutiveFailures += 1;
      const hadNewerPending = Boolean(pending);
      retainForRetry(item);
      if (failureRetryable) {
        const delay = retryDelayFor(error);
        // A newer snapshot replaces the pending payload, but never cancels the
        // transport backoff. Otherwise a stream of usage updates can turn one
        // 503/network outage into an unbounded burst of POSTs. Retry-After is
        // already folded into `delay` as a floor; manual retryNow() is the
        // explicit escape hatch for an operator who wants to bypass it.
        schedule(delay, hadNewerPending ? 'retry-latest' : 'retry');
      } else if (!NON_RETRYABLE_UPLOAD_CODES.has(failureCode)) {
        // Neither quickly retryable nor a configuration error (a 413 from an older
        // Hub, a proxy's 403): keep a slow cadence so the uploader cannot wedge
        // until the process is restarted. Scheduled here rather than at enqueue
        // time so the timer is armed even when the failure surfaces before any
        // later snapshot arrives.
        schedule(terminalRetryMs, 'terminal-retry');
      } else {
        clearScheduledTimer();
        updateState();
      }
      emitError(error);
      throw error;
    }
  }

  function enqueue(summary, revision = null, meta = null) {
    if (stopped) return Promise.reject(Object.assign(new Error('upload scheduler stopped'), { code: 'scheduler_stopped' }));
    if (!summary || typeof summary !== 'object') return Promise.reject(new TypeError('summary must be an object'));
    const hadPending = pending !== null;
    const item = replacePending(summary, revision, meta);
    // New data is an explicit supersession boundary, but it must not turn a
    // retryable transport failure into a rapid retry loop. Replace the pending
    // payload while preserving the existing backoff; manual retry/flush remains
    // available when an operator wants to attempt delivery immediately.
    // Preserve a failure-driven schedule (transport backoff or the slow terminal
    // retry) so arriving data cannot postpone or cancel recovery. An interval wait
    // is resettable: a fresh snapshot should go out on its own cadence.
    const preserveScheduledRetry = timer !== null && timerReason !== 'interval' && timerReason !== 'trailing';
    if (timer !== null && !preserveScheduledRetry) clearScheduledTimer();
    if (active) {
      updateState();
      return Promise.resolve({ queued: true, revision: item.revision });
    }
    if (preserveScheduledRetry) {
      updateState();
      return Promise.resolve({ queued: true, revision: item.revision });
    }
    const canStartAutomatically = failureCode === null || failureRetryable;
    if (!canStartAutomatically) {
      // The failure path already armed the slow retry (or nothing, for a
      // configuration error). Re-arming here would push the cadence back on every
      // arriving snapshot, so leave the existing schedule in place.
      updateState();
      return Promise.resolve({ queued: true, revision: item.revision });
    }
    if (canStartAutomatically && (lastUploadAt === null || !shouldThrottle(item.isWatch) || failureRetryable)) {
      return startUpload(item, 'enqueue');
    }
    // An idle duplicate should not leave a timer behind. During an actual
    // burst defer further comparisons until dispatch of the winning item.
    if (!hadPending && skipUnchanged(item)) {
      return Promise.resolve({ queued: false, skipped: true, reason: 'unchanged_watch', revision });
    }
    const cadence = effectiveIntervalMs(item.isWatch);
    schedule(cadence - (Number(now()) - lastUploadAt), 'interval');
    return Promise.resolve({ queued: true, revision: item.revision });
  }

  async function waitForActive(timeoutMs) {
    const current = active;
    if (!current) return { ok: true, active: false };
    const deadline = positiveMs(timeoutMs, flushTimeoutMs);
    let timeout;
    const timedOut = new Promise((resolve) => {
      timeout = setTimer(() => resolve({ ok: false, timedOut: true }), deadline);
    });
    try {
      const result = await Promise.race([
        current.promise.then((value) => ({ ok: true, result: value }), (error) => ({ ok: false, error })),
        timedOut
      ]);
      if (result?.timedOut && active === current) {
        try { current.controller.abort(new Error('flush timeout')); } catch (_) {}
        return result;
      }
      return result;
    } finally {
      clearTimer(timeout);
    }
  }

  async function flushLatest(options = {}) {
    if (stopped) return { ok: false, code: 'scheduler_stopped', diagnostics: diagnostics() };
    clearScheduledTimer();
    const activeResult = await waitForActive(options.timeoutMs);
    if (activeResult?.timedOut) {
      updateState();
      return { ok: false, code: 'flush_timeout', ...activeResult, diagnostics: diagnostics() };
    }
    if (pending && !active) {
      try {
        await startUpload(pending, 'flush');
      } catch (_) {
        return { ok: false, code: failureCode || 'upload_failed', status: failureStatus, diagnostics: diagnostics() };
      }
    }
    return {
      ok: !pending && !active && failureCode === null,
      delivered: !pending && !active && lastSuccessAt !== null,
      lastSuccessAt,
      diagnostics: diagnostics()
    };
  }

  async function retryNow(options = {}) {
    clearScheduledTimer();
    if (active && options.abortActive === true) {
      try { active.controller.abort(new Error('manual retry')); } catch (_) {}
    }
    return flushLatest(options);
  }

  function flush() {
    return flushLatest({ timeoutMs: options.flushTimeoutMs });
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    generation += 1;
    clearScheduledTimer();
    if (active) {
      try { active.controller.abort(new Error('scheduler stopped')); } catch (_) {}
    }
    pending = null;
    active = null;
    updateState();
  }

  return {
    enqueue,
    flush,
    flushLatest,
    retryNow,
    stop,
    getDiagnostics: diagnostics
  };
}

module.exports = {
  DEFAULT_RETRY_BASE_MS,
  DEFAULT_RETRY_MAX_MS,
  createSyncUploadScheduler,
  fullJitterDelay,
  isRetryableUploadFailure,
  uploadResponseError,
  normalizeSyncUploadIntervalMs
};
