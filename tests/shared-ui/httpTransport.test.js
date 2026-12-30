'use strict';

// Stream cancellation must outlive the short handshake timeout.

const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

const transportPath = pathToFileURL(require('node:path').resolve(__dirname, '../../src/shared-ui/transport/httpTransport.js')).href;

test('stopping a live slim stream aborts the underlying fetch after headers', async () => {
  const { createHttpTransport } = await import(transportPath);
  const original = global.fetch;
  let signal;
  let url;
  const alerts = [];
  const changes = [];
  const snapshots = [];
  let cancelled = false;
  let live;
  const ready = new Promise((resolve) => { live = resolve; });
  global.fetch = async (target, options) => {
    url = target;
    signal = options.signal;
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: account-change\ndata: {"reason":"account-fingerprint"}\n\n'));
        controller.enqueue(new TextEncoder().encode('event: account-alert\ndata: {"alertId":"abc"}\n\nevent: stats\r\ndata: {"stats":{"devices":[]}}\r\n\r\n'));
        signal.addEventListener('abort', () => { try { controller.close(); } catch {} });
      },
      cancel() { cancelled = true; }
    }));
  };
  let stop;
  try {
    stop = createHttpTransport({ storage: storage() }).openStream({
      detail: 'slim', onAccountAlert: event => alerts.push(event), onAccountChange: reason => changes.push(reason),
      onStats: stats => snapshots.push(stats), onStatus: status => { if (status === 'live') live(); }
    });
    await ready;
    assert.equal(url, '/api/stats/stream?detail=slim&accountEvents=1');
    assert.deepEqual(changes, ['account-fingerprint']);
    assert.deepEqual(snapshots, [{ devices: [] }]);
    assert.deepEqual(alerts, [{ alertId: 'abc' }]);
    assert.equal(signal.aborted, false);
    stop();
    assert.equal(signal.aborted, true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(cancelled || signal.aborted);
  } finally {
    stop?.();
    global.fetch = original;
  }
});

function storage() {
  const values = new Map();
  return {
    local: {
      getItem: (key) => values.get(`local:${key}`) ?? null,
      setItem: (key, value) => values.set(`local:${key}`, String(value)),
      removeItem: (key) => values.delete(`local:${key}`)
    },
    session: {
      getItem: (key) => values.get(`session:${key}`) ?? null,
      setItem: (key, value) => values.set(`session:${key}`, String(value)),
      removeItem: (key) => values.delete(`session:${key}`)
    }
  };
}

test('a full stream registry delays both the next fetch and the web fallback', async (t) => {
  const { createHttpTransport } = await import(transportPath);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const attempts = [];
  const polls = [];
  const retries = [];
  t.mock.method(global, 'fetch', async (_url, { signal }) => {
    attempts.push(signal);
    return attempts.length === 1
      ? new Response('busy', { status: 503, headers: { 'retry-after': '30' } })
      : new Response('denied', { status: 401 });
  });
  const stop = createHttpTransport({ storage: storage() }).openStream({
    onFallback: () => polls.push(Date.now()), onRetry: (delay) => retries.push(delay)
  });
  t.after(stop);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(retries, [30_000]);
  assert.equal(attempts[0].aborted, true);
  t.mock.timers.tick(29_999);
  assert.equal(attempts.length, 1);
  assert.deepEqual(polls, []);
  t.mock.timers.tick(1);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(attempts.length, 2);
  assert.equal(attempts[1].aborted, true);
  t.mock.timers.tick(300_000);
  assert.equal(attempts.length, 2);
  assert.deepEqual(polls, [30_000]);
});

test('keepalives and invalid snapshots cannot hold a new stream open without data forever', async (t) => {
  const { createHttpTransport } = await import(transportPath);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let stream;
  let signal;
  const states = [];
  const fallbacks = [];
  t.mock.method(global, 'fetch', async (_url, options) => {
    signal = options.signal;
    return new Response(new ReadableStream({ start(controller) { stream = controller; } }));
  });
  const stop = createHttpTransport({ storage: storage() }).openStream({
    onStatus: (status) => states.push(status),
    onFallback: () => fallbacks.push(Date.now())
  });
  t.after(stop);
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  await tick();
  const frames = ': hb\n\nevent: snapshot\ndata: {"stats":null}\n\n';
  for (let i = 0; i < 2; i++) {
    t.mock.timers.tick(30_000);
    stream.enqueue(new TextEncoder().encode(frames));
    await tick();
  }
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(30_000);
  await tick();
  assert.equal(signal.aborted, true);
  assert.ok(states.includes('idle-timeout'));
  assert.equal(states.includes('live'), false);
  assert.equal(fallbacks.length, 2);
});

test('Hub HTTP requests abort with a stable timeout error', async () => {
  const { createHttpTransport } = await import(transportPath);
  const originalFetch = global.fetch;
  global.fetch = async (_url, { signal }) => new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason || Object.assign(new Error('aborted'), { name: 'AbortError' }));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });

  try {
    const transport = createHttpTransport({ storage: storage() });
    await assert.rejects(
      transport.request('/api/stats', { timeoutMs: 10 }),
      (error) => error?.code === 'request_timeout'
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('Hub login exchanges the secret for a cookie without storing it in script storage', async () => {
  const { createHttpTransport } = await import(transportPath);
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({
      ok: true,
      session: { id: 'session-1', deviceName: 'Browser', platform: 'web' }
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const transport = createHttpTransport({ storage: storage() });
    const session = await transport.login('owner-secret', true);
    assert.equal(session.session.id, 'session-1');
    assert.equal(calls[0].url, '/api/auth/login');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(calls[0].options.credentials, 'same-origin');
    const body = JSON.parse(calls[0].options.body);
    assert.equal(body.secret, 'owner-secret');
    assert.equal(body.mode, 'cookie');
    assert.equal(transport.secret.load(), '');
  } finally {
    global.fetch = originalFetch;
  }
});

test('Hub login reports an old Hub so the caller can fall back to the secret', async () => {
  const { createHttpTransport } = await import(transportPath);
  const originalFetch = global.fetch;
  global.fetch = async () => new Response(JSON.stringify({ error: 'not_found' }), {
    status: 404,
    headers: { 'content-type': 'application/json' }
  });
  try {
    const transport = createHttpTransport({ storage: storage() });
    await assert.rejects(
      transport.login('owner-secret', true),
      (error) => error?.code === 'session_auth_unsupported' && error?.status === 404
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('Hub HTTP transport still honors an explicit caller abort', async () => {
  const { createHttpTransport } = await import(transportPath);
  const originalFetch = global.fetch;
  global.fetch = async (_url, { signal }) => new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('caller aborted'), { name: 'AbortError' }));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });

  try {
    const controller = new AbortController();
    const transport = createHttpTransport({ storage: storage() });
    const request = transport.request('/api/stats', { signal: controller.signal, timeoutMs: 1000 });
    controller.abort();
    await assert.rejects(request, /caller aborted/);
  } finally {
    global.fetch = originalFetch;
  }
});
