'use strict';

const { stableSyncFailureCode } = require('./syncConnection');

// Read the active runtime and transport at each stage. A settings change can
// replace either while an earlier stage is awaiting an upload or refresh.
function createSyncRecovery({
  state, net, syncHealth, recoveryTimeoutMs, requestTimeoutMs,
  isExternalAgentActive, runManualDeviceRefresh, startStatsStream,
  fetchHubStatsSnapshot, sendPush, publishSyncHealth
}) {
  let activeRecovery = null;
  let syncNetworkPollTimer = null;
  let lastNetworkOnline = null;

  function boundedSyncTask(task, timeoutMs, isCurrent) {
    const deadline = Math.max(1, Number(timeoutMs) || recoveryTimeoutMs);
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, timedOut: true, code: 'recovery_timeout' }), deadline);
      timer.unref?.();
    });
    // The mode can change between scheduling a microtask and invoking it.
    const work = Promise.resolve().then(() => isCurrent() ? task() : { ok: false, code: 'aborted' });
    work.catch(() => {});
    return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
  }

  function recoverNow(options = {}) {
    const generation = state.modeGeneration;
    if (activeRecovery && activeRecovery.generation === generation) {
      if (options?.forceStream === true) activeRecovery.forceStream = true;
      return activeRecovery.promise;
    }
    const attempt = { generation, forceStream: options?.forceStream === true };
    activeRecovery = attempt;
    attempt.promise = runRecovery(attempt).finally(() => {
      if (activeRecovery === attempt) activeRecovery = null;
    });
    return attempt.promise;
  }

  async function runRecovery(attempt) {
    const isCurrent = () => activeRecovery === attempt && attempt.generation === state.modeGeneration;
    const isClient = () => isCurrent() && state.mode === 'sync' && state.settings?.hubMode === 'client';
    const recoveryDeadline = Date.now() + recoveryTimeoutMs;
    const remaining = () => Math.max(1, recoveryDeadline - Date.now());
    const result = {
      collection: { ok: false, code: 'not_started' },
      upload: { ok: false, code: 'not_started' },
      rest: { ok: false, code: 'not_started' },
      stream: { ok: false, code: 'not_started' }
    };
    const superseded = () => ({ ...result, ok: false, superseded: true, code: 'aborted' });
    const takeStreamReconnectRequest = () => {
      const forceStream = attempt.forceStream;
      attempt.forceStream = false;
      return isClient() && (forceStream || !state.streamConnected);
    };
    const startRecoveryStream = () => startStatsStream({ resetBackoff: true }).catch((error) => {
      console.log(`[stream] recovery failed (${stableSyncFailureCode(error)}): ${error.message}`);
      return { ok: false, code: stableSyncFailureCode(error) };
    });
    const startedStream = takeStreamReconnectRequest();
    if (startedStream) void startRecoveryStream();

    const canRefreshRuntime = state.mode === 'local' || !isExternalAgentActive();
    if (state.deviceRuntimeHandle && canRefreshRuntime) {
      try {
        const collection = await boundedSyncTask(
          () => runManualDeviceRefresh(state.deviceRuntimeHandle, {
            forceHistory: true,
          }),
          remaining(), isCurrent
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

    if (!isCurrent()) return superseded();
    if (state.syncUploadSchedulerHandle) {
      try {
        result.upload = await boundedSyncTask(
          () => state.syncUploadSchedulerHandle.retryNow({ abortActive: true, timeoutMs: Math.min(requestTimeoutMs, remaining()) }),
          remaining(), isCurrent
        );
      } catch (error) {
        result.upload = { ok: false, code: stableSyncFailureCode(error, 'upload_failed'), status: error?.status || null };
      }
    } else if (state.mode === 'local') {
      result.upload = { ok: true, code: 'not_applicable' };
    } else {
      result.upload = { ok: false, code: 'upload_scheduler_unavailable' };
    }

    if (!isCurrent()) return superseded();
    if (isClient()) {
      // A timeout releases this caller before the physical request settles.
      // Guard both the owner's snapshot cache and the renderer push.
      let reading = true;
      try {
        const stats = await boundedSyncTask(
          () => fetchHubStatsSnapshot({ isCurrent: () => reading && isClient() }),
          Math.min(requestTimeoutMs, remaining()), isClient
        );
        if (!isClient()) return superseded();
        if (stats?.timedOut) result.rest = stats;
        else {
          result.rest = { ok: true };
          sendPush({ event: 'stats', data: { type: 'stats', reason: 'recovery-rest', transport: 'rest', mode: state.mode, stats, at: new Date().toISOString() } });
        }
      } catch (error) {
        if (!isClient()) return superseded();
        result.rest = { ok: false, code: stableSyncFailureCode(error, 'hub_read_failed'), status: error?.status || null };
      } finally {
        reading = false;
      }

      // startStatsStream owns the long-lived reader. Do not await its EOF here;
      // only wait for the bounded connection attempt to publish its status.
      if (!startedStream && takeStreamReconnectRequest()) void startRecoveryStream();
      while (isClient() && !state.streamConnected && Date.now() < recoveryDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (!isClient()) return superseded();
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
