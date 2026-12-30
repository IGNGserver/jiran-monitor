'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createHubCapabilityProjection,
  mergeAuthorizedCapabilities
} = require('../../src/electron/hubCapabilityProjection');

function response(body, { ok = true } = {}) {
  return { ok, json: async () => body };
}

test('authorized capability projection is fresh, authenticated, redirect-safe and client-only', async () => {
  const calls = [];
  const connection = { url: 'https://hub.example/', secret: 'session-token' };
  const projection = createHubCapabilityProjection({
    getConnection: () => connection,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return response({
        authenticated: true,
        capabilities: {
          hubModelFingerprints: true,
          modelFingerprintVersion: 1,
          providers: ['secret-provider-choice'],
          keyringReady: true,
          spend: { used: 1 },
          incidents: ['private']
        }
      });
    }
  });
  assert.equal(projection.status(), 'loading');
  assert.equal(projection.advertised(), false, 'not advertised before an authenticated fetch');
  const result = await projection.ensureFresh();
  assert.deepEqual(result, { supported: true });
  assert.equal(projection.status(), 'supported');
  assert.equal(projection.advertised(), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://hub.example/api/capabilities');
  assert.equal(calls[0].options.headers.authorization, 'Bearer session-token');
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[0].options.cache, 'no-store');
});

test('the renderer projection adds only the two booleans and never exposes extras', () => {
  const base = {
    stats: true,
    desktopSettings: true,
    modelEvidence: false,
    providers: ['x'],
    spend: { used: 1 },
    incidents: [],
    keyringReady: true
  };
  const on = mergeAuthorizedCapabilities(base, { clientMode: true, advertised: true });
  assert.equal(on.hubModelFingerprints, true);
  assert.equal(on.modelFingerprintVersion, 1);
  assert.equal(on.providers, undefined, 'extras are not part of the authorized projection');
  assert.equal(on.spend, undefined);
  assert.equal(on.incidents, undefined);
  assert.equal(on.keyringReady, undefined);
  // Local mode, stale/unsupported versions and non-boolean advertisements fail closed.
  for (const options of [
    { clientMode: false, advertised: true },
    { clientMode: true, advertised: false },
    { clientMode: false, advertised: false }
  ]) {
    const off = mergeAuthorizedCapabilities({ stats: true, hubModelFingerprints: true, modelFingerprintVersion: 1 }, options);
    assert.equal(off.hubModelFingerprints, undefined);
    assert.equal(off.modelFingerprintVersion, undefined);
  }
});

test('unsupported versions and failed reads fail closed, and connection changes invalidate', async () => {
  let connection = { url: 'https://hub.example', secret: 'a' };
  let body = { authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 2 } };
  let ok = true;
  let failure = false;
  const calls = [];
  const projection = createHubCapabilityProjection({
    getConnection: () => connection,
    fetchImpl: async (_url, options) => {
      calls.push(options);
      if (failure) throw new Error('offline');
      return response(body, { ok });
    }
  });
  await projection.ensureFresh();
  assert.equal(projection.status(), 'unsupported');
  assert.equal(projection.advertised(), false, 'unknown major version is unsupported');
  body = { authenticated: true, capabilities: { hubModelFingerprints: 'true', modelFingerprintVersion: 1 } };
  await projection.ensureFresh();
  assert.equal(projection.advertised(), false, 'non-boolean advertisement is unsupported');
  body = { authenticated: false, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } };
  await projection.ensureFresh();
  assert.equal(projection.advertised(), false, 'require an authenticated response');
  body.authenticated = true;
  ok = false;
  await projection.ensureFresh();
  assert.equal(projection.advertised(), false, 'HTTP failure fails closed');
  ok = true;
  failure = true;
  await projection.ensureFresh();
  assert.equal(projection.status(), 'failed');
  assert.equal(projection.advertised(), false, 'network failure fails closed');
  failure = false;
  await projection.ensureFresh();
  assert.equal(projection.advertised(), true);

  connection = { url: 'https://hub.example', secret: 'b' };
  assert.equal(projection.advertised(), false, 'credential change invalidates the projection');
  const before = calls.length;
  await projection.ensureFresh();
  assert.equal(calls.length, before + 1);
  assert.equal(calls.at(-1).headers.authorization, 'Bearer b');
  assert.equal(projection.advertised(), true);
  connection.url = 'http://hub.example';
  await projection.ensureFresh();
  assert.equal(calls.length, before + 1, 'legacy HTTP opt-in does not apply to fingerprint capabilities');
  assert.equal(projection.advertised(), false);
});

test('concurrent reads share one request and invalidation discards late replies', async () => {
  let release;
  let calls = 0;
  const connection = { url: 'https://hub.example', secret: 's' };
  const projection = createHubCapabilityProjection({
    getConnection: () => connection,
    fetchImpl: () => {
      calls += 1;
      return new Promise((resolve) => {
        release = () => resolve(response({ authenticated: true, capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } }));
      });
    }
  });
  const first = projection.ensureFresh();
  const second = projection.ensureFresh();
  assert.equal(calls, 1, 'single-flight per projection');
  release();
  await Promise.all([first, second]);
  assert.equal(projection.advertised(), true);

  const third = projection.ensureFresh();
  // ensureFresh reuses a settled supported projection for the same connection.
  assert.equal(calls, 1);
  await third;
  projection.invalidate();
  assert.equal(projection.advertised(), false);
  const fourth = projection.ensureFresh();
  release();
  await fourth;
  assert.equal(calls, 2);
  assert.equal(projection.advertised(), true);

  // A reply that lands after an invalidation cannot resurrect authorization.
  projection.invalidate();
  const pending = projection.refresh();
  projection.invalidate();
  release();
  await pending;
  assert.equal(projection.advertised(), false);
});

test('no upstream request is made without an active client connection', async () => {
  let calls = 0;
  const projection = createHubCapabilityProjection({
    getConnection: () => null,
    fetchImpl: async () => { calls += 1; return response({ capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } }); }
  });
  await projection.ensureFresh();
  assert.equal(calls, 0);
  assert.equal(projection.advertised(), false);
  assert.equal(mergeAuthorizedCapabilities({ stats: true }, { clientMode: false, advertised: projection.advertised() }).hubModelFingerprints, undefined);
});

test('account probe consent version comes only from the current authenticated Hub', async () => {
  const connection = { url: 'https://hub.example', secret: 'fixture' };
  const capabilities = { accountDirectory: true, hubQuotaReports: true, accountProbes: true, accountProbesVersion: 1, disclaimerVersion: '2026-12-v1' };
  const projection = createHubCapabilityProjection({
    getConnection: () => connection,
    fetchImpl: async () => response({ authenticated: true, capabilities })
  });
  const project = clientMode => mergeAuthorizedCapabilities(capabilities, {
    clientMode, ...projection.accountFeatures(), disclaimerVersion: projection.disclaimerVersion()
  });
  assert.deepEqual(project(true), {});
  await projection.ensureFresh();
  assert.deepEqual(project(true), capabilities);
  assert.deepEqual(project(false), {});
  connection.url = 'https://next.example';
  assert.deepEqual(project(true), {});
});
