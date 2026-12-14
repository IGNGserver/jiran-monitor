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
