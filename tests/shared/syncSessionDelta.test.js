'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { randomUUID } = require('node:crypto');
const { makeFixture, nextPayload } = require('../../scripts/benchmark-hub-resources');
const { createIngestSessionCache } = require('../../src/hub/ingestSessions');
const {
  createSessionUploadTracker, createSyncHistoryTracker, postSyncPayload, serializeSyncPayload
} = require('../../src/shared/syncPayload');

const target = 'https://hub.example/api/ingest';
const [fixture] = makeFixture({ sessions: 40 });

function acknowledgement(id = randomUUID()) {
  return new Response('{}', { headers: { 'x-jiran-session-base': id } });
}

test('session row references reproduce exactly the filtered, budgeted wire record', (t) => {
  const tracker = createSessionUploadTracker();
  const cache = createIngestSessionCache();
  t.after(() => cache.clear());
  function send(summary, expectDelta = true) {
    const wire = serializeSyncPayload(summary);
    const attempt = tracker.prepare(wire, target);
    assert.equal(Boolean(attempt.delta), expectDelta);
    const restored = attempt.delta ? cache.restore(JSON.parse(attempt.delta.body)) : JSON.parse(wire.body);
    assert.equal(JSON.stringify(restored), wire.body);
    attempt.commitAck(acknowledgement(cache.remember(restored)));
    return restored;
  }
  const record = structuredClone(fixture);
  record.projectsEnabled = false;
  record.nativeSessions = { private: 'local only' };
  send(record, false);
  const rows = Object.entries(record.month.sessions);
  rows.splice(7, 3);
  rows[2][1].outputTokens++;
  rows[30][1].modelCosts = { '模型⚡': 0.42 };
  rows.push(['codex:新增', { client: 'codex', sessionId: '新增', projectId: 'local-only', totalTokens: 15 }]);
  record.month.sessions = Object.fromEntries(rows.reverse());
  record.today.sessions = {};
  const restored = send(record);
  assert.deepEqual({ ...restored.today.sessions }, {});
  assert.equal(restored.nativeSessions, undefined);
  assert.equal(restored.month.sessions['codex:新增'].projectId, undefined);
  delete record.today.sessions;
  assert.equal(Object.hasOwn(send(record).today, 'sessions'), false);
});

test('session reuse requires a current ACK for the same destination, calendar and collection scope', () => {
  let at = 200;
  const tracker = createSessionUploadTracker({ now: () => at });
  const wire = serializeSyncPayload(fixture);
  const begin = () => tracker.prepare(wire, target);
  for (const change of [
    { deviceId: 'new-device' }, { projectsEnabled: false }, { historyAvailable: false },
    { periodWindows: { today: { key: '2026-11-05' } } }, { periodWindows: { timeZone: 'UTC' } },
    { trackedClients: ['codex', 'devin-cloud'] }, { trackedClients: ['codex', 'factory-cloud'] }
  ]) {
    begin().commitAck(acknowledgement());
    assert.equal(tracker.prepare(serializeSyncPayload({ ...fixture, ...change }), target).delta, null);
  }
  begin().commitAck(acknowledgement());
  assert.equal(tracker.prepare(wire, 'https://other.example/api/ingest').delta, null);
  begin().commitAck(acknowledgement());
  at += 600_000;
  assert.equal(begin().delta, null);
  begin().commitAck(acknowledgement());
  at--;
  assert.equal(begin().delta, null);
  const old = begin();
  const latest = begin();
  const id = randomUUID();
  latest.commitAck(acknowledgement(id));
  old.commitAck(acknowledgement());
  assert.equal(JSON.parse(begin().delta.body).base, id);
  const retired = begin();
  tracker.reset();
  retired.commitAck(acknowledgement());
  assert.equal(begin().delta, null);
});

test('the 1 MiB upload budget is applied before session references or compression', (t) => {
  const tracker = createSessionUploadTracker();
  const cache = createIngestSessionCache();
  t.after(() => cache.clear());
  const [large] = makeFixture({ sessions: 1700 });
  const first = serializeSyncPayload(large);
  assert.ok(first.payload.sessionDetailsOmitted.month > 0);
  const attempt = tracker.prepare(first, target);
  attempt.commitAck(acknowledgement(cache.remember(JSON.parse(first.body))));
  const next = serializeSyncPayload(nextPayload(large, 12, large.updatedAt));
  const { delta } = tracker.prepare(next, target);
  assert.ok(delta.bytes < next.bytes / 10);
  const restored = cache.restore(JSON.parse(delta.body));
  assert.deepEqual(restored.sessionDetailsOmitted, next.payload.sessionDetailsOmitted);
  assert.ok(JSON.stringify(restored) === next.body);
});

test('legacy Hubs and small or completely changed snapshots use ordinary ingest', async () => {
  const sessionTracker = createSessionUploadTracker();
  const options = { sessionTracker, summary: fixture, gzip: false };
  const paths = [];
  const legacy = async (url) => { paths.push(url); return new Response('{}'); };
  await postSyncPayload(legacy, target, options);
  await postSyncPayload(legacy, target, options);
  const modern = async (url) => { paths.push(url); return acknowledgement(); };
  await postSyncPayload(modern, target, options);
  const changed = structuredClone(fixture);
  for (const period of [changed.today, changed.month]) {
    for (const row of Object.values(period.sessions)) row.totalTokens++;
  }
  await postSyncPayload(modern, target, { ...options, summary: changed });
  await postSyncPayload(modern, target, { ...options, summary: { deviceId: fixture.deviceId } });
  assert.deepEqual(paths, Array(5).fill(target));
});

test('a missing base or older route retries the exact full payload once, retaining pending history', async () => {
  for (const status of [400, 404, 405, 409, 413, 415]) {
    const sessionTracker = createSessionUploadTracker();
    const historyTracker = createSyncHistoryTracker();
    const options = { sessionTracker, historyTracker, gzip: false };
    const calls = [];
    const hub = async (url, request) => {
      calls.push([url, JSON.parse(request.body)]);
      return calls.length === 2 ? new Response('{}', { status }) : acknowledgement();
    };
    await postSyncPayload(hub, target, { ...options, summary: fixture });
    const summary = nextPayload(fixture, 1, fixture.updatedAt);
    summary.history = null;
    const result = await postSyncPayload(hub, target, { ...options, summary });
    assert.equal(result.response.status, 200);
    assert.deepEqual(calls.map(([url]) => url), [target, target + '/session-delta', target]);
    assert.equal(calls[1][1].deviceId, undefined);
    assert.equal(calls[1][1].record.history, null);
    assert.deepEqual(calls[2][1], JSON.parse(serializeSyncPayload(summary).body));
    assert.equal(historyTracker.prepare(summary, { targetKey: target }).historyOmitted, true);
  }
});

test('loss, authorization errors and throttling never duplicate writes or advance either ACK', async () => {
  for (const status of [0, 401, 403, 429, 503]) {
    const options = { sessionTracker: createSessionUploadTracker(), historyTracker: createSyncHistoryTracker(), gzip: false };
    const calls = [];
    const hub = async (url, request) => {
      calls.push([url, JSON.parse(request.body)]);
      if (calls.length !== 2) return acknowledgement();
      if (!status) throw new Error('lost');
      return new Response('{}', { status });
    };
    await postSyncPayload(hub, target, { ...options, summary: fixture });
    const upload = postSyncPayload(hub, target, { ...options, summary: { ...fixture, history: null } });
    if (status) assert.equal((await upload).response.status, status);
    else await assert.rejects(upload, /lost/);
    assert.equal(calls.length, 2);
    const summary = { ...fixture };
    delete summary.history;
    await postSyncPayload(hub, target, { ...options, summary });
    assert.equal(calls[2][0], target);
    assert.equal(calls[2][1].history, null);
  }
});

test('a blocked route or repeated evictions cool down instead of doubling every POST', async () => {
  for (const status of [404, 409]) {
    let now = 0;
    const options = { sessionTracker: createSessionUploadTracker({ now: () => now }), summary: fixture, gzip: false };
    const calls = [];
    const proxy = async (url) => {
      calls.push(url);
      return url === target ? acknowledgement() : new Response('{}', { status });
    };
    const send = () => postSyncPayload(proxy, target, options);
    for (let i = 0; i < 10; i++) await send();
    assert.equal(calls.filter((url) => url === target).length, 10);
    assert.equal(calls.length, status === 409 ? 12 : 11);
    now += 600_000;
    await send();
    await send();
    assert.deepEqual(calls.slice(-3), [target, target + '/session-delta', target]);
  }
});

test('a late or aborted response cannot supply a dictionary for a newer upload', async () => {
  const sessionTracker = createSessionUploadTracker();
  const options = { sessionTracker, summary: fixture, gzip: false };
  const controller = new AbortController();
  let started;
  const ready = new Promise((resolve) => { started = resolve; });
  const request = postSyncPayload(async () => {
    started();
    await new Promise((resolve) => controller.signal.addEventListener('abort', resolve, { once: true }));
    return acknowledgement();
  }, target, { ...options, signal: controller.signal });
  await ready;
  controller.abort();
  await assert.rejects(request, { name: 'AbortError' });
  await postSyncPayload(async (url) => {
    assert.equal(url, target);
    return acknowledgement();
  }, target, options);
});
