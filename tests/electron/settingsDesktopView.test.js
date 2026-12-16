'use strict';

// The desktop settings surface is deliberately small: 显示 / 行为 / 连接.
// These tests pin the mapping from form field to settings key, because a
// renamed field cannot silently stop persisting a choice.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { windowAppearance } = require('../../src/electron/windowAppearance');
const { installDom } = require('../helpers/domShim');

const viewPath = path.join(__dirname, '..', '..', 'src', 'shared-ui', 'views', 'settingsDesktop.js');

// The module is browser ESM; evaluate it with its import graph stubbed so the
// test stays a pure unit test of the field mapping.
function loadView(state = {}) {
  installDom(globalThis);
  const source = fs.readFileSync(viewPath, 'utf8')
    .replace("import { localEvidence } from '../core/modelTrace.js';", 'const localEvidence = state => state.monitor;')
    .replace("import { monitorTools } from './trace.js';", 'const monitorTools = () => "";')
    .replace("import { sectionHeading } from './sections.js';", 'const sectionHeading = (title) => "<h2>" + escapeHtml(title) + "</h2>";')
    .replace(/^import \{[\s\S]*?\} from '\.\.\/core\/viewContext\.js';/m, `
      const tr = (key) => key;
      const escapeHtml = (value) => String(value ?? '')
        .replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
      const settingsOptionList = (options, selected) => options
        .map(([value, label]) => \`<option value="\${value}"\${String(value) === String(selected) ? ' selected' : ''}>\${label}</option>\`)
        .join('');
      // The update panel renders only what the main process pushed,
      // so the stub reports whatever the test provides.
      const appState = () => (${JSON.stringify({
    desktopAppUpdate: null, ...state
  })});
    `)
    .replace(/^import \{[\s\S]*?\} from '\.\.\/core\/data\.js';/m, `
      const LANGUAGE_OPTIONS = [['auto', 'Auto'], ['en', 'English'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['ja', '日本語'], ['ko', '한국어']];
      const THEME_OPTIONS = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
      const CURRENCY_OPTIONS = [['USD', 'USD'], ['CNY', 'CNY'], ['TWD', 'TWD'], ['HKD', 'HKD']];
    `);
  const factory = new Function(`${source.replace(/^export /gm, '')}
    return {
      renderDesktopSettings,
      readDesktopSettingsPatch,
      appUpdateToastText,
      appUpdateInstallErrorText
    };`);
  return factory();
}

test('the three groups render and no legacy group remains', () => {
  const { renderDesktopSettings } = loadView();
  const html = renderDesktopSettings({ hubMode: 'client' }, { platform: 'win32', loginItemSupported: true, windowSurfaces: ['regular', 'mica'] });
  for (const id of ['display', 'behaviour', 'connection']) {
    assert.ok(html.includes(`data-desktop-group="${id}"`), `the ${id} group exists`);
  }
  for (const legacy of ['collection', 'engine', 'export', 'appearance', 'limitsDisplay', 'general', 'device', 'preferences', 'advanced']) {
    assert.ok(!html.includes(`data-desktop-group="${legacy}"`), `the ${legacy} group is gone`);
  }
});

test('every retained settings key has a form control', () => {
  const { renderDesktopSettings } = loadView();
  const html = renderDesktopSettings({
    hubUrl: '', hubMode: 'client', deviceId: 'box'
  }, { platform: 'win32', loginItemSupported: true, windowSurfaces: ['regular', 'mica'] });

  const required = [
    'language', 'theme', 'currency', 'windowSurface', 'reduceMotion',
    'startAtLogin', 'startHidden', 'closeToTray', 'updateChannel',
    'hubMode', 'hubUrl', 'allowInsecureHubHttp', 'deviceId'
  ];
  const missing = required.filter((key) => !html.includes(`name="${key}"`));
  assert.deepEqual(missing, [], `settings with no control: ${missing.join(', ')}`);
  assert.ok(html.includes('data-desktop-action="check-updates"'), 'a check-for-updates button exists');
  assert.ok(!html.includes('data-desktop-action="download-install-update"'),
    'the install action stays hidden until the pushed state has an update');
});

test('device ID is blank by default and connection errors have a persistent recovery surface', () => {
  const { renderDesktopSettings } = loadView();
  const html = renderDesktopSettings({ hubMode: 'client', deviceId: '' }, { platform: 'win32', loginItemSupported: true, windowSurfaces: ['regular', 'mica'] });
  assert.match(html, /name="deviceId"[^>]*value=""/);
  assert.match(html, /name="deviceId"[^>]*placeholder="desktop\.settings\.deviceIdHint"/);
  assert.match(html, /data-desktop-connection-error/);
  assert.match(html, /data-desktop-connection-message/);
  assert.match(html, /data-desktop-action="recover-sync"/);
});

test('every desktop switch emits a real checked state for the Fluent component', () => {
  const { renderDesktopSettings } = loadView();
  const html = renderDesktopSettings({
    hubMode: 'client',
    startAtLogin: true,
    startHidden: false,
    closeToTray: true,
    allowInsecureHubHttp: true
  }, { platform: 'win32', loginItemSupported: true, windowSurfaces: ['regular', 'mica'] });
  assert.match(html, /id="desktop-setting-startAtLogin"[^>]*checked/);
  assert.match(html, /id="desktop-setting-closeToTray"[^>]*checked/);
  assert.match(html, /id="desktop-setting-allowInsecureHubHttp"[^>]*checked/);
  assert.doesNotMatch(html, /id="desktop-setting-startHidden"[^>]*checked/);
});

test('hub-owned fields are offered only in hub mode', () => {
  const { renderDesktopSettings } = loadView();
  const client = renderDesktopSettings({ hubMode: 'client' }, { platform: 'linux', loginItemSupported: true });
  for (const key of ['hubUrl', 'allowInsecureHubHttp', 'deviceId']) {
    assert.ok(client.includes(`name="${key}"`), `${key} appears in hub mode`);
  }
  const local = renderDesktopSettings({ hubMode: 'local' }, { platform: 'linux', loginItemSupported: true });
  for (const key of ['hubUrl', 'allowInsecureHubHttp', 'deviceId']) {
    assert.ok(!local.includes(`name="${key}"`), `${key} is hidden in local mode`);
  }
  assert.ok(local.includes('name="hubMode"'), 'the mode toggle itself always shows');
});

test('the interface style dropdown follows the host and hides single-choice menus', () => {
  const { renderDesktopSettings } = loadView();
  for (const context of [
    { platform: 'linux' },
    { platform: 'win32', osRelease: '10.0.22621' },
    { platform: 'win32', osRelease: '10.0.19045' },
    { platform: 'darwin', osRelease: '25.1', liquidSupported: true },
    { platform: 'darwin', osRelease: '24.6' }
  ]) {
    const { options, read } = windowAppearance(context);
    const html = renderDesktopSettings({ windowSurface: read() }, { windowSurfaces: options });
    assert.equal(html.includes('name="windowSurface"'), options.length > 1);
    for (const id of ['regular', 'transparent', 'acrylic', 'mica', 'vibrancy', 'liquid-glass']) {
      assert.equal(html.includes('value="' + id + '"'), options.length > 1 && options.includes(id));
    }
    if (options.length > 1) assert.ok(html.includes('value="' + read() + '" selected'));
  }
});

test('start at login is hidden when the platform has no login item', () => {
  const { renderDesktopSettings } = loadView();
  const unsupported = renderDesktopSettings({}, { platform: 'linux', loginItemSupported: false });
  assert.ok(!unsupported.includes('name="startAtLogin"'), 'a control that cannot work must not be offered');
  assert.ok(!unsupported.includes('name="startHidden"'), 'silent start presupposes a login item');
});

test('reading the form back produces the right value types', () => {
  const { renderDesktopSettings, readDesktopSettingsPatch } = loadView();
  const html = renderDesktopSettings({ hubMode: 'client', deviceId: 'box' }, { platform: 'linux', loginItemSupported: true });
  assert.ok(html.length > 0);

  const fields = [
    ['startAtLogin', 'checkbox', true], ['closeToTray', 'checkbox', false],
    ['updateChannel', 'text', 'preview'],
    ['deviceId', 'text', ' renamed '], ['hubUrl', 'text', ' http://hub:17321 ']
  ];
  const nodes = fields.map(([name, type, value]) => ({ name, type, value: String(value), checked: value === true }));
  const form = {
    querySelector(selector) {
      if (selector === '[name="windowSurface"]') return { value: 'regular' };
      if (selector === '[name="language"]') return { value: 'zh-CN' };
      if (selector === '[name="reduceMotion"]') return { value: 'on' };
      if (selector === '[name="theme"]') return { value: 'dark' };
      if (selector === '[name="currency"]') return { value: 'CNY' };
      if (selector === 'fluent-radio-group[name="hubMode"]') return { value: 'client' };
      const m = /^\[name="([^"]+)"\]$/.exec(selector);
      if (m) return nodes.find((n) => n.name === m[1]) || null;
      return null;
    },
    querySelectorAll: () => []
  };

  const patch = readDesktopSettingsPatch(form);
  assert.equal(patch.startAtLogin, true, 'checkboxes read as booleans');
  assert.equal(patch.closeToTray, false);
  assert.equal(patch.deviceId, 'renamed', 'text fields are trimmed');
  assert.equal(patch.hubUrl, 'http://hub:17321');
  assert.equal(patch.updateChannel, 'preview');
  assert.equal(patch.hubMode, 'client');
  assert.equal(patch.language, 'zh-CN');
  assert.equal(patch.reduceMotion, 'on');
  assert.equal(patch.theme, 'dark', 'the appearance keys the Hub keeps in 偏好 persist here');
  assert.equal(patch.currency, 'CNY');
  assert.equal(patch.windowSurface, 'regular');
});

test('the surface control round-trips through the dropdown', () => {
  const { readDesktopSettingsPatch } = loadView();
  const formFor = (value) => ({
    querySelector: (selector) => (selector === '[name="windowSurface"]' ? { value } : null),
    querySelectorAll: () => []
  });
  for (const value of ['regular', 'mica', 'liquid-glass']) {
    assert.equal(readDesktopSettingsPatch(formFor(value)).windowSurface, value);
  }
  assert.equal(readDesktopSettingsPatch(formFor('')).windowSurface, undefined);
});

test('the update panel shows the channel and only offers an install that can work', () => {
  const { renderDesktopSettings } = loadView({
    desktopAppUpdate: {
      currentVersion: '1.4.3', installedChannel: 'preview', channel: 'stable',
      latest: { version: '1.2.1', prerelease: false }, hasUpdate: false, currentAhead: true,
      downloaded: false, installSupported: true, lastCheckedAt: '2026-10-25T12:00:00Z'
    }
  });
  const html = renderDesktopSettings({ updateChannel: 'stable' }, { platform: 'win32' });
  assert.match(html, /data-desktop-action="check-updates"/);
  assert.match(html, /name="updateChannel"/);
  assert.match(html, /value="stable" selected/);
  assert.match(html, /desktop\.settings\.currentVersion/);
  assert.match(html, /desktop\.settings\.latestVersion/);
  assert.match(html, /desktop\.settings\.prereleaseNotice/);
  assert.match(html, /data-desktop-action="switch-to-prerelease-channel"/);
  assert.doesNotMatch(html, /data-desktop-action="download-install-update"/,
    'no install action while the channel has nothing newer to install');

  const available = loadView({
    desktopAppUpdate: {
      currentVersion: '1.0.0', installedChannel: 'stable', channel: 'stable',
      latest: { version: '1.2.1', prerelease: false }, hasUpdate: true, currentAhead: false,
      downloaded: false, installSupported: true
    }
  }).renderDesktopSettings({ updateChannel: 'stable' }, { platform: 'win32' });
  assert.match(available, /data-desktop-action="download-install-update"/);
  assert.match(available, /desktop\.settings\.downloadInstallUpdate/);
  assert.match(available, /desktop\.settings\.latestVersion/);

  const blocked = loadView({
    desktopAppUpdate: {
      currentVersion: '1.0.0', installedChannel: 'stable', channel: 'stable',
      latest: { version: '1.2.1', prerelease: false }, hasUpdate: true,
      downloaded: false, installSupported: false, installSupportReason: 'windows-portable'
    }
  }).renderDesktopSettings({ updateChannel: 'stable' }, { platform: 'win32' });
  assert.doesNotMatch(blocked, /data-desktop-action="download-install-update"/);
  assert.match(blocked, /data-desktop-action="open-release-page"/);
  assert.match(blocked, /desktop\.settings\.installBlockedWindowsPortable/);
});

test('the manual-check toast and install errors share the panel wording', () => {
  const { appUpdateToastText, appUpdateInstallErrorText } = loadView();
  assert.equal(appUpdateToastText({ lastError: 'boom', lastErrorKind: 'timeout' }), 'desktop.settings.updateErrorTimeout');
  assert.equal(appUpdateToastText({
    hasUpdate: true, latest: { version: '1.1.0', prerelease: false }
  }), 'desktop.settings.updateAvailableWithVersion');
  assert.equal(appUpdateToastText({
    latest: { version: '1.0.0', prerelease: false }, hasUpdate: false
  }), 'desktop.settings.upToDate');
  assert.equal(appUpdateToastText({
    noChannelRelease: true, channel: 'stable'
  }), 'desktop.settings.noChannelRelease');
  assert.equal(appUpdateInstallErrorText({ installErrorKind: 'channel-mismatch' }), 'desktop.settings.installErrorChannelMismatch');
  assert.equal(appUpdateInstallErrorText({}), 'desktop.settings.installErrorUnknown');
});

test('desktop switch rows use clickable labels, mode toggles carry selected state, and primary actions use primary-btn', () => {
  const { renderDesktopSettings } = loadView({
    desktopAppUpdate: {
      currentVersion: '1.0.0', installedChannel: 'stable', channel: 'stable',
      latest: { version: '1.2.1', prerelease: false }, hasUpdate: true,
      downloaded: false, installSupported: true
    }
  });
  const html = renderDesktopSettings({ hubMode: 'client' }, { platform: 'win32', loginItemSupported: true, windowSurfaces: ['regular', 'mica'] });
  assert.match(html, /<label class="desktop-setting-switch-row" for="desktop-setting-startAtLogin">\s*<span class="desktop-setting-switch-copy">/);
  for (const [, inner] of html.matchAll(/<label class="desktop-setting-switch-row"[^>]*>([\s\S]*?)<\/label>/g)) {
    assert.doesNotMatch(inner, /<div/, 'switch row labels must contain only phrasing elements');
  }
  assert.match(html, /<label class="mode-toggle" for="hub-mode-local">/);
  assert.match(html, /<label class="mode-toggle selected" for="hub-mode-client">/);
  assert.match(html, /<fluent-button appearance="primary" type="button" class="primary-btn" data-desktop-action="download-install-update"/);
  assert.match(html, /<fluent-button appearance="primary" type="button" class="primary-btn" data-desktop-action="recover-sync"/);
  assert.match(html, /id="desktop-hub-secret-input"[^>]*data-hub-secret-input/);
});

test('macOS 27 layout follows the device until an explicit switch choice', () => {
  const mac = osRelease => windowAppearance({ platform: 'darwin', osRelease, liquidSupported: true });
  assert.equal(mac('25.3').macos27Style(), false);
  assert.equal(mac('25.3').macos27Style({ macos27Style: true }), true);
  assert.equal(mac('26.0').macos27Style(), true);
  assert.equal(mac('26.3').macos27Style({ macos27Style: null }), true);
  assert.equal(mac('26.3').macos27Style({ macos27Style: false }), false);
  assert.equal(mac('26.3').macos27Style({ windowSurface: 'vibrancy', macos27Style: true }), false);
  assert.equal(mac('24.5').macos27Style({ macos27Style: true }), false);
  assert.equal(windowAppearance({ platform: 'linux' }).macos27Style({ macos27Style: true }), false);
});

test('only a Liquid Glass switch change persists the macOS 27 override', () => {
  const { renderDesktopSettings, readDesktopSettingsPatch } = loadView();
  const info = { platform: 'darwin', effectiveWindowSurface: 'liquid-glass' };
  const settings = { macos27Style: true };
  assert.match(renderDesktopSettings(settings, info), /<fluent-switch [^>]*name="macos27Style"[^>]*aria-describedby="[^"]+" checked>/);
  for (const effectiveWindowSurface of ['vibrancy', 'regular']) {
    assert.doesNotMatch(renderDesktopSettings(settings, { ...info, effectiveWindowSurface }), /name="macos27Style"/);
  }
  for (const checked of [false, true]) {
    const form = { querySelector: selector => selector === '[name="macos27Style"]' ? { checked } : null };
    assert.deepEqual(readDesktopSettingsPatch(form, 'theme'), {});
    assert.deepEqual(readDesktopSettingsPatch(form, 'macos27Style'), { macos27Style: checked });
  }
});

test('fallback retains the saved choice without resubmitting it on ordinary edits', () => {
  const { renderDesktopSettings, readDesktopSettingsPatch } = loadView();
  const form = { querySelector: key => key === '[name="windowSurface"]' ? { value: 'mica' } : null };
  assert.deepEqual(readDesktopSettingsPatch(form, 'currency'), {});
  assert.deepEqual(readDesktopSettingsPatch(form, 'windowSurface'), { windowSurface: 'mica' });
  assert.match(renderDesktopSettings({ windowSurface: 'mica', effectiveWindowSurface: 'regular' },
    { platform: 'win32', windowSurfaces: ['regular', 'mica'] }), /data-desktop-action="retry-surface"/);
});
