'use strict';

const { addPeriodInto, emptyPeriod } = require('../shared/usage');
const { liveRangeComponents } = require('../shared/rangeDetails');
const { aggregateHistoryRange } = require('./usageRange');

// Adapt a snapshot to the daily range reducer. Only joint observations may
// supply client/model pairs. A missing component split stays unknown.
function snapshotDay(date, period) {
  const { metricAvailability: available } = liveRangeComponents(period);
  function axis(prefix) {
    return Object.fromEntries(Object.entries(period[prefix + 's']).map(([key, tokens]) => [key, {
      tokens,
      cost: period[prefix + 'Costs'][key] || 0,
      tokenComponentsAvailable: available[prefix + 'Components'],
      outputTokens: period[prefix + 'Outputs'][key] || 0,
      cacheReadTokens: period[prefix + 'CacheReads'][key] || 0,
      cacheWriteTokens: period[prefix + 'CacheWrites'][key] || 0
    }]));
  }
  return {
    date, tokens: period.totalTokens, cost: period.costUsd,
    tokenComponentsAvailable: available.components,
    outputTokens: period.outputTokens, cacheReadTokens: period.cacheReadTokens, cacheWriteTokens: period.cacheWriteTokens,
    perClient: axis('client'), perModel: axis('model'),
    facts: Object.entries(period.clientModels).flatMap(([client, models]) =>
      Object.entries(models).map(([model, tokens]) => ({
        date, client, model, tokens, cost: period.clientModelCosts[client]?.[model] ?? null
      })))
  };
}

// Preserve session/project detail and native meters from the producer. The
// graph can supply a higher count after source deletion, but cannot recreate
// sessions. Never pair a corrected total with the old component breakdown.
function withDailyTotals(period, daily, startDate, endDate) {
  const total = daily.reduce((sum, row) => sum + Number(row.tokens || 0), 0);
  if (total <= period.totalTokens) return period;
  const result = aggregateHistoryRange({ daily }, null, null, { startDate, endDate });
  const corrected = {
    ...period, totalTokens: result.totalTokens, costUsd: result.costUsd,
    capabilities: { ...period.capabilities, tokenComponents: result.metricAvailability.components },
    outputTokens: result.outputTokens || 0, cacheReadTokens: result.cacheReadTokens || 0,
    cacheWriteTokens: result.cacheWriteTokens || 0,
    unclassifiedTokens: result.metricAvailability.components ? 0 : result.totalTokens,
    clientModels: result.clientModels, clientModelCosts: result.clientModelCosts
  };
  for (const prefix of ['client', 'model']) {
    for (const suffix of ['s', 'Costs', 'Outputs', 'CacheReads', 'CacheWrites']) {
      corrected[prefix + suffix] = result[prefix + suffix] || {};
    }
    corrected[prefix + 'UnclassifiedTokens'] = result.metricAvailability[prefix + 'Components']
      ? {} : { ...result[prefix + 's'] };
  }
  return corrected;
}

// Read model only. Do not feed these derived counters back into the ingest
// baseline, the ledger or the durable history. A sparse archive is a lower
// bound and must never erase a more complete month from the producer.
function reconcileCalendarPeriods(record) {
  const key = record.periodWindows?.today?.key;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '')) return record;
  const { periods } = record;
  const start = key.slice(0, 8) + '01';
  const days = (record.history?.daily || []).filter(day => day.date >= start && day.date <= key);
  const archived = days.find(day => day.date === key);
  let today = archived ? withDailyTotals(periods.today, [archived], key, key) : periods.today;
  let month = periods.month;
  if (record.periodWindows.month?.key === key.slice(0, 7)) {
    // The two serial scans can straddle a write even on day one.
    if (key === start && month.totalTokens > today.totalTokens) {
      today = withDailyTotals(today, [snapshotDay(key, month)], key, key);
    }
    const closed = days.filter(day => day.date < key);
    const floor = closed.reduce((sum, day) => sum + Number(day.tokens || 0), today.totalTokens);
    if (floor > month.totalTokens) {
      closed.push(archived && archived.tokens >= today.totalTokens ? archived : snapshotDay(key, today));
      month = withDailyTotals(month, closed, start, key);
    }
  }
  return today === periods.today && month === periods.month ? record : { ...record, periods: { ...periods, today, month } };
}

// A full producer window also carries native meters that daily rows lack.
// Require a matching current day even on a month query so an old end date
// cannot accidentally include the rest of the month.
function matchingPeriod(records, range, at) {
  const month = range.endDate.slice(0, 7);
  if (!range.isSameDay && range.startDate !== month + '-01') return null;
  const name = range.isSameDay ? 'today' : 'month';
  const total = emptyPeriod();
  let current = false;
  for (const record of records) {
    const windows = record.periodWindows;
    const today = windows?.today;
    if (Date.parse(today?.endsAt) > at) {
      if (today.key !== range.endDate) return null;
      current = true;
    }
    const period = record.periods[name];
    if (!period.totalTokens) continue;
    if (!windows?.[name]) return null;
    if (Date.parse(windows[name].endsAt) <= at) continue;
    if (windows[name].key !== (range.isSameDay ? range.endDate : month)) return null;
    addPeriodInto(total, period, { omitSessionDetail: true });
  }
  return current && total.totalTokens > 0 ? total : null;
}

// Replace only the affected dates, device by device. The cached aggregate can
// include offline peers with no live window. Keep their day in the replacement.
function rangeHistory(history, records, range, at) {
  if (!range.coversFullDays) return history;
  const livePeriod = matchingPeriod(records, range, at);
  const replacements = new Map();
  for (const record of records) {
    const window = record.periodWindows?.today;
    const key = window?.key;
    if (!key || key < range.startDate || key > range.endDate || !(Date.parse(window.endsAt) > at)) continue;
    const live = record.periods.today;
    if (!(live.totalTokens > 0)) continue;
    const archived = record.history?.daily?.find(day => day.date === key);
    if (live.totalTokens <= (archived?.tokens || 0)) continue;
    if (!replacements.has(key)) replacements.set(key, new Map());
    replacements.get(key).set(record, snapshotDay(key, live));
  }
  if (!replacements.size) return { daily: history.daily, livePeriod };
  const daily = history.daily.filter(day => !replacements.has(day.date));
  for (const [key, updates] of replacements) {
    for (const record of records) {
      const day = updates.get(record) || record.history?.daily?.find(row => row.date === key);
      if (day) daily.push(day);
    }
  }
  return { daily, livePeriod };
}

module.exports = { reconcileCalendarPeriods, rangeHistory };
