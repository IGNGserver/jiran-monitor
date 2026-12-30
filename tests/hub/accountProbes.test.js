'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createHubAccountService, DISCLAIMER_VERSION } = require('../../src/hub/accountService');
const { createAccountFingerprintService } = require('../../src/hub/accountFingerprintService');
const { createHub } = require('../../src/hub/server');
const { MemoryRepository } = require('./memory-repository');

const resolve = async () => ['93.184.216.34'];
const manual = { confirmed: true };
const model = { requestedModel: 'atlas', acceptedAliases: ['atlas-latest'] };
const api = {
  provider: 'thirdparty', quotaProbeEnabled: false, fingerprintProbeEnabled: true,
  credential: { apiKey: 'fixture-key', baseUrl: 'https://api.example.test/v1' },
  fingerprintConfig: { protocol: 'openai_chat', models: [model] }
};

function fixture(t, options = {}) {
  const store = new MemoryRepository();
  let time = Date.parse('2026-12-29T00:59:00Z');
  const now = () => time;
  const quota = [];
  const alerts = [];
  const updates = [];
  const accounts = createHubAccountService({
    store, credentialKey: 'fixture-keyring', now, logger: {}, oauthFetch: options.oauthFetch,
    probe: async provider => {
      quota.push(provider);
      return { provider, status: 'ok', accountKey: provider, windows: [] };
    }
  });
  const service = createAccountFingerprintService({
    store, accountService: accounts, now, resolve,
    transport: async () => ({ model: 'atlas' }),
    onAlert: alert => alerts.push(alert), onUpdate: event => updates.push(event), ...options
  });
  t.after(async () => { await service.stop(); await accounts.stop(); });
  return { store, accounts, service, quota, alerts, updates, advance: ms => { time += ms; } };
}

test('disclaimer applies only on activation and is remembered across independent switches', async t => {
  const { accounts, quota, store } = fixture(t);
  const input = { provider: 'codex', credential: { accessToken: 'fixture-access' } };
  const error = { code: 'disclaimer_required', status: 422, disclaimerVersion: '2026-12-v1' };
  await assert.rejects(accounts.addAccount(input), error);
  await assert.rejects(accounts.addAccount({ ...input, quotaProbeEnabled: false, fingerprintProbeEnabled: true }), error);
  assert.deepEqual(quota, []);
  const { id } = await accounts.addAccount({ ...input, quotaProbeEnabled: false });
  await assert.rejects(accounts.updateAccount(id, { quotaProbeEnabled: true }), error);
  await assert.rejects(accounts.updateAccount(id, { fingerprintProbeEnabled: true }), error);
  const accepted = await accounts.updateAccount(id, {
    fingerprintProbeEnabled: true, disclaimerAcceptedVersion: DISCLAIMER_VERSION
  });
  assert.equal(accepted.disclaimerAcceptedAt, '2026-12-29T00:59:00.000Z');
  assert.equal((await accounts.updateAccount(id, { quotaProbeEnabled: true })).quotaProbeEnabled, true);
  await store.updateHubAccount(id, { disclaimerAcceptedVersion: '', disclaimerAcceptedAt: null });
  assert.equal((await accounts.updateAccount(id, { label: 'legacy' })).label, 'legacy');
});

test('probe configuration rejects prompts, malformed models, unsafe Codex overrides and invalid schedules', async t => {
  const { accounts } = fixture(t);
  for (const patch of [
    { prompt: 'custom' }, { models: Array(11).fill(model) },
    { models: [{ requestedModel: 'invalid model' }] },
    { models: [{ ...model, acceptedAliases: ['invalid model'] }] },
    { baseUrl: 'https://user:pass@example.test' }, { allowPrivateNetwork: 'yes' },
    { schedule: { intervalMinutes: 29 } }, { schedule: { mode: 'daily_time', timeOfDay: '24:00' } },
    { schedule: { timeZone: 'Invalid/Place' } }
  ]) {
    await assert.rejects(accounts.addAccount({ ...api, fingerprintConfig: { ...api.fingerprintConfig, ...patch } }), { status: 422 });
  }
  await assert.rejects(accounts.addAccount({
    ...api, provider: 'codex', disclaimerAcceptedVersion: DISCLAIMER_VERSION,
    fingerprintConfig: { protocol: 'codex_cli', models: [model], baseUrl: 'https://other.example.test' }
  }), { code: 'unsafe_endpoint' });
});

test('API-only credentials save and rotate without a balance call, manual quota still works', async t => {
  const { accounts, quota } = fixture(t);
  const { id } = await accounts.addAccount(api);
  await accounts.updateAccount(id, { credential: { apiKey: 'changed-key' } });
  await accounts.refreshAll('startup');
  assert.deepEqual(quota, []);
  assert.equal((await accounts.resolveAccountCredential(id)).credential.apiKey, 'changed-key');
  assert.equal(JSON.stringify(await accounts.listAccounts({ includeCredentialMetadata: true })).includes('changed-key'), false);
  await accounts.refreshAccount(id);
  assert.deepEqual(quota, ['thirdparty']);
  await accounts.refreshAll('manual');
  assert.equal(quota.length, 1);
});

test('Codex refreshes OAuth, reads chunked response events and persists only safe mismatch evidence', async t => {
  let sent;
  const { accounts, service, alerts, updates, store } = fixture(t, {
    oauthFetch: async () => Response.json({ access_token: 'fresh-access', refresh_token: 'rotated', expires_in: 3600 }),
    fetchImpl: async (url, init) => {
      sent = { url, ...init };
      const stream = new ReadableStream({
        start(controller) {
          for (const part of [
            'event: response.created\r\ndata: {"type":"response.cre',
            'ated","response":{"model":"other"}}\r\n\r\ndata: {"type":"response.completed",',
            '"response":{"usage":{"input_tokens":11,"output_tokens":0}}}\n\ndata: [DONE]\n\ndata: broken\n'
          ]) controller.enqueue(Buffer.from(part));
          controller.close();
        }
      });
      return new Response(stream);
    }
  });
  const { id } = await accounts.addAccount({
    provider: 'codex', quotaProbeEnabled: false, fingerprintProbeEnabled: true,
    disclaimerAcceptedVersion: DISCLAIMER_VERSION,
    credential: { accessToken: 'expired', refreshToken: 'old-refresh', expiresAt: 1, providerAccountId: 'workspace' },
    fingerprintConfig: { protocol: 'codex_cli', models: [model, model] }
  });
  const [run] = await service.runForAccount(id, manual);
  assert.equal(sent.url, 'https://chatgpt.com/backend-api/codex/responses');
  assert.equal(sent.headers.authorization, 'Bearer fresh-access');
  assert.equal(sent.headers.originator, 'codex_cli_rs');
  assert.equal(sent.headers['chatgpt-account-id'], 'workspace');
  assert.equal(sent.headers.accept, 'text/event-stream');
  assert.equal(JSON.parse(sent.body).input[0].content[0].text, 'Reply with OK.');
  assert.equal((await accounts.resolveAccountCredential(id)).credential.refreshToken, 'rotated');
  assert.deepEqual([run.identityStatus, run.reportedModel, run.inputTokens, run.outputTokens], ['unexpected', 'other', 11, 0]);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'fingerprint_mismatch');
  assert.equal(alerts[0].severity, 'high');
  assert.equal(alerts[0].runId, run.runId);
  assert.deepEqual(updates, [{ type: 'account-fingerprint', accountId: id }]);
  assert.equal((await accounts.listAccounts())[0].fingerprint.openAlertsCount, 1);
  assert.doesNotMatch(JSON.stringify([...store.accountRuns.values(), ...alerts]), /fresh-access|rotated/);
});

for (const [protocol, path, reported, expected] of [
  ['openai_chat', '/chat/completions', 'atlas', 'expected'],
  ['openai_responses', '/responses', 'atlas-latest', 'accepted_alias'],
  ['anthropic_messages', '/messages', undefined, 'unknown']
]) {
  test(protocol + ' uses fixed input, pinned DNS and normalized usage', async t => {
    let request;
    const { accounts, service } = fixture(t, {
      transport: async (url, target, headers, body) => {
        request = { url, target, headers, body };
        return { model: reported, usage: protocol === 'openai_chat'
          ? { prompt_tokens: 3, completion_tokens: 1 } : { input_tokens: 3, output_tokens: 1 } };
      }
    });
    const { id } = await accounts.addAccount({ ...api, fingerprintConfig: { protocol, models: [model] } });
    const [run] = await service.runForAccount(id, manual);
    assert.equal(request.url.pathname, '/v1' + path);
    assert.equal(request.target.address, '93.184.216.34');
    assert.equal(request.body.input || request.body.messages[0].content, 'Reply with OK.');
    if (protocol === 'anthropic_messages') assert.equal(request.headers['x-api-key'], 'fixture-key');
    else assert.equal(request.headers.authorization, 'Bearer fixture-key');
    assert.deepEqual([run.identityStatus, run.inputTokens, run.outputTokens], [expected, 3, 1]);
  });
}

test('confirmation, fixed model selection, single flight and persistent manual cooldown', async t => {
  const gate = Promise.withResolvers();
  const { accounts, service, advance } = fixture(t, { transport: () => gate.promise });
  const { id } = await accounts.addAccount(api);
  await assert.rejects(service.runForAccount(id), { code: 'confirmation_required', status: 422 });
  await assert.rejects(service.runForAccount(id, { ...manual, models: ['other'] }), { code: 'invalid_models' });
  await assert.rejects(service.runForAccount(id, { ...manual, prompt: 'custom' }), { code: 'invalid_probe_config' });
  const first = service.runForAccount(id, { ...manual, models: ['atlas'] });
  await assert.rejects(service.runForAccount(id, manual), { code: 'run_in_progress', status: 409 });
  gate.resolve({ model: 'atlas' });
  await first;
  advance(59_999);
  await assert.rejects(service.runForAccount(id, manual), { code: 'cooldown_active', status: 429 });
  advance(1);
  assert.equal((await service.runForAccount(id, manual)).length, 1);
});

test('a batch stops before dispatching another model when its account is disabled', async t => {
  const sent = [];
  const { accounts, service } = fixture(t, {
    transport: async (_url, _target, _headers, body) => {
      sent.push(body.model);
      await accounts.updateAccount(id, { fingerprintProbeEnabled: false });
      return { model: body.model };
    }
  });
  const { id } = await accounts.addAccount({
    ...api, fingerprintConfig: { ...api.fingerprintConfig, models: [model, { requestedModel: 'second' }] }
  });
  const runs = await service.runForAccount(id, manual);
  assert.equal(runs[0].state, 'completed');
  assert.deepEqual(sent, ['atlas']);
  await assert.rejects(service.runForAccount(id, manual), { code: 'fingerprint_disabled' });
});

test('unsafe DNS, oversized streams and provider exceptions are bounded and redacted', async t => {
  for (const [options, code] of [
    [{ resolve: async () => ['169.254.169.254'] }, 'unsafe_endpoint'],
    [{ fetchImpl: async () => new Response('x'.repeat(262145)) }, 'response_too_large'],
    [{ transport: async () => { throw new Error('fixture-key'); } }, 'probe_failed'],
    [{ timeoutMs: 10, transport: () => new Promise(() => {}) }, 'timeout']
  ]) {
    const { accounts, service } = fixture(t, options);
    const { id } = await accounts.addAccount(api);
    const [run] = await service.runForAccount(id, manual);
    assert.equal(run.state, 'failed');
    assert.equal(run.errorCode, code);
    assert.doesNotMatch(JSON.stringify(run), /fixture-key/);
  }
});

test('interval and daily schedules use scheduled history and local calendar dates', async t => {
  const { service, accounts, advance, store } = fixture(t);
  const add = schedule => accounts.addAccount({ ...api, fingerprintConfig: { ...api.fingerprintConfig, schedule } });
  const interval = await add({ enabled: true, intervalMinutes: 30 });
  const daily = await add({ enabled: true, mode: 'daily_time', timeOfDay: '09:00', timeZone: 'Asia/Shanghai' });
  const count = async id => (await store.listAccountFingerprintRuns(id, { triggerSource: 'scheduled' })).length;
  await service.runForAccount(interval.id, manual);
  await service.tick();
  assert.equal(await count(interval.id), 1);
  assert.equal(await count(daily.id), 0);
  advance(60_000);
  await service.tick();
  await service.tick();
  assert.equal(await count(daily.id), 1);
  assert.equal(await count(interval.id), 1);
  advance(29 * 60_000);
  await service.tick();
  assert.equal(await count(interval.id), 2);
  assert.equal(await count(daily.id), 1);
  advance(86_400_000);
  await service.tick();
  assert.equal(await count(daily.id), 2);
});

test('schedule scan skips idle accounts and rechecks stale candidates before dispatch', async t => {
  const { service, accounts, store, advance, updates } = fixture(t, { logger: {} });
  const schedule = { enabled: true, mode: 'interval', intervalMinutes: 30 };
  const daily = { enabled: true, mode: 'daily_time', timeOfDay: '09:00', timeZone: 'Asia/Shanghai' };
  const add = schedule => accounts.addAccount({ ...api, fingerprintConfig: { ...api.fingerprintConfig, schedule } });
  const interval = await add(schedule);
  const morning = await add(daily);
  const disabled = await add(schedule);
  await store.updateHubAccount(disabled.id, { fingerprintProbeEnabled: false });
  const recent = '2026-12-29T00:58:00Z';
  const candidates = [
    { id: interval.id, schedule, lastScheduledAt: recent },
    { id: morning.id, schedule: daily, lastScheduledAt: null }
  ];
  store.listAccountFingerprintSchedules = async () => candidates;
  const get = store.getHubAccount.bind(store);
  const reads = [];
  store.getHubAccount = id => { reads.push(id); return get(id); };
  await service.tick();
  assert.deepEqual(reads, []);
  advance(60_000);
  candidates.unshift({ id: disabled.id, schedule }, { id: 'invalid', schedule: { ...daily, timeZone: 'bad-zone' } });
  await service.tick();
  assert.ok(reads.includes(disabled.id));
  assert.deepEqual(updates.map(event => event.accountId), [morning.id]);
  // A second scan with the same stale rows must see the newly persisted run.
  await service.tick();
  assert.equal(updates.length, 1);
  advance(28 * 60_000);
  await service.tick();
  assert.deepEqual(updates.map(event => event.accountId), [morning.id, interval.id]);
});

test('compact account streams skip fleet snapshots without affecting concurrent legacy streams', async t => {
  let reported = 'atlas';
  const hub = createHub({
    host: '127.0.0.1', port: 0, adminSecret: 'fixture-owner', trustProxy: true,
    repository: new MemoryRepository(), logger: { warn() {}, info() {}, error() {} },
    accountFingerprintOptions: { resolve, transport: async () => ({ model: reported }) }
  });
  await hub.start();
  const base = 'http://127.0.0.1:' + hub.server.address().port + '/api/';
  const headers = { authorization: 'Bearer fixture-owner', 'x-forwarded-proto': 'https' };
  const readers = [];
  t.after(async () => {
    await Promise.allSettled(readers.map(reader => reader.cancel()));
    await hub.stop();
  });
  async function stream(query) {
    const response = await fetch(base + 'stats/stream' + query, { headers, signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 200);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    readers.push(reader);
    let buffer = '';
    async function next() {
      while (!buffer.includes('\n\n')) {
        const chunk = await reader.read();
        assert.equal(chunk.done, false);
        buffer += chunk.value;
      }
      const end = buffer.indexOf('\n\n');
      const [event, data] = buffer.slice(0, end).split('\n');
      buffer = buffer.slice(end + 2);
      return { event: event.slice(7), data: JSON.parse(data.slice(6)) };
    }
    assert.equal((await next()).event, 'snapshot');
    return next;
  }
  const first = await hub.accountService.addAccount(api);
  const second = await hub.accountService.addAccount(api);
  const third = await hub.accountService.addAccount(api);
  const modern = await stream('?detail=slim&accountEvents=1');
  const builds = hub.getResourceMetrics().publisher.builds;
  const change = { event: 'account-change', data: { reason: 'account-fingerprint' } };
  await hub.accountFingerprintService.runForAccount(first.id, manual);
  assert.deepEqual(await modern(), change);
  reported = 'unexpected-model';
  await hub.accountFingerprintService.runForAccount(third.id, manual);
  const alert = await modern();
  assert.equal(alert.event, 'account-alert');
  assert.equal(alert.data.accountId, third.id);
  assert.deepEqual(Object.keys(alert.data).sort(), ['accountId', 'alertId', 'type']);
  const ack = await fetch(base + 'accounts/alerts/' + alert.data.alertId + '/ack', { method: 'POST', headers });
  assert.equal((await ack.json()).alert.state, 'acknowledged');
  assert.deepEqual(await modern(), { event: 'account-change', data: { reason: 'account-alert-acknowledged' } });
  assert.deepEqual(hub.getResourceMetrics().publisher, { builds, active: false, dirty: false });
  reported = 'atlas';
  const legacy = await stream('?detail=slim');
  await hub.accountFingerprintService.runForAccount(second.id, manual);
  assert.deepEqual(await modern(), change);
  const snapshot = await legacy();
  assert.equal(snapshot.event, 'stats');
  assert.equal(snapshot.data.reason, 'account-fingerprint');
  assert.ok(snapshot.data.stats);
  await hub.accountService.updateAccount(first.id, { label: 'new label' });
  for (const read of [modern, legacy]) {
    const update = await read();
    assert.equal(update.event, 'stats');
    assert.equal(update.data.reason, 'account-update');
  }
});

test('owner account routes expose only safe summaries, history, alerts and acknowledgements', async t => {
  const hub = createHub({
    host: '127.0.0.1', port: 0, adminSecret: 'fixture-owner', trustProxy: true,
    repository: new MemoryRepository(), logger: { warn() {}, info() {}, error() {} },
    accountFingerprintOptions: { resolve, transport: async () => ({ model: 'other' }) }
  });
  await hub.start();
  t.after(() => hub.stop());
  const base = 'http://127.0.0.1:' + hub.server.address().port + '/api/';
  async function request(path, method = 'GET', body, status = 200) {
    const response = await fetch(base + path, {
      method, headers: { authorization: 'Bearer fixture-owner', 'content-type': 'application/json', 'x-forwarded-proto': 'https' },
      body: JSON.stringify(body)
    });
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify(json));
    assert.doesNotMatch(JSON.stringify(json), /fixture-key/);
    return json;
  }
  assert.equal((await fetch(base + 'accounts/alerts')).status, 401);
  assert.equal((await request('health')).capabilities.accountProbes, undefined);
  const caps = (await request('capabilities')).capabilities;
  assert.deepEqual([caps.accountProbes, caps.accountProbesVersion, caps.disclaimerVersion], [true, 1, DISCLAIMER_VERSION]);
  const blocked = await request('accounts', 'POST', { provider: 'codex', credential: { accessToken: 'fixture-access' } }, 422);
  assert.equal(blocked.disclaimerVersion, DISCLAIMER_VERSION);
  const { account } = await request('accounts', 'POST', api, 201);
  const path = 'accounts/' + account.id;
  await request(path + '/fingerprint/run', 'POST', { triggerSource: 'scheduled' }, 422);
  await request(path + '/fingerprint/run', 'POST', {}, 422);
  const stream = await fetch(base + 'stats/stream', {
    headers: { authorization: 'Bearer fixture-owner', 'x-forwarded-proto': 'https', 'accept-encoding': 'identity' },
    signal: AbortSignal.timeout(5000)
  });
  const reader = stream.body.getReader();
  t.after(() => reader.cancel().catch(() => {}));
  await reader.read();
  const { runs } = await request(path + '/fingerprint/run', 'POST', manual);
  let frame = '';
  while (!frame.includes('event: account-alert')) {
    const { done, value } = await reader.read();
    assert.equal(done, false);
    frame += Buffer.from(value).toString();
  }
  await reader.cancel();
  assert.doesNotMatch(frame, /fixture-key/);
  assert.equal((await request(path + '/fingerprint/runs?limit=1')).runs[0].runId, runs[0].runId);
  const { alerts } = await request('accounts/alerts?state=open&since=2020-01-01&limit=1');
  assert.equal(alerts[0].runId, runs[0].runId);
  const updated = await request(path, 'PATCH', { label: 'channel' });
  assert.equal(updated.account.fingerprint.overallStatus, 'unexpected');
  assert.equal(updated.account.fingerprint.openAlertsCount, 1);
  const ack = await request('accounts/alerts/' + alerts[0].alertId + '/ack', 'POST');
  assert.equal(ack.alert.state, 'acknowledged');
  assert.equal((await request('accounts')).accounts[0].fingerprint.openAlertsCount, 0);
  assert.deepEqual((await request('accounts/alerts?state=open')).alerts, []);
});

test('model catalogs isolate credential revisions, retain a stale list and never send a completion', async t => {
  const calls = [];
  let offline = false;
  const { accounts, service, advance } = fixture(t, {
    transport: async (url, target, headers, body, signal, options) => {
      calls.push({ url, headers, body, options });
      if (offline) throw Error('private upstream text');
      return { data: [{ id: 'one' }, { id: 'one' }, { id: 'two' }, { id: 'fixture-key' }, { id: 'invalid id' }] };
    }
  });
  const { id } = await accounts.addAccount(api);
  const list = { models: ['one', 'two'], stale: false };
  assert.deepEqual(await Promise.all([service.models(id), service.models(id)]), [list, list]);
  assert.deepEqual(await service.models(id), list);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.href, 'https://api.example.test/v1/models');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].body, null);
  offline = true;
  advance(30000);
  assert.deepEqual(await service.models(id, true), { ...list, stale: true });
  await accounts.updateAccount(id, { credential: { apiKey: 'replacement' } });
  await assert.rejects(service.models(id), { code: 'catalog_unavailable' });
  assert.equal(calls.at(-1).headers.authorization, 'Bearer replacement');
  await accounts.updateAccount(id, { enabled: false });
  await assert.rejects(service.models(id), { code: 'account_disabled' });
});

test('OAuth model directories and AGY identity use fixed destinations and return only evidence', async t => {
  const paths = [];
  const { accounts, service } = fixture(t, {
    transport: async (url, target, headers, body) => {
      paths.push(url.pathname);
      if (url.hostname === 'chatgpt.com') {
        assert.equal(headers.accept, 'application/json');
        assert.equal(headers['chatgpt-account-id'], 'workspace');
        return { models: [{ slug: 'codex-a', visibility: 'list' }, { slug: 'secret', visibility: 'hide' }] };
      }
      assert.equal(url.hostname, 'daily-cloudcode-pa.googleapis.com');
      assert.equal(headers.authorization, 'Bearer oauth-access');
      if (url.pathname.endsWith('loadCodeAssist')) return { cloudaicompanionProject: { id: 'my-project' } };
      assert.equal(body.project, 'my-project');
      if (url.pathname.endsWith('fetchAvailableModels')) return { models: { atlas: {}, other: { hidden: true } } };
      assert.equal(url.pathname, '/v1internal:generateContent');
      assert.equal(body.model, 'atlas');
      return { response: { modelVersion: 'atlas', candidates: [{ text: 'fixture response' }],
        usageMetadata: { promptTokenCount: 6, candidatesTokenCount: 1 } } };
    }
  });
  const data = { quotaProbeEnabled: false, credential: { accessToken: 'oauth-access', providerAccountId: 'workspace' } };
  const codex = await accounts.addAccount({ ...data, provider: 'codex' });
  assert.deepEqual((await service.models(codex.id)).models, ['codex-a']);
  const agy = await accounts.addAccount({ ...data, provider: 'antigravity' });
  assert.deepEqual((await service.models(agy.id)).models, ['atlas']);
  assert.deepEqual(paths, ['/backend-api/codex/models', '/v1internal:loadCodeAssist', '/v1internal:fetchAvailableModels']);
  const config = { models: [model], protocol: 'antigravity' };
  await assert.rejects(accounts.updateAccount(agy.id, {
    fingerprintConfig: { ...config, baseUrl: 'https://other.invalid' }
  }), { code: 'unsafe_endpoint' });
  await accounts.updateAccount(agy.id, {
    fingerprintProbeEnabled: true, fingerprintConfig: config, disclaimerAcceptedVersion: DISCLAIMER_VERSION
  });
  const [run] = await service.runForAccount(agy.id, manual);
  assert.equal(run.identityStatus, 'expected');
  assert.equal(run.inputTokens, 6);
  assert.doesNotMatch(JSON.stringify(run), /fixture response|oauth-access/);
  assert.equal(paths.filter(p => p.endsWith('generateContent')).length, 1);
});
