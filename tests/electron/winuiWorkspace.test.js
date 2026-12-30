'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { startWinUI } = require('../../src/electron/winuiHost');
const { bindWorkspaceActions } = require('../../src/shared-ui/core/presentation');
const { createFingerprintState } = require('../../src/shared-ui/core/modelFingerprintActions');
const { t } = require('../../src/shared-ui/core/i18n');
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

test('WinUI blocks new fingerprint checks during a worker pause and keeps active runs accessible', () => {
  const { state, page, registry } = fixture();
  const calls = [];
  bindWorkspaceActions({ fingerprints: (...args) => calls.push(args) });
  state.authorization = { authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } };
  const mf = {
    ...createFingerprintState(),
    options: { ready: true },
    profiles: [{ id: 'p', name: 'Demo' }, { id: 'q', name: 'Active', activeRunId: 'r' }],
    runConfirm: { profileName: 'Demo', chargeChecked: true, plan: { requests: 1, outputUnits: 128 } }
  };
  state.modelFingerprints = mf;
  function controls() {
    state.prefs.limitTab = 'profiles';
    const { cards } = page('accounts');
    const profiles = cards.find(card => card.title === t('en', 'management.section.modelFingerprints'));
    const submit = cards.flatMap(card => card.buttons || []).find(button => button.title === t('en', 'fingerprints.run.confirm'));
    return { profiles, submit };
  }
  const initial = controls();
  assert.equal(initial.submit.disabled, false);
  mf.status = { ready: false, workerReady: false, executionState: 'paused', asOf: '2026-12-22T00:00:15Z' };
  registry.invoke(initial.submit.key);
  registry.invoke(initial.profiles.rows[0].menu.find(action => action.title === t('en', 'fingerprints.runNow')).key);
  const { profiles, submit } = controls();
  assert.equal(profiles.note, t('en', 'fingerprints.execution.workerUnavailable'));
  assert.equal(submit.disabled, true);
  assert.ok(!profiles.rows[0].menu.some(action => action.title === t('en', 'fingerprints.runNow')));
  registry.invoke(submit.key);
  assert.deepEqual(calls, []);
  registry.invoke(profiles.rows[1].menu.find(action => action.title === t('en', 'fingerprints.joinActiveRun')).key);
  assert.deepEqual(calls, [['open-run', { runId: 'r' }]]);
  mf.status = { ready: true, workerReady: true, executionState: 'ready', asOf: '2026-12-22T00:00:30Z' };
  const resumed = controls();
  assert.equal(resumed.submit.disabled, false);
  assert.ok(resumed.profiles.rows[0].menu.some(action => action.title === t('en', 'fingerprints.runNow')));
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

test('native trend colours survive ranking changes and isolation without losing unknown dates', () => {
  const { state, page } = fixture('zh-CN');
  const byClient = Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['tool' + i, { tokens: i + 1 }]));
  state.history.daily = [
    { date: '2026-03-01', tokens: 55, perClient: byClient },
    { date: '2026-03-02', tokens: 0, analysisUnknown: true },
    { date: '2026-03-03', tokens: 0 }
  ];
  const first = page('trends').cards[0];
  assert.equal(first.plot.week, '按周');
  assert.equal(first.plot.month, '按月');
  assert.equal(new Set(first.rows.map(row => row.color)).size, 9);
  assert.equal(first.rows.at(-1).color, 8);
  assert.deepEqual(first.points.map(p => p.value), [55, null, 0]);
  assert.equal(first.points[0].parts.reduce((sum, part) => sum + part), 55);
  byClient.tool8.tokens = 11;
  state.history.daily[0].tokens = 57;
  const second = page('trends').cards[0];
  assert.equal(second.rows[0].color, first.rows[1].color);
  assert.equal(second.rows[1].color, first.rows[0].color);
  assert.deepEqual(second.plot.series, second.rows.map(({ title, color }) => ({ title, color })));
  state.trendsIsolatedSeries = 'tool9';
  const isolated = page('trends').cards[0];
  assert.equal(isolated.plot.color, first.rows[0].color);
  assert.deepEqual(isolated.points.map(p => p.value), [10, null, 0]);
  assert.deepEqual(isolated.plot.series, []);
  state.desktopSettings.reduceMotion = 'on';
  const cost = page('trends', { trendsMetric: 'cost', currency: 'CNY' });
  assert.equal(cost.reduceMotion, true);
  assert.equal(cost.cards[0].plot.currency.symbol, '¥');
  assert.ok(cost.cards[0].points.every(p => p.value === null));
});

test('native selection receipts follow rapid actions and reject stale record commands', () => {
  const { createController } = require('../../src/electron/renderer/platform/winui/controller');
  const { page, model, chrome, state } = fixture();
  const events = [];
  let receive;
  const controller = createController({
    publishWorkspace: frame => events.push(frame),
    onWorkspaceEvent: fn => { receive = fn; }
  });
  controller.mount({ own() {} });
  page('overview');
  controller.presentation.chrome(chrome);
  const paint = () => controller.presentation.views[state.prefs.view](model);
  const calls = [];
  bindWorkspaceActions({
    selectPeriod(value) { chrome.periods.selected = value; paint(); },
    navigate(view) { state.prefs.view = view; paint(); },
    selectListRow(row) { calls.push(row); }
  });
  paint();
  const nav = events[0].nav;
  const invoke = (selection, key, value) => receive({ type: 'command', selection, view: 'overview', key, value });
  invoke(1, 'period', 'yesterday');
  invoke(2, 'period', 'week');
  invoke(3, nav.find(r => r.value === 'usage').key);
  invoke(4, nav.find(r => r.value === 'devices').key);
  invoke(5, events.at(-1).cards[0].rows[0].key);
  assert.deepEqual(events.map(f => f.selection), [0, 1, 2, 3, 4, 5]);
  assert.equal(events.at(-1).view, 'devices');
  assert.equal(events.at(-1).quiet, true);
  assert.deepEqual(calls, []);
});

test('native pages forward resolvedTheme for system preference and explicit overrides', () => {
  const { state, page } = fixture();
  state.desktopSettings.resolvedTheme = 'dark';
  const systemDark = page('overview', { theme: 'system' });
  assert.equal(systemDark.theme, 'system');
  assert.equal(systemDark.resolvedTheme, 'dark');

  state.desktopSettings.resolvedTheme = 'light';
  const systemLight = page('overview', { theme: 'system' });
  assert.equal(systemLight.theme, 'system');
  assert.equal(systemLight.resolvedTheme, 'light');

  const forcedDark = page('settings', { theme: 'dark' });
  assert.equal(forcedDark.theme, 'dark');
  assert.equal(forcedDark.resolvedTheme, 'dark');

  const forcedLight = page('settings', { theme: 'light' });
  assert.equal(forcedLight.theme, 'light');
  assert.equal(forcedLight.resolvedTheme, 'light');

  delete state.desktopSettings.resolvedTheme;
  const fallbackSystem = page('overview', { theme: 'system' });
  assert.equal(fallbackSystem.theme, 'system');
  assert.equal(fallbackSystem.resolvedTheme, undefined);
});

test('WinUI host tracks client bounds, maximized state, and transition curtain handoff', async () => {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill() {} });
  const win = Object.assign(new EventEmitter(), { isDestroyed: () => false, webContents: new EventEmitter() });
  const frames = [];
  const persisted = [];
  const commands = [];
  win.webContents.send = (_ch, msg) => commands.push(msg);
  child.stdin.on('data', chunk => {
    for (const line of chunk.toString().split('\n').filter(Boolean)) frames.push(JSON.parse(line));
  });
  const session = startWinUI(win, {
    launch: () => child,
    fallback: () => assert.fail('unexpected fallback'),
    bounds: { x: 150, y: 120, width: 1770, height: 1170 },
    maximized: true,
    entering: true,
    resolvedTheme: 'dark',
    toDips: rect => ({
      x: Math.round(rect.x / 1.5),
      y: Math.round(rect.y / 1.5),
      width: Math.round(rect.width / 1.5),
      height: Math.round(rect.height / 1.5)
    }),
    onBounds: dips => persisted.push(dips)
  });

  assert.deepEqual(frames[0], {
    type: 'init',
    x: 150,
    y: 120,
    width: 1770,
    height: 1170,
    maximized: true,
    entering: true,
    resolvedTheme: 'dark'
  });
  assert.equal(session.maximized, true);
  assert.deepEqual(session.windowState().bounds, { x: 100, y: 80, width: 1180, height: 780 });

  const receive = message => child.stdout.write(JSON.stringify(message) + '\n');
  receive({ type: 'ready' });
  session.setTransition('reveal');
  assert.deepEqual(frames.at(-1), { type: 'transition', state: 'reveal' });

  // Restored bounds persist and update windowState; maximized updates keep normal bounds without persisting.
  receive({ type: 'bounds', x: 300, y: 180, width: 1920, height: 1200, maximized: false });
  assert.equal(session.maximized, false);
  assert.deepEqual(persisted, [{ x: 200, y: 120, width: 1280, height: 800 }]);
  receive({ type: 'bounds', x: 300, y: 180, width: 1920, height: 1200, maximized: true });
  assert.equal(session.maximized, true);
  assert.equal(persisted.length, 1);
  assert.deepEqual(session.windowState().bounds, { x: 200, y: 120, width: 1280, height: 800 });

  // Leaving transition suppresses further commands and resolves on transitionAck after bounds flush.
  const leavingPromise = session.setTransition('leaving');
  assert.deepEqual(frames.at(-1), { type: 'transition', state: 'leaving' });
  receive({ type: 'command', key: 'refresh' });
  assert.equal(commands.length, 0);
  receive({ type: 'bounds', x: 330, y: 210, width: 1950, height: 1230, maximized: true });
  receive({ type: 'transitionAck', scrollTop: 213, focusSurface: true });
  assert.deepEqual(await leavingPromise, { scrollTop: 213, focusSurface: true });
  assert.deepEqual(session.windowState(), {
    bounds: { x: 220, y: 140, width: 1300, height: 820 },
    physicalBounds: { x: 330, y: 210, width: 1950, height: 1230 },
    maximized: true
  });

  // Cancelling re-enables command dispatch.
  session.setTransition('cancel');
  assert.deepEqual(frames.at(-1), { type: 'transition', state: 'cancel' });
  receive({ type: 'command', key: 'refresh' });
  assert.equal(commands.length, 1);
  win.emit('closed');
});

test('WinUI separates pending, failed and genuinely empty calendar windows', () => {
  const { page, state, period } = fixture();
  period.unresolved = true;
  period.totalTokens = 0;
  for (const view of ['overview', 'usage', 'devices']) {
    state.presetRangeFailedKey = '';
    const pending = page(view, { period: 'yesterday' });
    assert.ok(pending.loading);
    assert.equal(pending.metrics, undefined);
    state.presetRangeFailedKey = 'yesterday';
    const failure = page(view);
    assert.ok(failure.notice);
    assert.equal(failure.buttons[0].key, JSON.stringify(['selectPeriod', 'yesterday']));
  }
  period.unresolved = false;
  assert.equal(page('overview').metrics[0].value, '0');
});

test('WinUI channel evidence keeps run actions and reference choices scoped to the current report', () => {
  const { state, page, registry } = fixture();
  const calls = [];
  bindWorkspaceActions({ fingerprints: (...args) => calls.push(args) });
  state.prefs.limitTab = 'profiles'; state.authorization = { authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } };
  const recent = [
    { id: 'earlier', at: '2026-12-22T08:00:00Z', ok: true, behavior: 'consistent' },
    { id: 'latest', at: '2026-12-23T08:00:00Z', ok: true, behavior: 'drift_candidate', changedTasks: [1, 2, 4, 6] }
  ];
  state.modelFingerprints = {
    tab: 'insights', options: { insightsVersion: 1 }, insightReferenceId: 'pinned', loading: {}, errors: {},
    profiles: [{ id: 'source', name: 'Direct', expectedModel: 'atlas', referenceId: 'pinned', apiKey: 'never-copy' }],
    insights: {
      days: 14, reference: { id: 'pinned', host: 'example.test', expectedModel: 'atlas', comparable: 6, review: 'drift_candidate' },
      items: [{
        name: 'Gateway', profileId: 'other', expectedModel: 'atlas', comparison: 'compatible',
        recipe: 'comparison_v1', runs: 2, successful: 2, matching: 8, comparable: 12, timedRequests: 16,
        meteredRuns: 0, alternating: null, taskAgreement: [{ task: 1, matching: 1, comparable: 2 }], recent
      }]
    }
  };
  const comparison = () => page('accounts').cards.find(card => card.settings?.[0]?.id === 'fp-insight-reference');
  const card = comparison();
  assert.match(card.note, /diverged/);
  assert.match(card.rows[0].note, /Task 1 1\/2/);
  assert.doesNotMatch(JSON.stringify(card), /never-copy|NaN|undefined/);
  const [latest, earlier] = card.rows[0].menu;
  assert.match(latest.title, /1, 2, 4, 6/);
  registry.invoke(card.settings[0].key, 'unknown');
  registry.invoke(card.settings[0].key, 'pinned');
  registry.invoke(latest.key);
  recent.pop();
  comparison();
  registry.invoke(latest.key);
  registry.invoke(earlier.key);
  state.modelFingerprints.options = {};
  assert.equal(comparison(), undefined);
  registry.invoke(earlier.key);
  assert.deepEqual(calls, [
    ['set-insight-reference', 'pinned'],
    ['open-run', { runId: 'latest' }],
    ['open-run', { runId: 'earlier' }]
  ]);
});
