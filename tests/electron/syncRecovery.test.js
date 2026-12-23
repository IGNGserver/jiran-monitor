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

test('a response from a previous Hub cannot populate the next Hub or publish its stats', async () => {
  let release;
  let entered;
  const waiting = new Promise((resolve) => { entered = resolve; });
  const response = new Promise((resolve) => { release = resolve; });
  const cached = [];
  let requests = 0;
  const { state, recoverNow, calls } = setup({
    fetchHubStatsSnapshot: async ({ isCurrent = () => true } = {}) => {
      const index = ++requests;
      if (index === 1) {
        entered();
        await response;
      }
      if (!isCurrent()) return null;
      cached.push(index);
      return { value: 123 };
    }
  });
  state.modeGeneration = 1;
  const previous = recoverNow();
  await waiting;
  state.modeGeneration++;
  const next = recoverNow();
  release();
  const [oldResult, newResult] = await Promise.all([previous, next]);
  assert.deepEqual(cached, [2]);
  assert.equal(oldResult.superseded, true);
  assert.equal(newResult.ok, true);
  assert.equal(calls.filter((entry) => entry === 'recovery-rest').length, 1);
});

test('switching to local during recovery prevents a late REST push and stream restart', async () => {
  const { state, calls, recoverNow } = setup({
    fetchHubStatsSnapshot: async () => {
      state.mode = 'local';
      state.settings.hubMode = 'local';
      state.streamConnected = false;
      return { value: 123 };
    }
  });
  const result = await recoverNow();
  assert.equal(result.superseded, true);
  assert.deepEqual(calls, ['collect', 'upload']);
});

test('a queued recovery cannot refresh a replacement collector', async () => {
  const { state, calls, recoverNow } = setup();
  state.modeGeneration = 1;
  const recovery = recoverNow();
  state.modeGeneration++;
  state.deviceRuntimeHandle = {};
  assert.equal((await recovery).superseded, true);
  assert.deepEqual(calls, []);
});

test('a timed-out REST read loses permission to update the cache', async (t) => {
  let isCurrent;
  const { calls, recoverNow } = setup({
    requestTimeoutMs: 10,
    fetchHubStatsSnapshot: (options) => {
      isCurrent = options.isCurrent;
      return new Promise(() => {});
    }
  });
  // The production deadline is unref'ed. Keep the test alive until it fires.
  const keepAlive = setTimeout(() => {}, 2000);
  t.after(() => clearTimeout(keepAlive));
  const result = await recoverNow();
  assert.equal(result.rest.timedOut, true);
  assert.equal(isCurrent(), false);
  assert.deepEqual(calls, ['collect', 'upload', 'health']);
});
