'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { readJson, sharedDataDir, writeJsonAtomic } = require('./config');
const { isTeamUsageClient } = require('./clientTracking');
const { num, sumOutputTokens, sumTokens } = require('./history');

const ARCHIVE_VERSION = 2;
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function observationKey(value) {
  return JSON.stringify([
    String(value?.client || 'unknown'),
    String(value?.modelId || value?.model || value?.model_id || 'unknown')
  ]);
}

function normalizeObservation(value) {
  if (!value || typeof value !== 'object') return null;
  const client = String(value.client || 'unknown');
  const modelId = String(value.modelId || value.model || value.model_id || 'unknown');
  const tokens = Math.max(0, Math.round(num(value.tokens)));
  const cost = Math.max(0, num(value.cost));
  const messages = Math.max(0, Math.round(num(value.messages)));
  const reasoningTokens = Math.max(0, Math.round(num(value.reasoningTokens ?? value.reasoning_tokens)));
  const cacheReadTokens = Math.min(tokens, Math.max(0, Math.round(num(value.cacheReadTokens ?? value.cache_read_tokens))));
  const cacheWriteTokens = Math.min(tokens - cacheReadTokens, Math.max(0, Math.round(num(value.cacheWriteTokens ?? value.cache_write_tokens))));
  const outputTokens = Math.min(tokens - cacheReadTokens - cacheWriteTokens, Math.max(0, Math.round(num(value.outputTokens ?? value.output_tokens))));
  const unclassifiedTokens = Math.min(
    tokens - cacheReadTokens - cacheWriteTokens - outputTokens,
    Math.max(0, Math.round(num(value.unclassifiedTokens ?? value.unclassified_tokens)))
  );
  const tokenComponentsAvailable = value.tokenComponentsAvailable === true
    && unclassifiedTokens === 0;
  if (tokens === 0 && cost === 0 && messages === 0) return null;
  return {
    client,
    modelId,
    ...(String(value.providerId || value.provider_id || '').trim()
      ? { providerId: String(value.providerId || value.provider_id).trim() }
      : {}),
    tokens,
    cost,
    messages,
    ...(cacheReadTokens > 0 ? { cacheReadTokens } : {}),
    ...(cacheWriteTokens > 0 ? { cacheWriteTokens } : {}),
    ...(outputTokens > 0 ? { outputTokens } : {}),
    ...(unclassifiedTokens > 0 ? { unclassifiedTokens } : {}),
    ...(tokenComponentsAvailable ? { tokenComponentsAvailable: true } : {}),
    ...(reasoningTokens > 0 ? { reasoningTokens } : {})
  };
}

function normalizeDay(value, fallbackDate = '', options = {}) {
  const date = String(value?.date || fallbackDate).slice(0, 10);
  if (!DAY_KEY_RE.test(date)) return null;
  const observations = {};
  const source = Array.isArray(value?.observations)
    ? value.observations
    : Object.values(value?.observations || {});
  for (const raw of source) {
    const observation = normalizeObservation(raw);
    // Apply after live totals have been reconciled, so omitted team tokens
    // cannot reappear as an "unknown" personal client.
    if (!observation || isTeamUsageClient(observation.client)) continue;
    observations[observationKey(observation)] = observation;
  }
  if (Object.keys(observations).length === 0 && num(value?.activeTimeMs) <= 0) return null;
  const legacyVersion = Number(value?.legacyVersion || options.legacyVersion || 0) === 1 ? 1 : 0;
  return {
    date,
    activeTimeMs: Math.max(0, Math.round(num(value?.activeTimeMs))),
    observations,
    ...(legacyVersion === 1 ? { legacyVersion: 1 } : {})
  };
}

function normalizeDailyHistoryArchive(value) {
  const normalized = { version: ARCHIVE_VERSION, days: {} };
  const legacyArchiveVersion = Number(value?.version) === 1 ? 1 : 0;
  const source = value?.days && typeof value.days === 'object' ? value.days : {};
  for (const [date, rawDay] of Object.entries(source)) {
    const day = normalizeDay(rawDay, date, { legacyVersion: legacyArchiveVersion });
    if (day) normalized.days[day.date] = day;
  }
  const liveSource = value?.liveDays && typeof value.liveDays === 'object' ? value.liveDays : {};
  const liveDays = {};
  for (const [date, rawDay] of Object.entries(liveSource)) {
    const day = normalizeDay(rawDay, date, { legacyVersion: legacyArchiveVersion });
    if (day) liveDays[day.date] = day;
  }
  if (Object.keys(liveDays).length > 0) normalized.liveDays = liveDays;
  return normalized;
}

function graphsArray(graphs) {
  return (Array.isArray(graphs) ? graphs : [graphs]).filter((graph) => graph && typeof graph === 'object');
}

function observationsFromGraphs(graphs, teamRows) {
  const days = new Map();
  for (const graph of graphsArray(graphs)) {
    for (const row of (Array.isArray(graph.contributions) ? graph.contributions : [])) {
      const date = String(row?.date || '').slice(0, 10);
      if (!DAY_KEY_RE.test(date)) continue;
      const day = days.get(date) || { date, activeTimeMs: 0, observations: {} };
      day.activeTimeMs += Math.max(0, Math.round(num(row.activeTimeMs ?? row.active_time_ms)));
      for (const raw of (Array.isArray(row?.clients) ? row.clients : [])) {
        const rawTokens = raw?.tokens || {};
        const hasComponentEvidence = [
          rawTokens.cacheRead, rawTokens.cache_read,
          rawTokens.cacheWrite, rawTokens.cache_write,
          rawTokens.output,
          rawTokens.reasoning,
          raw?.unclassifiedTokens, raw?.unclassified_tokens
        ].some((value) => num(value) > 0);
        const candidate = normalizeObservation({
          ...raw,
          tokens: sumTokens(raw?.tokens),
          reasoningTokens: raw?.tokens?.reasoning,
          ...(raw?.tokenComponentsAvailable === true || hasComponentEvidence
            ? { tokenComponentsAvailable: raw?.tokenComponentsAvailable !== false }
            : {}),
          cacheReadTokens: raw?.tokens?.cacheRead ?? raw?.tokens?.cache_read,
          cacheWriteTokens: raw?.tokens?.cacheWrite ?? raw?.tokens?.cache_write,
          outputTokens: sumOutputTokens(raw?.tokens)
        });
        if (!candidate) continue;
        let observations = day.observations;
        if (isTeamUsageClient(candidate.client)) {
          if (!teamRows) continue;
          if (!teamRows.has(date)) teamRows.set(date, {});
          observations = teamRows.get(date);
        }
        const key = observationKey(candidate);
        const previous = observations[key];
        if (!previous) {
          observations[key] = candidate;
          continue;
        }
        observations[key] = normalizeObservation({
          ...candidate,
          providerId: candidate.providerId || previous.providerId,
          tokens: previous.tokens + candidate.tokens,
          cost: previous.cost + candidate.cost,
          messages: previous.messages + candidate.messages,
          reasoningTokens: num(previous.reasoningTokens) + num(candidate.reasoningTokens),
          ...(previous.tokenComponentsAvailable || candidate.tokenComponentsAvailable
            ? { tokenComponentsAvailable: true }
            : {})
        });
      }
      days.set(date, day);
    }
  }
  return days;
}

function shouldReplaceObservation(previous, incoming) {
  if (!previous) return true;
  if (incoming.tokens !== previous.tokens) return incoming.tokens > previous.tokens;
  if (incoming.messages !== previous.messages) return incoming.messages > previous.messages;
  // Equal usage can legitimately receive corrected pricing or richer metadata.
  // Replace the whole observation so token and cost values always share a source.
  return true;
}

function captureDailyHistoryArchive(existingArchive, graphs, options = {}) {
  const archive = normalizeDailyHistoryArchive(existingArchive);
  const todayKey = String(options.todayKey || '').slice(0, 10);
  const hasTodayKey = DAY_KEY_RE.test(todayKey);
  const incomingDays = observationsFromGraphs(graphs);

  for (const [date, incoming] of incomingDays) {
    if (hasTodayKey && date > todayKey) continue;
    const previous = archive.days[date] || { date, activeTimeMs: 0, observations: {} };
    const replaceLegacyDay = previous.legacyVersion === 1;
    const next = {
      date,
      activeTimeMs: Math.max(previous.activeTimeMs, incoming.activeTimeMs),
      observations: { ...previous.observations }
    };
    for (const [key, observation] of Object.entries(incoming.observations)) {
      if (replaceLegacyDay || shouldReplaceObservation(previous.observations[key], observation)) {
        next.observations[key] = observation;
      }
    }
    const normalized = normalizeDay(next, date);
    if (normalized) archive.days[date] = normalized;
    if (archive.liveDays?.[date]?.legacyVersion === 1) {
      delete archive.liveDays[date];
      if (Object.keys(archive.liveDays).length === 0) delete archive.liveDays;
    }
  }

  // Presentation and sync windows are intentionally applied later by
  // normalizeHistory(). The local archive keeps every observed past day so a
  // future year selector can read it without depending on source transcripts.
  if (hasTodayKey) {
    for (const date of Object.keys(archive.days)) {
      if (date > todayKey) delete archive.days[date];
    }
  }
  return archive;
}

function periodLiveDay(period, date) {
  if (!period || typeof period !== 'object' || !DAY_KEY_RE.test(date)) return null;
  const observations = new Map();
  const addObservation = (client, modelId, tokens, cost) => {
    const observation = {
      client,
      modelId,
      tokens: Math.max(0, Math.round(num(tokens))),
      cost: Math.max(0, num(cost)),
      messages: 0
    };
    const key = observationKey(observation);
    const previous = observations.get(key);
    if (!previous) {
      observations.set(key, observation);
      return;
    }
    previous.tokens += observation.tokens;
    previous.cost += observation.cost;
  };
  const clientModels = period.clientModels && typeof period.clientModels === 'object'
    ? period.clientModels
    : {};
  const clientModelCosts = period.clientModelCosts && typeof period.clientModelCosts === 'object'
    ? period.clientModelCosts
    : {};
  const clients = period.clients && typeof period.clients === 'object' ? period.clients : {};
  const clientCosts = period.clientCosts && typeof period.clientCosts === 'object' ? period.clientCosts : {};
  const clientIds = new Set([...Object.keys(clientModels), ...Object.keys(clients), ...Object.keys(clientCosts)]);

  for (const client of clientIds) {
    const models = clientModels[client] && typeof clientModels[client] === 'object'
      ? clientModels[client]
      : {};
    const modelIds = Object.keys(models);
    let modeledTokens = 0;
    let modeledCost = 0;
    for (const modelId of modelIds) {
      const modelTokens = Math.max(0, Math.round(num(models[modelId])));
      const modelCost = Math.max(0, num(clientModelCosts[client]?.[modelId]));
      addObservation(client, modelId, modelTokens, modelCost);
      modeledTokens += modelTokens;
      modeledCost += modelCost;
    }
    const clientTokens = Math.max(0, Math.round(num(clients[client])));
    const clientCost = Math.max(0, num(clientCosts[client]));
    const remainderTokens = Math.max(0, clientTokens - modeledTokens);
    const remainderCost = Math.max(0, clientCost - modeledCost);
    if (modelIds.length === 0 || remainderTokens > 0 || remainderCost > 0) {
      addObservation(client, 'unknown', remainderTokens, remainderCost);
    }
  }

  const totalTokens = Math.max(0, Math.round(num(period.totalTokens)));
  const totalCost = Math.max(0, num(period.costUsd));
  const observed = [...observations.values()];
  const observedTokens = observed.reduce((sum, observation) => sum + observation.tokens, 0);
  const observedCost = observed.reduce((sum, observation) => sum + observation.cost, 0);
  if (totalTokens > observedTokens || totalCost > observedCost) {
    addObservation(
      'unknown',
      'unknown',
      Math.max(0, totalTokens - observedTokens),
      Math.max(0, totalCost - observedCost)
    );
  }

  const day = normalizeDay({ date, activeTimeMs: 0, observations: [...observations.values()] }, date);
  return day && Object.keys(day.observations).length > 0 ? day : null;
}

function dayTokens(day) {
  return Object.values(day?.observations || {}).reduce((sum, observation) => sum + num(observation.tokens), 0);
}

function dayCost(day) {
  return Object.values(day?.observations || {}).reduce((sum, observation) => sum + num(observation.cost), 0);
}

function liveDayIsGreater(incoming, previous) {
  const incomingTokens = dayTokens(incoming);
  const previousTokens = dayTokens(previous);
  if (incomingTokens !== previousTokens) return incomingTokens > previousTokens;
  return dayCost(incoming) > dayCost(previous);
}

function mergeLiveDayMetadata(liveDay, previousDay) {
  if (!previousDay) return liveDay;
  const observations = Object.fromEntries(Object.entries(liveDay.observations).map(([key, observation]) => {
    const previous = previousDay.observations[key];
    if (!previous) return [key, observation];
    return [key, {
      ...observation,
      messages: Math.max(observation.messages, previous.messages),
      ...(Math.max(num(observation.reasoningTokens), num(previous.reasoningTokens)) > 0
        ? { reasoningTokens: Math.max(num(observation.reasoningTokens), num(previous.reasoningTokens)) }
        : {})
    }];
  }));
  return {
    ...liveDay,
    activeTimeMs: Math.max(liveDay.activeTimeMs, previousDay.activeTimeMs),
    observations
  };
}

function captureLiveDailyHistory(existingArchive, period, options = {}) {
  const archive = normalizeDailyHistoryArchive(existingArchive);
  const date = String(options.todayKey || '').slice(0, 10);
  if (DAY_KEY_RE.test(date) && archive.liveDays) {
    for (const liveDate of Object.keys(archive.liveDays)) {
      if (liveDate > date) delete archive.liveDays[liveDate];
    }
  }
  const incoming = periodLiveDay(period, date);
  if (!incoming) return archive;
  const previous = archive.liveDays?.[date];
  if (!previous || previous.legacyVersion === 1 || liveDayIsGreater(incoming, previous)) {
    archive.liveDays = { ...(archive.liveDays || {}), [date]: incoming };
  }
  return archive;
}

function graphTimeMetrics(graphs, activeTimeMs) {
  const source = graphsArray(graphs)
    .map((graph) => graph.timeMetrics ?? graph.time_metrics)
    .find((value) => value && typeof value === 'object');
  if (!source) return null;
  return {
    ...source,
    totalActiveTimeMs: Math.max(
      num(source.totalActiveTimeMs ?? source.total_active_time_ms),
      activeTimeMs
    )
  };
}

function graphFromDailyHistoryArchive(graphs, archive, options = {}) {
  // Archive comparisons use personal usage only. Overlay the current team
  // rows after selecting the best personal record, including on mixed days.
  const teamRows = new Map();
  const currentDays = observationsFromGraphs(graphs, teamRows);
  const normalizedArchive = normalizeDailyHistoryArchive(archive);
  const todayKey = String(options.todayKey || '').slice(0, 10);
  const hasTodayKey = DAY_KEY_RE.test(todayKey);

  for (const [date, day] of Object.entries(normalizedArchive.days)) {
    if (hasTodayKey && date > todayKey) continue;
    currentDays.set(date, day);
  }
  for (const [date, liveDay] of Object.entries(normalizedArchive.liveDays || {})) {
    if (hasTodayKey && date > todayKey) continue;
    const previous = currentDays.get(date);
    // A v1 live snapshot came from pre-fix tokscale/reasoning semantics; never
    // let it override a refreshed v2 day record for the same date.
    if (liveDay.legacyVersion === 1 && previous && previous.legacyVersion !== 1) continue;
    if (!previous || liveDayIsGreater(liveDay, previous)) {
      currentDays.set(date, mergeLiveDayMetadata(liveDay, previous));
    }
  }

  for (const [date, observations] of teamRows) {
    const day = currentDays.get(date);
    currentDays.set(date, { ...day, observations: { ...day.observations, ...observations } });
  }

  const contributions = [...currentDays.values()]
    .sort((left, right) => left.date.localeCompare(right.date))
    .map((day) => ({
      date: day.date,
      activeTimeMs: day.activeTimeMs,
      clients: Object.values(day.observations)
        .sort((left, right) => observationKey(left).localeCompare(observationKey(right)))
        .map((observation) => ({
          client: observation.client,
          modelId: observation.modelId,
          ...(observation.providerId ? { providerId: observation.providerId } : {}),
          tokens: {
            input: Math.max(0, observation.tokens
              - num(observation.outputTokens)
              - num(observation.cacheReadTokens)
              - num(observation.cacheWriteTokens)),
            output: num(observation.outputTokens),
            cacheRead: num(observation.cacheReadTokens),
            cacheWrite: num(observation.cacheWriteTokens),
            // Archive observations store one already-aggregated output family.
            // Re-emitting reasoning separately would count it twice.
            reasoning: 0
          },
          ...(observation.tokenComponentsAvailable ? { tokenComponentsAvailable: true } : {}),
          cost: observation.cost,
          messages: observation.messages
        }))
    }));
  const activeTimeMs = contributions.reduce((sum, day) => sum + num(day.activeTimeMs), 0);
  const timeMetrics = graphTimeMetrics(graphs, activeTimeMs);
  return { contributions, ...(timeMetrics ? { timeMetrics } : {}) };
}

function dailyHistoryArchivePath(options = {}) {
  return options.path || path.join(sharedDataDir(options), 'daily-history-archive.json');
}

function readDailyHistoryArchive(options = {}) {
  const read = options.readJson || readJson;
  return normalizeDailyHistoryArchive(read(dailyHistoryArchivePath(options), {}));
}

function writeDailyHistoryArchive(archive, options = {}) {
  const write = options.writeJsonAtomic || writeJsonAtomic;
  write(dailyHistoryArchivePath(options), normalizeDailyHistoryArchive(archive));
}

function clearDailyHistoryArchive(options = {}) {
  const unlink = options.unlinkSync || fs.unlinkSync;
  try {
    unlink(dailyHistoryArchivePath(options));
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

function mergeLiveDaysIntoArchive(existingArchive, liveDays) {
  const archive = normalizeDailyHistoryArchive(existingArchive);
  const incoming = normalizeDailyHistoryArchive({ liveDays }).liveDays || {};
  for (const [date, liveDay] of Object.entries(incoming)) {
    const previous = archive.liveDays?.[date];
    if (!previous || liveDayIsGreater(liveDay, previous)) {
      archive.liveDays = { ...(archive.liveDays || {}), [date]: liveDay };
    }
  }
  return archive;
}

function archiveWriteEnabled(options = {}) {
  return typeof options.writeEnabled === 'function'
    ? options.writeEnabled() !== false
    : options.writeEnabled !== false;
}

function retainDailyHistory(graphs, options = {}) {
  const previous = readDailyHistoryArchive(options);
  const capture = (archive) => captureDailyHistoryArchive(
    mergeLiveDaysIntoArchive(archive, options.liveDays),
    graphs,
    options
  );
  let next = capture(previous);
  // Ownership can change while a graph scan is running (for example, a
  // headless agent starts after Electron's collector tick begins). Resolve a
  // lazy guard immediately before the write instead of freezing it at startup.
  if (archiveWriteEnabled(options) && !isDeepStrictEqual(previous, next)) {
    // The graph scan can take long enough for the other collector to update the
    // shared archive. Rebase on the latest file immediately before writing so
    // this scan cannot put that newer observation back on disk.
    const latest = readDailyHistoryArchive(options);
    next = capture(latest);
    if (archiveWriteEnabled(options) && !isDeepStrictEqual(latest, next)) {
      writeDailyHistoryArchive(next, options);
    }
  }
  return graphFromDailyHistoryArchive(graphs, next, options);
}

function retainLiveDailyHistory(period, options = {}) {
  // Watch ticks explicitly pass `writeEnabled: false` to maintain the in-memory
  // high-water mark without touching disk. Reading and parsing the entire
  // historical archive file every 1.5s was pure overhead because only `liveDays`
  // is consumed by the caller until the next full/history tick persists it.
  if (options.writeEnabled === false) {
    const inMemory = options.liveDays && typeof options.liveDays === 'object'
      ? normalizeDailyHistoryArchive({ liveDays: options.liveDays })
      : { version: ARCHIVE_VERSION, days: {} };
    return captureLiveDailyHistory(inMemory, period, options);
  }
  const previous = readDailyHistoryArchive(options);
  const next = captureLiveDailyHistory(
    mergeLiveDaysIntoArchive(previous, options.liveDays),
    period,
    options
  );
  if (archiveWriteEnabled(options) && !isDeepStrictEqual(previous, next)) {
    writeDailyHistoryArchive(next, options);
  }
  return next;
}

module.exports = {
  captureDailyHistoryArchive,
  clearDailyHistoryArchive,
  dailyHistoryArchivePath,
  graphFromDailyHistoryArchive,
  captureLiveDailyHistory,
  normalizeDailyHistoryArchive,
  observationKey,
  readDailyHistoryArchive,
  retainDailyHistory,
  retainLiveDailyHistory,
  shouldReplaceObservation,
  writeDailyHistoryArchive
};
