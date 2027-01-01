'use strict';

const { dayBoundaryMs, dayKeyOf, normalizeTimeZone } = require('../shared/fleetTimeZone');
const { RESERVED_DYNAMIC_KEYS, hasOwn, number } = require('./usageValues');
const { historyRangeDetails, liveRangeComponents, mergeRangeHead } = require('../shared/rangeDetails');

function safeDynamicKey(value, fallback = 'unknown') {
  const key = String(value ?? '').trim();
  return key && !RESERVED_DYNAMIC_KEYS.has(key.toLowerCase()) ? key : fallback;
}

function mapNumber(map, key) {
  return hasOwn(map, key) ? number(map[key]) : 0;
}

function emptyUsageRangePayload() {
  return {
    totalTokens: 0,
    costUsd: 0,
    clients: {},
    clientCosts: {},
    clientCredits: {},
    clientEstimated: {},
    clientMeasurements: {},
    estimated: false,
    models: {},
    modelCosts: {},
    clientModels: {},
    clientModelCosts: {}
  };
}

function rangeMeasurements(period = {}) {
  const result = { ...(period.clientMeasurements || {}) };
  const clients = new Set([
    ...Object.keys(period.clients || {}),
    ...Object.keys(period.clientCredits || {})
  ]);
  for (const client of clients) {
    const current = result[client] || {};
    if (!current.tokens) current.tokens = period.clientEstimated?.[client] === true ? 'estimated' : 'unknown';
    if (!current.costUsd) current.costUsd = period.clientEstimated?.[client] === true ? 'estimated' : 'unknown';
    const credits = number(period.clientCredits?.[client]);
    if (credits > 0) {
      current.meters = {
        ...(current.meters || {}),
        credits: { value: credits, provenance: 'exact' }
      };
    }
    result[client] = current;
  }
  return result;
}

function addRangeTokenCost(mapTokens, mapCosts, key, tokens, cost) {
  const id = safeDynamicKey(key);
  mapTokens[id] = mapNumber(mapTokens, id) + tokens;
  mapCosts[id] = mapNumber(mapCosts, id) + cost;
}

// Sum tokscale graph daily history for inclusive calendar day keys.
// History dates are local calendar days (YYYY-MM-DD), same family as the day/month
// tabs — never UTC-shift them. Hour precision is intentionally day-rounded so hub
// custom ranges match desktop tokscale --since/--until totals.
function aggregateHistoryRange(history, from, to, options = {}) {
  const result = emptyUsageRangePayload();
  let startDate = String(options.startDate || '').slice(0, 10);
  let endDate = String(options.endDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    // Legacy from/to Instant bounds: map to inclusive calendar days in the
    // caller's zone when one is supplied, else the Hub's calendar.
    const fromDate = from instanceof Date ? from : new Date(from);
    const toDate = to instanceof Date ? to : new Date(to);
    if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) return result;
    const keyOf = (d) => dayKeyOf(d, normalizeTimeZone(options.timeZone));
    startDate = keyOf(fromDate);
    // `to` is exclusive in the ISO API; the last included local day is the calendar
    // day of (to - 1ms), so a full-day [00:00, next-day 00:00) keeps one day key.
    const lastInclusive = new Date(Math.max(fromDate.getTime(), toDate.getTime() - 1));
    endDate = keyOf(lastInclusive);
    if (startDate > endDate) return result;
  }
  const days = [];
  result.matchedDays = 0;
  let coveredFrom = '';
  let coveredTo = '';
  for (const day of history?.daily || []) {
    const dayKey = String(day?.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) continue;
    if (dayKey < startDate || dayKey > endDate) continue;
    days.push(day);
    result.matchedDays += 1;
    if (!coveredFrom || dayKey < coveredFrom) coveredFrom = dayKey;
    if (!coveredTo || dayKey > coveredTo) coveredTo = dayKey;
    const tokens = Math.round(number(day.tokens));
    const cost = number(day.cost);
    result.totalTokens += tokens;
    result.costUsd += cost;
    for (const [client, value] of Object.entries(day.perClient || {})) {
      addRangeTokenCost(result.clients, result.clientCosts, client, Math.round(number(value?.tokens ?? value)), number(value?.cost));
    }
    for (const [model, value] of Object.entries(day.perModel || {})) {
      addRangeTokenCost(result.models, result.modelCosts, model, Math.round(number(value?.tokens ?? value)), number(value?.cost));
    }
  }
  // Report what the daily history actually covered. Without this a range that
  // reaches past the rolling window (< HISTORY_CAP_DAYS) returned only the
  // in-window days and presented them as the total for the whole range.
  Object.assign(result, historyRangeDetails(days, result) || {
    metricAvailability: { components: false, clientComponents: false, modelComponents: false }
  });
  result.requestedStart = startDate;
  result.requestedEnd = endDate;
  result.coveredFrom = coveredFrom;
  result.coveredTo = coveredTo;
  // A gap exists when the request starts before the oldest covered day. The end
  // cannot gap: daily history always includes today.
  result.truncated = Boolean(coveredFrom && startDate < coveredFrom);
  return result;
}

function parseRangeBound(raw, name) {
  const text = String(raw || '').trim();
  if (!text) {
    const error = new Error(`${name}_required`);
    error.code = 'invalid_range';
    throw error;
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) {
    const error = new Error(`${name}_invalid`);
    error.code = 'invalid_range';
    throw error;
  }
  return parsed;
}

function createUsageRangeService({ store, getStats, getHistory, resolvedFleetTimeZone, logger }) {
  // The Hub's calendar: the configured fleet zone when one is set, otherwise
  // this host's own zone (the historical behaviour).
  function hubDayKey(date = new Date()) {
    return dayKeyOf(date, resolvedFleetTimeZone);
  }

  function hubMonthKey(date = new Date()) {
    return hubDayKey(date).slice(0, 7);
  }

  function periodToUsageRangePayload(period) {
    return {
      ...liveRangeComponents(period),
      totalTokens: Math.round(number(period?.totalTokens)),
      costUsd: number(period?.costUsd),
      clients: { ...(period?.clients || {}) },
      clientCosts: { ...(period?.clientCosts || {}) },
      // Only the live-period branch can answer this: `usage_events` and the
      // daily history have no credit column until migration 006 lands, so a
      // range served from those sources reports no credits rather than a
      // partial total. Dropping a field the period actually carries would be a
      // silent data loss one level lower down.
      clientCredits: { ...(period?.clientCredits || {}) },
      clientEstimated: { ...(period?.clientEstimated || {}) },
      clientMeasurements: rangeMeasurements(period),
      estimated: period?.estimated === true,
      models: { ...(period?.models || {}) },
      modelCosts: { ...(period?.modelCosts || {}) },
      clientModels: period?.clientModels && typeof period.clientModels === 'object' ? period.clientModels : {},
      clientModelCosts: period?.clientModelCosts && typeof period.clientModelCosts === 'object' ? period.clientModelCosts : {}
    };
  }

  // The Hub's own clock is the *Hub host's*, not the caller's. A browser on the
  // other side of the world asked for its local `from`/`to`, so a legacy request
  // that names only instants may carry its IANA zone (`tz=`) and have the day
  // keys derived in that zone. An absent/invalid zone falls back to the Hub's
  // calendar (the fleet zone when configured), which is the historical behaviour
  // for same-zone callers.
  function normalizeRangeTimeZone(value) {
    return normalizeTimeZone(value);
  }

  function calendarDayKeyInZone(date, timeZone) {
    return dayKeyOf(date, normalizeRangeTimeZone(timeZone) || resolvedFleetTimeZone);
  }

  // The live fallback is for a cold fleet (history empty, no ledger rows). Which
  // live window it may answer with is decided by the *producers'* own
  // periodWindows keys, never by this host's clock: the aggregate `today`/`month`
  // is the sum of each device's own local window, so consulting the server's
  // calendar would refuse a perfectly good window whenever the caller or a
  // device sits in another zone.
  async function liveUsageRangeFromDevices(range) {
    const empty = { ...emptyUsageRangePayload(), source: 'live_periods' };
    if (!range?.ok) return empty;
    const stats = await getStats();
    const devices = Array.isArray(stats?.devices) ? stats.devices : [];
    const producerToday = new Set();
    const producerMonth = new Set();
    for (const device of devices) {
      const day = String(device?.periodWindows?.today?.key || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) producerToday.add(day);
      const month = String(device?.periodWindows?.month?.key || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(month)) producerMonth.add(month);
    }
    const startDate = String(range.startDate || '');
    const endDate = String(range.endDate || '');
    // A pre-periodWindows fleet has no producer windows to key on; keep the
    // historical best-effort behaviour rather than refusing a live window the
    // old contract used to answer. With a fleet calendar configured, "best
    // effort" is that calendar, not this host's zone.
    if (producerToday.size === 0) producerToday.add(hubDayKey());
    if (producerMonth.size === 0) producerMonth.add(hubMonthKey());
    let periodName = null;
    let source = 'live_periods';
    if (range.coversFullDays && range.isSameDay && producerToday.has(startDate)) {
      periodName = 'today';
      source = 'live_today';
    } else if (
      range.coversFullDays
      && startDate.slice(8) === '01'
      && startDate.slice(0, 7) === endDate.slice(0, 7)
      && producerMonth.has(startDate.slice(0, 7))
      && producerToday.has(endDate)
    ) {
      // Full-day span from the first of a producer-reported month through a
      // producer-reported today ≈ the live month window.
      periodName = 'month';
      source = 'live_month';
    }
    if (!periodName) return empty;
    // An expired peer may still advertise yesterday's key. Never substitute
    // another producer's live aggregate under that label.
    const key = periodName === 'today' ? startDate : startDate.slice(0, 7);
    if (devices.some(device => device.periods?.[periodName]?.totalTokens > 0
      && device.periodWindows?.[periodName]?.key && device.periodWindows[periodName].key !== key)) return empty;
    const period = stats?.periods?.[periodName];
    if (!period || number(period.totalTokens) <= 0) return empty;
    return { ...periodToUsageRangePayload(period), source };
  }
  // A range cache was evaluated and rejected: the ledger is append-only, but a
  // repository can be written outside this process (a test, a migration script,
  // a manual correction), and a cached answer would then claim to be the range
  // total while the source of truth disagrees. The window is a user action, not
  // a hot path; correctness wins over one saved query.
  async function getUsageRange(query = {}) {
    const params = query && typeof query === 'object' && !Array.isArray(query)
      ? query
      : {};
    const { normalizeCustomRange } = require('../shared/customRange');
    const calendar = normalizeRangeTimeZone(params.tz) || resolvedFleetTimeZone;
    let range;
    let from;
    let to;

    if (params.startDate || params.endDate || params.since || params.until) {
      range = normalizeCustomRange({
        startDate: params.startDate || params.since,
        endDate: params.endDate || params.until,
        startHour: params.startHour ?? 0,
        endHour: params.endHour ?? 23
      });
      if (!range.ok) {
        const error = new Error(range.error || 'invalid_range');
        error.code = 'invalid_range';
        throw error;
      }
      // A caller that sends both the labels and the instants is stating its own
      // absolute window; use it for the event ledger and head-fill so those
      // sources are not re-derived against the Hub host's clock. `range` still
      // carries the labels, which is what `history_daily` aggregates on.
      if (params.from && params.to) {
        from = parseRangeBound(params.from, 'from');
        to = parseRangeBound(params.to, 'to');
        if (!(from.getTime() < to.getTime())) {
          const error = new Error('from_must_be_before_to');
          error.code = 'invalid_range';
          throw error;
        }
      } else {
        from = new Date(range.startMs);
        to = new Date(range.endMs + 1);
      }
    } else {
      from = parseRangeBound(params.from, 'from');
      to = parseRangeBound(params.to, 'to');
      if (!(from.getTime() < to.getTime())) {
        const error = new Error('from_must_be_before_to');
        error.code = 'invalid_range';
        throw error;
      }
      const timeZone = normalizeRangeTimeZone(params.tz);
      const startDate = calendarDayKeyInZone(from, timeZone);
      const lastInclusive = new Date(Math.max(from.getTime(), to.getTime() - 1));
      const endDate = calendarDayKeyInZone(lastInclusive, timeZone);
      range = normalizeCustomRange({
        startDate,
        endDate,
        startHour: 0,
        endHour: 23
      });
      if (!range.ok) {
        const error = new Error(range.error || 'invalid_range');
        error.code = 'invalid_range';
        throw error;
      }
    }

    // Prefer tokscale graph daily history (same scan family as day/month tabs and
    // Home trends). usage_events attribute deltas by lastUsedAt and can dump
    // all-time counters into recent windows on first ingest / counter reset.
    const history = await getHistory(range);
    const historyAgg = aggregateHistoryRange(history, from, to, {
      startDate: range.startDate,
      endDate: range.endDate,
      timeZone: resolvedFleetTimeZone
    });
    if (history.livePeriod && history.livePeriod.totalTokens >= historyAgg.totalTokens) {
      return {
        from: from.toISOString(), to: to.toISOString(),
        startDate: range.startDate, endDate: range.endDate,
        startHour: range.startHour, endHour: range.endHour,
        source: range.isSameDay ? 'live_today' : 'live_month',
        ...periodToUsageRangePayload(history.livePeriod)
      };
    }
    if (number(historyAgg.matchedDays) > 0 || number(historyAgg.totalTokens) > 0) {
      const { matchedDays, ...payload } = historyAgg;
      const response = {
        from: from.toISOString(),
        to: to.toISOString(),
        startDate: range.startDate,
        endDate: range.endDate,
        startHour: range.startHour,
        endHour: range.endHour,
        source: 'history_daily',
        coverage: { dailyFrom: historyAgg.coveredFrom, dailyTo: historyAgg.coveredTo,
          head: historyAgg.truncated ? 'missing' : 'not-needed' },
        ...payload
      };
      // The daily history is a rolling window, so a request that reaches further
      // back was silently answered with only the in-window days. Fill the
      // uncovered head from the append-only ledger and say so, instead of
      // presenting a partial total as the whole range.
      if (historyAgg.truncated && historyAgg.coveredFrom && typeof store.aggregateUsageRange === 'function') {
        const uncoveredTo = new Date(Math.min(to.getTime(), dayBoundaryMs(historyAgg.coveredFrom, calendar)));
        if (uncoveredTo.getTime() > from.getTime()) {
          try {
            const head = await store.aggregateUsageRange({ from, to: uncoveredTo });
            if (number(head.eventCount) > 0) {
              const merged = { ...emptyUsageRangePayload(), ...payload };
              merged.totalTokens = number(payload.totalTokens) + number(head.totalTokens);
              merged.costUsd = number(payload.costUsd) + number(head.costUsd);
              // `head.clientCredits` is deliberately not merged. Only the
              // ledger-covered head has credits — the daily-history graph has no
              // credit concept — so publishing the head's share as the range's
              // total would repeat exactly the partial-as-whole error this block
              // exists to fix. The answer keeps reporting no credits at all.
              for (const mapName of ['clients', 'clientCosts', 'models', 'modelCosts']) {
                merged[mapName] = { ...(payload[mapName] || {}) };
                for (const [key, value] of Object.entries(head[mapName] || {})) {
                  merged[mapName][key] = number(merged[mapName][key]) + number(value);
                }
              }
              response.totalTokens = merged.totalTokens;
              response.costUsd = merged.costUsd;
              response.clients = merged.clients;
              response.clientCosts = merged.clientCosts;
              response.models = merged.models;
              response.modelCosts = merged.modelCosts;
              mergeRangeHead(response, head);
              response.source = 'history_daily+usage_events';
              response.headSource = 'usage_events';
              response.coverage.head = 'ledger';
            }
          } catch (error) {
            if (error.code === 'usage_precision_unavailable') throw error;
            logger.warn?.(`[hub-range] head fill failed: ${error?.message || error}`);
          }
        }
      }
      return response;
    }

    const eventsAgg = typeof store.aggregateUsageRange === 'function'
      ? await store.aggregateUsageRange({ from, to })
      : { ...emptyUsageRangePayload(), eventCount: 0 };
    if (number(eventsAgg.eventCount) > 0) {
      return {
        from: from.toISOString(),
        to: to.toISOString(),
        startDate: range.startDate,
        endDate: range.endDate,
        startHour: range.startHour,
        endHour: range.endHour,
        source: 'usage_events',
        totalTokens: Math.round(number(eventsAgg.totalTokens)),
        costUsd: number(eventsAgg.costUsd),
        clients: eventsAgg.clients || {},
        clientCosts: eventsAgg.clientCosts || {},
        clientCredits: eventsAgg.clientCredits || {},
        clientMeasurements: rangeMeasurements({
          clients: eventsAgg.clients,
          clientCredits: eventsAgg.clientCredits
        }),
        models: eventsAgg.models || {},
        modelCosts: eventsAgg.modelCosts || {},
        clientModels: eventsAgg.clientModels || {},
        clientModelCosts: eventsAgg.clientModelCosts || {}
      };
    }

    // Graph history and usage_events can both be empty while live device
    // snapshots still have today/month totals (cold start, history disabled,
    // or first ingest). Reuse those periods for matching full-day windows so
    // custom-range surfaces do not go blank while Day/Month tabs still work.
    const live = await liveUsageRangeFromDevices(range);
    if (number(live.totalTokens) > 0) {
      return {
        from: from.toISOString(),
        to: to.toISOString(),
        startDate: range.startDate,
        endDate: range.endDate,
        startHour: range.startHour,
        endHour: range.endHour,
        ...live
      };
    }

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      startDate: range.startDate,
      endDate: range.endDate,
      startHour: range.startHour,
      endHour: range.endHour,
      source: 'history_daily',
      ...emptyUsageRangePayload()
    };
  }

  return { getUsageRange };
}

module.exports = { createUsageRangeService, aggregateHistoryRange, emptyUsageRangePayload };
