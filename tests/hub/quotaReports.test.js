'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { serialize, deserialize } = require('node:v8');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { migrationFiles, statements } = require('../../migrations/run');
const { createHub } = require('../../src/hub/server');
const { parseBatch, sourceSettings } = require('../../src/hub/quotaReports/validation');
const { submit } = require('../../src/hub/quotaReports/service');
const { createReportSummary } = require('../../src/hub/quotaReports/summary');
const { publicLimits, syncLimits, normalizeLimitProvider } = require('../../src/shared/limits');
const { MemoryRepository } = require('./memory-repository');

const epoch = Date.UTC(2026, 11, 27, 8, 30);
const iso = ms => new Date(epoch + ms).toISOString();
const account = (ms = 0, changes = {}) => ({
  externalId: 'slot-001', provider: 'codex', displayName: 'Worker', observedAt: iso(ms),
  windows: [{ kind: 'session', usedPercent: 25 }], ...changes
});
const batch = (...accounts) => ({ schemaVersion: 1, accounts });
const unavailable = ms => account(ms, { status: 'unavailable', windows: [] });
const reportPath = '/api/quota-reports';
const sourcesPath = '/api/quota-sources';

function memoryStore() {
  const store = {
    sources: [], reports: [], identities: [],
    async lookup(keyId) { return store.sources.find(s => s.key_id === keyId); },
    async list() { return store.sources; },
    async visible(now) {
      return store.reports.flatMap(row => {
        const s = store.sources.find(item => item.source_id === row.source_id);
        return s?.enabled && s.key_digest && row.expires_at > now
          ? [{ ...row, source_name: s.source_name, source_kind: s.source_kind }] : [];
      });
    },
    async directory() {
      return store.identities.flatMap(identity => {
        const source = store.sources.find(s => s.source_id === identity.source_id);
        return source?.enabled && source.key_digest ? [{ ...identity,
          ...store.reports.find(r => r.report_id === identity.report_id), source_name: source.source_name }] : [];
      });
    },
    async updatePreferences(id, merge) {
      const row = (await this.visible(new Date(epoch))).find(r => r.report_id === id);
      if (!row) return null;
      const saved = merge(row.preferences);
      store.reports.find(r => r.report_id === id).preferences = saved;
      return saved;
    },
    async cleanup() {},
    async write(work) {
      const [sources, reports, identities] = deserialize(serialize([store.sources, store.reports, store.identities]));
      const result = await work({
        sources,
        async reports() { return reports; },
        async identities(source) { return identities.filter(r => r.source_id === source); },
        async observations(ids) { return identities.filter(r => ids.includes(r.report_id)); },
        async saveObservations(writes) {
          for (const r of writes) {
            const record = identities.find(item => item.report_id === r.report_id);
            if (record) record.observations = r.observations;
            else identities.push(r);
          }
        },
        async saveReports(rows) {
          for (const { report_id, source_id, provider, external_id, display_name } of rows) {
            if (!identities.some(item => item.report_id === report_id)) {
              identities.push({ report_id, source_id, provider, external_id, display_name });
            }
          }
        },
        async saveSource(row) {
          const i = sources.findIndex(s => s.source_id === row.source_id);
          sources[i < 0 ? sources.length : i] = row;
        },
        async remove(id) {
          sources.splice(sources.findIndex(s => s.source_id === id), 1);
        }
      });
      store.sources = sources;
      store.identities = identities.filter(r => sources.some(s => s.source_id === r.source_id));
      store.reports = reports.filter(r => sources.some(s => s.source_id === r.source_id));
      return result;
    }
  };
  return store;
}

async function setup(t, options = {}) {
  const store = memoryStore();
  let now = epoch;
  const logs = [];
  const secret = crypto.randomUUID();
  const owner = { authorization: 'Bearer ' + secret };
  const repository = new MemoryRepository();
  const hub = createHub({
    host: '127.0.0.1', port: 0, secret, repository, trustProxy: true,
    quotaStore: store, quotaReportsEnabled: true, quotaClock: () => now,
    logger: { info: line => logs.push(line), warn: line => logs.push(line), error: line => logs.push(line) },
    ...options
  });
  await hub.start();
  t.after(() => hub.stop());
  const base = 'http://127.0.0.1:' + hub.server.address().port;
  async function request(path, method = 'GET', input, headers = owner) {
    const response = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https', ...headers },
      body: typeof input === 'string' ? input : JSON.stringify(input)
    });
    if (path.startsWith('/api/quota')) assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = await response.json();
    return { status: response.status, data, retry: response.headers.get('retry-after') };
  }
  async function create(input = {}) {
    const response = await request(sourcesPath, 'POST', { sourceName: 'Pool A', ...input });
    assert.equal(response.status, 200);
    const { source, key } = response.data;
    const headers = { authorization: 'JiranQuota ' + key };
    return { source, key, headers, path: sourcesPath + '/' + source.sourceId,
      send: (...accounts) => request(reportPath, 'POST', batch(...accounts), headers) };
  }
  return { store, owner, repository, logs, hub, request, create, base, advance: ms => { now += ms; } };
}

test('012 is additive, rerunnable and keeps report rows separate from authorization', () => {
  const name = '012_hub_quota_reports.sql';
  const files = migrationFiles();
  assert.equal(files[files.indexOf(name) - 1], '011_hub_model_fingerprints.sql');
  const sql = fs.readFileSync(require.resolve('../../migrations/' + name), 'utf8');
  const [sources, reports] = statements(sql);
  assert.match(sources, /CREATE TABLE IF NOT EXISTS hub_quota_sources/);
  assert.match(sources, /key_digest BINARY\(32\)/);
  assert.match(reports, /CREATE TABLE IF NOT EXISTS hub_quota_reports/);
  assert.match(reports, /external_id VARCHAR\(64\) CHARACTER SET ascii COLLATE ascii_bin/);
  assert.match(reports, /UNIQUE KEY uq_quota_report_identity \(source_id, provider, external_id\)/);
  assert.match(reports, /ON DELETE CASCADE/);
  assert.doesNotMatch(reports, /credential|secret|cookie|key_digest|authorization|email|raw_|endpoint/i);
});

test('strict schema preserves zeros, derives percentages, and canonicalizes amount pairs', () => {
  const windows = [
    { kind: 'session', used: 0, limit: 10 },
    { kind: 'weekly', remaining: 75, limit: 100 },
    { kind: 'named', label: 'Review', usedPercent: 0, resetsAt: iso(1) },
    { kind: 'credits', remaining: 0 }
  ];
  const [parsed] = parseBatch(batch(account(0, { windows })), epoch);
  assert.deepEqual(parsed.windows.map(w => w.usedPercent), [null, 0, 0, 25]);
  assert.equal(parsed.windows[0].remaining, 0);
  assert.equal(parsed.windows[0].showMeter, false);
  assert.equal(parseBatch(batch(...Array.from({ length: 100 }, (_, i) => account(0, { externalId: 's' + i }))), epoch).length, 100);
  assert.throws(() => sourceSettings({ sourceName: 'Pool', expireAfterSeconds: 900 }));
  for (const input of [
    batch(), batch(...Array(101).fill(account())), batch(account(), account()), { ...batch(account()), sourceId: 'other' },
    ...[
      { externalId: 'a@b' }, { externalId: 'a'.repeat(36) }, { externalId: 'sk-' + 'x'.repeat(15) },
      { displayName: 'https://invalid' }, { displayName: 'Worker\n1' }, { planLabel: 'Bearer value' }, { provider: 'unsupported' },
      { observedAt: iso(-3600001) }, { observedAt: iso(120001) }, { observedAt: '2026-02-31T12:00:00Z' },
      { sourceId: 'other' }, { windows: [] }, { status: 'unavailable' }, { windows: Array(9).fill(windows[0]) },
      { windows: [windows[0], windows[0]] }, { balance: { amount: 1, currency: 'JPY' } },
      { balance: { amount: 1, currency: 'USD', spending: 2 } }, { balance: { amount: -1, currency: 'USD' } },
      ...[{ usedPercent: '0' }, { usedPercent: 101 }, { usedPercent: 0, used: 0, limit: 1 },
        { used: 2, limit: 1 }, { remaining: 2, limit: 1 }, { used: 0, limit: 0 }, { used: Infinity, limit: 1 },
        { usedPercent: 0, metric: 'spend' }, { kind: 'named', usedPercent: 5 },
        { usedPercent: 1, detail: 'private' }].map(w => ({ windows: [{ kind: 'session', ...w }] }))
    ].map(changes => batch(account(0, changes)))
  ]) assert.throws(() => parseBatch(input, epoch), { code: 'invalid_quota_report' });
});

test('report routes require explicit enablement, configured owner and trusted TLS', async t => {
  for (const [options, status] of [[{ quotaReportsEnabled: false }, 404], [{ secret: '' }, 403], [{ trustProxy: false }, 403]]) {
    const { request } = await setup(t, options);
    const reportRes = await request(reportPath, 'POST', {});
    assert.equal(reportRes.status, status);
    assert.equal(reportRes.data.ok, false);
    const sourceRes = await request(sourcesPath, 'POST', {});
    assert.equal(sourceRes.status, status);
    assert.equal(sourceRes.data.ok, false);
  }
});

test('report authorization is exclusive, write-only, rate-limited and redacted', async t => {
  const { request, create, logs, store, owner } = await setup(t);
  const { key, headers, path } = await create();
  assert.equal(store.sources[0].key_digest.length, 32);
  assert.equal(JSON.stringify(store.sources).includes(key), false);
  assert.equal((await request('/api/health')).data.capabilities.hubQuotaReports, undefined);
  assert.equal((await request('/api/capabilities')).data.capabilities.quotaReportVersion, 1);
  for (const path of [sourcesPath, '/api/stats', '/api/accounts', '/api/ingest']) {
    assert.equal((await request(path, path === '/api/ingest' ? 'POST' : 'GET', undefined, headers)).status, 401);
  }
  const wrongSecret = crypto.randomBytes(32).toString('base64url');
  const wrongKey = { authorization: 'JiranQuota ' + key.split('.')[0] + '.' + wrongSecret };
  for (const extra of [{}, owner, wrongKey, { authorization: 'JiranQuota invalid' }, { ...headers, cookie: 'a=b' },
    { ...headers, 'x-jiran-secret': 'other' }, { ...headers, 'x-token-monitor-secret': 'other' },
    { ...headers, 'x-jiran-session': 'other' }]) {
    assert.equal((await request(reportPath, 'POST', {}, extra)).status, 401);
  }
  assert.equal((await request(reportPath + '?sourceId=x', 'POST', {}, headers)).status, 401);
  assert.equal((await request(reportPath + '?secret=x', 'POST', {}, headers)).status, 401);
  assert.equal((await request(reportPath, 'POST', { ...batch(account()), sourceId: 'other' }, headers)).status, 422);
  assert.equal((await request(reportPath, 'POST', {}, { ...headers, 'content-encoding': 'gzip' })).status, 415);
  assert.equal((await request(reportPath, 'POST', 'x'.repeat(262145), headers)).status, 413);
  const marker = 'never-echo-this';
  const malformed = await request(reportPath, 'POST', '{' + marker, headers);
  assert.equal(malformed.status, 400);
  const bad = await request(reportPath, 'POST', batch(...Array(21).fill(account(0, { [marker]: marker }))), headers);
  assert.equal(bad.status, 422);
  assert.equal(bad.data.issues.length, 20);
  const output = JSON.stringify([await request(path), await request(sourcesPath), malformed, bad, logs]);
  assert.ok(!output.includes(marker) && !output.includes(key) && !/key_?digest/i.test(output));
  let last;
  for (let i = 0; i < 31; i++) last = await request(reportPath, 'POST', {}, {});
  assert.equal(last.status, 429);
  assert.ok(Number(last.retry) > 0);
});

test('atomic attempt ordering, independent sources, stable identity, last-good retention and expiry', async t => {
  const { create, hub, request, advance, store, logs } = await setup(t);
  const initial = await hub.getStats();
  const a = await create({ accountLimit: 2 });
  const b = await create({ sourceName: 'Pool B' });
  const balance = account(0, { provider: 'deepseek', windows: [], balance: { amount: 0, currency: 'CNY' } });
  assert.equal((await a.send(account(), balance)).data.summary.created, 2);
  assert.equal((await b.send(account())).data.summary.created, 1);
  const after = await hub.getStats();
  const { providers } = after.limits;
  assert.equal(providers.length, 3);
  assert.equal(new Set(providers.map(p => p.accountKey)).size, 3);
  assert.equal(providers[1].windows.length, 1);
  assert.equal(providers[1].windows[0].remaining, 0);
  assert.equal(providers[0].reporting.staleAt, iso(900000));
  assert.equal(providers[0].reporting.expiresAt, iso(86400000));
  assert.equal(after.historyRevision, initial.historyRevision);
  assert.deepEqual(after.periods, initial.periods);
  assert.deepEqual(after.devices, initial.devices);
  assert.deepEqual((await hub.getStatsSummary()).limits, after.limits);
  assert.ok(!JSON.stringify([after, logs]).includes(a.key));
  assert.doesNotMatch(JSON.stringify([after, logs]), /slot-001|key_digest/);
  assert.equal(publicLimits(after.limits).providers.length, 0);
  assert.equal(syncLimits(after.limits).providers.length, 0);
  assert.equal(normalizeLimitProvider(providers[0]).reporting, undefined);
  assert.equal((await a.send(account())).data.summary.unchanged, 1);
  assert.equal((await a.send(account(0, { status: 'ok', observedAt: iso(0).replace('.000', '') }))).data.summary.unchanged, 1);
  assert.equal((await a.send(account(-1))).data.summary.outdated, 1);
  assert.strictEqual(hub.getCachedStats(), after);
  assert.equal((await a.send(account(1), { ...balance, displayName: 'Changed' })).status, 409);
  assert.equal(+store.reports[0].last_attempt_at, epoch);
  assert.equal((await a.send(account(0, { externalId: 'slot-002' }))).status, 409);
  assert.equal((await a.send(unavailable(5))).data.summary.updated, 1);
  assert.equal((await a.send(account(4))).data.summary.outdated, 1);
  const failed = (await hub.getStats()).limits.providers[0];
  assert.equal(failed.status, 'unavailable');
  assert.equal(failed.stale, true);
  assert.equal(failed.updatedAt, iso(0));
  assert.equal(failed.lastAttemptAt, iso(5));
  assert.equal(failed.windows[0].usedPercent, 25);
  advance(900000);
  assert.ok((await hub.getStatsSummary()).limits.providers.every(p => p.stale));
  assert.equal((await a.send(unavailable(900000))).status, 200);
  advance(86400000 - 900000);
  assert.equal((await hub.getStats()).limits.providers.length, 0);
  assert.equal((await a.send(account(86400000))).status, 200);
  assert.equal((await hub.getStats()).limits.providers[0].accountId, providers[0].accountId);
  await request(a.path, 'PATCH', { sourceName: 'Renamed', staleAfterSeconds: 120 });
  const renamed = (await hub.getStats()).limits.providers[0];
  assert.equal(renamed.reporting.sourceName, 'Renamed');
  assert.equal(renamed.reporting.staleAt, iso(86520000));
});

test('disable, rotate, revoke, reissue and cascade delete never change report ownership', async t => {
  const { store, request, create, hub } = await setup(t);
  const a = await create();
  assert.equal((await a.send(unavailable(0))).status, 200);
  const [failed] = (await hub.getStats()).limits.providers;
  assert.equal(failed.updatedAt, null);
  assert.deepEqual(failed.windows, []);
  const old = { sourceId: a.source.sourceId, version: 1, keyId: store.sources[0].key_id };
  const rotate = async () => (await request(a.path + '/rotate-key', 'POST')).data;
  const { key } = await rotate();
  assert.ok(key && key !== a.key);
  await assert.rejects(submit(store, old, [account(1)], new Date(epoch)), { code: 'invalid_reporting_key' });
  assert.equal((await a.send(account(1))).status, 401);
  const submitWith = key => request(reportPath, 'POST', batch(account(1)), { authorization: 'JiranQuota ' + key });
  await request(a.path, 'PATCH', { enabled: false });
  assert.equal((await submitWith(key)).status, 401);
  assert.equal((await hub.getStats()).limits.providers.length, 0);
  await request(a.path, 'PATCH', { enabled: true });
  assert.equal((await submitWith(key)).status, 200);
  const restored = (await hub.getStats()).limits.providers[0];
  assert.equal(restored.accountId, failed.accountId);
  assert.equal(restored.updatedAt, iso(1));
  assert.equal(restored.reporting.staleAt, iso(900001));
  assert.equal(restored.reporting.expiresAt, iso(86400001));
  await request(a.path + '/revoke-key', 'POST');
  assert.equal(store.sources[0].key_digest, null);
  assert.equal((await submitWith(key)).status, 401);
  assert.equal((await hub.getStats()).limits.providers.length, 0);
  assert.equal((await submitWith((await rotate()).key)).status, 200);
  assert.equal((await request(a.path, 'DELETE')).status, 200);
  assert.equal(store.reports.length, 0);
  assert.equal((await request(a.path)).status, 404);
});

test('deadline timer advances without writes, ages fallback data and stops cleanly', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: epoch });
  const store = memoryStore();
  const { manage } = require('../../src/hub/quotaReports/service');
  await manage(store, 'create', null, { sourceName: 'Pool' }, new Date(epoch));
  const source = store.sources[0];
  await submit(store, { sourceId: source.source_id, keyId: source.key_id, version: 1 },
    parseBatch(batch(account()), epoch), new Date(epoch));
  let count = 0;
  const summary = createReportSummary({ store, logger: {}, invalidate() { count++; } });
  summary.start();
  const read = async () => (await summary.combine({ providers: [] })).providers;
  assert.equal((await read())[0].stale, undefined);
  t.mock.timers.tick(900000);
  assert.equal(count, 1);
  assert.equal((await read())[0].stale, true);
  store.visible = async () => { throw new Error(); };
  summary.changed(false);
  assert.equal((await read())[0].stale, true);
  t.mock.timers.tick(86400000);
  await nextTurn();
  assert.deepEqual(await read(), []);
  await summary.stop();
  const final = count;
  t.mock.timers.tick(3600000);
  assert.equal(count, final);
});

test('full and slim SSE carry identical quota-only changes alongside managed accounts', { timeout: 10000 }, async t => {
  const { hub, create, base, owner, request } = await setup(t, { accountProbe: async () => {
    throw new Error('unexpected probe');
  } });
  const a = await create();
  hub.accountService.getLimitsSummary = async () => ({
    updatedAt: iso(-1), refreshMs: 300000, providers: [{ provider: 'codex', accountKey: 'managed', status: 'ok' }]
  });
  async function stream(suffix) {
    const abort = new AbortController();
    t.after(() => abort.abort());
    const response = await fetch(base + '/api/stats/stream' + suffix, { headers: owner, signal: abort.signal });
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffered = '';
    return async () => {
      while (!buffered.includes('\n\n')) {
        const chunk = await reader.read();
        assert.equal(chunk.done, false);
        buffered += chunk.value;
      }
      const end = buffered.indexOf('\n\n');
      const event = buffered.slice(0, end);
      buffered = buffered.slice(end + 2);
      return JSON.parse(event.split('data: ')[1]).stats.limits.providers;
    };
  }
  const full = await stream('');
  const slim = await stream('?detail=slim');
  assert.deepEqual(await full(), await slim());
  const builds = hub.getResourceMetrics().publisher.builds;
  await a.send(account());
  const providers = await full();
  assert.deepEqual(await slim(), providers);
  assert.deepEqual((await request('/api/stats')).data.limits.providers, providers);
  assert.deepEqual((await request('/api/stats/summary')).data.limits.providers, providers);
  assert.equal(providers.length, 2);
  assert.equal(providers[0].reporting, undefined);
  assert.equal(providers[1].reporting.sourceId, a.source.sourceId);
  assert.equal(JSON.stringify(providers).includes(a.key), false);
  await a.send(account());
  await a.send(account(-1));
  assert.equal(hub.getResourceMetrics().publisher.builds, builds + 1);
  await request(a.path + '/revoke-key', 'POST');
  assert.equal((await full()).length, 1);
  assert.equal((await slim()).length, 1);
});

test('the global report budget and weighted source admission are enforced atomically', async t => {
  const { create, store } = await setup(t);
  const { send } = await create({ accountLimit: 512 });
  const accounts = Array.from({ length: 100 }, (_, i) => account(0, { externalId: 'slot-' + i }));
  for (let i = 0; i < 10; i++) assert.equal((await send(...accounts)).status, 200);
  assert.equal((await send(...accounts)).status, 429);
  assert.equal(store.reports.length, 100);
  const other = await create({ accountLimit: 512 });
  for (let i = 0; i < 4; i++) {
    assert.equal((await other.send(...accounts.map(row => ({ ...row, externalId: row.externalId + '-' + i })))).status, 200);
  }
  assert.equal((await other.send(...accounts)).status, 409);
  assert.equal(store.reports.length, 500);
});

test('a delayed visibility query cannot restore a revoked source', async t => {
  const { store, create, request, hub } = await setup(t, { accountsEnabled: false });
  const source = await create();
  await source.send(account());
  const before = await hub.getStats();
  assert.equal(before.limits.providers.length, 1);
  const originalRead = store.visible;
  let resume;
  const blocked = new Promise(resolve => { resume = resolve; });
  store.visible = async now => {
    const snapshot = await originalRead(now);
    await blocked;
    return snapshot;
  };
  await source.send(account(1));
  const pending = hub.getStats();
  await nextTurn();
  store.visible = originalRead;
  await request(source.path + '/revoke-key', 'POST');
  const current = hub.getStatsSummary();
  resume();
  await pending;
  assert.deepEqual((await current).limits.providers, []);
  assert.deepEqual((await hub.getStats()).limits.providers, []);
});

test('failed-auth lockout rejects before store lookup', async t => {
  const { store, request, create } = await setup(t);
  const { key, headers } = await create();
  const wrongSecret = crypto.randomBytes(32).toString('base64url');
  const wrongHeaders = { authorization: 'JiranQuota ' + key.split('.')[0] + '.' + wrongSecret };
  let lookups = 0;
  const originalLookup = store.lookup.bind(store);
  store.lookup = async keyId => {
    lookups++;
    return originalLookup(keyId);
  };
  for (let i = 0; i < 30; i++) {
    assert.equal((await request(reportPath, 'POST', batch(account()), wrongHeaders)).status, 401);
  }
  assert.equal(lookups, 30);
  const lockedWrong = await request(reportPath, 'POST', batch(account()), wrongHeaders);
  assert.equal(lockedWrong.status, 429);
  assert.equal(lockedWrong.data.error, 'rate_limited');
  assert.ok(Number(lockedWrong.retry) > 0);
  const lockedValid = await request(reportPath, 'POST', batch(account()), headers);
  assert.equal(lockedValid.status, 429);
  assert.equal(lookups, 30, 'locked-out peers must not reach store.lookup');
});

test('strict JSON parsing rejects empty bodies and duplicate keys', async t => {
  const { request, create } = await setup(t);
  const { headers, path } = await create();
  for (const raw of [
    '',
    '   ',
    '{"schemaVersion":1,"schemaVersion":1,"accounts":[]}',
    '{"schemaVersion":1,"accounts":[{"externalId":"slot-001","provider":"codex","observedAt":"2026-12-27T08:30:00.000Z","windows":[{"kind":"session","usedPercent":25,"usedPercent":50}]}]}',
    '{"schemaVersion":1,"\\u0073chemaVersion":1,"accounts":[]}'
  ]) {
    const res = await request(reportPath, 'POST', raw, headers);
    assert.equal(res.status, 400);
    assert.equal(res.data.ok, false);
    assert.equal(res.data.error, 'invalid_json');
  }
  const emptyPatch = await request(path, 'PATCH', '');
  assert.equal(emptyPatch.status, 400);
  assert.equal(emptyPatch.data.error, 'invalid_json');
  const dupPatch = await request(path, 'PATCH', '{"sourceName":"A","sourceName":"B"}');
  assert.equal(dupPatch.status, 400);
  assert.equal(dupPatch.data.error, 'invalid_json');
});

test('failed authenticated report and management requests record sourceId in audit logs without leaking secrets', async t => {
  const { request, create, logs, base } = await setup(t);
  const { source, key, headers, path } = await create();
  const marker = 'secret-payload-marker';
  const badReport = await request(reportPath, 'POST', batch(account(0, { [marker]: marker })), headers);
  assert.equal(badReport.status, 422);
  const badPatch = await request(path, 'PATCH', { sourceName: 'https://invalid' });
  assert.equal(badPatch.status, 422);
  const missingId = crypto.randomUUID();
  const missingDelete = await request(sourcesPath + '/' + missingId, 'DELETE');
  assert.equal(missingDelete.status, 404);
  const parsedLogs = logs
    .filter(line => line.startsWith('[hub-quota] {'))
    .map(line => JSON.parse(line.slice('[hub-quota] '.length)));
  assert.ok(parsedLogs.some(entry => entry.action === 'report' && entry.sourceId === source.sourceId && entry.result === 'invalid_quota_report'));
  assert.ok(parsedLogs.some(entry => entry.action === 'manage' && entry.sourceId === source.sourceId && entry.result === 'invalid_quota_report'));
  assert.ok(parsedLogs.some(entry => entry.action === 'manage' && entry.sourceId === missingId && entry.result === 'not_found'));
  const serialized = JSON.stringify(logs);
  assert.ok(!serialized.includes(marker) && !serialized.includes(key));
  const corsCheck = await fetch(base + path, { method: 'OPTIONS' });
  assert.match(corsCheck.headers.get('access-control-allow-methods') || '', /\bPATCH\b/);
});

test('directory joins both origins without granting writes, leaking preferences or merging names', async t => {
  const { request, create } = await setup(t, {
    accountProbe: async provider => ({ provider, status: 'ok', windows: [{ kind: 'session', usedPercent: 96 }] })
  });
  const dir = '/api/account-directory';
  const pool = await create();
  await pool.send(account());
  const managed = await request('/api/accounts', 'POST', {
    name: 'Worker', provider: 'deepseek', credential: { apiKey: 'fixture' }
  });
  assert.equal(managed.status, 201);
  assert.equal((await request('/api/capabilities')).data.capabilities.accountDirectory, true);
  assert.equal((await request('/api/health')).data.capabilities.accountDirectory, undefined);
  assert.equal((await request(dir, 'GET', undefined, pool.headers)).status, 401);
  assert.equal((await request('/api/accounts')).data.accounts.length, 1);
  const items = (await request(dir)).data.accounts;
  assert.equal(items.length, 2);
  const [direct, reported] = items;
  assert.equal(direct.displayName, reported.displayName);
  assert.equal(direct.origin, 'managed');
  assert.equal(reported.origin, 'reported');
  assert.match(reported.id, /^reported_[a-f0-9-]+$/);
  assert.equal(reported.capabilities.editCredential, false);
  assert.equal(reported.capabilities.runFingerprint, false);
  assert.equal(reported.sourceName, 'Pool A');
  const pref = (a, patch) => request(dir + '/' + a.id + '/preferences', 'PATCH', patch);
  assert.equal((await pref(reported, { quotaIntervalMinutes: 5 })).status, 422);
  assert.equal((await pref(reported, { enabled: false })).status, 422);
  assert.equal((await pref(direct, { alias: 'Bad\nname' })).status, 422);
  assert.equal((await pref(direct, { quotaIntervalMinutes: 4 })).status, 422);
  assert.equal((await pref(direct, { alias: 'Local', quotaIntervalMinutes: 90, notifyLowQuota: true })).status, 200);
  assert.equal((await pref(reported, { alias: 'Member', note: 'Owner only' })).status, 200);
  await pool.send(account(1, { displayName: 'Renamed' }));
  const [a, b] = (await request(dir)).data.accounts;
  assert.equal(a.displayName, 'Local');
  assert.equal(Date.parse(a.nextRefreshAt) - Date.parse(a.lastSuccessAt), 90 * 60000);
  assert.deepEqual(a.alerts, ['low_quota']);
  assert.equal(b.id, reported.id);
  assert.equal(b.displayName, 'Member');
  assert.equal(b.preferences.note, 'Owner only');
  const stats = (await request('/api/stats')).data;
  assert.deepEqual(stats.limits.providers.map(p => p.displayName), ['Local', 'Member']);
  assert.doesNotMatch(JSON.stringify(stats), /Owner only/);
  await request(pool.path + '/revoke-key', 'POST');
  assert.equal((await request(dir + '/' + reported.id)).status, 404);
  assert.equal((await pref(reported, { alias: 'Hidden' })).status, 404);
});

test('v2 separates measurement clocks and keeps paid work, model evidence and source auth isolated', async t => {
  const { request, create, advance, repository } = await setup(t);
  const a = await create();
  const endpoint = '/api/account-reports';
  const dir = '/api/account-directory';
  const check = { requestedModel: 'model-a', status: 'degraded', kind: 'capability',
    checkedAt: iso(-500), expiresAt: iso(1000), confidence: 0.9, samples: 3 };
  const entry = { externalId: 'member', provider: 'codex', displayName: 'Member', state: 'active',
    quota: { observedAt: iso(0), windows: account().windows }, modelChecks: [check] };
  const send = (...accounts) => request(endpoint, 'POST', { schemaVersion: 2, accounts }, a.headers);
  assert.equal((await request(endpoint, 'POST', { schemaVersion: 2, accounts: [entry] })).status, 401);
  assert.equal((await a.send(account(0, { modelChecks: [] }))).status, 422);
  assert.equal((await send(entry)).data.summary.created, 1);
  assert.equal((await send(entry)).data.summary.unchanged, 1);
  const [record] = (await request(dir)).data.accounts;
  assert.deepEqual(record.alerts, ['degraded']);
  assert.equal(record.modelChecks[0].samples, 3);
  assert.equal((await send({ ...entry, quota: { ...entry.quota, observedAt: iso(10) }, modelChecks: [] })).status, 200);
  assert.equal((await send({ ...entry, modelChecks: [{ ...check, status: 'match' }] })).status, 409);
  for (const bad of [{ status: 'made_up' }, { confidence: 1.1 }, { reason: 'unsafe' },
    { reportedModel: 'sk-example' }, { samples: -1 }, { expiresAt: iso(-501) }]) {
    assert.equal((await send({ ...entry, modelChecks: [{ ...check, ...bad }] })).status, 422);
  }
  advance(1200);
  const snapshot = (await request(dir + '/' + record.id)).data.account;
  assert.equal(snapshot.modelChecks[0].status, 'expired');
  assert.equal(Boolean(snapshot.limits.stale), false);
  assert.deepEqual(snapshot.alerts, []);
  const next = { ...check, checkedAt: iso(1200), expiresAt: iso(2000), status: 'match' };
  const modelsOnly = { externalId: 'member', provider: 'codex', modelChecks: [next] };
  assert.equal((await send(modelsOnly)).data.summary.updated, 1);
  assert.equal((await send({ ...modelsOnly, externalId: 'another' })).data.summary.created, 1);
  assert.equal((await request(dir)).data.accounts.length, 2);
  assert.equal((await request('/api/stats')).data.limits.providers.length, 1);
  assert.equal((await request('/api/accounts')).data.accounts.length, 0);
  assert.doesNotMatch(JSON.stringify((await request('/api/stats')).data), /model-a|degraded|confidence/);
  const history = (await request(dir + '/' + record.id + '/history')).data.modelChecks;
  assert.deepEqual(history.map(r => r.status), ['match', 'degraded']);
  assert.equal(repository.accountRuns.size, 0);
  advance(1000);
  assert.equal((await request(dir)).data.accounts.length, 1);
  assert.equal((await request(dir + '?includeArchived=1')).data.accounts.length, 2);
  await request(a.path + '/revoke-key', 'POST');
  assert.equal((await request(dir + '/' + record.id + '/history')).status, 404);
});
