'use strict';

// The desktop client serves the shared UI's `/api/*` vocabulary from local data
// or a Hub proxy. These tests pin that mapping, because getting it wrong is
// silent: a view would simply render an empty state that looks like real data.

const assert = require('node:assert/strict');
const test = require('node:test');

const { createRequestRouter, splitPath } = require('../../src/electron/desktopRequestRouter');

function router(overrides = {}) {
  const calls = [];
  const instance = createRequestRouter({
    getStats: () => ({ periods: {}, devices: [] }),
    getHistory: () => ({ daily: [] }),
    getCustomRange: (input) => ({ ok: true, period: { totalTokens: 100, range: input } }),
    getSessionDetail: (args) => ({ sessions: [], args }),
    getModelEvidenceHistory: () => ({ runs: [] }),
    modelMonitor: {
      snapshot: (revision) => ({ revision, records: [] }),
      change: (body) => ({ changed: body })
    },
    getCapabilities: () => ({ role: 'client', capabilities: { stats: true, modelEvidence: true } }),
    getRates: () => ({ rates: { USD: 1 } }),
    hubRequest: async (path, options) => {
      calls.push({ path, options });
      return { proxied: path };
    },
    ...overrides
  });
  return { instance, calls };
}

test('splitPath strips the /api prefix and parses the query', () => {
  assert.deepEqual(splitPath('/api/stats'), { path: '/stats', query: new URLSearchParams() });
  assert.equal(splitPath('/api/accounts/abc?x=1').path, '/accounts/abc');
  assert.equal(splitPath('/api/accounts/abc?x=1').query.get('x'), '1');
  // A path with no query must not keep a trailing slash that would miss a match.
  assert.equal(splitPath('/api/history/').path, '/history');
});

test('device-local reads never touch the Hub', async () => {
  const { instance, calls } = router();
  const stats = await instance.route('/api/stats');
  assert.deepEqual(stats, { periods: {}, devices: [] });
  await instance.route('/api/history');
  await instance.route('/api/rates');
  await instance.route('/api/capabilities');
  const health = await instance.route('/api/health');
  assert.equal(health.ok, true);
  assert.equal(health.secretRequired, false);
  assert.deepEqual(calls, [], 'local routes must not be proxied');
});

test('Hub-owned resources are proxied with method and query preserved', async () => {
  const { instance, calls } = router();
  await instance.route('/api/accounts');
  await instance.route('/api/accounts/abc-1', { method: 'PATCH', body: { name: 'x' } });
  await instance.route('/api/pricing/gpt-5', { method: 'PUT', body: {} });
  await instance.route('/api/devices/dev-1/rename', { method: 'POST', body: { deviceId: 'd2' } });

  assert.deepEqual(calls.map((c) => `${c.options.method} ${c.path}`), [
    'GET /api/accounts',
    'PATCH /api/accounts/abc-1',
    'PUT /api/pricing/gpt-5',
    'POST /api/devices/dev-1/rename'
  ]);
});

test('the removed subscription ledger is not proxied by the desktop router', async () => {
  const { instance, calls } = router();
  for (const method of ['GET', 'PUT']) {
    await assert.rejects(
      () => instance.route('/api/subscriptions', { method, body: method === 'PUT' ? { subscriptions: [] } : undefined }),
      (error) => error.code === 'not_supported'
    );
  }
  assert.deepEqual(calls, []);
});

test('a custom range query is converted into the date+hour parts the collector wants', async () => {
  const { instance } = router();
  const result = await instance.route('/api/usage/range?from=2026-03-04T05:06:07.000Z&to=2026-03-06T08:09:10.000Z');
  assert.equal(result.range.startDate, '2026-03-04');
  assert.equal(result.range.endDate, '2026-03-06');
  // Preserve the selected end hour; widening it to 23 silently changed a
  // precise datetime range into a full-day query.
  assert.equal(result.range.endHour, new Date('2026-03-06T08:09:10.000Z').getHours());
  assert.equal(result.range.startHour, new Date('2026-03-04T05:06:07.000Z').getHours());
});

test('local active probes are retired: no paid audit and no authorize/stop jobs', async () => {
  const { instance, calls } = router();
  await assert.rejects(
    () => instance.route('/api/model-evidence', { method: 'POST', body: { baseUrl: 'https://example.test/v1', model: 'm' } }),
    { code: 'not_supported' }
  );
  for (const action of ['authorize', 'stop']) {
    await assert.rejects(
      () => instance.route('/api/model-evidence/monitor', { method: 'POST', body: { action, value: {} } }),
      { code: 'invalid_monitor_action' }
    );
  }
  // Local monitoring settings and read-only history remain available.
  assert.deepEqual(await instance.route('/api/model-evidence/monitor', { method: 'GET', body: { revision: 3 } }), { revision: 3, records: [] });
  assert.deepEqual(calls, []);
  assert.deepEqual(await instance.route('/api/model-evidence/history'), { runs: [] });
});

test('a malformed custom range fails loudly instead of silently widening', async () => {
  const { instance } = router();
  await assert.rejects(
    () => instance.route('/api/usage/range?from=not-a-date&to=2026-03-06T00:00:00.000Z'),
    (error) => error.code === 'invalid-range'
  );
});

test('an unknown route reports not_supported rather than returning undefined', async () => {
  const { instance } = router();
  await assert.rejects(
    () => instance.route('/api/something-new'),
    (error) => error.code === 'not_supported'
  );
});

test('device data transfer is not a desktop capability', async () => {
  // `POST /api/devices/:id/transfer` is a Hub-web admin mutation. The desktop
  // client must not proxy it: with no local handler and no Hub-owned match the
  // router reports not_supported, so a stray call cannot move history from the app.
  const { instance, calls } = router();
  await assert.rejects(
    () => instance.route('/api/devices/dev-1/transfer', { method: 'POST', body: { targetDeviceId: 'dev-2' } }),
    (error) => error.code === 'not_supported'
  );
  assert.deepEqual(calls, [], 'a transfer request must not reach the Hub proxy');
});

test('a missing Hub surfaces the configured-code error, not an empty object', async () => {
  const { instance } = router({
    hubRequest: async () => {
      const error = new Error('Hub is not configured');
      error.code = 'hub_not_configured';
      throw error;
    }
  });
  await assert.rejects(
    () => instance.route('/api/accounts'),
    (error) => error.code === 'hub_not_configured'
  );
});

test('desktop preserves fleet labels and instants, including exclusive midnight', async () => {
  const { instance } = router();
  const from = '2026-12-13T16:00:00.000Z';
  const to = '2026-12-14T16:00:00.000Z';
  const query = new URLSearchParams({ from, to, startDate: '2026-12-14', endDate: '2026-12-14', startHour: 0, endHour: 23 });
  assert.deepEqual((await instance.route('/api/usage/range?' + query)).range,
    { from, to, startDate: '2026-12-14', endDate: '2026-12-14', startHour: 0, endHour: 23 });
  const result = await instance.route('/api/usage/range?from=2026-03-04T00:00&to=2026-03-05T00:00');
  assert.equal(result.range.endDate, '2026-03-04');
  assert.equal(result.range.endHour, 23);
});

test('client mode refuses model evidence, including history, without forwarding credentials', async () => {
  const { instance, calls } = router({ getCapabilities: () => ({ capabilities: { modelEvidence: false } }) });
  for (const [path, method] of [['', 'POST'], ['/calls', 'GET'], ['/history', 'GET'], ['/monitor', 'GET'], ['/monitor', 'POST']]) {
    await assert.rejects(instance.route('/api/model-evidence' + path, { method, body: { apiKey: 'private' } }), { code: 'not_supported' });
  }
  assert.deepEqual(calls, []);
});

test('Model Fingerprint namespace proxies exact prefix only, preserving method, body and query', async () => {
  const { instance, calls } = router({
    getSettings: () => ({ hubMode: 'client' }),
    getCapabilities: () => ({ role: 'client', capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } })
  });
  await instance.route('/api/model-fingerprints/options');
  await instance.route('/api/model-fingerprints/profiles/p1/runs', {
    method: 'POST',
    body: { operationId: 'op-1', baseRevision: 2, acceptedPlanVersion: 'plan' }
  });
  await instance.route('/api/model-fingerprints/profiles/p1?baseRevision=3', { method: 'DELETE' });
  await instance.route('/api/model-fingerprints/alerts?state=open&severity=high');
  await instance.route('/api/model-fingerprints/insights?referenceId=50fb3b44-414a-4c89-9ed4-17d6109d8b66');
  assert.deepEqual(calls.map((call) => `${call.options.method} ${call.path}`), [
    'GET /api/model-fingerprints/options',
    'POST /api/model-fingerprints/profiles/p1/runs',
    'DELETE /api/model-fingerprints/profiles/p1?baseRevision=3',
    'GET /api/model-fingerprints/alerts?state=open&severity=high',
    'GET /api/model-fingerprints/insights?referenceId=50fb3b44-414a-4c89-9ed4-17d6109d8b66'
  ]);
  assert.deepEqual(calls[1].options.body, { operationId: 'op-1', baseRevision: 2, acceptedPlanVersion: 'plan' });
});

test('Model Fingerprint lookalike paths are never proxied', async () => {
  const { instance, calls } = router({ getSettings: () => ({ hubMode: 'client' }) });
  for (const path of ['/api/model-fingerprints-evil', '/api/model-fingerprints-evil/options', '/api/model-fingerprint']) {
    await assert.rejects(() => instance.route(path), { code: 'not_supported' });
  }
  assert.deepEqual(calls, []);
});

test('Model Fingerprint routes are refused in local mode and require client settings', async () => {
  const { instance, calls } = router({ getSettings: () => ({ hubMode: 'local' }) });
  for (const [path, method] of [
    ['/api/model-fingerprints/options', 'GET'],
    ['/api/model-fingerprints/insights', 'GET'],
    ['/api/model-fingerprints/profiles', 'POST']
  ]) {
    await assert.rejects(() => instance.route(path, { method, body: {} }), { code: 'not_supported' });
  }
  assert.deepEqual(calls, []);
});

test('account probes, history and alert actions use the client proxy exclusively', async () => {
  const local = router({ getSettings: () => ({ hubMode: 'local' }) });
  const client = router({ getSettings: () => ({ hubMode: 'client' }) });
  for (const [path, method] of [
    ['/api/account-directory', 'GET'],
    ['/api/account-directory/reported_a/preferences', 'PATCH'],
    ['/api/account-directory/reported_a/history', 'GET'],
    ['/api/accounts/one/models?refresh=1', 'GET'],
    ['/api/quota-sources', 'GET'],
    ['/api/quota-sources/00000000-0000-0000-0000-000000000001/rotate-key', 'POST'],
    ['/api/accounts/one/fingerprint/run', 'POST'],
    ['/api/accounts/one/fingerprint/runs?limit=1', 'GET'],
    ['/api/accounts/alerts?state=open', 'GET'],
    ['/api/accounts/alerts/alert-id/ack', 'POST']
  ]) {
    await assert.rejects(local.instance.route(path, { method }), { code: 'not_supported' });
    await client.instance.route(path, { method });
    assert.equal(client.calls.at(-1).path, path);
    assert.equal(client.calls.at(-1).options.method, method);
  }
  assert.equal(local.calls.length, 0);
});
