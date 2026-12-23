'use strict';

// The desktop local paid audit path is retired. The store only reads/prunes the
// legacy local history file written by earlier releases.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createModelEvidenceStore } = require('../../src/electron/modelEvidenceStore');

function legacyRow(id, createdAt) {
  return {
    id,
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

test('legacy local history is read-only, capped and prunable without any provider call', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-evidence-'));
  const file = path.join(dir, 'history.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const rows = Array.from({ length: 25 }, (_, i) => legacyRow('r' + i, new Date(Date.UTC(2026, 0, 1 + i)).toISOString()));
  fs.writeFileSync(file, JSON.stringify(rows));
  const originalFetch = global.fetch;
  let network = 0;
  global.fetch = async () => { network++; throw new Error('read-only store must not call providers'); };
  try {
    const store = createModelEvidenceStore(() => file);
    assert.equal(store.list().length, 20);
    assert.equal(store.list()[0].id, 'r24');
    assert.equal(store.list()[0].usable, true);
    assert.equal('run' in store, false, 'active audit run path is retired');
    store.prune(Date.parse('2026-01-10T00:00:00.000Z'));
    assert.ok(store.list(100).every((row) => row.id !== 'r0' && row.id !== 'r8'));
    assert.ok(store.list(100).some((row) => row.id === 'r24'));
    store.prune(Infinity);
    assert.deepEqual(store.list(), []);
    assert.equal(network, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test('session reader returns only metadata from local files, grouped by prompt', async t => {
  const { loadCallEvidence } = require('../../src/electron/callEvidence');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-call-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, '.claude', 'projects', 'test');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'id.jsonl'), [
    { type: 'user', message: { role: 'user', content: 'hidden prompt' } },
    { type: 'assistant', request_id: 'r', message: { model: 'returned', usage: { output_tokens: 3 }, content: [{ type: 'text', text: 'hidden answer' }] } }
  ].map(row => JSON.stringify(row)).join('\n'));
  const calls = await loadCallEvidence({ home, sessionId: 'id', client: 'claude' });
  assert.equal(calls[0].exchange, 1);
  assert.equal(calls[0].requestId, 'r');
  assert.equal(calls[0].observedModel, 'returned');
  assert.equal(calls[0].metadataMatch, null);
  assert.doesNotMatch(JSON.stringify(calls), /hidden/);
});
