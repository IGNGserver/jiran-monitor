'use strict';

const { runWithProbeDeadline } = require('../shared/probeDeadline');
const { ANTIGRAVITY_CLOUD_BASE_URLS, ANTIGRAVITY_CLOUD_USER_AGENT } = require('../shared/limitCollector');
const { check, identifier, canonical, destination } = require('./fingerprints/policy');
const { exchange } = require('./fingerprints/providers');
const { codexAuthIdentity } = require('../shared/codexAuth');
const { SUBSCRIPTION_PROVIDERS, CODEX_BASE } = require('./accountProbeConfig');

const API_BASES = {
  deepseek: 'https://api.deepseek.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  minimax: 'https://api.minimax.io/v1',
  zai: 'https://api.z.ai/api/paas/v4'
};

function codexAccess(credential, metadata) {
  let auth = credential.authJson || credential;
  if (typeof auth === 'string') {
    try { auth = JSON.parse(auth); } catch { auth = {}; }
  }
  const tokens = auth?.tokens || {};
  const key = credential.accessToken || credential.access_token || credential.fields?.accessToken
    || tokens.access_token || tokens.accessToken || credential.token || credential.value;
  const accountId = metadata?.accountId || metadata?.providerAccountId || credential.account_id
    || codexAuthIdentity(auth).providerAccountId
    || codexAuthIdentity({ id_token: credential.idToken || credential.id_token }).providerAccountId
    || codexAuthIdentity({ id_token: key }).providerAccountId;
  const headers = { originator: 'codex_cli_rs', accept: 'text/event-stream' };
  if (accountId) {
    check(identifier(accountId), 'invalid_account_id');
    headers['chatgpt-account-id'] = accountId;
  }
  return { key, headers };
}

function apiAccess({ account, credential, metadata = {} }, config) {
  const profile = credential.profile || credential;
  const key = profile.apiKey || profile.fields?.apiKey || profile.key
    || (!SUBSCRIPTION_PROVIDERS.has(account.provider) && profile.value);
  const base = canonical(config.baseUrl || metadata.baseUrl || metadata.endpoint || API_BASES[account.provider]);
  const headers = { accept: 'application/json' };
  if (config.protocol === 'anthropic_messages') {
    headers['anthropic-version'] = '2023-06-01';
    headers['x-api-key'] = key;
  } else headers.authorization = 'Bearer ' + key;
  return { key, base, headers };
}

function requireKey(key) {
  check(typeof key === 'string' && /^[\x21-\x7e]{1,16384}$/.test(key), 'credential_required');
}

// Project selection and every OAuth request use fixed first-party hosts.
// No generated text, tool call or credential may enter a model catalog.
async function antigravityClient({ credential, metadata = {} }, options, signal) {
  const key = credential.accessToken || credential.access_token || credential.fields?.accessToken;
  requireKey(key);
  const base = ANTIGRAVITY_CLOUD_BASE_URLS[0];
  const target = await destination(base, null, { resolve: options.resolve, signal });
  const headers = {
    accept: 'application/json', 'content-type': 'application/json', authorization: 'Bearer ' + key,
    'user-agent': ANTIGRAVITY_CLOUD_USER_AGENT, 'x-goog-api-client': 'google-cloud-sdk vscode_cloudshelleditor/0.1'
  };
  const call = (action, body) => {
    signal.throwIfAborted();
    return (options.transport || exchange)(new URL(base + '/v1internal:' + action), target, headers, body, signal);
  };
  let project = metadata.projectId || credential.projectId || credential.project;
  if (!project) {
    const info = await call('loadCodeAssist', {
      metadata: { ideType: 'ANTIGRAVITY', platform: 'PLATFORM_UNSPECIFIED', pluginType: 'GEMINI' }
    });
    project = info?.cloudaicompanionProject?.id || info?.cloudaicompanionProject;
  }
  check(identifier(project), 'project_unavailable');
  return { project, call, key };
}

function catalogIds(items, key) {
  const models = new Set();
  for (const id of items) {
    if (identifier(id) && !id.includes(key) && !key.includes(id)) models.add(id);
    if (models.size >= 1000) break;
  }
  check(models.size, 'catalog_unavailable', 502);
  return [...models];
}

async function discover(resolved, options, signal) {
  const { account, credential, metadata } = resolved;
  const config = account.fingerprintConfig || {};
  if (account.provider === 'antigravity') {
    const { call, project, key } = await antigravityClient(resolved, options, signal);
    try {
      const result = await call('fetchAvailableModels', { project });
      const entries = Object.entries(result.models || {});
      return catalogIds(entries.filter(([, entry]) => !entry?.hidden && !entry?.isInternal).map(([id]) => id), key);
    } catch (error) {
      if (!['provider_rejected', 'catalog_unavailable'].includes(error.code)) throw error;
      const result = await call('retrieveUserQuota', { project });
      return catalogIds((result.buckets || result.response?.buckets || []).map(b => b.modelId), key);
    }
  }
  const codex = account.provider === 'codex';
  let access;
  if (codex) {
    const { headers, key } = codexAccess(credential, metadata);
    access = { base: CODEX_BASE, key, headers: { ...headers, accept: 'application/json', authorization: 'Bearer ' + key } };
  } else access = apiAccess(resolved, config);
  const { base, key, headers } = access;
  requireKey(key);
  const target = await destination(base, codex ? null : options.allowlist,
    { resolve: options.resolve, signal, allowPrivate: !codex && config.allowPrivateNetwork });
  const url = new URL(base + (new URL(base).pathname === '/' ? '/v1' : '') + '/models');
  if (codex) url.searchParams.set('client_version', '0.177.3');
  const anthropic = !codex && config.protocol === 'anthropic_messages';
  if (anthropic) url.searchParams.set('limit', '1000');
  signal.throwIfAborted();
  const result = await (options.transport || exchange)(url, target, headers, null, signal, { method: 'GET' });
  const rows = codex ? result.models : result.data;
  check(Array.isArray(rows), 'catalog_unavailable', 502);
  return catalogIds(rows.filter(m => !codex || !m?.visibility || m.visibility === 'list')
    .map(m => codex ? m?.slug || m?.id : m?.id), key);
}

function createModelCatalog({ accounts, store, options, clock = Date.now, signal: shutdown }) {
  const cache = new Map();
  const pending = new Map();
  const attempts = new Map();
  const keep = (map, id, value) => {
    map.delete(id);
    map.set(id, value);
    if (map.size > 128) map.delete(map.keys().next().value);
  };
  return async function models(id, refresh) {
    const account = await store.getHubAccount(id);
    check(!shutdown?.aborted, 'service_stopped', 503);
    check(account && account.id === id, 'account_not_found', 404);
    check(['codex', 'antigravity', 'thirdparty'].includes(account.provider)
      || Object.hasOwn(API_BASES, account.provider) || account.fingerprintConfig?.baseUrl, 'catalog_unavailable');
    check(account.enabled !== false, 'account_disabled', 409);
    const revision = account.updatedAt;
    const cached = cache.get(id);
    const saved = cached?.revision === revision ? cached : null;
    const now = clock();
    if (!refresh && saved && now < saved.at + 15 * 60000) return { models: saved.models, stale: false };
    const flight = pending.get(id);
    if (flight && flight.revision === revision) return flight.promise;
    const fallback = () => saved && now - saved.at < 86400000 ? { models: saved.models, stale: true } : null;
    const previous = attempts.get(id);
    if (previous && previous.revision === revision && now < previous.at + 15000) {
      const recent = fallback();
      check(recent, 'cooldown_active', 429);
      return { ...recent, stale: saved.at < previous.at };
    }
    check(pending.size < 8, 'catalog_busy', 429);
    keep(attempts, id, { at: now, revision });
    const promise = runWithProbeDeadline(async ({ signal }) => {
      const resolved = await accounts.resolveAccountCredential(id, { signal });
      check(resolved.account.updatedAt === revision, 'stale_write', 409);
      const ids = await discover(resolved, options, signal);
      signal.throwIfAborted();
      return ids;
    }, { deadlineMs: 12000, signal: shutdown }).then(async ids => {
      check((await store.getHubAccount(id))?.updatedAt === revision, 'stale_write', 409);
      keep(cache, id, { models: ids, at: clock(), revision });
      return { models: ids, stale: false };
    }).catch(async error => {
      const recent = fallback();
      if (recent && (await store.getHubAccount(id))?.updatedAt === revision) return recent;
      if (error.safe) throw error;
      check(false, 'catalog_unavailable', 502);
    }).finally(() => {
      if (pending.get(id)?.promise === promise) pending.delete(id);
    });
    pending.set(id, { promise, revision });
    return promise;
  };
}

module.exports = { createModelCatalog, antigravityClient, apiAccess, requireKey, codexAccess };
