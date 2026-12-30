'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { Writable } = require('node:stream');
const { createGunzip, gunzipSync } = require('node:zlib');
const test = require('node:test');
const { createSseWriter } = require('../../src/hub/sseWriter');

function response(accepted, write, highWaterMark) {
  const res = new Writable({ highWaterMark, write });
  res.req = { headers: { 'accept-encoding': accepted } };
  res.writeHead = (status, headers) => { res.status = status; res.headers = headers; };
  return res;
}

test('SSE negotiates one gzip stream and flushes snapshot, heartbeat and updates before close', { timeout: 5000 }, async () => {
  const decoder = createGunzip();
  const chunks = [];
  const res = response('br, gzip, deflate', (chunk, _encoding, done) => {
    chunks.push(chunk);
    decoder.write(chunk, done);
  });
  const writer = createSseWriter(res);
  assert.equal(res.status, 200);
  assert.equal(res.headers.vary, 'accept-encoding');
  assert.equal(res.headers['content-encoding'], 'gzip');
  assert.equal(res.headers['x-accel-buffering'], 'no');
  const text = '计然 usage '.repeat(20000);
  const frames = ['event: snapshot\ndata: ' + text + '\n\n', ': hb\n\n', 'event: stats\ndata: changed\n\n'];
  const stream = decoder.setEncoding('utf8')[Symbol.asyncIterator]();
  for (const frame of frames) {
    writer.write(frame, frame.startsWith(':') ? 'heartbeat' : 'data');
    let received = '';
    while (received.length < frame.length) {
      const { done, value } = await stream.next();
      assert.equal(done, false);
      received += value;
    }
    assert.equal(received, frame);
  }
  const finished = once(res, 'finish');
  writer.end();
  await finished;
  decoder.end();
  assert.equal(gunzipSync(Buffer.concat(chunks)).toString(), frames.join(''));
  assert.equal(writer.write('late'), false);
});

for (const encoding of ['identity', 'br', 'gzip;q=0, *;q=1', '']) {
  test('SSE preserves identity and keeps just the latest pending frame for ' + (encoding || 'absent encoding'), async () => {
    const chunks = [];
    let release;
    const res = response(encoding, (chunk, _encoding, done) => {
      chunks.push(chunk.toString());
      if (chunks.length === 1) release = done;
      else done();
    }, 1);
    const writer = createSseWriter(res);
    assert.equal(res.headers['content-encoding'], undefined);
    writer.write('snapshot');
    writer.write('old');
    writer.write('new');
    writer.write('heartbeat', 'heartbeat');
    assert.deepEqual(chunks, ['snapshot']);
    const drain = once(res, 'drain');
    release();
    await drain;
    writer.end();
    assert.deepEqual(chunks, ['snapshot', 'new']);
  });
}

for (const encoding of ['identity', 'gzip']) {
  test('a stalled ' + encoding + ' stream preserves independent account invalidations and the latest snapshot', { timeout: 3000 }, async () => {
    const decoder = encoding === 'gzip' ? createGunzip() : null;
    const expected = 'snapshot\nalert-99\nstats-99\nprobe-99\nack-99\n';
    const first = Promise.withResolvers();
    const received = Promise.withResolvers();
    let text = '';
    function consume(chunk) {
      text += chunk.toString();
      if (text.length >= expected.length) received.resolve();
    }
    decoder?.on('data', consume);
    let blocked = true;
    const res = response(encoding, (chunk, _, done) => {
      if (decoder) decoder.write(chunk);
      else consume(chunk);
      if (blocked) first.resolve(done);
      else done();
    }, 1);
    const writer = createSseWriter(res);
    writer.write('snapshot\n');
    writer.write(': hb\n', 'heartbeat');
    for (let i = 0; i < 100; i++) {
      writer.write('alert-' + i + '\n', 'account-alert');
      writer.write('stats-' + i + '\n');
      writer.write('probe-' + i + '\n', 'account-fingerprint');
      writer.write('ack-' + i + '\n', 'account-alert-acknowledged');
    }
    writer.write(': hb\n', 'heartbeat');
    const release = await first.promise;
    blocked = false;
    release();
    await received.promise;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(text, expected);
    const finished = once(res, 'finish');
    writer.end();
    await finished;
    decoder?.destroy();
  });

  test('closing a stalled ' + encoding + ' stream releases the socket on revocation', { timeout: 3000 }, async () => {
    let writing;
    const blocked = new Promise((resolve) => { writing = resolve; });
    const res = response(encoding, () => writing(), 1);
    const writer = createSseWriter(res);
    writer.write('data: snapshot\n\n');
    await blocked;
    assert.equal(res.writableNeedDrain, true);
    const closed = once(res, 'close');
    writer.end();
    await closed;
    assert.equal(res.destroyed, true);
    assert.equal(writer.write('late'), false);
  });
}

test('a compressed writer coalesces updates while stalled and drops the socket at the deadline', { timeout: 3000 }, async () => {
  const res = response('gzip', () => {}, 1);
  const writer = createSseWriter(res, { timeoutMs: 60 });
  const closed = once(res, 'close');
  writer.write('data: ' + 'payload'.repeat(100000) + '\n\n');
  for (let i = 0; i < 100; i++) writer.write('data: ' + i + '\n\n');
  const guard = setTimeout(() => assert.fail('slow stream was retained'), 2000);
  try { await closed; } finally { clearTimeout(guard); }
  assert.equal(res.destroyed, true);
  writer.end();
  writer.end();
});
