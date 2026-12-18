'use strict';

const fs = require('node:fs');
const { randomUUID, createHash } = require('node:crypto');
const { writePrivateJsonAtomic } = require('../shared/credentialStore');
const { MODEL_EVIDENCE_VERSION, MIN_COMPARABLE, runModelFingerprintAudit, normalizeBaseUrl } = require('../shared/modelEvidence');

function routeId(url, model) {
  return createHash('sha256').update(JSON.stringify([normalizeBaseUrl(url), model])).digest('hex');
}

function createModelEvidenceStore(historyPath, audit = runModelFingerprintAudit) {
  let cache;
  let generation = 0;
  function history() {
    if (cache) return cache;
    try {
      const rows = JSON.parse(fs.readFileSync(historyPath(), 'utf8'));
      cache = Array.isArray(rows) ? rows.filter(row => row?.audit).slice(-200) : [];
    } catch {
      cache = [];
    }
    return cache;
  }

  function usable({ audit }) {
    return audit.version === MODEL_EVIDENCE_VERSION && audit.successfulCount === audit.sampleCount
      && audit.metadataMatch !== false && !(audit.features?.noise > 0.1)
      && Object.keys(audit.features?.probes || {}).length >= MIN_COMPARABLE;
  }

  function list(limit = 20) {
    return history().slice(-limit).reverse().map(({ id, endpoint, route, createdAt, audit, referenceId, automatic, confirmed }) => ({
      id, endpoint, route, createdAt, referenceId, automatic, confirmed,
      model: audit.claimedModel, verdict: audit.verdict, behavior: audit.behavior,
      names: audit.observedModels, noise: audit.features?.noise, comparable: audit.comparable,
      responseDistance: audit.responseDistance, tokenDistance: audit.tokenDistance, usable: usable({ audit })
    }));
  }

  let busy = false;
  async function run({ model, apiKey, baseUrl, probeCount, referenceId }, signal, automatic = false) {
    if (busy) throw Object.assign(new Error('Audit already running'), { code: 'audit_busy' });
    const version = generation;
    const rows = history();
    const route = routeId(baseUrl, model);
    const previous = rows.filter(row => row.route === route && row.probeCount === probeCount && row.automatic && row.audit.version === MODEL_EVIDENCE_VERSION);
    const baseline = automatic ? previous.find(row => !row.referenceId && usable(row))
      : referenceId ? rows.find(row => row.id === referenceId) : null;
    if (!automatic && referenceId && (!baseline || baseline.audit.claimedModel !== model || !usable(baseline))) {
      throw Object.assign(new Error('Select a matching reference'), { code: 'invalid_reference' });
    }
    busy = true;
    try {
      const result = await audit({ model, apiKey, baseUrl, probeCount, reference: baseline?.audit.features, signal });
      signal?.throwIfAborted();
      if (version !== generation) throw new Error('Evidence cleared');
      const { endpoint, createdAt, audit: summary } = result;
      const last = previous.at(-1);
      const confirmed = Boolean(automatic && baseline && last?.referenceId === baseline.id
        && last.audit.behavior === 'anomaly' && summary.behavior === 'anomaly'
        && last.audit.successfulCount === last.audit.sampleCount && summary.successfulCount === summary.sampleCount);
      const record = { id: randomUUID(), endpoint, route, probeCount, automatic, confirmed, createdAt, audit: summary, referenceId: baseline?.id };
      let saved = false;
      if (summary.successfulCount || automatic) {
        try {
          const next = [...history(), record].slice(-200);
          writePrivateJsonAtomic(historyPath(), next);
          cache = next;
          saved = true;
        } catch { /* Keep the result visible even if local storage is unavailable. */ }
      }
      return { ...result, saved, id: record.id, referenceId: record.referenceId };
    } finally {
      busy = false;
    }
  }

  function prune(since) {
    const rows = history();
    const keep = rows.filter(row => Date.parse(row.createdAt) >= since);
    if (since === Infinity) generation++;
    if (since === Infinity || keep.length !== rows.length) {
      writePrivateJsonAtomic(historyPath(), keep);
      cache = keep;
    }
  }

  return { list, run, prune, get busy() { return busy; } };
}

module.exports = { createModelEvidenceStore, routeId };
