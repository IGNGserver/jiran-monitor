'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  createSyncUploadSink,
  withSyncUploadMetadata
} = require('../../src/shared/syncUploadSink');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

test('shared sync sink adds the same cadence metadata before upload', async () => {
  const sent = [];
  const sink = createSyncUploadSink({
    intervalMs: 600000,
    upload: async (summary) => { sent.push(summary); }
  });

  await sink.enqueue({ deviceId: 'device-1', today: { totalTokens: 1 } }, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].syncUploadIntervalMs, 600000);
  assert.equal(withSyncUploadMetadata(null, 600000), null);
  sink.stop();
});

test('shared sync sink keeps the latest record while an upload is active', async () => {
  const active = deferred();
  const sent = [];
  const sink = createSyncUploadSink({
    upload: async (summary) => {
      sent.push(summary.today.totalTokens);
      if (summary.today.totalTokens === 1) await active.promise;
    }
  });

  const first = sink.enqueue({ today: { totalTokens: 1 } }, 1);
  const latest = sink.enqueue({ today: { totalTokens: 3 } }, 3);
  await new Promise(setImmediate);
  assert.deepEqual(sent, [1]);
  active.resolve();
  await Promise.all([first, latest]);
  assert.deepEqual(sent, [1, 3]);
  sink.stop();
});

test('watch dedupe follows the upload projection, not heartbeat, native-only or history object identity', async (t) => {
  let at = 1000;
  const sent = [];
  const sink = createSyncUploadSink({
    intervalMs: 0, dedupeWatchUnchanged: true, heartbeatMaxAgeMs: 500, now: () => at,
    upload: async (record) => { sent.push(record); }
  });
  t.after(() => sink.stop());
  const frame = {
    deviceId: 'test', updatedAt: '2026-11-01T12:00:00Z', history: { daily: [{ date: '2026-11-01', tokens: 100 }] },
    today: { totalTokens: 100, clientModelCosts: { bb: { model: 1 } } },
    month: { totalTokens: 100, sessions: { one: { client: 'bb', title: 'initial', totalTokens: 100 } } },
    allTime: { totalTokens: 100, projects: { a: { label: 'initial' } } }
  };
  const watch = () => sink.enqueue(structuredClone(frame), undefined, { reason: 'watch:change' });
  await watch();
  frame.updatedAt = '2026-11-01T12:00:01Z';
  frame.nativeSessions = { native: { title: 'local' } };
  frame.month.projects = { x: { label: 'local' } };
  frame.allTime.sessions = { y: { title: 'local' } };
  assert.equal((await watch()).skipped, true);
  frame.month.sessions.one.title = 'corrected';
  await watch();
  frame.allTime.projects.a.label = 'corrected';
  await watch();
  frame.today.clientModelCosts.bb.model = 1.5;
  await watch();
  frame.today.clientMeasurements = { qoder: { meters: { credits: 2 } } };
  await watch();
  frame.history.daily[0].tokens = 101;
  await watch();
  frame.history = null;
  await watch();
  delete frame.history;
  assert.equal((await watch()).skipped, true);
  assert.equal(sent.length, 7);
  at += 500;
  await watch();
  assert.equal(sent.length, 8, 'heartbeat survives identical usage');
  await sink.enqueue(frame, null, { reason: 'manual' });
  assert.equal(sent.length, 9, 'explicit refresh is always delivered');
});

test('a reverted watch value supersedes an in-flight changed upload without a revision number', async (t) => {
  const sent = [];
  const wait = deferred();
  const sink = createSyncUploadSink({
    intervalMs: 0, dedupeWatchUnchanged: true,
    upload: async (record) => {
      sent.push(record.today.totalTokens);
      if (sent.length === 2) await wait.promise;
    }
  });
  t.after(() => sink.stop());
  const send = (totalTokens) => sink.enqueue({ deviceId: 'test', today: { totalTokens } }, null, { reason: 'watch' });
  await send(100);
  const uploading = send(120);
  assert.deepEqual(sent, [100, 120]);
  assert.equal((await send(100)).queued, true);
  wait.resolve();
  await uploading;
  await sink.flush();
  assert.deepEqual(sent, [100, 120, 100]);
});

function queuedSink(t, options = {}) {
  let now = 1;
  const sent = [];
  const sink = createSyncUploadSink({
    dedupeWatchUnchanged: true, watchIntervalMs: 5000, now: () => now,
    upload: async (summary) => { sent.push(summary); },
    ...options
  });
  t.after(() => sink.stop());
  const send = (totalTokens, extra = {}, reason = 'watch:change') => sink.enqueue({
    deviceId: 'one', trackedClients: ['raven', 'devin-cloud'], periodWindows: { timeZone: 'UTC' },
    today: { totalTokens }, ...extra
  }, totalTokens, { reason });
  return { sink, sent, send, advance: (ms) => { now += ms; } };
}

test('a superseding watch keeps the last queued history or explicit clear without mutating the new record', async (t) => {
  const seen = [];
  const { sink, send, sent } = queuedSink(t, { beforeEnqueue: (summary) => seen.push(summary) });
  const history = { daily: [{ date: '2026-12-24', tokens: 23 }] };
  await send(1);
  await send(2, { history: { daily: [] } });
  await send(3, { history });
  await send(4);
  await sink.flush();
  assert.deepEqual(sent.map((r) => [r.today.totalTokens, r.history]), [[1, undefined], [4, history]]);
  assert.equal(Object.hasOwn(seen.at(-1), 'history'), false);
  await send(5, { history });
  await send(6, { history: null });
  await send(7);
  await sink.flush();
  assert.equal(sent.at(-1).history, null);
});

test('pending history stays with the original device, team setting and calendar', async (t) => {
  for (const change of [
    { deviceId: 'another' }, { trackedClients: ['raven'] }, { historyAvailable: false },
    { periodWindows: { timeZone: 'America/New_York' } }
  ]) {
    const { sink, send, sent } = queuedSink(t);
    await send(1);
    await send(2, { history: { daily: [] } });
    await send(3, change);
    await sink.flush();
    assert.equal(Object.hasOwn(sent.at(-1), 'history'), false);
  }
});

test('an update superseded while in flight only carries history on failure', async (t) => {
  for (const fail of [true, false]) {
    const wait = deferred();
    const attempts = [];
    const { sink, send } = queuedSink(t, { upload: async (summary) => {
      attempts.push(summary);
      if (attempts.length === 1) await wait.promise;
    } });
    const history = { daily: [{ date: '2026-12-24', tokens: 7 }] };
    const first = send(1, { history });
    await send(2);
    if (fail) {
      wait.reject(new Error('disconnected'));
      await assert.rejects(first, /disconnected/);
    } else {
      wait.resolve();
      await first;
    }
    await sink.flushLatest();
    assert.deepEqual(attempts.map((r) => [r.today.totalTokens, r.history]), [[1, history], [2, fail ? history : undefined]]);
  }
});

test('a coalesced revert can skip its POST without renewing the last success or delaying the heartbeat', async (t) => {
  const { sink, send, sent, advance } = queuedSink(t, { heartbeatMaxAgeMs: 6000 });
  await send(1);
  const initial = sink.getDiagnostics().lastSuccessAt;
  advance(200);
  await send(2);
  await send(1);
  await sink.flushLatest();
  assert.equal(sent.length, 1);
  assert.equal(sink.getDiagnostics().lastSuccessAt, initial);
  assert.equal(sink.getDiagnostics().state, 'idle');
  advance(5800);
  await send(1);
  assert.equal(sent.length, 2);
});

test('same watch during an active upload is dropped only after the upload succeeds', async (t) => {
  for (const status of [204, 503]) {
    const wait = deferred();
    const attempts = [];
    const { send, sink } = queuedSink(t, { watchIntervalMs: 0, upload: async (s) => {
      attempts.push(s.today.totalTokens);
      if (attempts.length === 1) return wait.promise;
      return { status: 204 };
    } });
    const first = send(4);
    await send(4);
    wait.resolve({ status });
    if (status === 503) await assert.rejects(first, /503/);
    else await first;
    await sink.flush();
    assert.deepEqual(attempts, status === 204 ? [4] : [4, 4]);
  }
});

test('an omitted history on a real usage update preserves the last delivered history fingerprint', async (t) => {
  const { send, sent } = queuedSink(t, { watchIntervalMs: 0 });
  const history = { daily: [{ date: '2026-12-24', tokens: 7 }] };
  await send(1, { history });
  await send(2);
  assert.equal((await send(2, { history: structuredClone(history) })).skipped, true);
  await send(2, { history: null });
  assert.deepEqual(sent.map((row) => row.history), [history, undefined, null]);
});

test('a manual refresh and retry of an ambiguous upload survive a watch revert', async (t) => {
  const sent = [];
  const { sink, send } = queuedSink(t, { intervalMs: 5000, upload: async (s) => {
    sent.push(s.today.totalTokens);
    if (sent.length === 3) throw new Error('lost reply');
  } });
  await send(1);
  await send(1, {}, 'manual');
  await send(1);
  await sink.flush();
  await send(2);
  assert.equal((await sink.flush()).ok, false);
  await send(1);
  assert.equal((await sink.retryNow()).ok, true);
  assert.deepEqual(sent, [1, 1, 2, 1]);
});
