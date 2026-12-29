'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { gunzipSync } = require('node:zlib');
const { createAgentCompressionHint } = require('../../src/agent/ingestCompression');
const { postSyncPayload, resetNegotiatedGzipTargets } = require('../../src/shared/syncPayload');

const hub = 'https://private.example/team-a';
const summary = { deviceId: 'test-laptop', hostname: 'local-name', today: { models: { ['tool'.repeat(600)]: 42 } } };
const day = 24 * 60 * 60 * 1000;

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-agent-compression-'));
  t.after(() => {
    resetNegotiatedGzipTargets();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const file = path.join(dir, 'upload.json');
  let time = 10 * day;
  const calls = [];
  async function restart({ url = hub, status = 200, advertise = true, rejectGzip = false } = {}) {
    resetNegotiatedGzipTargets();
    const hint = createAgentCompressionHint(url, { file, now: () => time });
    const upload = async (target, request) => {
      assert.equal(target, url + '/api/ingest');
      assert.equal(request.method, 'POST');
      const gzip = request.headers['content-encoding'] === 'gzip';
      calls.push(gzip);
      const received = JSON.parse(gzip ? gunzipSync(request.body) : request.body);
      assert.equal(received.deviceId, summary.deviceId);
      assert.deepEqual(received.today, summary.today);
      return new Response('{"ok":true}', {
        status: gzip && rejectGzip ? 415 : status,
        headers: advertise ? { 'x-jiran-accept-ingest-encoding': 'gzip' } : {}
      });
    };
    const { gzipSupported } = await postSyncPayload(upload, url + '/api/ingest', { summary, gzip: hint.gzip });
    hint.acknowledge(gzipSupported);
  }
  return { file, calls, restart, advance(ms) { time += ms; } };
}

test('a restarted agent reuses only an acknowledged encoding at the same target, without a probe', async (t) => {
  const f = fixture(t);
  await f.restart({ status: 429 });
  await f.restart({ advertise: false });
  assert.equal(fs.existsSync(f.file), false);
  await f.restart();
  const saved = fs.readFileSync(f.file, 'utf8');
  assert.doesNotMatch(saved, /private|team-a|laptop|tool|local-name/);
  assert.ok(saved.length < 180);
  f.advance(5000);
  await f.restart();
  assert.equal(fs.readFileSync(f.file, 'utf8'), saved);
  await f.restart({ url: 'https://private.example/team-b', advertise: false });
  await f.restart({ url: 'https://other.example/team-a', advertise: false });
  f.advance(day);
  await f.restart();
  f.advance(-1000);
  await f.restart();
  assert.deepEqual(f.calls, [false, false, false, true, false, false, false, false]);
});

test('a rejecting proxy wins over the upstream advertisement across cron invocations', async (t) => {
  const f = fixture(t);
  await f.restart();
  await f.restart({ rejectGzip: true });
  await f.restart({ rejectGzip: true });
  await f.restart({ rejectGzip: true });
  f.advance(day);
  await f.restart();
  await f.restart();
  assert.deepEqual(f.calls, [false, true, false, false, false, false, true]);
});

test('invalid or unwritable optional cache state never prevents an upload', async (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, '{"gzip":true}');
  await f.restart();
  const saved = fs.readFileSync(f.file, 'utf8');
  fs.writeFileSync(f.file, saved.padEnd(1024));
  await f.restart();
  fs.writeFileSync(f.file, '{');
  await f.restart();
  fs.unlinkSync(f.file);
  fs.mkdirSync(f.file);
  await f.restart();
  assert.deepEqual(f.calls, [false, false, false, false]);
});

test('an error response never enables compression, even within a running process', async (t) => {
  const f = fixture(t);
  const hint = createAgentCompressionHint(hub, { file: f.file });
  const headers = { 'x-jiran-accept-ingest-encoding': 'gzip' };
  for (const status of [401, 429, 503, 200]) {
    const upload = async (_, request) => {
      assert.equal(request.headers['content-encoding'], undefined);
      return new Response('{}', { status, headers });
    };
    const { gzipSupported } = await postSyncPayload(upload, hub + '/api/ingest', { summary });
    hint.acknowledge(gzipSupported);
    assert.equal(fs.existsSync(f.file), status === 200);
  }
});
