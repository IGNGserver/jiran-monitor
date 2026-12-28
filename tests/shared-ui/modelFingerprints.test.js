'use strict';

// Model Fingerprint Web/shared UI contract:
//  - capability gating/deep links (settings section covered in managementPage)
//  - write-only API key: never in state, drafts, render snapshots or HTML
//  - foreground controller: capabilities-first, single-flight, stale discard,
//    background cancellation, idempotent run command with no automatic retry
//  - schedule consent bodies and alert acknowledgement revision

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {
  createFingerprintState,
  createModelFingerprintController,
  isMembershipPage,
  fingerprintExecutionIssue,
  canConfirmFingerprintRun,
  supportsFingerprints,
  validateFingerprintFields,
  buildProfileCreatePayload,
  fingerprintRunPlan,
  schedulePlanPreview,
  operationPreview,
  generateOperationId,
  referenceEligibleRuns,
  normalizeFingerprintOptions,
  profileScheduleState
} = require('../../src/shared-ui/core/modelFingerprintActions.js');
const { configureViewContext } = require('../../src/shared-ui/core/viewContext.js');
const { t, MESSAGE_KEYS, SUPPORTED_LOCALES } = require('../../src/shared-ui/core/i18n.js');
const { renderModelFingerprintSection } = require('../../src/shared-ui/views/modelFingerprints.js');
const { renderUsage, renderUsageSubnav } = require('../../src/shared-ui/views/usage.js');
const { usageTabs } = require('../../src/shared-ui/core/workspaceActions.js');

const ROOT = path.join(__dirname, '..', '..');
const APP_SOURCE = fs.readFileSync(path.join(ROOT, 'src/shared-ui/app.js'), 'utf8');

const OPTIONS = {
  version: 1,
  protocols: ['openai_chat', 'openai_responses', 'anthropic_messages'],
  protocolPaths: { openai_chat: '/chat/completions', openai_responses: '/responses', anthropic_messages: '/messages' },
  recipes: ['identity_v1', 'comparison_v1'],
  recipeRequests: { identity_v1: 1, comparison_v1: 8 },
  presets: ['standard', 'reasoning', 'legacy'],
  defaultOutputCaps: { standard: 128, reasoning: 512, legacy: 128 },
  outputCaps: [128, 512, 2048],
  intervalsMinutes: [360, 720, 1440, 10080],
  authKinds: ['api_key'],
  limits: { requestsPerHub: 96, outputUnitsPerHub: 49152, maxActiveRuns: 2 },
  execution: { state: 'ready', dispatchEnabled: true, workerReady: true, keyringReady: true },
  ready: true,
  asOf: '2026-12-22T00:00:00.000Z'
};

function profile(overrides = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Primary route',
    baseUrl: 'https://gateway.example/v1',
    protocol: 'openai_responses',
    requestedModel: 'chat-default',
    expectedModel: 'atlas-3',
    acceptedAliases: ['atlas-3-2026-10'],
    recipe: { id: 'identity_v1', preset: 'standard', outputCap: 128 },
    authKind: 'api_key',
    credentialConfigured: true,
    allowPrivateNetwork: false,
    configRevision: 2,
    evidenceRevision: 1,
    bindingRevision: 1,
    planVersion: 'plan-1',
    schedulePlans: { 360: 'plan-360', 720: 'plan-720', 1440: 'plan-1440', 10080: 'plan-10080' },
    referenceId: null,
    schedule: { enabled: false, intervalMinutes: null, nextSlotAt: null, dueAt: null, consentAt: null, blockedUntil: null, pauseReason: null, lastSkip: null },
    manualCheckReady: true,
    scheduleBlockedReason: null,
    failureStreak: 0,
    lastRunId: null,
    lastGoodAt: null,
    last: {
      runId: 'r1', at: '2026-12-21T08:55:00.000Z', outcome: 'ok', identity: 'unexpected',
      behavior: 'not_requested', observed: [{ model: 'atlas-2', count: 1 }], valid: 1, planned: 1,
      reasonCodes: ['reported_label_outside_expected_set']
    },
    lastGood: null,
    activeRunId: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    ...overrides
  };
}

const ALERT = {
  id: '22222222-2222-4222-8222-222222222222',
  profileId: '11111111-1111-4111-8111-111111111111',
  profileName: 'Primary route',
  family: 'identity',
  cause: 'unexpected_identity',
  state: 'open',
  severity: 'warning',
  revision: 4,
  occurrences: 1,
  firstSeen: '2026-12-21T09:00:00.000Z',
  lastSeen: '2026-12-21T09:00:00.000Z',
  firstRunId: 'r1',
  lastRunId: 'r1',
  runIds: ['r1'],
  acknowledgedAt: null,
  resolvedAt: null,
  resolution: null,
  summary: { reasonCodes: ['reported_label_outside_expected_set'], planned: 1, valid: 1 },
  suggestedAction: 'review_alias'
};

const flush = async (ticks = 6) => {
  for (let i = 0; i < ticks; i++) await new Promise((resolve) => setImmediate(resolve));
};

async function waitFor(check, { attempts = 80 } = {}) {
  for (let i = 0; i < attempts; i++) {
    if (check()) return true;
    await new Promise((resolve) => setImmediate(resolve));
  }
  return Boolean(check());
}

test('pure helpers: capability gate, validation, payloads, plans, ids and eligibility', () => {
  assert.equal(supportsFingerprints({ hubModelFingerprints: true, modelFingerprintVersion: 1 }), true);
  assert.equal(supportsFingerprints({ hubModelFingerprints: true }), false);
  assert.equal(supportsFingerprints({ hubModelFingerprints: true, modelFingerprintVersion: 2 }), false);
  assert.equal(supportsFingerprints(null), false);

  const fields = {
    name: 'Primary route', protocol: 'openai_chat', baseUrl: 'https://gateway.example/v1',
    requestedModel: 'chat-default', expectedModel: 'atlas-3', acceptedAliases: 'atlas-3-2026-10, atlas-3-2026-11',
    allowPrivateNetwork: false, recipeId: 'identity_v1', preset: 'standard', outputCap: 128
  };
  assert.deepEqual(validateFingerprintFields(fields, OPTIONS, { mode: 'create', apiKey: 'sk-test-key' }), { ok: true, errors: {} });
  assert.equal(validateFingerprintFields(fields, OPTIONS, { mode: 'create', apiKey: '' }).errors.apiKey, 'api_key_required');
  assert.equal(validateFingerprintFields({ ...fields, baseUrl: 'http://gateway.example/v1' }, OPTIONS, { mode: 'create', apiKey: 'k' }).errors.baseUrl, 'private_network_required');
  assert.equal(validateFingerprintFields({ ...fields, baseUrl: 'http://127.0.0.1:8080/v1', allowPrivateNetwork: true }, OPTIONS, { mode: 'create', apiKey: 'k' }).ok, true);
  // Operator allowlists authorize private/HTTP bases without the per-profile opt-in.
  const allowlistedOptions = { ...OPTIONS, destinations: { ...OPTIONS.destinations, lanAllowlistConfigured: true } };
  assert.equal(validateFingerprintFields({ ...fields, baseUrl: 'http://127.0.0.1:8080/v1', allowPrivateNetwork: false }, allowlistedOptions, { mode: 'create', apiKey: 'k' }).ok, true);
  assert.equal(validateFingerprintFields({ ...fields, baseUrl: 'http://10.0.0.5/v1', allowPrivateNetwork: false }, allowlistedOptions, { mode: 'create', apiKey: 'k' }).ok, true);
  assert.equal(validateFingerprintFields({ ...fields, baseUrl: 'http://127.0.0.1:8080/v1', allowPrivateNetwork: false }, OPTIONS, { mode: 'create', apiKey: 'k' }).errors.baseUrl, 'private_network_required');
  assert.equal(validateFingerprintFields({ ...fields, baseUrl: 'https://gateway.example/v1/chat/completions' }, OPTIONS, { mode: 'create', apiKey: 'k' }).errors.baseUrl, 'base_url_includes_path');
  assert.equal(validateFingerprintFields({ ...fields, baseUrl: 'https://u:p@gateway.example/v1' }, OPTIONS, { mode: 'create', apiKey: 'k' }).errors.baseUrl, 'base_url_invalid');
  assert.equal(validateFingerprintFields({ ...fields, protocol: 'anthropic_messages', preset: 'legacy' }, OPTIONS, { mode: 'create', apiKey: 'k' }).errors.preset, 'legacy_protocol');
  assert.equal(validateFingerprintFields({ ...fields, acceptedAliases: 'a,b,c,d,e,f,g,h,i,j,k' }, OPTIONS, { mode: 'create', apiKey: 'k' }).errors.acceptedAliases, 'aliases_limit');
  assert.equal(validateFingerprintFields({ ...fields, acceptedAliases: 'a,a' }, OPTIONS, { mode: 'create', apiKey: 'k' }).errors.acceptedAliases, 'aliases_duplicate');
  assert.equal(validateFingerprintFields({ ...fields, outputCap: 999 }, OPTIONS, { mode: 'create', apiKey: 'k' }).errors.outputCap, 'cap_invalid');
  assert.equal(validateFingerprintFields({ ...fields, expectedModel: '' }, OPTIONS, { mode: 'create', apiKey: 'k' }).errors.expectedModel, 'expected_model_invalid');
  assert.equal(validateFingerprintFields(fields, OPTIONS, { mode: 'create', apiKey: 'sk test' }).errors.apiKey, 'api_key_invalid');
  assert.equal(validateFingerprintFields(fields, OPTIONS, {
    mode: 'edit', credentialMode: 'keep', credentialConfigured: true, apiKey: '', original: profile({ protocol: 'openai_chat' })
  }).ok, true);
  assert.equal(validateFingerprintFields({ ...fields, baseUrl: 'https://other.example/v1' }, OPTIONS, {
    mode: 'edit', credentialMode: 'keep', credentialConfigured: true, apiKey: '', original: profile()
  }).errors.credentialMode, 'credential_required');

  const payload = buildProfileCreatePayload(fields, 'sk-test-key', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', OPTIONS);
  assert.equal(payload.profileId, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  assert.deepEqual(payload.acceptedAliases, ['atlas-3-2026-10', 'atlas-3-2026-11']);
  assert.deepEqual(payload.credential, { kind: 'api_key', apiKey: 'sk-test-key' });
  assert.deepEqual(payload.recipe, { id: 'identity_v1', preset: 'standard', outputCap: 128 });

  assert.deepEqual(fingerprintRunPlan(profile(), OPTIONS), { recipeId: 'identity_v1', preset: 'standard', outputCap: 128, requests: 1, outputUnits: 128 });
  const comparison = fingerprintRunPlan(profile({ recipe: { id: 'comparison_v1', preset: 'reasoning', outputCap: 512 } }), OPTIONS);
  assert.deepEqual([comparison.requests, comparison.outputUnits], [8, 4096]);
  const daily = schedulePlanPreview(profile({ recipe: { id: 'comparison_v1', preset: 'reasoning', outputCap: 512 } }), 360, OPTIONS);
  assert.equal(daily.planVersion, 'plan-360');
  assert.equal(daily.requestsPerDay, 32);
  assert.equal(daily.outputUnitsPerDay, 16384);
  assert.equal(operationPreview('https://gateway.example/v1/', 'openai_responses', OPTIONS.protocolPaths), 'https://gateway.example/v1/responses');
  const opId = generateOperationId();
  assert.match(opId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(opId, opId.toLowerCase());
  assert.equal(profileScheduleState(profile({ schedule: { enabled: true, nextSlotAt: '2026-12-23T00:00:00.000Z' } })).key, 'enabled');
  assert.equal(profileScheduleState(profile({ scheduleBlockedReason: 'missing_credential' })).key, 'blocked');
  assert.equal(profileScheduleState(profile({ schedule: { enabled: false, pauseReason: 'operator' } })).key, 'paused');
  assert.equal(referenceEligibleRuns([
    { id: 'a', source: 'manual', state: 'completed', outcome: 'ok', recipe: { id: 'comparison_v1' }, identity: 'expected', valid: 8, planned: 8, eligible: true },
    { id: 'b', source: 'scheduled', state: 'completed', outcome: 'ok', recipe: { id: 'comparison_v1' }, identity: 'expected', valid: 8, planned: 8 },
    { id: 'c', source: 'manual', state: 'completed', outcome: 'partial', recipe: { id: 'comparison_v1' }, identity: 'expected', valid: 7, planned: 8 }
  ]).map((run) => run.id).join(','), 'a');
  const candidate = {
    source: 'manual', state: 'completed', outcome: 'ok', recipe: { id: 'comparison_v1' },
    identity: 'expected', valid: 8, planned: 8, eligible: true, planVersion: 'plan-1', evidenceRevision: 1
  };
  assert.deepEqual(referenceEligibleRuns([
    candidate, { ...candidate, eligible: false }, { ...candidate, eligible: undefined },
    { ...candidate, evidenceRevision: 2 }, { ...candidate, planVersion: 'old' }, { ...candidate, referenceId: 'old' }
  ], profile()), [candidate]);
  assert.deepEqual(normalizeFingerprintOptions(null).protocols, ['openai_chat', 'openai_responses', 'anthropic_messages']);
});

test('every backend fingerprint error code is localized in every locale; unknown codes stay generic', () => {
  const codes = [
    'invalid_revision', 'invalid_fields', 'invalid_operation', 'invalid_recipe', 'invalid_credential',
    'invalid_endpoint', 'invalid_profile', 'invalid_name', 'invalid_model', 'invalid_aliases',
    'invalid_reference', 'unsupported_auth', 'credential_in_profile', 'payload_too_large',
    'unsupported_encoding', 'secure_hub_required', 'owner_auth_required', 'query_credential_forbidden',
    'rate_limited', 'worker_paused', 'keyring_unavailable', 'binding_unavailable', 'queue_full',
    'storage_unavailable', 'fingerprint_unavailable', 'profile_limit', 'schedule_limit', 'hold_missing',
    'invalid_cursor', 'invalid_query', 'invalid_date', 'duplicate_query', 'json_required',
    'invalid_body', 'not_found', 'profile_missing'
  ];
  for (const locale of SUPPORTED_LOCALES) {
    for (const code of codes) {
      const key = `fingerprints.error.${code}`;
      assert.ok(MESSAGE_KEYS[locale].includes(key), `${locale} missing ${key}`);
      const text = t(locale, key);
      assert.notEqual(text, key, `${locale} ${key} must be translated`);
      assert.ok(text.length > 0);
    }
  }
  assert.equal(t('en', 'fingerprints.error.generic'), 'The Hub could not complete this request.');
});

test('secret input is excluded from drafts, render snapshots and HTML', () => {
  const snapshotSource = APP_SOURCE.slice(
    APP_SOURCE.indexOf('function formFieldSnapshot('),
    APP_SOURCE.indexOf('function rememberFormDraft(')
  );
  const form = { querySelectorAll: () => [
    { name: 'name', value: 'Primary route', matches: () => false, closest: (selector) => (selector.includes('fingerprint') ? {} : null) },
    { name: 'apiKey', value: 'sk-super-secret', matches: (selector) => selector === '[data-fingerprint-secret]', closest: () => null },
    { name: 'apiKey', value: 'sk-super-secret', matches: () => false, closest: () => ({}) }
  ] };
  const context = {};
  vm.createContext(context);
  vm.runInContext(`${snapshotSource}\nthis.formFieldSnapshot = formFieldSnapshot;`, context);
  assert.equal(JSON.stringify(context.formFieldSnapshot(form)), '{}');

  const transientSource = APP_SOURCE.slice(
    APP_SOURCE.indexOf('function hasOpenTransientInteraction('),
    APP_SOURCE.indexOf('function renderDeferred(')
  );
  const transientContext = {
    state: { searchComposing: false, formDrafts: new Map(), hubSecretDraft: '', modelFingerprints: { form: {} } },
    els: {
      app: { hasAttribute: () => false },
      content: {
        querySelector: (selector) => (selector.includes('[data-model-fingerprint-form]') ? {} : null)
      }
    },
    document: { activeElement: null }
  };
  vm.createContext(transientContext);
  vm.runInContext(`${transientSource}\nthis.hasOpenTransientInteraction = hasOpenTransientInteraction;`, transientContext);
  assert.equal(transientContext.hasOpenTransientInteraction(), true);
  transientContext.state.modelFingerprints.form = null;
  assert.equal(transientContext.hasOpenTransientInteraction(), false, 'an abandoned form must not block the next section');
  transientContext.state.modelFingerprints.runConfirm = {};
  assert.equal(transientContext.hasOpenTransientInteraction(), true, 'keep a pending cost confirmation stable');
  assert.match(APP_SOURCE, /rememberFormDraft[\s\S]{0,200}data-model-fingerprint-form/);
  assert.match(APP_SOURCE, /isKnownManagementSection\(params\.get\('section'\)\)/);
});

test('old fingerprint links and new Usage links resolve to one destination per presentation', () => {
  const route = APP_SOURCE.slice(APP_SOURCE.indexOf('function routeFromLocation()'), APP_SOURCE.indexOf('function viewFromLocation()'));
  const resolve = (path, query, fingerprintsInUsage) => vm.runInNewContext(route + '\nrouteFromLocation()', {
    readRoute: () => ({ path, params: new URLSearchParams(query) }),
    LEGACY_ROUTE_ALIASES: {}, VIEW_PATHS: { settings: '/settings', usage: '/usage' },
    presentation: () => ({ fingerprintsInUsage }), usageTabs,
    isKnownManagementSection: section => section === 'model-fingerprints'
  });
  const saved = 'section=model-fingerprints&run=a1b2';
  for (const nav of [resolve('/settings', saved, true), resolve('/usage', 'tab=fingerprints&run=a1b2', true)]) {
    assert.equal(nav.view, 'usage');
    assert.equal(nav.usageTab, 'fingerprints');
    assert.equal(nav.managementSection, undefined);
    assert.equal(nav.fingerprintRunId, 'a1b2');
  }
  assert.equal(resolve('/settings', saved, false).managementSection, 'model-fingerprints');
  assert.equal(resolve('/usage', 'tab=fingerprints', false).usageTab, undefined);
});

test('Mac fingerprint startup opens membership except for a specific API run or alert', () => {
  const initialize = APP_SOURCE.slice(APP_SOURCE.indexOf('const state = {'), APP_SOURCE.indexOf('const EMPTY_STATS_MODEL'));
  for (const link of [{}, { fingerprintRunId: 'a1b2' }, { fingerprintAlertId: 'c3d4' }]) {
    const state = vm.runInNewContext(initialize + '\nstate', {
      initialRoute: { view: 'usage', usageTab: 'fingerprints', ...link }, storedPrefs: {},
      presentation: () => ({ fingerprintsInUsage: true }), readFlag: () => '', createFingerprintState
    });
    state.modelEvidenceAvailable = true;
    state.desktopSettings = { hubMode: 'client' };
    assert.equal(isMembershipPage(state), !link.fingerprintRunId && !link.fingerprintAlertId);
  }
});

test('boot seeds routes before view context setup and a saved section cannot override a deep link', async () => {
  const initialize = APP_SOURCE.slice(APP_SOURCE.indexOf('const state = {'), APP_SOURCE.indexOf('const EMPTY_STATS_MODEL'));
  const mergePrefs = APP_SOURCE.slice(APP_SOURCE.indexOf('const loadedPrefs = await loadPrefs()'), APP_SOURCE.indexOf('const loadedSecret = await loadSecret()'));
  for (const section of ['', 'model-fingerprints']) {
    const prefs = await vm.runInNewContext(`(async () => {
      ${initialize}
      ${mergePrefs}
      return state.prefs;
    })()`, {
      initialRoute: { view: 'settings', managementSection: section },
      storedPrefs: {},
      presentation: () => ({}),
      usageTabs,
      readFlag: () => '',
      createFingerprintState,
      loadPrefs: async () => ({ view: 'devices', managementSection: 'accounts', currency: 'CNY' })
    });
    assert.equal(prefs.view, 'settings');
    assert.equal(prefs.managementSection, section || 'accounts');
    assert.equal(prefs.currency, 'CNY');
  }
});

test('renderer shows lists, form preview, confirm and schedules without ever serializing an API key', () => {
  const state = {
    locale: 'en',
    prefs: { settings: {} },
    modelFingerprints: {
      ...createFingerprintState(),
      options: normalizeFingerprintOptions(OPTIONS),
      profiles: [profile()],
      alerts: [ALERT],
      status: { revision: '7', unacknowledgedCount: 1, highestSeverity: 'warning' },
      tab: 'profiles',
      lastUpdatedAt: Date.parse('2026-12-22T00:00:00.000Z')
    }
  };
  configureViewContext({
    state,
    tr: (key, params) => t('en', key, params),
    escapeHtml: (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'),
    routeUrl: (view, params) => `/${view}?${new URLSearchParams(params).toString()}`
  });
  let html = renderModelFingerprintSection();
  assert.match(html, /Primary route/);
  assert.match(html, /Requested/);
  assert.match(html, /Expected/);
  assert.match(html, /Reported/);
  assert.match(html, /atlas-2/);
  assert.match(html, /Unexpected reported name/);
  assert.match(html, /data-fp-action="run-now"/);
  assert.match(html, /data-fp-action="view-history"/);
  assert.match(html, /1 needs attention/);
  assert.match(html, /New profile/);

  state.modelFingerprints.form = {
    mode: 'create', profileId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', credentialMode: 'replace',
    fields: {
      name: 'New route', protocol: 'openai_responses', baseUrl: 'https://gateway.example/v1',
      requestedModel: 'chat-default', expectedModel: 'atlas-3', acceptedAliases: '',
      allowPrivateNetwork: false, recipeId: 'comparison_v1', preset: 'reasoning', outputCap: 512
    },
    errors: { baseUrl: 'private_network_required' }, errorCode: 'invalid_body', saving: false
  };
  html = renderModelFingerprintSection();
  assert.match(html, /Saving makes no requests\./);
  assert.match(html, /data-model-fingerprint-form/);
  assert.match(html, /https:\/\/gateway\.example\/v1\/responses/);
  assert.match(html, /8 request\(s\) per run · up to 4096 output units/);
  assert.match(html, /Allow private or non-HTTPS destinations/);
  assert.match(html, /type="password"[^>]*data-fingerprint-secret/);
  assert.doesNotMatch(html, /value="sk-/, 'API key value must never be rendered');
  assert.match(html, /Opt in to private\/non-HTTPS destinations/);
  assert.match(html, /The submitted fields are invalid\./);
  state.modelFingerprints.form.errorCode = 'mystery_backend_code';
  const unknownErrorHtml = renderModelFingerprintSection();
  assert.match(unknownErrorHtml, /The Hub could not complete this request\./);
  assert.doesNotMatch(unknownErrorHtml, /fingerprints\.error\.mystery_backend_code/);
  state.modelFingerprints.form.errorCode = 'invalid_body';
  assert.match(html, /Send chat-default\. Expect atlas-3\./);

  state.modelFingerprints.form = null;
  state.modelFingerprints.runConfirm = {
    profileId: profile().id, profileName: 'Primary route', host: 'gateway.example', expectedModel: 'atlas-3',
    plan: { recipeId: 'comparison_v1', preset: 'reasoning', outputCap: 512, requests: 8, outputUnits: 4096 },
    changed: true, extraReview: true, chargeChecked: false, extraChecked: false, submitting: false, errorCode: null
  };
  html = renderModelFingerprintSection();
  assert.match(html, /8 request\(s\) · up to 4096 output units · may incur charges/);
  assert.match(html, /Review it carefully before paying/);
  assert.match(html, /data-fp-confirm-charge/);
  assert.match(html, /data-fp-confirm-extra/);
  assert.match(html, /data-fp-run-submit disabled/);

  state.modelFingerprints.runConfirm = null;
  state.modelFingerprints.scheduleSheet = {
    profileId: profile().id, enabling: true, currentEnabled: false, intervalMinutes: 360, saving: false, errorCode: null
  };
  html = renderModelFingerprintSection();
  assert.match(html, /The Hub keeps running when this app is closed\./);
  assert.match(html, /in-app inbox/);
  assert.match(html, /up to 96 requests and 49152 output units/);
  assert.match(html, /plan-360/);
  assert.match(html, /Dec \d+, 2026/);
  assert.match(html, /UTC/);

  state.modelFingerprints.scheduleSheet = null;
  state.modelFingerprints.tab = 'alerts';
  state.modelFingerprints.alertDetailId = '';
  html = renderModelFingerprintSection();
  assert.match(html, /Needs attention/);
  assert.match(html, /Acknowledged/);
  assert.match(html, /Resolved/);
  assert.match(html, /unexpected_identity/);
  assert.match(html, /data-fp-action="ack-alert"/);
  assert.match(html, /no external notifications/i);
  state.modelFingerprints.alertDetailId = ALERT.id;
  state.modelFingerprints.alertDetail = { ...ALERT, suggestedAction: 'review_hold' };
  assert.match(renderModelFingerprintSection(), /data-fp-action="review-hold"/);
  state.modelFingerprints.alertDetail.state = 'resolved';
  assert.doesNotMatch(renderModelFingerprintSection(), /data-fp-action="review-hold"/);

  state.modelFingerprints.tab = 'history';
  state.modelFingerprints.runDetailId = '33333333-3333-4333-8333-333333333333';
  state.modelFingerprints.runDetail = {
    run: {
      id: '33333333-3333-4333-8333-333333333333', profileId: profile().id, state: 'completed', source: 'manual',
      outcome: 'ok', identity: 'unexpected', behavior: 'not_requested', planned: 1, sent: 1, valid: 1,
      observed: [{ model: 'atlas-2', count: 1 }], reasonCodes: ['reported_label_outside_expected_set'],
      requestedModel: 'chat-default', expectedModel: 'atlas-3', acceptedAliases: [],
      protocol: 'openai_responses', recipe: { id: 'identity_v1', preset: 'standard', outputCap: 128 },
      configRevision: 2, evidenceRevision: 1, bindingRevision: 1, planVersion: 'plan-1', host: 'gateway.example',
      queuedAt: '2026-12-22T00:00:00.000Z', startedAt: '2026-12-22T00:00:01.000Z', finishedAt: '2026-12-22T00:00:02.000Z',
      costBounds: { requests: 1, maxOutputUnits: 128 }, usage: { input: null, output: 12, reasoning: null },
      referenceId: null, changed: null, comparable: null
    },
    samples: [{ ordinal: 0, taskId: 'identity', state: 'completed', model: 'atlas-2', choice: null, finishReason: 'stop', outcome: 'ok', errorCode: null, inputUnits: 8, outputUnits: 2, reasoningUnits: null, elapsedMs: 120, sentAt: '2026-12-22T00:00:01.000Z' }],
    samplesExpired: true, asOf: '2026-12-22T00:00:02.000Z'
  };
  html = renderModelFingerprintSection();
  assert.match(html, /Run detail/);
  assert.match(html, /Stable link to this run/);
  assert.match(html, /\/settings\?section=model-fingerprints&amp;run=33333333-3333-4333-8333-333333333333/);
  assert.match(html, /Detailed samples for this run have expired/);
  assert.match(html, /atlas-2/);
  assert.match(html, /reported_label_outside_expected_set/);
});

function controllerFixture({ request, document: doc, timers, profileOverrides = {}, confirm = async () => true } = {}) {
  const state = {
    locale: 'en',
    secret: '',
    prefs: { view: 'settings', managementSection: 'model-fingerprints' },
    authorization: { authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } },
    modelFingerprints: createFingerprintState()
  };
  const renders = [];
  const toasts = [];
  const requests = [];
  const controller = createModelFingerprintController({
    state,
    render: (options) => renders.push(options || {}),
    showToast: (message) => toasts.push(message),
    confirm,
    timers,
    request: async (path, options = {}) => {
      requests.push({ path, method: options.method || 'GET', body: options.body, signal: options.signal });
      return request(path, options, requests);
    },
    document: doc
  });
  return { state, controller, renders, toasts, requests, profiles: [profile(profileOverrides)] };
}

test('Usage keeps the fifth tab visible without a grant and never paints stale profiles', () => {
  const state = {
    prefs: { view: 'usage', usageTab: 'fingerprints' },
    desktopSettings: { hubMode: 'client' },
    presentation: { fingerprintsInUsage: true },
    modelFingerprints: { ...createFingerprintState(), profiles: [profile()] },
    authorization: { authenticated: true, capabilities: {} }
  };
  for (const locale of SUPPORTED_LOCALES) {
    configureViewContext({ state, tr: (key, params) => t(locale, key, params), escapeHtml: String });
    state.managementStatus = 'ready';
    const html = renderUsage();
    assert.ok(html.includes(t(locale, 'usage.tabs.fingerprints')));
    assert.ok(html.includes(t(locale, 'fingerprints.unavailable')));
    assert.match(html, /aria-labelledby="usage-tab-fingerprints"/);
    assert.match(html, /data-retry-management/);
    assert.doesNotMatch(html, /Primary route|usage-metric-strip|data-fp-action|data-analysis-toggle/);
    state.managementStatus = 'loading';
    assert.doesNotMatch(renderUsage(), /data-retry-management/);
    state.managementStatus = 'failed';
    assert.ok(renderUsage().includes(t(locale, 'management.failed')));
    state.desktopSettings.hubMode = 'local';
    assert.ok(renderUsage().includes(t(locale, 'fingerprints.connectHub')));
    state.desktopSettings.hubMode = 'client';
  }
  state.presentation = {};
  assert.doesNotMatch(renderUsageSubnav(), /data-usage-tab="fingerprints"/);
});

test('the fingerprint controller follows its one visible destination and clears editors on exit', async () => {
  const ctx = controllerFixture({ request: async path => {
    if (path === '/api/capabilities') return ctx.state.authorization;
    if (path.endsWith('/options')) return OPTIONS;
    return { items: [profile()] };
  } });
  const { state, controller, requests } = ctx;
  try {
    state.presentation = { fingerprintsInUsage: true };
    controller.sync();
    state.prefs = { view: 'usage', usageTab: 'fingerprints' };
    state.authorization.authenticated = false;
    controller.sync();
    assert.deepEqual(requests, []);
    state.authorization.authenticated = true;
    controller.sync();
    await waitFor(() => state.modelFingerprints.profiles.length === 1);
    await controller.command('new-profile');
    assert.ok(state.modelFingerprints.form);
    state.modelEvidenceAvailable = true;
    state.desktopSettings = { hubMode: 'client' };
    state.fingerprintSource = 'membership';
    controller.sync();
    assert.equal(state.modelFingerprints.active, false);
    assert.equal(state.modelFingerprints.form, null);
    const reads = requests.length;
    await controller.command('refresh-fingerprints');
    assert.equal(requests.length, reads);
    state.fingerprintSource = 'api';
    controller.sync();
    assert.equal(state.modelFingerprints.active, true);
    state.prefs.usageTab = 'sessions';
    controller.sync();
    assert.equal(state.modelFingerprints.active, false);
    assert.equal(state.modelFingerprints.form, null);
    assert.ok(requests.every(entry => entry.method === 'GET'));
  } finally {
    controller.reset();
  }
});

test('a revoked Hub grant clears profile data and pending consent without issuing a run', async () => {
  let granted = true;
  const ctx = controllerFixture({ request: async path => {
    if (path === '/api/capabilities') return granted
      ? { authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } }
      : { authenticated: false };
    if (path.endsWith('/options')) return OPTIONS;
    if (path.includes('/profiles?')) return { items: [profile()] };
    return { items: [] };
  } });
  try {
    ctx.controller.sync();
    await waitFor(() => ctx.state.modelFingerprints.profiles.length === 1);
    await ctx.controller.command('run-now', { profileId: profile().id });
    assert.ok(ctx.state.modelFingerprints.runConfirm);
    granted = false;
    await ctx.controller.refreshAll();
    const next = ctx.state.modelFingerprints;
    assert.equal(next.active, false);
    assert.equal(next.runConfirm, null);
    assert.deepEqual(next.profiles, []);
    assert.equal(ctx.requests.every(entry => entry.method === 'GET'), true);
  } finally {
    ctx.controller.reset();
  }
});

test('controller fetches capabilities first, uses single-flight and discards stale replies after reset', async () => {
  let releaseProfiles;
  const profilesDeferred = new Promise((resolve) => { releaseProfiles = resolve; });
  const profile = { ...providerProfile() };
  let blockProfiles = false;
  const ctx = controllerFixture({
    request: async (path) => {
      if (path === '/api/capabilities') return { authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } };
      if (path.endsWith('/options')) return OPTIONS;
      if (path.includes('/status')) return { revision: '1', unacknowledgedCount: 0, highestSeverity: null, activeRunCount: 0, ready: true };
      if (path.endsWith('/profiles?limit=100')) return blockProfiles ? profilesDeferred : { items: [profile] };
      if (path.includes('/alerts')) return { items: [] };
      if (path.includes('/runs')) return { items: [] };
      return {};
    }
  });
  try {
    ctx.controller.sync();
    ctx.controller.sync();
    await waitFor(() => ctx.state.modelFingerprints.profiles.length === 1);
    const capabilityCalls = ctx.requests.filter((entry) => entry.path === '/api/capabilities');
    assert.equal(capabilityCalls.length, 1, 'activation fetches capabilities once');
    const paths = ctx.requests.map((entry) => entry.path);
    assert.equal(paths[0], '/api/capabilities');
    assert.ok(paths.some((path) => path.endsWith('/options')));
    assert.ok(paths.some((path) => path.includes('/status')));
    assert.ok(paths.some((path) => path.endsWith('/profiles?limit=100')));
    assert.ok(ctx.renders.some((options) => options.quiet === true), 'data-driven updates use quiet renders');
    assert.equal(ctx.state.modelFingerprints.active, true);

    // A stale profile reply after reset must be discarded.
    ctx.controller.reset();
    blockProfiles = true;
    ctx.state.prefs.view = 'settings';
    ctx.state.prefs.managementSection = 'model-fingerprints';
    ctx.controller.sync();
    await waitFor(() => ctx.requests.some((entry) => entry.path.endsWith('/profiles?limit=100') && entry.signal));
    ctx.controller.reset();
    releaseProfiles({ items: [profile] });
    await flush();
    assert.deepEqual(ctx.state.modelFingerprints.profiles, []);
    assert.equal(ctx.state.modelFingerprints.active, false);
  } finally {
    ctx.controller.reset();
  }
});

function providerProfile(overrides = {}) {
  return profile(overrides);
}

test('late status does not reload the same lists, and polling still catches a newer revision', async () => {
  let poll;
  let revision = '1';
  let delayed = Promise.withResolvers();
  const ctx = controllerFixture({
    timers: { setTimeout(fn) { poll = fn; return 1; }, clearTimeout() { poll = null; } },
    request: async path => {
      if (path === '/api/capabilities') return ctx.state.authorization;
      if (path.endsWith('/options')) return OPTIONS;
      if (path.includes('/status')) return delayed ? delayed.promise : { revision, unchanged: path.endsWith('since=' + revision) };
      return { items: [], revision };
    }
  });
  const lists = () => ['profiles', 'alerts', 'runs'].map(name => ctx.requests.filter(r => r.path.includes('/' + name + '?')).length);
  try {
    ctx.state.modelFingerprints.tab = 'history';
    ctx.controller.sync();
    await flush();
    assert.deepEqual(lists(), [1, 1, 1], 'a slow status check does not block the lists');
    delayed.resolve({ revision });
    await flush();
    assert.deepEqual(lists(), [1, 1, 1]);
    revision = '2';
    delayed = Promise.withResolvers();
    const refresh = ctx.controller.refreshAll();
    await flush();
    delayed.resolve({ revision });
    await refresh;
    await flush();
    assert.deepEqual(lists(), [2, 2, 2]);
    delayed = null;
    poll();
    await flush();
    assert.ok(ctx.requests.at(-1).path.endsWith('/status?since=2'));
    assert.deepEqual(lists(), [2, 2, 2]);
    revision = '3';
    poll();
    await flush();
    assert.deepEqual(lists(), [3, 3, 3]);
    assert.ok(ctx.requests.every(entry => entry.method === 'GET'));
  } finally {
    ctx.controller.reset();
  }
});

test('simultaneous refresh commands share a read without deferring user actions', async () => {
  const ctx = controllerFixture({ request: async path => {
    if (path === '/api/capabilities') return ctx.state.authorization;
    if (path.endsWith('/options')) return OPTIONS;
    if (path.includes('/status')) return { revision: '1' };
    return { items: [], revision: '1' };
  } });
  try {
    ctx.controller.sync();
    await flush();
    const initial = ctx.requests.map(r => r.path.split('?')[0]);
    const paints = ctx.renders.length;
    await Promise.all(Array.from({ length: 4 }, () => ctx.controller.refreshAll()));
    await flush();
    assert.deepEqual(ctx.requests.slice(initial.length).map(r => r.path.split('?')[0]).sort(), initial.sort());
    assert.ok(ctx.renders.length - paints <= 4, 'loading and settling in the same turn share quiet renders');
    const before = ctx.renders.length;
    void ctx.controller.command('tab', { tab: 'history' });
    assert.equal(ctx.renders.length, before + 1);
    assert.deepEqual(ctx.renders.at(-1), {}, 'tab selection paints immediately');
  } finally {
    ctx.controller.reset();
  }
});

test('a poll repairs only stale lists, including empty results and legacy Hubs without list revisions', async () => {
  let poll;
  let revision = '2';
  const ctx = controllerFixture({
    timers: { setTimeout(fn) { poll = fn; return 1; }, clearTimeout() { poll = null; } },
    request: async path => {
      if (path === '/api/capabilities') return ctx.state.authorization;
      if (path.endsWith('/options')) return OPTIONS;
      if (path.includes('/status')) return { revision, unchanged: path.endsWith('since=' + revision) };
      if (path.includes('/profiles?')) return { revision: '3', items: [] };
      if (path.includes('/alerts?')) return { items: [] };
      return { revision: revision === '2' ? '1' : revision, items: [] };
    }
  });
  try {
    ctx.state.modelFingerprints.tab = 'history';
    ctx.controller.sync();
    await flush();
    const since = () => ctx.requests.splice(0).map(r => r.path.split('/').pop().split('?')[0]);
    since();
    poll();
    await flush();
    assert.deepEqual(since(), ['status', 'runs'], 'an unchanged status can still be ahead of the history page');
    revision = '3';
    poll();
    await flush();
    assert.deepEqual(since(), ['status', 'alerts', 'runs'], 'a page already at revision 3 needs no second download');
    await ctx.controller.command('tab', { tab: 'alerts' });
    await ctx.controller.command('tab', { tab: 'history' });
    assert.deepEqual(since(), [], 'empty pages are valid cached results');
    const renders = ctx.renders.length;
    poll();
    await flush();
    assert.deepEqual(since(), ['status']);
    assert.equal(ctx.renders.length, renders, 'no paint for an unchanged poll');
  } finally {
    ctx.controller.reset();
  }
});

test('suspending a pending acknowledgement keeps the write and refreshes only on resume', async () => {
  const ack = Promise.withResolvers();
  const ctx = controllerFixture({ request: async path => {
    if (path === '/api/capabilities') return ctx.state.authorization;
    if (path.endsWith('/ack')) return ack.promise;
    if (path.includes('/alerts?')) return { items: [ALERT] };
    return { items: [] };
  } });
  try {
    ctx.controller.sync();
    await flush();
    const pending = ctx.controller.command('ack-alert', { alertId: ALERT.id });
    ctx.controller.pause();
    const before = ctx.requests.length;
    ack.resolve({ alert: { ...ALERT, state: 'acknowledged' } });
    await pending;
    assert.equal(ctx.state.modelFingerprints.alerts[0].state, 'acknowledged');
    assert.equal(ctx.requests.length, before);
    ctx.controller.resume();
    await flush();
    assert.equal(ctx.requests[before].path, '/api/capabilities');
    assert.equal(ctx.requests.filter(r => r.method === 'POST').length, 1);
  } finally {
    ctx.controller.reset();
  }
});

for (const list of ['runs', 'alerts']) {
  test(list + ' discard superseded pages, failures and repeated native filter events', async () => {
    const pending = [];
    const ctx = controllerFixture({ request: async path => {
      if (path === '/api/capabilities') return ctx.state.authorization;
      if (path.includes('/' + list + '?')) {
        const reply = Promise.withResolvers();
        pending.push(reply);
        return reply.promise;
      }
      return { items: [] };
    } });
    const mf = ctx.state.modelFingerprints;
    const filter = list === 'runs' ? 'set-run-filter' : 'set-alert-filter';
    try {
      mf.tab = list === 'runs' ? 'history' : 'alerts';
      ctx.controller.sync();
      await flush();
      pending[0].resolve({ items: [{ id: 'first' }], nextCursor: 'next' });
      await flush();
      const more = ctx.controller.command('load-more-' + list);
      assert.match(ctx.requests.at(-1).path, /cursor=next/);
      ctx.controller.command(filter, 'profileId', 'a');
      ctx.controller.command(filter, 'profileId', 'b');
      const reads = ctx.requests.filter(entry => entry.path.includes('/' + list + '?'));
      assert.equal(reads.length, 4, 'the newest filter starts without waiting for the old transport');
      assert.ok(reads[1].signal.aborted && reads[2].signal.aborted);
      assert.match(reads[3].path, /profileId=b/);
      assert.doesNotMatch(reads[3].path, /cursor=/);
      pending[1].resolve({ items: [{ id: 'old' }], nextCursor: 'old-page' });
      await more;
      assert.equal(mf.loading[list], true);
      assert.deepEqual(mf[list], []);
      pending[3].resolve({ items: [{ id: 'current' }], nextCursor: 'current-page' });
      await flush();
      pending[2].reject(new Error('stale response'));
      await flush();
      ctx.controller.command(filter, 'profileId', 'b');
      assert.equal(pending.length, 4);
      assert.deepEqual(mf[list], [{ id: 'current' }]);
      assert.equal(mf[list + 'NextCursor'], 'current-page');
      assert.equal(mf.errors[list], null);
      assert.equal(mf.loading[list], false);
      assert.deepEqual(ctx.toasts, []);
    } finally {
      ctx.controller.reset();
    }
  });
}

test('resume starts fresh reads and ignores responses from transports that missed cancellation', async () => {
  const stale = Promise.withResolvers();
  let reads = 0;
  const ctx = controllerFixture({ request: async path => {
    if (path === '/api/capabilities') return ctx.state.authorization;
    if (path.includes('/profiles?')) return ++reads === 1 ? stale.promise : { items: [profile()] };
    return { items: [] };
  } });
  try {
    ctx.controller.sync();
    await flush();
    ctx.controller.pause();
    ctx.controller.resume();
    await flush();
    assert.equal(reads, 2);
    stale.resolve({ items: [] });
    await flush();
    assert.equal(ctx.state.modelFingerprints.profiles[0].id, profile().id);
    assert.equal(ctx.state.modelFingerprints.loading.profiles, false);
  } finally {
    ctx.controller.reset();
  }
});

test('run polls share a pending read, slow down after 30 seconds and stop at completion', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  const tick = async ms => { t.mock.timers.tick(ms); await flush(1); };
  const blocked = Promise.withResolvers();
  const run = { id: 'tracked', state: 'running' };
  let reads = 0;
  let profiles = 0;
  const ctx = controllerFixture({ request: async path => {
    if (path === '/api/capabilities') return ctx.state.authorization;
    if (path.includes('/status')) return { revision: '1', unchanged: path.includes('?since=') };
    if (path.includes('/profiles?')) {
      profiles++;
      return { items: [profile({ activeRunId: run.state === 'running' ? run.id : null })], revision: '1' };
    }
    if (path.endsWith('/runs/tracked')) return ++reads === 2 ? blocked.promise : { run: { ...run } };
    return { items: [], revision: '1' };
  } });
  try {
    ctx.controller.sync();
    await flush();
    await tick(0);
    assert.equal(reads, 1);
    await tick(1999);
    assert.equal(reads, 1);
    await tick(1);
    const detail = ctx.controller.command('open-run', { runId: run.id });
    await tick(28_000);
    assert.equal(reads, 2, 'opening a detail and further ticks must not overlap the same read');
    blocked.resolve({ run: { ...run } });
    await detail;
    await tick(4999);
    assert.equal(reads, 2);
    run.state = 'completed';
    await tick(1);
    assert.equal(ctx.state.modelFingerprints.runDetail.run.state, 'completed');
    assert.equal(profiles, 2, 'terminal state refreshes the overview once');
    await tick(60_000);
    assert.equal(reads, 3);
    assert.ok(ctx.requests.every(r => r.method === 'GET'));
  } finally {
    ctx.controller.reset();
  }
});

test('status backs off on Retry-After, recovers, and stops on membership navigation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  const tick = async ms => { t.mock.timers.tick(ms); await flush(1); };
  let polls = 0;
  const ctx = controllerFixture({ request: async path => {
    if (path === '/api/capabilities') return ctx.state.authorization;
    if (path.includes('/status')) {
      if (++polls === 1) throw Object.assign(new Error('limited'), { status: 429, retryAfterSeconds: 45 });
      return { revision: '1', unchanged: path.includes('?since=') };
    }
    return { items: [], revision: '1' };
  } });
  try {
    ctx.controller.sync();
    await flush();
    assert.equal(ctx.state.modelFingerprints.errors.status.code, 'rate_limited');
    await tick(44_999);
    assert.equal(polls, 1);
    await tick(1);
    assert.equal(polls, 2);
    assert.equal(ctx.state.modelFingerprints.errors.status, null);
    await tick(15_000);
    assert.equal(polls, 3);
    ctx.state.modelEvidenceAvailable = true;
    ctx.state.desktopSettings = { hubMode: 'client' };
    ctx.state.fingerprintSource = 'membership';
    ctx.controller.sync();
    const count = ctx.requests.length;
    await tick(90_000);
    assert.equal(ctx.requests.length, count);
  } finally {
    ctx.controller.reset();
  }
});

test('forced profile reads queue one follow-up, and leaving the view discards a queued retry', async () => {
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  let reads = 0;
  const ctx = controllerFixture({ request: async path => {
    if (path === '/api/capabilities') return ctx.state.authorization;
    if (path.includes('/profiles?')) return ++reads === 1 ? first.promise : second.promise;
    return { items: [] };
  } });
  try {
    ctx.controller.sync();
    await flush();
    const retry = () => ctx.controller.command('retry-profiles');
    const waiting = [retry(), retry()];
    assert.equal(reads, 1);
    first.resolve({ items: [] });
    await flush();
    assert.equal(reads, 2);
    waiting.push(retry());
    ctx.state.prefs.view = 'devices';
    ctx.controller.sync();
    second.resolve({ items: [profile()] });
    await Promise.all(waiting);
    assert.equal(reads, 2);
    assert.deepEqual(ctx.state.modelFingerprints.profiles, []);
  } finally {
    ctx.controller.reset();
  }
});

test('execution readiness follows the newer Hub snapshot and falls back for older Hubs', () => {
  const mf = {
    options: OPTIONS,
    status: { ready: false, executionState: 'paused', workerReady: false, asOf: '2026-12-22T00:00:15Z' },
    runConfirm: { chargeChecked: true }
  };
  assert.equal(fingerprintExecutionIssue(mf), 'fingerprints.execution.workerUnavailable');
  mf.options = { ...OPTIONS, asOf: '2026-12-22T00:00:30Z' };
  assert.equal(canConfirmFingerprintRun(mf), true);
  mf.options = { ...mf.options, ready: false, execution: { state: 'paused', dispatchEnabled: false } };
  mf.status = { ...mf.status, ready: true, executionState: 'ready', workerReady: true };
  assert.equal(fingerprintExecutionIssue(mf), 'fingerprints.execution.dispatchDisabled');
  mf.status = { unchanged: true, asOf: '2026-12-22T00:00:45Z' };
  assert.equal(fingerprintExecutionIssue(mf), 'fingerprints.execution.dispatchDisabled');
});

test('a heartbeat pauses and restores manual checks without reloading lists or submitting a job', async () => {
  let poll;
  let workerReady = true;
  let tick = 0;
  const ctx = controllerFixture({
    timers: { setTimeout(fn) { poll = fn; return 1; }, clearTimeout() { poll = null; } },
    request: async path => {
      if (path === '/api/capabilities') return ctx.state.authorization;
      if (path.endsWith('/options')) return OPTIONS;
      if (path.includes('/profiles?')) return { items: [profile()], revision: '1' };
      if (path.includes('/status')) return {
        revision: '1', unchanged: path.includes('?since=1'), ready: workerReady, workerReady,
        dispatchEnabled: true, keyringReady: true, executionState: workerReady ? 'ready' : 'paused',
        blockedReason: workerReady ? null : 'worker_unavailable',
        asOf: new Date(Date.parse(OPTIONS.asOf) + 15_000 * ++tick).toISOString()
      };
      return { items: [], revision: '1' };
    }
  });
  const { state, controller, requests, renders } = ctx;
  configureViewContext({ state, tr: (key, params) => t('en', key, params), escapeHtml: String });
  async function heartbeat(ready) {
    workerReady = ready;
    const start = requests.length;
    poll();
    await flush();
    assert.deepEqual(requests.slice(start).map(r => r.path), ['/api/model-fingerprints/status?since=1']);
  }
  try {
    controller.sync();
    await flush();
    const before = renders.length;
    await heartbeat(false);
    assert.deepEqual(renders.slice(before), [{ quiet: true }]);
    assert.match(renderModelFingerprintSection(), /data-fp-action="run-now"[^>]* disabled/);
    await controller.command('run-now', { profileId: profile().id });
    assert.equal(state.modelFingerprints.runConfirm, null);
    await heartbeat(true);
    await controller.command('run-now', { profileId: profile().id });
    await controller.command('set-run-confirm', 'charge', true);
    const consent = state.modelFingerprints.runConfirm;
    assert.ok(consent.chargeChecked);
    await heartbeat(false);
    assert.match(renderModelFingerprintSection(), /data-fp-run-submit disabled/);
    await controller.command('confirm-run');
    await heartbeat(true);
    assert.equal(state.modelFingerprints.runConfirm, consent);
    assert.doesNotMatch(renderModelFingerprintSection(), /data-fp-run-submit disabled/);
    assert.ok(requests.every(r => r.method === 'GET'));
  } finally {
    controller.reset();
  }
});

test('polling preserves the revision and plan the user saw when editing, running and scheduling', async () => {
  const ctx = controllerFixture({ request: async () => ({}) });
  const state = ctx.state.modelFingerprints;
  const replacement = profile({ configRevision: 3, planVersion: 'plan-2', schedulePlans: { 1440: 'new-plan' } });
  for (const action of ['edit-profile', 'run-now', 'open-schedule']) {
    state.profiles = [profile()];
    await ctx.controller.command(action, { profileId: profile().id });
    state.profiles = [replacement];
    if (action === 'edit-profile') {
      ctx.controller.command('set-form-field', 'requestedModel', 'other-model');
      await ctx.controller.command('submit-form');
      assert.equal(ctx.requests.at(-1).method, 'PATCH');
      assert.equal(ctx.requests.at(-1).body.expectedModel, 'atlas-3');
    } else if (action === 'run-now') {
      ctx.controller.command('set-run-confirm', 'charge', true);
      await ctx.controller.command('confirm-run');
      assert.equal(ctx.requests.at(-1).body.acceptedPlanVersion, 'plan-1');
    } else {
      ctx.controller.command('set-schedule-enable', true);
      await ctx.controller.command('save-schedule');
      assert.equal(ctx.requests.at(-1).body.acceptedPlanVersion, 'plan-1440');
    }
    assert.equal(ctx.requests.at(-1).body.baseRevision, 2);
  }
});

test('an alert link selects Alerts and reviewing a hold requires a separate confirmation', async () => {
  let accept = false;
  const ctx = controllerFixture({
    confirm: async () => accept,
    request: async (path) => {
      if (path.endsWith('/review-hold')) throw Object.assign(new Error(), { status: 409, code: 'hold_active', retryAfterSeconds: 30 });
      return { alert: { ...ALERT, suggestedAction: 'review_hold', state: 'acknowledged' } };
    }
  });
  ctx.state.modelFingerprints.profiles = [profile()];
  await ctx.controller.openRoute({ alertId: ALERT.id });
  assert.equal(ctx.state.modelFingerprints.tab, 'alerts');
  await ctx.controller.command('review-hold', { alertId: ALERT.id });
  assert.equal(ctx.requests.length, 1);
  accept = true;
  await ctx.controller.command('review-hold', { alertId: ALERT.id });
  assert.equal(ctx.requests.length, 2);
  assert.equal(ctx.requests[1].method, 'POST');
  assert.equal(ctx.requests[1].path, `/api/model-fingerprints/profiles/${ALERT.profileId}/review-hold`);
  assert.deepEqual(ctx.requests[1].body, { baseRevision: 2 });
  assert.match(ctx.toasts.at(-1), /30/);
});

test('a hidden WinUI controller refreshes the visible native workspace on re-entry after cancelled reads', async () => {
  let reads = 0;
  const ctx = controllerFixture({
    document: { hidden: true },
    request: async (path, { signal }) => {
      if (path === '/api/capabilities') return ctx.state.authorization;
      if (path.endsWith('/profiles?limit=100') && ++reads === 1) {
        return new Promise((resolve) => signal.addEventListener('abort', () => resolve({ items: [] })));
      }
      if (path.endsWith('/profiles?limit=100')) return { items: [profile()] };
      return {};
    }
  });
  try {
    ctx.state.presentation = { backgroundController: true };
    ctx.controller.sync();
    await waitFor(() => reads === 1);
    ctx.state.prefs.view = 'devices';
    ctx.controller.sync();
    ctx.state.prefs.view = 'settings';
    ctx.controller.sync();
    await waitFor(() => ctx.state.modelFingerprints.profiles.length === 1);
    assert.equal(reads, 2);
  } finally {
    ctx.controller.reset();
  }
});

test('create/edit keep the API key transient and never store it in state, including errors', async () => {
  let mode = 'ok';
  const posts = [];
  const ctx = controllerFixture({
    request: async (path, options) => {
      if (path === '/api/capabilities') return { authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } };
      if (path.endsWith('/options')) return OPTIONS;
      if (path.includes('/status')) return { revision: '1', unacknowledgedCount: 0, highestSeverity: null, ready: true };
      if (path.endsWith('/profiles?limit=100') && (options.method || 'GET') === 'GET') return { items: [profile()] };
      if (path.includes('/alerts')) return { items: [] };
      if (path.includes('/runs')) return { items: [] };
      if (path.endsWith('/profiles') && options.method === 'POST') {
        posts.push(options.body);
        if (mode === 'stale') throw Object.assign(new Error('stale_revision'), { status: 409, payload: { error: 'stale_revision', code: 'stale_revision' } });
        const { credential, ...rest } = options.body;
        assert.equal(credential.apiKey, 'sk-transient-secret-123');
        return { profile: { ...profile(), ...rest, credentialConfigured: true, planVersion: 'plan-2', schedulePlans: { 360: 'p2-360' } } };
      }
      return {};
    }
  });
  try {
    ctx.controller.sync();
    await waitFor(() => ctx.state.modelFingerprints.profiles.length === 1);
    ctx.controller.command('new-profile');
    const form = ctx.state.modelFingerprints.form;
    assert.ok(form && form.mode === 'create');
    ctx.controller.command('set-form-field', 'name', 'Edge route');
    ctx.controller.command('set-form-field', 'baseUrl', 'https://gateway.example/v1');
    ctx.controller.command('set-form-field', 'requestedModel', 'chat-default');
    assert.equal(ctx.state.modelFingerprints.form.fields.expectedModel, 'chat-default', 'expected mirrors requested until edited');
    ctx.controller.command('set-form-field', 'expectedModel', 'atlas-3');
    ctx.controller.command('set-form-field', 'requestedModel', 'chat-default-2');
    assert.equal(ctx.state.modelFingerprints.form.fields.expectedModel, 'atlas-3', 'expected stops mirroring once edited');
    await ctx.controller.command('submit-form-with-secret', 'sk-transient-secret-123');
    assert.equal(posts.length, 1);
    assert.equal(posts[0].name, 'Edge route');
    assert.deepEqual(posts[0].credential, { kind: 'api_key', apiKey: 'sk-transient-secret-123' });
    assert.equal(ctx.state.modelFingerprints.form, null);
    assert.doesNotMatch(JSON.stringify(ctx.state), /sk-transient-secret-123/);

    // Error path: the key was already cleared and never enters form state.
    mode = 'stale';
    ctx.controller.command('new-profile');
    ctx.controller.command('set-form-field', 'name', 'Second route');
    ctx.controller.command('set-form-field', 'baseUrl', 'https://gateway.example/v1');
    ctx.controller.command('set-form-field', 'requestedModel', 'chat-default');
    await ctx.controller.command('submit-form-with-secret', 'sk-transient-secret-123');
    assert.equal(posts.length, 2);
    assert.equal(ctx.state.modelFingerprints.form.errorCode, 'stale_revision');
    assert.equal(ctx.state.modelFingerprints.form.fields.name, 'Second route');
    assert.doesNotMatch(JSON.stringify(ctx.state), /sk-transient-secret-123/);
  } finally {
    ctx.controller.reset();
  }
});

test('run now requires explicit confirmation, sends one idempotent command and never auto-retries ambiguity', async () => {
  const runPosts = [];
  const ctx = controllerFixture({
    request: async (path, options) => {
      if (path === '/api/capabilities') return { authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } };
      if (path.endsWith('/options')) return OPTIONS;
      if (path.includes('/status')) return { revision: '1', unacknowledgedCount: 0, highestSeverity: null, ready: true };
      if (path.endsWith('/profiles?limit=100') && (options.method || 'GET') === 'GET') return { items: [profile({ schedule: { enabled: true, intervalMinutes: 1440, nextSlotAt: '2026-12-23T00:00:00.000Z' }, schedulePlans: { 360: 'plan-360', 1440: 'plan-1440' } })] };
      if (path.includes('/alerts')) return { items: [ALERT] };
      if (path.endsWith('/runs') && options.method === 'POST') {
        runPosts.push(options.body);
        const error = new TypeError('network down');
        throw error;
      }
      if (path.includes('/runs')) return { items: [] };
      if (path.includes('/schedule')) return { profile: profile() };
      if (path.includes('/ack')) return { alert: { ...ALERT, state: 'acknowledged' } };
      return {};
    }
  });
  try {
    ctx.controller.sync();
    await waitFor(() => ctx.state.modelFingerprints.profiles.length === 1 && ctx.state.modelFingerprints.alerts.length === 1);
    // Navigating away (deactivation) never acknowledges an alert.
    assert.equal(ctx.requests.some((entry) => entry.path.includes('/ack')), false);
    ctx.state.prefs.view = 'overview';
    ctx.controller.sync();
    assert.equal(ctx.requests.some((entry) => entry.path.includes('/ack')), false);
    assert.equal(ctx.state.modelFingerprints.form, null);
    ctx.state.prefs.view = 'settings';
    ctx.state.prefs.managementSection = 'model-fingerprints';
    ctx.controller.sync();
    await waitFor(() => ctx.state.modelFingerprints.active && ctx.state.modelFingerprints.profiles.length === 1);

    ctx.controller.command('run-now', { profileId: profile().id });
    assert.ok(ctx.state.modelFingerprints.runConfirm);
    ctx.controller.command('set-run-confirm', 'charge', true);
    const pending = ctx.controller.command('confirm-run');
    await pending;
    await flush(10);
    assert.equal(runPosts.length, 1, 'ambiguous response is not retried automatically');
    assert.match(runPosts[0].operationId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(runPosts[0].baseRevision, 2);
    assert.equal(runPosts[0].acceptedPlanVersion, 'plan-1');
    assert.equal(ctx.state.modelFingerprints.ambiguousRun.operationId, runPosts[0].operationId);
    assert.equal(ctx.state.modelFingerprints.runConfirm.errorCode, 'network_error');
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(runPosts.length, 1, 'nothing retried after waiting');

    // Schedule: disabling sends only baseRevision + enabled:false; enabling
    // requires the interval plan version supplied by the profile.
    ctx.controller.command('open-schedule', { profileId: profile().id });
    ctx.controller.command('set-schedule-enable', false);
    await ctx.controller.command('save-schedule');
    ctx.controller.command('open-schedule', { profileId: profile().id });
    ctx.controller.command('set-schedule-enable', true);
    ctx.controller.command('set-schedule-interval', '360');
    await ctx.controller.command('save-schedule');
    const scheduleCalls = ctx.requests.filter((entry) => entry.path.includes('/schedule'));
    assert.equal(scheduleCalls.length, 2);
    assert.deepEqual(scheduleCalls[0].body, { baseRevision: 2, enabled: false });
    assert.deepEqual(scheduleCalls[1].body, {
      baseRevision: 2, enabled: true, intervalMinutes: 360, acceptedPlanVersion: 'plan-360'
    });

    // Acknowledgement uses the incident revision as baseRevision.
    assert.equal(ctx.requests.some((entry) => entry.path.includes('/ack')), false);
    await ctx.controller.command('ack-alert', { alertId: ALERT.id });
    const ack = ctx.requests.find((entry) => entry.path.includes('/ack'));
    assert.equal(ack.method, 'POST');
    assert.deepEqual(ack.body, { baseRevision: 4 });
  } finally {
    ctx.controller.reset();
  }
});

test('background visibilitychange aborts in-flight work and resume refreshes fresh capabilities', async () => {
  const listeners = new Map();
  let abortSeen = false;
  let release;
  const doc = {
    hidden: false,
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    querySelectorAll: () => []
  };
  const ctx = controllerFixture({
    document: doc,
    request: async (path, options) => {
      if (path === '/api/capabilities') return { authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } };
      if (path.endsWith('/options')) return OPTIONS;
      if (path.includes('/status')) return { revision: '1', unacknowledgedCount: 0, highestSeverity: null, ready: true };
      if (path.endsWith('/profiles?limit=100')) return { items: [profile()] };
      if (path.includes('/alerts')) return { items: [] };
      if (path.includes('/runs/')) {
        return new Promise((resolve, reject) => {
          release = resolve;
          options.signal?.addEventListener('abort', () => {
            abortSeen = true;
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        });
      }
      return { items: [] };
    }
  });
  const keyField = { value: '' };
  const root = { addEventListener() {}, removeEventListener() {},
    querySelectorAll: selector => selector === '[data-fingerprint-secret]' ? [keyField] : [] };
  try {
    ctx.controller.bind(root);
    ctx.controller.sync();
    await waitFor(() => ctx.state.modelFingerprints.active && ctx.state.modelFingerprints.profiles.length === 1);
    const before = ctx.requests.filter((entry) => entry.path === '/api/capabilities').length;
    const detail = ctx.controller.loadRunDetail('33333333-3333-4333-8333-333333333333');
    await flush(2);
    keyField.value = 'fixture-only';
    doc.hidden = true;
    listeners.get('visibilitychange')?.();
    assert.equal(keyField.value, '', 'discard unsaved API keys before suspending');
    assert.equal(abortSeen, true, 'background cancels in-flight requests');
    release?.({ run: { id: '33333333-3333-4333-8333-333333333333', state: 'queued' }, samples: [] });
    await detail;
    doc.hidden = false;
    listeners.get('visibilitychange')?.();
    await waitFor(() => ctx.requests.filter((entry) => entry.path === '/api/capabilities').length > before);
    assert.ok(ctx.requests.filter((entry) => entry.path === '/api/capabilities').length > before, 'resume re-fetches capabilities');
  } finally {
    ctx.controller.reset();
  }
});

test('comparison is capability-gated and selecting a new pin cannot display a late report or issue a POST', async () => {
  const base = profile({ referenceId: 'reference-a' });
  const other = profile({ id: 'other', referenceId: 'reference-b' });
  let complete;
  let show = false;
  const request = async path => {
    if (path === '/api/capabilities') return { authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } };
    if (path.endsWith('/options')) return { ...OPTIONS, insightsVersion: show ? 1 : null };
    if (path.includes('/status')) return { revision: '1' };
    if (path.includes('/profiles?')) return { items: [base, other] };
    if (path.endsWith('/insights?referenceId=reference-a')) return new Promise(resolve => { complete = resolve; });
    if (path.endsWith('/insights?referenceId=reference-b')) return { items: [], reference: { id: 'reference-b' } };
    return { items: [] };
  };
  const ctx = controllerFixture({ request });
  try {
    ctx.controller.sync();
    const mf = ctx.state.modelFingerprints;
    await waitFor(() => mf.profiles.length === 2);
    await ctx.controller.command('tab', { tab: 'insights' });
    assert.equal(mf.tab, 'profiles');
    assert.equal(ctx.requests.some(r => r.path.includes('insights')), false);
    show = true;
    await ctx.controller.refreshAll();
    await waitFor(() => mf.options?.insightsVersion === 1);
    await ctx.controller.command('tab', { tab: 'insights' });
    await waitFor(() => mf.insights);
    await ctx.controller.command('set-insight-reference', 'reference-a');
    await waitFor(() => complete);
    assert.equal(mf.insights, null);
    await ctx.controller.command('compare-reference', { referenceId: 'reference-b' });
    await waitFor(() => mf.insights?.reference?.id === 'reference-b');
    assert.ok(ctx.requests.find(r => r.path.endsWith('referenceId=reference-a')).signal.aborted);
    complete({ items: [], reference: { id: 'reference-a' } });
    await flush();
    assert.equal(mf.insights.reference.id, 'reference-b');
    await ctx.controller.command('set-insight-reference', 'unknown');
    assert.equal(mf.insightReferenceId, 'reference-b');
    assert.equal(ctx.requests.every(r => r.method === 'GET'), true);
    ctx.controller.pause();
    assert.equal(mf.insights, null);
  } finally {
    ctx.controller.reset();
  }
});

test('recent checks return to the selected comparison and keep the original verdict separate', async () => {
  const channel = profile({ referenceId: 'pin' });
  const run = { id: 'recent', profileId: channel.id, state: 'completed', source: 'manual',
    behavior: 'no_reference', changed: null, comparable: null };
  const report = {
    reference: { id: 'pin', name: 'Direct', comparable: 6 },
    items: [{ profileId: channel.id, recent: [{ id: run.id, behavior: 'drift_candidate', changed: 4, changedTasks: [1, 2, 4, 6] }] }]
  };
  const ctx = controllerFixture({ request: async path => {
    if (path === '/api/capabilities') return ctx.state.authorization;
    if (path.endsWith('/options')) return { ...OPTIONS, insightsVersion: 1 };
    if (path.includes('/status')) return { revision: '1' };
    if (path.includes('/profiles?')) return { items: [channel] };
    if (path.endsWith('/insights?referenceId=pin')) return report;
    if (path.endsWith('/runs/recent')) return { run, samples: [
      { ordinal: 0, taskId: 'task_0', state: 'completed' },
      { ordinal: 6, taskId: 'task_0', state: 'completed' }
    ] };
    return { items: [] };
  } });
  try {
    ctx.controller.sync();
    const mf = ctx.state.modelFingerprints;
    await waitFor(() => mf.profiles.length && mf.options?.insightsVersion);
    await ctx.controller.command('tab', { tab: 'insights' });
    await ctx.controller.command('set-insight-reference', 'pin');
    await waitFor(() => mf.insights?.reference?.id === 'pin');
    await ctx.controller.command('open-run', { runId: run.id });
    configureViewContext({
      state: ctx.state, tr: (key, params) => t('en', key, params),
      escapeHtml: String, routeUrl: () => '#'
    });
    const detail = renderModelFingerprintSection();
    assert.match(detail, /Back to channel comparison/);
    assert.match(detail, /Direct.*4 of 6 stable tasks changed/);
    assert.match(detail, /Changed tasks · 1, 2, 4, 6/);
    assert.match(detail, /Task 1 · Different/);
    assert.match(detail, /Repeat of task 1/);
    assert.equal(detail.match(/class="fp-sample-changed"/g).length, 1);
    assert.ok(detail.includes(t('en', 'fingerprints.behavior.noReference')));
    assert.doesNotMatch(detail, /0 of 0 stable tasks/);
    await ctx.controller.command('close-run');
    assert.equal(mf.tab, 'insights');
    assert.equal(mf.insights.reference.id, 'pin');
    assert.equal(mf.runDetailId, '');
    await ctx.controller.command('open-run', { runId: run.id });
    await ctx.controller.command('tab', { tab: 'history' });
    assert.equal(mf.runDetailId, '');
    assert.equal(mf.insights, null);
    await ctx.controller.openRoute({ runId: run.id });
    assert.match(renderModelFingerprintSection(), /Back to run history/);
  } finally {
    ctx.controller.reset();
  }
});

test('channel comparison renders coverage, zero, unknown, signals and run links in every locale', () => {
  const row = {
    profileId: 'abc', name: 'Channel A <unsafe>', expectedModel: 'atlas-3', protocol: 'openai_responses',
    recipe: 'comparison_v1', preset: 'standard', outputCap: 128,
    runs: 5, successful: 4, medianMs: 0, timedRequests: 32, mixedLabels: 1, unexpectedLabels: 2,
    stableRuns: 4, alternating: true, comparison: 'compatible', matching: 12, comparable: 24,
    inputMedian: 88, meteredRuns: 4, inputDelta: 0.375,
    patternEvidence: { first: 2, second: 2, differentTasks: [1, 2, 5, 6] },
    taskAgreement: Array.from({ length: 6 }, (_, index) => ({ task: index + 1, matching: 2, comparable: 4 })),
    excluded: { failed: 1, unavailable: 0, unscorable: 0, unstable: 0 },
    recent: [{ id: 'run-42', at: '2026-12-22T09:00:00.000Z', ok: true, behavior: 'drift_candidate', changed: 4 }]
  };
  const mf = {
    ...createFingerprintState(), tab: 'insights', options: { ...OPTIONS, insightsVersion: 1 },
    profiles: [profile({ referenceId: 'foo' })], insightReferenceId: 'foo',
    insights: {
      days: 14, reference: { id: 'foo', profileId: 'abc', host: 'example.test', inputTotal: 64, comparable: 6, review: 'drift_candidate' },
      items: [row, { ...row, profileId: 'second', name: 'Channel B', comparison: 'incompatible',
        alternating: false, patternEvidence: null, taskAgreement: [] }]
    }
  };
  for (const locale of SUPPORTED_LOCALES) {
    configureViewContext({
      state: { locale, modelFingerprints: mf }, tr: (key, params) => t(locale, key, params),
      escapeHtml: value => String(value ?? '').replaceAll('<', '&lt;')
    });
    const html = renderModelFingerprintSection();
    assert.match(html, /data-fp-insight-reference/);
    assert.match(html, /data-run-id="run-42"/);
    assert.match(html, /80%/);
    assert.match(html, /50%/);
    assert.match(html, /0 ms/);
    assert.equal(html.split('+37.5%').length, 2);
    assert.ok(html.includes(t(locale, 'fingerprints.insights.alternating')));
    assert.ok(html.includes(t(locale, 'fingerprints.insights.incompatible')));
    assert.ok(html.includes(t(locale, 'fingerprints.insights.reviewDrift')));
    assert.ok(html.includes(t(locale, 'fingerprints.insights.byTask')));
    assert.ok(html.includes(t(locale, 'fingerprints.insights.failed') + ' × 1'));
    assert.ok(html.includes(t(locale, 'fingerprints.insights.differences', { tasks: '1, 2, 5, 6' })));
    assert.equal(html.match(/<meter /g).length, 6);
    assert.match(html, /data-row-key="fp-evidence-abc"/);
    assert.doesNotMatch(html, /× 0/);
    assert.doesNotMatch(html, /<unsafe>|undefined|NaN|fingerprints\.insights\.|data-fp-action="run-now"/);
  }
  row.inputDelta = null;
  row.comparable = 0;
  delete mf.insights.reference.review;
  delete row.taskAgreement;
  delete row.excluded;
  delete row.patternEvidence;
  assert.doesNotMatch(renderModelFingerprintSection(), /fp-review|fp-task-list|fp-evidence-abc/);
  assert.doesNotMatch(renderModelFingerprintSection(), /\+37.5%|NaN|Infinity/);
});
