'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { createCollectorProcess, serializableOptions } = require('../../src/electron/collectorProcess');
const { runCollectorHost } = require('../../src/electron/collectorHost');

// fakeFork executes the real host, including archive writes, in this test
// process. Never let a fixture touch a developer's live desktop/agent state.
test.beforeEach((t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-collector-host-'));
  const previous = process.env.TOKEN_MONITOR_SHARED_DIR;
  process.env.TOKEN_MONITOR_SHARED_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.TOKEN_MONITOR_SHARED_DIR;
    else process.env.TOKEN_MONITOR_SHARED_DIR = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

const tick = () => new Promise((resolve) => setImmediate(resolve));
async function settle(rounds = 6) { for (let i = 0; i < rounds; i += 1) await tick(); }

/**
 * A fake utilityProcess.fork: the host runs in this process, connected through
 * two emitters that deliver asynchronously and structured-clone every message,
 * the way the real message port does.
 */
function fakeFork(fakeStartCollector) {
  const forks = [];
  const fork = (entryPath, args, options) => {
    const child = new EventEmitter();
    const hostPort = new EventEmitter();
    child.entryPath = entryPath;
    child.options = options;
    child.alive = true;
    child.postMessage = (message) => {
      const copy = structuredClone(message);
      setImmediate(() => { if (child.alive) hostPort.emit('message', { data: copy }); });
    };
    hostPort.postMessage = (message) => {
      const copy = structuredClone(message);
      setImmediate(() => { if (child.alive) child.emit('message', copy); });
    };
    child.kill = () => { child.alive = false; };
    child.crash = (code = 1) => { child.alive = false; child.emit('exit', code); };
    child.host = runCollectorHost(hostPort, {
      startCollector: fakeStartCollector,
      pidPaths: [],
      setInterval: () => null,
      clearInterval: () => {},
      oneshots: {
        async collectCustomRangeOnce(args) {
          if (args.range === 'bad') throw Object.assign(new Error('range_failed'), { code: 'range_failed' });
          if (args.range === 'hang') return new Promise(() => {});
          return { period: { totalTokens: 42 }, echoed: args };
        }
      }
    });
    forks.push(child);
    return child;
  };
  return { fork, forks };
}

function fakeCollectorFactory() {
  const collectors = [];
  const startCollector = (options) => {
    const collector = {
      options,
      stopped: false,
      ticks: [],
      async tick(reason, tickOptions) {
        collector.ticks.push({ reason, tickOptions });
        const visible = await options.onUpdate({ updatedAt: 'u1', today: { totalTokens: 5 }, raw: true }, reason);
        collector.lastVisible = visible;
        return true;
      },
      async refreshClient(clientId) {
        if (clientId === 'bogus') throw new TypeError('Unsupported targeted usage client: bogus');
        return true;
      },
      stop(stopOptions) { collector.stopped = stopOptions || true; },
      getDiagnostics: () => ({ state: 'idle', ticks: collector.ticks.length })
    };
    collectors.push(collector);
    return collector;
  };
  return { startCollector, collectors };
}

test('only data crosses the process boundary; the archive gate becomes a token', () => {
  const wire = serializableOptions({
    clients: 'claude,codex',
    intervalMs: 1000,
    onUpdate() {},
    onError() {},
    logger() {},
    dailyHistoryArchiveWriteEnabled: () => true
  });
  assert.deepEqual(wire, { clients: 'claude,codex', intervalMs: 1000, dailyHistoryArchiveWriteEnabled: 'unless-external-agent' });
  assert.doesNotThrow(() => structuredClone(wire));
});

test('an update is transformed in the main process and the visible fields return to the collector', async () => {
  const { startCollector, collectors } = fakeCollectorFactory();
  const { fork, forks } = fakeFork(startCollector);
  const processHandle = createCollectorProcess({ fork, log: () => {} });
  const updates = [];
  const runtime = processHandle.createUsageRuntime({
    clients: 'claude',
    onUpdate: (summary, reason) => {
      updates.push({ summary, reason });
      return { ...summary, updatedAt: 'transformed', today: { totalTokens: 7 } };
    }
  });
  await settle();
  assert.equal(forks.length, 1);
  assert.equal(forks[0].options.serviceName, 'Jiran Collector');
  assert.equal(collectors.length, 1);
  assert.equal(collectors[0].options.clients, 'claude');

  const result = await runtime.tick('manual', { todayOnly: true });
  assert.equal(result, true);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].reason, 'manual');
  assert.equal(updates[0].summary.raw, true);
  assert.deepEqual(collectors[0].lastVisible, { updatedAt: 'transformed', today: { totalTokens: 7 } });
  assert.deepEqual(collectors[0].ticks[0].tickOptions, { todayOnly: true });
  await settle();
  assert.equal(runtime.getDiagnostics().ticks, 1, 'diagnostics are cached for synchronous readers');
  processHandle.dispose();
});

test('a call that throws in the host rejects with the same message in the main process', async () => {
  const { startCollector } = fakeCollectorFactory();
  const { fork } = fakeFork(startCollector);
  const processHandle = createCollectorProcess({ fork, log: () => {} });
  const runtime = processHandle.createUsageRuntime({});
  await settle();
  await assert.rejects(runtime.refreshClient('bogus'), /Unsupported targeted usage client: bogus/);
  assert.equal(await runtime.refreshClient('claude'), true);
  processHandle.dispose();
});

test('stop is synchronous: later host messages for that runtime are ignored', async () => {
  const { startCollector, collectors } = fakeCollectorFactory();
  const { fork } = fakeFork(startCollector);
  const processHandle = createCollectorProcess({ fork, log: () => {} });
  let updates = 0;
  const runtime = processHandle.createUsageRuntime({ onUpdate: () => { updates += 1; } });
  await settle();
  runtime.stop({ skipCloseWatchers: true });
  assert.equal(await runtime.tick('manual'), false, 'a stopped runtime does not tick');
  await settle();
  assert.deepEqual(collectors[0].stopped, { skipCloseWatchers: true });
  assert.equal(updates, 0);
  processHandle.dispose();
});

test('archive release waits for stop and prevents late writes by retired or read-only collectors', async () => {
  const { startCollector, collectors } = fakeCollectorFactory();
  const { fork } = fakeFork(startCollector);
  const handle = createCollectorProcess({ fork, log: () => {} });
  const options = { dailyHistoryArchiveWriteEnabled: () => true };
  const first = handle.createUsageRuntime(options);
  await assert.rejects(handle.releaseArchives(), { code: 'collector_busy' });
  assert.equal(collectors[0].options.dailyHistoryArchiveWriteEnabled(), true);
  first.stop();
  await handle.releaseArchives();
  assert.ok(collectors[0].stopped);
  assert.equal(collectors[0].options.dailyHistoryArchiveWriteEnabled(), false);
  const second = handle.createUsageRuntime({ ...options, readOnlyArchives: true });
  await settle();
  assert.equal(collectors[1].options.dailyHistoryArchiveWriteEnabled(), false);
  second.stop();
  await handle.releaseArchives();
  handle.dispose();
});

test('mode switches reuse one host process; a crash restarts the active runtime after a backoff', async () => {
  const { startCollector, collectors } = fakeCollectorFactory();
  const { fork, forks } = fakeFork(startCollector);
  const timers = [];
  const errors = [];
  const processHandle = createCollectorProcess({
    fork,
    log: () => {},
    setTimeoutFn: (fn, delay) => { timers.push({ fn, delay }); return { unref() {} }; },
    clearTimeoutFn: () => {}
  });
  const first = processHandle.createUsageRuntime({});
  await settle();
  first.stop();
  const second = processHandle.createUsageRuntime({ onError: (error, reason) => errors.push({ code: error.code, reason }) });
  await settle();
  assert.equal(forks.length, 1, 'one process serves successive runtimes');
  assert.equal(collectors.length, 2);

  const pending = second.tick('manual');
  forks[0].crash(3);
  assert.equal(await pending, false, 'an in-flight call settles as a failed tick');
  assert.deepEqual(errors, [{ code: 'collector_process_exited', reason: 'collector-process' }]);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 1000);
  timers[0].fn();
  await settle();
  assert.equal(forks.length, 2, 'a fresh host replaces the crashed one');
  assert.equal(collectors.length, 3, 'the active runtime is started again');
  assert.equal(await second.tick('manual'), true);
  processHandle.dispose();
  assert.equal(forks[1].alive, false, 'dispose kills the host');
});

test('a custom range scan runs in the host and settles on success, failure and exit', async () => {
  const { startCollector } = fakeCollectorFactory();
  const { fork, forks } = fakeFork(startCollector);
  const processHandle = createCollectorProcess({ fork, log: () => {}, setTimeoutFn: () => ({ unref() {} }), clearTimeoutFn: () => {} });
  const ok = await processHandle.run('collectCustomRangeOnce', [{ range: { from: '2026-10-01' }, clients: 'claude' }]);
  assert.equal(ok.period.totalTokens, 42);
  assert.deepEqual(ok.echoed, { range: { from: '2026-10-01' }, clients: 'claude' });
  await assert.rejects(processHandle.run('collectCustomRangeOnce', [{ range: 'bad' }]), (error) => error.code === 'range_failed');
  await assert.rejects(processHandle.run('notAThing', []), /unknown collector call/);
  const hanging = processHandle.run('collectCustomRangeOnce', [{ range: 'hang' }]);
  await settle();
  forks[0].crash(1);
  await assert.rejects(hanging, (error) => error.code === 'collector_process_exited');
  processHandle.dispose();
});

test('one-shot deadline and caller abort both settle and notify the host', async () => {
  const { startCollector } = fakeCollectorFactory();
  const { fork, forks } = fakeFork(startCollector);
  const processHandle = createCollectorProcess({ fork, log: () => {}, oneshotTimeoutMs: 10 });
  await assert.rejects(
    processHandle.run('collectCustomRangeOnce', [{ range: 'hang' }]),
    (error) => error.code === 'collector_call_timeout'
  );
  const controller = new AbortController();
  const cancelled = processHandle.run('collectCustomRangeOnce', [{ range: 'hang' }], { signal: controller.signal });
  await settle(2);
  controller.abort();
  await assert.rejects(cancelled, (error) => error.name === 'AbortError');
  // A late result from an abandoned invocation cannot settle a newer call.
  const result = await processHandle.run('collectCustomRangeOnce', [{ range: 'today' }]);
  assert.equal(result.period.totalTokens, 42);
  assert.equal(forks.length, 1);
  processHandle.dispose();
});

test('hostSyncTransform runs in the utility process and updateAck strips sessions and projects', async () => {
  const collectors = [];
  const startCollector = (options) => {
    const collector = {
      options,
      async tick(reason) {
        const visible = await options.onUpdate({
          updatedAt: '2026-11-16T00:00:00.000Z',
          projectsEnabled: true,
          today: {
            totalTokens: 120,
            costUsd: 0.12,
            sessions: {
              'codex:s1': {
                client: 'codex',
                sessionId: 's1',
                totalTokens: 120,
                costUsd: 0.12,
                projectKey: 'proj-a',
                projectLabel: 'Project A'
              }
            }
          },
          month: { totalTokens: 120, sessions: {} },
          allTime: { totalTokens: 120, sessions: {} }
        }, reason);
        collector.lastVisible = visible;
        return true;
      },
      stop() {},
      getDiagnostics: () => ({ state: 'idle' })
    };
    collectors.push(collector);
    return collector;
  };
  const { fork } = fakeFork(startCollector);
  const processHandle = createCollectorProcess({ fork, log: () => {} });
  let received = null;
  const runtime = processHandle.createUsageRuntime({
    hostSyncTransform: true,
    onUpdate: (summary) => {
      received = summary;
      return summary;
    }
  });
  await settle();
  assert.equal(collectors[0].options.hostSyncTransform, undefined, 'hostSyncTransform is consumed by collectorHost');
  await runtime.tick('watch');
  assert.equal(received.__hostTransformed, true);
  const archive = path.join(process.env.TOKEN_MONITOR_SHARED_DIR, 'session-usage-archive.json');
  assert.equal(JSON.parse(fs.readFileSync(archive, 'utf8')).sessions['codex:s1'].periods.today.totalTokens, 120);
  assert.ok(received.today.projects['project a'], 'project rollup computed inside host process');
  assert.equal(collectors[0].lastVisible.today.totalTokens, 120);
  assert.equal(collectors[0].lastVisible.today.sessions, undefined, 'updateAck strips sessions');
  assert.equal(collectors[0].lastVisible.today.projects, undefined, 'updateAck strips projects');
  processHandle.flushTransform();
  processHandle.reloadSessionArchive();
  await settle();
  processHandle.dispose();
});
