'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../src/electron/main.js'), 'utf8');

function functionSource(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}' && --depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`Unbalanced ${name}`);
}

function harness(platform = 'darwin') {
  const sent = [];
  const timers = new Set();
  const windowState = { visible: false, minimized: false, trayIdle: false };
  const mainWindow = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isVisible: () => windowState.visible,
    isMinimized: () => windowState.minimized,
    webContents: { send: (channel, payload) => sent.push({ channel, payload }) }
  });
  const context = vm.createContext({
    mainWindow,
    process: { platform },
    pausedMacWindows: new WeakSet(),
    clearHiddenWindowIdleTeardown() { windowState.trayIdle = false; },
    armHiddenWindowIdleTeardown() { windowState.trayIdle = true; },
    settings: { exportAutoEnabled: false },
    latestStats: null,
    pendingPush: null,
    pendingStatsPush: null,
    pendingPushTimer: null,
    pendingPushHistoryRevision: null,
    statsPushDeferred: false,
    healthPushDeferred: false,
    deferredStatsCompose: null,
    PUSH_COALESCE_MS: 200,
    statsHistoryRevision: () => '',
    injectLocalDeviceStatus: (stats) => stats,
    desktopSnapshotMeta: () => ({ source: 'test' }),
    syncHealthSnapshot: () => ({ state: 'live' }),
    clearTimeout: fn => timers.delete(fn),
    setTimeout(fn) { timers.add(fn); return fn; },
    Date
  });
  vm.runInContext([
    functionSource('isMainWindowHidden'),
    functionSource('observeWindowVisibility'),
    functionSource('resolvePushStats'),
    functionSource('settleDeferredStats'),
    functionSource('sendPush'),
    functionSource('flushPush'),
    functionSource('flushPendingPush'),
    functionSource('replayDeferredStatsPush')
  ].join('\n'), context);
  context.observeWindowVisibility(mainWindow);
  const tick = () => {
    for (const fn of [...timers]) if (timers.delete(fn)) fn();
  };
  return { context, sent, windowState, win: mainWindow, timers, tick };
}

test('a covered Mac window skips work until after reveal, even though isVisible() stays true', () => {
  const { context, sent, win, windowState, timers, tick } = harness();
  windowState.visible = true;
  win.emit('blur');
  assert.equal(context.isMainWindowHidden(), false, 'a partly visible window keeps updating');
  win.emit('hide');
  assert.ok(win.isVisible() && !win.isMinimized() && context.isMainWindowHidden());
  assert.equal(windowState.trayIdle, false);
  const composed = [];
  const push = revision => context.sendPush({
    event: 'stats',
    composeStats() { composed.push(revision); return { revision }; }
  });
  for (let revision = 1; revision <= 100; revision++) {
    push(revision);
    tick();
  }
  win.emit('focus');
  win.emit('show');
  win.emit('restore');
  assert.equal(timers.size, 1, 'one replay for a burst of reveal notifications');
  assert.deepEqual(composed, []);
  assert.deepEqual(sent, []);
  push(101);
  context.sendPush({ event: 'sync-health', data: { health: { state: 'live' } } });
  tick();
  assert.deepEqual(composed, [101]);
  assert.deepEqual(sent.map(({ payload }) => payload.event), ['stats', 'sync-health']);
  assert.equal(sent[0].payload.data.stats.revision, 101);
  assert.equal(context.isMainWindowHidden(), false);
  push(102);
  tick();
  assert.deepEqual(composed, [101, 102]);
});

test('covering the Mac window again cancels replay, and a stale window cannot wake its replacement', () => {
  const { context, sent, win, windowState, timers, tick } = harness();
  windowState.visible = true;
  win.emit('hide');
  context.sendPush({ event: 'stats', data: { stats: { revision: 1 } } });
  tick();
  win.emit('show');
  win.emit('hide');
  tick();
  assert.deepEqual(sent, []);
  win.emit('show');
  tick();
  assert.equal(sent[0].payload.data.stats.revision, 1);
  win.emit('hide');
  context.sendPush({ event: 'stats', data: { stats: { revision: 2 } } });
  tick();
  win.emit('show');
  context.mainWindow = { ...win };
  assert.equal(context.isMainWindowHidden(), false, 'pause is local to one window');
  tick();
  assert.equal(sent.length, 2);
  context.mainWindow = win;
  win.emit('show');
  win.emit('closed');
  assert.equal(timers.size, 0);
});

test('a health-only update does not resend the previous dashboard on Mac reveal', () => {
  const { context, sent, win, windowState, tick } = harness();
  windowState.visible = true;
  context.latestStats = { revision: 1 };
  win.emit('hide');
  context.sendPush({ event: 'sync-health', data: { health: {} } });
  tick();
  win.emit('show');
  tick();
  assert.deepEqual(sent.map(({ payload }) => payload.event), ['sync-health']);
});

test('a health update racing with reveal follows the deferred dashboard exactly once', () => {
  const { context, sent, win, windowState, tick } = harness();
  windowState.visible = true;
  win.emit('hide');
  context.sendPush({ event: 'stats', composeStats: () => ({ revision: 5 }) });
  tick();
  win.emit('show');
  context.sendPush({ event: 'sync-health', data: { health: {} } });
  tick();
  assert.deepEqual(sent.map(({ payload }) => payload.event), ['stats', 'sync-health']);
  assert.equal(sent[1].payload.data.health.state, 'live');
});

test('non-Mac windows retain their tray timer and immediate reveal', () => {
  const { context, sent, win, windowState, tick } = harness('win32');
  win.emit('hide');
  assert.equal(windowState.trayIdle, true);
  context.sendPush({ event: 'stats', data: { stats: { revision: 1 } } });
  tick();
  windowState.visible = true;
  win.emit('show');
  assert.equal(windowState.trayIdle, false);
  assert.equal(sent[0].payload.data.stats.revision, 1);
});

test('hidden snapshots stay in main and the latest one is replayed on reveal', () => {
  const { context, sent, windowState } = harness();
  for (let revision = 1; revision <= 100; revision += 1) {
    context.pendingPush = { event: 'stats', data: { stats: { revision } } };
    vm.runInContext('flushPush()', context);
  }
  assert.equal(sent.length, 0);
  assert.equal(context.latestStats.revision, 100);
  assert.equal(context.statsPushDeferred, true);

  windowState.visible = true;
  vm.runInContext('replayDeferredStatsPush()', context);
  assert.deepEqual(sent.map(({ payload }) => payload.event), ['stats', 'sync-health']);
  assert.equal(sent[0].payload.data.stats.revision, 100);
  assert.equal(context.statsPushDeferred, false);
  vm.runInContext('replayDeferredStatsPush()', context);
  assert.equal(sent.length, 2, 'revealing twice must not replay an old snapshot');
});

test('a health event in the same coalescing window cannot replace stats', () => {
  const { context, sent, windowState } = harness();
  windowState.visible = true;
  vm.runInContext(`
    sendPush({ event: 'stats', data: { stats: { revision: 9 } } });
    sendPush({ event: 'sync-health', data: { health: { state: 'live' } } });
    flushPush();
  `, context);
  assert.equal(context.latestStats.revision, 9);
  assert.deepEqual(sent.map(({ payload }) => payload.event), ['stats', 'sync-health']);
});

test('a queued fresh snapshot wins when the window reappears', () => {
  const { context, sent, windowState } = harness();
  context.pendingPush = { event: 'stats', data: { stats: { revision: 1 } } };
  vm.runInContext('flushPush()', context);
  windowState.visible = true;
  context.pendingPush = { event: 'stats', data: { stats: { revision: 2 } } };
  vm.runInContext('replayDeferredStatsPush()', context);
  assert.deepEqual(sent.map(({ payload }) => payload.event), ['stats', 'sync-health']);
  assert.equal(sent[0].payload.data.stats.revision, 2);
});

test('minimized windows defer snapshots and both reveal events are wired', () => {
  const { context, sent, windowState } = harness();
  windowState.visible = true;
  windowState.minimized = true;
  context.pendingPush = { event: 'stats', data: { stats: { revision: 3 } } };
  vm.runInContext('flushPush()', context);
  assert.equal(sent.length, 0);
  windowState.minimized = false;
  vm.runInContext('replayDeferredStatsPush()', context);
  assert.equal(sent[0].payload.data.stats.revision, 3);
  assert.match(source, /win\.on\('show', replayDeferredStatsPush\)/);
  assert.match(source, /win\.on\('restore', replayDeferredStatsPush\)/);
});

test('a Hub frame is composed on delivery, and only once after a hidden stretch', () => {
  const { context, sent, windowState } = harness();
  let composed = 0;
  const frame = (revision) => ({
    event: 'stats',
    data: { type: 'stats', reason: 'update' },
    composeStats: () => { composed += 1; return { revision }; }
  });
  for (let revision = 1; revision <= 100; revision += 1) {
    context.pendingStatsPush = frame(revision);
    vm.runInContext('flushPush()', context);
  }
  assert.equal(composed, 0, 'nothing is aggregated while nobody can see it');
  assert.equal(sent.length, 0);
  assert.equal(context.statsPushDeferred, true);

  windowState.visible = true;
  vm.runInContext('replayDeferredStatsPush()', context);
  assert.equal(composed, 1, 'the newest frame is composed once on reveal');
  assert.equal(sent[0].payload.data.stats.revision, 100);
  assert.equal(sent[0].payload.composeStats, undefined, 'the thunk never crosses IPC');

  context.pendingStatsPush = frame(101);
  vm.runInContext('flushPush()', context);
  assert.equal(composed, 2, 'a visible window composes each frame as it is delivered');
  assert.equal(sent.at(-1).payload.data.stats.revision, 101);
  assert.equal(context.latestStats.revision, 101);
});

test('a frame that composes to nothing is not pushed', () => {
  const { context, sent, windowState } = harness();
  windowState.visible = true;
  context.pendingStatsPush = { event: 'stats', data: { type: 'stats' }, composeStats: () => null };
  vm.runInContext('flushPush()', context);
  assert.equal(sent.length, 0);
  assert.equal(context.latestStats, null);
});

test('connected summaries never expand a local all-time archive into each push', () => {
  const local = { allTime: { sessions: { 'codex:s': { totalTokens: 10 } } } };
  const ctx = vm.createContext({
    mode: 'sync', lastCollectedDevice: local,
    mergedLocalAllTimeSessions: require('../../src/shared/localSessions').mergedLocalAllTimeSessions
  });
  vm.runInContext(functionSource('injectLocalDeviceStatus'), ctx);
  const stats = { devices: [], periods: { allTime: {} } };
  const slim = ctx.injectLocalDeviceStatus({ ...stats, detail: 'summary', allTimeSessionsView: local.allTime.sessions });
  assert.equal(Object.hasOwn(slim, 'allTimeSessionsView'), false);
  assert.deepEqual(ctx.injectLocalDeviceStatus(stats).allTimeSessionsView, local.allTime.sessions);
});

test('the Electron main process detects a lone live JSON record before enqueueing', () => {
  const { externalAgentActive } = require('../../src/shared/agentPidFile');
  const record = JSON.stringify({ version: 1, pid: process.pid + 1, instanceId: 'live' });
  const ctx = vm.createContext({
    readOnlyArchives: false, AGENT_PID_PATHS: ['current'],
    externalAgentActive: paths => externalAgentActive(paths, { readFileSync: () => record }, () => {})
  });
  vm.runInContext(functionSource('isExternalAgentActive'), ctx);
  assert.equal(ctx.isExternalAgentActive(), true);
});
