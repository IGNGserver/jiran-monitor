'use strict';

// Manual pricing rules are scoped by the same tuple an ingest event carries:
// model plus optional device, client and provider. Empty strings are the
// wildcards, matching the `model_pricing` column defaults and unique key.
const SCOPE_FIELDS = Object.freeze(['model', 'deviceId', 'client', 'provider']);
const SCOPE_MAX_LENGTHS = Object.freeze({
  model: 255,
  deviceId: 191,
  client: 100,
  provider: 255
});
const RESERVED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

function clean(value) {
  const text = value === null || value === undefined ? '' : String(value).trim();
  if (!text) return '';
  return RESERVED_KEYS.has(text.toLowerCase()) ? '' : text;
}

function normalizePricingScope(input = {}) {
  if (typeof input === 'string') {
    return { model: clean(input), deviceId: '', client: '', provider: '' };
  }
  const source = input && typeof input === 'object' ? input : {};
  const pick = (camel, snake) => (source[camel] !== undefined && source[camel] !== null
    ? source[camel]
    : source[snake]);
  return {
    model: clean(pick('model', 'model')),
    deviceId: clean(pick('deviceId', 'device_id')),
    client: clean(pick('client', 'client')),
    provider: clean(pick('provider', 'provider'))
  };
}

function pricingScopeKey(input) {
  const scope = normalizePricingScope(input);
  return JSON.stringify([scope.model, scope.deviceId, scope.client, scope.provider]);
}

function pricingScopeValidationError(input) {
  const scope = normalizePricingScope(input);
  if (!scope.model) return { error: 'model_required', message: 'model is required' };
  for (const field of SCOPE_FIELDS) {
    const maxLength = SCOPE_MAX_LENGTHS[field];
    if (scope[field].length > maxLength) {
      return { error: 'field_too_long', field, maxLength, message: `${field} exceeds ${maxLength} characters` };
    }
  }
  return null;
}

// Most specific first. A missing/null event provider is the empty wildcard:
// provider-specific rules are skipped, then device/client and global fallbacks
// still apply; a rule matching the event's own provider wins first.
function pricingCandidateScopes(deviceId, event = {}) {
  const model = clean(event?.model);
  if (!model) return [];
  const device = clean(deviceId !== undefined ? deviceId : event?.deviceId);
  const client = clean(event?.client);
  const provider = clean(event?.provider);
  const candidates = [
    { model, deviceId: device, client, provider },
    { model, deviceId: device, client, provider: '' },
    { model, deviceId: '', client: '', provider },
    { model, deviceId: '', client, provider: '' },
    { model, deviceId: '', client: '', provider: '' }
  ];
  const seen = new Set();
  const out = [];
  for (const candidate of candidates) {
    const key = pricingScopeKey(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out;
}

function addObservedScope(observed, scope) {
  const normalized = normalizePricingScope(scope);
  if (!normalized.deviceId || !normalized.model) return;
  const key = pricingScopeKey(normalized);
  if (!observed.has(key)) observed.set(key, normalized);
}

// Observed tuples from a stored device snapshot: client/model pairs across
// periods, plus a session's single provider when it reports exactly one.
function pricingScopesFromDeviceSnapshot(record) {
  const deviceId = clean(record?.deviceId);
  if (!deviceId) return [];
  const observed = new Map();
  const periods = record?.periods && typeof record.periods === 'object'
    ? Object.values(record.periods)
    : [];
  for (const period of periods) {
    if (!period || typeof period !== 'object') continue;
    const clientModels = period.clientModels && typeof period.clientModels === 'object'
      ? period.clientModels
      : {};
    for (const [rawClient, models] of Object.entries(clientModels)) {
      const client = clean(rawClient);
      if (!client || !models || typeof models !== 'object') continue;
      for (const rawModel of Object.keys(models)) {
        addObservedScope(observed, { deviceId, client, provider: '', model: rawModel });
      }
    }
    const sessions = period.sessions && typeof period.sessions === 'object'
      ? period.sessions
      : {};
    for (const session of Object.values(sessions)) {
      if (!session || typeof session !== 'object') continue;
      const client = clean(session.client);
      if (!client) continue;
      const providers = Object.keys(session.providers && typeof session.providers === 'object'
        ? session.providers
        : {}).map(clean).filter(Boolean);
      const provider = providers.length === 1 ? providers[0] : '';
      const models = session.models && typeof session.models === 'object'
        ? Object.keys(session.models)
        : [];
      for (const rawModel of models) {
        addObservedScope(observed, { deviceId, client, provider, model: rawModel });
      }
    }
  }
  return [...observed.values()];
}

module.exports = {
  SCOPE_FIELDS,
  SCOPE_MAX_LENGTHS,
  normalizePricingScope,
  pricingCandidateScopes,
  pricingScopeKey,
  pricingScopeValidationError,
  pricingScopesFromDeviceSnapshot
};
