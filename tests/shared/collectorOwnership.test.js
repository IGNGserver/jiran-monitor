'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  claimAgentPidFile, externalAgentActive, parseAgentPidRecord
} = require('../../src/shared/agentPidFile');
const {
  canFlushDesktopArchive, collectorScope, observeCollectorOwner, waitForDesktop
} = require('../../src/shared/collectorOwnership');
const { createSyncSummaryTransformer } = require('../../src/shared/syncSummary');

const scope = collectorScope('Device', 'https://hub.example.org/api');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-owner-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const desktopPath = path.join(dir, 'desktop-collector.pid');
  const pidPath = path.join(dir, 'agent.pid');
  const legacy = path.join(dir, 'legacy.pid');
  const alive = new Set([101, 202]);
  const shared = { desktopPath, pidPaths: [pidPath, legacy], isAlive: pid => alive.has(pid), scope };
  const events = [];
  let poll;
  const desktop = {
    ...shared,
    pid: 101,
    setTimer(fn) { poll = fn; },
    clearTimer() { poll = null; },
    start({ owner, conflict }) { events.push(conflict ? 'blocked' : owner ? 'relay' : 'desktop'); },
    stop() { events.push('stop'); },
    onError(error) { throw error; }
  };
  const agent = { ...shared, pidPath, pid: 202 };
  return { desktop, agent, poll: () => poll(), alive, events, legacy };
}

test('the current JSON owner alone makes both desktop processes yield, including EPERM', (t) => {
  const { agent } = fixture(t);
  claimAgentPidFile(agent);
  assert.equal(externalAgentActive(agent.pidPaths, fs, () => {
    throw Object.assign(new Error('permission'), { code: 'EPERM' });
  }), true);
  const raw = fs.readFileSync(agent.pidPath, 'utf8');
  assert.equal(parseAgentPidRecord(raw).scope, scope);
  assert.doesNotMatch(raw, /Device|example\.org/);
});

test('agent first, crash, then desktop recovery without a mode switch', async (t) => {
  const { desktop, agent, events, poll, alive } = fixture(t);
  claimAgentPidFile(agent);
  const observer = observeCollectorOwner(desktop);
  await poll();
  assert.deepEqual(events, ['relay']);
  assert.equal(fs.existsSync(desktop.desktopPath), false);
  alive.delete(agent.pid);
  await poll();
  await poll();
  assert.deepEqual(events, ['relay', 'stop', 'desktop']);
  assert.equal(fs.existsSync(desktop.desktopPath), true);
  await observer.stop();
  assert.equal(fs.existsSync(desktop.desktopPath), false);
});

test('desktop first, --once waits for upload and archive release, then restores exactly one writer', async (t) => {
  const { desktop, agent, events, poll } = fixture(t);
  const observer = observeCollectorOwner(desktop);
  const owner = claimAgentPidFile(agent);
  assert.equal(canFlushDesktopArchive(desktop.pidPaths, desktop), true);
  const { promise, resolve } = Promise.withResolvers();
  const stopped = Promise.withResolvers();
  desktop.stop = () => { events.push('drain'); stopped.resolve(); return promise; };
  const transfer = poll();
  await stopped.promise;
  await assert.rejects(waitForDesktop(scope, { ...agent, timeoutMs: 0 }), { code: 'collector_handoff_timeout' });
  await waitForDesktop(scope, { ...agent, sleep: async () => { resolve(); await transfer; } });
  assert.deepEqual(events, ['desktop', 'drain', 'relay']);
  assert.equal(fs.existsSync(desktop.desktopPath), false);
  owner.release();
  await poll();
  assert.deepEqual(events, ['desktop', 'drain', 'relay', 'drain', 'desktop']);
  await observer.stop();
});

test('settings changes during handoff cannot restart the retired observer', async (t) => {
  const { desktop, agent, poll, events } = fixture(t);
  const stop = Promise.withResolvers();
  const draining = Promise.withResolvers();
  desktop.stop = () => { draining.resolve(); return stop.promise; };
  const observer = observeCollectorOwner(desktop);
  claimAgentPidFile(agent);
  const transition = poll();
  await draining.promise;
  const closed = observer.stop();
  stop.resolve();
  await Promise.all([closed, transition]);
  assert.deepEqual(events, ['desktop']);
  assert.equal(fs.existsSync(desktop.desktopPath), false);
});

test('legacy numeric agent files are monitored in the old data directory', async (t) => {
  const { desktop, legacy, poll, events } = fixture(t);
  fs.writeFileSync(legacy, '202\n');
  assert.equal(canFlushDesktopArchive(desktop.pidPaths, desktop), false);
  const observer = observeCollectorOwner(desktop);
  fs.unlinkSync(legacy);
  await poll();
  assert.deepEqual(events, ['relay', 'stop', 'desktop']);
  await observer.stop();
});

test('different devices or Hub destinations cannot silently take over', async (t) => {
  const { desktop, agent, events, poll } = fixture(t);
  assert.equal(collectorScope('Device', 'https://HUB.example.org:443/api/'), scope);
  assert.notEqual(collectorScope('device', 'https://hub.example.org/api'), scope);
  const other = collectorScope('Device', 'https://hub.example.org/other');
  const first = observeCollectorOwner(desktop);
  const requester = claimAgentPidFile({ ...agent, scope: other });
  await poll();
  assert.deepEqual(events, ['desktop']);
  await assert.rejects(waitForDesktop(other, agent), { code: 'collector_scope_mismatch' });
  requester.release();
  await first.stop();
  claimAgentPidFile({ ...agent, scope: other });
  const second = observeCollectorOwner(desktop);
  assert.deepEqual(events, ['desktop', 'stop', 'blocked']);
  await second.stop();
});

test('a failed archive acknowledgement retains the lease and a later check can recover', async (t) => {
  const { desktop, agent, events, poll } = fixture(t);
  desktop.onError = err => events.push(err.message);
  const observer = observeCollectorOwner(desktop);
  const owner = claimAgentPidFile(agent);
  desktop.stop = async () => { throw new Error('timeout'); };
  await poll();
  assert.equal(fs.existsSync(desktop.desktopPath), true);
  owner.release();
  desktop.stop = () => { events.push('stopped'); };
  await poll();
  assert.deepEqual(events, ['desktop', 'timeout', 'stopped', 'desktop']);
  await observer.stop();
});

test('session archive timer and shutdown flush check the current owner', () => {
  let writable = true;
  let timer;
  let writes = 0;
  const transformer = createSyncSummaryTransformer({
    initialSessionUsageArchive: {},
    canWriteSessionUsageArchive: () => writable,
    writeSessionUsageArchive: () => { writes++; },
    nowMs: () => 1000,
    writeThrottleMs: 30_000,
    setTimer: callback => { timer = callback; return 1; },
    clearTimer() {}
  });
  function transform(totalTokens) {
    const sessions = { 'codex:abc': { client: 'codex', sessionId: 'abc', totalTokens } };
    transformer.transform({ updatedAt: '2027-01-02T10:00:00Z', today: { totalTokens, sessions } });
  }
  transform(1);
  transform(2);
  assert.equal(writes, 1);
  writable = false;
  timer();
  transform(3);
  assert.equal(transformer.flush(), false);
  assert.equal(writes, 1);
});

test('a local panel beside a headless owner does not schedule another scan', t => {
  const { startCollector } = require('../../src/shared/collector');
  let scans = 0;
  const collector = startCollector({
    clients: 'claude', deviceId: 'desk', homeDir: path.dirname(fixture(t).legacy),
    readOnlyArchives: true, watchEnabled: true, anchorPersistenceEnabled: false,
    scanQueue: { run() { scans++; return Promise.resolve(false); } }
  });
  t.after(() => collector.stop());
  assert.equal(collector.getDiagnostics().watchMode, 'disabled');
  assert.equal(scans, 0);
});

test('incomplete owner records cannot authorize a second writer', async t => {
  const { desktop, agent, events, poll } = fixture(t);
  fs.mkdirSync(path.dirname(desktop.desktopPath), { recursive: true });
  fs.writeFileSync(desktop.desktopPath, '');
  await assert.rejects(waitForDesktop(scope, agent), { code: 'agent_pid_invalid' });
  fs.unlinkSync(desktop.desktopPath);
  desktop.onError = err => events.push(err.code);
  const observer = observeCollectorOwner(desktop);
  fs.writeFileSync(agent.pidPath, '{');
  await poll();
  assert.deepEqual(events, ['desktop', 'stop', 'agent_pid_invalid']);
  fs.unlinkSync(agent.pidPath);
  await poll();
  assert.equal(events.at(-1), 'desktop');
  await observer.stop();
});
