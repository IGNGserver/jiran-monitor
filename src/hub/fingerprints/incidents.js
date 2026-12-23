'use strict';

const { randomUUID } = require('node:crypto');
const { LIMITS, jsonWithinLimit } = require('./policy');

function activeKey(p, family, cause) {
  const base = `${p.id}:${p.evidenceRev}:${family}`;
  return family === 'coverage' && cause ? `${base}:${cause}` : base;
}

function sanitize(summary) {
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) return {};
  const allowed = {};
  if (Array.isArray(summary.reasonCodes)) {
    allowed.reasonCodes = [...new Set(summary.reasonCodes.filter(item => typeof item === 'string' && item.length <= 48))].slice(0, 16);
  }
  for (const key of ['planned', 'valid', 'changed', 'comparable', 'failureStreak']) {
    if (Number.isInteger(summary[key]) && summary[key] >= 0) allowed[key] = summary[key];
  }
  for (const key of ['identity', 'behavior', 'outcome', 'source']) {
    if (typeof summary[key] === 'string' && summary[key].length <= 48) allowed[key] = summary[key];
  }
  if (summary.reviewRequired === true) allowed.reviewRequired = true;
  return allowed;
}

function boundedSummary(existing, incoming, runId) {
  const previous = sanitize(existing?.summary);
  const next = sanitize(incoming);
  const runIds = Array.isArray(existing?.summary?.runIds)
    ? existing.summary.runIds.filter(item => typeof item === 'string' && item.length <= 36) : [];
  if (runId && !runIds.includes(runId)) runIds.push(runId);
  const merged = { ...previous, ...next, runIds: runIds.slice(-LIMITS.maxIncidentRunIds) };
  if (!jsonWithinLimit(merged, LIMITS.maxIncidentSummaryBytes)) {
    return { reasonCodes: (merged.reasonCodes || []).slice(0, 8), runIds: merged.runIds.slice(-5) };
  }
  return merged;
}

async function applyIncident(db, p, family, update, runId = null) {
  if (!update || !update.level) return;
  if (update.level === 'resolve') {
    if (family === 'coverage') {
      await db.resolveFamilyIncidents(p.id, 'coverage', 'recovered');
    } else {
      const existing = await db.getActiveIncident(activeKey(p, family, null));
      if (existing) await db.resolveIncident(existing.id, 'recovered');
    }
    return;
  }
  const cause = typeof update.cause === 'string' && update.cause ? update.cause.slice(0, 48) : family;
  const severity = update.level === 'high' ? 'high' : 'warning';
  const key = activeKey(p, family, cause);
  const existing = await db.getActiveIncident(key);
  const summary = boundedSummary(existing, update.summary, runId);
  if (!existing) {
    await db.insertIncident({
      id: randomUUID(),
      profileId: p.id,
      evidenceRevision: p.evidenceRev,
      family,
      cause,
      activeKey: key,
      severity,
      state: 'open',
      revision: 1,
      firstRunId: runId,
      lastRunId: runId,
      occurrences: 1,
      summary
    });
    return;
  }
  const escalated = existing.severity !== 'high' && severity === 'high';
  const materiallyChanged = existing.cause !== cause || escalated
    || (summary.reviewRequired && !existing.summary?.reviewRequired);
  const nextSeverity = existing.severity === 'high' ? 'high' : severity;
  const reopen = materiallyChanged;
  await db.updateIncident(existing.id, {
    severity: nextSeverity,
    cause,
    state: reopen ? 'open' : existing.state,
    acknowledgedAt: reopen ? null : existing.acknowledgedAt,
    revision: existing.revision + 1,
    occurrences: existing.occurrences + 1,
    lastRunId: runId || existing.lastRunId,
    summary
  });
}

async function resolveProfileIncidents(db, profileId, resolution) {
  await db.resolveProfileIncidents(profileId, resolution);
}

module.exports = { activeKey, applyIncident, resolveProfileIncidents, boundedSummary, sanitize };
