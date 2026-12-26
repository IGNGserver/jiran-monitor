'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { PERIODS, normalizePeriod, normalizeSession } = require('./usage');
const { isTeamUsageClient } = require('./clientTracking');
const { filterReasonixSyntheticSessions, isReasonixSyntheticSession } = require('./reasonixSessionGuard');
const { readJson, sharedDataDir, writeJsonAtomic } = require('./config');
const { dayKeyOf, monthKeyOf, normalizeTimeZone } = require('./fleetTimeZone');

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object || {}, key);
}

// Marks an archive whose entries are already canonical (see
// normalizeSessionUsageArchive). The pipeline hands the same normalized archive
// through load -> capture -> apply on every tick, and each step used to re-walk
// and re-normalize every entry: that redundant work is what made the per-tick
// cost scale with the archive size. A WeakSet keeps the marker off the object so
// it can never leak into the serialized file, and is immune to JSON round trips
// resurrecting it.
const normalizedArchives = new WeakSet();
// Tracks in-place mutations made by captureSessionUsageArchive so callers never
// have to JSON.stringify the archive twice (or compare a mutated reference to
// itself) just to know whether persistence is needed.
const dirtyArchives = new WeakSet();

function markSessionArchiveNormalized(archive) {
  if (archive && typeof archive === 'object' && archive.sessions && typeof archive.sessions === 'object') {
    normalizedArchives.add(archive.sessions);
  }
  return archive;
}

function markSessionArchiveDirty(archive) {
  if (archive && typeof archive === 'object' && archive.sessions && typeof archive.sessions === 'object') {
    dirtyArchives.add(archive.sessions);
  }
}

function consumeSessionArchiveDirty(archive) {
  if (!archive || typeof archive !== 'object' || !archive.sessions || typeof archive.sessions !== 'object') {
    return false;
  }
  const dirty = dirtyArchives.has(archive.sessions);
  if (dirty) dirtyArchives.delete(archive.sessions);
  return dirty;
}

function mapNumber(map, key) {
  return hasOwn(map, key) ? numberValue(map[key]) : 0;
}

function ensureNestedMap(map, key) {
  if (!hasOwn(map, key) || !map[key] || typeof map[key] !== 'object' || Array.isArray(map[key])) {
    map[key] = {};
  }
  return map[key];
}

function numberValue(value) {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toDate(value) {
  const date = value instanceof Date ? value : new Date(value || Date.now());
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function sessionUsageArchiveDate(deviceRecord, fallback = new Date()) {
  const collectedAt = new Date(deviceRecord?.updatedAt || '');
  return Number.isNaN(collectedAt.getTime()) ? toDate(fallback) : collectedAt;
}

// The calendar day/month an instant falls on, in the active fleet zone ('' =
// this machine's own zone). Every archive window key is produced here so the
// archive can never re-inject a session into a day the fleet has already left.
function localDay(dateValue, timeZone = '') {
  return dayKeyOf(toDate(dateValue), normalizeTimeZone(timeZone));
}

function localMonth(dateValue, timeZone = '') {
  return monthKeyOf(toDate(dateValue), normalizeTimeZone(timeZone));
}

function sessionKey(client, sessionId) {
  const name = String(client || '');
  const id = String(sessionId || '');
  if (!name || !id) return null;
  const key = `${name}:${id}`;
  return key === ':' ? null : key;
}

function clonePlain(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(clonePlain);
  const copy = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === '__proto__') {
      Object.defineProperty(copy, key, {
        value: clonePlain(entry),
        enumerable: true,
        configurable: true,
        writable: true
      });
    } else {
      copy[key] = clonePlain(entry);
    }
  }
  return copy;
}

function clone(value) {
  return clonePlain(value || {});
}

function sameJson(left, right) {
  return isDeepStrictEqual(left || null, right || null);
}

function normalizedSessionFrom(value, fallbackKey) {
  if (isReasonixSyntheticSession(value, fallbackKey)) return null;
  const session = normalizeSession(value, fallbackKey);
  // Team aggregates can shrink, change owners or be superseded by a native
  // session. Never restore them as if they were deleted personal transcripts.
  if (!session || isTeamUsageClient(session.client)) return null;
  delete session.archived;
  return session;
}

function hasSessionUsage(session) {
  return numberValue(session?.totalTokens) > 0 || numberValue(session?.costUsd) > 0;
}

function normalizeSessionUsageArchive(value, options = {}) {
  const source = value?.sessions && typeof value.sessions === 'object' ? value.sessions : value;
  const normalized = { version: 1, sessions: {} };
  if (!source || typeof source !== 'object') return normalized;
  const timeZone = normalizeTimeZone(options.timeZone);
  // Already canonical: the marker is only set by the branch at the end of this
  // function, by captureSessionUsageArchive (which only ever adds entries that
  // came out of normalizePeriod), and by resetSessionUsageArchive.
  if (normalizedArchives.has(source)) return value;

  for (const [rawKey, rawEntry] of Object.entries(source)) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    if (isReasonixSyntheticSession(rawEntry, rawKey)) continue;
    const rawPeriods = rawEntry.periods && typeof rawEntry.periods === 'object'
      ? rawEntry.periods
      : rawEntry;
    const entry = {
      client: '',
      sessionId: '',
      capturedAt: toDate(rawEntry.capturedAt).toISOString(),
      day: String(rawEntry.day || localDay(rawEntry.capturedAt, timeZone)),
      month: String(rawEntry.month || localMonth(rawEntry.capturedAt, timeZone)),
      periodWindows: {},
      periods: {}
    };

    for (const periodName of PERIODS) {
      const session = normalizedSessionFrom(rawPeriods?.[periodName], rawKey);
      if (!session || isReasonixSyntheticSession(session, rawKey) || !hasSessionUsage(session)) continue;
      const key = sessionKey(session.client, session.sessionId);
      if (!key) continue;
      entry.client = session.client;
      entry.sessionId = session.sessionId;
      entry.periods[periodName] = session;
      const rawWindow = rawEntry.periodWindows?.[periodName] || {};
      entry.periodWindows[periodName] = {
        capturedAt: toDate(rawWindow.capturedAt || rawEntry.capturedAt).toISOString()
      };
      if (periodName === 'today') entry.periodWindows[periodName].day = String(rawWindow.day || rawEntry.day || localDay(rawEntry.capturedAt, timeZone));
      if (periodName === 'month') entry.periodWindows[periodName].month = String(rawWindow.month || rawEntry.month || localMonth(rawEntry.capturedAt, timeZone));
    }

    if (!entry.client || !entry.sessionId || Object.keys(entry.periods).length === 0) continue;
    normalized.sessions[`${entry.client}:${entry.sessionId}`] = entry;
  }

  return markSessionArchiveNormalized(normalized);
}

function extractSessionsForCapture(record, periodName) {
  const rawPeriod = record?.periods?.[periodName] || record?.[periodName];
  const rawSessions = rawPeriod?.sessions;
  if (!rawSessions || typeof rawSessions !== 'object') return [];
  const entries = Object.entries(rawSessions);
  if (entries.length === 0) return [];

  const byKey = new Map();
  let collided = false;
  for (const [rawKey, rawSession] of entries) {
    const normalized = normalizedSessionFrom(rawSession, rawKey);
    if (!normalized || isReasonixSyntheticSession(normalized, rawKey) || !hasSessionUsage(normalized)) continue;
    const key = sessionKey(normalized.client, normalized.sessionId);
    if (!key) continue;
    if (byKey.has(key)) {
      collided = true;
      break;
    }
    byKey.set(key, normalized);
  }
  if (collided) {
    return Object.values(normalizePeriod({ sessions: rawSessions }).sessions || {});
  }
  return Array.from(byKey.values());
}

function captureSessionUsageArchive(existingArchive, deviceRecord, capturedAt = new Date(), options = {}) {
  const timeZone = normalizeTimeZone(options.timeZone);
  const archive = normalizeSessionUsageArchive(existingArchive, { timeZone });
  if (!deviceRecord || typeof deviceRecord !== 'object') return archive;

  const captureDate = toDate(capturedAt);
  const captureIso = captureDate.toISOString();
  const captureDay = localDay(captureDate, timeZone);
  const captureMonth = localMonth(captureDate, timeZone);

  for (const periodName of PERIODS) {
    const sessions = extractSessionsForCapture(deviceRecord, periodName);
    for (const nextSession of sessions) {
      if (isTeamUsageClient(nextSession.client) || isReasonixSyntheticSession(nextSession) || !hasSessionUsage(nextSession)) continue;
      const archiveKey = sessionKey(nextSession.client, nextSession.sessionId);
      if (!archiveKey) continue;
      const entry = archive.sessions[archiveKey] || {
        client: nextSession.client,
        sessionId: nextSession.sessionId,
        capturedAt: captureIso,
        day: captureDay,
        month: captureMonth,
        periodWindows: {},
        periods: {}
      };
      const window = entry.periodWindows?.[periodName] || {};
      const sameWindow = periodName === 'today'
        ? window.day === captureDay
        : periodName === 'month'
          ? window.month === captureMonth
          : true;
      if (sameJson(entry.periods[periodName], nextSession) && sameWindow) continue;
      entry.client = nextSession.client;
      entry.sessionId = nextSession.sessionId;
      entry.capturedAt = captureIso;
      entry.day = captureDay;
      entry.month = captureMonth;
      entry.periods[periodName] = nextSession;
      entry.periodWindows = entry.periodWindows || {};
      entry.periodWindows[periodName] = { capturedAt: captureIso };
      if (periodName === 'today') entry.periodWindows[periodName].day = captureDay;
      if (periodName === 'month') entry.periodWindows[periodName].month = captureMonth;
      archive.sessions[archiveKey] = entry;
      markSessionArchiveDirty(archive);
    }
  }

  // Entries added above come straight out of normalizeSession(), so the archive is
  // still canonical and the next pass can skip the full re-normalization.
  return markSessionArchiveNormalized(archive);
}

function targetPeriod(summary, periodName) {
  if (summary.periods && typeof summary.periods === 'object') {
    summary.periods[periodName] = normalizePeriod(summary.periods[periodName]);
    return summary.periods[periodName];
  }
  summary[periodName] = normalizePeriod(summary[periodName]);
  return summary[periodName];
}

function allocateIntegerTotal(total, weightedEntries) {
  if (total <= 0 || weightedEntries.length === 0) return new Map();
  const weightTotal = weightedEntries.reduce((sum, [, weight]) => sum + weight, 0);
  const allocations = weightedEntries.map(([key, weight]) => {
    const exact = total * weight / weightTotal;
    return { key, value: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let remaining = total - allocations.reduce((sum, item) => sum + item.value, 0);
  allocations.sort((a, b) => b.remainder - a.remainder || a.key.localeCompare(b.key));
  for (let index = 0; index < remaining; index += 1) allocations[index].value += 1;
  return new Map(allocations.map(({ key, value }) => [key, value]));
}

// Per-session contribution to a period, computed once per session object.
//
// Reapplying an archive recomputes every archived session on every tick, and the
// integer re-allocation over `models` is the expensive part. Archived sessions are
// immutable between archive writes (entries are replaced, never mutated), so a
// WeakMap keyed by the session object can memoize the answer indefinitely; a
// replaced entry becomes unreachable and its cache entry is collected with it.
const sessionBreakdownCache = new WeakMap();

function computeSessionContribution(session) {
  const cached = sessionBreakdownCache.get(session);
  if (cached) return cached;

  const client = session.client;
  const cacheRead = Math.max(0, Math.round(numberValue(session.cacheReadTokens)));
  const cacheWrite = Math.max(0, Math.round(numberValue(session.cacheWriteTokens)));
  const output = Math.max(0, Math.round(numberValue(session.outputTokens)));

  const modelTokens = Object.entries(session.models || {})
    .map(([model, tokens]) => [model, numberValue(tokens)])
    .filter(([, tokens]) => tokens > 0);
  const totalModelTokens = modelTokens.reduce((sum, [, tokens]) => sum + tokens, 0);

  let modelCacheReads = null;
  let modelCacheWrites = null;
  let modelOutputs = null;
  if (totalModelTokens > 0) {
    modelCacheReads = allocateIntegerTotal(cacheRead, modelTokens);
    modelCacheWrites = allocateIntegerTotal(cacheWrite, modelTokens);
    modelOutputs = allocateIntegerTotal(output, modelTokens);
  }

  const contribution = {
    client,
    cacheRead,
    cacheWrite,
    output,
    modelTokens,
    modelCacheReads,
    modelCacheWrites,
    modelOutputs
  };
  sessionBreakdownCache.set(session, contribution);
  return contribution;
}

function applySessionContribution(period, contribution) {
  const { client, cacheRead, cacheWrite, output, modelTokens } = contribution;
  if (cacheRead > 0) period.clientCacheReads[client] = mapNumber(period.clientCacheReads, client) + cacheRead;
  if (cacheWrite > 0) period.clientCacheWrites[client] = mapNumber(period.clientCacheWrites, client) + cacheWrite;
  if (output > 0) period.clientOutputs[client] = mapNumber(period.clientOutputs, client) + output;
  if (modelTokens.length === 0) return;

  const { modelCacheReads, modelCacheWrites, modelOutputs } = contribution;
  for (const [model] of modelTokens) {
    const cr = modelCacheReads.get(model) || 0;
    const cw = modelCacheWrites.get(model) || 0;
    const ou = modelOutputs.get(model) || 0;
    if (cr > 0) period.modelCacheReads[model] = mapNumber(period.modelCacheReads, model) + cr;
    if (cw > 0) period.modelCacheWrites[model] = mapNumber(period.modelCacheWrites, model) + cw;
    if (ou > 0) period.modelOutputs[model] = mapNumber(period.modelOutputs, model) + ou;
  }
}

function addArchivedSession(period, session) {
  const key = sessionKey(session.client, session.sessionId);
  if (!key || hasOwn(period.sessions, key)) return;

  const archived = { ...clone(session), archived: true };
  period.sessions[key] = archived;
  const tokens = Math.max(0, Math.round(numberValue(archived.totalTokens)));
  const cost = numberValue(archived.costUsd);
  const cacheRead = Math.max(0, Math.round(numberValue(archived.cacheReadTokens)));
  const cacheWrite = Math.max(0, Math.round(numberValue(archived.cacheWriteTokens)));
  const output = Math.max(0, Math.round(numberValue(archived.outputTokens)));

  period.totalTokens += tokens;
  period.costUsd += cost;
  period.cacheReadTokens += cacheRead;
  period.cacheWriteTokens += cacheWrite;
  period.outputTokens += output;
  if (tokens > 0) period.clients[archived.client] = mapNumber(period.clients, archived.client) + tokens;
  if (cost > 0) period.clientCosts[archived.client] = mapNumber(period.clientCosts, archived.client) + cost;
  // Tag what this restore added instead of leaving it indistinguishable from a live
  // scan. 累计 is the only period that takes every archive entry unconditionally, so
  // without this counter the headline figure cannot be reconciled against tokscale
  // and has to be taken on trust.
  period.archivedTokens = numberValue(period.archivedTokens) + tokens;
  period.archivedCostUsd = numberValue(period.archivedCostUsd) + cost;
  if (tokens > 0) {
    period.archivedClients = period.archivedClients && typeof period.archivedClients === 'object'
      ? period.archivedClients
      : Object.create(null);
    period.archivedClients[archived.client] = mapNumber(period.archivedClients, archived.client) + tokens;
  }

  for (const [model, modelTokens] of Object.entries(archived.models || {})) {
    const next = Math.max(0, Math.round(numberValue(modelTokens)));
    if (next <= 0) continue;
    period.models[model] = mapNumber(period.models, model) + next;
    const models = ensureNestedMap(period.clientModels, archived.client);
    models[model] = mapNumber(models, model) + next;
  }
  for (const [model, modelCost] of Object.entries(archived.modelCosts || {})) {
    const next = numberValue(modelCost);
    if (next <= 0) continue;
    period.modelCosts[model] = mapNumber(period.modelCosts, model) + next;
    const costs = ensureNestedMap(period.clientModelCosts, archived.client);
    costs[model] = mapNumber(costs, model) + next;
  }

  applySessionContribution(period, computeSessionContribution(archived));
}

function cloneSummaryPeriodsForTransform(summary) {
  if (!summary || typeof summary !== 'object') return {};
  const next = { ...summary };
  const hasNestedPeriods = next.periods && typeof next.periods === 'object';
  if (hasNestedPeriods) next.periods = { ...next.periods };
  const periodContainer = hasNestedPeriods ? next.periods : next;
  for (const periodName of PERIODS) {
    const period = periodContainer?.[periodName];
    if (!period || typeof period !== 'object') continue;
    const periodCopy = { ...period };
    if (hasOwn(periodCopy, 'sessions') && periodCopy.sessions && typeof periodCopy.sessions === 'object') {
      const filtered = filterReasonixSyntheticSessions(periodCopy.sessions);
      periodCopy.sessions = filtered === periodCopy.sessions ? { ...filtered } : filtered;
    }
    periodContainer[periodName] = periodCopy;
  }
  return next;
}

function applySessionUsageArchive(summary, archive, options = {}) {
  const timeZone = normalizeTimeZone(options.timeZone);
  const normalizedArchive = normalizeSessionUsageArchive(archive, { timeZone });
  const now = toDate(options.now);
  const next = cloneSummaryPeriodsForTransform(summary);
  const periodContainer = next.periods && typeof next.periods === 'object' ? next.periods : next;
  const targetPeriods = new Map();
  const targetFor = (periodName) => {
    if (!targetPeriods.has(periodName)) targetPeriods.set(periodName, targetPeriod(next, periodName));
    return targetPeriods.get(periodName);
  };

  const todayKey = localDay(now, timeZone);
  const monthKey = localMonth(now, timeZone);

  for (const entry of Object.values(normalizedArchive.sessions)) {
    for (const periodName of PERIODS) {
      const session = entry.periods?.[periodName];
      if (!session || !hasSessionUsage(session)) continue;
      const window = entry.periodWindows?.[periodName] || {};
      const inWindow = periodName === 'today'
        ? (window.day || entry.day) === todayKey
        : periodName === 'month'
          ? (window.month || entry.month) === monthKey
          : periodName === 'allTime';
      if (!inWindow) continue;
      const key = sessionKey(session.client, session.sessionId);
      if (!key) continue;
      // Fast skip before normalizing the entire target period when the session is
      // already live under its canonical key.
      const existingSessions = periodContainer?.[periodName]?.sessions;
      if (existingSessions && hasOwn(existingSessions, key)) continue;
      addArchivedSession(targetFor(periodName), session);
    }
  }

  return next;
}

/**
 * Restore archived (pruned) sessions into one arbitrary calendar window.
 *
 * `applySessionUsageArchive` answers the fixed today/month/allTime tabs. A custom
 * range — and the 昨日 / 本周 presets, which are ranges the UI computes — needs the
 * same restoration, or a day whose tool already pruned its sessions reads lower
 * here than in the 本月 tab: the same day measured two ways. Membership is decided
 * by the archived day bucket, de-duplication by the shared `client:sessionId` key,
 * and the caller's own hour-level filter still runs afterwards, so a partial window
 * cannot gain a day it does not cover.
 */
function applySessionUsageArchiveRange(period, archive, range) {
  if (!period || typeof period !== 'object') return period;
  const startDate = String(range?.startDate || '');
  const endDate = String(range?.endDate || '');
  if (!startDate || !endDate) return period;
  if (!period.sessions || typeof period.sessions !== 'object') period.sessions = Object.create(null);
  const normalized = normalizeSessionUsageArchive(archive);
  for (const entry of Object.values(normalized.sessions || {})) {
    const session = entry?.periods?.today;
    if (!session || !hasSessionUsage(session)) continue;
    const day = entry?.periodWindows?.today?.day || entry?.day;
    if (!day || day < startDate || day > endDate) continue;
    addArchivedSession(period, session);
  }
  return period;
}

function sessionUsageArchivePath(options = {}) {
  return options.path || path.join(sharedDataDir(options), 'session-usage-archive.json');
}

function readSessionUsageArchive(options = {}) {
  const read = options.readJson || readJson;
  return normalizeSessionUsageArchive(read(sessionUsageArchivePath(options), {}), options);
}

function writeSessionUsageArchive(archive, options = {}) {
  const write = options.writeJsonAtomic || writeJsonAtomic;
  write(sessionUsageArchivePath(options), normalizeSessionUsageArchive(archive, options));
}

function clearSessionUsageArchive(options = {}) {
  const unlink = options.unlinkSync || fs.unlinkSync;
  try {
    unlink(sessionUsageArchivePath(options));
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

module.exports = {
  applySessionUsageArchiveRange,
  applySessionUsageArchive,
  captureSessionUsageArchive,
  clearSessionUsageArchive,
  consumeSessionArchiveDirty,
  normalizeSessionUsageArchive,
  readSessionUsageArchive,
  sessionUsageArchiveDate,
  sessionUsageArchivePath,
  writeSessionUsageArchive
};
