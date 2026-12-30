'use strict';

const { canonical, check, identifier } = require('./fingerprints/policy');

const DISCLAIMER_VERSION = '2026-12-v1';
const SUBSCRIPTION_PROVIDERS = new Set([
  'codex', 'antigravity', 'claude', 'cursor', 'copilot', 'gemini', 'grok', 'warp', 'qoder', 'opencode', 'ollama'
]);
const CODEX_BASE = 'https://chatgpt.com/backend-api/codex';

function requireDisclaimer(provider, version) {
  if (SUBSCRIPTION_PROVIDERS.has(provider) && version !== DISCLAIMER_VERSION) {
    throw Object.assign(new Error('disclaimer_required'), {
      code: 'disclaimer_required', status: 422, safe: true, disclaimerVersion: DISCLAIMER_VERSION
    });
  }
}

function onlyFields(value, fields) {
  check(value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => fields.includes(key)), 'invalid_probe_config');
}

function flag(value, fallback = false) {
  if (value === undefined) return fallback;
  check(typeof value === 'boolean', 'invalid_probe_flag');
  return value;
}

function normalizeSchedule(schedule = {}) {
  onlyFields(schedule, ['enabled', 'mode', 'intervalMinutes', 'timeOfDay', 'timeZone']);
  const { mode = 'interval', intervalMinutes = 1440, timeOfDay, timeZone = 'UTC' } = schedule;
  check(['interval', 'daily_time'].includes(mode), 'invalid_schedule');
  check(Number.isInteger(intervalMinutes) && intervalMinutes >= 30 && intervalMinutes <= 10080, 'invalid_interval');
  if (mode === 'daily_time' || timeOfDay !== undefined) {
    check(typeof timeOfDay === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(timeOfDay), 'invalid_time');
  }
  check(typeof timeZone === 'string' && /^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/.test(timeZone), 'invalid_time_zone');
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch { check(false, 'invalid_time_zone'); }
  return { enabled: flag(schedule.enabled), mode, intervalMinutes, ...(timeOfDay ? { timeOfDay } : {}), timeZone };
}

function normalizeFingerprintConfig(config, provider) {
  if (config === null) return null;
  onlyFields(config, ['models', 'protocol', 'baseUrl', 'allowPrivateNetwork', 'schedule']);
  const { protocol, models } = config;
  check(['antigravity', 'codex_cli', 'openai_chat', 'openai_responses', 'anthropic_messages'].includes(protocol), 'invalid_protocol');
  check(Array.isArray(models) && models.length <= 10, 'invalid_models');
  const unique = new Map();
  for (const model of models) {
    onlyFields(model, ['requestedModel', 'expectedModel', 'acceptedAliases']);
    const { requestedModel, expectedModel = requestedModel, acceptedAliases = [] } = model;
    check(identifier(requestedModel) && identifier(expectedModel), 'invalid_model');
    check(Array.isArray(acceptedAliases) && acceptedAliases.length <= 32
      && acceptedAliases.every(identifier), 'invalid_aliases');
    if (!unique.has(requestedModel)) {
      unique.set(requestedModel, { requestedModel, expectedModel, acceptedAliases: [...new Set(acceptedAliases)] });
    }
  }
  const allowPrivateNetwork = flag(config.allowPrivateNetwork);
  let baseUrl = config.baseUrl === undefined || config.baseUrl === '' ? '' : canonical(config.baseUrl);
  if (protocol === 'antigravity') {
    check(provider === 'antigravity' && !allowPrivateNetwork && !baseUrl, 'unsafe_endpoint');
  }
  if (protocol === 'codex_cli') {
    // An OAuth bearer must never be redirected to a configurable API host.
    check(provider === 'codex' && !allowPrivateNetwork && (!baseUrl || baseUrl === CODEX_BASE), 'unsafe_endpoint');
    baseUrl = CODEX_BASE;
  }
  return { protocol, models: [...unique.values()], baseUrl, allowPrivateNetwork, schedule: normalizeSchedule(config.schedule) };
}

function probeSettings(provider, input, now, previous = null) {
  const patch = previous ? {} : {
    disclaimerAcceptedVersion: '', disclaimerAcceptedAt: null, fingerprintConfig: null
  };
  if (!previous || input.quotaProbeEnabled !== undefined) patch.quotaProbeEnabled = flag(input.quotaProbeEnabled, true);
  if (!previous || input.fingerprintProbeEnabled !== undefined) patch.fingerprintProbeEnabled = flag(input.fingerprintProbeEnabled);
  const enabling = (patch.quotaProbeEnabled && (!previous || previous.quotaProbeEnabled === false))
    || (patch.fingerprintProbeEnabled && !previous?.fingerprintProbeEnabled);
  if (enabling) requireDisclaimer(provider, previous?.disclaimerAcceptedVersion === DISCLAIMER_VERSION
    ? DISCLAIMER_VERSION : input.disclaimerAcceptedVersion);
  if (input.disclaimerAcceptedVersion !== undefined && input.disclaimerAcceptedVersion !== '') {
    check(input.disclaimerAcceptedVersion === DISCLAIMER_VERSION, 'invalid_disclaimer_version');
    patch.disclaimerAcceptedVersion = DISCLAIMER_VERSION;
    patch.disclaimerAcceptedAt = new Date(now()).toISOString();
  }
  if (input.fingerprintConfig !== undefined) {
    patch.fingerprintConfig = normalizeFingerprintConfig(input.fingerprintConfig, provider);
  }
  return patch;
}

module.exports = {
  CODEX_BASE, DISCLAIMER_VERSION, SUBSCRIPTION_PROVIDERS, requireDisclaimer, onlyFields, normalizeFingerprintConfig, probeSettings
};
