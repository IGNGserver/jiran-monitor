'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const chokidar = require('chokidar');
const {
  clientSourceChecks,
  startCollector,
  watchAttributionRootsForClients,
  watchIgnoreMatcher,
  watchPathsForClients
} = require('../../src/shared/collector');
const { installSourceEnvGuard } = require('../helpers/sourceEnv');

installSourceEnvGuard(test);
installSourceEnvGuard(test, ['TOKEN_MONITOR_SHARED_DIR']);

function fixture(t) {
  const home = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'jiran-discovery-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  process.env.TOKEN_MONITOR_SHARED_DIR = home;
  process.env.HERMES_HOME = path.join(home, '.hermes');
  const profiles = path.join(home, '.hermes', 'profiles');
  const addProfile = (name) => {
    const dir = path.join(profiles, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'state.db'), '');
    return dir;
  };
  const first = addProfile('one');
  const calls = [];
  for (const key of ['readdirSync', 'statSync', 'existsSync']) {
    const original = fs[key];
    t.mock.method(fs, key, (file, ...args) => {
      if (typeof file === 'string' && file.startsWith(home)) calls.push({ key, file });
      return original(file, ...args);
    });
  }
  return { home, profiles, first, addProfile, calls };
}

test('a targeted source check leaves unrelated Hermes profiles alone', (t) => {
  const { calls, profiles } = fixture(t);
  const checks = clientSourceChecks('raven');
  assert.deepEqual(Object.keys(checks), ['raven']);
  assert.equal(calls.some(({ file }) => file.startsWith(profiles)), false);
});

test('client aliases share one directory probe and the next check sees installation changes', (t) => {
  const { calls, home } = fixture(t);
  const clients = 'micode,micode-desktop';
  const dir = path.join(home, '.local/share/mimocode');
  const available = () => Object.values(clientSourceChecks(clients, { homeDir: home, env: {} }))
    .map((checks) => checks.find((entry) => entry.id === 'mimocode-data').exists);
  assert.deepEqual(available(), [false, false]);
  fs.mkdirSync(dir, { recursive: true });
  assert.deepEqual(available(), [true, true]);
  assert.equal(calls.filter((call) => call.file === dir && call.key === 'statSync').length, 2);
});

test('one watcher setup shares source discovery across directories, attribution and filtering', (t) => {
  const { home, calls, profiles, first, addProfile } = fixture(t);
  const clientIds = 'hermes,qoder,qodercn';
  let watcher;
  t.mock.method(chokidar, 'watch', (dirs, options) => {
    watcher = { dirs, ignored: options.ignored };
    return Object.assign(new EventEmitter(), { close: async () => {} });
  });
  const handle = startCollector({
    clients: clientIds, homeDir: home, osInfo: {}, deviceId: 'isolated', watchEnabled: true,
    scanQueue: { run: () => new Promise(() => {}) }
  });
  t.after(() => handle.stop());
  const scans = () => calls.filter((call) => call.file === profiles && call.key === 'readdirSync').length;
  assert.ok(watcher.dirs.includes(first));
  assert.equal(watcher.ignored(path.join(first, 'state.db-wal')), false);
  assert.equal(watcher.ignored(path.join(first, 'temp.log')), true);
  assert.equal(scans(), 1);
  const second = addProfile('two');
  assert.ok(watchPathsForClients(clientIds, { homeDir: home }).includes(second));
  assert.equal(scans(), 2);
});

test('explicit device paths drive both Copilot attribution and filtering without leaking host settings', (t) => {
  const { home } = fixture(t);
  const file = path.join(home, 'export', 'usage.jsonl');
  fs.mkdirSync(path.dirname(file));
  const other = path.join(home, 'export', 'other.jsonl');
  process.env.COPILOT_OTEL_FILE_EXPORTER_PATH = other;
  const options = { homeDir: home, env: { COPILOT_OTEL_FILE_EXPORTER_PATH: file } };
  const ignored = watchIgnoreMatcher('copilot', options);
  assert.equal(ignored(file), false);
  assert.equal(ignored(other), true);
  assert.deepEqual(watchAttributionRootsForClients('copilot', null, options).copilot, [file]);
  assert.equal(watchPathsForClients('copilot', { homeDir: home, env: {} }).includes(path.dirname(file)), false);
});

test('overlapping Qoder ancestors resolve a Windows event once and recheck the next event', (t) => {
  const { home } = fixture(t);
  const ignored = watchIgnoreMatcher('qoder,qodercn', { homeDir: home, platform: 'linux', env: {} });
  const target = path.join(home, 'other');
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  try {
    let calls = 0;
    t.mock.method(fs.realpathSync, 'native', (file) => {
      calls++;
      return file;
    });
    assert.equal(ignored(target), true);
    assert.equal(calls, 1);
    assert.equal(ignored(target), true);
    assert.equal(calls, 2);
  } finally {
    Object.defineProperty(process, 'platform', platform);
  }
});
