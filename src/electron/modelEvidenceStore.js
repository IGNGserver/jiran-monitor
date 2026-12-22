'use strict';

// Read-only store for legacy desktop-local fingerprint history.
//
// Active local audits were retired: this module no longer sends requests and has
// no run/busy path. It only reads, lists and prunes the bounded local history
// written by earlier releases so the trace view can keep showing past records.

const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { writePrivateJsonAtomic } = require('../shared/credentialStore');
const { MODEL_EVIDENCE_VERSION, MIN_COMPARABLE, normalizeBaseUrl } = require('../shared/modelEvidence');

function routeId(url, model) {
  return createHash('sha256').update(JSON.stringify([normalizeBaseUrl(url), model])).digest('hex');
}

function createModelEvidenceStore(historyPath) {
  let cache;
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

  function prune(since) {
    const rows = history();
    const keep = rows.filter(row => Date.parse(row.createdAt) >= since);
    if (since === Infinity || keep.length !== rows.length) {
      writePrivateJsonAtomic(historyPath(), keep);
      cache = keep;
    }
  }

  return { list, prune };
}

module.exports = { createModelEvidenceStore, routeId };
