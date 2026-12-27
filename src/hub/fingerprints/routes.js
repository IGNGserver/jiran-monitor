'use strict';

const { readJsonBody, sendJson } = require('../../shared/http');
const {
  LIMITS, check, keyring, createAllowlist, isId, jsonWithinLimit
} = require('./policy');
const {
  PROTOCOLS, RECIPES, PRESETS, OUTPUT_CAPS, INTERVALS, AUTH_KINDS, paths
} = require('./providers');
const { createMysqlFingerprintStore, hydrateProfile } = require('./repository');
const { worker, admit, cancel, iso } = require('./jobs');
const { mutate, profileView, only } = require('./profiles');
const { insights } = require('./insights');

const RESOURCE_FILTERS = Object.freeze({
  insights: ['referenceId'],
  runs: ['profileId', 'source', 'state', 'identity', 'behavior', 'operationId', 'from', 'to', 'cursor', 'limit'],
  alerts: ['state', 'severity', 'profileId', 'family', 'from', 'to', 'cursor', 'limit']
});
const RUN_STATES = new Set(['queued', 'running', 'completed', 'failed', 'cancelled', 'interrupted']);
const RUN_SOURCES = new Set(['manual', 'scheduled']);
const IDENTITIES = new Set(['expected', 'accepted_alias', 'unexpected', 'mixed', 'unknown']);
const BEHAVIORS = new Set(['not_requested', 'no_reference', 'inconclusive', 'consistent', 'drift_candidate']);
const ALERT_STATES = new Set(['open', 'acknowledged', 'resolved']);
const SEVERITIES = new Set(['warning', 'high']);
const FAMILIES = new Set(['identity', 'behavior', 'availability', 'coverage', 'credential', 'destination', 'configuration', 'schedule']);

function normalizeRevision(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function ensureQuery(params, allowed) {
  check(new Set(params.keys()).size === params.size, 'duplicate_query', 400);
  for (const key of params.keys()) check(allowed.includes(key), 'invalid_query', 400);
}

function parseDateParam(value) {
  const parsed = Date.parse(String(value));
  check(Number.isFinite(parsed), 'invalid_date', 400);
  return parsed;
}

function parseLimit(value) {
  if (value === null || value === undefined || value === '') return 25;
  check(/^\d{1,3}$/.test(String(value)), 'invalid_limit', 400);
  const limit = Number(value);
  check(limit >= 1 && limit <= 100, 'invalid_limit', 400);
  return limit;
}

function parseCursor(value) {
  const text = String(value || '');
  const match = /^(\d{13})\.([a-f0-9-]{36})$/.exec(text);
  check(Boolean(match) && isId(match[2]), 'invalid_cursor', 400);
  return { at: Number(match[1]), id: match[2] };
}

function nextCursorToString(item, timeField) {
  const at = Number(item[timeField]);
  return Number.isFinite(at) ? `${at}.${item.id}` : null;
}

function suggestedAction(alert) {
  if (alert.state === 'resolved') return 'none';
  if (alert.family === 'identity') return 'review_alias';
  if (alert.family === 'behavior') return 'compare_with_reference';
  if (alert.family === 'credential') return 'replace_credential';
  if (alert.family === 'destination') return 'check_destination';
  if (alert.family === 'configuration') return 'change_preset';
  if (alert.family === 'coverage') {
    if (alert.cause === 'output_budget' || alert.cause === 'missing_model'
      || alert.cause === 'label_redacted') return 'change_preset';
    return 'retry_later';
  }
  if (alert.family === 'schedule') return 'retry_later';
  if (alert.family === 'availability') {
    if (alert.summary?.reviewRequired === true) return 'review_hold';
    return 'retry_later';
  }
  return 'none';
}

function alertView(alert) {
  const summary = alert.summary && typeof alert.summary === 'object' ? alert.summary : {};
  const runIds = Array.isArray(summary.runIds)
    ? summary.runIds.filter(item => typeof item === 'string' && item.length <= 36).slice(-10) : [];
  const safeSummary = {};
  for (const key of ['reasonCodes', 'planned', 'valid', 'changed', 'comparable', 'failureStreak',
    'identity', 'behavior', 'outcome', 'source', 'reviewRequired']) {
    if (summary[key] !== undefined) safeSummary[key] = summary[key];
  }
  const view = {
    id: alert.id,
    profileId: alert.profileId,
    profileName: alert.profileName || null,
    family: alert.family,
    cause: alert.cause || null,
    state: alert.state,
    severity: alert.severity,
    revision: Number(alert.revision),
    occurrences: Number(alert.occurrences),
    firstSeen: iso(alert.firstSeen),
    lastSeen: iso(alert.lastSeen),
    firstRunId: alert.firstRunId || null,
    lastRunId: alert.lastRunId || null,
    runIds,
    acknowledgedAt: iso(alert.acknowledgedAt),
    resolvedAt: iso(alert.resolvedAt),
    resolution: alert.resolution || null,
    summary: safeSummary
  };
  view.suggestedAction = suggestedAction(view);
  return view;
}

function runView(row) {
  const snapshot = row.snapshot && typeof row.snapshot === 'object' ? row.snapshot : {};
  const summary = row.summary && typeof row.summary === 'object' ? row.summary : {};
  const observed = Array.isArray(summary.observed)
    ? summary.observed.filter(item => item && typeof item.model === 'string' && Number.isInteger(item.count)).slice(0, 10)
    : [];
  const reasonCodes = Array.isArray(row.reasonCodes) && row.reasonCodes.length
    ? row.reasonCodes
    : (Array.isArray(summary.reasonCodes) ? summary.reasonCodes : []);
  const outcome = row.outcome || summary.outcome || null;
  const planned = Number(row.planned) || Number(snapshot.planned) || 0;
  const cap = Number(snapshot.recipe?.outputCap) || 0;
  return {
    id: row.id,
    profileId: row.profileId,
    state: row.state,
    source: row.source,
    operationId: row.operationId || null,
    planned,
    sent: Number(row.sent) || 0,
    valid: Number(row.valid) || 0,
    outcome,
    identity: row.identity || summary.identity || null,
    behavior: row.behavior || summary.behavior || null,
    eligible: summary.eligible === true,
    changed: Number.isInteger(summary.changed) ? summary.changed : null,
    comparable: Number.isInteger(summary.comparable) ? summary.comparable : null,
    observed,
    reasonCodes: reasonCodes.filter(code => typeof code === 'string' && code.length <= 48).slice(0, 16),
    errorCode: row.errorCode || (outcome && outcome !== 'ok' ? outcome : null),
    referenceId: row.referenceId || snapshot.referenceId || null,
    requestedModel: snapshot.requestedModel || null,
    expectedModel: snapshot.expectedModel || null,
    acceptedAliases: Array.isArray(snapshot.acceptedAliases) ? snapshot.acceptedAliases : [],
    protocol: snapshot.protocol || null,
    recipe: snapshot.recipe || null,
    configRevision: Number(row.configRevision ?? snapshot.configRevision ?? 0),
    evidenceRevision: Number(row.evidenceRevision ?? snapshot.evidenceRevision ?? 0),
    bindingRevision: Number(row.bindingRevision ?? snapshot.bindingRevision ?? 0),
    planVersion: snapshot.planVersion || null,
    host: snapshot.host || null,
    queuedAt: iso(row.queuedAt),
    startedAt: iso(row.startedAt),
    finishedAt: iso(row.finishedAt),
    retryAt: iso(row.retryAt),
    costBounds: {
      requests: Number(snapshot.planned ?? planned) || 0,
      maxOutputUnits: Number(snapshot.ceiling ?? planned * cap) || 0
    },
    usage: {
      input: Number.isSafeInteger(summary.usage?.input) ? summary.usage.input : null,
      output: Number.isSafeInteger(summary.usage?.output) ? summary.usage.output : null,
      reasoning: Number.isSafeInteger(summary.usage?.reasoning) ? summary.usage.reasoning : null
    }
  };
}

function sampleView(row) {
  const observation = row.observation && typeof row.observation === 'object' ? row.observation : null;
  const errorCode = observation?.error || null;
  const observ = observation || {};
  return {
    ordinal: Number(row.ordinal),
    taskId: row.taskId || observ.taskId || null,
    state: row.state || (observation ? (errorCode ? 'failed' : 'completed') : 'dispatched'),
    model: typeof observ.model === 'string' ? observ.model : null,
    labelRedacted: observ.modelRedacted === true,
    choice: ['A', 'B', 'C'].includes(observ.choice) ? observ.choice : null,
    finishReason: typeof observ.finishReason === 'string' && observ.finishReason.length <= 32
      ? observ.finishReason : null,
    outcome: errorCode ? errorCode : (observation ? 'ok' : null),
    errorCode,
    inputUnits: Number.isSafeInteger(observ.input) ? observ.input : null,
    outputUnits: Number.isSafeInteger(observ.output) ? observ.output : null,
    reasoningUnits: Number.isSafeInteger(observ.reasoning) ? observ.reasoning : null,
    elapsedMs: Number.isFinite(observ.elapsedMs) ? Math.max(0, Math.round(observ.elapsedMs)) : null,
    sentAt: iso(row.sentAt),
    completedAt: iso(row.completedAt)
  };
}

async function readOptions(store, options) {
  const control = await store.readControl();
  const keyringReady = Boolean(options.ring);
  const dispatchEnabled = control.dispatchEnabled !== false;
  const workerReady = dispatchEnabled
    && (control.lastTickAt === null || control.lastTickAt === undefined
      || control.now - control.lastTickAt <= LIMITS.workerStaleMs);
  let state = 'ready';
  let blockedReason = null;
  if (!keyringReady) { state = 'blocked'; blockedReason = 'keyring_unavailable'; }
  else if (!dispatchEnabled) { state = 'paused'; blockedReason = 'dispatch_disabled'; }
  else if (!workerReady) { state = 'paused'; blockedReason = 'worker_unavailable'; }
  return {
    version: 1,
    insightsVersion: 1,
    protocols: Object.keys(PROTOCOLS),
    protocolPaths: paths,
    recipes: Object.keys(RECIPES),
    recipeRequests: Object.fromEntries(Object.entries(RECIPES).map(([id, value]) => [id, value.requests])),
    presets: Object.keys(PRESETS),
    defaultOutputCaps: Object.fromEntries(Object.entries(PRESETS).map(([id, value]) => [id, value.defaultOutputCap])),
    outputCaps: OUTPUT_CAPS,
    intervalsMinutes: INTERVALS,
    authKinds: AUTH_KINDS,
    limits: {
      maxProfiles: LIMITS.maxProfiles,
      maxEnabledSchedules: LIMITS.maxEnabledSchedules,
      maxQueuedRuns: LIMITS.maxQueuedRuns,
      maxActiveRuns: LIMITS.maxActiveRuns,
      maxActivePerOrigin: LIMITS.maxActivePerOrigin,
      maxActivePerProfile: LIMITS.maxActivePerProfile,
      manualAdmissionsPerMinute: LIMITS.manualAdmissionsPerMinute,
      routeCooldownSeconds: LIMITS.routeCooldownSeconds,
      manualSuppressionSeconds: LIMITS.manualSuppressionSeconds,
      windowHours: LIMITS.windowHours,
      requestsPerHub: LIMITS.requestsPerHub,
      outputUnitsPerHub: LIMITS.outputUnitsPerHub,
      requestsPerOrigin: LIMITS.requestsPerOrigin,
      requestsPerRoute: LIMITS.requestsPerRoute,
      maxBatchRequests: LIMITS.maxBatchRequests,
      maxBatchOutputUnits: LIMITS.maxBatchOutputUnits
    },
    destinations: {
      publicHttpsOnly: true,
      thirdPartyPorts: false,
      allowPrivateNetworkOptIn: true,
      lanAllowlistConfigured: Boolean(options.allowlist?.size)
    },
    execution: { state, blockedReason, dispatchEnabled, workerReady, keyringReady },
    ready: state === 'ready',
    asOf: iso(control.now)
  };
}

async function handle(store, options, method, path, params, body) {
  check(new Set(params.keys()).size === params.size, 'duplicate_query', 400);
  const parts = String(path || '').split('/');
  check(parts.length >= 1 && parts.length <= 3 && parts.every(part => part.length > 0), 'not_found', 404);
  const [resource, id, action] = parts;
  if (id !== undefined && resource !== 'profiles' && resource !== 'runs' && resource !== 'alerts') {
    check(false, 'not_found', 404);
  }
  if (id !== undefined) check(isId(id), 'not_found', 404);
  if (action !== undefined) check(Boolean(id), 'not_found', 404);

  if (method === 'GET' && action === undefined) {
    ensureQuery(params, resource === 'options' ? []
      : resource === 'status' ? ['since']
      : resource === 'profiles' ? (id ? [] : ['limit', 'cursor'])
        : Object.hasOwn(RESOURCE_FILTERS, resource) ? RESOURCE_FILTERS[resource] : []);
    if (resource === 'options' && !id) return readOptions(store, options);
    if (resource === 'insights' && !id) {
      const referenceId = params.get('referenceId');
      check(referenceId === null || isId(referenceId), 'invalid_reference', 400);
      return insights(store, referenceId);
    }
    if (resource === 'status' && !id) {
      const status = await store.readStatus();
      const keyringReady = Boolean(options.ring);
      const dispatchEnabled = status.dispatchEnabled !== false;
      const workerReady = dispatchEnabled
        && (status.lastTickAt === null || status.lastTickAt === undefined
          || status.now - status.lastTickAt <= LIMITS.workerStaleMs);
      let executionStateValue = 'ready';
      let blockedReason = null;
      if (!keyringReady) { executionStateValue = 'blocked'; blockedReason = 'keyring_unavailable'; }
      else if (!dispatchEnabled) { executionStateValue = 'paused'; blockedReason = 'dispatch_disabled'; }
      else if (!workerReady) { executionStateValue = 'paused'; blockedReason = 'worker_unavailable'; }
      const payload = {
        revision: String(status.feedRev),
        asOf: iso(status.now),
        executionState: executionStateValue,
        blockedReason,
        ready: executionStateValue === 'ready',
        workerReady,
        dispatchEnabled,
        keyringReady,
        openCount: status.openCount,
        unacknowledgedCount: status.unacknowledgedCount,
        acknowledgedCount: status.acknowledgedCount,
        highestSeverity: status.highestSeverity,
        activeRunCount: status.activeRunCount,
        nextDueAt: iso(status.nextDueAt),
        recentIncidentIds: status.recentIncidentIds
      };
      if (params.has('since')) {
        check(/^\d+$/.test(String(params.get('since'))), 'invalid_query', 400);
        if (String(status.feedRev) === String(params.get('since'))) payload.unchanged = true;
      }
      return payload;
    }
    if (resource === 'profiles' && !id) {
      const control = await store.readControl();
      const rows = await store.listProfiles();
      let cursor = null;
      if (params.has('cursor')) cursor = parseCursor(params.get('cursor'));
      const limit = parseLimit(params.get('limit'));
      const filtered = cursor
        ? rows.filter(row => {
          const at = Number(row.createdAt);
          return at < cursor.at || (at === cursor.at && row.id < cursor.id);
        })
        : rows;
      const page = filtered.slice(0, limit);
      const items = [];
      for (const row of page) {
        const active = await store.getActiveRun(row.id);
        const { p, runtime } = hydrateProfile(row);
        items.push(profileView(p, runtime, {
          activeRunId: active?.id || null,
          control,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt
        }));
      }
      const last = page.at(-1);
      return {
        items,
        nextCursor: filtered.length > limit && last ? nextCursorToString(last, 'createdAt') : null,
        asOf: iso(control.now)
      };
    }
    if (resource === 'profiles' && id) {
      const control = await store.readControl();
      const row = await store.getProfile(id);
      check(row, 'profile_missing', 404);
      const { p, runtime } = hydrateProfile(row);
      const active = await store.getActiveRun(id);
      return {
        profile: profileView(p, runtime, {
          activeRunId: active?.id || null,
          control,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt
        }),
        asOf: iso(control.now)
      };
    }
    if (resource === 'runs' && !id) {
      const control = await store.readControl();
      const filters = {};
      if (params.has('profileId')) {
        check(isId(params.get('profileId')), 'invalid_query', 400);
        filters.profileId = params.get('profileId');
      }
      if (params.has('operationId')) {
        check(isId(params.get('operationId')), 'invalid_query', 400);
        filters.operationId = params.get('operationId');
      }
      if (params.has('source')) {
        check(RUN_SOURCES.has(params.get('source')), 'invalid_query', 400);
        filters.source = params.get('source');
      }
      if (params.has('state')) {
        check(RUN_STATES.has(params.get('state')), 'invalid_query', 400);
        filters.state = params.get('state');
      }
      if (params.has('identity')) {
        check(IDENTITIES.has(params.get('identity')), 'invalid_query', 400);
        filters.identity = params.get('identity');
      }
      if (params.has('behavior')) {
        check(BEHAVIORS.has(params.get('behavior')), 'invalid_query', 400);
        filters.behavior = params.get('behavior');
      }
      if (params.has('from')) filters.fromMs = parseDateParam(params.get('from'));
      if (params.has('to')) filters.toMs = parseDateParam(params.get('to'));
      if (filters.fromMs !== undefined && filters.toMs !== undefined && filters.fromMs >= filters.toMs) {
        check(false, 'invalid_query', 400);
      }
      if (params.has('cursor')) filters.cursor = parseCursor(params.get('cursor'));
      const limit = parseLimit(params.get('limit'));
      filters.limit = limit;
      const rows = await store.listRuns(filters);
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: page.map(runView),
        nextCursor: rows.length > limit && last ? nextCursorToString(last, 'queuedAt') : null,
        asOf: iso(control.now)
      };
    }
    if (resource === 'runs' && id) {
      const control = await store.readControl();
      const row = await store.getRun(id);
      check(row, 'not_found', 404);
      const samples = await store.listSamples(id);
      const expired = row.sent > samples.length
        || (row.finishedAt !== null && row.sent > 0
          && control.now - row.finishedAt > LIMITS.samplesRetentionDays * 86400000);
      return {
        run: runView(row),
        samples: samples.map(sampleView),
        samplesExpired: expired,
        asOf: iso(control.now)
      };
    }
    if (resource === 'alerts' && !id) {
      const control = await store.readControl();
      const filters = {};
      if (params.has('profileId')) {
        check(isId(params.get('profileId')), 'invalid_query', 400);
        filters.profileId = params.get('profileId');
      }
      if (params.has('state')) {
        check(ALERT_STATES.has(params.get('state')), 'invalid_query', 400);
        filters.state = params.get('state');
      }
      if (params.has('severity')) {
        check(SEVERITIES.has(params.get('severity')), 'invalid_query', 400);
        filters.severity = params.get('severity');
      }
      if (params.has('family')) {
        check(FAMILIES.has(params.get('family')), 'invalid_query', 400);
        filters.family = params.get('family');
      }
      if (params.has('from')) filters.fromMs = parseDateParam(params.get('from'));
      if (params.has('to')) filters.toMs = parseDateParam(params.get('to'));
      if (filters.fromMs !== undefined && filters.toMs !== undefined && filters.fromMs >= filters.toMs) {
        check(false, 'invalid_query', 400);
      }
      if (params.has('cursor')) filters.cursor = parseCursor(params.get('cursor'));
      const limit = parseLimit(params.get('limit'));
      filters.limit = limit;
      const rows = await store.listIncidents(filters);
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: page.map(alertView),
        nextCursor: rows.length > limit && last ? nextCursorToString(last, 'lastSeen') : null,
        asOf: iso(control.now)
      };
    }
    if (resource === 'alerts' && id) {
      const control = await store.readControl();
      const alert = await store.getIncident(id);
      check(alert, 'not_found', 404);
      return { alert: alertView(alert), asOf: iso(control.now) };
    }
    check(false, 'not_found', 404);
  }

  if (method === 'POST' && resource === 'profiles' && id && action === 'runs') {
    ensureQuery(params, []);
    only(body, ['operationId', 'acceptedPlanVersion', 'baseRevision']);
    check(options.ring, 'keyring_unavailable', 503);
    const result = await store.write(tx => admit(tx, id, body));
    // Commit the actionable alert before returning the admission error.
    check(!result.reviewRequired, 'hold_active', 409);
    options.worker?.wake();
    return result;
  }
  if (method === 'POST' && resource === 'runs' && id && action === 'cancel') {
    ensureQuery(params, []);
    only(body, []);
    const result = await store.write(async tx => {
      const row = await tx.getRun(id);
      check(row, 'not_found', 404);
      const active = Boolean(row.activeProfileId);
      if (active) await cancel(tx, row);
      const updated = await tx.getRun(id);
      return {
        id,
        state: updated?.state || row.state,
        cancelRequested: active,
        asOf: iso(tx.now)
      };
    });
    if (result.cancelRequested) options.worker?.abort(id);
    return result;
  }
  if (method === 'POST' && resource === 'alerts' && id && action === 'ack') {
    ensureQuery(params, []);
    only(body, ['baseRevision']);
    return store.write(async tx => {
      const alert = await tx.getIncident(id);
      check(alert, 'not_found', 404);
      if (alert.state === 'open') {
        const revision = normalizeRevision(body?.baseRevision);
        check(revision !== null, 'invalid_revision', 422);
        check(revision === Number(alert.revision), 'stale_revision', 409);
        await tx.ackIncident(id);
        await tx.audit({ action: 'ack', profileId: alert.profileId, incidentId: id });
      }
      return { alert: alertView(await tx.getIncident(id)), asOf: iso(tx.now) };
    });
  }
  if (method === 'POST' && resource === 'profiles' && id && action === 'review-hold') {
    ensureQuery(params, []);
    return mutate(store, options, method, id, action, body);
  }
  if (resource === 'profiles' && ((!id && method === 'POST') || (id && (
    (!action && method === 'PATCH')
    || (method === 'DELETE' && (!action || action === 'credential'))
    || (method === 'PUT' && ['schedule', 'reference'].includes(action)))))) {
    ensureQuery(params, method === 'DELETE' ? ['baseRevision'] : []);
    const input = method === 'DELETE'
      ? { baseRevision: params.get('baseRevision') }
      : (body === undefined ? {} : body);
    return mutate(store, options, method, id, action, input);
  }
  check(false, 'not_found', 404);
}

function createAllowlistSafe(raw) {
  try {
    return createAllowlist(raw || '');
  } catch {
    return createAllowlist('');
  }
}

function parsePreviousKeys(env) {
  const raw = env.JIRAN_FP_PREVIOUS_KEYS;
  if (raw === undefined || raw === null || String(raw).trim() === '') return [];
  const parsed = JSON.parse(String(raw));
  if (!Array.isArray(parsed)) throw new Error('previous keys must be an array');
  return parsed;
}

function createRateLimiter({ limit = 240, windowMs = 60000, now = Date.now } = {}) {
  const buckets = new Map();
  return {
    take(key) {
      const at = now();
      let bucket = buckets.get(key);
      if (!bucket || at - bucket.start >= windowMs) {
        bucket = { start: at, count: 0 };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      if (buckets.size > 4096) {
        for (const [entryKey, entry] of buckets) {
          if (at - entry.start >= windowMs) buckets.delete(entryKey);
        }
      }
      return bucket.count <= limit;
    }
  };
}

function createFingerprints(options = {}) {
  const env = options.env || process.env;
  if (options.enabled === false || (options.enabled === undefined && env.JIRAN_FP_ENABLED !== '1')) {
    return null;
  }
  let store = options.store || null;
  if (!store) {
    if (!options.pool || typeof options.transaction !== 'function') return null;
    store = createMysqlFingerprintStore({ pool: options.pool, transaction: options.transaction });
  }
  let ring = null;
  try {
    ring = keyring(env.JIRAN_FP_KEY, parsePreviousKeys(env));
  } catch {
    ring = null;
  }
  const allowlist = createAllowlistSafe(env.JIRAN_FP_LAN_BASES);
  const limiter = createRateLimiter({
    limit: options.rateLimit || 240,
    now: typeof options.now === 'function' ? options.now : Date.now
  });
  const jobs = worker(store, {
    ring,
    allowlist,
    resolve: options.resolve,
    transport: options.transport,
    logger: options.logger,
    scanIntervalMs: options.scanIntervalMs,
    maintenanceIntervalMs: options.maintenanceIntervalMs
  });
  const handleOptions = {
    ring,
    allowlist,
    resolve: options.resolve,
    worker: jobs,
    logger: options.logger
  };
  function statusFor(method, path, result) {
    if (method !== 'POST') return 200;
    if (path === 'profiles') return 201;
    if (/^profiles\/[^/]+\/runs$/.test(path)) return 202;
    if (/^runs\/[^/]+\/cancel$/.test(path)) return result?.cancelRequested ? 202 : 200;
    return 200;
  }
  return {
    store,
    worker: jobs,
    ring,
    allowlist,
    start() { if (ring) jobs.start(); },
    stop() { return jobs.stop(); },
    async route(req, res, url, secure) {
      try {
        check(secure === true, 'secure_hub_required', 403);
        if (url.searchParams.has('secret')) check(false, 'query_credential_forbidden', 403);
        const peer = String(req.socket?.remoteAddress || 'unknown');
        if (!limiter.take(peer)) {
          check(false, 'rate_limited', 429, { retryAfterSeconds: 60 });
        }
        const rawPath = url.pathname.slice('/api/model-fingerprints/'.length);
        check(!rawPath.includes('%'), 'not_found', 404);
        let body = {};
        if (['POST', 'PATCH', 'PUT'].includes(req.method)) {
          const contentType = String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
          check(contentType === 'application/json', 'json_required', 415);
          try {
            body = await readJsonBody(req, LIMITS.maxRequestBytes);
          } catch (error) {
            const status = error?.statusCode === 413 ? 413 : 400;
            check(false, status === 413 ? 'payload_too_large' : 'invalid_body', status);
          }
          check(body && typeof body === 'object' && !Array.isArray(body), 'invalid_body', 400);
          check(jsonWithinLimit(body, LIMITS.maxRequestBytes), 'payload_too_large', 413);
        }
        const result = await handle(store, handleOptions, req.method, rawPath, url.searchParams, body);
        return sendJson(res, statusFor(req.method, rawPath, result), result, { 'cache-control': 'no-store' });
      } catch (error) {
        const safe = Boolean(error?.safe);
        const code = safe ? error.code : 'fingerprint_unavailable';
        const status = safe ? error.status : 503;
        const details = safe && error.details && typeof error.details === 'object' ? error.details : {};
        const headers = { 'cache-control': 'no-store' };
        if (details.retryAfterSeconds) headers['retry-after'] = String(details.retryAfterSeconds);
        if (!safe) options.logger?.warn?.('[hub-fingerprint] request failed');
        return sendJson(res, status, { error: code, code, ...details }, headers);
      }
    }
  };
}

module.exports = { createFingerprints, handle, runView, alertView, sampleView };
