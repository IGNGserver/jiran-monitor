'use strict';

const { stableSyncFailureCode } = require('./syncConnection');

// Read the active runtime and transport at each stage. A settings change can
// replace either while an earlier stage is awaiting an upload or refresh.
function createSyncRecovery({
  state, net, syncHealth, recoveryTimeoutMs, requestTimeoutMs,
  isExternalAgentActive, runManualDeviceRefresh, startStatsStream,
  fetchHubStatsSnapshot, sendPush, publishSyncHealth
}) {
  let syncRecoveryPromise = null;
  let syncRecoveryForceStreamRequested = false;
  let syncNetworkPollTimer = null;
  let lastNetworkOnline = null;

  function boundedSyncTask(task, timeoutMs = recoveryTimeoutMs) {
    const deadline = Math.max(1, Number(timeoutMs) || recoveryTimeoutMs);
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, timedOut: true, code: 'recovery_timeout' }), deadline);
      timer.unref?.();
    });
    const work = Promise.resolve().then(task);
    work.catch(() => {});
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }

  async function recoverNow(options = {}) {
    if (options?.forceStream === true) syncRecoveryForceStreamRequested = true;
    if (syncRecoveryPromise) return syncRecoveryPromise;
    syncRecoveryPromise = (async () => {
      const recoveryDeadline = Date.now() + recoveryTimeoutMs;
      const remaining = () => Math.max(1, recoveryDeadline - Date.now());
      const result = {
        collection: { ok: false, code: 'not_started' },
        upload: { ok: false, code: 'not_started' },
        rest: { ok: false, code: 'not_started' },
        stream: { ok: false, code: 'not_started' }
      };
      const takeStreamReconnectRequest = () => {
        const forceStream = syncRecoveryForceStreamRequested;
        syncRecoveryForceStreamRequested = false;
        return state.mode === 'sync'
          && state.settings?.hubMode === 'client'
          && (forceStream || !state.streamConnected);
      };
      const startRecoveryStream = () => startStatsStream({ resetBackoff: true }).catch((error) => {
        console.log(`[stream] recovery failed (${stableSyncFailureCode(error)}): ${error.message}`);
        return { ok: false, code: stableSyncFailureCode(error) };
      });
      let streamStartPromise = takeStreamReconnectRequest()
        ? startRecoveryStream()
        : null;

      const canRefreshRuntime = state.mode === 'local' || !isExternalAgentActive();
      if (state.deviceRuntimeHandle && canRefreshRuntime) {
        try {
          const collection = await boundedSyncTask(
            () => runManualDeviceRefresh(state.deviceRuntimeHandle, {
              forceHistory: true,
            }),
            remaining()
          );
          result.collection = collection?.timedOut
            ? collection
            : { ok: true, ...(collection && typeof collection === 'object' ? collection : {}) };
        } catch (error) {
          result.collection = { ok: false, code: stableSyncFailureCode(error, 'collection_failed') };
        }
      } else if (isExternalAgentActive()) {
        result.collection = { ok: false, code: 'external_agent_active' };
      } else {
        result.collection = { ok: false, code: 'collector_unavailable' };
      }

      if (state.syncUploadSchedulerHandle) {
        try {
          result.upload = await boundedSyncTask(
            () => state.syncUploadSchedulerHandle.retryNow({ abortActive: true, timeoutMs: Math.min(requestTimeoutMs, remaining()) }),
            remaining()
          );
        } catch (error) {
          result.upload = { ok: false, code: stableSyncFailureCode(error, 'upload_failed'), status: error?.status || null };
        }
      } else if (state.mode === 'local') {
        result.upload = { ok: true, code: 'not_applicable' };
      } else {
        result.upload = { ok: false, code: 'upload_scheduler_unavailable' };
      }

      if (state.mode === 'sync' && state.settings?.hubMode === 'client') {
        try {
          const stats = await boundedSyncTask(() => fetchHubStatsSnapshot(), Math.min(requestTimeoutMs, remaining()));
          if (stats?.timedOut) result.rest = stats;
          else {
            result.rest = { ok: true };
            sendPush({ event: 'stats', data: { type: 'stats', reason: 'recovery-rest', transport: 'rest', mode: state.mode, stats, at: new Date().toISOString() } });
          }
        } catch (error) {
          result.rest = { ok: false, code: stableSyncFailureCode(error, 'hub_read_failed'), status: error?.status || null };
        }

        // startStatsStream owns the long-lived reader. Do not await its EOF here;
        // only wait for the bounded connection attempt to publish its status.
        if (!streamStartPromise && takeStreamReconnectRequest()) {
          streamStartPromise = startRecoveryStream();
        }
        void streamStartPromise;
        while (!state.streamConnected && Date.now() < recoveryDeadline) {
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
        result.stream = state.streamConnected
          ? { ok: true, connected: true }
          : { ok: false, code: syncHealth.stream.failureCode || 'stream_offline', timedOut: true };
      } else {
        result.rest = { ok: true, code: 'not_applicable' };
        result.stream = { ok: true, code: 'not_applicable', connected: state.streamConnected };
      }
      result.ok = ['collection', 'upload', 'rest', 'stream'].every((channel) => result[channel]?.ok === true);
      publishSyncHealth();
      return result;
    })().finally(() => {
      syncRecoveryPromise = null;
    });
    return syncRecoveryPromise;
  }

  function checkSyncNetworkRecovery() {
    if (state.settings?.hubMode !== 'client' || state.mode !== 'sync' || typeof net?.isOnline !== 'function') return;
    let online;
    try { online = Boolean(net.isOnline()); } catch (_) { return; }
    if (lastNetworkOnline === false && online === true) {
      void recoverNow({ forceStream: true }).catch((error) => console.log(`[sync] network recovery failed: ${error.message}`));
    }
    lastNetworkOnline = online;
  }

  function startSyncNetworkMonitor() {
    if (syncNetworkPollTimer || typeof net?.isOnline !== 'function') return;
    try { lastNetworkOnline = Boolean(net.isOnline()); } catch (_) { lastNetworkOnline = null; }
    syncNetworkPollTimer = setInterval(checkSyncNetworkRecovery, 15 * 1000);
    syncNetworkPollTimer.unref?.();
  }

  function stopSyncNetworkMonitor() {
    if (syncNetworkPollTimer) clearInterval(syncNetworkPollTimer);
    syncNetworkPollTimer = null;
    lastNetworkOnline = null;
  }

  return { recoverNow, startSyncNetworkMonitor, stopSyncNetworkMonitor };
}

module.exports = { createSyncRecovery };
