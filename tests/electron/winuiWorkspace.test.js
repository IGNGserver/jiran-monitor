'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { startWinUI } = require('../../src/electron/winuiHost');
const { bindWorkspaceActions } = require('../../src/shared-ui/core/presentation');
const { fixture } = require('../helpers/winuiFixture');

function host() {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill() {} });
  const win = Object.assign(new EventEmitter(), { isDestroyed: () => false, webContents: new EventEmitter() });
  const frames = [];
  let fallbacks = 0;
  child.stdin.on('data', chunk => frames.push(JSON.parse(chunk.toString())));
  const session = startWinUI(win, { launch: () => child, fallback: () => fallbacks++, bounds: { width: 1180, height: 780 } });
  const receive = type => child.stdout.write(JSON.stringify({ type }) + '\n');
  return { win, child, session, frames, receive, fallbacks: () => fallbacks };
}

test('WinUI waits for a painted page, handles minimize and tray reveal, and retires before the next owner', () => {
  const { win, child, session, frames, receive, fallbacks } = host();
  session.show();
  assert.equal(session.visible, false);
  assert.deepEqual(frames.map(f => f.type), ['init']);
  session.publish({ type: 'page' });
  receive('ready');
  receive('shown');
  assert.equal(session.visible, true);
  receive('minimized');
  assert.equal(session.visible, false);
  receive('shown');
  session.hide();
  receive('shown');
  assert.equal(session.visible, false);
  session.show();
  receive('shown');
  assert.equal(session.visible, true);
  win.emit('closed');
  child.emit('exit');
  assert.equal(fallbacks(), 0);
  assert.deepEqual(frames.map(f => f.type), ['init', 'page', 'show', 'hide', 'show']);
});

test('native crash recovers once and cannot dispatch stale commands', () => {
  const { child, receive, fallbacks, win } = host();
  let invoked = 0;
  win.webContents.send = () => invoked++;
  receive('command');
  receive('ready');
  receive('command');
  child.emit('error', Error('unavailable'));
  child.emit('exit');
  receive('command');
  assert.equal(fallbacks(), 1);
  assert.equal(invoked, 1);
});

test('all supported locales produce typed native pages without leaking raw data', () => {
  for (const locale of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko']) {
    const { state, page } = fixture(locale);
    state.desktopSettings.hubSecret = 'never-copy';
    state.desktopSettings.hubSecretConfigured = true;
    state.stats.devices[0].privateDiagnostic = 'never-copy';
    const home = page('overview');
    assert.equal(home.cards.length, 6);
    assert.equal(home.cards[0].points.length, 14);
    assert.equal(home.cards[5].points.length, 90);
    assert.equal(page('usage', { usageTab: 'tools', selectedToolId: 'codex' }).detail.rows.at(-1).percent, 100);
    assert.equal(page('usage', { usageTab: 'models', selectedModelId: 'gpt-5.4' }).detail.title, 'gpt-5.4');
    assert.equal(page('usage', { usageTab: 'sessions', selectedSessionId: 'example' }).detail.rows.at(-1).title, 'gpt-5.4');
    assert.equal(page('trends').cards[0].points.length, 30);
    assert.equal(page('limits').cards.length, 2);
    const devices = page('devices', { selectedDeviceId: 'demo0' });
    assert.equal(devices.detail.title, 'Workstation');
    const preferences = page('settings');
    assert.ok(preferences.cards.at(-1).settings.some(item => item.kind === 'password'));
    assert.doesNotMatch(JSON.stringify([preferences, devices, home]), /never-copy/);
  }
});

test('the native action registry only accepts current settings and current device identities', () => {
  const { state, page, registry } = fixture();
  const calls = [];
  bindWorkspaceActions({ changeSetting: (...args) => calls.push(args), selectListRow: row => calls.push(row) });
  const settings = page('settings');
  const field = settings.cards[0].settings.find(field => field.id === 'windowSurface');
  registry.invoke(field.key, 'unknown');
  registry.invoke(field.key, 'regular');
  const devices = page('devices');
  const command = devices.cards[0].rows.find(item => item.title === 'Workstation').key;
  registry.invoke(field.key, 'mica');
  state.stats.devices.reverse();
  page('devices');
  registry.invoke(command);
  state.stats.devices.pop();
  page('devices');
  registry.invoke(command);
  assert.deepEqual(calls, [['windowSurface', 'regular'], { selectDevice: 'demo0' }]);
});

test('overview ranks device totals within the current analysis filter', () => {
  const { state, page } = fixture();
  state.stats.devices[0].periods.today.clients = { codex: 400, claude: 300 };
  state.stats.devices[1].periods.today.clients = { codex: 200, claude: 500 };
  assert.deepEqual(page('overview', { analysisClient: 'codex' }).cards[3].rows.map(r => [r.title, r.value]),
    [['Workstation', '400'], ['Laptop', '200']]);
});

test('native activity preserves gaps and distinguishes zero from an unavailable reading', () => {
  const { state, page } = fixture();
  state.history.daily = [
    { date: '2026-12-01', tokens: 10 }, { date: '2026-12-02', tokens: 0 },
    { date: '2026-12-03', tokens: null }, { date: '2026-12-05', tokens: 20 }
  ];
  const points = page('overview').cards[0].points;
  assert.deepEqual(points.map(p => p.value), [10, 0, null, 20]);
  assert.equal(points.at(-1).gap, true);
});

test('detail loading and retries keep navigation available without stale metrics', () => {
  const { page, registry } = fixture();
  const status = page('usage', { usageTab: 'sessions' }, 'loading');
  assert.ok(status.loading);
  assert.equal(status.metrics, undefined);
  assert.equal(status.nav.length, 6);
  const error = page('usage', {}, 'error');
  let retries = 0;
  bindWorkspaceActions({ retryDetail: () => retries++ });
  registry.invoke(error.buttons[0].key);
  page('settings');
  registry.invoke(error.buttons[0].key);
  assert.equal(retries, 1);
});

test('native sessions hide a stale remote query and preserve the opened local detail', () => {
  const { state, page } = fixture();
  state.sessionAnalytics = { enabled: true, stale: true, rows: [
    { key: 'other', totalTokens: 50, client: 'codex' }
  ] };
  const result = page('usage', { usageTab: 'sessions', selectedSessionId: 'example' });
  assert.deepEqual(result.cards[0].rows, []);
  assert.equal(result.detail.rows.at(-1).title, 'gpt-5.4');
});
