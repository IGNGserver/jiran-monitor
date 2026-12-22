'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createSyncRecovery } = require('../../src/electron/syncRecovery');

function setup(overrides = {}) {
  const state = {
    mode: 'sync', settings: { hubMode: 'client' }, streamConnected: true,
    deviceRuntimeHandle: {}, syncUploadSchedulerHandle: {
      async retryNow(options) {
        assert.equal(options.abortActive, true);
        assert.ok(options.timeoutMs > 0 && options.timeoutMs <= 100);
        calls.push('upload');
        return { ok: true };
      }
    }
  };
  const calls = [];
  const recovery = createSyncRecovery({
    state, syncHealth: { stream: {} }, recoveryTimeoutMs: 500, requestTimeoutMs: 100,
    isExternalAgentActive: () => false,
    runManualDeviceRefresh: async (runtime, options) => {
      assert.equal(runtime, state.deviceRuntimeHandle);
      assert.equal(options.forceHistory, true);
      calls.push('collect');
    },
    startStatsStream: async ({ resetBackoff }) => {
      assert.equal(resetBackoff, true);
      calls.push('stream');
      state.streamConnected = true;
    },
    fetchHubStatsSnapshot: async () => ({ value: 123 }),
    sendPush: ({ data }) => {
      assert.equal(data.mode, 'sync');
      assert.equal(data.stats.value, 123);
      calls.push(data.reason);
    },
    publishSyncHealth: () => calls.push('health'),
    ...overrides
  });
  return { ...recovery, state, calls };
}

test('concurrent recovery requests share work and preserve a late forced reconnect', async () => {
  const { recoverNow, calls } = setup();
  const [first, second] = await Promise.all([recoverNow(), recoverNow({ forceStream: true })]);
  assert.equal(first, second);
  assert.equal(first.ok, true);
  assert.deepEqual(calls, ['collect', 'upload', 'recovery-rest', 'stream', 'health']);
  calls.length = 0;
  await recoverNow();
  assert.deepEqual(calls, ['collect', 'upload', 'recovery-rest', 'health']);
});

test('a switch to local mode while collecting skips subsequent Hub work', async () => {
  const { state, calls, recoverNow } = setup({
    runManualDeviceRefresh: async () => {
      state.mode = 'local';
      state.syncUploadSchedulerHandle = null;
    }
  });
  const result = await recoverNow();
  assert.equal(result.ok, true);
  for (const key of ['upload', 'rest', 'stream']) assert.equal(result[key].code, 'not_applicable');
  assert.deepEqual(calls, ['health']);
});

test('external agent ownership and REST failures remain independent of upload', async () => {
  const { calls, recoverNow } = setup({
    isExternalAgentActive: () => true,
    fetchHubStatsSnapshot: async () => { throw Object.assign(new Error(), { status: 429 }); }
  });
  const result = await recoverNow();
  assert.equal(result.collection.code, 'external_agent_active');
  assert.equal(result.ok, false);
  assert.deepEqual(result.rest, { ok: false, code: 'rate_limited', status: 429 });
  assert.deepEqual(calls, ['upload', 'health']);
});

test('a disconnected stream cannot hold recovery open until its reader ends', async () => {
  const { state, recoverNow } = setup({
    recoveryTimeoutMs: 25,
    startStatsStream: () => new Promise(() => {})
  });
  state.streamConnected = false;
  const result = await recoverNow();
  assert.deepEqual(result.stream, { ok: false, code: 'stream_offline', timedOut: true });
  assert.equal(result.ok, false);
});

test('network monitoring reconnects once per offline-to-online transition and stops cleanly', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let online = false;
  const { calls, startSyncNetworkMonitor, stopSyncNetworkMonitor } = setup({
    net: { isOnline: () => online }
  });
  t.after(stopSyncNetworkMonitor);
  startSyncNetworkMonitor();
  startSyncNetworkMonitor();
  t.mock.timers.tick(15_000);
  assert.deepEqual(calls, []);
  online = true;
  t.mock.timers.tick(15_000);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ['stream', 'collect', 'upload', 'recovery-rest', 'health']);
  calls.length = 0;
  t.mock.timers.tick(15_000);
  online = false;
  t.mock.timers.tick(15_000);
  stopSyncNetworkMonitor();
  online = true;
  t.mock.timers.tick(15_000);
  assert.deepEqual(calls, []);
});
