'use strict';

// Cross-origin redirects and error-code propagation for credential-bearing
// Model Fingerprint HTTP requests.

const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');

const transportPath = pathToFileURL(path.resolve(__dirname, '../../src/shared-ui/transport/httpTransport.js')).href;

function storage() {
  const values = new Map();
  const area = (prefix) => ({
    getItem: (key) => values.get(`${prefix}:${key}`) ?? null,
    setItem: (key, value) => values.set(`${prefix}:${key}`, String(value)),
    removeItem: (key) => values.delete(`${prefix}:${key}`)
  });
  return { local: area('local'), session: area('session') };
}

test('Model Fingerprint requests reject redirects while ordinary requests keep defaults', async () => {
  const { createHttpTransport } = await import(transportPath);
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const transport = createHttpTransport({ getSecret: () => 'owner-secret', storage: storage() });
    await transport.request('/api/model-fingerprints/options');
    await transport.request('/api/model-fingerprints/profiles/p1/runs', {
      method: 'POST', body: { operationId: 'op', baseRevision: 1, acceptedPlanVersion: 'plan' }
    });
    await transport.request('/api/model-fingerprints/insights?referenceId=50fb3b44-414a-4c89-9ed4-17d6109d8b66');
    await transport.request('/api/stats');
    assert.equal(calls[0].options.redirect, 'error');
    assert.equal(calls[1].options.redirect, 'error');
    assert.equal(calls[1].options.method, 'POST');
    assert.equal(calls[1].options.headers['content-type'], 'application/json');
    assert.equal(JSON.parse(calls[1].options.body).operationId, 'op');
    assert.equal(calls[2].options.redirect, 'error');
    assert.equal(calls[3].options.redirect, undefined);
    await transport.request('/api/storage/run', { method: 'POST', body: { token: 'preview' } });
    assert.equal(calls[4].options.redirect, 'error');
  } finally {
    global.fetch = originalFetch;
  }
});

test('Model Fingerprint failures retain the Hub error code and retry delay', async () => {
  const { createHttpTransport } = await import(transportPath);
  const originalFetch = global.fetch;
  const queue = [
    new Response(JSON.stringify({ error: 'route_cooldown', code: 'route_cooldown', retryAfterSeconds: 45 }), {
      status: 429, headers: { 'content-type': 'application/json', 'retry-after': '45' }
    }),
    new Response(JSON.stringify({ error: 'stale_revision', code: 'stale_revision' }), {
      status: 409, headers: { 'content-type': 'application/json' }
    }),
    new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401, headers: { 'content-type': 'application/json' }
    })
  ];
  global.fetch = async () => queue.shift();
  try {
    const transport = createHttpTransport({ getSecret: () => 'owner-secret', storage: storage() });
    await assert.rejects(
      () => transport.request('/api/model-fingerprints/profiles/p1/runs', { method: 'POST', body: {} }),
      (error) => error.code === 'route_cooldown' && error.status === 429 && error.retryAfterSeconds === 45
    );
    await assert.rejects(
      () => transport.request('/api/model-fingerprints/profiles/p1', { method: 'PATCH', body: {} }),
      (error) => error.code === 'stale_revision' && error.status === 409 && error.payload.error === 'stale_revision'
    );
    await assert.rejects(
      () => transport.request('/api/model-fingerprints/options'),
      (error) => error.code === 'unauthorized' && error.status === 401
    );
  } finally {
    global.fetch = originalFetch;
  }
});
