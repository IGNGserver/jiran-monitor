'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.resolve(__dirname, '../../src/shared-ui/app.js'), 'utf8');

function bootContext(prefs = {}, desktop = false) {
  const requests = [];
  const context = {
    state: {
      prefs: { view: 'overview', ...prefs },
      health: {}, formDrafts: new Map(),
      authorization: { authenticated: true, capabilities: {} }
    },
    document: { querySelector: () => null },
    clearFormDraft(key) { context.state.formDrafts.delete(key); },
    markLoadingStage() {}, showAuth() {}, render() {}, connectStream() {},
    refreshStats: async () => { requests.push('stats'); },
    fetchJson: async (path) => { requests.push(path); return { authenticated: true, capabilities: {} }; },
    managementSections: () => desktop ? [] : ['consumption'],
    ensureHistory: async () => requests.push('history'),
    loadAccounts: async () => requests.push('accounts'),
    loadPricing: async () => requests.push('pricing'),
    isCapable: () => desktop, saveSecret: async () => {}, testSecret: async () => ({}),
    reconcileManagementSection: () => false, syncFingerprints() {},
    accountController: { reset() {}, refresh() {} },
    storageController: { reset() {}, sync() { requests.push('storage'); } },
    fingerprints: { reset() {}, sync() {} },
    pendingFingerprintRoute: { runId: '', alertId: '' },
    els: { authError: { classList: { add() {}, remove() {} } }, secretInput: {}, settingsSecret: {} }
  };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf('function connectionChanged('), source.indexOf('async function deleteDevice(')), context);
  return { context, requests };
}

test('reauthorization clears account drafts and closes the source key dialog', () => {
  const { context } = bootContext();
  let closed = false;
  context.document.querySelector = selector => selector === 'dialog.account-source-key' && { close() { closed = true; } };
  context.state.formDrafts.set('account:old', {}).set('pricing:other', {});
  context.beginAuthorization();
  assert.deepEqual([...context.state.formDrafts.keys()], ['pricing:other']);
  assert.equal(closed, true);
});

test('authorization downloads one stats document and does not prefetch management data', async () => {
  const { context, requests } = bootContext();
  assert.equal(await context.tryConnect('saved-secret'), true);
  assert.deepEqual(requests, ['/api/capabilities', 'stats', 'history']);
});

test('boot loads only the selected management document and no invisible desktop ledger', async () => {
  const web = bootContext({ view: 'settings', managementSection: 'consumption' });
  await web.context.bootstrapAuthorized();
  assert.deepEqual(web.requests, ['stats', 'pricing']);
  const desktop = bootContext({ view: 'settings', managementSection: 'accounts' }, true);
  await desktop.context.bootstrapAuthorized();
  assert.deepEqual(desktop.requests, ['stats']);
});

test('a later connection wins even if a delayed authorization reports more privileges', async () => {
  const { context } = bootContext({ view: 'settings' }, true);
  const old = { hubMode: 'client', hubSecretConfigured: true, hubConnectionGeneration: 8 };
  assert.equal(context.connectionChanged(old, { ...old, theme: 'dark' }), false);
  assert.equal(context.connectionChanged(old, { ...old, hubConnectionGeneration: 9 }), true);
  context.syncFingerprints = () => {};
  const pending = [];
  context.fetchJson = () => new Promise(resolve => pending.push(resolve));
  const first = context.refreshAuthorizationAfterConnectionChange();
  assert.equal(context.state.authorization, null);
  assert.equal(context.state.managementStatus, 'loading');
  const second = context.refreshAuthorizationAfterConnectionChange();
  const current = { authenticated: true, capabilities: {} };
  pending[1](current);
  await second;
  pending[0]({ authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } });
  await first;
  assert.equal(context.state.authorization, current);
  assert.equal(context.state.managementStatus, 'ready');
  context.fetchJson = async () => { throw new Error('offline'); };
  await context.refreshAuthorizationAfterConnectionChange();
  assert.equal(context.state.managementStatus, 'failed');
  assert.equal(context.state.authorization, null);
  context.fetchJson = async () => current;
  await context.refreshAuthorizationAfterConnectionChange();
  assert.equal(context.state.authorization, current);
});

test('a late web capability reply cannot replace the next authorization', async () => {
  const { context } = bootContext();
  const pending = [];
  context.fetchJson = () => new Promise(resolve => pending.push(resolve));
  const first = context.tryConnect('');
  const second = context.tryConnect('');
  const current = { authenticated: false, capabilities: {} };
  pending[1](current);
  assert.equal(await second, true);
  pending[0]({ authenticated: true, capabilities: { pricing: true } });
  assert.equal(await first, false);
  assert.equal(context.state.authorization, current);
});

test('desktop starts the snapshot before slow Hub discovery and keeps local settings selected', async () => {
  const { context, requests } = bootContext({ view: 'settings', managementSection: '' }, true);
  let deliver;
  context.fetchJson = (path) => {
    requests.push(path);
    return new Promise(resolve => { deliver = resolve; });
  };
  assert.equal(await context.tryConnect(''), true);
  assert.deepEqual(requests, ['/api/capabilities', 'stats']);
  assert.equal(context.state.managementStatus, 'loading');
  deliver({ authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(context.state.managementStatus, 'ready');
  assert.equal(context.state.prefs.managementSection, '');
});

test('a late web capability read cannot persist a previous connection', async () => {
  const { context } = bootContext();
  const saved = [];
  context.saveSecret = async (value) => saved.push(value);
  let deliver;
  context.fetchJson = () => new Promise(resolve => { deliver = resolve; });
  const first = context.tryConnect('a', true, { persist: true });
  const old = deliver;
  const second = context.tryConnect('b', true, { persist: true });
  deliver({ authenticated: true, capabilities: {} });
  await second;
  old({ authenticated: true, capabilities: { pricing: true } });
  await first;
  assert.deepEqual(saved, ['b']);
});

test('a desktop snapshot failure keeps a usable dashboard retry and the confirmed capability', async () => {
  const { context } = bootContext({ view: 'settings' }, true);
  const offline = new Error('snapshot unavailable');
  context.refreshStats = async () => { throw offline; };
  assert.equal(await context.tryConnect(''), false);
  assert.equal(context.state.error, offline);
  assert.equal(context.state.loading, false);
  assert.equal(context.state.managementStatus, 'ready');
  assert.equal(context.state.authorization.authenticated, true);
});

test('a storage deep link requests storage on Web, not on desktop', async () => {
  for (const desktop of [false, true]) {
    const { context, requests } = bootContext({ view: 'settings', managementSection: 'storage' }, desktop);
    context.state.authorization.capabilities.hubStorage = true;
    await context.bootstrapAuthorized();
    assert.deepEqual(requests, desktop ? ['stats'] : ['stats', 'storage']);
  }
});
