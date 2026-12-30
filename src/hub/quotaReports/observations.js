'use strict';

const { QuotaError } = require('./validation');

// Quota attempts, account metadata and each tested model have independent
// clocks. Replaying a quota receipt cannot renew an old detection.
function mergeObservations(previous, input) {
  const next = { ...previous };
  let outcome = 'outdated';
  function accept(old, value, field) {
    if (!old || old[field] < value[field]) {
      outcome = 'updated';
      return true;
    }
    if (old[field] === value[field]) {
      if (JSON.stringify(old) !== JSON.stringify(value)) {
        // MySQL JSON can reorder keys. Compare scalar fields and model arrays.
        const keys = new Set([...Object.keys(old), ...Object.keys(value)]);
        for (const k of keys) {
          if (JSON.stringify(old[k]) !== JSON.stringify(value[k])) throw new QuotaError(409, 'observation_conflict');
        }
      }
      if (outcome !== 'updated') outcome = 'unchanged';
    }
    return false;
  }
  if (input.metadata && accept(next.metadata, input.metadata, 'observedAt')) next.metadata = input.metadata;
  const latest = new Map((next.latest || []).map(c => [c.requestedModel, c]));
  const history = [...(next.history || [])];
  for (const check of input.modelChecks) {
    if (accept(latest.get(check.requestedModel), check, 'checkedAt')) {
      latest.set(check.requestedModel, check);
      history.push(check);
    }
  }
  const newest = (a, b) => b.checkedAt.localeCompare(a.checkedAt) || a.requestedModel.localeCompare(b.requestedModel);
  next.history = history.sort(newest).slice(0, 50);
  next.latest = [...latest.values()].sort(newest).slice(0, 10);
  next.validUntil = next.latest.map(c => c.expiresAt).sort().at(-1) || null;
  return { next, outcome };
}

module.exports = { mergeObservations };
