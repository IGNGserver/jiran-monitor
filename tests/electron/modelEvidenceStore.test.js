'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createModelEvidenceStore } = require('../../src/electron/modelEvidenceStore');

test('local HTTP checks compare a chosen run, cap history and keep secrets and raw samples off disk', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-evidence-'));
  const file = path.join(dir, 'history.json');
  const server = http.createServer((request, response) => {
    assert.equal(request.url, '/v1/chat/completions');
    assert.equal(request.headers.authorization, 'Bearer ephemeral');
    response.setHeader('request-id', 'ephemeral');
    response.end(JSON.stringify({
      model: 'm', choices: [{ message: { content: 'private-output' } }],
      usage: { prompt_tokens: 18, completion_tokens: 1 }
    }));
  });
  t.after(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const options = { baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1', model: 'm', apiKey: 'ephemeral', probeCount: 8 };
  const store = createModelEvidenceStore(() => file);
  const first = await store.run({ ...options, referenceId: '' });
  assert.equal(first.saved, true);
  assert.doesNotMatch(JSON.stringify(first), /ephemeral|private-output/);
  const second = await store.run({ ...options, referenceId: first.id });
  assert.equal(second.audit.verdict, 'match');
  assert.equal(store.list()[0].id, second.id);
  await assert.rejects(store.run({ ...options, model: 'other', referenceId: first.id }), { code: 'invalid_reference' });
  for (let i = 0; i < 19; i++) await store.run({ ...options, probeCount: 1 });
  assert.equal(store.list().length, 20);
  assert.equal(store.list()[0].usable, false);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /ephemeral|private-output|requestId|samples|apiKey/);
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
