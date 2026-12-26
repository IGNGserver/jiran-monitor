'use strict';

const { watchUploadDigest } = require('./syncPayload');
const {
  createSyncUploadScheduler,
  normalizeSyncUploadIntervalMs
} = require('./syncUploadScheduler');

const DEFAULT_WATCH_HEARTBEAT_MAX_AGE_MS = 4 * 60 * 1000;

function withSyncUploadMetadata(summary, intervalMs) {
  if (!summary || typeof summary !== 'object') return summary;
  return {
    ...summary,
    syncUploadIntervalMs: normalizeSyncUploadIntervalMs(intervalMs)
  };
}

function isWatchMeta(meta) {
  const reason = typeof meta?.reason === 'string' ? meta.reason : '';
  return (reason === 'watch' || reason.startsWith('watch:')) && meta?.source !== 'limits';
}

/**
 * Build the upload sink used by both the Electron client mode and the headless
 * agent. UI code may observe or reject a record in `beforeEnqueue`, but the
 * actual latest-wins, retry, timeout, and flush behaviour stays shared.
 */
function createSyncUploadSink(options = {}) {
  const intervalMs = normalizeSyncUploadIntervalMs(options.intervalMs);
  const watchIntervalMs = normalizeSyncUploadIntervalMs(options.watchIntervalMs, 0);
  const dedupeWatchUnchanged = options.dedupeWatchUnchanged === true;
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const heartbeatMaxAgeMs = Number.isFinite(Number(options.heartbeatMaxAgeMs)) && Number(options.heartbeatMaxAgeMs) > 0
    ? Number(options.heartbeatMaxAgeMs)
    : DEFAULT_WATCH_HEARTBEAT_MAX_AGE_MS;
  const rawUpload = typeof options.upload === 'function' ? options.upload : async () => {};

  let lastDeliveredDigest = null;
  // A changed watch record can be compared at enqueue and later acknowledged.
  // Reuse that digest without retaining the summary after the scheduler drops it.
  const compared = new WeakMap();
  let lastDeliveredAt = 0;

  async function trackedUpload(summary, context) {
    const result = await rawUpload(summary, context);
    const responseStatus = Number(result?.status ?? result?.response?.status);
    if (!Number.isInteger(responseStatus) || (responseStatus >= 200 && responseStatus < 300)) {
      if (dedupeWatchUnchanged && !context.signal?.aborted) {
        lastDeliveredDigest = compared.get(summary) || watchUploadDigest(summary);
        lastDeliveredAt = Number(now());
      }
    }
    return result;
  }

  const scheduler = createSyncUploadScheduler({
    ...options,
    intervalMs,
    watchIntervalMs,
    upload: trackedUpload
  });

  async function enqueue(summary, revision = null, meta = null) {
    const visibleSummary = withSyncUploadMetadata(summary, intervalMs);
    if (typeof options.beforeEnqueue === 'function') {
      const allowed = await options.beforeEnqueue(visibleSummary, revision, meta);
      if (allowed === false) {
        return { queued: false, skipped: true, reason: 'before_enqueue', revision };
      }
    }
    if (dedupeWatchUnchanged && isWatchMeta(meta) && lastDeliveredDigest !== null) {
      const diag = scheduler.getDiagnostics();
      const elapsed = Number(now()) - lastDeliveredAt;
      // A -> B (uploading) -> A must deliver the final A. A pending revision
      // alone cannot detect that race, especially for revision-less callers.
      if (diag.state === 'idle' && elapsed >= 0 && elapsed < heartbeatMaxAgeMs) {
        const digest = watchUploadDigest(visibleSummary);
        if (digest?.data === lastDeliveredDigest.data
          && (digest.history === undefined || digest.history === lastDeliveredDigest.history)) {
          return { queued: false, skipped: true, reason: 'unchanged_watch', revision };
        }
        if (digest) compared.set(visibleSummary, digest);
      }
    }
    return scheduler.enqueue(visibleSummary, revision, meta);
  }

  return {
    enqueue,
    flush: (flushOptions) => scheduler.flush(flushOptions),
    flushLatest: (flushOptions) => scheduler.flushLatest(flushOptions),
    retryNow: (retryOptions) => scheduler.retryNow(retryOptions),
    stop: () => scheduler.stop(),
    getDiagnostics: () => scheduler.getDiagnostics(),
    scheduler
  };
}

module.exports = {
  createSyncUploadSink,
  withSyncUploadMetadata
};
