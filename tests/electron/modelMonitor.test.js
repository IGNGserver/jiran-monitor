'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createModelMonitor } = require('../../src/electron/modelMonitor');
const { createModelEvidenceStore } = require('../../src/electron/modelEvidenceStore');
const { runModelFingerprintAudit } = require('../../src/shared/modelEvidence');
const { loadCallEvidence } = require('../../src/electron/callEvidence');

const DAY = 86400000;
const authorization = { action: 'authorize', value: { authorized: true, baseUrl: 'https://example.test/first',
  model: 'm', probeCount: 12, apiKey: 'temporary-test-key' } };

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-monitor-'));
  const dir = path.join(home, '.claude', 'projects', 'test');
  fs.mkdirSync(dir, { recursive: true });
  const session = { client: 'claude', sessionId: 's', totalTokens: 0 };
  const ctx = { now: Date.now(), requests: 0, reads: 0, response: 'A', home };
  ctx.append = () => {
    session.lastUsedAt = new Date(ctx.now).toISOString();
    session.totalTokens++;
    fs.appendFileSync(path.join(dir, 's.jsonl'), [
      { type: 'user', message: { role: 'user', content: 'private transcript' } },
      { type: 'assistant', timestamp: session.lastUsedAt, requested_model: 'm', request_id: 'private-id',
        message: { model: 'other', usage: { output_tokens: 1 } } }
    ].map(row => JSON.stringify(row)).join('\n') + '\n');
  };
  const store = createModelEvidenceStore(() => path.join(home, 'runs.json'), async options => {
    const result = await runModelFingerprintAudit({ ...options, fetchImpl: async (url, opts) => {
      ctx.requests++;
      assert.equal(opts.headers.authorization, 'Bearer temporary-test-key');
      assert.doesNotMatch(opts.body, /private transcript/);
      if (ctx.fail) return { ok: false, status: 429 };
      return { ok: true, json: async () => ({ model: 'm', choices: [{ message: { content: ctx.response } }], usage: { prompt_tokens: 10 } }) };
    } });
    return { ...result, createdAt: new Date(ctx.now).toISOString() };
  });
  const monitor = createModelMonitor({ home, store, now: () => ctx.now,
    device: () => ({ today: { sessions: { s: session } } }), file: () => path.join(home, 'prefs.json'),
    read: (...args) => { ctx.reads++; return loadCallEvidence(...args); } });
  t.after(() => { monitor.start(false); fs.rmSync(home, { recursive: true, force: true }); });
  monitor.start(true);
  return Object.assign(ctx, { monitor });
}

test('local scans reuse unchanged sessions, retain question numbers and clear without deleting transcripts', async t => {
  const ctx = fixture(t);
  const { monitor } = ctx;
  ctx.append();
  await monitor.tick();
  const first = monitor.snapshot();
  assert.equal(first.records[0].exchange, 1);
  assert.equal(first.records[0].observedModel, 'other');
  assert.doesNotMatch(JSON.stringify(first), /private transcript/);
  await monitor.tick();
  assert.equal(ctx.reads, 1);
  assert.deepEqual(monitor.snapshot(first.revision), { revision: first.revision });
  monitor.change({ action: 'clear' });
  ctx.now += 1000;
  ctx.append();
  await monitor.tick();
  assert.deepEqual(monitor.snapshot().records.map(r => r.exchange), [2]);
  assert.equal(ctx.requests, 0);
  monitor.change({ action: 'enabled', value: false });
  assert.equal(monitor.snapshot().records.length, 0);
  assert.throws(() => monitor.change(authorization));
});

test('authorization, fresh activity, 24-hour reservations, route baselines and sustained drift', async t => {
  const ctx = fixture(t);
  const { monitor } = ctx;
  ctx.append();
  await monitor.tick();
  assert.throws(() => monitor.change({ action: 'authorize', value: { ...authorization.value, authorized: false } }));
  monitor.change(authorization);
  await monitor.tick();
  assert.equal(ctx.requests, 12);
  const first = monitor.snapshot().runs[0];
  assert.equal(first.usable, true);
  assert.equal(first.noise, 0);
  assert.throws(() => monitor.change(authorization));
  ctx.now += DAY;
  await monitor.tick();
  assert.equal(ctx.requests, 12, 'a stale session does not repeat a paid check');
  ctx.response = 'B';
  ctx.append();
  await monitor.tick();
  assert.equal(monitor.snapshot().runs[0].confirmed, false);
  monitor.start(false);
  assert.equal(monitor.snapshot().jobs.length, 0);
  assert.throws(() => monitor.change(authorization));
  monitor.start(true);
  monitor.change(authorization);
  ctx.now += 100;
  ctx.append();
  await monitor.tick();
  assert.equal(ctx.requests, 24, 'a fresh grant cannot bypass a paid group reservation');
  ctx.now += DAY;
  await monitor.tick();
  const changed = monitor.snapshot().runs[0];
  assert.equal(changed.referenceId, first.id);
  assert.equal(changed.confirmed, true);
  monitor.change({ action: 'authorize', value: { ...authorization.value, baseUrl: 'https://example.test/second' } });
  await monitor.tick();
  const other = monitor.snapshot().runs[0];
  assert.notEqual(other.route, first.route);
  assert.equal(other.referenceId, undefined);
  const disk = ['prefs.json', 'runs.json'].map(name => fs.readFileSync(path.join(ctx.home, name), 'utf8')).join('');
  assert.doesNotMatch(disk, /temporary-test-key|private-id|private transcript|\/first|\/second/);
  assert.doesNotMatch(JSON.stringify(monitor.snapshot()), /temporary-test-key|\/first|\/second/);
  monitor.change({ action: 'clear' });
  assert.deepEqual(monitor.snapshot().runs, []);
});

test('failed requests pause further batches', async t => {
  const ctx = fixture(t);
  ctx.fail = true;
  ctx.append();
  ctx.monitor.change(authorization);
  await ctx.monitor.tick();
  assert.equal(ctx.monitor.snapshot().jobs[0].failed, true);
  ctx.now += 2 * DAY;
  ctx.append();
  await ctx.monitor.tick();
  assert.equal(ctx.requests, 1);
});
