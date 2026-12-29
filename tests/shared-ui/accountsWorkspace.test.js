'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { configureViewContext } = require('../../src/shared-ui/core/viewContext');
const { renderAccounts } = require('../../src/shared-ui/views/accounts');
const { createAccountController, addModel, probeDraft, probePatch } = require('../../src/shared-ui/core/accountProbes');
const { t, SUPPORTED_LOCALES } = require('../../src/shared-ui/core/i18n');
const { fixture } = require('../helpers/winuiFixture');
const app = fs.readFileSync(path.resolve(__dirname, '../../src/shared-ui/app.js'), 'utf8');
const version = '2026-12-v1';
const mismatch = { accountId: 'a1', alertId: 'event1', kind: 'fingerprint_mismatch', state: 'open', message: 'never-copy' };
const model = 'gpt-6.3-astra';

function setup() {
  const account = {
    id: 'a1', provider: 'codex', name: 'Work', quotaProbeEnabled: false, fingerprintProbeEnabled: false,
    limits: { status: 'ok', windows: [{ kind: 'weekly', remainingPercent: 72 }] },
    fingerprintConfig: { protocol: 'codex_cli', models: [{ requestedModel: model }] },
    fingerprint: { overallStatus: 'unexpected', models: [{ requestedModel: model, state: 'completed', identityStatus: 'unexpected' }], openAlertsCount: 1 },
    credential: { apiKey: 'never-copy' }, credentialMetadata: { apiKey: 'never-copy' }
  };
  const state = {
    accountId: 'a1', prefs: { view: 'accounts', limitTab: 'overview' }, locale: 'en', accounts: [account],
    authorization: { authenticated: true, capabilities: { hubAccounts: true, accountProbes: true, disclaimerVersion: version } },
    accountAlerts: [], accountRuns: []
  };
  const tr = (key, values) => t(state.locale, key, values);
  configureViewContext({
    state, tr, escapeHtml: value => String(value ?? '').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    uiIcon: () => '', emptyHtml: () => ''
  });
  const requests = [];
  const notifications = [];
  const confirmations = [];
  const accepted = [];
  let alerts = [mismatch, mismatch, { ...mismatch, alertId: 'closed', state: 'acknowledged' }];
  const controller = createAccountController({
    state, tr, render() {}, toast() {}, reload() {}, navigate(id) { state.accountId = id; },
    notify: event => notifications.push(event),
    confirmAction: async message => { confirmations.push(message); return accepted.shift(); },
    request: async (route, options) => {
      requests.push({ route, ...options });
      if (route.endsWith('/ack')) alerts = [];
      if (options.method === 'PATCH') Object.assign(account, options.body);
      return { alerts, runs: [] };
    }
  });
  return { state, account, controller, requests, accepted, confirmations, notifications };
}

test('overview shares quota meters, localized model results and acknowledgement with configuration', () => {
  const { state, account } = setup();
  state.accountId = '';
  state.accountAlerts = [mismatch];
  assert.match(renderAccounts(), /Off/);
  account.quotaProbeEnabled = account.fingerprintProbeEnabled = true;
  const cards = renderAccounts();
  assert.match(cards, /72%/);
  assert.match(cards, /gpt-6.3-astra/);
  assert.match(cards, /data-account-action="ack"/);
  assert.match(cards, /Model mismatch/);
  state.accountId = account.id;
  state.accountRuns = [{ requestedModel: model, reportedModel: 'other', state: 'completed', identityStatus: 'unexpected',
    triggerSource: 'scheduled', inputTokens: 0, outputTokens: 3, latencyMs: 12, errorMessage: 'never-copy' }];
  for (const locale of SUPPORTED_LOCALES) {
    state.locale = locale;
    const html = renderAccounts();
    assert.match(html, /data-probe-field="quotaProbeEnabled"/);
    assert.match(html, /data-probe-field="fingerprintProbeEnabled"/);
    assert.match(html, /data-probe-field="protocol"[^>]+disabled/);
    assert.match(html, /gpt-6.2-sol/);
    assert.ok(html.includes(t(locale, 'fingerprints.source.scheduled')));
    assert.doesNotMatch(html, /never-copy|data-probe-field="baseUrl"|undefined/);
  }
});

test('both subscription switches require explicit versioned consent before PATCH', async () => {
  for (const key of ['quotaProbeEnabled', 'fingerprintProbeEnabled']) {
    const { controller, state, requests, accepted, confirmations } = setup();
    accepted.push(false, true);
    await controller.field(key, true);
    assert.ok(!state.accountProbeDraft);
    assert.equal(requests.length, 0);
    await controller.field(key, true);
    await controller.command('save');
    assert.equal(requests[0].body.disclaimerAcceptedVersion, version);
    assert.equal(requests[0].body[key], true);
    assert.equal(requests[0].body.fingerprintConfig.protocol, 'codex_cli');
    assert.ok(!('baseUrl' in requests[0].body.fingerprintConfig));
    await controller.field(key === 'quotaProbeEnabled' ? 'fingerprintProbeEnabled' : 'quotaProbeEnabled', true);
    assert.equal(confirmations.length, 2);
  }
});

test('a new Hub connection invalidates pending consent and URL secrets never enter drafts', async () => {
  const { account, state, controller, accepted, requests } = setup();
  accepted.push(true);
  const pending = controller.field('quotaProbeEnabled', true);
  state.authorizationGeneration = 2;
  controller.reset();
  await pending;
  assert.ok(!state.accountProbeDraft);
  assert.equal(requests.length, 0);
  account.provider = 'thirdparty';
  for (const url of ['https://user:never-copy@example.net', 'https://example.net/?key=never-copy']) {
    await controller.field('baseUrl', url);
    assert.ok(!state.accountProbeDraft);
    account.credentialMetadata.baseUrl = url;
    assert.doesNotMatch(renderAccounts(), /never-copy/);
  }
});

test('API configuration caps models, supports aliases and emits the selected schedule only', () => {
  const account = { provider: 'thirdparty' };
  const draft = probeDraft(account);
  Object.assign(draft, { requestedModel: 'atlas', expectedModel: 'atlas-2', acceptedAliases: 'a, b,a',
    protocol: 'anthropic_messages', allowPrivateNetwork: true, scheduled: true });
  assert.ok(addModel(draft));
  assert.deepEqual(draft.models[0].acceptedAliases, ['a', 'b']);
  assert.equal(addModel(draft, 'atlas'), false);
  for (let n = 1; n < 10; n++) assert.ok(addModel(draft, 'm' + n));
  assert.equal(addModel(draft, 'eleven'), false);
  for (const intervalMinutes of [360, 720, 1440, 10080]) {
    draft.intervalMinutes = String(intervalMinutes);
    assert.deepEqual(probePatch(account, draft).fingerprintConfig.schedule, { enabled: true, mode: 'interval', intervalMinutes });
  }
  const daily = { enabled: true, mode: 'daily_time', timeOfDay: '08:45', timeZone: 'Asia/Shanghai' };
  const config = probePatch(account, { ...draft, ...daily }).fingerprintConfig;
  assert.deepEqual(config.schedule, daily);
  assert.equal(config.allowPrivateNetwork, true);
  assert.equal(config.protocol, 'anthropic_messages');
});

test('run waits for confirmation of the saved target list and reloads history', async () => {
  const { account, accepted, confirmations, requests, controller } = setup();
  account.fingerprintProbeEnabled = true;
  account.disclaimerAcceptedVersion = version;
  accepted.push(false, true);
  await controller.command('run');
  assert.equal(requests.length, 0);
  assert.match(confirmations[0], /Work.*\ngpt-6.3-astra/);
  await controller.command('run');
  assert.equal(requests[0].route, '/api/accounts/a1/fingerprint/run');
  assert.deepEqual(requests[0].body, { confirmed: true, models: [model] });
  assert.ok(requests.some(r => r.route === '/api/accounts/a1/fingerprint/runs'));
});

test('only authorized open mismatches notify once and alert links resolve before acknowledgement', async () => {
  const { state, controller, notifications, requests } = setup();
  state.accountId = '';
  state.accountAlertId = 'event1';
  state.authorization.authenticated = false;
  await controller.alerts();
  assert.equal(requests.length, 0);
  state.authorization.authenticated = true;
  await controller.alerts();
  await controller.alerts();
  assert.equal(state.accountId, 'a1');
  assert.equal(notifications.length, 1);
  assert.doesNotMatch(JSON.stringify(notifications), /never-copy/);
  await controller.command('ack', 'event1');
  assert.ok(requests.some(r => r.route === '/api/accounts/alerts/event1/ack' && r.method === 'POST'));
  assert.deepEqual(state.accountAlerts, []);
});

test('legacy bookmarks select the account destination and retain only safe routing IDs', () => {
  const source = app.slice(app.indexOf('const VIEW_PATHS'), app.indexOf('function viewFromLocation'));
  for (const [path, params, tab] of [
    ['/limits', '', 'overview'], ['/status', '', 'health'], ['/accounts', 'tab=health', 'health'],
    ['/settings', 'section=accounts', 'overview'], ['/settings', 'section=model-fingerprints', 'profiles'],
    ['/settings', 'section=model-fingerprints&accountId=a1&alertId=b1', 'overview']
  ]) {
    const route = vm.runInNewContext(source + '\nrouteFromLocation()', {
      readRoute: () => ({ path, params: new URLSearchParams(params) })
    });
    assert.equal(route.view, 'accounts');
    assert.equal(route.limitTab, tab);
    if (params.includes('alertId')) assert.deepEqual([route.accountId, route.alertId], ['a1', 'b1']);
  }
});

test('credential fields are excluded from drafts, editor HTML and native projections', () => {
  const { account, state } = setup();
  account.provider = 'thirdparty';
  state.accountEditId = account.id;
  state.accountDrawerOpen = true;
  assert.doesNotMatch(renderAccounts(), /never-copy|type="password"[^>]+value=/);
  const source = app.slice(app.indexOf('function formFieldSnapshot('), app.indexOf('function rememberFormDraft('));
  const fields = ['apiKey', 'credentialJson', 'redirectUrl', 'accessToken', 'cookie'].map(name =>
    ({ name, value: 'never-copy', matches: () => false, closest: () => ({}) }));
  assert.equal(JSON.stringify(vm.runInNewContext(source + '\nformFieldSnapshot(form)', { form: { querySelectorAll: () => fields } })), '{}');
  const native = fixture();
  const { prefs, ...rest } = state;
  Object.assign(native.state, rest);
  Object.assign(native.state.prefs, prefs);
  const page = native.page('accounts');
  assert.ok(page.nav.some(item => item.value === 'accounts'));
  assert.ok(page.cards.some(card => card.settings?.some(item => item.id === 'quotaProbeEnabled')));
  assert.doesNotMatch(JSON.stringify(page), /never-copy/);
});
