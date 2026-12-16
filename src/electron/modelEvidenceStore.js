'use strict';

const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { writePrivateJsonAtomic } = require('../shared/credentialStore');
const { MODEL_EVIDENCE_VERSION, MIN_COMPARABLE, runModelFingerprintAudit } = require('../shared/modelEvidence');

function createModelEvidenceStore(historyPath, audit = runModelFingerprintAudit) {
  function history() {
    try {
      const rows = JSON.parse(fs.readFileSync(historyPath(), 'utf8'));
      return Array.isArray(rows) ? rows.filter(row => row?.audit?.version === MODEL_EVIDENCE_VERSION).slice(-20) : [];
    } catch {
      return [];
    }
  }

  function usable({ audit }) {
    return audit.successfulCount === audit.sampleCount && audit.metadataMatch !== false
      && Object.keys(audit.features?.probes || {}).length >= MIN_COMPARABLE;
  }

  function list() {
    return history().reverse().map(({ id, endpoint, createdAt, audit }) => ({
      id, endpoint, createdAt, model: audit.claimedModel, verdict: audit.verdict,
      usable: usable({ audit })
    }));
  }

  let busy = false;
  async function run({ model, apiKey, baseUrl, probeCount, referenceId }, signal) {
    if (busy) throw Object.assign(new Error('Audit already running'), { code: 'audit_busy' });
    const rows = history();
    const baseline = referenceId ? rows.find(row => row.id === referenceId) : null;
    if (referenceId && (!baseline || baseline.audit.claimedModel !== model || !usable(baseline))) {
      throw Object.assign(new Error('Select a matching reference'), { code: 'invalid_reference' });
    }
    busy = true;
    try {
      const result = await audit({ model, apiKey, baseUrl, probeCount, reference: baseline?.audit.features, signal });
      const { endpoint, createdAt, audit: summary } = result;
      const record = { id: randomUUID(), endpoint, createdAt, audit: summary, referenceId: baseline?.id };
      let saved = false;
      if (summary.successfulCount) {
        try {
          writePrivateJsonAtomic(historyPath(), [...rows, record].slice(-20));
          saved = true;
        } catch { /* Keep the result visible even if local storage is unavailable. */ }
      }
      return { ...result, saved, id: record.id, referenceId: record.referenceId };
    } finally {
      busy = false;
    }
  }

  return { list, run };
}

module.exports = { createModelEvidenceStore };
