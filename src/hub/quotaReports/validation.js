'use strict';

const { identifier } = require('../fingerprints/policy');
const { LIMIT_PROVIDER_IDS } = require('../../shared/limitProviders');
const { normalizeLimitWindow } = require('../../shared/limits');

class QuotaError extends Error {
  constructor(status, code, issue) {
    super(code);
    this.status = status;
    this.code = code;
    if (issue) this.issues = [issue];
  }
}

function check(valid, field, code = 'invalid_value') {
  if (!valid) throw new QuotaError(422, 'invalid_quota_report', { field, code });
}

function fields(input, names, field) {
  check(input && typeof input === 'object' && !Array.isArray(input), field);
  check(Object.keys(input).every(key => names.includes(key)), field, 'unknown_field');
}

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

function alias(value, field, max = 64) {
  check(typeof value === 'string' && value.length <= max * 2, field);
  const text = value.normalize('NFKC').trim().replace(/ +/g, ' ');
  check(!/\p{C}|[\r\n\t]/u.test(value) && [...text].length <= max && /[\p{L}\p{N}]/u.test(text), field);
  check(/^[\p{L}\p{M}\p{N} ._+-]+$/u.test(text), field);
  check(!/(?:^|[ ._-])(?:bearer|authorization|cookie|password|api[-_ ]?key|secret|token|sessionid|access[-_ ]?token|sk[-_]|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza|eyJ)/i.test(text), field);
  check(uuid.test(text) || !/[a-zA-Z0-9_-]{32,}|\d{10,}/.test(text), field);
  return text;
}

function timestamp(value, field) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value), field);
  const date = new Date(value);
  check(Number.isFinite(+date) && date.toISOString().slice(0, 19) === value.slice(0, 19), field);
  return date;
}

function amount(value, field, max = 1e12) {
  check(Number.isFinite(value) && value >= 0 && value <= max, field, 'out_of_range');
  return value;
}

function windowValue(input, index) {
  const path = `windows[${index}]`;
  fields(input, ['kind', 'label', 'metric', 'usedPercent', 'used', 'limit', 'remaining', 'windowMinutes', 'resetsAt'], path);
  const { kind, label, metric, usedPercent, used, limit, remaining, windowMinutes, resetsAt } = input;
  check(['session', 'weekly', 'billing', 'named', 'credits'].includes(kind), path + '.kind');
  check(metric === undefined || metric === 'credits', path + '.metric');
  const result = { kind, metric: kind === 'credits' ? 'credits' : metric };
  if (label !== undefined || kind === 'named') {
    result.label = alias(label, path + '.label', 32);
    check(/^[a-z0-9 +._-]+$/i.test(result.label), path + '.label');
  }
  if (windowMinutes !== undefined) {
    check(Number.isInteger(windowMinutes) && windowMinutes >= 1 && windowMinutes <= 525600, path + '.windowMinutes');
    result.windowMinutes = windowMinutes;
  }
  if (resetsAt !== undefined) result.resetsAt = timestamp(resetsAt, path + '.resetsAt').toISOString();
  if (usedPercent !== undefined) {
    check(used === undefined && limit === undefined && remaining === undefined, path);
    result.usedPercent = amount(usedPercent, path + '.usedPercent', 100);
  } else if (limit !== undefined) {
    result.limit = amount(limit, path + '.limit');
    check(limit > 0 && (used === undefined) !== (remaining === undefined), path);
    result.used = used === undefined ? limit - amount(remaining, path + '.remaining', limit) : amount(used, path + '.used', limit);
    result.remaining = limit - result.used;
  } else {
    check(kind === 'credits' && used === undefined, path);
    result.remaining = amount(remaining, path + '.remaining');
    result.showMeter = false;
  }
  return normalizeLimitWindow(result);
}

function observation(input, now) {
  fields(input, ['externalId', 'provider', 'displayName', 'planLabel', 'observedAt', 'status', 'windows', 'balance'], 'account');
  const { externalId, provider, status = 'ok', windows = [] } = input;
  check(typeof externalId === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(externalId), 'externalId');
  alias(externalId, 'externalId');
  check(LIMIT_PROVIDER_IDS.includes(provider), 'provider');
  const displayName = input.displayName === undefined ? '' : alias(input.displayName, 'displayName');
  check(!displayName.includes('+'), 'displayName');
  const planLabel = input.planLabel === undefined ? '' : alias(input.planLabel, 'planLabel', 32);
  const observedAt = timestamp(input.observedAt, 'observedAt');
  check(+observedAt >= now - 3600000 && +observedAt <= now + 120000, 'observedAt', 'out_of_range');
  check(status === 'ok' || status === 'unavailable', 'status');
  check(Array.isArray(windows) && windows.length <= 8, 'windows');
  const normalized = windows.map(windowValue);
  const identity = w => [w.kind, w.metric, w.label.toLowerCase(), w.windowMinutes].join(':');
  normalized.sort((a, b) => identity(a).localeCompare(identity(b), 'en'));
  const keys = normalized.map(identity);
  check(new Set(keys).size === keys.length, 'windows', 'duplicate_window');
  let balance = null;
  if (input.balance !== undefined) {
    fields(input.balance, ['amount', 'currency'], 'balance');
    const { currency } = input.balance;
    check(currency === 'USD' || currency === 'CNY', 'balance.currency');
    check(!normalized.some(w => w.metric === 'credits'), 'balance', 'duplicate_window');
    balance = { amount: amount(input.balance.amount, 'balance.amount'), currency };
  }
  check((status === 'ok') === Boolean(normalized.length || balance), 'status', 'invalid_measurements');
  return { provider, externalId, displayName, planLabel, observedAt, status, windows: normalized, balance };
}

function modelCheck(input, now) {
  fields(input, ['requestedModel', 'reportedModel', 'status', 'kind', 'confidence', 'samples', 'samplesExpected',
    'reasonCode', 'checkedAt', 'expiresAt', 'nextCheckAt'], 'modelCheck');
  const { requestedModel, reportedModel = '', status, kind = 'identity', confidence, samples, samplesExpected } = input;
  check(identifier(requestedModel) && (reportedModel === '' || identifier(reportedModel)), 'model');
  check(['identity', 'availability', 'capability'].includes(kind), 'kind');
  check(['match', 'mismatch', 'degraded', 'unknown', 'disabled', 'unavailable'].includes(status), 'status');
  const checkedAt = timestamp(input.checkedAt, 'checkedAt');
  const expiresAt = timestamp(input.expiresAt, 'expiresAt');
  check(+checkedAt <= now + 120000 && +checkedAt >= now - 30 * 86400000
    && +expiresAt > +checkedAt && +expiresAt - checkedAt <= 30 * 86400000, 'checkedAt', 'out_of_range');
  const value = { requestedModel, reportedModel, status, kind,
    checkedAt: checkedAt.toISOString(), expiresAt: expiresAt.toISOString() };
  if (confidence !== undefined) value.confidence = amount(confidence, 'confidence', 1);
  for (const [k, n] of Object.entries({ samples, samplesExpected })) {
    if (n === undefined) continue;
    check(Number.isInteger(n) && n >= 0 && n <= 1000000, k);
    value[k] = n;
  }
  if (input.nextCheckAt !== undefined) value.nextCheckAt = timestamp(input.nextCheckAt, 'nextCheckAt').toISOString();
  if (input.reasonCode !== undefined) {
    check(['auth_disabled', 'fingerprint_match', 'fingerprint_mismatch', 'insufficient_samples', 'cooldown',
      'quota_exhausted', 'upstream_error', 'unknown'].includes(input.reasonCode), 'reasonCode');
    value.reasonCode = input.reasonCode;
  }
  return value;
}

function accountReport(input, now) {
  fields(input, ['provider', 'externalId', 'displayName', 'planLabel', 'quota', 'state', 'models', 'modelChecks', 'observedAt'], 'account');
  const { provider, externalId, displayName, planLabel, quota, state, models, modelChecks = [] } = input;
  if (quota !== undefined) fields(quota, ['observedAt', 'status', 'windows', 'balance'], 'quota');
  const spec = observation({ provider, externalId, displayName, planLabel,
    ...(quota || { status: 'unavailable', observedAt: new Date(now).toISOString() }) }, now);
  check(Array.isArray(modelChecks) && modelChecks.length <= 10, 'modelChecks');
  const checks = modelChecks.map(c => modelCheck(c, now));
  check(new Set(checks.map(c => c.requestedModel)).size === checks.length, 'modelChecks', 'duplicate_model');
  let metadata;
  if (state !== undefined || models !== undefined) {
    check(state === undefined || ['active', 'disabled', 'cooldown', 'exhausted', 'unknown'].includes(state), 'state');
    check(models === undefined || (Array.isArray(models) && models.length <= 100 && models.every(identifier)), 'models');
    const at = timestamp(input.observedAt ?? quota?.observedAt, 'observedAt');
    check(+at >= now - 3600000 && +at <= now + 120000, 'observedAt');
    metadata = { observedAt: at.toISOString(), state: state || 'unknown',
      ...(models ? { models: [...new Set(models)].sort() } : {}) };
  }
  check(quota || checks.length > 0, 'measurements');
  return { ...spec, evidence: { metadata, modelChecks: checks }, hasQuota: Boolean(quota) };
}

function parseBatch(body, now, version = 1) {
  fields(body, ['schemaVersion', 'accounts'], 'request');
  if (body.schemaVersion !== version) throw new QuotaError(400, 'unsupported_schema_version');
  check(Array.isArray(body.accounts) && body.accounts.length >= 1 && body.accounts.length <= 100, 'accounts');
  const seen = new Set();
  const issues = [];
  const accounts = body.accounts.map((input, index) => {
    try {
      const account = version === 2 ? accountReport(input, now) : observation(input, now);
      const key = account.provider + ':' + account.externalId;
      check(!seen.has(key), 'externalId', 'duplicate_account');
      seen.add(key);
      return account;
    } catch (error) {
      if (!error.issues) throw error;
      if (issues.length < 20) issues.push({ index, ...error.issues[0] });
    }
  });
  if (issues.length) {
    throw Object.assign(new QuotaError(422, 'invalid_quota_report'), { issues });
  }
  return accounts;
}

function sourceSettings(input, current = {}) {
  fields(input, ['sourceName', 'sourceKind', 'enabled', 'staleAfterSeconds', 'expireAfterSeconds', 'accountLimit'], 'source');
  const {
    sourceName = current.source_name, sourceKind = current.source_kind ?? 'custom',
    enabled = Boolean(current.enabled ?? true), staleAfterSeconds = current.stale_after_seconds ?? 900,
    expireAfterSeconds = current.expire_after_seconds ?? 86400, accountLimit = current.account_limit ?? 64
  } = input;
  check(['account_pool', 'quota_checker', 'custom'].includes(sourceKind), 'sourceKind');
  check(typeof enabled === 'boolean', 'enabled');
  check(Number.isInteger(staleAfterSeconds) && staleAfterSeconds >= 60 && staleAfterSeconds <= 86400, 'staleAfterSeconds');
  check(Number.isInteger(expireAfterSeconds) && expireAfterSeconds >= 900 && expireAfterSeconds <= 604800
    && expireAfterSeconds > staleAfterSeconds, 'expireAfterSeconds');
  check(Number.isInteger(accountLimit) && accountLimit >= 1 && accountLimit <= 512, 'accountLimit');
  return {
    source_name: alias(sourceName, 'sourceName'), source_kind: sourceKind, enabled,
    stale_after_seconds: staleAfterSeconds, expire_after_seconds: expireAfterSeconds, account_limit: accountLimit
  };
}

module.exports = { QuotaError, parseBatch, sourceSettings };
