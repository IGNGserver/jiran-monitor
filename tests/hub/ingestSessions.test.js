'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createHash } = require('node:crypto');
const { makeFixture, nextPayload } = require('../../scripts/benchmark-hub-resources');
const { createHub } = require('../../src/hub/server');
const { createIngestSessionCache } = require('../../src/hub/ingestSessions');
const { MAX_JSON_BODY_BYTES } = require('../../src/shared/wireValidation');
const {
  createSessionUploadTracker, createSyncHistoryTracker, postSyncPayload, syncPayload
} = require('../../src/shared/syncPayload');
const { MemoryRepository } = require('./memory-repository');

const [fixture] = makeFixture({ sessions: 60 });

async function start(t, options = {}) {
  const repository = new MemoryRepository();
  const hub = createHub({ port: 0, host: '127.0.0.1', secret: '', accountsEnabled: false,
    repository, logger: { error() {}, warn() {} }, ...options });
  await hub.start();
  t.after(() => hub.stop());
  return { hub, repository, url: `http://127.0.0.1:${hub.server.address().port}/api/ingest` };
}

function comparable(value) {
  return JSON.parse(JSON.stringify(value, (key, entry) => key === 'receivedAt' ? undefined : entry));
}

test('compressed deltas reproduce full snapshots, ledger events, facts and sessions with fewer bytes', async (t) => {
  const full = await start(t);
  const compact = await start(t);
  const fullHistory = createSyncHistoryTracker();
  const compactHistory = createSyncHistoryTracker();
  const tracker = createSessionUploadTracker();
  const sizes = [];
  async function post(target, summary, historyTracker, sessionTracker) {
    const { response } = await postSyncPayload(async (url, options) => {
      sizes.push({ url, bytes: Buffer.byteLength(options.body), gzip: options.headers['content-encoding'] });
      return fetch(url, options);
    }, target.url, {
      summary, historyTracker, sessionTracker, gzip: true, headers: { 'content-type': 'application/json' }
    });
    assert.deepEqual(await response.json(), { ok: true, deviceId: summary.deviceId });
  }
  const corrections = nextPayload(fixture, 2, fixture.updatedAt);
  corrections.today.sessions = {};
  delete corrections.month.sessions['codex:bench-000-1'];
  corrections.history = null;
  for (const summary of [fixture, nextPayload(fixture, 1, fixture.updatedAt), corrections, fixture]) {
    await post(full, summary, fullHistory);
    await post(compact, summary, compactHistory, tracker);
    for (const name of ['devices', 'baselines', 'sessions', 'events', 'dailyFacts']) {
      assert.deepEqual(comparable([...compact.repository[name]]), comparable([...full.repository[name]]), name);
    }
  }
  assert.equal(sizes[0].bytes, sizes[1].bytes);
  assert.equal(sizes[3].url, compact.url + '/session-delta');
  assert.equal(sizes[3].gzip, 'gzip');
  assert.ok(sizes[3].bytes < sizes[2].bytes / 2, 'compare with an already gzipped full snapshot');
  assert.equal(sizes.length, 8);
});

test('a delta needs authorization, a current device base, exact reconstruction and a valid expanded size', async (t) => {
  const { url, repository, hub } = await start(t, { secret: 'test-owner' });
  const headers = { authorization: 'Bearer test-owner', 'content-type': 'application/json', prefer: 'return=minimal' };
  const request = (body, extra = {}) => fetch(url + '/session-delta', {
    method: 'POST', headers: { ...headers, ...extra }, body: JSON.stringify(body)
  });
  const full = syncPayload(fixture);
  const response = await fetch(url, { method: 'POST', body: JSON.stringify(full),
    headers: { ...headers, 'x-jiran-session-delta': '1' } });
  const id = response.headers.get('x-jiran-session-base');
  assert.ok(id);
  await response.json();
  const original = structuredClone(repository.devices);
  const digest = createHash('sha256').update(JSON.stringify(full)).digest('base64url');
  const record = structuredClone(full);
  record.today.sessions = [[0, 60]];
  record.month.sessions = [[0, 60]];
  const delta = { base: id, digest, record };
  const check = async (input, status, extra) => {
    const result = await request(input, extra);
    const data = await result.json();
    assert.equal(result.status, status, JSON.stringify(data).slice(0, 150));
    assert.equal(result.headers.has('x-jiran-session-base'), status === 200);
    return result.headers.get('x-jiran-session-base');
  };
  await check(delta, 401, { authorization: 'Bearer denied' });
  await check({ ...delta, record: { ...record, deviceId: 'other' } }, 409);
  await check({ ...delta, digest: 'wrong' }, 400);
  for (const rows of [[[0, 61]], [[-1, 1]], [[0, 0]], [[1, 2], [2, 1]], [[0, 59]],
    [[0, 1], ['codex:bench-000-0', {}]], [[1.5, 1]], [['bad', null]], {}, [null]]) {
    await check({ ...delta, record: { ...record, month: { ...record.month, sessions: rows } } }, 400);
  }
  const expanded = { ...delta, record: { ...record, padding: 'x'.repeat(MAX_JSON_BODY_BYTES - 20_000) } };
  assert.ok(Buffer.byteLength(JSON.stringify(expanded)) < MAX_JSON_BODY_BYTES);
  await check(expanded, 413);
  assert.deepEqual(repository.devices, original);
  const latest = await check(delta, 200);
  await check(delta, 409);
  assert.equal(repository.events.length, 1);
  await hub.deleteDevice(fixture.deviceId);
  await check({ ...delta, base: latest }, 409);
  assert.equal(repository.hiddenDevices.has(fixture.deviceId), true);
});

test('ordinary uploads opt out and both paths share the ingest rate limit', async (t) => {
  const { url, repository } = await start(t, { ingestRateLimit: 2 });
  const options = { method: 'POST', body: JSON.stringify(syncPayload(fixture)),
    headers: { prefer: 'return=minimal', 'content-type': 'application/json' } };
  const full = await fetch(url, options);
  assert.equal(full.headers.has('x-jiran-session-base'), false);
  assert.equal((await full.json()).ok, true);
  const missing = await fetch(url + '/session-delta', {
    ...options, body: JSON.stringify({ base: 'missing', record: { deviceId: fixture.deviceId } })
  });
  assert.equal(missing.status, 409);
  assert.equal((await missing.json()).error, 'session_base_missing');
  const denied = await fetch(url, options);
  assert.equal(denied.status, 429);
  assert.ok(Number(denied.headers.get('retry-after')) > 0);
  assert.equal((await denied.json()).error, 'rate_limited');
  assert.equal(repository.events.length, 1);
});

test('the transport cache is capped by both bytes and device count, and releases expired entries', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const record = syncPayload(fixture);
  const size = Buffer.byteLength(JSON.stringify({ today: record.today.sessions, month: record.month.sessions }));
  for (const bounds of [{ maxDevices: 1 }, { maxBytes: size + 1 }]) {
    const cache = createIngestSessionCache(bounds);
    const base = cache.remember(record);
    assert.ok(base);
    const other = { ...record, deviceId: 'new' };
    const next = cache.remember(other);
    assert.ok(next);
    assert.equal(cache.restore({ base, record }), null);
    assert.throws(() => cache.restore({ base: next, record: other }), { code: 'invalid_payload' });
    t.mock.timers.tick(600_000);
    assert.equal(cache.restore({ base: next, record: other }), null);
    cache.clear();
  }
  assert.equal(createIngestSessionCache({ maxBytes: size - 1 }).remember(record), null);
});
