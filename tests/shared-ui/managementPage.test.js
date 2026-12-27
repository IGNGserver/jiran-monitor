'use strict';

// The consolidated Management page: the single Administration destination.
//
// Three destinations that used to be separate views are now sections of one
// page. These tests pin the composition — which sections exist, what gates them,
// and that the view id that carries them is still `settings` (the persisted
// route and native-menu compatibility surface). A section that silently stopped
// rendering would only be visible by opening the page in a browser.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { installDom } = require('../helpers/domShim');
const { canUseFingerprints } = require('../../src/shared-ui/core/modelFingerprintActions.js');

const viewPath = path.join(__dirname, '..', '..', 'src', 'shared-ui', 'views', 'settings.js');

// The module is browser ESM; evaluate it with its import graph stubbed so the
// test stays a pure unit test of the page composition.
function loadView({
  desktop = false,
  modelEvidenceAvailable = false,
  presentation = {},
  managementStatus = 'ready',
  authenticated = true,
  capabilities = { hubAccounts: true, pricing: true },
  prefs = {},
  sessions = null,
  session = null,
  sessionsLoading = false
} = {}) {
  installDom(globalThis);
  const state = {
    modelEvidenceAvailable,
    presentation,
    prefs: { managementSection: 'accounts', ...prefs },
    secret: '',
    authorization: { authenticated, capabilities },
    sessions,
    session,
    sessionsLoading,
    managementStatus,
    desktopSettings: { hubMode: 'client' },
    desktopInfo: {}
  };
  const source = fs.readFileSync(viewPath, 'utf8')
    .replace("import { sectionHeading } from './sections.js';", 'const sectionHeading = (title) => "<h2>" + escapeHtml(title) + "</h2>";')
    .replace(/^import \{[\s\S]*?\} from '\.\.\/transport\/index\.js';/m, `const isCapable = () => ${desktop};`)
    .replace(/^import \{[\s\S]*?\} from '\.\.\/core\/viewContext\.js';/m, `
      const tr = (key) => key;
      const escapeHtml = (value) => String(value ?? '')
        .replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
      const settingsOptionList = () => '<listbox></listbox>';
      const appState = () => (${JSON.stringify(state)});
    `)
    .replace(/^import \{[\s\S]*?\} from '\.\.\/core\/data\.js';/m, `
      const clampHomeLimitAccountCount = (v, f) => v || f;
      const LANGUAGE_OPTIONS = [['auto', 'Auto']];
      const THEME_OPTIONS = [['system', 'System']];
      const CURRENCY_OPTIONS = [['USD', 'USD']];
    `)
    .replace(/^import \{ renderDesktopSettings \} from '\.\/settingsDesktop\.js';/m, "const renderDesktopSettings = () => '<desktop-settings></desktop-settings>';")
    .replace(/^import \{ renderTransferPanel \} from '\.\/transfer\.js';/m, "const renderTransferPanel = () => '<transfer-panel></transfer-panel>';")
    .replace(/^import \{ renderAccounts \} from '\.\/accounts\.js';/m, "const renderAccounts = () => '<accounts-body></accounts-body>';")
    .replace(/^import \{ [^}]+ \} from '\.\/modelFingerprints\.js';/m,
      "const renderModelFingerprintSection = () => '<fingerprints-body></fingerprints-body>', renderFingerprintWorkspace = () => '<desktop-fingerprints/>', renderFingerprintSources = () => '';")
    .replace(/^import \{ canUseFingerprints \} from '\.\.\/core\/modelFingerprintActions\.js';/m, '');
  const factory = new Function('canUseFingerprints', `${source.replace(/^export /gm, '')}
    return { renderSettingsPage, managementSections, normalizeKnownManagementSection, normalizeManagementSection, isKnownManagementSection };`);
  return factory(canUseFingerprints);
}

const sectionIds = (html) => [...html.matchAll(/data-settings-section="([a-z-]+)"/g)].map(([, id]) => id);

test('the owner sees accounts, consumption, preferences and advanced', () => {
  const { renderSettingsPage } = loadView();
  const html = renderSettingsPage({ consumption: '<consumption-body></consumption-body>' });
  assert.deepEqual(sectionIds(html), ['accounts', 'consumption', 'preferences', 'advanced']);
  assert.match(html, /<accounts-body><\/accounts-body>/);
  assert.match(html, /<consumption-body><\/consumption-body>/);
  assert.match(html, /<transfer-panel><\/transfer-panel>/);
});

test('an unauthenticated reader loses consumption and advanced', () => {
  // Pricing and transfer are owner-only Hub-web surfaces, so neither section
  // exists for an unauthenticated reader; accounts and preferences remain.
  const { renderSettingsPage } = loadView({ authenticated: false });
  const html = renderSettingsPage({ consumption: '<consumption-body></consumption-body>' });
  assert.deepEqual(sectionIds(html), ['accounts', 'preferences']);
  assert.doesNotMatch(html, /<transfer-panel>/);
  assert.doesNotMatch(html, /<consumption-body>/);
});

test('a Hub without accounts hides the accounts section', () => {
  const { renderSettingsPage } = loadView({ capabilities: { hubAccounts: false, pricing: true } });
  const html = renderSettingsPage({ consumption: '<consumption-body></consumption-body>' });
  assert.deepEqual(sectionIds(html), ['consumption', 'preferences', 'advanced']);
});

test('a Hub without pricing hides the consumption section', () => {
  const { renderSettingsPage } = loadView({ capabilities: { hubAccounts: true, pricing: false } });
  const html = renderSettingsPage({ consumption: '<consumption-body></consumption-body>' });
  assert.deepEqual(sectionIds(html), ['accounts', 'preferences', 'advanced']);
});

test('the desktop host renders its device groups and no Hub section', () => {
  // 账号 / 消费 / 偏好 are Hub surfaces: credentials and the shared ledger live on
  // the Hub, so the desktop page is only the device groups. Device transfer is a
  // Hub-web admin operation too, so `advanced` must not appear however the
  // scopes look.
  const { renderSettingsPage } = loadView({ desktop: true });
  const html = renderSettingsPage({ consumption: '<consumption-body></consumption-body>' });
  assert.deepEqual(sectionIds(html), []);
  assert.match(html, /<desktop-settings><\/desktop-settings>/);
  assert.doesNotMatch(html, /<accounts-body>/);
  assert.doesNotMatch(html, /<consumption-body>/);
  assert.doesNotMatch(html, /data-web-settings-form/);
  assert.doesNotMatch(html, /<transfer-panel>/);
  // The chrome header owns the visible description, but the page's own intro
  // must not promise accounts and consumption on a host that renders neither.
  assert.match(html, /<p>settings\.desktopDescription<\/p>/);
  assert.doesNotMatch(html, /page\.settings\.description/);
});

test('the Hub preferences section lists and revokes signed-in devices', () => {
  const { renderSettingsPage } = loadView({
    capabilities: { hubAccounts: true, pricing: true, sessionAuth: true },
    session: { id: 'session-1' },
    sessions: [
      { id: 'session-1', deviceName: 'MacBook', platform: 'desktop', lastSeenAt: '2026-10-22T10:00:00.000Z', current: true },
      { id: 'session-2', deviceName: 'Pixel', platform: 'android', lastSeenAt: '2026-10-21T10:00:00.000Z', current: false }
    ]
  });
  const html = renderSettingsPage();
  assert.match(html, /settings\.sessions/);
  assert.match(html, /MacBook/);
  assert.match(html, /Pixel/);
  assert.match(html, /data-session-revoke="session-1"/);
  assert.match(html, /data-session-revoke="session-2"/);
  assert.match(html, /data-session-revoke-all/);
});

test('the desktop host never renders the Hub device-session list', () => {
  const { renderSettingsPage } = loadView({
    desktop: true,
    capabilities: { hubAccounts: true, pricing: true, sessionAuth: true },
    sessions: [{ id: 'session-1', deviceName: 'MacBook', platform: 'desktop' }]
  });
  const html = renderSettingsPage();
  assert.doesNotMatch(html, /data-session-revoke/);
  assert.doesNotMatch(html, /settings\.sessions/);
});

test('the stored section marks exactly one section active', () => {
  // The rail highlights the section the route asked for; without the marker the
  // page would always open on the first section.
  const { renderSettingsPage } = loadView({ prefs: { managementSection: 'consumption' } });
  const html = renderSettingsPage({ consumption: '<consumption-body></consumption-body>' });
  const active = [...html.matchAll(/data-settings-section="([a-z-]+)"( data-settings-active)?/g)]
    .filter(([, , marker]) => marker)
    .map(([, id]) => id);
  assert.deepEqual(active, ['consumption']);
});

test('the Model Fingerprint section is gated on the versioned Hub capability', () => {
  const capable = { hubAccounts: true, subscriptions: true, pricing: true, hubModelFingerprints: true, modelFingerprintVersion: 1 };
  const { renderSettingsPage, managementSections, normalizeManagementSection } = loadView({
    capabilities: capable,
    prefs: { managementSection: 'model-fingerprints' }
  });
  assert.ok(managementSections().includes('model-fingerprints'));
  assert.equal(normalizeManagementSection('model-fingerprints'), 'model-fingerprints');
  const html = renderSettingsPage({ consumption: '<consumption-body></consumption-body>' });
  assert.deepEqual(sectionIds(html), ['accounts', 'consumption', 'preferences', 'model-fingerprints', 'advanced']);
  assert.match(html, /<fingerprints-body><\/fingerprints-body>/);
  const active = [...html.matchAll(/data-settings-section="([a-z-]+)"( data-settings-active)?/g)]
    .filter(([, , marker]) => marker)
    .map(([, id]) => id);
  assert.deepEqual(active, ['model-fingerprints']);
});

test('an older or unknown Hub version hides Model Fingerprint instead of advertising it', () => {
  for (const capabilities of [
    { hubAccounts: true, subscriptions: true, pricing: true },
    { hubAccounts: true, hubModelFingerprints: true, modelFingerprintVersion: 2 },
    { hubAccounts: true, hubModelFingerprints: 'true', modelFingerprintVersion: 1 }
  ]) {
    const { renderSettingsPage, managementSections, normalizeManagementSection } = loadView({ capabilities });
    assert.ok(!managementSections().includes('model-fingerprints'));
    const html = renderSettingsPage();
    assert.doesNotMatch(html, /data-settings-section="model-fingerprints"/);
    assert.equal(normalizeManagementSection('model-fingerprints'), 'accounts');
  }
});

test('a dedicated Usage tab removes the Management section even with a grant and an old preference', () => {
  const view = loadView({
    desktop: true, presentation: { fingerprintsInUsage: true },
    capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 },
    prefs: { managementSection: 'model-fingerprints' }
  });
  assert.deepEqual(view.managementSections(), []);
  assert.equal(view.normalizeManagementSection('model-fingerprints'), '');
  assert.doesNotMatch(view.renderSettingsPage(), /model-fingerprints|<fingerprints-body>/);
});

test('connected desktop exposes the Model Fingerprint section and deep-link seed independent of web sections', () => {
  const capable = { hubModelFingerprints: true, modelFingerprintVersion: 1 };
  const { renderSettingsPage, managementSections, normalizeManagementSection, isKnownManagementSection } = loadView({
    desktop: true,
    capabilities: capable,
    prefs: { managementSection: 'model-fingerprints' }
  });
  assert.deepEqual(managementSections(), ['model-fingerprints']);
  assert.equal(normalizeManagementSection('model-fingerprints'), 'model-fingerprints');
  assert.equal(normalizeManagementSection('accounts'), 'model-fingerprints');
  assert.ok(isKnownManagementSection('model-fingerprints'));
  const html = renderSettingsPage();
  assert.deepEqual(sectionIds(html), ['model-fingerprints']);
  assert.match(html, /<desktop-settings><\/desktop-settings>/);
  assert.match(html, /data-settings-section="model-fingerprints" data-settings-active/);
});

test('desktop keeps local membership available on older Hubs without showing the Hub-only renderer', () => {
  for (const managementStatus of ['ready', 'loading', 'failed']) {
    const view = loadView({ desktop: true, modelEvidenceAvailable: true, managementStatus, capabilities: {} });
    assert.deepEqual(view.managementSections(), ['model-fingerprints']);
    const html = view.renderSettingsPage();
    assert.match(html, /<desktop-fingerprints\/>/);
    assert.doesNotMatch(html, /<fingerprints-body>/);
  }
});

test('desktop without local checks hides the section when the Hub does not advertise it', () => {
  const { renderSettingsPage, managementSections } = loadView({ desktop: true, capabilities: { hubAccounts: true } });
  assert.deepEqual(managementSections(), []);
  const html = renderSettingsPage();
  assert.deepEqual(sectionIds(html), []);
  assert.match(html, /<desktop-settings><\/desktop-settings>/);
});

test('both hosts read the appearance options from one table', () => {
  // The Hub offers language / theme / currency in 偏好 and the desktop in 显示.
  // Two inline lists is how one surface gains a locale the other does not have,
  // so both views must import the shared table.
  const views = ['settings.js', 'settingsDesktop.js'];
  for (const file of views) {
    const source = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'shared-ui', 'views', file), 'utf8');
    for (const table of ['LANGUAGE_OPTIONS', 'THEME_OPTIONS', 'CURRENCY_OPTIONS']) {
      assert.match(source, new RegExp(`\\b${table}\\b`), `${file} must use the shared ${table}`);
    }
    assert.doesNotMatch(source, /简体中文/, `${file} must not inline a locale list`);
  }
  const data = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'shared-ui', 'core', 'data.js'), 'utf8');
  for (const table of ['LANGUAGE_OPTIONS', 'THEME_OPTIONS', 'CURRENCY_OPTIONS']) {
    assert.match(data, new RegExp(`export const ${table} = Object\\.freeze\\(`), `${table} must be exported once`);
  }
});

test('delayed capabilities never insert a row ahead of device controls or expose unverified features', () => {
  const capabilities = { hubModelFingerprints: true, modelFingerprintVersion: 1 };
  for (const managementStatus of ['loading', 'failed']) {
    for (const desktop of [false, true]) {
      const view = loadView({ desktop, managementStatus, capabilities });
      const html = view.renderSettingsPage();
      assert.deepEqual(sectionIds(html), []);
      assert.match(html, /role="status"/);
      assert.equal(html.includes('data-retry-management'), managementStatus === 'failed');
      assert.equal(html.includes('<desktop-settings>'), desktop);
      assert.equal(view.managementSections().includes('model-fingerprints'), false);
      assert.doesNotMatch(html, /model-fingerprints|<fingerprints-body>/);
    }
  }
  const html = loadView({ desktop: true, capabilities }).renderSettingsPage();
  assert.ok(html.indexOf('<desktop-settings>') < html.indexOf('<desktop-fingerprints/>'));
  assert.doesNotMatch(html, /data-management-status/);
  assert.deepEqual(loadView({ desktop: true, capabilities, authenticated: false }).managementSections(), []);
});

test('a pending or failed connection preserves a known deep link without exposing its controls', () => {
  for (const managementStatus of ['loading', 'failed']) {
    for (const desktop of [false, true]) {
      const view = loadView({ desktop, managementStatus, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } });
      assert.equal(view.normalizeKnownManagementSection('model-fingerprints'), 'model-fingerprints');
      assert.equal(view.normalizeKnownManagementSection('unknown'), desktop ? '' : 'accounts');
      assert.ok(!view.managementSections().includes('model-fingerprints'));
      assert.doesNotMatch(view.renderSettingsPage(), /<fingerprints-body>/);
    }
  }
});
