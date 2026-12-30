'use strict';

const crypto = require('node:crypto');
const { managedName } = require('./accountDirectory');
const { DISCLAIMER_VERSION, SUBSCRIPTION_PROVIDERS, probeSettings } = require('./accountProbeConfig');
const { canonical, check } = require('./fingerprints/policy');
const { decodeJwtPayload } = require('../shared/codexAuth');
const {
  createCredentialKeyring,
  credentialNeedsReencryption,
  decryptCredential,
  encryptCredential,
  previousCredentialKeysFromEnv
} = require('./accountCrypto');
const { LIMIT_PROVIDER_IDS } = require('../shared/limitProviders');
const { normalizeLimitProvider, normalizeLimitsSummary } = require('../shared/limits');
const { HUB_MANUAL_PROVIDER_IDS } = require('../shared/limitProviderSources');
const { probeLimitProvider } = require('../shared/limitCollector');
const { refreshOAuthToken, credentialWithOAuthTokens } = require('./oauthService');
const { createMimoManagedAccount } = require('../shared/mimoLimits');
const {
  hostnameIsNonPublic,
  normalizeThirdPartyBaseUrl
} = require('../shared/thirdPartyLimits');
const { runWithProbeDeadline } = require('../shared/probeDeadline');
const { createOutboundFetch } = require('../shared/outboundFetch');

const MAX_ACCOUNT_NAME_LENGTH = 128;
const MAX_ACCOUNT_LABEL_LENGTH = 256;
const MAX_CREDENTIAL_BYTES = 128 * 1024;
const CREDENTIAL_BATCH_SIZE = 32;
const DEFAULT_REFRESH_MS = 5 * 60 * 1000;
const DEFAULT_CONCURRENCY = 4;
const MAX_RUNTIME_ACCOUNTS = 128;
const MAX_QUEUED_PROBES = 256;

// Hard ceiling for one provider probe on the Hub. Some fetchers (openrouter,
// thirdparty, opencode) rely solely on the caller's signal, so without this they
// are bounded only by undici's 300 s *inactivity* timeouts — which a peer that
// trickles bytes can defeat indefinitely. A probe that never settles holds the
// refresh latch below and silently stops every account's limit refresh until the
// process is restarted.
const DEFAULT_PROBE_DEADLINE_MS = 60 * 1000;

// Retry policy for a failed probe. A transport failure says nothing about the
// account, so it retries within minutes (bounded by the configured cadence); a
// rejected credential backs off much further because retrying it only burns the
// provider's tolerance. The first unauthorized retry is deliberately short: a
// 401 that follows a failed OAuth renewal is usually the expired access token,
// not a revoked credential, and the next probe is what distinguishes them.
const TRANSPORT_RETRY_BASE_MS = 60 * 1000;
const TRANSPORT_RETRY_CAP_MS = 5 * 60 * 1000;
const AUTH_RETRY_STEPS_MS = [5, 15, 30, 60, 120, 240, 360].map((minutes) => minutes * 60 * 1000);

// These providers already accept an explicit API key, Cookie, or profile. The
// remaining providers currently depend on a local CLI, browser profile, or OS
// credential store and must not silently fall back to those sources on the Hub.
const HUB_MANUAL_PROVIDERS = HUB_MANUAL_PROVIDER_IDS;

function cleanText(value, maxLength = 512) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function accountId(value) {
  const text = cleanText(value, 128);
  return text || crypto.randomUUID();
}

function providerId(value) {
  const provider = cleanText(value, 64).toLowerCase();
  if (!LIMIT_PROVIDER_IDS.includes(provider)) {
    const error = new Error('Unsupported limit provider');
    error.code = 'provider_unsupported';
    throw error;
  }
  if (!HUB_MANUAL_PROVIDERS.has(provider)) {
    const error = new Error(`Provider ${provider} has no Hub-side manual login adapter yet`);
    error.code = 'provider_manual_login_unavailable';
    throw error;
  }
  return provider;
}

function credentialObject(input) {
  let value = input;
  if (typeof value === 'string') value = { value };
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    const error = new Error('credential must be an object or string');
    error.code = 'credential_required';
    throw error;
  }
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_CREDENTIAL_BYTES) {
    const error = new Error('credential is too large');
    error.code = 'credential_too_large';
    throw error;
  }
  return value;
}

function field(credential, ...names) {
  for (const name of names) {
    if (credential[name] !== undefined && credential[name] !== null) return credential[name];
    if (credential.fields && credential.fields[name] !== undefined && credential.fields[name] !== null) {
      return credential.fields[name];
    }
  }
  return '';
}

const SAFE_CREDENTIAL_METADATA_FIELDS = [
  'site',
  'region',
  'organizationId',
  'projectId',
  'adapter',
  'baseUrl',
  'enterpriseHost',
  'endpoint',
  'accountId',
  'providerAccountId',
  'accessKeyId'
];

// Keys that describe provenance or scheduling rather than a usable secret. A
// credential holding only these is "cleared": there is nothing left to probe.
const CREDENTIAL_BOOKKEEPING_FIELDS = new Set(['source', 'expiresAt', 'expires_at']);

function hasUsableCredentialValue(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (Array.isArray(value)) return value.some(hasUsableCredentialValue);
  if (typeof value === 'object') {
    return Object.entries(value).some(([key, nested]) => (
      !CREDENTIAL_BOOKKEEPING_FIELDS.has(key) && hasUsableCredentialValue(nested)
    ));
  }
  return false;
}

/**
 * Whether a stored credential still carries something usable.
 *
 * The Hub never returns credential material, so a client cannot tell "has a
 * token" from "was cleared" on its own. This boolean is the minimum the UI needs
 * to show "filled in" vs "authorize again"; it is derived from the decrypted
 * credential and never exposes a value.
 */
function credentialIsConfigured(credential) {
  if (!credential || typeof credential !== 'object' || Array.isArray(credential)) return false;
  return hasUsableCredentialValue(credential);
}

function credentialMetadata(credential) {
  const profile = credential?.profile && typeof credential.profile === 'object'
    ? credential.profile
    : null;
  const metadata = {};
  for (const name of SAFE_CREDENTIAL_METADATA_FIELDS) {
    const direct = field(credential, name);
    const value = direct === '' && profile ? field(profile, name) : direct;
    if (value === '' || value === null || value === undefined || typeof value === 'object') continue;
    if (name === 'baseUrl' || name === 'endpoint') {
      try {
        const url = new URL(value);
        if (url.username || url.password || url.search || url.hash || !['https:', 'http:'].includes(url.protocol)) continue;
      } catch { continue; }
    }
    metadata[name] = cleanText(value, 512);
  }
  return Object.keys(metadata).length > 0 ? metadata : null;
}

function mergeCredential(existingCredential, incomingCredential, provider) {
  if (provider !== 'thirdparty') return { ...existingCredential, ...incomingCredential };
  const existingProfile = existingCredential?.profile && typeof existingCredential.profile === 'object'
    ? existingCredential.profile
    : null;
  if (!existingProfile) return { ...existingCredential, ...incomingCredential };
  const incomingProfile = incomingCredential?.profile && typeof incomingCredential.profile === 'object'
    ? incomingCredential.profile
    : incomingCredential;
  return {
    ...existingCredential,
    profile: { ...existingProfile, ...incomingProfile }
  };
}

function validateHubThirdPartyCredential(credential) {
  const profile = credential?.profile && typeof credential.profile === 'object'
    ? credential.profile
    : credential;
  const normalized = normalizeThirdPartyBaseUrl(profile?.baseUrl, {
    stripTerminalV1: profile?.adapter !== 'custom'
  });
  let parsed;
  try { parsed = new URL(normalized); } catch (_) { parsed = null; }
  if (!parsed || parsed.protocol !== 'https:' || hostnameIsNonPublic(parsed.hostname)) {
    const error = new Error('Hub third-party accounts require an HTTPS public endpoint');
    error.code = 'credential_invalid';
    throw error;
  }
}

function profileName(account) {
  return cleanText(account.name || account.label || account.id || 'hub-account', 128) || 'hub-account';
}

function providerOptions(account, credential) {
  const name = profileName(account);
  const cookie = field(credential, 'cookie', 'cookieHeader', 'value');
  const apiKey = field(credential, 'apiKey', 'key', 'value');
  const accessToken = field(credential, 'accessToken', 'token', 'value');
  const options = {
    limitProviders: account.provider,
    limitProviderAuthority: 'hub',
    limitProviderAutoDetectDisabled: account.provider,
    suppressAutoDetectedAccounts: true,
    opencodeAmbientEnabled: false,
    opencodeLocalLimitsEnabled: false
  };
  switch (account.provider) {
    // Claude accepts either a web session cookie (fragile: Cloudflare-gated and
    // short-lived) or an OAuth access/refresh pair. OAuth is strongly preferred
    // because the collector already implements refresh_token renewal, so an
    // account configured this way keeps working without the user re-pasting.
    // Gemini Code Assist uses an OAuth access/refresh pair, like Codex.
    case 'gemini': return {
      ...options,
      geminiAccessToken: String(accessToken || '').trim(),
      geminiRefreshToken: field(credential, 'refreshToken', 'refresh_token'),
      geminiAccountLabel: cleanText(account.label, MAX_ACCOUNT_LABEL_LENGTH)
    };
    // Kilo Code bills through its own app tRPC endpoint with a Bearer key.
    case 'kilocode': return {
      ...options,
      kiloApiKey: String(apiKey || accessToken || '').trim(),
      kiloAccountLabel: cleanText(account.label, MAX_ACCOUNT_LABEL_LENGTH)
    };
    // ClinePass takes a Bearer API key from app.cline.bot.
    case 'cline': return {
      ...options,
      clineApiKey: String(apiKey || accessToken || '').trim(),
      clineAccountLabel: cleanText(account.label, MAX_ACCOUNT_LABEL_LENGTH)
    };
    // Droid (Factory) takes a WorkOS access token, optionally paired with a
    // refresh token so the Hub can renew it instead of expiring every ~7 days.
    case 'droid': return {
      ...options,
      factoryApiKey: String(accessToken || apiKey || '').trim(),
      factoryRefreshToken: field(credential, 'refreshToken', 'refresh_token'),
      factoryAccountLabel: cleanText(account.label, MAX_ACCOUNT_LABEL_LENGTH)
    };
    // Warp bills over GraphQL: a `wk-` API key, or a raw Cookie header.
    case 'warp': return {
      ...options,
      warpApiKey: String(apiKey || cookie || accessToken || '').trim(),
      warpAccountLabel: cleanText(account.label, MAX_ACCOUNT_LABEL_LENGTH)
    };
    // Grok bills with a bearer token (the value its CLI stores under
    // ~/.grok/auth.json as `key`).
    case 'grok': return {
      ...options,
      grokBearerToken: String(accessToken || apiKey || cookie || '').trim(),
      grokAccountLabel: cleanText(account.label, MAX_ACCOUNT_LABEL_LENGTH)
    };
    // Cursor needs only the pasted WorkosCursorSessionToken; the probe is HTTP-only.
    case 'cursor': return {
      ...options,
      cursorSessionToken: String(cookie || accessToken || '').trim(),
      cursorManualAccountConfigured: true,
      cursorAccountLabel: cleanText(account.label, MAX_ACCOUNT_LABEL_LENGTH)
    };
    case 'claude': return {
      ...options,
      claudeWebCookie: cookie,
      claudeAccessToken: accessToken,
      claudeRefreshToken: field(credential, 'refreshToken', 'refresh_token'),
      claudeExpiresAt: field(credential, 'expiresAt', 'expires_at'),
      claudeAccountLabel: cleanText(account.label, MAX_ACCOUNT_LABEL_LENGTH)
    };
    case 'codex': {
      const authJson = credential.authJson || (credential.tokens ? credential : null);
      const codexAccessToken = accessToken || field(credential, 'access_token');
      const codexAccountId = field(credential, 'account_id', 'accountId');
      return {
        ...options,
        codexAuthJson: authJson,
        codexAccessToken,
        codexAccountId,
        codexAccountLabel: cleanText(account.label, MAX_ACCOUNT_LABEL_LENGTH)
      };
    }
    case 'antigravity': {
      const antigravityAccessToken = field(credential, 'accessToken', 'access_token');
      if (antigravityAccessToken) {
        return {
          ...options,
          antigravityAccessToken,
          antigravityRefreshToken: field(credential, 'refreshToken', 'refresh_token'),
          antigravityIdToken: field(credential, 'idToken', 'id_token'),
          antigravityProjectId: field(credential, 'projectId', 'project'),
          antigravityAccountEmail: field(credential, 'accountEmail', 'email')
        };
      }
      const antigravityEndpoint = field(credential, 'endpoint', 'url') || 'http://127.0.0.1:0';
      const antigravityCsrfToken = field(credential, 'csrfToken', 'token', 'csrf');
      return {
        ...options,
        antigravityEndpoint,
        antigravityCsrfToken
      };
    }
    case 'opencode':
      return {
        ...options,
        opencodeCookie: field(credential, 'cookie', 'cookieHeader'),
        opencodeProfiles: {
          [name]: {
            cookie: field(credential, 'cookie', 'cookieHeader'),
            apiKey: field(credential, 'apiKey', 'key'),
            enabled: true
          }
        }
      };
    case 'openrouter':
      return { ...options, openrouterProfiles: { [name]: { apiKey, enabled: true } } };
    case 'deepseek': return { ...options, deepseekApiKey: apiKey };
    case 'minimax': return { ...options, minimaxApiKey: apiKey };
    case 'mimo': {
      const created = createMimoManagedAccount(cookie, []);
      if (!created.ok) {
        const error = new Error('Invalid MiMo credential');
        error.code = 'credential_invalid';
        throw error;
      }
      return {
        ...options,
        mimoManagedAccounts: [{
          ...created.account,
          id: account.id,
          accountLabel: cleanText(account.label, MAX_ACCOUNT_LABEL_LENGTH)
        }]
      };
    }
    case 'copilot': return { ...options, copilotApiToken: accessToken, copilotEnterpriseHost: field(credential, 'enterpriseHost', 'host') };
    case 'zai': return { ...options, zaiApiKey: apiKey, zaiApiRegion: field(credential, 'region') || 'global' };
    case 'zaiteam':
      return {
        ...options,
        zaiTeamApiKey: apiKey,
        zaiTeamOrganizationId: field(credential, 'organizationId', 'organization'),
        zaiTeamProjectId: field(credential, 'projectId', 'project')
      };
    case 'volcengine':
      return {
        ...options,
        volcengineAccessKeyId: field(credential, 'accessKeyId', 'accessKey'),
        volcengineSecretAccessKey: field(credential, 'secretAccessKey', 'secret'),
        volcengineApiKey: apiKey,
        volcengineRegion: field(credential, 'region')
      };
    case 'qoder':
      return { ...options, qoderCookie: cookie, qoderSite: field(credential, 'site') || 'global', qoderCookieMode: 'manual' };
    // The API key is the `cmd` CLI's own credential and the better one (it does
    // not expire like a session cookie); the pasted cookie stays supported for
    // accounts configured before it existed. The collector dispatches on which
    // one is present, so both are forwarded and neither is guessed at.
    case 'commandcode': return {
      ...options,
      commandcodeApiKey: String(apiKey || '').trim(),
      commandcodeCookie: cookie
    };
    case 'ollama': return { ...options, ollamaCookie: cookie };
    // Kimi accepts an API key (concurrency metrics) AND a web access token (the
    // 5-hour/weekly meters). The web token is short-lived, so a refresh token is
    // passed through to let the collector renew it instead of expiring.
    case 'kimi': return {
      ...options,
      kimiApiKey: apiKey,
      kimiWebAccessToken: accessToken,
      kimiRefreshToken: field(credential, 'refreshToken', 'refresh_token'),
      kimiExpiresAt: field(credential, 'expiresAt', 'expires_at')
    };
    case 'thirdparty': {
      const profile = credential.profile && typeof credential.profile === 'object'
        ? credential.profile
        : credential;
      return { ...options, thirdPartyProfiles: { [name]: { ...profile, enabled: true } } };
    }
    default: return options;
  }
}

function nestedTokens(credential) {
  let authJson = credential?.authJson;
  if (typeof authJson === 'string') {
    try { authJson = JSON.parse(authJson); } catch (_) { authJson = null; }
  }
  return authJson?.tokens || credential.tokens || {};
}

function credentialRefreshToken(credential) {
  const tokens = nestedTokens(credential);
  return String(field(credential, 'refreshToken', 'refresh_token') || tokens.refresh_token || tokens.refreshToken || '').trim();
}

function credentialExpiresAtMs(credential) {
  const tokens = nestedTokens(credential);
  const raw = field(credential, 'expiresAt', 'expires_at') || tokens.expires_at || tokens.expiresAt
    || decodeJwtPayload(field(credential, 'accessToken', 'access_token') || tokens.access_token).exp;
  const number = Number(raw);
  if (Number.isFinite(number) && number > 0) return number < 20_000_000_000 ? number * 1000 : number;
  const parsed = Date.parse(String(raw || ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function shouldRefreshOAuthCredential(provider, credential, nowMs) {
  if (!['codex', 'antigravity'].includes(provider) || !credentialRefreshToken(credential)) return false;
  const expiresAt = credentialExpiresAtMs(credential);
  return expiresAt !== null && expiresAt - nowMs <= 2 * 60 * 1000;
}

// A failed token renewal is not proof that the credential was rejected. Only a
// transport/5xx/429 failure of the renewal endpoint is ambiguous; an
// invalid_grant (or any other 4xx) is the provider saying the credential is no
// longer usable, which must remain `unauthorized`.
function refreshFailureStatus(error) {
  if (!error) return '';
  if (error.code === 'refresh_network_error') return 'unavailable';
  const status = Number(error.status);
  if (status === 429) return 'rateLimited';
  if (Number.isFinite(status) && status >= 500) return 'unavailable';
  return '';
}

function fingerprintSummary(account, summary) {
  const configured = new Set(account.fingerprintConfig?.models?.map(model => model.requestedModel));
  const models = (summary?.models || []).filter(run => configured.has(run.requestedModel));
  const statuses = models.map(run => run.state === 'completed' ? run.identityStatus : run.state);
  const overallStatus = ['unexpected', 'failed', 'running', 'unknown', 'accepted_alias', 'expected']
    .find(status => statuses.includes(status)) || 'unknown';
  return {
    lastRunAt: models[0]?.startedAt || null, lastStatus: statuses[0] || 'unknown',
    overallStatus, models, openAlertsCount: summary?.openAlertsCount || 0
  };
}

function publicAccount(account, snapshot = null, summary = null) {
  const current = snapshot?.provider || null;
  return {
    id: account.id,
    provider: account.provider,
    name: account.name,
    label: account.label,
    accountKey: account.accountKey || current?.accountKey || '',
    accountEmail: account.accountEmail || current?.accountEmail || '',
    accountLabel: account.accountLabel || current?.accountLabel || '',
    enabled: account.enabled !== false,
    quotaProbeEnabled: account.quotaProbeEnabled !== false,
    fingerprintProbeEnabled: account.fingerprintProbeEnabled === true,
    disclaimerAcceptedVersion: account.disclaimerAcceptedVersion || '',
    disclaimerAcceptedAt: account.disclaimerAcceptedAt || null,
    fingerprintConfig: account.fingerprintConfig || null,
    fingerprint: fingerprintSummary(account, summary),
    status: account.status || current?.status || 'notConfigured',
    lastErrorCode: account.lastErrorCode || '',
    lastErrorMessage: account.lastErrorMessage || '',
    lastAttemptAt: account.lastAttemptAt || null,
    lastSuccessAt: account.lastSuccessAt || null,
    nextRefreshAt: account.nextRefreshAt || null,
    createdAt: account.createdAt || null,
    updatedAt: account.updatedAt || null,
    limits: current
  };
}

function statusFromError(error) {
  const status = cleanText(error?.status || error?.code, 64);
  return ['unauthorized', 'rateLimited', 'sourceRateLimited', 'unavailable', 'notConfigured'].includes(status)
    ? status
    : 'error';
}

function errorMessage(error) {
  return cleanText(error?.message || 'limit refresh failed', 512)
    .replace(/cookie|token|secret|api[_ -]?key|authorization/gi, '[redacted]');
}

function rowsFromProbe(result) {
  return (Array.isArray(result) ? result : [result])
    .filter(Boolean)
    .map((row) => normalizeLimitProvider(row));
}

function createHubAccountService({
  store,
  credentialKey,
  refreshMs = DEFAULT_REFRESH_MS,
  concurrency = DEFAULT_CONCURRENCY,
  probe = probeLimitProvider,
  oauthFetch,
  logger = console,
  onUpdate = null,
  now = Date.now,
  probeDeadlineMs = DEFAULT_PROBE_DEADLINE_MS,
  refreshCeilingOverride = null,
  previousCredentialKeys = previousCredentialKeysFromEnv(process.env)
} = {}) {
  if (!store || typeof store.listHubAccounts !== 'function') {
    throw new TypeError('Hub account repository methods are required');
  }
  // Validate the complete rotation keyring at startup. Decryption selects the
  // recorded keyVersion; all new writes use only the current key.
  createCredentialKeyring(credentialKey, previousCredentialKeys);
  const intervalMs = Number.isFinite(Number(refreshMs)) && Number(refreshMs) > 0
    ? Number(refreshMs)
    : DEFAULT_REFRESH_MS;
  const maxConcurrency = Math.max(1, Math.min(32, Math.floor(Number(concurrency) || DEFAULT_CONCURRENCY)));
  const probeTimeoutMs = Number.isFinite(Number(probeDeadlineMs)) && Number(probeDeadlineMs) > 0
    ? Number(probeDeadlineMs)
    : DEFAULT_PROBE_DEADLINE_MS;
  let timer = null;
  let started = false;
  let stopped = false;
  let scheduleGeneration = 0;
  let refreshPromise = null;
  let refreshStartedAt = 0;
  const refreshFlights = new Map();
  const probeFlights = new Map();
  const tokenFlights = new Map();
  const runtimeAccounts = new Map();
  const probeQueue = [];
  let activeProbes = 0;
  const fetchProvider = oauthFetch || createOutboundFetch(process.env);

  function refreshCredential(provider, credential, deps) {
    const refreshToken = credentialRefreshToken(credential);
    // This is request single-flight, not a password verifier. Use exact opaque
    // token identity only for the lifetime of its physical exchange; never
    // persist, expose or log this map or produce a reusable credential digest.
    let flights = tokenFlights.get(provider);
    if (!flights) tokenFlights.set(provider, (flights = new Map()));
    const existing = flights.get(refreshToken);
    const withCredential = (tokens) => ({ credential: credentialWithOAuthTokens(provider, credential, tokens), tokens });
    if (existing) return existing.promise.then(withCredential);
    const pending = new Set();
    const entry = { promise: refreshOAuthToken(provider, refreshToken, { ...deps, fetch: trackedFetch(deps.fetch, pending) }) };
    flights.set(refreshToken, entry);
    const cleanup = async () => {
      await Promise.allSettled([...pending]);
      if (flights.get(refreshToken) === entry) flights.delete(refreshToken);
      if (!flights.size && tokenFlights.get(provider) === flights) tokenFlights.delete(provider);
    };
    void entry.promise.then(cleanup, cleanup);
    return entry.promise.then(withCredential);
  }

  function trackedFetch(fetch, pending, signal) {
    const track = (promise) => {
      const work = Promise.resolve(promise);
      pending.add(work);
      work.then(() => pending.delete(work), () => pending.delete(work));
      return work;
    };
    return async (...args) => {
      signal?.throwIfAborted();
      const response = await track(fetch(...args));
      if (signal?.aborted) {
        void response.body?.cancel?.().catch(() => {});
        signal.throwIfAborted();
      }
      // Inner HTTP helpers can race their own deadlines. The caller's physical
      // permit still owns the underlying headers AND body until they settle.
      return new Proxy(response, {
        get(target, property) {
          const value = Reflect.get(target, property, target);
          if (['json', 'text', 'arrayBuffer', 'blob', 'formData'].includes(property) && typeof value === 'function') {
            return (...params) => track(value.apply(target, params));
          }
          return typeof value === 'function' ? value.bind(target) : value;
        }
      });
    };
  }

  function schedulingError(code) {
    return Object.assign(new Error(code), { code });
  }

  // A deadline releases the caller, NOT the physical concurrency permit. A
  // provider ignoring AbortSignal must never allow replacement work to pile up.
  function acquireProbe(signal) {
    if (stopped || signal.aborted) return Promise.reject(signal.reason || schedulingError('service_stopped'));
    if (activeProbes < maxConcurrency) {
      activeProbes += 1;
      return Promise.resolve(releaseProbe);
    }
    if (probeQueue.length >= MAX_QUEUED_PROBES) return Promise.reject(schedulingError('probe_queue_full'));
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, signal, abort: null };
      entry.abort = () => {
        const index = probeQueue.indexOf(entry);
        if (index >= 0) probeQueue.splice(index, 1);
        reject(signal.reason || schedulingError('service_stopped'));
      };
      signal.addEventListener('abort', entry.abort, { once: true });
      probeQueue.push(entry);
    });
  }

  function releaseProbe() {
    activeProbes -= 1;
    while (probeQueue.length) {
      const entry = probeQueue.shift();
      entry.signal.removeEventListener('abort', entry.abort);
      if (stopped || entry.signal.aborted) {
        entry.reject(entry.signal.reason || schedulingError('service_stopped'));
        continue;
      }
      activeProbes += 1;
      entry.resolve(releaseProbe);
      break;
    }
  }

  function credentialFingerprint(credential) {
    return crypto.createHash('sha256').update(JSON.stringify(credential)).digest('hex');
  }

  function runtimeFor(account, credential) {
    const fingerprint = credentialFingerprint(credential);
    let entry = runtimeAccounts.get(account.id);
    if (!entry || entry.fingerprint !== fingerprint) {
      entry = { fingerprint, providerRuntimeState: new Map(), failures: 0 };
    }
    runtimeAccounts.delete(account.id);
    runtimeAccounts.set(account.id, entry);
    while (runtimeAccounts.size > MAX_RUNTIME_ACCOUNTS) runtimeAccounts.delete(runtimeAccounts.keys().next().value);
    return entry;
  }

  function editTimestamp(account) {
    // updatedAt is the optimistic ownership token even when two edits happen in
    // the same millisecond (or the wall clock moves backwards).
    return new Date(Math.max(now(), (Date.parse(account.updatedAt) || 0) + 1)).toISOString();
  }

  function cadence(account) {
    return account.preferences?.quotaIntervalMinutes * 60000 || intervalMs;
  }

  function retryDelay(status, failures, retryAfterMs = null, intervalMs = DEFAULT_REFRESH_MS) {
    if (status === 'notConfigured') return Math.max(intervalMs, 6 * 60 * 60 * 1000);
    if (status === 'unauthorized') {
      const step = AUTH_RETRY_STEPS_MS[Math.min(Math.max(0, failures - 1), AUTH_RETRY_STEPS_MS.length - 1)];
      return Math.max(intervalMs, step);
    }
    if (status === 'rateLimited' || status === 'sourceRateLimited') {
      // The provider's Retry-After is authoritative when it sent one: retrying
      // sooner is exactly what turns a short rate-limit into a longer ban.
      const retryAfter = Number(retryAfterMs);
      if (Number.isFinite(retryAfter) && retryAfter > 0) {
        return Math.max(intervalMs, Math.min(6 * 60 * 60 * 1000, Math.round(retryAfter)));
      }
      return Math.max(intervalMs, Math.min(
        60 * 60 * 1000,
        intervalMs * 2 * 2 ** Math.min(6, failures - 1)
      ));
    }
    // Transport/unknown failures retry within minutes even when the configured
    // cadence is longer, but the cap is never above that cadence and never more
    // aggressive than once a minute.
    const cap = Math.max(TRANSPORT_RETRY_BASE_MS, Math.min(TRANSPORT_RETRY_CAP_MS, intervalMs));
    return Math.min(cap, TRANSPORT_RETRY_BASE_MS * 2 ** Math.min(6, failures - 1));
  }

  function scheduledLater(account, reason) {
    const intervalMs = cadence(account);
    if (reason === 'startup') {
      const lastSuccess = Date.parse(account.lastSuccessAt || '');
      // A process restart must not inherit a backoff that belongs to the previous
      // process. Re-probe anything whose last success is older than one interval;
      // a just-added or just-refreshed account is still fresh and stays skipped.
      if (!Number.isFinite(lastSuccess) || now() - lastSuccess >= intervalMs) return false;
    }
    // Timers and repository reads can straddle the due millisecond. A tiny
    // tolerance avoids skipping a healthy account for an entire extra cycle.
    return ['interval', 'startup'].includes(reason)
      && Date.parse(account.nextRefreshAt) > now() + Math.min(1000, intervalMs * 0.01);
  }

  async function runTransaction(work) {
    if (typeof store.transaction === 'function') return store.transaction(work);
    return work(store);
  }

  async function accountWithSnapshot(id) {
    const account = await store.getHubAccount(id);
    if (!account) return null;
    const snapshot = typeof store.getHubAccountSnapshot === 'function'
      ? await store.getHubAccountSnapshot(id)
      : null;
    return { account, snapshot };
  }

  async function snapshotsFor(accounts) {
    const ids = accounts.map((account) => account.id);
    if (typeof store.listHubAccountSnapshots === 'function') {
      return store.listHubAccountSnapshots(ids);
    }
    const snapshots = new Map();
    for (const account of accounts) {
      const snapshot = typeof store.getHubAccountSnapshot === 'function'
        ? await store.getHubAccountSnapshot(account.id)
        : null;
      snapshots.set(account.id, snapshot);
    }
    return snapshots;
  }

  async function addCredentialMetadata(accounts) {
    let envelopes;
    try {
      envelopes = await store.listHubAccountCredentials?.(accounts.map(account => account.id));
    } catch {
      // Fall back to independent reads so a failed batch can't hide every credential.
      logger.warn?.('[hub-accounts] retrying metadata reads individually');
    }
    for (const account of accounts) {
      try {
        const envelope = envelopes ? envelopes.get(account.id) : await store.getHubAccountCredential(account.id);
        const decrypted = decryptCredential(envelope, credentialKey, previousCredentialKeys);
        if (credentialNeedsReencryption(envelope, credentialKey)
          && typeof store.rotateHubAccountCredential === 'function') {
          // Conditional rotation never overwrites a concurrent credential edit.
          await store.rotateHubAccountCredential(account.id, envelope, encryptCredential(decrypted, credentialKey));
        }
        const metadata = credentialMetadata(decrypted);
        account.credentialConfigured = credentialIsConfigured(decrypted);
        if (metadata) account.credentialMetadata = metadata;
      } catch (error) {
        logger.warn?.(`[hub-accounts] metadata unavailable for ${account.id}: ${error.message}`);
      }
    }
  }

  async function updatePreferences(id, merge) {
    const saved = await runTransaction(async executor => {
      const account = await (store.getHubAccountForUpdate || store.getHubAccount).call(store, id, executor);
      if (!account) return null;
      const preferences = merge(account.preferences);
      const patch = { preferences };
      if (preferences.quotaIntervalMinutes !== (account.preferences?.quotaIntervalMinutes || 0)
          && account.status === 'ok' && account.lastSuccessAt) {
        patch.nextRefreshAt = new Date(Date.parse(account.lastSuccessAt) + cadence(patch)).toISOString();
      }
      await store.updateHubAccount(id, patch, executor);
      return preferences;
    });
    if (saved) {
      await onUpdate?.({ type: 'account-preferences', accountId: id });
      await scheduleNextCycle();
    }
    return saved;
  }

  async function listAccounts({ includeCredentialMetadata = false, directory = false } = {}) {
    const accounts = await store.listHubAccounts();
    const snapshots = await snapshotsFor(accounts);
    const summaries = await store.accountFingerprintSummaries?.(accounts.map(account => account.id));
    const result = accounts.map(account =>
      ({ ...publicAccount(account, snapshots.get(account.id) || null, summaries?.get(account.id)),
        ...(directory ? { preferences: account.preferences } : {}) }));
    if (includeCredentialMetadata) {
      // Only owner requests read envelopes. Bound memory even for large credentials.
      for (let start = 0; start < result.length; start += CREDENTIAL_BATCH_SIZE) {
        await addCredentialMetadata(result.slice(start, start + CREDENTIAL_BATCH_SIZE));
      }
    }
    return result;
  }

  async function getLimitsSummary() {
    const accounts = await store.listHubAccounts();
    const snapshots = await snapshotsFor(accounts);
    const providers = [];
    const names = new Map();
    for (const account of accounts) {
      const snapshot = snapshots.get(account.id) || null;
      if (account.quotaProbeEnabled !== false && snapshot?.provider) {
        names.set(account.id, managedName(account));
        providers.push({
          ...snapshot.provider,
          authority: 'hub',
          accountId: account.id,
          accountName: snapshot.provider.accountName || account.name || '',
          accountLabel: snapshot.provider.accountLabel || account.label || '',
          // Scheduler state, so a client can explain a stale card without the
          // owner-only accounts API. Optional and backward-compatible.
          lastAttemptAt: account.lastAttemptAt || null,
          lastSuccessAt: account.lastSuccessAt || null,
          nextRefreshAt: account.nextRefreshAt || null
        });
      }
    }
    const limits = normalizeLimitsSummary({
      updatedAt: new Date(now()).toISOString(),
      refreshMs: intervalMs,
      providers
    });
    for (const provider of limits.providers) provider.displayName = names.get(provider.accountId);
    return limits;
  }

  async function probeAccountRaw(account, credential, signal, state, fetch) {
    if (account.provider === 'thirdparty') validateHubThirdPartyCredential(credential);
    let retryAfterMs = null;
    const runtime = {
      env: Object.create(null),
      homeDir: '',
      platform: 'linux',
      signal,
      now,
      limitsRefreshMs: intervalMs,
      providerRuntimeState: state.providerRuntimeState,
      // Provider adapters report a Retry-After they received so the Hub can
      // honour it instead of guessing an exponential delay.
      onRetryAfter: (value) => {
        const parsed = Number(value);
        if (Number.isFinite(parsed) && parsed > 0) retryAfterMs = parsed;
      }
    };
    const checkAbort = () => signal.throwIfAborted();
    checkAbort();
    let activeCredential = credential;
    let refreshFailure = null;
    if (shouldRefreshOAuthCredential(account.provider, activeCredential, now())) {
      try {
        activeCredential = (await refreshCredential(account.provider, activeCredential, {
          fetch,
          now,
          signal
        })).credential;
      } catch (error) {
        checkAbort();
        refreshFailure = error;
        logger.warn?.(`[hub-accounts] ${account.provider}/${account.id} proactive token refresh failed (${error.code || 'error'})`);
      }
    }

    const probeWith = async (candidate) => {
      checkAbort();
      const result = await probe(account.provider, providerOptions(account, candidate), {}, {
        fetch,
        ...runtime
      });
      checkAbort();
      return { candidate, rows: rowsFromProbe(result) };
    };
    let attempt = await probeWith(activeCredential);
    let usable = attempt.rows.find((row) => row.status === 'ok') || attempt.rows[0];
    if ((!usable || usable.status !== 'ok') && usable?.status === 'unauthorized' && credentialRefreshToken(activeCredential)) {
      try {
        const refreshed = await refreshCredential(account.provider, activeCredential, {
          fetch,
          now,
          signal
        });
        activeCredential = refreshed.credential;
        attempt = await probeWith(activeCredential);
        usable = attempt.rows.find((row) => row.status === 'ok') || attempt.rows[0];
      } catch (error) {
        checkAbort();
        refreshFailure = error;
        logger.warn?.(`[hub-accounts] ${account.provider}/${account.id} token refresh failed (${error.code || 'error'})`);
      }
    }
    if (!usable || usable.status !== 'ok') {
      // A 401 after a renewal that failed on the network does not prove the
      // credential is invalid; it only proves we could not renew the access
      // token. Publishing `unavailable` keeps the card honest (last known values,
      // retry shortly) instead of sending the account down the credential-expiry
      // backoff for an outage of the renewal endpoint.
      const renewalStatus = usable?.status === 'unauthorized'
        ? refreshFailureStatus(refreshFailure)
        : '';
      const status = renewalStatus || usable?.status || 'unavailable';
      const detail = renewalStatus
        ? `token refresh ${renewalStatus}`
        : String(usable?.errorDetail || '').trim();
      const error = new Error(`Provider validation failed: ${status}${detail ? ` (${detail})` : ''}`);
      error.code = status;
      error.retryAfterMs = retryAfterMs;
      error.providerRow = {
        ...(usable || { provider: account.provider }),
        status,
        ...(renewalStatus ? { errorDetail: detail } : {})
      };
      throw error;
    }
    return { row: usable, credential: activeCredential, retryAfterMs };
  }

  function probeAccount(account, credential) {
    const key = JSON.stringify([account.id, account.updatedAt, account.name, account.label, credentialFingerprint(credential)]);
    const existing = probeFlights.get(key);
    if (existing) return existing.promise;
    const flight = {};
    probeFlights.set(key, flight);
    flight.promise = runWithProbeDeadline(async ({ signal }) => {
      let release;
      const pending = new Set();
      const fetch = trackedFetch(fetchProvider, pending, signal);
      try {
        release = await acquireProbe(signal);
        signal.throwIfAborted();
        return await probeAccountRaw(account, credential, signal, runtimeFor(account, credential), fetch);
      } finally {
        await Promise.allSettled([...pending]);
        release?.();
        if (probeFlights.get(key) === flight) probeFlights.delete(key);
      }
    }, { deadlineMs: probeTimeoutMs });
    return flight.promise;
  }

  async function refreshOwner(account, executor) {
    const current = typeof store.getHubAccountForUpdate === 'function'
      ? await store.getHubAccountForUpdate(account.id, executor)
      : await store.getHubAccount(account.id, executor);
    if (!current) return null;
    // User edits advance updatedAt. A refresh that started against an older
    // credential or enabled state must not write its late provider result over
    // that newer intent.
    if (account.updatedAt && current.updatedAt !== account.updatedAt) return null;
    if (current.enabled !== account.enabled) return null;
    return current;
  }

  // Internal only. A conditional write protects a concurrent credential edit
  // while a refresh token is being exchanged outside the transaction.
  async function resolveAccountCredential(id, { signal } = {}) {
    const account = await store.getHubAccount(id);
    check(account, 'account_not_found', 404);
    const envelope = await store.getHubAccountCredential(id);
    let credential = decryptCredential(envelope, credentialKey, previousCredentialKeys);
    check(credentialIsConfigured(credential), 'credential_required');
    if (shouldRefreshOAuthCredential(account.provider, credential, now())) {
      credential = (await refreshCredential(account.provider, credential, { fetch: fetchProvider, now, signal })).credential;
      const next = encryptCredential(credential, credentialKey);
      if (store.rotateHubAccountCredential) {
        check(await store.rotateHubAccountCredential(id, envelope, next), 'stale_write', 409);
      } else {
        await runTransaction(async executor => {
          check(await refreshOwner(account, executor), 'stale_write', 409);
          await store.replaceHubAccountCredential(id, next, executor);
        });
      }
    }
    return { account, credential, metadata: credentialMetadata(credential) || {} };
  }

  async function refreshOne(id, reason = 'manual') {
    if (stopped) return null;
    const entry = await accountWithSnapshot(id);
    if (!entry || stopped) return null;
    const key = JSON.stringify([id, entry.account.updatedAt]);
    if (refreshFlights.has(key)) return refreshFlights.get(key);
    const promise = refreshEntry(entry, reason).finally(() => {
      if (refreshFlights.get(key) === promise) refreshFlights.delete(key);
    });
    refreshFlights.set(key, promise);
    return promise;
  }

  async function refreshEntry(entry, reason) {
    const { account, snapshot } = entry;
    const attemptAt = new Date(now()).toISOString();
    if (account.enabled === false || (reason !== 'manual' && account.quotaProbeEnabled === false)) {
      return snapshot?.provider || null;
    }
    if (scheduledLater(account, reason)) return null;
    const owned = await runTransaction(async (executor) => {
      if (!await refreshOwner(account, executor)) return false;
      await store.updateHubAccount(account.id, {
        status: 'refreshing',
        lastAttemptAt: attemptAt,
        lastErrorCode: '',
        lastErrorMessage: ''
      }, executor);
      return true;
    });
    if (!owned) return null;
    try {
      const credentialEnvelope = await store.getHubAccountCredential(account.id);
      const credential = decryptCredential(credentialEnvelope, credentialKey, previousCredentialKeys);
      if (!credentialIsConfigured(credential)) throw schedulingError('notConfigured');
      const probed = await probeAccount(account, credential);
      const row = probed.row;
      const storedCredential = probed.credential;
      const committed = await runTransaction(async (executor) => {
        const owner = await refreshOwner(account, executor);
        if (!owner) return { stale: true };
        if (JSON.stringify(storedCredential) !== JSON.stringify(credential)
          || credentialNeedsReencryption(credentialEnvelope, credentialKey)) {
          await store.replaceHubAccountCredential(account.id, encryptCredential(storedCredential, credentialKey), executor);
        }
        await store.updateHubAccount(account.id, {
          accountKey: row.accountKey || owner.accountKey || '',
          accountEmail: row.accountEmail || owner.accountEmail || '',
          accountLabel: row.accountLabel || owner.accountLabel || '',
          status: 'ok',
          lastAttemptAt: attemptAt,
          lastSuccessAt: attemptAt,
          lastErrorCode: '',
          lastErrorMessage: '',
          nextRefreshAt: new Date(Date.parse(attemptAt) + cadence(owner)).toISOString()
        }, executor);
        await store.saveHubAccountSnapshot(account.id, {
          provider: row,
          lastGood: row,
          updatedAt: attemptAt
        }, executor);
        return { stale: false, row };
      });
      if (committed.stale) return null;
      runtimeFor(account, storedCredential).failures = 0;
      await onUpdate?.({ type: 'account-refresh', accountId: account.id, reason });
      return committed.row;
    } catch (error) {
      const status = statusFromError(error);
      const state = runtimeAccounts.get(account.id);
      const failures = (state?.failures || 0) + 1;
      const previous = snapshot?.lastGood || snapshot?.provider || null;
      const failed = normalizeLimitProvider({
        ...(previous || {}),
        provider: account.provider,
        accountKey: account.accountKey || previous?.accountKey || '',
        accountEmail: account.accountEmail || previous?.accountEmail || '',
        accountLabel: account.accountLabel || previous?.accountLabel || '',
        status,
        // The published reading is the last good one, not this attempt: keep
        // its timestamp so "last fetched" names when the numbers were actually
        // observed, and mark it stale so no surface presents an outage as a
        // fresh measurement.
        updatedAt: previous?.updatedAt || attemptAt,
        stale: Boolean(previous),
        errorDetail: error?.providerRow?.errorDetail || '',
        windows: previous?.windows || []
      });
      const committed = await runTransaction(async (executor) => {
        const owner = await refreshOwner(account, executor);
        if (!owner) return { stale: true };
        await store.updateHubAccount(account.id, {
          status,
          lastAttemptAt: attemptAt,
          lastErrorCode: cleanText(error?.code || status, 64),
          lastErrorMessage: errorMessage(error),
          nextRefreshAt: new Date(now() + retryDelay(status, failures, error?.retryAfterMs, cadence(owner))).toISOString()
        }, executor);
        await store.saveHubAccountSnapshot(account.id, {
          provider: failed,
          lastGood: previous,
          updatedAt: attemptAt
        }, executor);
        return { stale: false, row: failed };
      });
      if (committed.stale) return null;
      if (state) state.failures = failures;
      logger.warn?.(`[hub-accounts] ${account.provider}/${account.id} refresh failed (${status}): ${errorMessage(error)}`);
      await onUpdate?.({ type: 'account-refresh-failed', accountId: account.id, reason });
      return committed.row;
    }
  }

  // A stalled repository call may detach a cycle latch, but every cycle and
  // manual/validation entry still shares probe permits and versioned flights.
  const ceilingOption = Number(refreshCeilingOverride);
  const refreshCeilingMs = Number.isFinite(ceilingOption) && ceilingOption > 0
    ? ceilingOption
    : Math.max(
      60 * 1000,
      Math.floor(intervalMs * 0.8),
      Math.ceil(probeTimeoutMs * (maxConcurrency + 1))
    );

  async function refreshAll(reason = 'interval') {
    if (stopped) return [];
    if (refreshPromise) {
      const stalledCycle = refreshPromise;
      const ageMs = now() - refreshStartedAt;
      if (ageMs <= refreshCeilingMs) return stalledCycle;
      logger.warn?.(
        `[hub-accounts] refresh cycle exceeded ${refreshCeilingMs}ms (age ${ageMs}ms); releasing the latch so limits can resume`
      );
      await onUpdate?.({ type: 'account-refresh-stalled', ageMs, ceilingMs: refreshCeilingMs, reason });
      if (refreshPromise === stalledCycle) {
        refreshPromise = null;
        refreshStartedAt = 0;
      }
    }
    const cycleStartedAt = now();
    refreshStartedAt = cycleStartedAt;
    let cyclePromise;
    cyclePromise = (async () => {
      let accounts = [];
      try {
        accounts = await store.listHubAccounts();
      } catch (err) {
        logger.warn?.(`[hub-accounts] failed to list accounts for refresh: ${err?.message || err}`);
        return [];
      }
      const results = [];
      let cursor = 0;
      async function worker() {
        for (;;) {
          if (stopped) return;
          const index = cursor;
          cursor += 1;
          if (index >= accounts.length) return;
          const account = accounts[index];
          if (account.enabled === false || account.quotaProbeEnabled === false) continue;
          if (scheduledLater(account, reason)) continue;
          try { results[index] = await refreshOne(account.id, reason); }
          catch (error) { logger.warn?.(`[hub-accounts] refresh crashed: ${error.message}`); }
        }
      }
      try {
        await Promise.all(Array.from({ length: Math.min(maxConcurrency, accounts.length) }, () => worker()));
      } catch (err) {
        logger.warn?.(`[hub-accounts] refresh worker pool error: ${err?.message || err}`);
      }
      const refreshed = results.filter(Boolean);
      const failed = refreshed.filter((row) => row.status !== 'ok').length;
      logger.info?.(
        `[hub-accounts] refresh ${reason}: due=${refreshed.length}/${accounts.length} ok=${refreshed.length - failed} failed=${failed} elapsed=${now() - cycleStartedAt}ms`
      );
      return refreshed;
    })().catch((err) => {
      logger.warn?.(`[hub-accounts] refreshAll unhandled failure: ${err?.message || err}`);
      return [];
    }).finally(() => {
      if (refreshPromise === cyclePromise) {
        refreshPromise = null;
        refreshStartedAt = 0;
      }
      // Wake at the earliest next due time (with the configured cadence as the
      // upper bound), so a short transport retry is not rounded up to the next
      // five-minute tick.
      if (started && !stopped) void scheduleNextCycle();
    });
    refreshPromise = cyclePromise;
    return cyclePromise;
  }

  function validateUnprobedCredential(account, credential) {
    check(credentialIsConfigured(credential), 'credential_required', 400);
    if (account.provider === 'thirdparty') {
      const profile = credential.profile || credential;
      const key = field(profile, 'apiKey', 'key', 'value');
      check(typeof key === 'string' && /^[\x21-\x7e]{1,4096}$/.test(key), 'credential_invalid', 400);
      canonical(profile.baseUrl || profile.endpoint || account.fingerprintConfig?.baseUrl);
    }
  }

  async function addAccount(input) {
    const { provider, name = '', label = '', credential } = input;
    const normalizedProvider = providerId(provider);
    const settings = probeSettings(normalizedProvider, input, now);
    const normalizedCredential = credentialObject(credential);
    const id = accountId();
    const account = {
      id,
      provider: normalizedProvider,
      ...settings,
      name: cleanText(name, MAX_ACCOUNT_NAME_LENGTH) || `${normalizedProvider}-${id.slice(0, 8)}`,
      label: cleanText(label, MAX_ACCOUNT_LABEL_LENGTH),
      accountKey: '',
      accountEmail: '',
      accountLabel: '',
      enabled: true,
      status: 'pending',
      createdAt: new Date(now()).toISOString(),
      updatedAt: new Date(now()).toISOString()
    };
    if (!account.quotaProbeEnabled) {
      validateUnprobedCredential(account, normalizedCredential);
      const envelope = encryptCredential(normalizedCredential, credentialKey);
      await runTransaction(executor => store.createHubAccount(account, envelope, {
        provider: null, lastGood: null, updatedAt: account.createdAt
      }, executor));
      await onUpdate?.({ type: 'account-added', accountId: id });
      return { ...publicAccount(account), credentialConfigured: true };
    }
    const probed = await probeAccount(account, normalizedCredential);
    const row = probed.row;
    const storedCredential = probed.credential;
    const duplicate = typeof store.findHubAccount === 'function'
      ? await store.findHubAccount(normalizedProvider, row.accountKey || '', row.accountEmail || '')
      : null;
    if (duplicate) {
      const error = new Error('This provider account is already registered');
      error.code = 'account_duplicate';
      throw error;
    }
    const envelope = encryptCredential(storedCredential, credentialKey);
    account.accountKey = row.accountKey || '';
    account.accountEmail = row.accountEmail || '';
    account.accountLabel = row.accountLabel || '';
    account.status = 'ok';
    account.lastAttemptAt = account.createdAt;
    account.lastSuccessAt = account.createdAt;
    account.nextRefreshAt = new Date(now() + cadence(account)).toISOString();
    await runTransaction((executor) => store.createHubAccount(
      account,
      envelope,
      { provider: row, lastGood: row, updatedAt: account.createdAt },
      executor
    ));
    await onUpdate?.({ type: 'account-added', accountId: id });
    return { ...publicAccount(account, { provider: row }), credentialConfigured: true };
  }

  async function updateAccount(id, patch = {}) {
    const entry = await accountWithSnapshot(id);
    if (!entry) return null;
    const next = probeSettings(entry.account.provider, patch, now, entry.account);
    if (patch.name !== undefined) next.name = cleanText(patch.name, MAX_ACCOUNT_NAME_LENGTH);
    if (patch.label !== undefined) next.label = cleanText(patch.label, MAX_ACCOUNT_LABEL_LENGTH);
    if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled);
    if (patch.credential !== undefined) {
      const incomingCredential = credentialObject(patch.credential);
      let existingCredential = {};
      if (patch.credentialMode !== 'replace') {
        const envelope = await store.getHubAccountCredential(id);
        existingCredential = decryptCredential(envelope, credentialKey, previousCredentialKeys) || {};
      }
      const credential = patch.credentialMode === 'replace'
        ? incomingCredential
        : mergeCredential(existingCredential, incomingCredential, entry.account.provider);
      const candidate = { ...entry.account, ...next };
      if (candidate.quotaProbeEnabled === false) validateUnprobedCredential(candidate, credential);
      const probed = candidate.quotaProbeEnabled === false ? null : await probeAccount(candidate, credential);
      const row = probed?.row;
      const storedCredential = probed?.credential || credential;
      const envelope = encryptCredential(storedCredential, credentialKey);
      const updatedAt = editTimestamp(entry.account);
      const disabled = (next.enabled ?? entry.account.enabled) === false;
      const publishedRow = !row ? null : disabled
        ? normalizeLimitProvider({ ...row, status: 'disabled', updatedAt, windows: [] })
        : row;
      await runTransaction(async (executor) => {
        if (!await refreshOwner(entry.account, executor)) throw schedulingError('stale_write');
        await store.replaceHubAccountCredential(id, envelope, executor);
        await store.updateHubAccount(id, {
          ...next,
          accountKey: row ? row.accountKey || entry.account.accountKey || '' : '',
          accountEmail: row ? row.accountEmail || entry.account.accountEmail || '' : '',
          accountLabel: row ? row.accountLabel || entry.account.accountLabel || '' : '',
          status: disabled ? 'disabled' : row ? 'ok' : 'pending',
          lastAttemptAt: row ? updatedAt : null,
          lastSuccessAt: row ? updatedAt : null,
          lastErrorCode: '',
          lastErrorMessage: '',
          nextRefreshAt: row ? new Date(now() + cadence(entry.account)).toISOString() : null,
          updatedAt
        }, executor);
        await store.saveHubAccountSnapshot(id, {
          provider: publishedRow,
          lastGood: row || null,
          updatedAt
        }, executor);
      });
      runtimeAccounts.delete(id);
    } else if (Object.keys(next).length) {
      const updatedAt = editTimestamp(entry.account);
      if (next.enabled === false) {
        // Disabling an account must revoke its last-good snapshot immediately;
        // otherwise the central limits aggregate keeps displaying quota until
        // the next scheduled refresh.
        const disabled = normalizeLimitProvider({
          ...(entry.snapshot?.provider || {}),
          provider: entry.account.provider,
          status: 'disabled',
          updatedAt,
          windows: []
        });
        await runTransaction(async (executor) => {
          if (!await refreshOwner(entry.account, executor)) throw schedulingError('stale_write');
          await store.updateHubAccount(id, {
            ...next,
            status: 'disabled',
            lastAttemptAt: updatedAt,
            lastErrorCode: '',
            lastErrorMessage: '',
            nextRefreshAt: new Date(now() + cadence(entry.account)).toISOString(),
            updatedAt
          }, executor);
          await store.saveHubAccountSnapshot(id, {
            provider: disabled,
            lastGood: entry.snapshot?.lastGood || null,
            updatedAt
          }, executor);
        });
      } else if (next.enabled === true && entry.account.enabled === false) {
        await runTransaction(async (executor) => {
          if (!await refreshOwner(entry.account, executor)) throw schedulingError('stale_write');
          await store.updateHubAccount(id, {
            ...next,
            status: 'pending',
            lastErrorCode: '',
            lastErrorMessage: '',
            updatedAt
          }, executor);
        });
        await refreshOne(id, 'enabled');
      } else {
        await runTransaction(async (executor) => {
          if (!await refreshOwner(entry.account, executor)) throw schedulingError('stale_write');
          await store.updateHubAccount(id, { ...next, updatedAt }, executor);
        });
      }
    }
    const refreshed = await accountWithSnapshot(id);
    await onUpdate?.({ type: 'account-updated', accountId: id });
    const summaries = await store.accountFingerprintSummaries?.([refreshed.account.id]);
    return publicAccount(refreshed.account, refreshed.snapshot, summaries?.get(refreshed.account.id));
  }

  async function clearAccountCredential(id) {
    const entry = await accountWithSnapshot(id);
    if (!entry) return null;
    const updatedAt = editTimestamp(entry.account);
    // Clearing keeps the account itself (name/label/enabled/limits identity) but
    // removes every usable secret, so the next refresh reports "not configured"
    // until the owner authorizes again. No probe runs: probing an empty credential
    // would throw and turn a deliberate clear into a 4xx.
    const cleared = normalizeLimitProvider({
      ...(entry.snapshot?.provider || {}),
      provider: entry.account.provider,
      accountKey: '',
      accountEmail: '',
      accountLabel: '',
      status: 'notConfigured',
      stale: false,
      windows: []
    });
    const envelope = encryptCredential({}, credentialKey);
    await runTransaction(async (executor) => {
      if (!await refreshOwner(entry.account, executor)) throw schedulingError('stale_write');
      await store.replaceHubAccountCredential(id, envelope, executor);
      await store.updateHubAccount(id, {
        accountKey: '',
        accountEmail: '',
        accountLabel: '',
        status: 'notConfigured',
        lastErrorCode: '',
        lastErrorMessage: '',
        nextRefreshAt: new Date(now() + cadence(entry.account)).toISOString(),
        updatedAt
      }, executor);
      await store.saveHubAccountSnapshot(id, {
        provider: cleared,
        lastGood: null,
        updatedAt
      }, executor);
    });
    runtimeAccounts.delete(id);
    await onUpdate?.({ type: 'account-credential-cleared', accountId: id });
    return true;
  }

  // Re-authorize an existing account in place.
  //
  // The browser sign-in flow completes at the Hub (oauthManager.exchangeSession),
  // then must attach its credential to the account the user is editing rather than
  // create a second one. addAccount's duplicate guard is deliberately skipped for
  // the account's own identity, or re-authorizing would fail with
  // `account_duplicate` against itself.
  async function authorizeAccount(id, { credential, name, label } = {}) {
    const entry = await accountWithSnapshot(id);
    if (!entry) return null;
    const incomingCredential = credentialObject(credential);
    const next = {
      name: name !== undefined && cleanText(name, MAX_ACCOUNT_NAME_LENGTH)
        ? cleanText(name, MAX_ACCOUNT_NAME_LENGTH)
        : entry.account.name,
      label: label !== undefined ? cleanText(label, MAX_ACCOUNT_LABEL_LENGTH) : entry.account.label
    };
    if (entry.account.quotaProbeEnabled === false) {
      const updated = await updateAccount(id, { ...next, enabled: true, credential: incomingCredential, credentialMode: 'replace' });
      return { ...updated, credentialConfigured: true };
    }
    const account = { ...entry.account, ...next, enabled: true };
    const probed = await probeAccount(account, incomingCredential);
    const row = probed.row;
    const storedCredential = probed.credential;
    const duplicate = typeof store.findHubAccount === 'function'
      ? await store.findHubAccount(account.provider, row.accountKey || '', row.accountEmail || '')
      : null;
    if (duplicate && duplicate.id !== id) {
      const error = new Error('This provider account is already registered');
      error.code = 'account_duplicate';
      throw error;
    }
    const updatedAt = editTimestamp(entry.account);
    const envelope = encryptCredential(storedCredential, credentialKey);
    await runTransaction(async (executor) => {
      if (!await refreshOwner(entry.account, executor)) throw schedulingError('stale_write');
      await store.replaceHubAccountCredential(id, envelope, executor);
      await store.updateHubAccount(id, {
        ...next,
        enabled: true,
        accountKey: row.accountKey || '',
        accountEmail: row.accountEmail || '',
        accountLabel: row.accountLabel || '',
        status: 'ok',
        lastAttemptAt: updatedAt,
        lastSuccessAt: updatedAt,
        lastErrorCode: '',
        lastErrorMessage: '',
        nextRefreshAt: new Date(now() + cadence(entry.account)).toISOString(),
        updatedAt
      }, executor);
      await store.saveHubAccountSnapshot(id, {
        provider: row,
        lastGood: row,
        updatedAt
      }, executor);
    });
    runtimeAccounts.delete(id);
    const refreshed = await accountWithSnapshot(id);
    await onUpdate?.({ type: 'account-authorized', accountId: id });
    return {
      ...publicAccount(refreshed.account, refreshed.snapshot),
      credentialConfigured: credentialIsConfigured(storedCredential)
    };
  }

  async function deleteAccount(id) {
    const existing = await store.getHubAccount(id);
    if (!existing) return false;
    await store.deleteHubAccount(id);
    runtimeAccounts.delete(id);
    await onUpdate?.({ type: 'account-deleted', accountId: id });
    return true;
  }

  async function scheduleNextCycle() {
    if (!started || stopped) return;
    const generation = ++scheduleGeneration;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    let delay = intervalMs;
    try {
      const accounts = await store.listHubAccounts();
      const nowMs = now();
      // A missing/invalid nextRefreshAt means "due now": the next cycle picks it
      // up after the minimum guard instead of waiting a full interval.
      const due = accounts
        .filter((account) => account.enabled !== false && account.quotaProbeEnabled !== false)
        .map((account) => Date.parse(account.nextRefreshAt || '') || nowMs);
      if (due.length) delay = Math.min(...due) - nowMs;
    } catch (error) {
      logger.warn?.(`[hub-accounts] could not schedule next refresh: ${error?.message || error}`);
    }
    if (generation !== scheduleGeneration || !started || stopped) return;
    const minDelay = Math.min(5000, intervalMs);
    delay = Math.max(minDelay, Math.min(intervalMs, Number.isFinite(delay) ? delay : intervalMs));
    timer = setTimeout(() => {
      timer = null;
      void refreshAll('interval');
    }, delay);
    timer.unref?.();
  }

  function start() {
    if (started || stopped) return;
    started = true;
    // refreshAll() schedules the next due cycle in its finally block.
    void refreshAll('startup');
  }

  async function stop() {
    stopped = true;
    started = false;
    scheduleGeneration += 1;
    if (timer) clearTimeout(timer);
    timer = null;
    for (const entry of probeQueue.splice(0)) {
      entry.signal.removeEventListener('abort', entry.abort);
      entry.reject(schedulingError('service_stopped'));
    }
    await refreshPromise?.catch(() => {});
    await Promise.allSettled([...refreshFlights.values()]);
    runtimeAccounts.clear();
  }

  return {
    addAccount,
    authorizeAccount,
    clearAccountCredential,
    deleteAccount,
    getLimitsSummary,
    listAccounts,
    refreshAccount: (id) => refreshOne(id, 'manual').finally(() => {
      // A manual failure may set a retry sooner than the currently sleeping
      // timer; re-arm it from the account rows we just wrote.
      if (started && !stopped) void scheduleNextCycle();
    }),
    refreshAll,
    resolveAccountCredential,
    start,
    stop,
    updateAccount,
    updatePreferences,
    supportedProviders: () => [...HUB_MANUAL_PROVIDERS]
  };
}

module.exports = {
  DISCLAIMER_VERSION,
  SUBSCRIPTION_PROVIDERS,
  DEFAULT_CONCURRENCY,
  DEFAULT_REFRESH_MS,
  HUB_MANUAL_PROVIDERS,
  MAX_CREDENTIAL_BYTES,
  createHubAccountService,
  providerOptions
};
