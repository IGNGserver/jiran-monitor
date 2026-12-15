'use strict';

const { historyRangeDetails } = require('../shared/rangeDetails');

// A pre-detail Hub returns two independent rankings (and empty nested maps).
// Its full, fleet-wide history can supply the joint rows for whole days only.
// Never replace a successful range with a local scan if this optional read fails.
async function hubRangePeriod(body, range, readHistory, signal) {
  const period = {
    totalTokens: Math.round(Number(body.totalTokens) || 0),
    costUsd: Number(body.costUsd) || 0,
    source: body.source,
    coverage: body.coverage || (body.truncated ? { head: body.headSource ? 'ledger' : 'missing' } : null),
    range,
    projects: {},
    sessions: {}
  };
  for (const key of [
    'clients', 'clientCosts', 'clientCredits', 'clientEstimated', 'clientMeasurements',
    'models', 'modelCosts', 'clientModels', 'clientModelCosts', 'metricAvailability',
    'cacheReadTokens', 'cacheWriteTokens', 'outputTokens',
    'clientCacheReads', 'clientCacheWrites', 'clientOutputs',
    'modelCacheReads', 'modelCacheWrites', 'modelOutputs'
  ]) {
    if (body[key] != null) period[key] = body[key];
  }
  if (body.source !== 'history_daily' || body.metricAvailability || !period.totalTokens
      || !range.coversFullDays || range.startDate !== body.startDate || range.endDate !== body.endDate
      || !period.clients || !period.models || Object.keys(period.clientModels || {}).length) return period;
  try {
    const history = await readHistory();
    const days = history.daily.filter(day => day.date >= range.startDate && day.date <= range.endDate);
    const details = historyRangeDetails(days, period);
    if (details) Object.assign(period, details);
  } catch (error) {
    if (signal?.aborted) throw signal.reason || error;
  }
  return period;
}

module.exports = { hubRangePeriod };
