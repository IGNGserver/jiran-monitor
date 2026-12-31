'use strict';

// Desktop local mode only indexes local session metadata. Active paid probes
// (automatic authorization jobs and manual endpoint audits) are retired: these
// tests pin that the local monitor makes zero provider requests, exposes no
// probe API, and keeps only local records/aliases plus read-only legacy history.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createModelMonitor } = require('../../src/electron/modelMonitor');
const { createModelEvidenceStore } = require('../../src/electron/modelEvidenceStore');
const { loadCallEvidence } = require('../../src/electron/callEvidence');

function legacyRecord(createdAt = new Date(Date.now() - 86_400_000).toISOString()) {
  return {
    id: 'legacy-run-1',
    endpoint: 'gateway.example',
    route: 'route-1',
    createdAt,
    probeCount: 8,
    automatic: true,
    confirmed: false,
    referenceId: null,
    audit: {
      version: 2,
      claimedModel: 'm',
      verdict: 'match',
      behavior: 'match',
      successfulCount: 8,
      sampleCount: 8,
      metadataMatch: true,
      comparable: true,
      observedModels: ['m'],
      features: { noise: 0, probes: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8 } }
    }
  };
}

function fixture(t, { legacyRuns = [] } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-monitor-'));
  const dir = path.join(home, '.claude', 'projects', 'test');
  fs.mkdirSync(dir, { recursive: true });
  const session = { client: 'claude', sessionId: 's', totalTokens: 0 };
  const ctx = { now: Date.now(), reads: 0, network: 0, home };
  const runsPath = path.join(home, 'runs.json');
  if (legacyRuns.length) fs.writeFileSync(runsPath, JSON.stringify(legacyRuns));
  ctx.append = () => {
    session.lastUsedAt = new Date(ctx.now).toISOString();
    session.totalTokens++;
    fs.appendFileSync(path.join(dir, 's.jsonl'), [
      { type: 'user', message: { role: 'user', content: 'private transcript' } },
      { type: 'assistant', timestamp: session.lastUsedAt, requested_model: 'm', request_id: 'private-id',
        message: { model: 'other', usage: { output_tokens: 1 } } }
    ].map(row => JSON.stringify(row)).join('\n') + '\n');
  };
  const store = createModelEvidenceStore(() => runsPath);
  const monitor = createModelMonitor({
    home,
    store,
    now: () => ctx.now,
    device: () => ({ today: { sessions: { s: session } } }),
    file: () => path.join(home, 'prefs.json'),
    read: (...args) => { ctx.reads++; return loadCallEvidence(...args); }
  });
  t.after(() => { monitor.start(false); fs.rmSync(home, { recursive: true, force: true }); });
  monitor.start(true);
  return Object.assign(ctx, { monitor, store, runsPath });
}

test('local scans index calls, reuse unchanged sessions, keep aliases and clear without touching transcripts', async t => {
  const ctx = fixture(t, { legacyRuns: [legacyRecord()] });
  const { monitor } = ctx;
  const originalFetch = global.fetch;
  global.fetch = async () => { ctx.network++; throw new Error('local mode must not call providers'); };
  try {
    ctx.append();
    await monitor.tick();
    const first = monitor.snapshot();
    assert.equal(first.records[0].exchange, 1);
    assert.equal(first.records[0].observedModel, 'other');
    assert.doesNotMatch(JSON.stringify(first), /private transcript/);
    assert.equal(ctx.network, 0, 'scanning must not contact any provider');
    // Legacy history stays readable and no job state is exposed.
    assert.deepEqual(first.jobs, []);
    assert.equal(first.runs.length, 1);
    assert.equal(first.runs[0].id, 'legacy-run-1');
    await monitor.tick();
    assert.equal(ctx.reads, 1);
    assert.deepEqual(monitor.snapshot(first.revision), { revision: first.revision });
    const alias = ['claude', '', 'm', 'other'];
    monitor.change({ action: 'alias', value: alias });
    assert.deepEqual(monitor.snapshot().aliases, [alias]);
    monitor.change({ action: 'clear' });
    ctx.now += 1000;
    ctx.append();
    await monitor.tick();
    assert.deepEqual(monitor.snapshot().records.map(r => r.exchange), [2]);
    assert.deepEqual(monitor.snapshot().runs, []);
    assert.deepEqual(monitor.snapshot().aliases, []);
    monitor.change({ action: 'enabled', value: false });
    assert.equal(monitor.snapshot().records.length, 0);
    assert.equal(ctx.network, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test('retired local paid actions are rejected without side effects or jobs', async t => {
  const ctx = fixture(t);
  const { monitor } = ctx;
  const legacyAuth = { action: 'authorize', value: { authorized: true, baseUrl: 'https://example.test/v1', model: 'm', probeCount: 12, apiKey: 'secret' } };
  for (const body of [legacyAuth, { action: 'authorize', value: { authorized: false } }, { action: 'stop', value: 'route' }, { action: 'unknown' }]) {
    assert.throws(() => monitor.change(body), (error) => error.code === 'invalid_monitor_action');
  }
  assert.deepEqual(monitor.snapshot().jobs, []);
  assert.equal('manual' in monitor, false, 'no local paid audit entry point is exposed');
  monitor.change({ action: 'alias', value: ['claude', '', 'm', 'other'] });
  assert.doesNotMatch(fs.readFileSync(path.join(ctx.home, 'prefs.json'), 'utf8'), /secret/);
});

test('state changes keep settings local and normalized', async t => {
  const ctx = fixture(t);
  const { monitor } = ctx;
  assert.equal(monitor.change({ action: 'days', value: 7 }).days, 7);
  assert.equal(monitor.change({ action: 'enabled', value: false }).enabled, false);
  assert.throws(() => monitor.change({ action: 'days', value: 1000 }), (error) => error.code === 'invalid_monitor_action');
});
