// Hub Model Fingerprint actions and state controller (shared by Web and Desktop).
//
// Every Hub call goes through the shared transport; this module never touches
// `fetch`, storage or host globals directly. The API key is write-only: it is
// read from the transient password input at submit time, validated, sent once
// and cleared immediately. It is never stored in state, drafts or render
// snapshots.

import { fetchJson, confirmAction } from '../transport/index.js';
import { tr } from './viewContext.js';

export const FINGERPRINT_API = '/api/model-fingerprints';
const DEFAULT_PROTOCOLS = ['openai_chat', 'openai_responses', 'anthropic_messages'];
const DEFAULT_PROTOCOL_PATHS = {
  openai_chat: '/chat/completions',
  openai_responses: '/responses',
  anthropic_messages: '/messages'
};
const DEFAULT_RECIPES = ['identity_v1', 'comparison_v1'];
const DEFAULT_RECIPE_REQUESTS = { identity_v1: 1, comparison_v1: 8 };
const DEFAULT_PRESETS = ['standard', 'reasoning', 'legacy'];
const DEFAULT_OUTPUT_CAPS = [128, 512, 2048];
const DEFAULT_OUTPUT_CAP_BY_PRESET = { standard: 128, reasoning: 512, legacy: 128 };
const DEFAULT_INTERVALS = [360, 720, 1440, 10080];
const DEFAULT_PROTOCOL_PATHS_OPERATION = Object.values(DEFAULT_PROTOCOL_PATHS);
const ACTIVE_RUN_STATES = new Set(['queued', 'running']);

const STATUS_INTERVAL_MS = 15_000;
const FAST_RUN_POLL_MS = 2_000;
const FAST_RUN_WINDOW_MS = 30_000;
const SLOW_RUN_POLL_MS = 5_000;
const MAX_BACKOFF_MS = 300_000;

export const FINGERPRINT_ERROR_CODES = Object.freeze([
  'stale_revision', 'profile_exists', 'already_active', 'operation_conflict', 'invalid_plan',
  'hold_active', 'route_cooldown', 'budget_exhausted', 'manual_limit', 'rate_limited',
  'worker_paused', 'keyring_unavailable', 'queue_full', 'storage_unavailable',
  'fingerprint_unavailable', 'unauthorized', 'forbidden', 'secure_hub_required', 'not_found',
  'profile_missing', 'invalid_query', 'invalid_body', 'json_required', 'invalid_reference',
  'hub_not_configured', 'hub_secret_not_configured', 'request_timeout', 'network_error',
  'not_supported', 'fingerprint_error', 'invalid_revision', 'invalid_fields', 'invalid_operation',
  'invalid_recipe', 'invalid_credential', 'invalid_endpoint', 'invalid_profile', 'invalid_name',
  'invalid_model', 'invalid_aliases', 'unsupported_auth', 'credential_in_profile',
  'payload_too_large', 'unsupported_encoding', 'owner_auth_required',
  'query_credential_forbidden', 'binding_unavailable', 'profile_limit', 'schedule_limit',
  'hold_missing', 'invalid_cursor', 'invalid_date', 'duplicate_query'
]);
const ERROR_CODE_SET = new Set(FINGERPRINT_ERROR_CODES);

const VALIDATION_CODES = Object.freeze([
  'name_invalid', 'protocol_invalid', 'base_url_invalid', 'base_url_includes_path',
  'private_network_required', 'requested_model_invalid', 'expected_model_invalid',
  'aliases_limit', 'aliases_duplicate', 'alias_invalid', 'recipe_invalid', 'preset_invalid',
  'legacy_protocol', 'cap_invalid', 'api_key_required', 'api_key_invalid', 'credential_required'
]);

/** True only when the authenticated Hub advertises the exact supported version. */
export function supportsFingerprints(capabilities) {
  return capabilities?.hubModelFingerprints === true && capabilities?.modelFingerprintVersion === 1;
}

export function canUseFingerprints({ authorization, managementStatus }) {
  return managementStatus !== 'loading' && managementStatus !== 'failed'
    && authorization?.authenticated === true && supportsFingerprints(authorization.capabilities);
}

export function isFingerprintPage(prefs, presentation) {
  return presentation?.fingerprintsInUsage
    ? prefs?.view === 'usage' && prefs.usageTab === 'fingerprints'
    : prefs?.view === 'settings' && prefs.managementSection === 'model-fingerprints';
}

// Never auto-scan a connected device on startup, an API deep link or a
// failed Hub grant. The choice belongs to this window, not synced prefs.
export function membershipSelected(state) {
  const mode = state.desktopSettings?.hubMode;
  return Boolean(state.modelEvidenceAvailable && (mode === 'client' || mode === 'local')
    && (state.fingerprintSource || (mode === 'local' ? 'membership' : 'api')) === 'membership');
}

export function isMembershipPage(state) {
  // WinUI stacks the device groups on one Settings page without a section rail.
  const stacked = state.presentation?.backgroundController && state.prefs?.view === 'settings';
  return (stacked || isFingerprintPage(state.prefs, state.presentation)) && membershipSelected(state);
}

export function fingerprintErrorKey(code) {
  const value = String(code || '').trim();
  if (ERROR_CODE_SET.has(value)) return `fingerprints.error.${value}`;
  if (value) return `fingerprints.error.${value}`;
  return 'fingerprints.error.generic';
}

export function validationErrorKey(code) {
  return VALIDATION_CODES.includes(code) ? `fingerprints.validation.${code}` : 'fingerprints.validation.generic';
}

export function normalizeFingerprintOptions(options) {
  const o = options && typeof options === 'object' ? options : {};
  const protocols = Array.isArray(o.protocols) && o.protocols.length ? o.protocols : DEFAULT_PROTOCOLS;
  const recipes = Array.isArray(o.recipes) && o.recipes.length ? o.recipes : DEFAULT_RECIPES;
  const presets = Array.isArray(o.presets) && o.presets.length ? o.presets : DEFAULT_PRESETS;
  const outputCaps = Array.isArray(o.outputCaps) && o.outputCaps.length ? o.outputCaps : DEFAULT_OUTPUT_CAPS;
  const intervalsMinutes = Array.isArray(o.intervalsMinutes) && o.intervalsMinutes.length ? o.intervalsMinutes : DEFAULT_INTERVALS;
  return {
    version: Number(o.version) || 1,
    insightsVersion: o.insightsVersion === 1 ? 1 : null,
    protocols,
    protocolPaths: { ...DEFAULT_PROTOCOL_PATHS, ...(o.protocolPaths || {}) },
    recipes,
    recipeRequests: { ...DEFAULT_RECIPE_REQUESTS, ...(o.recipeRequests || {}) },
    presets,
    defaultOutputCaps: { ...DEFAULT_OUTPUT_CAP_BY_PRESET, ...(o.defaultOutputCaps || {}) },
    outputCaps,
    intervalsMinutes,
    authKinds: Array.isArray(o.authKinds) && o.authKinds.length ? o.authKinds : ['api_key'],
    limits: o.limits && typeof o.limits === 'object' ? o.limits : {},
    destinations: {
      publicHttpsOnly: true,
      thirdPartyPorts: false,
      allowPrivateNetworkOptIn: true,
      lanAllowlistConfigured: false,
      ...(o.destinations || {})
    },
    execution: {
      state: 'ready',
      blockedReason: null,
      dispatchEnabled: true,
      workerReady: true,
      keyringReady: true,
      ...(o.execution || {})
    },
    ready: o.ready !== false,
    asOf: o.asOf || null
  };
}

export function createFingerprintState() {
  return {
    active: false,
    tab: 'profiles',
    options: null,
    status: null,
    profiles: [],
    profilesAsOf: null,
    insights: null,
    insightReferenceId: '',
    runs: [],
    runsNextCursor: null,
    runsAsOf: null,
    runFilters: { profileId: '', source: '', state: '', identity: '', behavior: '' },
    runDetailId: '',
    runDetail: null,
    alerts: [],
    alertsNextCursor: null,
    alertsAsOf: null,
    alertFilters: { state: 'open', severity: '', profileId: '' },
    alertDetailId: '',
    alertDetail: null,
    form: null,
    runConfirm: null,
    scheduleSheet: null,
    referenceSheet: null,
    loading: {
      capabilities: false, options: false, status: false, profiles: false, insights: false,
      runs: false, alerts: false, runDetail: false, alertDetail: false
    },
    errors: {
      capabilities: null, options: null, status: null, profiles: null, insights: null,
      runs: null, alerts: null, runDetail: null, alertDetail: null
    },
    knownPlans: {},
    ambiguousRun: null,
    stale: false,
    lastUpdatedAt: 0,
    asOf: null,
    connected: false
  };
}

export function resolveOperationPath(protocol, protocolPaths) {
  const paths = { ...DEFAULT_PROTOCOL_PATHS, ...(protocolPaths || {}) };
  return paths[protocol] || '';
}

export function operationPreview(baseUrl, protocol, protocolPaths) {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  const path = resolveOperationPath(protocol, protocolPaths);
  if (!base) return path;
  try {
    const url = new URL(base);
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}${path}`;
  } catch {
    return `${base}${path}`;
  }
}

export function parseAliasesInput(input) {
  return String(input ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/^f[cd][0-9a-f]{0,2}:/.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  return false;
}

/** Client-side validation mirrors the contract; the Hub remains authoritative. */
export function validateFingerprintFields(fields, options, {
  mode = 'create',
  credentialConfigured = false,
  apiKey = '',
  credentialMode = 'replace',
  original = null
} = {}) {
  const opt = normalizeFingerprintOptions(options);
  const errors = {};
  const name = String(fields?.name ?? '').trim();
  if (!name || name.length > 80) errors.name = 'name_invalid';

  const protocol = String(fields?.protocol ?? '').trim();
  if (!opt.protocols.includes(protocol)) errors.protocol = 'protocol_invalid';

  const baseUrl = String(fields?.baseUrl ?? '').trim();
  if (!baseUrl || baseUrl.length > 512) {
    errors.baseUrl = 'base_url_invalid';
  } else {
    let url = null;
    try { url = new URL(baseUrl); } catch { /* invalid URL below */ }
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password
      || url.search || url.hash || !url.hostname) {
      errors.baseUrl = 'base_url_invalid';
    } else {
      const operationPaths = opt.protocols
        .map((entry) => resolveOperationPath(entry, opt.protocolPaths))
        .filter(Boolean);
      for (const path of operationPaths.length ? operationPaths : DEFAULT_PROTOCOL_PATHS_OPERATION) {
        if (url.pathname.replace(/\/+$/, '').endsWith(path)) {
          errors.baseUrl = 'base_url_includes_path';
          break;
        }
      }
      if (!errors.baseUrl) {
        const privateDestination = isPrivateHost(url.hostname);
        const customPort = Boolean(url.port) && !(url.protocol === 'https:' && url.port === '443')
          && !(url.protocol === 'http:' && url.port === '80');
        const privateTransport = url.protocol === 'http:' || customPort || privateDestination;
        // Operator LAN allowlists authorize exact bases/origins server-side; the
        // per-profile opt-in is only required when no allowlist is configured.
        const privateAllowed = fields?.allowPrivateNetwork === true
          || opt.destinations.lanAllowlistConfigured === true;
        if (privateTransport && !privateAllowed) {
          errors.baseUrl = 'private_network_required';
        }
      }
    }
  }

  const requestedModel = String(fields?.requestedModel ?? '').trim();
  if (!requestedModel || requestedModel.length > 160) errors.requestedModel = 'requested_model_invalid';
  const expectedModel = String(fields?.expectedModel ?? '').trim();
  if (!expectedModel || expectedModel.length > 160) errors.expectedModel = 'expected_model_invalid';

  const aliases = parseAliasesInput(fields?.acceptedAliases);
  if (aliases.length > 10) errors.acceptedAliases = 'aliases_limit';
  else if (aliases.some((alias) => alias.length > 160)) errors.acceptedAliases = 'alias_invalid';
  else if (new Set(aliases).size !== aliases.length) errors.acceptedAliases = 'aliases_duplicate';

  const recipeId = String(fields?.recipeId ?? 'identity_v1');
  if (!opt.recipes.includes(recipeId)) errors.recipeId = 'recipe_invalid';
  const preset = String(fields?.preset ?? 'standard');
  if (!opt.presets.includes(preset)) errors.preset = 'preset_invalid';
  else if (preset === 'legacy' && protocol !== 'openai_chat') errors.preset = 'legacy_protocol';
  const outputCap = Number(fields?.outputCap);
  if (!opt.outputCaps.includes(outputCap)) errors.outputCap = 'cap_invalid';

  const key = String(apiKey ?? '');
  const keyInvalid = Boolean(key) && (key.length > 4096 || /\s/.test(key) || /[\u0000-\u001f\u007f]/.test(key));
  if (keyInvalid) errors.apiKey = 'api_key_invalid';
  if (mode === 'create') {
    if (!key) errors.apiKey = 'api_key_required';
  } else {
    const modeValue = credentialMode === 'replace' || credentialMode === 'remove' ? credentialMode : 'keep';
    const destinationChanged = Boolean(original) && (
      String(fields?.baseUrl ?? '').trim().replace(/\/+$/, '') !== String(original.baseUrl ?? '').trim().replace(/\/+$/, '')
      || String(fields?.protocol ?? '') !== String(original.protocol ?? '')
    );
    if (modeValue === 'replace' && !key) errors.apiKey = 'api_key_required';
    if (modeValue === 'keep' && !credentialConfigured) errors.credentialMode = 'credential_required';
    if (destinationChanged && modeValue !== 'replace') errors.credentialMode = 'credential_required';
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

function baseRecipe(fields, options) {
  const opt = normalizeFingerprintOptions(options);
  const preset = String(fields?.preset || 'standard');
  const cap = Number(fields?.outputCap);
  return {
    id: String(fields?.recipeId || 'identity_v1'),
    preset,
    outputCap: opt.outputCaps.includes(cap) ? cap : (opt.defaultOutputCaps[preset] || opt.defaultOutputCaps.standard || 128)
  };
}

export function buildProfileCreatePayload(fields, apiKey, profileId, options) {
  return {
    profileId: String(profileId || ''),
    name: String(fields?.name ?? '').trim(),
    baseUrl: String(fields?.baseUrl ?? '').trim().replace(/\/+$/, ''),
    protocol: String(fields?.protocol ?? '').trim(),
    requestedModel: String(fields?.requestedModel ?? '').trim(),
    expectedModel: String(fields?.expectedModel ?? '').trim(),
    acceptedAliases: parseAliasesInput(fields?.acceptedAliases),
    recipe: baseRecipe(fields, options),
    allowPrivateNetwork: fields?.allowPrivateNetwork === true,
    credential: { kind: 'api_key', apiKey: String(apiKey ?? '') }
  };
}

export function buildProfilePatchPayload(fields, profile, { credentialMode = 'keep', apiKey = '' } = {}, options) {
  const payload = {
    baseRevision: profile?.configRevision,
    name: String(fields?.name ?? '').trim(),
    baseUrl: String(fields?.baseUrl ?? '').trim().replace(/\/+$/, ''),
    protocol: String(fields?.protocol ?? '').trim(),
    requestedModel: String(fields?.requestedModel ?? '').trim(),
    expectedModel: String(fields?.expectedModel ?? '').trim(),
    acceptedAliases: parseAliasesInput(fields?.acceptedAliases),
    recipe: baseRecipe(fields, options),
    allowPrivateNetwork: fields?.allowPrivateNetwork === true
  };
  if (credentialMode === 'replace') payload.replaceCredential = { kind: 'api_key', apiKey: String(apiKey ?? '') };
  return payload;
}

export function profileFieldsFromProfile(profile) {
  return {
    name: String(profile?.name || ''),
    protocol: String(profile?.protocol || 'openai_chat'),
    baseUrl: String(profile?.baseUrl || ''),
    requestedModel: String(profile?.requestedModel || ''),
    expectedModel: String(profile?.expectedModel || ''),
    expectedTouched: true,
    acceptedAliases: Array.isArray(profile?.acceptedAliases) ? profile.acceptedAliases.join(', ') : '',
    allowPrivateNetwork: profile?.allowPrivateNetwork === true,
    recipeId: String(profile?.recipe?.id || 'identity_v1'),
    preset: String(profile?.recipe?.preset || 'standard'),
    outputCap: Number(profile?.recipe?.outputCap) || 128
  };
}

export function fieldsDiffer(fields, profile) {
  if (!profile) return true;
  const same = profileFieldsFromProfile(profile);
  return same.name !== String(fields?.name ?? '').trim()
    || same.protocol !== String(fields?.protocol ?? '').trim()
    || same.baseUrl.replace(/\/+$/, '') !== String(fields?.baseUrl ?? '').trim().replace(/\/+$/, '')
    || same.requestedModel !== String(fields?.requestedModel ?? '').trim()
    || same.expectedModel !== String(fields?.expectedModel ?? '').trim()
    || same.acceptedAliases !== parseAliasesInput(fields?.acceptedAliases).join(', ')
    || same.allowPrivateNetwork !== (fields?.allowPrivateNetwork === true)
    || same.recipeId !== String(fields?.recipeId ?? 'identity_v1')
    || same.preset !== String(fields?.preset ?? 'standard')
    || same.outputCap !== Number(fields?.outputCap);
}

export function fingerprintRunPlan(profile, options) {
  const opt = normalizeFingerprintOptions(options);
  const recipeId = String(profile?.recipe?.id || 'identity_v1');
  const preset = String(profile?.recipe?.preset || 'standard');
  const outputCap = Number(profile?.recipe?.outputCap) || opt.defaultOutputCaps[preset] || opt.defaultOutputCaps.standard || 128;
  const requests = Math.max(1, Number(opt.recipeRequests[recipeId] ?? (recipeId === 'comparison_v1' ? 8 : 1)));
  return { recipeId, preset, outputCap, requests, outputUnits: requests * outputCap };
}

export function schedulePlanPreview(profile, intervalMinutes, options) {
  const opt = normalizeFingerprintOptions(options);
  const interval = Number(intervalMinutes) || 1440;
  const perRun = fingerprintRunPlan(profile, opt);
  const runsPerDay = (24 * 60) / interval;
  return {
    intervalMinutes: interval,
    perRun,
    runsPerDay,
    requestsPerDay: perRun.requests * runsPerDay,
    outputUnitsPerDay: perRun.outputUnits * runsPerDay,
    planVersion: profile?.schedulePlans?.[String(interval)] || null
  };
}

export function profileScheduleState(profile, nowMs = Date.now()) {
  const schedule = profile?.schedule || {};
  if (profile?.scheduleBlockedReason) return { key: 'blocked', reason: profile.scheduleBlockedReason };
  const blockedUntil = schedule.blockedUntil ? Date.parse(schedule.blockedUntil) : 0;
  if (schedule.pauseReason || (Number.isFinite(blockedUntil) && blockedUntil > nowMs)) {
    return { key: 'paused', reason: schedule.pauseReason || 'hold' };
  }
  if (!schedule.enabled) return { key: 'off' };
  return { key: 'enabled', nextAt: schedule.nextSlotAt || schedule.dueAt || null };
}

export function profileReportedLabels(profile) {
  const observed = profile?.last?.observed;
  if (!Array.isArray(observed)) return [];
  return observed.map((entry) => String(entry?.model || '')).filter(Boolean);
}

export function profileReportedText(profile) {
  const labels = profileReportedLabels(profile);
  return labels.length ? labels.join(', ') : '';
}

export function profileObservedSummary(observed) {
  if (!Array.isArray(observed) || !observed.length) return '';
  return observed
    .filter((entry) => entry && entry.model)
    .map((entry) => `${entry.model}${Number.isFinite(Number(entry.count)) ? ' ×' + Number(entry.count) : ''}`)
    .join(', ');
}

export function runIsActive(state) {
  return ACTIVE_RUN_STATES.has(String(state || ''));
}

/** Eligible runs for a reference: completed manual comparison runs with accepted labels. */
export function referenceEligibleRuns(runs, profile) {
  if (!Array.isArray(runs)) return [];
  return runs.filter((run) => run
    && run.source === 'manual'
    && run.state === 'completed'
    && run.outcome === 'ok'
    && run.recipe?.id === 'comparison_v1'
    && (run.identity === 'expected' || run.identity === 'accepted_alias')
    && run.eligible === true
    && (!profile || (run.planVersion === profile.planVersion
      && run.evidenceRevision === profile.evidenceRevision
      && (run.referenceId || null) === (profile.referenceId || null)))
    && Number(run.valid) === Number(run.planned));
}

let fallbackIdCounter = 0;

export function generateOperationId() {
  const crypto = globalThis.crypto;
  if (crypto?.randomUUID) return String(crypto.randomUUID()).toLowerCase();
  if (crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  fallbackIdCounter += 1;
  const seed = `${Date.now().toString(16)}${fallbackIdCounter.toString(16)}`.padStart(32, '0').slice(-32);
  return `${seed.slice(0, 8)}-${seed.slice(8, 12)}-4${seed.slice(13, 16)}-a${seed.slice(17, 20)}-${seed.slice(20, 32)}`.toLowerCase();
}

export function normalizeFingerprintError(error) {
  const payload = error?.payload && typeof error.payload === 'object' ? error.payload : {};
  const status = Number(error?.status);
  let code = String(error?.code || payload.code || payload.error || '').trim();
  if (!code) {
    if (status === 401) code = 'unauthorized';
    else if (status === 429) code = 'rate_limited';
    else if (error?.name === 'AbortError') code = 'aborted';
    else if (status === null || Number.isNaN(status)) code = 'network_error';
    else code = 'fingerprint_error';
  }
  if (code === 'request_failed') code = 'fingerprint_error';
  if (error?.name === 'AbortError') code = 'aborted';
  const retryAfterSeconds = Number(payload.retryAfterSeconds ?? error?.retryAfterSeconds ?? 0) || 0;
  return {
    code,
    status: Number.isInteger(status) ? status : null,
    retryAfterSeconds,
    message: String(error?.message || '')
  };
}

function fingerprintErrorMessage(info) {
  const key = fingerprintErrorKey(info.code);
  let text = tr(key);
  if (text === key) text = tr('fingerprints.error.generic');
  if (info.retryAfterSeconds > 0) {
    text += ' ' + tr('fingerprints.retryAfter', { seconds: info.retryAfterSeconds });
  }
  return text;
}

/**
 * Foreground controller. Creates no background work: polling starts only while
 * the Model Fingerprint section is visible on screen and stops on navigation,
 * logout, Hub change or backgrounding.
 */
export function createModelFingerprintController(deps = {}) {
  const state = deps.state;
  if (!state.modelFingerprints) state.modelFingerprints = createFingerprintState();
  const render = (options) => deps.render?.(options);
  const showToast = (message) => deps.showToast?.(message);
  const confirm = (message, options) => (deps.confirm || confirmAction)(message, options);
  const request = deps.request || ((path, options = {}) => fetchJson(path, { ...options, secret: state.secret }));
  const timers = deps.timers || {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id)
  };
  const now = deps.now || (() => Date.now());

  let root = null;
  let pageActive = false;
  let suspended = false;
  let generation = 0;
  let insightRequest = 0;
  let statusTimer = null;
  let visibilityListening = false;
  const inflight = new Map();
  const sequence = new Map();
  const backoff = new Map();
  const activeRunPolls = new Map();
  const announced = new Map();
  let alertsBaselineDone = false;

  const mf = () => state.modelFingerprints;

  function pageWanted() {
    return isFingerprintPage(state.prefs, state.presentation) && !membershipSelected(state) && canUseFingerprints(state);
  }

  function isVisible() {
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    // WinUI deliberately keeps its Electron controller hidden while the native
    // workspace is visible. Match the shared renderer's visibility policy.
    return !doc?.hidden || state.presentation?.backgroundController === true;
  }

  function clearSecretInputs() {
    const scope = root || (typeof document !== 'undefined' ? document : null);
    scope?.querySelectorAll?.('[data-fingerprint-secret]').forEach?.((input) => {
      try { input.value = ''; } catch { /* ignore */ }
    });
  }

  function clearStatusTimer() {
    if (statusTimer !== null) {
      timers.clearTimeout(statusTimer);
      statusTimer = null;
    }
  }

  function clearRunPolls() {
    for (const poll of activeRunPolls.values()) {
      if (poll.timer !== null) timers.clearTimeout(poll.timer);
    }
    activeRunPolls.clear();
  }

  function abortInflight() {
    for (const entry of inflight.values()) {
      try { entry.controller.abort(); } catch { /* ignore */ }
    }
    inflight.clear();
  }

  function resetRuntime() {
    clearStatusTimer();
    clearRunPolls();
    abortInflight();
    // In-flight callbacks from the previous generation skip their completion
    // handlers. Do not retain their loading flags across navigation.
    for (const key of Object.keys(mf().loading)) mf().loading[key] = false;
    backoff.clear();
    announced.clear();
    alertsBaselineDone = false;
  }

  function noteFailure(key, error) {
    const info = normalizeFingerprintError(error);
    if (info.code === 'aborted') return info;
    const previous = backoff.get(key);
    const failures = (previous?.failures || 0) + 1;
    const delay = info.retryAfterSeconds > 0
      ? info.retryAfterSeconds * 1000
      : Math.min(MAX_BACKOFF_MS, 1000 * (2 ** Math.min(failures, 8)));
    backoff.set(key, { failures, until: now() + delay });
    return info;
  }

  function noteSuccess(key) {
    backoff.delete(key);
  }

  function retryDelayFor(key, fallbackMs) {
    const entry = backoff.get(key);
    if (!entry?.until) return fallbackMs;
    return Math.max(fallbackMs, entry.until - now());
  }

  function canRetry(key) {
    const entry = backoff.get(key);
    return !entry?.until || now() >= entry.until;
  }

  function requestResource(key, path, options = {}, { force = false } = {}) {
    const seen = inflight.get(key);
    if (seen && !force) return seen.promise;
    if (seen && force) {
      return seen.promise.catch(() => {}).then(() => {
        if (seen.gen !== generation || suspended || !pageActive) {
          throw Object.assign(new Error('Read cancelled'), { name: 'AbortError' });
        }
        return requestResource(key, path, options, { force: false });
      });
    }
    const gen = generation;
    const seq = (sequence.get(key) || 0) + 1;
    sequence.set(key, seq);
    const controller = new AbortController();
    const entry = { controller, seq, gen };
    const promise = (async () => {
      try {
        return await request(path, { ...options, signal: controller.signal });
      } finally {
        if (inflight.get(key) === entry) inflight.delete(key);
      }
    })();
    entry.promise = promise;
    inflight.set(key, entry);
    return promise;
  }

  function upsertProfile(profile) {
    if (!profile?.id) return;
    const index = mf().profiles.findIndex((entry) => entry.id === profile.id);
    if (index >= 0) mf().profiles[index] = { ...mf().profiles[index], ...profile };
    else mf().profiles.unshift(profile);
  }

  function findProfile(profileId) {
    return mf().profiles.find((profile) => profile.id === profileId) || null;
  }

  async function refreshCapabilities() {
    const gen = generation;
    const current = mf();
    current.loading.capabilities = true;
    render({ quiet: true });
    try {
      const payload = await requestResource('capabilities', '/api/capabilities', { method: 'GET' });
      if (gen !== generation) return false;
      noteSuccess('capabilities');
      // A successful response without this capability revokes the previous
      // grant. Never retain an open editor or consent from the old session.
      const caps = payload?.capabilities && typeof payload.capabilities === 'object' ? payload.capabilities : {};
      state.authorization = { ...state.authorization, ...payload, capabilities: { ...caps } };
      current.loading.capabilities = false;
      current.errors.capabilities = null;
      current.connected = true;
      const supported = canUseFingerprints(state);
      if (!supported) deactivate({ keepData: false });
      deps.onCapabilities?.(supported);
      return supported;
    } catch (error) {
      if (gen !== generation) return false;
      const info = noteFailure('capabilities', error);
      current.loading.capabilities = false;
      if (info.code !== 'aborted') current.errors.capabilities = info;
      render({ quiet: true });
      return false;
    }
  }

  async function loadOptions({ manual = false } = {}) {
    if (!pageActive || suspended) return;
    if (!manual && !canRetry('options')) return;
    if (mf().loading.options && !manual) return;
    const gen = generation;
    mf().loading.options = true;
    if (manual) mf().errors.options = null;
    render({ quiet: true });
    try {
      const data = await requestResource('options', `${FINGERPRINT_API}/options`, { method: 'GET' }, { force: Boolean(manual) });
      if (gen !== generation) return;
      noteSuccess('options');
      mf().options = normalizeFingerprintOptions(data);
      if (!mf().options.insightsVersion) {
        if (mf().tab === 'insights') mf().tab = 'profiles';
        clearInsights();
        mf().insightReferenceId = '';
      }
      mf().loading.options = false;
      mf().errors.options = null;
      mf().lastUpdatedAt = now();
      render({ quiet: true });
    } catch (error) {
      if (gen !== generation) return;
      const info = noteFailure('options', error);
      mf().loading.options = false;
      if (info.code !== 'aborted') mf().errors.options = info;
      render({ quiet: true });
    }
  }

  async function loadProfiles({ manual = false } = {}) {
    if (!pageActive || suspended) return;
    if (!manual && !canRetry('profiles')) return;
    if (mf().loading.profiles && !manual) return;
    const gen = generation;
    mf().loading.profiles = true;
    if (manual) mf().errors.profiles = null;
    render({ quiet: true });
    try {
      // The Hub permits 50 profiles but defaults to a 25-row page.
      const data = await requestResource('profiles', `${FINGERPRINT_API}/profiles?limit=100`, { method: 'GET' }, { force: Boolean(manual) });
      if (gen !== generation) return;
      noteSuccess('profiles');
      const current = mf();
      current.loading.profiles = false;
      current.errors.profiles = null;
      current.profiles = Array.isArray(data?.items) ? data.items : [];
      current.profilesAsOf = data?.asOf || null;
      if (current.insightReferenceId && !current.profiles.some(p => p.referenceId === current.insightReferenceId)) {
        current.insightReferenceId = '';
        clearInsights();
      }
      if (current.tab === 'insights') void loadInsights({ manual });
      current.lastUpdatedAt = now();
      for (const profile of current.profiles) {
        if (!profile?.id) continue;
        if (!Object.hasOwn(current.knownPlans, profile.id)) current.knownPlans[profile.id] = profile.planVersion;
        if (profile.activeRunId) ensureRunPoll(profile.activeRunId);
      }
      render({ quiet: true });
    } catch (error) {
      if (gen !== generation) return;
      const info = noteFailure('profiles', error);
      mf().loading.profiles = false;
      if (info.code !== 'aborted') mf().errors.profiles = info;
      render({ quiet: true });
    }
  }

  function clearInsights() {
    insightRequest += 1;
    mf().loading.insights = false;
    mf().errors.insights = null;
    mf().insights = null;
  }

  async function loadInsights({ manual = false } = {}) {
    const state = mf();
    if (!pageActive || suspended || state.tab !== 'insights' || !state.options?.insightsVersion) return;
    if (!manual && !canRetry('insights')) return;
    const ref = state.insightReferenceId;
    const key = 'insights:' + ref;
    const requestId = ++insightRequest;
    const gen = generation;
    const current = () => gen === generation && requestId === insightRequest && !suspended;
    const query = ref ? '?referenceId=' + encodeURIComponent(ref) : '';
    state.loading.insights = true;
    state.errors.insights = null;
    render({ quiet: true });
    try {
      const data = await requestResource(key, FINGERPRINT_API + '/insights' + query, { method: 'GET' }, { force: manual });
      if (!current()) return;
      if (!Array.isArray(data?.items) || (data.reference?.id || '') !== ref) throw new Error('Invalid comparison');
      noteSuccess('insights');
      state.insights = data;
    } catch (error) {
      if (!current()) return;
      state.insights = null;
      const info = noteFailure('insights', error);
      if (info.code !== 'aborted') state.errors.insights = info;
    } finally {
      if (current()) {
        state.loading.insights = false;
        render({ quiet: true });
      }
    }
  }

  async function loadRuns({ append = false, manual = false } = {}) {
    if (!pageActive || suspended) return;
    if (!manual && !canRetry('runs')) return;
    const current = mf();
    if (current.loading.runs && !manual) return;
    const query = new URLSearchParams();
    const filters = current.runFilters;
    for (const key of ['profileId', 'source', 'state', 'identity', 'behavior']) {
      if (filters[key]) query.set(key, filters[key]);
    }
    if (append && current.runsNextCursor) query.set('cursor', current.runsNextCursor);
    query.set('limit', '25');
    const gen = generation;
    current.loading.runs = true;
    if (manual) current.errors.runs = null;
    render({ quiet: true });
    try {
      const data = await requestResource('runs', `${FINGERPRINT_API}/runs?${query.toString()}`, { method: 'GET' }, { force: Boolean(manual) });
      if (gen !== generation) return;
      noteSuccess('runs');
      const next = mf();
      next.loading.runs = false;
      next.errors.runs = null;
      const items = Array.isArray(data?.items) ? data.items : [];
      if (append) {
        const seen = new Set(next.runs.map((run) => run.id));
        next.runs = [...next.runs, ...items.filter((run) => run?.id && !seen.has(run.id))];
      } else {
        next.runs = items;
      }
      next.runsNextCursor = data?.nextCursor || null;
      next.runsAsOf = data?.asOf || null;
      next.lastUpdatedAt = now();
      render({ quiet: true });
    } catch (error) {
      if (gen !== generation) return;
      const info = noteFailure('runs', error);
      mf().loading.runs = false;
      if (info.code !== 'aborted') mf().errors.runs = info;
      render({ quiet: true });
    }
  }

  function observeAlerts(items, { baseline = false } = {}) {
    const current = mf();
    const fresh = [];
    for (const alert of items || []) {
      if (!alert?.id) continue;
      const revision = Number(alert.revision || 0);
      const previous = announced.get(alert.id);
      if (previous === undefined) {
        if (!baseline && alert.state === 'open') fresh.push(alert);
      } else if (revision > previous && alert.state === 'open') {
        fresh.push(alert);
      }
      announced.set(alert.id, Math.max(previous ?? -1, revision));
    }
    if (fresh.length && !baseline) {
      const alert = fresh[0];
      showToast(tr('fingerprints.toast.newAlert', {
        profile: alert.profileName || tr('fingerprints.unknown'),
        severity: alert.severity || 'warning'
      }));
      current.stale = false;
    }
  }

  async function loadAlerts({ append = false, manual = false } = {}) {
    if (!pageActive || suspended) return;
    if (!manual && !canRetry('alerts')) return;
    const current = mf();
    if (current.loading.alerts && !manual) return;
    const query = new URLSearchParams();
    const filters = current.alertFilters;
    for (const key of ['state', 'severity', 'profileId']) {
      if (filters[key]) query.set(key, filters[key]);
    }
    if (append && current.alertsNextCursor) query.set('cursor', current.alertsNextCursor);
    query.set('limit', '25');
    const gen = generation;
    const baseline = !alertsBaselineDone;
    current.loading.alerts = true;
    if (manual) current.errors.alerts = null;
    render({ quiet: true });
    try {
      const data = await requestResource('alerts', `${FINGERPRINT_API}/alerts?${query.toString()}`, { method: 'GET' }, { force: Boolean(manual) });
      if (gen !== generation) return;
      noteSuccess('alerts');
      const next = mf();
      next.loading.alerts = false;
      next.errors.alerts = null;
      const items = Array.isArray(data?.items) ? data.items : [];
      if (append) {
        const seen = new Set(next.alerts.map((alert) => alert.id));
        next.alerts = [...next.alerts, ...items.filter((alert) => alert?.id && !seen.has(alert.id))];
      } else {
        next.alerts = items;
      }
      next.alertsNextCursor = data?.nextCursor || null;
      next.alertsAsOf = data?.asOf || null;
      next.lastUpdatedAt = now();
      if (!append && next.alertFilters.state === 'open') {
        observeAlerts(items, { baseline });
        alertsBaselineDone = true;
      }
      render({ quiet: true });
    } catch (error) {
      if (gen !== generation) return;
      const info = noteFailure('alerts', error);
      mf().loading.alerts = false;
      if (info.code !== 'aborted') mf().errors.alerts = info;
      render({ quiet: true });
    }
  }

  function scheduleStatus() {
    if (statusTimer !== null) {
      timers.clearTimeout(statusTimer);
      statusTimer = null;
    }
    if (!pageActive || suspended || !isVisible()) return;
    const delay = retryDelayFor('status', STATUS_INTERVAL_MS);
    statusTimer = timers.setTimeout(() => {
      statusTimer = null;
      void pollStatus();
    }, delay);
  }

  async function pollStatus({ manual = false } = {}) {
    if (!pageActive || suspended || !isVisible()) return;
    if (mf().loading.status) return;
    const gen = generation;
    const current = mf();
    const since = current.status?.revision ? `?since=${encodeURIComponent(current.status.revision)}` : '';
    current.loading.status = true;
    if (manual) current.errors.status = null;
    try {
      const data = await requestResource('status', `${FINGERPRINT_API}/status${since}`, { method: 'GET' }, { force: Boolean(manual) });
      if (gen !== generation) return;
      noteSuccess('status');
      const next = mf();
      next.loading.status = false;
      next.errors.status = null;
      if (data && !data.unchanged) {
        const previous = next.status || {};
        const revisionChanged = String(previous.revision ?? '') !== String(data.revision ?? '');
        const countJump = Number(data.unacknowledgedCount || 0) > Number(previous.unacknowledgedCount || 0);
        next.status = data;
        next.asOf = data.asOf || next.asOf;
        next.lastUpdatedAt = now();
        if (countJump) {
          showToast(tr('fingerprints.toast.newAlerts', { count: Number(data.unacknowledgedCount) }));
        }
        if (revisionChanged) void refreshVisibleData();
      } else if (data?.unchanged) {
        next.status = { ...(next.status || {}), ...data };
        next.lastUpdatedAt = now();
      }
      scheduleStatus();
    } catch (error) {
      if (gen !== generation) return;
      const info = noteFailure('status', error);
      const next = mf();
      next.loading.status = false;
      if (info.code !== 'aborted') next.errors.status = info;
      scheduleStatus();
    }
  }

  function refreshVisibleData() {
    if (!pageActive || suspended) return;
    void loadProfiles();
    void loadAlerts();
    const current = mf();
    if (current.tab === 'history' || current.runDetailId) void loadRuns();
  }

  async function openRoute({ runId = '', alertId = '' } = {}) {
    if (!state.modelFingerprints) state.modelFingerprints = createFingerprintState();
    if (!pageWanted()) return;
    if (runId) return openRun(runId);
    if (alertId) return openAlert(alertId);
    mf().runDetailId = '';
    mf().runDetail = null;
    mf().alertDetailId = '';
    mf().alertDetail = null;
    render({ quiet: true });
  }

  function ensureRunPoll(runId) {
    if (!runId || !pageActive || suspended || !isVisible()) return;
    let poll = activeRunPolls.get(runId);
    if (!poll) {
      poll = { runId, startedAt: now(), timer: null, running: false };
      activeRunPolls.set(runId, poll);
    }
    if (poll.timer === null && !poll.running) scheduleRunPoll(runId, true);
  }

  function scheduleRunPoll(runId, immediate = false) {
    const poll = activeRunPolls.get(runId);
    if (!poll || !pageActive || suspended || !isVisible()) return;
    if (poll.timer !== null) timers.clearTimeout(poll.timer);
    const elapsed = now() - poll.startedAt;
    const base = elapsed < FAST_RUN_WINDOW_MS ? FAST_RUN_POLL_MS : SLOW_RUN_POLL_MS;
    const delay = immediate ? 0 : retryDelayFor(`runDetail:${runId}`, base);
    poll.timer = timers.setTimeout(() => {
      poll.timer = null;
      void runPollTick(runId);
    }, delay);
  }

  async function runPollTick(runId) {
    const poll = activeRunPolls.get(runId);
    if (!poll || !pageActive || suspended || !isVisible()) return;
    poll.running = true;
    try {
      await loadRunDetail(runId, { background: true });
    } finally {
      poll.running = false;
    }
    if (!activeRunPolls.has(runId)) return;
    scheduleRunPoll(runId);
  }

  function stopRunPoll(runId) {
    const poll = activeRunPolls.get(runId);
    if (!poll) return;
    if (poll.timer !== null) timers.clearTimeout(poll.timer);
    activeRunPolls.delete(runId);
  }

  async function loadRunDetail(runId, { background = false } = {}) {
    if (!runId) return;
    const gen = generation;
    const current = mf();
    if (!background && current.runDetailId === runId) current.loading.runDetail = true;
    if (!background) current.errors.runDetail = null;
    if (!background) render({ quiet: true });
    try {
      const data = await requestResource(`runDetail:${runId}`, `${FINGERPRINT_API}/runs/${encodeURIComponent(runId)}`, { method: 'GET' });
      if (gen !== generation) return;
      noteSuccess(`runDetail:${runId}`);
      const next = mf();
      const run = data?.run || null;
      if (next.runDetailId === runId) {
        next.loading.runDetail = false;
        next.errors.runDetail = null;
        next.runDetail = {
          run,
          samples: Array.isArray(data?.samples) ? data.samples : [],
          samplesExpired: Boolean(data?.samplesExpired),
          asOf: data?.asOf || null
        };
      }
      if (run?.id) {
        const index = next.runs.findIndex((entry) => entry.id === run.id);
        if (index >= 0) next.runs[index] = { ...next.runs[index], ...run };
        if (run.state && ACTIVE_RUN_STATES.has(run.state)) {
          ensureRunPoll(run.id);
        } else if (activeRunPolls.has(run.id)) {
          stopRunPoll(run.id);
          void refreshAfterWrite();
        }
      }
      render({ quiet: true });
    } catch (error) {
      if (gen !== generation) return;
      const info = noteFailure(`runDetail:${runId}`, error);
      const next = mf();
      if (next.runDetailId === runId) {
        next.loading.runDetail = false;
        if (!background && info.code !== 'aborted') next.errors.runDetail = info;
      }
      render({ quiet: true });
    }
  }

  function openAlert(alertId) {
    if (!alertId) return;
    mf().runDetailId = '';
    mf().runDetail = null;
    mf().tab = 'alerts';
    mf().alertDetailId = alertId;
    mf().alertDetail = null;
    deps.syncRoute?.();
    return loadAlertDetail(alertId);
  }

  async function loadAlertDetail(alertId) {
    if (!alertId) return;
    const gen = generation;
    mf().loading.alertDetail = true;
    mf().errors.alertDetail = null;
    if (mf().alertDetailId !== alertId) mf().alertDetail = null;
    mf().alertDetailId = alertId;
    render({ quiet: true });
    try {
      const data = await requestResource(`alertDetail:${alertId}`, `${FINGERPRINT_API}/alerts/${encodeURIComponent(alertId)}`, { method: 'GET' });
      if (gen !== generation || mf().alertDetailId !== alertId) return;
      noteSuccess(`alertDetail:${alertId}`);
      const next = mf();
      next.loading.alertDetail = false;
      next.errors.alertDetail = null;
      next.alertDetail = data?.alert || null;
      render({ quiet: true });
    } catch (error) {
      if (gen !== generation || mf().alertDetailId !== alertId) return;
      const info = noteFailure(`alertDetail:${alertId}`, error);
      const next = mf();
      next.loading.alertDetail = false;
      if (info.code !== 'aborted') next.errors.alertDetail = info;
      render({ quiet: true });
    }
  }

  async function refreshAfterWrite({ profiles = true, runs = true, alerts = true, status = true } = {}) {
    if (!pageActive || suspended) return;
    if (profiles) void loadProfiles({ manual: true });
    if (alerts) void loadAlerts({ manual: true });
    if (runs && (mf().tab === 'history' || mf().runDetailId)) void loadRuns({ manual: true });
    if (status) void pollStatus({ manual: true });
  }

  function activate() {
    if (pageActive) return;
    pageActive = true;
    suspended = false;
    generation += 1;
    resetRuntime();
    if (!state.modelFingerprints) state.modelFingerprints = createFingerprintState();
    state.modelFingerprints.active = true;
    void startPage();
  }

  async function startPage() {
    const gen = generation;
    const supported = await refreshCapabilities();
    if (gen !== generation || suspended) return;
    if (!supported) {
      pageActive = false;
      mf().active = false;
      render({ quiet: true });
      return;
    }
    void loadOptions();
    void loadProfiles();
    void loadAlerts();
    const current = mf();
    if (current.tab === 'history' || current.runDetailId) void loadRuns();
    if (current.runDetailId) void loadRunDetail(current.runDetailId);
    if (current.alertDetailId) void loadAlertDetail(current.alertDetailId);
    void pollStatus();
    render({ quiet: true });
  }

  function pause() {
    if (!pageActive) return;
    clearSecretInputs();
    suspended = true;
    clearInsights();
    clearStatusTimer();
    for (const poll of activeRunPolls.values()) {
      if (poll.timer !== null) timers.clearTimeout(poll.timer);
      poll.timer = null;
    }
    abortInflight();
  }

  function resume() {
    if (!pageActive || !suspended) return;
    suspended = false;
    if (!isVisible() || !pageWanted()) return;
    void startPage();
  }

  function deactivate({ keepData = true } = {}) {
    if (pageActive) {
      pageActive = false;
      suspended = false;
      generation += 1;
      resetRuntime();
      clearSecretInputs();
      if (state.modelFingerprints) {
        clearInsights();
        state.modelFingerprints.active = false;
        state.modelFingerprints.form = null;
        state.modelFingerprints.runConfirm = null;
        state.modelFingerprints.scheduleSheet = null;
        state.modelFingerprints.referenceSheet = null;
        if (!keepData) state.modelFingerprints = createFingerprintState();
      }
    }
  }

  function reset() {
    pageActive = false;
    suspended = false;
    generation += 1;
    resetRuntime();
    clearSecretInputs();
    state.modelFingerprints = createFingerprintState();
  }

  function sync() {
    if (!state.modelFingerprints) state.modelFingerprints = createFingerprintState();
    if (!isVisible()) {
      pause();
      return;
    }
    if (pageWanted()) {
      if (!pageActive) activate();
      else if (suspended) resume();
    } else if (pageActive) {
      deactivate();
    }
  }

  function onVisibilityChange() {
    if (isVisible()) {
      if (pageWanted() && pageActive) resume();
      else if (pageWanted()) activate();
    } else {
      pause();
    }
  }

  function setSheetError(target, info) {
    target.errorCode = info.code;
    target.retryAfterSeconds = info.retryAfterSeconds || 0;
  }

  function openCreateForm() {
    const options = normalizeFingerprintOptions(mf().options);
    const protocol = options.protocols[0] || 'openai_chat';
    mf().form = {
      mode: 'create',
      profileId: generateOperationId(),
      credentialMode: 'replace',
      fields: {
        name: '',
        protocol,
        baseUrl: '',
        requestedModel: '',
        expectedModel: '',
        expectedTouched: false,
        acceptedAliases: '',
        allowPrivateNetwork: false,
        recipeId: options.recipes[0] || 'identity_v1',
        preset: options.presets[0] || 'standard',
        outputCap: options.defaultOutputCaps[options.presets[0] || 'standard'] || 128
      },
      errors: {},
      errorCode: null,
      retryAfterSeconds: 0,
      saving: false
    };
    mf().tab = 'profiles';
    render();
  }

  async function openEditForm(profileId) {
    const existing = findProfile(profileId);
    if (!existing) return;
    mf().form = {
      mode: 'edit',
      profileId,
      baseRevision: existing.configRevision,
      credentialMode: existing.credentialConfigured ? 'keep' : 'replace',
      fields: profileFieldsFromProfile(existing),
      errors: {},
      errorCode: null,
      retryAfterSeconds: 0,
      saving: false,
      loading: true
    };
    render();
    const gen = generation;
    try {
      const data = await requestResource(`profile:${profileId}`, `${FINGERPRINT_API}/profiles/${encodeURIComponent(profileId)}`, { method: 'GET' });
      if (gen !== generation) return;
      const profile = data?.profile || existing;
      upsertProfile(profile);
      const form = mf().form;
      if (!form || form.mode !== 'edit' || form.profileId !== profileId) return;
      form.loading = false;
      form.baseRevision = profile.configRevision;
      form.fields = profileFieldsFromProfile(profile);
      form.credentialMode = profile.credentialConfigured ? 'keep' : 'replace';
      render();
    } catch {
      if (gen !== generation) return;
      const form = mf().form;
      if (!form || form.profileId !== profileId) return;
      form.loading = false;
      render();
    }
  }

  function readFormFields(value) {
    const form = mf().form;
    if (!form) return;
    const name = String(value.name || '');
    if (name === 'name' || name === 'baseUrl' || name === 'requestedModel'
      || name === 'expectedModel' || name === 'acceptedAliases') {
      form.fields[name] = String(value.value ?? '');
      if (name === 'expectedModel') form.fields.expectedTouched = true;
      return;
    }
    form.fields[name] = value.value;
  }

  async function submitForm(suppliedKey) {
    const form = mf().form;
    if (!form || form.saving) return;
    const secretInput = root?.querySelector?.('[data-model-fingerprint-form] [data-fingerprint-secret]');
    const apiKey = typeof suppliedKey === 'string'
      ? suppliedKey
      : (secretInput ? String(secretInput.value || '') : '');
    clearSecretInputs();
    if (secretInput) secretInput.value = '';
    const options = mf().options;
    const fields = { ...form.fields };
    const original = form.mode === 'edit' ? (findProfile(form.profileId) || null) : null;
    const credentialMode = form.mode === 'create' ? 'replace' : (form.credentialMode || 'keep');
    const validation = validateFingerprintFields(fields, options, {
      mode: form.mode,
      credentialConfigured: Boolean(original?.credentialConfigured),
      apiKey,
      credentialMode,
      original
    });
    if (!validation.ok) {
      form.errors = validation.errors;
      form.errorCode = null;
      render();
      return;
    }
    form.saving = true;
    form.errors = {};
    form.errorCode = null;
    render();
    const gen = generation;
    try {
      if (form.mode === 'create') {
        const payload = buildProfileCreatePayload(fields, apiKey, form.profileId, options);
        const result = await request(`${FINGERPRINT_API}/profiles`, { method: 'POST', body: payload });
        if (gen !== generation) return;
        if (result?.profile) {
          upsertProfile(result.profile);
          mf().knownPlans[result.profile.id] = result.profile.planVersion;
        }
        mf().form = null;
        clearSecretInputs();
        showToast(tr('fingerprints.toast.saved'));
      } else {
        const profileId = form.profileId;
        const stored = findProfile(profileId) || {};
        let baseRevision = form.baseRevision;
        const changed = fieldsDiffer(fields, stored);
        if (credentialMode === 'remove') {
          if (changed) {
            const patch = buildProfilePatchPayload(fields, { ...stored, configRevision: baseRevision }, { credentialMode: 'keep', apiKey: '' }, options);
            const patched = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(profileId)}`, { method: 'PATCH', body: patch });
            if (gen !== generation) return;
            if (patched?.profile) {
              upsertProfile(patched.profile);
              baseRevision = patched.profile.configRevision;
            }
          }
          const result = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(profileId)}/credential?baseRevision=${encodeURIComponent(baseRevision)}`, { method: 'DELETE' });
          if (gen !== generation) return;
          if (result?.profile) upsertProfile(result.profile);
        } else if (!changed && credentialMode === 'keep') {
          mf().form = null;
          render();
          return;
        } else {
          const patch = buildProfilePatchPayload(fields, { ...stored, configRevision: baseRevision }, { credentialMode, apiKey }, options);
          const result = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(profileId)}`, { method: 'PATCH', body: patch });
          if (gen !== generation) return;
          if (result?.profile) {
            upsertProfile(result.profile);
            mf().knownPlans[profileId] = result.profile.planVersion;
          }
          mf().noticeInvalidated = result?.invalidated || null;
        }
        mf().form = null;
        clearSecretInputs();
        showToast(tr('fingerprints.toast.saved'));
      }
      await refreshAfterWrite();
      render();
    } catch (error) {
      if (gen !== generation) return;
      const info = normalizeFingerprintError(error);
      if (form.mode === 'create' && info.code === 'profile_exists') {
        try {
          const data = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(form.profileId)}`, { method: 'GET' });
          if (gen === generation && data?.profile) {
            upsertProfile(data.profile);
            mf().knownPlans[data.profile.id] = data.profile.planVersion;
            mf().form = null;
            showToast(tr('fingerprints.toast.saved'));
            await refreshAfterWrite();
            render();
            return;
          }
        } catch { /* fall through to the visible error */ }
      }
      form.saving = false;
      setSheetError(form, info);
      if (info.code === 'stale_revision') void loadProfiles({ manual: true });
      render();
    }
  }

  async function openRun(runId, { fromInsights = false } = {}) {
    if (!runId) return;
    const current = mf();
    current.runDetailId = runId;
    if (!fromInsights) {
      clearInsights();
      current.tab = 'history';
    }
    current.alertDetailId = '';
    current.alertDetail = null;
    current.runDetail = current.runDetail?.run?.id === runId ? current.runDetail : null;
    deps.syncRoute?.();
    render();
    await loadRunDetail(runId);
    if (mf().runDetail?.run && ACTIVE_RUN_STATES.has(mf().runDetail.run.state)) ensureRunPoll(runId);
    render({ quiet: true });
  }

  function closeRun() {
    const current = mf();
    current.runDetailId = '';
    current.runDetail = null;
    if (current.tab === 'history' && !current.runs.length && !current.loading.runs) void loadRuns();
    deps.syncRoute?.();
    render();
  }

  function openRunConfirm(profileId) {
    const profile = findProfile(profileId);
    if (!profile) return;
    if (profile.activeRunId) {
      void openRun(profile.activeRunId);
      return;
    }
    const options = normalizeFingerprintOptions(mf().options);
    if (options.execution?.dispatchEnabled === false || options.ready === false) {
      showToast(tr('fingerprints.error.fingerprint_unavailable'));
      return;
    }
    const plan = fingerprintRunPlan(profile, options);
    const known = mf().knownPlans[profile.id];
    const changed = Boolean(known && known !== profile.planVersion);
    mf().runConfirm = {
      profileId: profile.id,
      profileName: profile.name,
      host: hostOf(profile.baseUrl),
      expectedModel: profile.expectedModel,
      recipeId: plan.recipeId,
      preset: plan.preset,
      plan,
      planVersion: profile.planVersion,
      baseRevision: profile.configRevision,
      changed,
      extraReview: plan.requests > 1 || changed,
      chargeChecked: false,
      extraChecked: false,
      submitting: false,
      errorCode: null,
      retryAfterSeconds: 0,
      operationId: null
    };
    render();
  }

  function canConfirmRun(confirmState) {
    if (!confirmState || confirmState.submitting) return false;
    if (!confirmState.chargeChecked) return false;
    if (confirmState.extraReview && !confirmState.extraChecked) return false;
    return true;
  }

  async function submitRun() {
    const confirmState = mf().runConfirm;
    if (!canConfirmRun(confirmState)) return;
    const gen = generation;
    if (!confirmState.operationId) confirmState.operationId = generateOperationId();
    const operationId = confirmState.operationId;
    confirmState.submitting = true;
    confirmState.errorCode = null;
    render();
    try {
      const result = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(confirmState.profileId)}/runs`, {
        method: 'POST',
        body: {
          operationId,
          // A status refresh can replace the profile during confirmation.
          // Submit exactly the plan the owner saw so the Hub can reject drift.
          baseRevision: confirmState.baseRevision,
          acceptedPlanVersion: confirmState.planVersion
        }
      });
      if (gen !== generation) return;
      mf().runConfirm = null;
      mf().ambiguousRun = null;
      mf().knownPlans[confirmState.profileId] = confirmState.planVersion;
      const runId = result?.runId || result?.id;
      if (runId) {
        ensureRunPoll(runId);
        await openRun(runId);
      }
      await refreshAfterWrite();
      render();
    } catch (error) {
      if (gen !== generation) return;
      const info = normalizeFingerprintError(error);
      const payload = error?.payload && typeof error.payload === 'object' ? error.payload : {};
      confirmState.submitting = false;
      if (info.code === 'already_active' && (payload.runId || payload.activeRunId)) {
        const runId = payload.runId || payload.activeRunId;
        mf().runConfirm = null;
        ensureRunPoll(runId);
        await openRun(runId);
        render();
        return;
      }
      if (info.code === 'operation_conflict') confirmState.operationId = null;
      if (info.status === null || info.status >= 500) {
        // Never automatically retry a paid command. Keep the operation ID so an
        // explicit retry by the owner is idempotent, and offer reconciliation.
        mf().ambiguousRun = {
          profileId: confirmState.profileId,
          operationId,
          code: info.code,
          at: now()
        };
      }
      setSheetError(confirmState, info);
      if (info.code === 'stale_revision' || info.code === 'invalid_plan') void loadProfiles({ manual: true });
      render();
    }
  }

  async function reconcileRun() {
    const ambiguous = mf().ambiguousRun;
    if (!ambiguous) return;
    try {
      const data = await request(`${FINGERPRINT_API}/runs?operationId=${encodeURIComponent(ambiguous.operationId)}&limit=1`, { method: 'GET' });
      const item = Array.isArray(data?.items) ? data.items.find((run) => run?.id) : null;
      if (item) {
        mf().ambiguousRun = null;
        mf().runConfirm = null;
        ensureRunPoll(item.id);
        await openRun(item.id);
        await refreshAfterWrite();
        render();
      } else {
        showToast(tr('fingerprints.run.notFound'));
      }
    } catch (error) {
      showToast(fingerprintErrorMessage(normalizeFingerprintError(error)));
    }
  }

  async function cancelRun(runId) {
    if (!runId) return;
    if (!(await confirm(tr('fingerprints.run.cancelConfirm'), { danger: true }))) return;
    const gen = generation;
    try {
      const result = await request(`${FINGERPRINT_API}/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST', body: {} });
      if (gen !== generation) return;
      const next = mf();
      if (next.runDetail?.run?.id === runId) {
        next.runDetail = { ...next.runDetail, run: { ...next.runDetail.run, state: result?.state || 'cancelled', cancelRequested: result?.cancelRequested } };
      }
      if (result?.state && !ACTIVE_RUN_STATES.has(result.state)) stopRunPoll(runId);
      showToast(tr('fingerprints.run.cancelRequested'));
      await refreshAfterWrite();
      render();
    } catch (error) {
      showToast(fingerprintErrorMessage(normalizeFingerprintError(error)));
    }
  }

  function openScheduleSheet(profileId) {
    const profile = findProfile(profileId);
    if (!profile) return;
    const enabled = Boolean(profile.schedule?.enabled);
    const intervalMinutes = Number(profile.schedule?.intervalMinutes) || 1440;
    mf().scheduleSheet = {
      profileId,
      profile,
      enabling: enabled,
      currentEnabled: enabled,
      intervalMinutes,
      errorCode: null,
      retryAfterSeconds: 0,
      saving: false
    };
    render();
  }

  async function saveSchedule() {
    const sheet = mf().scheduleSheet;
    if (!sheet || sheet.saving) return;
    const profile = sheet.profile;
    if (!profile) return;
    const options = normalizeFingerprintOptions(mf().options);
    const baseRevision = profile.configRevision;
    if (!sheet.enabling) {
      if (!profile.schedule?.enabled) {
        mf().scheduleSheet = null;
        render();
        return;
      }
      await putSchedule(profile, { baseRevision, enabled: false }, sheet);
      return;
    }
    const interval = Number(sheet.intervalMinutes) || 1440;
    if (!options.intervalsMinutes.includes(interval)) {
      sheet.errorCode = 'invalid_plan';
      render();
      return;
    }
    const planVersion = profile.schedulePlans?.[String(interval)];
    if (!planVersion) {
      sheet.errorCode = 'invalid_plan';
      render();
      return;
    }
    await putSchedule(profile, {
      baseRevision,
      enabled: true,
      intervalMinutes: interval,
      acceptedPlanVersion: planVersion
    }, sheet);
  }

  async function putSchedule(profile, body, sheet) {
    const gen = generation;
    sheet.saving = true;
    sheet.errorCode = null;
    render();
    try {
      const result = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(profile.id)}/schedule`, { method: 'PUT', body });
      if (gen !== generation) return;
      if (result?.profile) upsertProfile(result.profile);
      mf().scheduleSheet = null;
      showToast(tr(body.enabled ? 'fingerprints.toast.scheduleEnabled' : 'fingerprints.toast.schedulePaused'));
      await refreshAfterWrite();
      render();
    } catch (error) {
      if (gen !== generation) return;
      const info = normalizeFingerprintError(error);
      sheet.saving = false;
      setSheetError(sheet, info);
      if (info.code === 'stale_revision' || info.code === 'invalid_plan') void loadProfiles({ manual: true });
      render();
    }
  }

  async function pauseSchedule(profileId) {
    const profile = findProfile(profileId);
    if (!profile) return;
    const gen = generation;
    try {
      const result = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(profileId)}/schedule`, {
        method: 'PUT',
        body: { baseRevision: profile.configRevision, enabled: false }
      });
      if (gen !== generation) return;
      if (result?.profile) upsertProfile(result.profile);
      showToast(tr('fingerprints.toast.schedulePaused'));
      await refreshAfterWrite();
      render();
    } catch (error) {
      showToast(fingerprintErrorMessage(normalizeFingerprintError(error)));
      if (normalizeFingerprintError(error).code === 'stale_revision') void loadProfiles({ manual: true });
    }
  }

  async function deleteProfile(profileId) {
    const profile = findProfile(profileId);
    if (!profile) return;
    if (!(await confirm(tr('fingerprints.confirm.delete'), { danger: true }))) return;
    const gen = generation;
    try {
      await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(profileId)}?baseRevision=${encodeURIComponent(profile.configRevision)}`, { method: 'DELETE' });
      if (gen !== generation) return;
      const next = mf();
      next.profiles = next.profiles.filter((entry) => entry.id !== profileId);
      if (next.runFilters.profileId === profileId) next.runFilters.profileId = '';
      if (next.alertFilters.profileId === profileId) next.alertFilters.profileId = '';
      if (next.form?.profileId === profileId) next.form = null;
      if (next.scheduleSheet?.profileId === profileId) next.scheduleSheet = null;
      if (next.referenceSheet?.profileId === profileId) next.referenceSheet = null;
      showToast(tr('fingerprints.toast.deleted'));
      await refreshAfterWrite();
      render();
    } catch (error) {
      showToast(fingerprintErrorMessage(normalizeFingerprintError(error)));
      if (normalizeFingerprintError(error).code === 'stale_revision') void loadProfiles({ manual: true });
    }
  }

  async function clearCredential(profileId) {
    const profile = findProfile(profileId);
    if (!profile) return;
    if (!(await confirm(tr('fingerprints.confirm.clearCredential'), { danger: true }))) return;
    const gen = generation;
    try {
      const result = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(profileId)}/credential?baseRevision=${encodeURIComponent(profile.configRevision)}`, { method: 'DELETE' });
      if (gen !== generation) return;
      if (result?.profile) upsertProfile(result.profile);
      showToast(tr('fingerprints.toast.credentialCleared'));
      await refreshAfterWrite();
      render();
    } catch (error) {
      showToast(fingerprintErrorMessage(normalizeFingerprintError(error)));
      if (normalizeFingerprintError(error).code === 'stale_revision') void loadProfiles({ manual: true });
    }
  }

  async function openReferenceSheet(profileId) {
    const profile = findProfile(profileId);
    if (!profile) return;
    mf().referenceSheet = {
      profileId,
      profileName: profile.name,
      baseRevision: profile.configRevision,
      loading: true,
      runs: [],
      selected: [],
      errorCode: null,
      saving: false
    };
    render();
    const gen = generation;
    try {
      const query = new URLSearchParams({ profileId, source: 'manual', state: 'completed', limit: '100' });
      const data = await request(`${FINGERPRINT_API}/runs?${query.toString()}`, { method: 'GET' });
      if (gen !== generation) return;
      const sheet = mf().referenceSheet;
      if (!sheet || sheet.profileId !== profileId) return;
      sheet.loading = false;
      sheet.runs = referenceEligibleRuns(data?.items, profile);
      render();
    } catch (error) {
      if (gen !== generation) return;
      const sheet = mf().referenceSheet;
      if (!sheet || sheet.profileId !== profileId) return;
      sheet.loading = false;
      sheet.errorCode = normalizeFingerprintError(error).code;
      render();
    }
  }

  function toggleReferenceRun(runId) {
    const sheet = mf().referenceSheet;
    if (!sheet || sheet.saving) return;
    const selected = Array.isArray(sheet.selected) ? sheet.selected : [];
    if (selected.includes(runId)) sheet.selected = selected.filter((id) => id !== runId);
    else if (selected.length < 2) sheet.selected = [...selected, runId];
    else return;
    render();
  }

  async function saveReference() {
    const sheet = mf().referenceSheet;
    if (!sheet || sheet.saving) return;
    if (!Array.isArray(sheet.selected) || sheet.selected.length !== 2) {
      sheet.errorCode = 'invalid_reference';
      render();
      return;
    }
    const gen = generation;
    sheet.saving = true;
    sheet.errorCode = null;
    render();
    try {
      const result = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(sheet.profileId)}/reference`, {
        method: 'PUT',
        body: { baseRevision: sheet.baseRevision, runIds: sheet.selected }
      });
      if (gen !== generation) return;
      if (result?.profile) upsertProfile(result.profile);
      mf().referenceSheet = null;
      showToast(tr('fingerprints.toast.referencePinned'));
      await refreshAfterWrite();
      render();
    } catch (error) {
      if (gen !== generation) return;
      const info = normalizeFingerprintError(error);
      sheet.saving = false;
      setSheetError(sheet, info);
      if (info.code === 'stale_revision') void loadProfiles({ manual: true });
      render();
    }
  }

  async function retireReference(profileId) {
    const profile = findProfile(profileId);
    if (!profile) return;
    if (!(await confirm(tr('fingerprints.confirm.retireReference'), { danger: true }))) return;
    const gen = generation;
    try {
      const result = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(profileId)}/reference`, {
        method: 'PUT',
        body: { baseRevision: profile.configRevision, runIds: [] }
      });
      if (gen !== generation) return;
      if (result?.profile) upsertProfile(result.profile);
      showToast(tr('fingerprints.toast.referenceRetired'));
      await refreshAfterWrite();
      render();
    } catch (error) {
      showToast(fingerprintErrorMessage(normalizeFingerprintError(error)));
      if (normalizeFingerprintError(error).code === 'stale_revision') void loadProfiles({ manual: true });
    }
  }

  async function reviewHold(alertId) {
    const current = mf();
    const alert = current.alertDetail?.id === alertId
      ? current.alertDetail
      : current.alerts.find(entry => entry.id === alertId);
    if (alert?.suggestedAction !== 'review_hold' || alert.state === 'resolved') return;
    const profile = findProfile(alert.profileId);
    if (!profile) return;
    const gen = generation;
    const accepted = await confirm(tr('fingerprints.confirm.reviewHold', { host: hostOf(profile.baseUrl) }));
    if (!accepted || gen !== generation) return;
    try {
      const result = await request(`${FINGERPRINT_API}/profiles/${encodeURIComponent(profile.id)}/review-hold`, {
        method: 'POST', body: { baseRevision: profile.configRevision }
      });
      if (gen !== generation) return;
      if (result?.profile) upsertProfile(result.profile);
      showToast(tr('fingerprints.toast.holdReviewed'));
      if (current.alertDetailId === alertId) void loadAlertDetail(alertId);
      await refreshAfterWrite();
      render({ quiet: true });
    } catch (error) {
      if (gen !== generation) return;
      const info = normalizeFingerprintError(error);
      showToast(fingerprintErrorMessage(info));
      if (info.code === 'stale_revision') void loadProfiles({ manual: true });
    }
  }

  async function acknowledgeAlert(alertId) {
    const current = mf();
    const alert = current.alertDetail?.id === alertId
      ? current.alertDetail
      : current.alerts.find((entry) => entry.id === alertId);
    if (!alert) return;
    if (alert.state !== 'open') return;
    const gen = generation;
    try {
      const result = await request(`${FINGERPRINT_API}/alerts/${encodeURIComponent(alertId)}/ack`, {
        method: 'POST',
        body: { baseRevision: alert.revision }
      });
      if (gen !== generation) return;
      const acknowledged = result?.alert || { ...alert, state: 'acknowledged' };
      const next = mf();
      const index = next.alerts.findIndex((entry) => entry.id === alertId);
      if (index >= 0) next.alerts[index] = { ...next.alerts[index], ...acknowledged };
      if (next.alertDetailId === alertId) next.alertDetail = { ...next.alertDetail, ...acknowledged };
      showToast(tr('fingerprints.toast.acknowledged'));
      await refreshAfterWrite();
      render();
    } catch (error) {
      const info = normalizeFingerprintError(error);
      showToast(fingerprintErrorMessage(info));
      if (info.code === 'stale_revision') {
        void loadAlerts({ manual: true });
        if (mf().alertDetailId === alertId) void loadAlertDetail(alertId);
        void loadProfiles({ manual: true });
      }
    }
  }

  function hostOf(baseUrl) {
    try { return new URL(String(baseUrl || '')).host; } catch { return String(baseUrl || ''); }
  }

  async function handleAction(action, dataset = {}) {
    if (isMembershipPage(state)) return;
    const current = mf();
    switch (action) {
      case 'refresh-fingerprints':
        if (!pageActive && pageWanted() && isVisible()) {
          activate();
          break;
        }
        if (await refreshCapabilities()) {
          void loadOptions({ manual: true });
          void pollStatus({ manual: true });
          await Promise.all([loadProfiles({ manual: true }), loadAlerts({ manual: true })]);
          if (current.tab === 'history' || current.runDetailId) await loadRuns({ manual: true });
          if (current.runDetailId) await loadRunDetail(current.runDetailId);
        }
        render();
        break;
      case 'tab':
        if (current.runDetailId && (current.tab === 'insights' || dataset.tab === 'insights')) {
          current.runDetailId = '';
          current.runDetail = null;
          deps.syncRoute?.();
        }
        if (dataset.tab === 'insights' && current.options?.insightsVersion) {
          current.tab = 'insights';
          void loadInsights({ manual: true });
        } else {
          current.tab = ['profiles', 'history', 'alerts'].includes(dataset.tab) ? dataset.tab : 'profiles';
          clearInsights();
        }
        if (current.tab === 'history' && !current.runs.length && !current.loading.runs) void loadRuns();
        if (current.tab === 'alerts' && !current.alerts.length && !current.loading.alerts) void loadAlerts();
        render();
        break;
      case 'compare-reference': {
        const ref = dataset.referenceId || '';
        if (current.tab !== 'insights' || (ref && !current.profiles.some(p => p.referenceId === ref))) break;
        if (current.insightReferenceId === ref) break;
        current.insightReferenceId = ref;
        clearInsights();
        void loadInsights({ manual: true });
        render();
        break;
      }
      case 'new-profile':
        openCreateForm();
        break;
      case 'edit-profile':
        await openEditForm(dataset.profileId);
        break;
      case 'close-sheet':
        clearSecretInputs();
        current.form = null;
        current.runConfirm = null;
        current.scheduleSheet = null;
        current.referenceSheet = null;
        render();
        break;
      case 'run-now':
        openRunConfirm(dataset.profileId);
        break;
      case 'confirm-run':
        await submitRun();
        break;
      case 'reconcile-run':
        await reconcileRun();
        break;
      case 'open-run':
        await openRun(dataset.runId, { fromInsights: current.tab === 'insights'
          && current.insights?.items.some(item => item.recent.some(step => step.id === dataset.runId)) });
        break;
      case 'close-run':
        closeRun();
        break;
      case 'cancel-run':
        await cancelRun(dataset.runId);
        break;
      case 'load-more-runs':
        await loadRuns({ append: true });
        break;
      case 'load-more-alerts':
        await loadAlerts({ append: true });
        break;
      case 'open-alert':
        await openAlert(dataset.alertId);
        break;
      case 'close-alert':
        current.alertDetailId = '';
        current.alertDetail = null;
        deps.syncRoute?.();
        render();
        break;
      case 'review-hold':
        await reviewHold(dataset.alertId);
        break;
      case 'ack-alert':
        await acknowledgeAlert(dataset.alertId);
        break;
      case 'set-alert-state':
        current.alertFilters.state = ['open', 'acknowledged', 'resolved', ''].includes(dataset.state) ? dataset.state : 'open';
        current.alerts = [];
        current.alertsNextCursor = null;
        await loadAlerts({ manual: true });
        render();
        break;
      case 'open-schedule':
        openScheduleSheet(dataset.profileId);
        break;
      case 'save-schedule':
        await saveSchedule();
        break;
      case 'pause-schedule':
        await pauseSchedule(dataset.profileId);
        break;
      case 'delete-profile':
        await deleteProfile(dataset.profileId);
        break;
      case 'clear-credential':
        await clearCredential(dataset.profileId);
        break;
      case 'view-history':
        clearInsights();
        current.runDetailId = '';
        current.runDetail = null;
        current.tab = 'history';
        deps.syncRoute?.();
        current.runFilters = { ...current.runFilters, profileId: dataset.profileId || '', source: '', state: '', identity: '', behavior: '' };
        await loadRuns({ manual: true });
        render();
        break;
      case 'open-reference':
        await openReferenceSheet(dataset.profileId);
        break;
      case 'toggle-reference-run':
        toggleReferenceRun(dataset.runId);
        break;
      case 'save-reference':
        await saveReference();
        break;
      case 'retire-reference':
        await retireReference(dataset.profileId);
        break;
      case 'retry-profiles':
        await loadProfiles({ manual: true });
        render();
        break;
      case 'retry-runs':
        await loadRuns({ manual: true });
        render();
        break;
      case 'retry-alerts':
        await loadAlerts({ manual: true });
        render();
        break;
      case 'retry-options':
        await loadOptions({ manual: true });
        render();
        break;
      case 'retry-detail':
        if (current.runDetailId) await loadRunDetail(current.runDetailId);
        render();
        break;
      default:
        break;
    }
  }

  function onClick(event) {
    const target = event.target?.closest?.('[data-fp-action]');
    if (!target) return;
    event.preventDefault();
    const action = target.dataset.fpAction;
    const dataset = {
      profileId: target.dataset.profileId || '',
      runId: target.dataset.runId || '',
      alertId: target.dataset.alertId || '',
      interval: target.dataset.interval || '',
      state: target.dataset.state || '',
      tab: target.dataset.fpTab || target.dataset.tab || ''
    };
    if (action === 'toggle-reference-run') {
      toggleReferenceRun(dataset.runId);
      return;
    }
    void handleAction(action, dataset);
  }

  function onSubmit(event) {
    const form = event.target?.closest?.('[data-model-fingerprint-form]');
    if (!form) return;
    event.preventDefault();
    void submitForm();
  }

  function onInput(event) {
    const form = event.target?.closest?.('[data-model-fingerprint-form]');
    if (!form) return;
    const control = event.target.closest?.('[name]');
    if (!control) return;
    if (control.matches?.('[data-fingerprint-secret]')) return;
    readFormFields(control);
    if (control.name === 'baseUrl' && mf().form) {
      const preview = form.querySelector('[data-fp-preview] code');
      const paths = normalizeFingerprintOptions(mf().options).protocolPaths;
      if (preview) preview.textContent = operationPreview(control.value, mf().form.fields.protocol, paths) || '—';
    }
    if (control.name === 'requestedModel' && mf().form?.fields.expectedTouched !== true) {
      mf().form.fields.expectedModel = String(control.value ?? '');
      const expected = form.querySelector('[name="expectedModel"]');
      if (expected && expected.value !== control.value) expected.value = control.value;
    }
  }

  function setFilter(list, key, selected) {
    const current = mf();
    const runs = list === 'runs';
    const filters = runs ? current.runFilters : current.alertFilters;
    if (!Object.hasOwn(filters, key)) return;
    const value = String(selected || '');
    filters[key] = value === '__all__' ? '' : value;
    current[list] = [];
    current[list + 'NextCursor'] = null;
    if (runs) void loadRuns({ manual: true });
    else void loadAlerts({ manual: true });
    render();
  }

  function onChange(event) {
    const current = mf();
    const reference = event.target?.closest?.('[data-fp-insight-reference]');
    if (reference) {
      const value = String(reference.value || '');
      if (value) void handleAction('compare-reference', { referenceId: value === '__all__' ? '' : value });
      return;
    }
    const runFilter = event.target?.closest?.('[data-fp-run-filter]');
    if (runFilter) return setFilter('runs', runFilter.dataset.fpRunFilter, runFilter.value);
    const alertFilter = event.target?.closest?.('[data-fp-alert-filter]');
    if (alertFilter) return setFilter('alerts', alertFilter.dataset.fpAlertFilter, alertFilter.value);
    const scheduleEnable = event.target?.closest?.('[data-fp-schedule-enable]');
    if (scheduleEnable) {
      if (current.scheduleSheet) {
        current.scheduleSheet.enabling = Boolean(scheduleEnable.checked);
        render();
      }
      return;
    }
    const scheduleInterval = event.target?.closest?.('[data-fp-schedule-interval]');
    if (scheduleInterval) {
      if (current.scheduleSheet) {
        const value = Number(scheduleInterval.value);
        if (Number.isFinite(value) && value > 0) current.scheduleSheet.intervalMinutes = value;
        render();
      }
      return;
    }
    const charge = event.target?.closest?.('[data-fp-confirm-charge]');
    if (charge) {
      if (current.runConfirm) {
        current.runConfirm.chargeChecked = Boolean(charge.checked);
        const submit = root?.querySelector?.('[data-fp-run-submit]');
        if (submit) {
          const disabled = !canConfirmRun(current.runConfirm);
          submit.disabled = disabled;
          submit.toggleAttribute?.('disabled', disabled);
        }
      }
      return;
    }
    const extra = event.target?.closest?.('[data-fp-confirm-extra]');
    if (extra) {
      if (current.runConfirm) {
        current.runConfirm.extraChecked = Boolean(extra.checked);
        const submit = root?.querySelector?.('[data-fp-run-submit]');
        if (submit) {
          const disabled = !canConfirmRun(current.runConfirm);
          submit.disabled = disabled;
          submit.toggleAttribute?.('disabled', disabled);
        }
      }
      return;
    }
    const form = event.target?.closest?.('[data-model-fingerprint-form]');
    if (!form) return;
    const control = event.target.closest?.('[name]');
    if (!control) return;
    const formState = current.form;
    if (!formState || formState.saving) return;
    if (control.matches?.('[data-fingerprint-secret]')) return;
    const name = control.name;
    if (name === 'allowPrivateNetwork') return applyFormField(name, control.checked);
    if (['protocol', 'preset', 'recipeId', 'outputCap', 'credentialMode'].includes(name)) {
      return applyFormField(name, control.value);
    }
    if (name === 'name' || name === 'baseUrl' || name === 'requestedModel' || name === 'expectedModel' || name === 'acceptedAliases') {
      readFormFields(control);
      if (name === 'expectedModel') formState.fields.expectedTouched = true;
    }
  }

  function bind(element) {
    root = element;
    if (!root || typeof root.addEventListener !== 'function') return () => {};
    root.addEventListener('click', onClick);
    root.addEventListener('submit', onSubmit);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    const doc = deps.document || (typeof document !== 'undefined' ? document : null);
    if (doc && !visibilityListening) {
      doc.addEventListener?.('visibilitychange', onVisibilityChange);
      visibilityListening = true;
    }
    return () => {
      root?.removeEventListener?.('click', onClick);
      root?.removeEventListener?.('submit', onSubmit);
      root?.removeEventListener?.('input', onInput);
      root?.removeEventListener?.('change', onChange);
      if (doc && visibilityListening) {
        doc.removeEventListener?.('visibilitychange', onVisibilityChange);
        visibilityListening = false;
      }
      root = null;
    };
  }

  function applyFormField(field, value) {
    const form = mf().form;
    if (!form || form.saving) return;
    const options = normalizeFingerprintOptions(mf().options);
    clearSecretInputs();
    form.errors = {};
    form.errorCode = null;
    if (field === 'credentialMode') {
      form.credentialMode = ['keep', 'replace', 'remove'].includes(value) ? value : 'keep';
      render();
      return;
    }
    if (field === 'allowPrivateNetwork') {
      form.fields.allowPrivateNetwork = value === true;
      render();
      return;
    }
    if (field === 'outputCap') {
      form.fields.outputCap = Number(value);
    } else if (field === 'protocol') {
      form.fields.protocol = String(value || '');
      if (form.fields.preset === 'legacy' && form.fields.protocol !== 'openai_chat') {
        form.fields.preset = 'standard';
        form.fields.outputCap = options.defaultOutputCaps.standard || 128;
      }
    } else if (field === 'preset') {
      form.fields.preset = String(value || 'standard');
      if (options.defaultOutputCaps[form.fields.preset]) form.fields.outputCap = options.defaultOutputCaps[form.fields.preset];
    } else if (field === 'recipeId' || field === 'name' || field === 'baseUrl'
      || field === 'requestedModel' || field === 'expectedModel' || field === 'acceptedAliases') {
      form.fields[field] = String(value ?? '');
      if (field === 'expectedModel') form.fields.expectedTouched = true;
      if (field === 'requestedModel' && form.fields.expectedTouched !== true) {
        form.fields.expectedModel = String(value ?? '');
      }
    }
    render();
  }

  /** Native (WinUI/Swift) command bridge: dispatch by stable action name. */
  function command(action, ...args) {
    if (isMembershipPage(state)) return;
    if (action === 'set-run-filter') return setFilter('runs', args[0], args[1]);
    if (action === 'set-alert-filter') return setFilter('alerts', args[0], args[1]);
    if (action === 'set-insight-reference') {
      return handleAction('compare-reference', { referenceId: args[0] === '__all__' ? '' : args[0] });
    }
    if (action === 'set-form-field') {
      applyFormField(args[0], args[1]);
      return undefined;
    }
    if (action === 'submit-form-with-secret') {
      return submitForm(typeof args[0] === 'string' ? args[0] : '');
    }
    if (action === 'submit-form') {
      return submitForm();
    }
    if (action === 'set-run-confirm') {
      const confirmState = mf().runConfirm;
      if (!confirmState) return undefined;
      if (args[0] === 'charge') confirmState.chargeChecked = args[1] === true;
      else if (args[0] === 'extra') confirmState.extraChecked = args[1] === true;
      render();
      return undefined;
    }
    if (action === 'set-schedule-enable') {
      const sheet = mf().scheduleSheet;
      if (sheet) {
        sheet.enabling = args[0] === true;
        render();
      }
      return undefined;
    }
    if (action === 'set-schedule-interval') {
      const sheet = mf().scheduleSheet;
      const value = Number(args[0]);
      if (sheet && Number.isFinite(value) && value > 0) {
        sheet.intervalMinutes = value;
        render();
      }
      return undefined;
    }
    const payload = args[0] && typeof args[0] === 'object' ? args[0] : {};
    return handleAction(action, payload);
  }

  return {
    bind,
    sync,
    reset,
    pause,
    resume,
    command,
    refreshAll: () => handleAction('refresh-fingerprints', {}),
    openRoute,
    loadRunDetail,
    loadAlertDetail,
    state: mf,
    // Test seams
    _internals: {
      canConfirmRun,
      requestResource,
      statusIntervalMs: STATUS_INTERVAL_MS,
      fastRunPollMs: FAST_RUN_POLL_MS,
      slowRunPollMs: SLOW_RUN_POLL_MS
    }
  };
}
