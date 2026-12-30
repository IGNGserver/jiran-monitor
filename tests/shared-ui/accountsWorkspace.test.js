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

function setup(overrides = {}) {
  const reply = typeof overrides === "function" ? overrides : null;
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
      const result = reply?.(route, options);
      if (result !== undefined) return result;
      if (route.endsWith('/ack')) alerts = [];
      if (options.method === 'PATCH') Object.assign(account, options.body);
      return { alerts, runs: [] };
    },
    ...overrides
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

test('account events batch one authorized refresh, skip unchanged history and never postpone the first read', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let lists = 0;
  const { controller, state, notifications, requests } = setup({ reload() { lists++; } });
  const flush = async (ms = 100) => {
    t.mock.timers.tick(ms);
    await new Promise(resolve => setImmediate(resolve));
  };
  controller.invalidate('account-alert');
  await flush(75);
  for (let i = 0; i < 50; i++) {
    controller.invalidate('account-fingerprint');
    controller.invalidate('account-update');
  }
  assert.equal(requests.length, 0);
  await flush(25);
  assert.equal(lists, 1);
  assert.deepEqual(requests.map(r => r.route), ['/api/accounts/alerts?state=open', '/api/accounts/a1/fingerprint/runs']);
  assert.equal(notifications.length, 1);
  controller.invalidate('account-alert-acknowledged');
  controller.invalidate('account-update');
  await flush();
  assert.equal(lists, 2);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].route, '/api/accounts/alerts?state=open');
  state.prefs.view = 'overview';
  controller.invalidate('account-fingerprint');
  controller.invalidate('account-update');
  await flush();
  assert.equal(requests.length, 3);
  controller.invalidate('account-alert');
  await flush();
  assert.equal(requests.length, 4);
  assert.equal(lists, 2);
  assert.equal(notifications.length, 1);
  controller.invalidate('account-alert');
  controller.reset();
  state.authorization.authenticated = false;
  controller.invalidate('account-alert');
  await flush();
  assert.equal(requests.length, 4);
});

test('stream startup checks alerts once, with a cancellable fallback and a fresh read on reconnect', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let lists = 0;
  const { controller, state, requests } = setup({ reload() { lists++; } });
  let handlers;
  const context = { state, accountController: controller, openStatsStream(options) { handlers = options; },
    setStreamStatus(status) { state.stream = status; } };
  vm.runInNewContext(app.slice(app.indexOf('function connectStream()'), app.indexOf('function startManagementRequest('))
    + '\nconnectStream();', context);
  const count = () => requests.filter(r => r.route.includes('/alerts')).length;
  await controller.refresh({ waitForStream: true });
  assert.equal(count(), 0);
  handlers.onStatus('live');
  handlers.onStatus('live');
  t.mock.timers.tick(1500);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(count(), 1);
  assert.equal(lists, 1);
  handlers.onStatus('disconnected');
  handlers.onStatus('retrying');
  handlers.onStatus('live');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(count(), 2);
  assert.equal(lists, 2);
  assert.equal(requests.filter(r => r.route.endsWith('/runs')).length, 2);
  state.prefs.limitTab = 'health';
  await controller.refresh({ waitForStream: true });
  t.mock.timers.tick(1000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(count(), 3);
  assert.equal(lists, 2);
  await controller.refresh({ waitForStream: true });
  controller.reset();
  t.mock.timers.tick(1000);
  assert.equal(count(), 3);
});

test('hidden account pages defer record reads, keep alert verification and catch up once on reveal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let visible = false;
  let lists = 0;
  const { controller, requests, notifications } = setup({ visible: () => visible, reload() { lists++; } });
  for (let i = 0; i < 20; i++) {
    controller.invalidate('account-update');
    controller.invalidate('account-fingerprint');
    t.mock.timers.tick(500);
  }
  assert.deepEqual(requests, []);
  assert.equal(lists, 0);
  controller.invalidate('account-alert');
  t.mock.timers.tick(100);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests.map(r => r.route), ['/api/accounts/alerts?state=open']);
  assert.equal(notifications.length, 1);
  assert.equal(lists, 0);
  visible = true;
  await controller.reveal();
  await controller.reveal();
  assert.equal(lists, 1);
  assert.equal(requests.filter(r => r.route.endsWith('/runs')).length, 1);
  assert.equal(notifications.length, 1);
  visible = false;
  controller.invalidate('account-update');
  controller.reset();
  visible = true;
  await controller.reveal();
  assert.equal(lists, 1);
});

test('in-flight account reads share work and ignore stale replies after selection or authorization changes', async () => {
  const reads = [];
  const { controller, state, notifications } = setup({
    request(route, { signal }) {
      const pending = Promise.withResolvers();
      reads.push({ route, signal, ...pending });
      return pending.promise;
    }
  });
  const oldRuns = controller.runs();
  assert.equal(controller.runs(), oldRuns);
  const oldAlerts = controller.alerts();
  assert.equal(controller.alerts(), oldAlerts);
  assert.equal(reads.length, 2);
  controller.select();
  state.accountId = 'a2';
  const next = controller.runs();
  assert.equal(reads[0].signal.aborted, true);
  assert.equal(reads[1].signal.aborted, false);
  reads[2].resolve({ runs: [{ accountId: 'a2' }] });
  await next;
  reads[0].resolve({ runs: [{ accountId: 'a1' }] });
  await oldRuns;
  assert.deepEqual(state.accountRuns, [{ accountId: 'a2' }]);
  controller.reset();
  assert.equal(reads[1].signal.aborted, true);
  reads[1].resolve({ alerts: [mismatch] });
  await oldAlerts;
  assert.deepEqual(state.accountAlerts, []);
  assert.equal(notifications.length, 0);
});

test('an acknowledgement invalidates a stale alert reply and schedules one follow-up after slow reads', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = Promise.withResolvers();
  let reads = 0;
  let lists = 0;
  const { controller, notifications, state } = setup({
    reload() { lists++; },
    request(route) {
      if (route.includes('/alerts') && ++reads === 1) return first.promise;
      return { alerts: [], runs: [] };
    }
  });
  const initial = controller.refresh();
  for (let i = 0; i < 10; i++) controller.invalidate('account-alert-acknowledged');
  t.mock.timers.tick(1000);
  assert.equal(lists, 1);
  first.resolve({ alerts: [mismatch] });
  await initial;
  t.mock.timers.tick(100);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(lists, 2);
  assert.equal(reads, 2);
  assert.deepEqual(state.accountAlerts, []);
  assert.equal(notifications.length, 0);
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

test('directory OAuth settings use one inline panel, discovered models and a custom interval on Web and Mica', async () => {
  for (const [provider, protocol] of [['codex', 'codex_cli'], ['antigravity', 'antigravity']]) {
    const { state, account, controller, requests } = setup(route => route.endsWith('/models')
      ? { models: ['alpha', 'alpha', 'beta', 'https://invalid.example'] } : undefined);
    state.authorization.capabilities.accountDirectory = true;
    Object.assign(account, {
      provider, displayName: 'Personal', origin: 'managed', fingerprintProbeEnabled: true,
      capabilities: { runFingerprint: true, modelCatalog: true, manualModel: false, editCredential: true, editSchedule: true },
      fingerprintConfig: { protocol, models: [] }
    });
    await controller.refresh();
    assert.deepEqual(state.accountCatalog.models, ['alpha', 'beta']);
    await controller.field('catalogSelection', 'alpha');
    await controller.field('scheduled', true);
    await controller.field('frequency', 'custom');
    await controller.field('intervalMinutes', '29');
    await controller.command('save');
    assert.equal(requests.some(r => r.method === 'PATCH'), false);
    await controller.field('intervalUnit', '60');
    await controller.field('intervalMinutes', '3');
    assert.match(renderAccounts(), /about 56 per week/);
    await controller.field('intervalUnit', '1');
    await controller.field('intervalMinutes', '90');
    const html = renderAccounts();
    assert.match(html, /account-grid/);
    assert.equal(html.match(/role="dialog"/g).length, 1);
    assert.match(html, /data-account-oauth-start/);
    assert.match(html, /data-probe-field="catalogSelection"/);
    assert.match(html, /data-probe-field="intervalMinutes"/);
    assert.match(html, /data-account-refresh="a1">/);
    assert.doesNotMatch(html, /data-probe-field="(?:protocol|baseUrl|allowPrivateNetwork|requestedModel|expectedModel|acceptedAliases)"/);
    const native = fixture();
    const { prefs, ...rest } = state;
    Object.assign(native.state, rest);
    Object.assign(native.state.prefs, prefs);
    const page = native.page('accounts');
    assert.ok(page.paneClose);
    assert.ok(page.cards.some(card => !card.inPane && card.title === 'Personal'));
    const controls = page.cards.filter(card => card.inPane).flatMap(card => card.settings || []);
    assert.ok(controls.some(field => field.id === 'catalogSelection'));
    assert.ok(!controls.some(field => ['baseUrl', 'protocol', 'expectedModel'].includes(field.id)));
    assert.doesNotMatch(JSON.stringify(page), /never-copy/);
    await controller.command('save');
    const patch = requests.find(r => r.method === 'PATCH').body.fingerprintConfig;
    assert.equal(patch.protocol, protocol);
    assert.equal(patch.schedule.intervalMinutes, 90);
    assert.deepEqual(patch.models, [{ requestedModel: 'alpha', expectedModel: 'alpha', acceptedAliases: [] }]);
    assert.ok(!('baseUrl' in patch));
  }
});

test('reported accounts edit preferences and read external history without credential, probe or managed requests', async () => {
  const { state, account, controller, requests } = setup();
  state.authorization.capabilities.accountDirectory = true;
  state.authorization.capabilities.hubQuotaReports = true;
  state.authorization.capabilities.hubAccounts = false;
  state.authorization.capabilities.accountProbes = false;
  state.accountId = 'reported_one';
  Object.assign(account, {
    id: state.accountId, origin: 'reported', displayName: 'Pool alias', sourceName: 'Pool A', sourceId: 'pool-a',
    modelChecks: [{ requestedModel: 'alpha', reportedModel: 'beta', status: 'degraded', checkedAt: '2026-01-03T00:00:00Z' }],
    alerts: ['degraded'], capabilities: { editCredential: false, runFingerprint: false }
  });
  const html = renderAccounts();
  assert.match(html, /Pool A/);
  assert.doesNotMatch(html, /data-account-add|data-limits-refresh-all/);
  assert.match(html, /Pool alias/);
  assert.match(html, /alpha → beta/);
  assert.match(html, /Degradation reported/);
  assert.doesNotMatch(html, /data-account-(?:form|refresh|delete)|data-account-action="run"|data-probe-field="(?:scheduled|quotaIntervalMinutes)"/);
  await controller.field('alias', 'New name');
  await controller.field('quotaIntervalMinutes', '30');
  await controller.command('run');
  await controller.command('catalog');
  await controller.command('save');
  assert.deepEqual(requests[0].body, { alias: 'New name' });
  assert.equal(requests[0].route, '/api/account-directory/reported_one/preferences');
  assert.ok(requests.some(request => request.route.endsWith('reported_one/history')));
  assert.ok(requests.every(request => !request.route.startsWith('/api/accounts/reported_')));
});

test('switching accounts discards a late catalog, and the one-time reporting key stays out of stored UI state', async () => {
  let resolve;
  const { state, account, controller, requests } = setup(route => {
    if (route.endsWith('/models')) return new Promise(done => { resolve = done; });
    if (route === '/api/quota-sources') return { sources: [], key: 'one-time-fixture' };
  });
  Object.assign(state.authorization.capabilities, { accountDirectory: true, hubQuotaReports: true });
  account.fingerprintProbeEnabled = true;
  account.capabilities = { runFingerprint: true, modelCatalog: true };
  const pending = controller.catalog();
  controller.select();
  state.accountId = '';
  resolve({ models: ['previous'] });
  await pending;
  assert.equal(state.accountCatalog, null);
  state.prefs.limitTab = 'sources';
  await controller.sourceAction('edit', '');
  await controller.field('source.sourceName', 'My pool');
  let displayed;
  await controller.sourceAction('save', '', key => { displayed = key; });
  assert.equal(displayed, 'one-time-fixture');
  assert.equal(requests.find(r => r.method === 'POST').body.sourceName, 'My pool');
  assert.doesNotMatch(JSON.stringify(state) + renderAccounts(), /one-time-fixture/);
});

test('preference failure after a managed update retains the unsaved preferences without replaying the probe patch', async () => {
  const { state, controller, requests } = setup(route => {
    if (route.endsWith('/preferences')) throw Error('unavailable');
  });
  state.authorization.capabilities.accountDirectory = true;
  await controller.field('note', 'demo');
  await controller.field('quotaProbeEnabled', false);
  await controller.command('save');
  assert.equal(state.accountProbeDraft, null);
  assert.equal(state.accountPrefsDraft.note, 'demo');
  await controller.command('save');
  assert.equal(requests.filter(r => r.method === 'PATCH' && r.route === '/api/accounts/a1').length, 1);
});
