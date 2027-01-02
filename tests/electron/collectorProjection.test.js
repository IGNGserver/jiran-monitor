'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { serialize } = require('node:v8');
const { createLocalProjection, shareSessionRows } = require('../../src/electron/collectorProjection');
const { createRequestRouter } = require('../../src/electron/desktopRequestRouter');

function periods() {
  const sessions = Object.fromEntries(Array.from({ length: 100 }, (_, i) =>
    ['client:' + i, { sessionId: String(i), totalTokens: i, models: { example: i } }]));
  return { today: { sessions }, month: { sessions: structuredClone(sessions) }, allTime: { sessions: structuredClone(sessions) } };
}

test('collector shares only equal rows in the same frame and keeps exact key order', () => {
  const data = periods();
  data.month.sessions['client:2'].models.example = 500;
  const snapshot = structuredClone(data);
  const shared = structuredClone(shareSessionRows(data));
  assert.deepEqual(shared, snapshot);
  assert.deepEqual(data, snapshot);
  assert.equal(shared.today.sessions['client:1'], shared.month.sessions['client:1']);
  assert.notEqual(shared.today.sessions['client:2'], shared.month.sessions['client:2']);
  assert.ok(serialize(shared).length < serialize(snapshot).length * 0.6);
  assert.equal(shareSessionRows(data.today), data.today);
});

test('local IPC keeps native data and loads versioned details only for the selected scope', async () => {
  const { detailRequest, withStatsDetail } = await import('../../src/shared-ui/core/stagedStats.js');
  const projection = createLocalProjection();
  const full = { periods: periods(), devices: [{ deviceId: 'desk', periods: periods() }], nativeSessions: { test: true } };
  const router = createRequestRouter({ getStats: ({ summary }) => summary ? projection.project(full) : full });
  const slim = await router.route('/api/stats/summary');
  assert.equal(await router.route('/api/stats'), full);
  assert.equal(projection.project(full), slim);
  assert.ok(serialize(slim).length < serialize(full).length / 10);
  assert.deepEqual(slim.nativeSessions, full.nativeSessions);
  const prefs = { view: 'usage', usageTab: 'overview', period: 'today' };
  assert.equal(detailRequest(slim, prefs), null);
  const spec = detailRequest(slim, { ...prefs, usageTab: 'sessions' });
  assert.match(spec.path, /period=today&localRevision=local-/);
  assert.equal(detailRequest(slim, { ...prefs, usageTab: 'models' }).path, spec.path);
  assert.equal(detailRequest(slim, { ...prefs, analysisProject: 'p' }).path, spec.path);
  assert.equal(detailRequest(slim, { ...prefs, analysisModel: 'm' }).path, spec.path);
  assert.equal(detailRequest(slim, { ...prefs, analysisClient: 'codex' }).path, spec.path);
  assert.equal(detailRequest(slim, prefs, true).path, spec.path);
  assert.match(detailRequest(slim, { ...prefs, deviceFilter: 'desk' }).path, /devices\/desk\?localRevision=/);
  const stats = projection.detail(slim.localSessionRevision);
  const sessions = Object.entries(stats.periods.today.sessions).map(([key, row]) => ({ key, ...row }));
  const hydrated = withStatsDetail(slim, spec, { sessions, total: sessions.length });
  assert.equal(hydrated.periods.today.sessions['client:7'].totalTokens, 7);
  assert.equal(hydrated.periods.month.sessions, undefined);
  const newer = projection.project({ ...full });
  assert.throws(() => projection.detail(slim.localSessionRevision), { code: 'stale_local_snapshot' });
  projection.clear();
  assert.throws(() => projection.detail(newer.localSessionRevision), { code: 'stale_local_snapshot' });
});

test('a change between Hub and local mode cannot replay another source’s cached rows', async () => {
  const { detailRequest, createDetailCache } = await import('../../src/shared-ui/core/stagedStats.js');
  const projection = createLocalProjection();
  const local = projection.project({ periods: periods(), devices: [] });
  const prefs = { view: 'usage', usageTab: 'sessions', period: 'today' };
  const spec = detailRequest(local, prefs);
  const cache = createDetailCache(() => ({ sessions: [{ sessionId: 'private' }] }));
  await cache.load(spec);
  assert.equal(cache.last(spec).sessions[0].sessionId, 'private');
  assert.equal(cache.last(detailRequest({ detail: 'summary', devices: [], sessionRevision: 'remote' }, prefs)), null);
});
