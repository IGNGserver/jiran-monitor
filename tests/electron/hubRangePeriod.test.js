'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { hubRangePeriod } = require('../../src/electron/hubRangePeriod');
const { periodTokenMetrics, tokenMetricsForRow } = require('../../src/shared-ui/core/data');

const date = '2026-07-20';
const range = { startDate: date, endDate: date, coversFullDays: true };
const body = {
  source: 'history_daily', startDate: date, endDate: date,
  totalTokens: 100, clients: { codex: 80, claude: 20 }, models: { shared: 100 },
  clientModels: {}, clientModelCosts: {}
};
const day = {
  date, tokens: 100, tokenComponentsAvailable: true,
  outputTokens: 15, cacheReadTokens: 60, cacheWriteTokens: 5,
  perClient: { codex: { tokens: 80, outputTokens: 10, cacheReadTokens: 60, cacheWriteTokens: 5 },
    claude: { tokens: 20, outputTokens: 5 } },
  perModel: { shared: { tokens: 100, outputTokens: 15, cacheReadTokens: 60, cacheWriteTokens: 5 } },
  facts: [
    { client: 'codex', model: 'shared', tokens: 30, cost: 0.1 },
    { client: 'codex', model: 'shared', tokens: 50, cost: 0.2 },
    { client: 'claude', model: 'shared', tokens: 20 }
  ]
};

test('legacy Hub enriches only the requested days and preserves a shared model by tool', async () => {
  const period = await hubRangePeriod(body, range, () => ({ daily: [{ ...day, date: '2026-07-19' }, day] }));
  assert.deepEqual(period.clientModels, { codex: { shared: 80 }, claude: { shared: 20 } });
  assert.equal(period.clientModelCosts.claude.shared, null);
  assert.ok(Math.abs(period.clientModelCosts.codex.shared - 0.3) < 1e-9);
  assert.equal(periodTokenMetrics(period).outputTokens, 15);
  assert.equal(tokenMetricsForRow(period, 'client', 'codex', 80).cacheReadTokens, 60);
  assert.equal(tokenMetricsForRow(period, 'model', 'shared', 100).cacheWriteTokens, 5);
  let reads = 0;
  const forwarded = await hubRangePeriod({ ...body, ...period }, range, () => { reads++; });
  assert.equal(reads, 0);
  assert.deepEqual(forwarded, period);
});

test('no enrichment for partial hours, other sources, date mismatches or new responses', async () => {
  let reads = 0;
  const read = () => { reads++; };
  await hubRangePeriod(body, { ...range, coversFullDays: false }, read);
  await hubRangePeriod({ ...body, source: 'usage_events' }, range, read);
  await hubRangePeriod({ ...body, endDate: '2026-07-21' }, range, read);
  await hubRangePeriod({ ...body, metricAvailability: { components: false } }, range, read);
  assert.equal(reads, 0);
});

test('legacy enrichment rejects inconsistent totals and preserves the successful range on error', async () => {
  for (const read of [
    () => ({ daily: [{ ...day, tokens: 101 }] }),
    () => ({ daily: [{ ...day, perClient: { claude: 100 } }] }),
    () => ({ daily: [{ ...day, perModel: { other: 100 } }] }),
    () => { throw new Error('offline'); }
  ]) {
    const result = await hubRangePeriod(body, range, read);
    assert.equal(result.totalTokens, 100);
    assert.deepEqual(result.clientModels, {});
    assert.equal(result.outputTokens, undefined);
  }
  const controller = new AbortController();
  await assert.rejects(hubRangePeriod(body, range, () => {
    controller.abort();
    controller.signal.throwIfAborted();
  }, controller.signal), { name: 'AbortError' });
});

test('desktop rechecks a provisional device result and respects authoritative zero and revisions', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const file = require.resolve('../../src/electron/main.js');
  const source = fs.readFileSync(file, 'utf8');
  const latestHubStats = { historyRevision: 'one' };
  let total = null;
  let scans = 0;
  let calls = 0;
  const query = vm.runInNewContext('(' + source.slice(source.indexOf('async function fetchCustomRangeStats'),
    source.indexOf('// Sleep leaves the collection timer late')).trim() + ')', {
    require: require('node:module').createRequire(file), latestHubStats, hubRangePeriod, mode: 'sync', modeGeneration: 1,
    settings: { hubMode: 'client', deviceId: 'demo' }, localTodayKey: () => '2026-07-21', resolveFleetTimeZone: () => 'UTC',
    customRangeCache: new Map(), MAX_CUSTOM_RANGE_CACHE: 16, safeEffectiveHubConfig: () => ({ ok: true, url: 'https://test.invalid' }),
    URLSearchParams, fetch, HUB_REQUEST_TIMEOUT_MS: 1000, updateSyncHealth() {}, stableSyncFailureCode: () => 'offline',
    process, os: require('node:os'), trackedClientsForDevice: () => 'codex,devin-cloud', collectorRuntimeDeps: () => ({}), COLLECTOR_SCAN_TIMEOUT_MS: 1000,
    collectCustomRangeOnce: async ({ clients }) => {
      assert.equal(clients, 'codex,devin-cloud');
      scans++;
      return { period: { totalTokens: 10 } };
    },
    fetchBufferedWithTimeout: async (_, url) => {
      calls++;
      assert.equal(new URL(url).searchParams.get('to'), '2026-07-21T00:00:00Z');
      if (total == null) throw new Error('offline');
      return { ok: true, json: async () => ({ totalTokens: total, source: 'history_daily' }) };
    }
  });
  const input = { ...range, from: '2026-07-20T00:00:00Z', to: '2026-07-21T00:00:00Z' };
  assert.equal((await query(input)).period.source, 'local_fallback_after_hub_error');
  total = 0;
  assert.equal((await query(input)).period.totalTokens, 0);
  total = 50;
  assert.equal((await query(input)).period.totalTokens, 50);
  await query(input);
  assert.equal(calls, 3);
  latestHubStats.historyRevision = 'two';
  total = 70;
  assert.equal((await query(input)).period.totalTokens, 70);
  assert.equal(scans, 1);
});
