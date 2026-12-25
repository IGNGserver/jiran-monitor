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
