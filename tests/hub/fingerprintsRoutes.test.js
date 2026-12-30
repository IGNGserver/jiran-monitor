'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const { createHub } = require('../../src/hub/server');
const { MemoryRepository } = require('./memory-repository');
const { createMemoryFingerprintStore } = require('../helpers/fingerprintStore');
const { createFingerprints, handle } = require('../../src/hub/fingerprints/routes');
const { LIMITS } = require('../../src/hub/fingerprints/policy');
const { newKey, successResponse } = require('../helpers/fingerprintTestKit');

function makeService(t, options = {}) {
  const clock = { value: 1_700_000_000_000 };
  const store = createMemoryFingerprintStore({ now: () => clock.value });
  const response = { model: 'atlas-3', fail: null };
  const transport = options.transport || (async (url, target, headers, body) => {
    if (response.fail) throw response.fail;
    const protocol = url.pathname.endsWith('/responses')
      ? 'openai_responses'
      : url.pathname.endsWith('/messages') ? 'anthropic_messages' : 'openai_chat';
    return successResponse(protocol, body, { model: response.model });
  });
  const service = createFingerprints({
    store,
    env: {
      JIRAN_FP_ENABLED: '1',
      JIRAN_FP_KEY: newKey(),
      ...(options.env || {})
    },
    transport,
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    scanIntervalMs: 3_600_000,
    maintenanceIntervalMs: 3_600_000,
    rateLimit: options.rateLimit,
    logger: { warn() {} }
  });
  t.after(async () => { await service.stop(); });
  return { service, store, response, advance: ms => { clock.value += ms; } };
}

async function readJson(port, path, { method = 'GET', headers = {}, body, rawBody } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined || rawBody !== undefined) {
    if (!Object.keys(requestHeaders).some(key => key.toLowerCase() === 'content-type')) {
      requestHeaders['content-type'] = 'application/json';
    }
  }
  if (requestHeaders.authorization === undefined && requestHeaders.cookie === undefined) {
    requestHeaders.authorization = 'Bearer owner-secret';
  }
  if (requestHeaders['x-forwarded-proto'] === undefined) requestHeaders['x-forwarded-proto'] = 'https';
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: requestHeaders,
    body: rawBody !== undefined ? rawBody : (body === undefined ? undefined : JSON.stringify(body))
  });
  const text = await response.text();
  let parsed;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { status: response.status, headers: response.headers, body: parsed };
}

function profileBody(overrides = {}) {
  return {
    profileId: crypto.randomUUID(),
    name: 'Local route',
    baseUrl: 'http://127.0.0.1:11434/v1',
    protocol: 'openai_chat',
    requestedModel: 'chat-default',
    expectedModel: 'atlas-3',
    allowPrivateNetwork: true,
    credential: { kind: 'api_key', apiKey: 'http-secret-key' },
    ...overrides
  };
}

test('options and status agree on readiness even when only the heartbeat changes', async () => {
  const now = 1_700_000_000_000;
  const store = createMemoryFingerprintStore({ now });
  const cutoff = now - LIMITS.workerStaleMs;
  for (const [ring, dispatchEnabled, lastTickAt, state, blockedReason, workerReady] of [
    [true, true, null, 'ready', null, true],
    [true, true, cutoff, 'ready', null, true],
    [true, true, cutoff - 1, 'paused', 'worker_unavailable', false],
    [true, false, cutoff, 'paused', 'dispatch_disabled', false],
    [false, false, cutoff - 1, 'blocked', 'keyring_unavailable', false],
    [false, true, now, 'blocked', 'keyring_unavailable', true]
  ]) {
    Object.assign(store.state.control, { dispatchEnabled, lastTickAt });
    const params = new URLSearchParams({ since: store.state.control.feedRev });
    const status = await handle(store, { ring }, 'GET', 'status', params);
    const options = await handle(store, { ring }, 'GET', 'options', new URLSearchParams());
    params.set('compact', '1');
    const heartbeat = await handle(store, { ring }, 'GET', 'status', params);
    assert.equal(status.unchanged, true);
    assert.equal(heartbeat.unchanged, true);
    assert.equal(heartbeat.asOf, status.asOf);
    assert.equal(heartbeat.revision, status.revision);
    assert.equal(heartbeat.ready, status.ready);
    assert.equal(status.ready, state === 'ready');
    assert.equal(options.ready, status.ready);
    assert.deepEqual(options.execution, { state, blockedReason, workerReady, dispatchEnabled, keyringReady: ring });
    for (const [key, value] of Object.entries(options.execution)) {
      assert.equal(status[key === 'state' ? 'executionState' : key], value);
      assert.equal(heartbeat[key === 'state' ? 'executionState' : key], value);
    }
  }
});

test('compact status validates before reading and only skips the matching inbox', async () => {
  const store = createMemoryFingerprintStore();
  const queries = [];
  for (const key of ['readControl', 'readStatus']) {
    const read = store[key];
    store[key] = () => { queries.push(key); return read(); };
  }
  const read = params => handle(store, {}, 'GET', 'status', new URLSearchParams(params));
  for (const query of ['compact=1', 'since=1&compact=0', 'since=1&compact=', 'since=x', 'since=x&compact=1']) {
    await assert.rejects(read(query), { code: 'invalid_query' });
  }
  await assert.rejects(read('since=1&compact=1&compact=1'), { code: 'duplicate_query' });
  assert.deepEqual(queries, []);
  const since = String(store.state.control.feedRev);
  const compact = await read({ since, compact: 1 });
  assert.deepEqual(queries.splice(0), ['readControl']);
  assert.equal(compact.unchanged, true);
  assert.equal(Object.hasOwn(compact, 'recentIncidentIds'), false);
  assert.equal(Object.hasOwn(compact, 'activeRunCount'), false);
  const legacy = await read({ since });
  assert.deepEqual(queries.splice(0), ['readStatus']);
  assert.deepEqual(legacy.recentIncidentIds, []);
  assert.equal(legacy.unchanged, true);
  store.state.control.feedRev++;
  const changed = await read({ since, compact: 1 });
  assert.deepEqual(queries.splice(0), ['readControl', 'readStatus']);
  assert.equal(changed.unchanged, undefined);
  assert.deepEqual(changed, await read({}));
});

test('history and alert pages retain their filters, cursor order and pre-query revision', async () => {
  const profileId = crypto.randomUUID();
  const operationId = crypto.randomUUID();
  const from = '2026-12-10T00:00:00Z';
  const to = '2026-12-11T00:00:00Z';
  const at = Date.parse(from) + 5000;
  const ids = [crypto.randomUUID(), crypto.randomUUID()].sort().reverse();
  for (const [resource, method, time, filters] of [
    ['runs', 'listRuns', 'queuedAt', { operationId, source: 'manual', state: 'completed', identity: 'expected', behavior: 'consistent' }],
    ['alerts', 'listIncidents', 'lastSeen', { state: 'open', severity: 'high', family: 'identity' }]
  ]) {
    const requests = [];
    const store = {
      async readControl() { return { feedRev: 17 + requests.length, now: at }; },
      async [method](query) {
        requests.push(query);
        return ids.slice(query.cursor ? 1 : 0).map(id => ({ ...filters, id, profileId, [time]: at }));
      }
    };
    const params = new URLSearchParams({ ...filters, profileId, from, to, limit: 1 });
    const first = await handle(store, {}, 'GET', resource, params);
    assert.equal(first.revision, '17');
    assert.equal(first.asOf, new Date(at).toISOString());
    assert.deepEqual(first.items.map(item => item.id), [ids[0]]);
    assert.equal(first.nextCursor, `${at}.${ids[0]}`);
    params.set('cursor', first.nextCursor);
    const second = await handle(store, {}, 'GET', resource, params);
    assert.equal(second.revision, '18');
    assert.deepEqual(second.items.map(item => item.id), [ids[1]]);
    assert.equal(second.nextCursor, null);
    const expected = { ...filters, profileId, fromMs: Date.parse(from), toMs: Date.parse(to), limit: 1 };
    assert.deepEqual(requests, [expected, { ...expected, cursor: { at, id: ids[0] } }]);
  }
});

test('one read returns only progress counters for currently active fingerprint runs', async () => {
  const store = createMemoryFingerprintStore();
  const queued = { id: crypto.randomUUID(), state: 'queued', sent: 0, valid: 0 };
  const running = { id: crypto.randomUUID(), state: 'running', sent: 4, valid: 3 };
  const completed = { id: crypto.randomUUID(), state: 'completed', sent: 8, valid: 8 };
  for (const run of [queued, running, completed]) {
    store.state.runs.set(run.id, {
      ...run, activeProfileId: run === completed ? null : crypto.randomUUID(),
      snapshot: { requestedModel: 'private' }, operationId: crypto.randomUUID()
    });
  }
  const before = structuredClone(store.state);
  const progress = await handle(store, {}, 'GET', 'progress', new URLSearchParams());
  assert.equal(progress.revision, String(before.control.feedRev));
  assert.deepEqual(progress.items.sort((a, b) => a.state.localeCompare(b.state)), [queued, running]);
  const since = new URLSearchParams({ since: progress.revision });
  assert.deepEqual(await handle(store, {}, 'GET', 'progress', since),
    { revision: progress.revision, unchanged: true });
  assert.deepEqual(store.state, before);
  store.state.control.feedRev++;
  store.state.runs.clear();
  const finished = await handle(store, {}, 'GET', 'progress', since);
  assert.deepEqual(finished, { revision: String(store.state.control.feedRev), items: [] });
});

test('run details use the revision from before reading samples so a concurrent observation stays visible', async () => {
  const id = crypto.randomUUID();
  const store = createMemoryFingerprintStore();
  store.state.runs.set(id, { id, state: 'running', activeProfileId: crypto.randomUUID(), sent: 1, valid: 0 });
  const read = path => handle(store, {}, 'GET', path, new URLSearchParams());
  const first = await read('progress');
  const listSamples = store.listSamples;
  store.listSamples = async runId => {
    const samples = await listSamples(runId);
    store.state.control.feedRev++;
    return samples;
  };
  const detail = await read('runs/' + id);
  const next = await read('progress');
  assert.equal(detail.revision, first.revision);
  assert.deepEqual(next.items, first.items);
  assert.notEqual(next.revision, detail.revision);
});

test('conditional run reads skip unchanged samples but still report completion, expiry and missing runs', async () => {
  const store = createMemoryFingerprintStore();
  const id = crypto.randomUUID();
  const row = { id, state: 'running', activeProfileId: crypto.randomUUID(), sent: 1, valid: 0 };
  store.state.runs.set(id, row);
  const read = (runId, since) => handle(store, {}, 'GET', 'runs/' + runId, new URLSearchParams({ since }));
  const revision = String(store.state.control.feedRev);
  let samples = 0;
  store.listSamples = async () => { samples++; return []; };
  assert.deepEqual(await read(id, revision), { revision, unchanged: true });
  assert.equal(samples, 0);
  await assert.rejects(read(crypto.randomUUID(), revision), { status: 404, code: 'not_found' });
  await assert.rejects(read(id, 'bad'), { status: 400, code: 'invalid_query' });
  store.state.control.feedRev++;
  assert.equal((await read(id, revision)).run.id, id);
  row.state = 'completed';
  row.activeProfileId = null;
  row.finishedAt = store.now();
  const terminal = await read(id, String(store.state.control.feedRev));
  assert.equal(terminal.run.state, 'completed');
  assert.equal(terminal.samplesExpired, true);
  assert.equal(samples, 2);
});

test('fingerprint queries reject invalid or cross-list filters with their established errors', async () => {
  const store = createMemoryFingerprintStore();
  for (const [resource, query, code] of [
    ['alerts', 'profileId=bad'], ['runs', 'operationId=bad'], ['progress', 'limit=1'], ['runs', 'since=1'],
    ['progress', 'since='], ['progress', 'since=-1'], ['progress', 'since=0&since=0', 'duplicate_query'],
    ['runs', 'state=open'], ['alerts', 'state=completed'],
    ['runs', 'severity=high'], ['alerts', 'source=manual'],
    ['runs', 'identity=other'], ['runs', 'behavior=other'],
    ['alerts', 'family=other'], ['alerts', 'severity=other'],
    ['runs', 'from=2026-12-12&to=2026-12-12'],
    ['alerts', 'from=2026-12-13&to=2026-12-12'],
    ['profiles', 'limit=101', 'invalid_limit'], ['runs', 'limit=0', 'invalid_limit'],
    ['alerts', 'cursor=bad', 'invalid_cursor'], ['alerts', 'to=bad', 'invalid_date'],
    ['runs', 'limit=1&limit=2', 'duplicate_query'], ['status', 'since=bad']
  ]) {
    await assert.rejects(handle(store, {}, 'GET', resource, new URLSearchParams(query)),
      { code: code || 'invalid_query', status: 400 }, resource + '?' + query);
  }
});

test('capabilities advertise fingerprints only for an authenticated secure configured Hub', async t => {
  const unconfigured = makeService(t);
  const anonymousHub = createHub({
    port: 0, host: '127.0.0.1', secret: '', trustProxy: true,
    repository: new MemoryRepository(), fingerprints: unconfigured.service,
    logger: { error() {}, warn() {}, info() {} }
  });
  await anonymousHub.start();
  try {
    const port = anonymousHub.server.address().port;
    const options = await readJson(port, '/api/model-fingerprints/options');
    assert.equal(options.status, 403);
    assert.equal(options.body.code, 'owner_auth_required');
    const capabilities = await readJson(port, '/api/capabilities');
    assert.equal(capabilities.body.capabilities.hubModelFingerprints, undefined);
    assert.equal(capabilities.body.capabilities.modelFingerprintVersion, undefined);
  } finally {
    await anonymousHub.stop();
  }

  const configured = makeService(t);
  const hub = createHub({
    port: 0, host: '127.0.0.1', secret: 'owner-secret', trustProxy: true,
    repository: new MemoryRepository(), fingerprints: configured.service,
    logger: { error() {}, warn() {}, info() {} }
  });
  await hub.start();
  try {
    const port = hub.server.address().port;
    const health = await readJson(port, '/api/health', { headers: { authorization: '' } });
    assert.equal(health.status, 200);
    assert.equal(health.body.capabilities.hubModelFingerprints, undefined);
    assert.equal(health.body.capabilities.modelFingerprintVersion, undefined);

    const insecureCapabilities = await readJson(port, '/api/capabilities', {
      headers: { 'x-forwarded-proto': 'http' }
    });
    assert.equal(insecureCapabilities.status, 200);
    assert.equal(insecureCapabilities.body.capabilities.hubModelFingerprints, undefined);
    const insecureOptions = await readJson(port, '/api/model-fingerprints/options', {
      headers: { 'x-forwarded-proto': 'http' }
    });
    assert.equal(insecureOptions.status, 403);
    assert.equal(insecureOptions.body.code, 'secure_hub_required');

    const capabilities = await readJson(port, '/api/capabilities');
    assert.equal(capabilities.status, 200);
    assert.equal(capabilities.body.capabilities.hubModelFingerprints, true);
    assert.equal(capabilities.body.capabilities.modelFingerprintVersion, 1);

    const unauthenticated = await readJson(port, '/api/model-fingerprints/options', {
      headers: { authorization: '' }
    });
    assert.equal(unauthenticated.status, 401);
    const queryCredential = await readJson(port, '/api/model-fingerprints/options?secret=owner-secret', {
      headers: { authorization: '' }
    });
    assert.equal(queryCredential.status, 401);
    const mixedQueryCredential = await readJson(port, '/api/model-fingerprints/options?secret=owner-secret');
    assert.equal(mixedQueryCredential.status, 403);
    assert.equal(mixedQueryCredential.body.code, 'query_credential_forbidden');

    const options = await readJson(port, '/api/model-fingerprints/options');
    assert.equal(options.status, 200);
    assert.equal(options.headers.get('cache-control'), 'no-store');
    assert.deepEqual(options.body.protocols, ['openai_chat', 'openai_responses', 'anthropic_messages']);
    assert.deepEqual(options.body.intervalsMinutes, [360, 720, 1440, 10080]);
    assert.deepEqual(options.body.authKinds, ['api_key']);
    assert.equal(options.body.limits.requestsPerHub, 96);
    assert.equal(options.body.destinations.allowPrivateNetworkOptIn, true);
    assert.equal(options.body.ready, true);
    assert.equal(options.body.execution.keyringReady, true);
    assert.equal(options.body.insightsVersion, 1);
    assert.equal(options.body.progressVersion, 1);
    assert.equal(options.body.compactStatusVersion, 1);
    const progress = await readJson(port, '/api/model-fingerprints/progress');
    assert.equal(progress.status, 200);
    assert.equal(progress.headers.get('cache-control'), 'no-store');
    assert.deepEqual(progress.body, { items: [], revision: String(configured.store.state.control.feedRev) });
    assert.equal((await readJson(port, '/api/model-fingerprints/progress', {
      headers: { authorization: '' }
    })).status, 401);
    assert.equal((await readJson(port, '/api/model-fingerprints/progress', {
      headers: { 'x-forwarded-proto': 'http' }
    })).status, 403);
    const insights = await readJson(port, '/api/model-fingerprints/insights');
    assert.equal(insights.status, 200);
    assert.equal(insights.headers.get('cache-control'), 'no-store');
    assert.deepEqual(insights.body.items, []);
    assert.equal(insights.body.reference, null);
    assert.equal(insights.body.days, 14);
    assert.equal((await readJson(port, '/api/model-fingerprints/insights', {
      headers: { authorization: '' }
    })).status, 401);

    const status = await readJson(port, '/api/model-fingerprints/status');
    assert.equal(status.status, 200);
    assert.equal(status.body.ready, true);
    assert.equal(status.body.workerReady, true);
    assert.equal(status.body.unacknowledgedCount, 0);
    const unchanged = await readJson(port, `/api/model-fingerprints/status?since=${status.body.revision}`);
    assert.equal(unchanged.status, 200);
    assert.equal(unchanged.body.unchanged, true);
    assert.deepEqual(unchanged.body.recentIncidentIds, []);
    const compactUrl = `/api/model-fingerprints/status?since=${status.body.revision}&compact=1`;
    const heartbeat = await readJson(port, compactUrl);
    assert.equal(heartbeat.status, 200);
    assert.equal(heartbeat.headers.get('cache-control'), 'no-store');
    assert.equal(heartbeat.body.unchanged, true);
    assert.equal(heartbeat.body.recentIncidentIds, undefined);
    assert.equal((await readJson(port, compactUrl, { headers: { authorization: '' } })).status, 401);
    assert.equal((await readJson(port, compactUrl, { headers: { 'x-forwarded-proto': 'http' } })).status, 403);
    for (const list of ['profiles', 'runs', 'alerts']) {
      const page = await readJson(port, '/api/model-fingerprints/' + list);
      assert.equal(page.status, 200);
      assert.equal(page.body.revision, status.body.revision);
      assert.deepEqual(page.body.items, []);
      assert.equal(page.body.nextCursor, null);
    }
  } finally {
    await hub.stop();
  }
});

test('channel reports enforce HTTPS and read-only queries without a working fingerprint keyring', async t => {
  const { service, store } = makeService(t, { env: { JIRAN_FP_KEY: '' } });
  assert.equal(service.ring, null);
  const hub = createHub({
    port: 0, host: '127.0.0.1', secret: 'owner-secret', trustProxy: true,
    repository: new MemoryRepository(), fingerprints: service,
    logger: { error() {}, warn() {}, info() {} }
  });
  await hub.start();
  try {
    const before = structuredClone(store.state);
    const port = hub.server.address().port;
    const endpoint = '/api/model-fingerprints/insights';
    const missing = crypto.randomUUID();
    const options = await readJson(port, '/api/model-fingerprints/options');
    assert.equal(options.body.insightsVersion, 1);
    assert.equal(options.body.execution.keyringReady, false);
    assert.equal((await readJson(port, endpoint)).status, 200);
    for (const [suffix, request, status, code] of [
      ['', { headers: { 'x-forwarded-proto': 'http' } }, 403, 'secure_hub_required'],
      ['?referenceId=', {}, 400, 'invalid_reference'],
      ['?referenceId=' + missing, {}, 409, 'invalid_reference'],
      ['?referenceId=' + missing + '&referenceId=' + missing, {}, 400, 'duplicate_query'],
      ['?profileId=' + missing, {}, 400, 'invalid_query'],
      ['/' + missing, {}, 404, 'not_found'],
      ['', { method: 'POST', body: {} }, 404, 'not_found']
    ]) {
      const error = await readJson(port, endpoint + suffix, request);
      assert.equal(error.status, status);
      assert.equal(error.body.code, code);
      assert.match(error.headers.get('cache-control'), /no-store/);
    }
    assert.deepEqual(store.state, before);
  } finally {
    await hub.stop();
  }
});

test('HTTP routes enforce JSON-only bounded bodies, query validation and run lifecycle status codes', async t => {
  const { service, response, advance } = makeService(t);
  const hub = createHub({
    port: 0, host: '127.0.0.1', secret: 'owner-secret', trustProxy: true,
    repository: new MemoryRepository(), fingerprints: service,
    logger: { error() {}, warn() {}, info() {} }
  });
  await hub.start();
  try {
    const port = hub.server.address().port;
    const wrongType = await readJson(port, '/api/model-fingerprints/profiles', {
      method: 'POST', headers: { 'content-type': 'text/plain' }, rawBody: '{}'
    });
    assert.equal(wrongType.status, 415);
    assert.equal(wrongType.body.code, 'json_required');

    const oversized = await readJson(port, '/api/model-fingerprints/profiles', {
      method: 'POST', rawBody: JSON.stringify({ name: 'x'.repeat(17000) })
    });
    assert.equal(oversized.status, 413);
    assert.equal(oversized.body.code, 'payload_too_large');

    const unknownField = await readJson(port, '/api/model-fingerprints/profiles', {
      method: 'POST', body: { ...profileBody(), headers: { Authorization: 'leak' } }
    });
    assert.equal(unknownField.status, 422);
    assert.equal(unknownField.body.code, 'invalid_fields');

    const created = await readJson(port, '/api/model-fingerprints/profiles', {
      method: 'POST', body: profileBody()
    });
    assert.equal(created.status, 201);
    assert.equal(created.headers.get('cache-control'), 'no-store');
    assert.ok(created.body.profile.id);
    assert.equal(JSON.stringify(created.body).includes('http-secret-key'), false);
    const profile = created.body.profile;
    const profileId = profile.id;

    const duplicateQuery = await readJson(port, '/api/model-fingerprints/profiles?limit=1&limit=2');
    assert.equal(duplicateQuery.status, 400);
    assert.equal(duplicateQuery.body.code, 'duplicate_query');
    const unknownQuery = await readJson(port, '/api/model-fingerprints/profiles?foo=1');
    assert.equal(unknownQuery.status, 400);
    assert.equal(unknownQuery.body.code, 'invalid_query');
    const unknownPath = await readJson(port, '/api/model-fingerprints/unknown');
    assert.equal(unknownPath.status, 404);
    assert.equal(unknownPath.body.error, 'not_found');
    assert.equal(unknownPath.body.code, 'not_found');
    const trailingSlash = await readJson(port, '/api/model-fingerprints/profiles/');
    assert.equal(trailingSlash.status, 404);
    const invalidCursor = await readJson(port, '/api/model-fingerprints/runs?cursor=bad');
    assert.equal(invalidCursor.status, 400);
    assert.equal(invalidCursor.body.code, 'invalid_cursor');
    const invalidDate = await readJson(port, '/api/model-fingerprints/runs?from=nope');
    assert.equal(invalidDate.status, 400);
    assert.equal(invalidDate.body.code, 'invalid_date');
    const invalidFilter = await readJson(port, '/api/model-fingerprints/runs?source=other');
    assert.equal(invalidFilter.status, 400);
    assert.equal(invalidFilter.body.code, 'invalid_query');

    const list = await readJson(port, '/api/model-fingerprints/profiles');
    assert.equal(list.status, 200);
    assert.equal(list.body.items.length, 1);
    assert.equal(list.body.items[0].id, profileId);
    const one = await readJson(port, `/api/model-fingerprints/profiles/${profileId}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.profile.name, 'Local route');

    const operationId = crypto.randomUUID();
    const run = await readJson(port, `/api/model-fingerprints/profiles/${profileId}/runs`, {
      method: 'POST',
      body: { operationId, baseRevision: profile.configRevision, acceptedPlanVersion: profile.planVersion }
    });
    assert.equal(run.status, 202);
    assert.equal(run.body.state, 'queued');
    assert.equal(run.body.planned, 1);
    await service.worker.drain();
    const duplicate = await readJson(port, `/api/model-fingerprints/profiles/${profileId}/runs`, {
      method: 'POST',
      body: { operationId, baseRevision: profile.configRevision, acceptedPlanVersion: profile.planVersion }
    });
    assert.equal(duplicate.status, 202);
    assert.equal(duplicate.body.duplicate, true);
    assert.equal(duplicate.body.runId, run.body.runId);
    const detail = await readJson(port, `/api/model-fingerprints/runs/${run.body.runId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.run.state, 'completed');
    assert.equal(detail.body.run.identity, 'expected');
    const cancelTerminal = await readJson(port, `/api/model-fingerprints/runs/${run.body.runId}/cancel`, {
      method: 'POST', body: {}
    });
    assert.equal(cancelTerminal.status, 200);
    assert.equal(cancelTerminal.body.cancelRequested, false);
    assert.equal(cancelTerminal.body.state, 'completed');

    // Unexpected label -> alert inbox over HTTP and acknowledgement revision check.
    response.model = 'atlas-2';
    advance(61_000);
    const run2 = await readJson(port, `/api/model-fingerprints/profiles/${profileId}/runs`, {
      method: 'POST',
      body: { operationId: crypto.randomUUID(), baseRevision: profile.configRevision, acceptedPlanVersion: profile.planVersion }
    });
    assert.equal(run2.status, 202);
    await service.worker.drain();
    const alerts = await readJson(port, '/api/model-fingerprints/alerts?state=open');
    assert.equal(alerts.status, 200);
    assert.equal(alerts.body.items.length, 1);
    assert.equal(alerts.body.items[0].family, 'identity');
    const alertId = alerts.body.items[0].id;
    const alert = await readJson(port, `/api/model-fingerprints/alerts/${alertId}`);
    assert.equal(alert.status, 200);
    assert.equal(alert.body.alert.profileId, profileId);
    const staleAck = await readJson(port, `/api/model-fingerprints/alerts/${alertId}/ack`, {
      method: 'POST', body: { baseRevision: 99 }
    });
    assert.equal(staleAck.status, 409);
    assert.equal(staleAck.body.code, 'stale_revision');
    const ack = await readJson(port, `/api/model-fingerprints/alerts/${alertId}/ack`, {
      method: 'POST', body: { baseRevision: alert.body.alert.revision }
    });
    assert.equal(ack.status, 200);
    assert.equal(ack.body.alert.state, 'acknowledged');
    const acknowledged = await readJson(port, '/api/model-fingerprints/alerts?state=acknowledged');
    assert.equal(acknowledged.body.items.length, 1);

    // Cookie-session mutations require same-origin.
    const login = await readJson(port, '/api/auth/login', {
      method: 'POST',
      headers: { authorization: '', 'x-forwarded-proto': 'https' },
      body: { secret: 'owner-secret', mode: 'cookie', platform: 'web', deviceName: 'test browser', remember: true }
    });
    assert.equal(login.status, 200);
    const cookie = String(login.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie.includes('='));
    const crossOrigin = await readJson(port, '/api/model-fingerprints/profiles', {
      method: 'POST',
      headers: { authorization: '', cookie, origin: 'https://evil.example' },
      body: profileBody({ profileId: crypto.randomUUID(), name: 'Cross origin' })
    });
    assert.equal(crossOrigin.status, 403);
    assert.equal(crossOrigin.body.error, 'cross_origin_forbidden');
    const sameOrigin = await readJson(port, '/api/model-fingerprints/profiles', {
      method: 'POST',
      headers: { authorization: '', cookie, origin: `http://127.0.0.1:${port}` },
      body: profileBody({ profileId: crypto.randomUUID(), name: 'Same origin' })
    });
    assert.equal(sameOrigin.status, 201);
  } finally {
    await hub.stop();
  }
});

test('cancel returns 202 while active, 200 when terminal, and fingerprints routes rate limit peers', async t => {
  let started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { service } = makeService(t, {
    transport: async (url, target, headers, body) => {
      started();
      await gate;
      return successResponse('openai_chat', body, { model: 'atlas-3' });
    }
  });
  const hub = createHub({
    port: 0, host: '127.0.0.1', secret: 'owner-secret', trustProxy: true,
    repository: new MemoryRepository(), fingerprints: service,
    logger: { error() {}, warn() {}, info() {} }
  });
  await hub.start();
  try {
    const port = hub.server.address().port;
    const created = await readJson(port, '/api/model-fingerprints/profiles', {
      method: 'POST', body: profileBody()
    });
    assert.equal(created.status, 201);
    const profile = created.body.profile;
    const run = await readJson(port, `/api/model-fingerprints/profiles/${profile.id}/runs`, {
      method: 'POST',
      body: { operationId: crypto.randomUUID(), baseRevision: profile.configRevision, acceptedPlanVersion: profile.planVersion }
    });
    assert.equal(run.status, 202);
    await startedPromise;
    const active = await readJson(port, '/api/model-fingerprints/profiles');
    assert.equal(active.body.items[0].activeRunId, run.body.runId);
    const cancel = await readJson(port, `/api/model-fingerprints/runs/${run.body.runId}/cancel`, {
      method: 'POST', body: {}
    });
    assert.equal(cancel.status, 202);
    assert.equal(cancel.body.cancelRequested, true);
    assert.equal(cancel.body.state, 'cancelled');
    release();
    await service.worker.drain();
    const terminal = await readJson(port, `/api/model-fingerprints/runs/${run.body.runId}/cancel`, {
      method: 'POST', body: {}
    });
    assert.equal(terminal.status, 200);
    assert.equal(terminal.body.cancelRequested, false);
    assert.equal(terminal.body.state, 'cancelled');
    const idle = await readJson(port, '/api/model-fingerprints/profiles');
    assert.equal(idle.body.items[0].activeRunId, null);
    assert.notEqual(idle.body.revision, active.body.revision);
  } finally {
    await hub.stop();
  }

  const limited = makeService(t, { rateLimit: 1 });
  const limitedHub = createHub({
    port: 0, host: '127.0.0.1', secret: 'owner-secret', trustProxy: true,
    repository: new MemoryRepository(), fingerprints: limited.service,
    logger: { error() {}, warn() {}, info() {} }
  });
  await limitedHub.start();
  try {
    const port = limitedHub.server.address().port;
    const first = await readJson(port, '/api/model-fingerprints/options');
    assert.equal(first.status, 200);
    const second = await readJson(port, '/api/model-fingerprints/status');
    assert.equal(second.status, 429);
    assert.equal(second.body.code, 'rate_limited');
    assert.equal(second.headers.get('retry-after'), '60');
  } finally {
    await limitedHub.stop();
  }
});

test('keyring failures keep safe reads available and LAN_BASES allowlists private gateways', async t => {
  const clock = 1_700_000_000_000;
  const store = createMemoryFingerprintStore({ now: () => clock });
  const broken = createFingerprints({
    store,
    env: {
      JIRAN_FP_ENABLED: '1',
      JIRAN_FP_KEY: 'not-a-valid-key',
      JIRAN_FP_PREVIOUS_KEYS: 'not-json',
      JIRAN_FP_LAN_BASES: 'http://homelab.lan:11434/v1'
    }
  });
  assert.equal(broken.ring, null);
  assert.equal(broken.allowlist.size, 1);
  const brokenOptions = { ring: broken.ring, allowlist: broken.allowlist, worker: broken.worker };
  const params = new URLSearchParams();
  const status = await handle(store, brokenOptions, 'GET', 'status', params, {});
  assert.equal(status.ready, false);
  assert.equal(status.executionState, 'blocked');
  assert.equal(status.blockedReason, 'keyring_unavailable');
  assert.equal(status.keyringReady, false);
  const list = await handle(store, brokenOptions, 'GET', 'profiles', params, {});
  assert.deepEqual(list.items, []);
  await assert.rejects(() => handle(store, brokenOptions, 'POST', 'profiles', params, profileBody()),
    { code: 'keyring_unavailable', status: 503 });
  await broken.stop();

  let transport;
  const resolve = async host => {
    assert.equal(host, 'homelab.lan');
    return [{ address: '192.168.1.40', family: 4 }];
  };
  const working = createFingerprints({
    store,
    env: {
      JIRAN_FP_ENABLED: '1',
      JIRAN_FP_KEY: newKey(),
      JIRAN_FP_LAN_BASES: 'http://homelab.lan:11434/v1'
    },
    resolve,
    transport: async (url, target, headers, body) => {
      transport = { url: String(url), target, headers, body };
      return successResponse('openai_chat', body, { model: 'atlas-3' });
    },
    scanIntervalMs: 3_600_000,
    maintenanceIntervalMs: 3_600_000
  });
  working.start();
  t.after(async () => { await working.stop(); });
  const options = { ring: working.ring, allowlist: working.allowlist, worker: working.worker, resolve };
  const created = await handle(store, options, 'POST', 'profiles', params, profileBody({
    baseUrl: 'http://homelab.lan:11434/v1',
    allowPrivateNetwork: false
  }));
  assert.equal(created.profile.allowPrivateNetwork, false);
  assert.equal(created.profile.baseUrl, 'http://homelab.lan:11434/v1');
  const run = await handle(store, options, 'POST', `profiles/${created.profile.id}/runs`, params, {
    operationId: crypto.randomUUID(),
    baseRevision: created.profile.configRevision,
    acceptedPlanVersion: created.profile.planVersion
  });
  await working.worker.drain();
  assert.equal(run.state, 'queued');
  assert.equal(transport.target.address, '192.168.1.40');
  assert.equal(transport.url, 'http://homelab.lan:11434/v1/chat/completions');
  const detail = await handle(store, options, 'GET', `runs/${run.runId}`, params, {});
  assert.equal(detail.run.state, 'completed');
});
