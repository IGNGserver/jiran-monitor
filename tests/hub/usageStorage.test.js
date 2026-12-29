'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createHub } = require('../../src/hub/server');
const { MemoryRepository } = require('./memory-repository');
const { parsePolicy, cutoffs, oneBatch } = require('../../src/hub/usageStorage');
const { groupRows, sqlAmount } = require('../../src/hub/usageRollups');
const { createUsageAnalyticsService } = require('../../src/hub/usage-analytics');

const policy = { enabled: true, rawDays: 30, hourlyDays: 180, includeDeleted: true };

test('retention uses whole UTC days, validates both levels and permits permanent hours', () => {
  for (const p of [null, {}, ...[{ enabled: 1 }, { rawDays: 0 }, { rawDays: 2.5 }, { hourlyDays: 29 },
    { hourlyDays: 3651 }, { includeDeleted: 'false' }].map(patch => ({ ...policy, ...patch }))]) {
    assert.throws(() => parsePolicy(p), /invalid_storage_policy/);
  }
  const times = cutoffs(parsePolicy({ ...policy, hourlyDays: 0 }), Date.parse('2026-03-31T17:00Z'));
  assert.equal(times.hour.toISOString(), '2026-03-01T00:00:00.000Z');
  assert.equal(times.day, null);
});

test('integer scaling, DST day boundaries and distinct dimensions survive folds', () => {
  function event(time, id = '1') {
    return { first_at: new Date(time), last_at: new Date(time), dimension_id: id, event_count: 1,
      input_tokens: '9007199254740993', output_tokens: '2', reasoning_tokens: '9', cache_read_tokens: '3',
      cache_write_tokens: '4', message_count_delta: 2, cost_usd: '12345678901234567890', credits: '1' };
  }
  const rows = [event('2026-11-01T05:30Z'), event('2026-11-01T06:30Z'), event('2026-11-01T06:30Z', '2')];
  const hours = groupRows(rows, 'hour', 'America/New_York');
  assert.equal(hours.size, 3);
  const days = [...groupRows([...hours.values()], 'day', 'America/New_York').values()];
  assert.equal(days.length, 2);
  assert.equal(days[0].bucket_at.toISOString(), '2026-11-01T04:00:00.000Z');
  assert.equal(days[0].input_tokens, 18014398509481986n);
  assert.equal(sqlAmount(days[0].cost_usd, 'cost_usd'), '2469135780.2469135780');
  assert.equal(sqlAmount(days[0].credits, 'credits'), '0.0000000002');
});

test('failed compaction rolls back, unlocks and never discards raw events', async () => {
  const calls = [];
  const connection = {
    async query(sql) {
      calls.push(sql);
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (sql.includes('SELECT * FROM usage_storage_policy')) {
        return [[{ enabled: 1, raw_days: 30, hourly_days: 180, include_deleted: 1 }]];
      }
      return [[]];
    },
    async execute(sql) {
      if (sql.includes('FROM usage_events')) throw new Error('read_failed');
      return [[{ deleted_at: null }]];
    },
    beginTransaction() {}, rollback() { calls.push('rollback'); }, release() { calls.push('release'); }
  };
  await assert.rejects(oneBatch({ getConnection: () => connection }, policy, {
    deviceId: 'd', grain: 'hour', includeDeleted: true, cutoff: new Date()
  }), /read_failed/);
  assert.equal(calls.some(sql => sql.includes('DELETE')), false);
  assert.equal(calls.at(-3), 'rollback');
  assert.match(calls.at(-2), /RELEASE_LOCK/);
  assert.equal(calls.at(-1), 'release');
});

test('hourly analytics cannot silently assign a retained day to one hour', async () => {
  const store = { queryUsageDailyFacts() {}, queryUsageEventAnalytics: async () => ({
    rows: [{ daily: 1, hour_bucket: '2026-01-01 01:00:00.000' }]
  }) };
  await assert.rejects(createUsageAnalyticsService({ store }).query(new URLSearchParams({
    startDate: '2026-01-01', endDate: '2026-01-01', bucket: 'hour'
  })), { code: 'usage_precision_unavailable', status: 422 });
});

test('only an authenticated secure owner can preview and run a saved policy once', async t => {
  const row = { enabled: 0, raw_days: 30, hourly_days: 180, include_deleted: 1, processed: 0 };
  const pool = {
    async query(sql) {
      if (sql.includes('SELECT * FROM usage_storage_policy')) return [[row]];
      if (sql.includes('MIN(id)')) return [[{ lo: null }]];
      return [[]];
    },
    async execute(sql, args) {
      if (sql.includes('SET enabled')) row.enabled = Number(args[0]);
      return [[{ n: 0 }]];
    }
  };
  const hub = createHub({ pool, repository: new MemoryRepository(), secret: 'fixture', trustProxy: true,
    port: 0, host: '127.0.0.1', logger: { info() {}, warn() {}, error() {} } });
  await hub.start();
  t.after(() => hub.stop());
  async function call(path, body, headers = {}) {
    const res = await fetch(`http://127.0.0.1:${hub.server.address().port}/api/${path}`, {
      method: body ? path === 'storage' ? 'PUT' : 'POST' : 'GET',
      headers: { authorization: 'Bearer fixture', 'x-forwarded-proto': 'https', 'content-type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, data: await res.json() };
  }
  assert.equal((await call('health')).data.capabilities.hubStorage, undefined);
  assert.equal((await call('capabilities')).data.capabilities.hubStorage, true);
  assert.equal((await call('storage', null, { authorization: '' })).status, 401);
  assert.equal((await call('storage', null, { 'x-forwarded-proto': 'http' })).status, 403);
  assert.equal((await call('storage')).data.policy.enabled, false);
  assert.equal((await call('storage', {})).status, 400);
  const stale = await call('storage/preview', policy);
  assert.equal((await call('storage', policy)).status, 200);
  assert.equal((await call('storage/run', { token: stale.data.token })).status, 409);
  const { token } = (await call('storage/preview', policy)).data;
  assert.ok(token);
  assert.equal((await call('storage/run', { token })).status, 202);
  assert.equal((await call('storage/run', { token })).status, 409);
});
