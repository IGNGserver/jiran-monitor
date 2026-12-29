'use strict';

const { normalizeDeviceRecord } = require('../shared/usage');

const RESERVED_DYNAMIC_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function safeDynamicKey(value, fallback = 'unknown') {
  const key = String(value ?? '').trim();
  return key && !RESERVED_DYNAMIC_KEYS.has(key.toLowerCase()) ? key : fallback;
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object || {}, key);
}

const COUNTER_FIELDS = [
  'totalTokens',
  'inputTokens',
  'outputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
  'reasoningTokens',
  'messageCount'
];
const METER_FIELDS = ['payloadCostUsd', 'credits'];
const NUMERIC_FIELDS = [...COUNTER_FIELDS, ...METER_FIELDS];

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nonNegativeInteger(value) {
  return Math.max(0, Math.round(number(value)));
}

function normalizedTimestamp(value, fallback) {
  const date = new Date(value || fallback || Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function components(source, fraction = 1) {
  const totalTokens = nonNegativeInteger(number(source.totalTokens) * fraction);
  const outputTokens = nonNegativeInteger(number(source.outputTokens) * fraction);
  const cacheReadTokens = nonNegativeInteger(number(source.cacheReadTokens) * fraction);
  const cacheWriteTokens = nonNegativeInteger(number(source.cacheWriteTokens) * fraction);
  const explicitInput = source.inputTokens === undefined ? null : number(source.inputTokens);
  const inputTokens = explicitInput === null
    ? Math.max(0, totalTokens - outputTokens - cacheReadTokens - cacheWriteTokens)
    : nonNegativeInteger(explicitInput * fraction);
  return {
    totalTokens,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    reasoningTokens: nonNegativeInteger(number(source.reasoningTokens) * fraction),
    messageCount: nonNegativeInteger(number(source.messageCount) * fraction),
    payloadCostUsd: Math.max(0, number(source.costUsd) * fraction),
    credits: Math.max(0, number(source.credits) * fraction)
  };
}

function eventKey(candidate) {
  return `${candidate.client}\u0000${candidate.sessionId}\u0000${candidate.model}`;
}

function sessionCandidates(period, updatedAt) {
  const candidates = [];
  for (const session of Object.values(period.sessions || {})) {
    const client = safeDynamicKey(session?.client, '');
    const sessionId = String(session?.sessionId || '').trim();
    if (!client || !sessionId) continue;
    const totalTokens = nonNegativeInteger(session.totalTokens);
    const models = Object.entries(session.models || {}).filter(([, tokens]) => number(tokens) > 0);
    const rows = models.length > 0 ? models : [['unknown', totalTokens]];
    for (const [rawModel, rawTokens] of rows) {
      const model = safeDynamicKey(rawModel);
      const modelTokens = nonNegativeInteger(rawTokens);
      const fraction = totalTokens > 0 ? modelTokens / totalTokens : 1;
      const providerNames = Object.keys(session.providers || {}).filter(Boolean);
      const tokenComponents = components(session, fraction);
      tokenComponents.totalTokens = modelTokens;
      tokenComponents.payloadCostUsd = Math.max(0, number(
        session.modelCosts?.[model] ?? (number(session.costUsd) * fraction)
      ));
      // Same precedence as cost: the session already attributes this model's
      // credits exactly, so use that and never re-derive it by ratio. The ratio
      // fallback only applies to a session that reports a total but no split.
      tokenComponents.credits = Math.max(0, number(
        session.modelCredits?.[model] ?? (number(session.credits) * fraction)
      ));
      candidates.push({
        client,
        sessionId,
        model,
        provider: providerNames.length === 1 ? providerNames[0] : null,
        projectId: String(session.projectId || '').trim() || null,
        projectLabel: String(session.projectLabel || '').trim() || null,
        startedAt: normalizedTimestamp(session.startedAt, updatedAt),
        recordedAt: normalizedTimestamp(session.lastUsedAt, updatedAt),
        ...tokenComponents
      });
    }
  }
  return candidates;
}

// The producer omits zero values. Reserve exact shares before allocating
// the remainder of a shared model to clients without a breakdown. Otherwise
// adding a token-only feed also copies part of its neighbours' costs.
function allocateModelRemainder(rows, totalTokens, field, total) {
  const amount = number(total);
  if (amount <= 0) return;
  let assigned = 0;
  let weight = totalTokens;
  for (const row of rows) {
    if (row[field] == null) continue;
    assigned += Math.max(0, number(row[field]));
    weight -= row.totalTokens;
  }
  const remaining = amount - assigned;
  if (weight <= 0 || remaining <= Number.EPSILON * amount * rows.length) return;
  // Round the running token total, never each fraction independently.
  // Two equal shares of one output token must still sum to one.
  let covered = 0;
  let distributed = 0;
  for (const row of rows) {
    if (row[field] != null) continue;
    if (field === 'costUsd') {
      row[field] = remaining * (row.totalTokens / weight);
    } else {
      covered += row.totalTokens;
      const target = Math.round(remaining * (covered / weight));
      row[field] = target - distributed;
      distributed = target;
    }
  }
}

function snapshotCandidates(period, updatedAt) {
  const candidates = [];
  const byModel = new Map();
  for (const [rawClient, models] of Object.entries(period.clientModels || {})) {
    const client = safeDynamicKey(rawClient, '');
    if (!client || !models || typeof models !== 'object') continue;
    for (const [rawModel, rawTokens] of Object.entries(models)) {
      const model = safeDynamicKey(rawModel);
      const totalTokens = nonNegativeInteger(rawTokens);
      if (totalTokens === 0) continue;
      // A client-level value is exact for this model only if it owns the
      // entire client bucket. Joint costs always take precedence.
      const wholeClient = nonNegativeInteger(period.clients?.[client]) === totalTokens;
      const row = {
        client, model, totalTokens,
        outputTokens: wholeClient ? period.clientOutputs?.[client] : undefined,
        cacheReadTokens: wholeClient ? period.clientCacheReads?.[client] : undefined,
        cacheWriteTokens: wholeClient ? period.clientCacheWrites?.[client] : undefined,
        costUsd: period.clientModelCosts?.[client]?.[model] ?? (wholeClient ? period.clientCosts?.[client] : undefined),
        // Credits belong to the provider. There is no model-level credit pool.
        credits: period.clientModelCredits?.[client]?.[model]
      };
      if (!byModel.has(model)) byModel.set(model, []);
      byModel.get(model).push(row);
      candidates.push(row);
    }
  }
  for (const [model, rows] of byModel) {
    const total = Math.max(nonNegativeInteger(period.models?.[model]), rows.reduce((sum, row) => sum + row.totalTokens, 0));
    allocateModelRemainder(rows, total, 'outputTokens', period.modelOutputs?.[model]);
    allocateModelRemainder(rows, total, 'cacheReadTokens', period.modelCacheReads?.[model]);
    allocateModelRemainder(rows, total, 'cacheWriteTokens', period.modelCacheWrites?.[model]);
    allocateModelRemainder(rows, total, 'costUsd', period.modelCosts?.[model]);
  }
  if (candidates.length) {
    return candidates.map((row) => ({
      client: row.client,
      sessionId: `snapshot:${row.client}:${row.model}`,
      model: row.model,
      provider: null,
      projectId: null,
      projectLabel: null,
      startedAt: normalizedTimestamp(updatedAt),
      recordedAt: normalizedTimestamp(updatedAt),
      ...components(row)
    }));
  }

  for (const [rawClient, rawTokens] of Object.entries(period.clients || {})) {
    const client = safeDynamicKey(rawClient, '');
    const totalTokens = nonNegativeInteger(rawTokens);
    if (!client || totalTokens === 0) continue;
    candidates.push({
      client,
      sessionId: `snapshot:${client}:unknown`,
      model: 'unknown',
      provider: null,
      projectId: null,
      projectLabel: null,
      startedAt: normalizedTimestamp(updatedAt),
      recordedAt: normalizedTimestamp(updatedAt),
      ...components({
        totalTokens,
        outputTokens: period.clientOutputs?.[client],
        cacheReadTokens: period.clientCacheReads?.[client],
        cacheWriteTokens: period.clientCacheWrites?.[client],
        costUsd: period.clientCosts?.[client],
        // Exact, not apportioned: this row is the client's whole bucket, so the
        // client-level credit total belongs to it in full.
        credits: period.clientCredits?.[client]
      })
    });
  }
  return candidates;
}

// The all-time snapshot is the only monotonic source guaranteed on every
// synchronized payload. Some sync payloads intentionally omit allTime.sessions,
// so snapshot:* identifiers make that aggregate source explicit instead of
// pretending it came from an individual CLI conversation.
function usageCandidates(record, { normalized: alreadyNormalized = false } = {}) {
  // Internal callers can reuse an already-normalized snapshot. Raw boundaries
  // retain the defensive normalizer by default; null still means no baseline.
  const normalized = alreadyNormalized ? (record || {}) : normalizeDeviceRecord(record || {});
  const period = normalized.periods?.allTime || {};
  const updatedAt = normalized.updatedAt || normalized.receivedAt;
  const sessions = sessionCandidates(period, updatedAt);
  return sessions.length > 0 ? sessions : snapshotCandidates(period, updatedAt);
}

function deltaValue(current, previous) {
  const currentValue = number(current);
  const previousValue = number(previous);
  // Counters may reset after a local log cleanup or client reinstall. The new
  // counter becomes a fresh baseline; an append-only event must never be negative.
  return currentValue >= previousValue ? currentValue - previousValue : currentValue;
}

// Both usage_events meters are DECIMAL(24,10). Subtract the rounded cumulative
// amounts in integer units, so fractional ticks carry forward instead of being
// independently rounded away. A valid cumulative value scaled by 1e10 can
// exceed Number.MAX_SAFE_INTEGER. Only the resulting delta goes to the ledger.
function meterUnits(value) {
  if (value >= 1e14) {
    throw Object.assign(new RangeError('usage meter exceeds DECIMAL(24,10)'), { code: 'invalid_payload' });
  }
  return BigInt(value.toFixed(10).replace('.', ''));
}

function meterDelta(current, previous, counterReset) {
  if (current === previous) return 0;
  // A MySQL JSON round trip can move a double by one ULP, even across a
  // rounding boundary. This must never replay the entire cumulative charge.
  // A null delta distinguishes precision noise from unchanged meters.
  if (Math.abs(current - previous) <= Number.EPSILON * Math.max(current, previous)) return null;
  const now = meterUnits(current);
  const before = meterUnits(previous);
  if (now === before) return null;
  // Repricing/attribution corrections can lower a meter without a reinstall.
  // Only restart a declining meter if its underlying token counter also reset.
  if (now < before && !counterReset) return 0;
  return Number(`${now < before ? now : now - before}e-10`);
}

// A shared model's component ratios can shift when a feed appears or
// disappears. A drop in an estimated component is not a counter reset.
// For inconsistent snapshot splits, distribute the actual token increase
// across positive component changes. Preserve the independent cost/credit
// meters and leave exact session rows alone.
function reconcileSnapshotDelta(delta, candidate, previous) {
  if (delta.inputTokens + delta.outputTokens + delta.cacheReadTokens + delta.cacheWriteTokens === delta.totalTokens) return;
  if (candidate.sessionId !== `snapshot:${candidate.client}:${candidate.model}`) return;
  const before = previous && candidate.totalTokens >= previous.totalTokens ? previous : null;
  const fields = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'];
  const increases = fields.map((field) => Math.max(0, candidate[field] - (before?.[field] || 0)));
  let remaining = delta.totalTokens;
  let weight = increases.reduce((sum, n) => sum + n, 0);
  for (let i = 0; i < fields.length; i++) {
    const share = weight ? Math.round(remaining * increases[i] / weight) : 0;
    delta[fields[i]] = share;
    remaining -= share;
    weight -= increases[i];
  }
  delta.inputTokens += remaining;
}

function calculateUsageEventDeltas(previousRecord, currentRecord, options = {}) {
  const previousByKey = new Map(usageCandidates(previousRecord, options).map((candidate) => [eventKey(candidate), candidate]));
  const candidates = usageCandidates(currentRecord, options);
  const events = [];
  const diagnostics = { written: 0, filteredZero: 0, precisionNoise: 0, costOnly: 0 };
  for (const candidate of candidates) {
    const previous = previousByKey.get(eventKey(candidate));
    const counterReset = Boolean(previous && candidate.totalTokens < previous.totalTokens);
    const delta = {};
    for (const field of COUNTER_FIELDS) delta[field] = deltaValue(candidate[field], previous?.[field]);
    let precisionNoise = false;
    for (const field of METER_FIELDS) {
      const change = meterDelta(candidate[field], previous?.[field] ?? 0, counterReset);
      if (change === null) precisionNoise = true;
      delta[field] = change ?? 0;
    }
    if (precisionNoise) diagnostics.precisionNoise++;
    reconcileSnapshotDelta(delta, candidate, previous);
    if (!NUMERIC_FIELDS.some((field) => delta[field] > 0)) {
      if (precisionNoise) diagnostics.filteredZero++;
      continue;
    }
    events.push({ ...candidate, ...delta, counterReset });
  }
  return { candidates, events, diagnostics };
}

function summarizeSessions(candidates) {
  const summaries = new Map();
  for (const candidate of candidates) {
    const key = `${candidate.client}\u0000${candidate.sessionId}`;
    if (!summaries.has(key)) {
      summaries.set(key, {
        deviceId: null,
        client: candidate.client,
        sessionId: candidate.sessionId,
        totalTokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        reasoningTokens: 0,
        messageCount: 0,
        costUsd: 0,
        startedAt: candidate.startedAt,
        lastUsedAt: candidate.recordedAt,
        models: {}
      });
    }
    const summary = summaries.get(key);
    for (const field of NUMERIC_FIELDS) {
      if (field === 'payloadCostUsd') summary.costUsd += number(candidate[field]);
      else summary[field] = number(summary[field]) + number(candidate[field]);
    }
    const model = safeDynamicKey(candidate.model);
    summary.models[model] = (hasOwn(summary.models, model) ? summary.models[model] : 0) + number(candidate.totalTokens);
    if (Date.parse(candidate.startedAt) < Date.parse(summary.startedAt)) summary.startedAt = candidate.startedAt;
    if (Date.parse(candidate.recordedAt) > Date.parse(summary.lastUsedAt)) summary.lastUsedAt = candidate.recordedAt;
  }
  return [...summaries.values()];
}

module.exports = { calculateUsageEventDeltas, summarizeSessions, usageCandidates };
