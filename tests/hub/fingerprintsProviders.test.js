'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const http = require('node:http');
const {
  PROTOCOLS, paths, TASKS, ORDER, PROTOCOLS: protocols, build, parse, invoke, exchange
} = require('../../src/hub/fingerprints/providers');
const { evaluate } = require('../../src/hub/fingerprints/evaluation');
const { identifier } = require('../../src/hub/fingerprints/policy');

const profile = overrides => ({
  id: '11111111-1111-4111-8111-111111111111',
  baseUrl: 'https://gateway.example/v1',
  protocol: 'openai_chat',
  requestedModel: 'chat-default',
  expectedModel: 'atlas-3',
  acceptedAliases: [],
  allowPrivateNetwork: false,
  recipe: { id: 'identity_v1', preset: 'standard', outputCap: 128 },
  ...overrides
});

function auth(label = null) {
  return {
    apply(headers) { headers.authorization = 'Bearer test-key'; },
    safeLabel(name) { return label !== null ? label : (identifier(String(name || '')) ? name : null); }
  };
}

test('a pending lookup respects cancellation and the connection deadline before dispatch', async () => {
  const resolve = () => new Promise(() => {});
  const controller = new AbortController();
  const transport = () => assert.fail('unexpected dispatch');
  const pending = invoke(profile(), 0, auth(), { resolve }, controller.signal, transport);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(invoke(profile(), 0, auth(), { resolve, connectTimeoutMs: 5 }, undefined, transport),
    { code: 'dns_failure' });
});

test('protocol catalog exposes three launch adapters and a bounded comparison manifest', () => {
  assert.deepEqual(Object.keys(PROTOCOLS), ['openai_chat', 'openai_responses', 'anthropic_messages']);
  assert.deepEqual(paths, {
    openai_chat: '/chat/completions',
    openai_responses: '/responses',
    anthropic_messages: '/messages'
  });
  assert.equal(TASKS.length, 6);
  assert.deepEqual(ORDER, [0, 1, 2, 3, 4, 5, 0, 1]);
  for (const task of TASKS) {
    assert.ok(Buffer.byteLength(task.prompt, 'utf8') <= 512);
  }
});

test('build creates fixed-shape requests for chat, responses and anthropic messages', () => {
  const chat = build(profile(), 0);
  assert.equal(chat.path, '/chat/completions');
  assert.equal(chat.body.model, 'chat-default');
  assert.equal(chat.body.messages[0].role, 'user');
  assert.equal(chat.body.messages[0].content, 'Reply with OK.');
  assert.equal(chat.body.max_completion_tokens, 128);
  assert.equal('max_tokens' in chat.body, false);
  assert.equal('temperature' in chat.body, false);
  assert.equal('seed' in chat.body, false);
  assert.equal('top_p' in chat.body, false);
  assert.equal('stream' in chat.body, false);
  assert.equal(chat.headers['anthropic-version'], undefined);

  const legacy = build(profile({ recipe: { id: 'identity_v1', preset: 'legacy', outputCap: 512 } }), 0);
  assert.equal(legacy.body.max_tokens, 512);
  assert.equal('max_completion_tokens' in legacy.body, false);

  const responses = build(profile({ protocol: 'openai_responses' }), 0);
  assert.equal(responses.path, '/responses');
  assert.deepEqual(Object.keys(responses.body).sort(), ['input', 'max_output_tokens', 'model', 'store']);
  assert.equal(responses.body.input, 'Reply with OK.');
  assert.equal(responses.body.max_output_tokens, 128);
  assert.equal(responses.body.store, false);

  const anthropic = build(profile({ protocol: 'anthropic_messages' }), 0);
  assert.equal(anthropic.path, '/messages');
  assert.equal(anthropic.headers['anthropic-version'], '2023-06-01');
  assert.equal(anthropic.body.max_tokens, 128);
  assert.equal(anthropic.body.messages[0].content, 'Reply with OK.');

  const comparison = build(profile({ recipe: { id: 'comparison_v1', preset: 'standard', outputCap: 512 } }), 6);
  assert.equal(comparison.taskId, 'task_0');
  assert.equal(comparison.repeatOf, 0);
  assert.equal(comparison.body.messages[0].content, TASKS[0].prompt);
  assert.equal(comparison.promptBytes, Buffer.byteLength(TASKS[0].prompt, 'utf8'));
  assert.throws(() => build(profile({ recipe: { id: 'identity_v1', preset: 'legacy', outputCap: 128 }, protocol: 'openai_responses' }), 0), { code: 'invalid_recipe' });
  assert.throws(() => build(profile({ recipe: { id: 'comparison_v1', preset: 'standard', outputCap: 128 } }), 8), { code: 'invalid_task' });
  assert.throws(() => build(profile({ protocol: 'unknown' }), 0), { code: 'invalid_protocol' });
});

test('parse extracts bounded labels, usage and finish reasons for each protocol', () => {
  const chat = parse('openai_chat', {
    model: 'atlas-3',
    choices: [{ message: { content: 'A' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 2, completion_tokens_details: { reasoning_tokens: 1 } }
  }, auth());
  assert.deepEqual(chat, {
    model: 'atlas-3', modelRedacted: false, choice: 'A', finishReason: 'stop',
    input: 10, output: 2, reasoning: 1
  });

  const parts = parse('openai_chat', {
    model: 'atlas-3',
    choices: [{ message: { content: [{ type: 'text', text: 'B' }] }, finish_reason: 'stop' }]
  }, auth());
  assert.equal(parts.choice, 'B');
  assert.equal(parts.input, null);

  const responses = parse('openai_responses', {
    model: 'atlas-3',
    status: 'completed',
    output: [
      { type: 'reasoning', content: [] },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'C' }] }
    ],
    usage: { input_tokens: 4, output_tokens: 3 }
  }, auth());
  assert.equal(responses.choice, 'C');
  assert.equal(responses.finishReason, 'completed');
  assert.equal(responses.input, 4);
  assert.equal(responses.output, 3);

  const anthropic = parse('anthropic_messages', {
    model: 'atlas-3',
    content: [{ type: 'text', text: ' OK. ' }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 6, output_tokens: 1 }
  }, auth());
  assert.equal(anthropic.choice, null);
  assert.equal(anthropic.finishReason, 'end_turn');
  assert.equal(anthropic.model, 'atlas-3');

  const missingModel = parse('openai_chat', {
    choices: [{ message: { content: 'A' }, finish_reason: 'stop' }]
  }, auth());
  assert.equal(missingModel.model, null);
  assert.equal(missingModel.modelRedacted, false);
  const redacted = parse('openai_chat', {
    model: 'sk-live-abcdefghijklmnop',
    choices: [{ message: { content: 'A' }, finish_reason: 'stop' }]
  }, auth());
  assert.equal(redacted.model, null);
  assert.equal(redacted.modelRedacted, true);
  const onlyChoice = parse('openai_chat', {
    model: 'atlas-3',
    choices: [{ message: { content: 'I think the answer is A' }, finish_reason: 'stop' }]
  }, auth());
  assert.equal(onlyChoice.choice, null);
});

test('parse classifies length, refusal, empty output and malformed responses separately', () => {
  assert.throws(() => parse('openai_chat', {
    model: 'atlas-3', choices: [{ message: { content: 'A' }, finish_reason: 'length' }]
  }, auth()), { code: 'output_limit' });
  assert.throws(() => parse('openai_chat', {
    model: 'atlas-3', choices: [{ message: { content: 'A' }, finish_reason: 'content_filter' }]
  }, auth()), { code: 'blocked' });
  assert.throws(() => parse('openai_chat', {
    model: 'atlas-3', choices: [{ message: { content: 'A', refusal: 'cannot' }, finish_reason: 'stop' }]
  }, auth()), { code: 'blocked' });
  assert.throws(() => parse('openai_chat', {
    model: 'atlas-3', choices: [{ message: { content: '' }, finish_reason: 'stop' }]
  }, auth()), { code: 'empty_output' });
  assert.throws(() => parse('openai_chat', { model: 'atlas-3' }, auth()), { code: 'invalid_response' });
  assert.throws(() => parse('openai_chat', {
    model: 'atlas-3', choices: [{ message: { content: 'A' }, finish_reason: 'tool_calls' }]
  }, auth()), { code: 'invalid_response' });

  assert.throws(() => parse('openai_responses', {
    model: 'atlas-3', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }
  }, auth()), { code: 'output_limit' });
  assert.throws(() => parse('openai_responses', {
    model: 'atlas-3', status: 'incomplete', incomplete_details: { reason: 'content_filter' }
  }, auth()), { code: 'blocked' });
  assert.throws(() => parse('openai_responses', {
    model: 'atlas-3', status: 'completed',
    output: [{ type: 'message', role: 'assistant', content: [{ type: 'refusal', refusal: 'no' }] }]
  }, auth()), { code: 'blocked' });
  assert.throws(() => parse('openai_responses', {
    model: 'atlas-3', status: 'completed', output: []
  }, auth()), { code: 'invalid_response' });
  assert.throws(() => parse('openai_responses', { model: 'atlas-3', status: 'failed' }, auth()), { code: 'invalid_response' });

  assert.throws(() => parse('anthropic_messages', {
    model: 'atlas-3', content: [{ type: 'text', text: 'A' }], stop_reason: 'max_tokens'
  }, auth()), { code: 'output_limit' });
  assert.throws(() => parse('anthropic_messages', {
    model: 'atlas-3', content: [{ type: 'text', text: 'A' }], stop_reason: 'refusal'
  }, auth()), { code: 'blocked' });
  assert.throws(() => parse('anthropic_messages', {
    model: 'atlas-3', content: [{ type: 'text', text: 'A' }], stop_reason: 'tool_use'
  }, auth()), { code: 'invalid_response' });
  assert.throws(() => parse('anthropic_messages', {
    model: 'atlas-3', content: [], stop_reason: 'end_turn'
  }, auth()), { code: 'empty_output' });
  assert.throws(() => parse('anthropic_messages', null, auth()), { code: 'invalid_response' });
});

test('invoke validates destination before dispatch, pins the address and applies auth headers', async () => {
  let seen;
  const transport = async (url, target, headers, body) => {
    seen = { url: String(url), target, headers, body };
    return {
      model: 'atlas-3',
      message: { content: 'OK.' },
      choices: [{ message: { content: 'OK.' }, finish_reason: 'stop' }]
    };
  };
  const resolve = async () => [{ address: '93.184.216.34', family: 4 }];
  const observation = await invoke(profile(), 0, auth(), { allowlist: new Set(), resolve }, new AbortController().signal, transport);
  assert.equal(observation.outcome, 'ok');
  assert.equal(observation.model, 'atlas-3');
  assert.equal(observedPath(seen), '/v1/chat/completions');
  assert.deepEqual(seen.target, { address: '93.184.216.34', family: 4 });
  assert.equal(seen.headers.authorization, 'Bearer test-key');
  assert.equal(seen.headers['anthropic-version'], undefined);

  let anthropicSeen;
  const anthropicAuth = {
    apply(headers) { headers['x-api-key'] = 'anthropic-key'; },
    safeLabel(name) { return name; }
  };
  const anthropicProfile = profile({ protocol: 'anthropic_messages', baseUrl: 'http://127.0.0.1:11434/v1' });
  await assert.rejects(
    () => invoke(anthropicProfile, 0, anthropicAuth, { allowlist: new Set(), resolve }, new AbortController().signal,
      async () => { throw new Error('should not dispatch'); }),
    error => error.safe && error.code === 'unsafe_endpoint'
  );
  await invoke({ ...anthropicProfile, allowPrivateNetwork: true }, 0, anthropicAuth, { allowlist: new Set(), resolve }, new AbortController().signal,
    async (url, target, headers, body) => {
      anthropicSeen = { url: String(url), headers, body };
      return { model: 'atlas-3', content: [{ type: 'text', text: 'OK.' }], stop_reason: 'end_turn' };
    });
  assert.equal(anthropicSeen.headers['x-api-key'], 'anthropic-key');
  assert.equal(anthropicSeen.headers.authorization, undefined);
  assert.equal(anthropicSeen.headers['anthropic-version'], '2023-06-01');
  assert.equal(anthropicSeen.body.max_tokens, 128);

  await assert.rejects(() => invoke(profile(), 0, auth(), { allowlist: new Set(), resolve: async () => [{ address: '10.0.0.4', family: 4 }] },
    new AbortController().signal, async () => ({})), error => error.safe && error.code === 'unsafe_endpoint');
});

function observedPath(seen) {
  return new URL(seen.url).pathname;
}

test('evaluation derives identity, aliases, mixed labels and eligibility from parsed samples', () => {
  const snapshot = {
    planned: 1, expectedModel: 'atlas-3', acceptedAliases: ['atlas-3-2026-10'], recipe: { id: 'identity_v1' }
  };
  const expected = evaluate(snapshot, [{ model: 'atlas-3', choice: null, outcome: 'ok' }], null, null);
  assert.equal(expected.identity, 'expected');
  assert.equal(expected.behavior, 'not_requested');
  assert.equal(expected.eligible, false);
  const alias = evaluate(snapshot, [{ model: 'atlas-3-2026-10', outcome: 'ok' }], null, null);
  assert.equal(alias.identity, 'accepted_alias');
  const unexpected = evaluate(snapshot, [{ model: 'atlas-2', outcome: 'ok' }], null, null);
  assert.equal(unexpected.identity, 'unexpected');
  assert.ok(unexpected.reasonCodes.includes('reported_label_outside_expected_set'));
  const mixed = evaluate({ ...snapshot, planned: 2 }, [
    { model: 'atlas-2', outcome: 'ok' }, { model: 'atlas-4', outcome: 'ok' }
  ], null, null);
  assert.equal(mixed.identity, 'mixed');
  const missing = evaluate(snapshot, [{ outcome: 'ok' }], null, null);
  assert.equal(missing.identity, 'unknown');
  assert.ok(missing.reasonCodes.includes('missing_reported_model'));
  const redacted = evaluate(snapshot, [{ model: null, modelRedacted: true, outcome: 'ok' }], null, null);
  assert.equal(redacted.identity, 'unknown');
  assert.ok(redacted.reasonCodes.includes('label_redacted'));
  const failed = evaluate(snapshot, [{ error: 'timeout' }], 'timeout', null);
  assert.equal(failed.outcome, 'timeout');
  assert.equal(failed.identity, 'unknown');
  assert.ok(failed.reasonCodes.includes('timeout'));
});

test('comparison evaluation requires stable repeats and reports changed task counts', () => {
  const snapshot = {
    planned: 8, expectedModel: 'atlas-3', acceptedAliases: [], recipe: { id: 'comparison_v1' }
  };
  const answers = ['A', 'B', 'A', 'B', 'A', 'B', 'A', 'B'];
  const sampleWithRepeats = values => values.map((choice, index) => ({
    model: 'atlas-3', choice: index < 6 || index === 6 ? values[index] : values[index],
    outcome: 'ok'
  }));
  const left = sampleWithRepeats(answers);
  const right = sampleWithRepeats(['A', 'B', 'A', 'B', 'A', 'B', 'A', 'B']);
  const reference = require('../../src/hub/fingerprints/evaluation').reference(left, right);
  assert.equal(reference.comparable, 6);
  assert.deepEqual(reference.choices, ['A', 'B', 'A', 'B', 'A', 'B']);

  const consistent = evaluate(snapshot, sampleWithRepeats(answers), null, { choices: reference.choices });
  assert.equal(consistent.behavior, 'consistent');
  assert.equal(consistent.changed, 0);
  assert.equal(consistent.eligible, true);

  const changed = ['B', 'A', 'B', 'A', 'B', 'A', 'B', 'A'];
  const drift = evaluate(snapshot, sampleWithRepeats(changed), null, { choices: reference.choices });
  assert.equal(drift.behavior, 'drift_candidate');
  assert.equal(drift.changed, 6);
  assert.equal(drift.comparable, 6);

  const inconsistent = answers.slice(0, 6).concat(['B', 'B']);
  const unstable = evaluate(snapshot, sampleWithRepeats(inconsistent), null, { choices: reference.choices });
  assert.equal(unstable.behavior, 'inconclusive');
  assert.ok(unstable.reasonCodes.includes('unstable_repeat_samples'));
  const noRef = evaluate(snapshot, sampleWithRepeats(answers), null, null);
  assert.equal(noRef.behavior, 'no_reference');
});

test('exchange blocks redirects, caps bodies and classifies provider HTTP errors', async t => {
  let redirectHits = 0;
  let lastRequest;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    lastRequest = { url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() };
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/redirected' });
      res.end();
      return;
    }
    if (req.url === '/redirected') { redirectHits += 1; res.end('{}'); return; }
    if (req.url === '/large') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ model: 'atlas-3', padding: 'x'.repeat(300000) }));
      return;
    }
    if (req.url === '/rate') {
      res.writeHead(429, { 'retry-after': '30' });
      res.end('{}');
      return;
    }
    if (req.url === '/rate-long') {
      res.writeHead(429, { 'retry-after': '90000' });
      res.end('{}');
      return;
    }
    if (req.url === '/unauthorized') { res.writeHead(401); res.end('{}'); return; }
    if (req.url === '/server-error') { res.writeHead(503); res.end('{}'); return; }
    if (req.url === '/unsupported') {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { type: 'invalid_request_error', message: 'Unsupported parameter: max_completion_tokens' } }));
      return;
    }
    if (req.url === '/bad-model') {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { type: 'invalid_request_error', message: 'The model `x` does not exist' } }));
      return;
    }
    if (req.url === '/bad-json') { res.writeHead(200); res.end('not json'); return; }
    if (req.url === '/slow') {
      setTimeout(() => { res.writeHead(200); res.end('{}'); }, 250);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ model: 'atlas-3', choices: [{ message: { content: 'OK.' }, finish_reason: 'stop' }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  const target = { address: '127.0.0.1', family: 4 };
  const url = pathName => new URL(`http://127.0.0.1:${port}${pathName}`);
  const signal = () => AbortSignal.timeout(2000);
  const headers = { 'content-type': 'application/json', authorization: 'Bearer test-key', 'accept-encoding': 'identity' };

  const ok = await exchange(url('/ok'), target, headers, { model: 'm' }, signal());
  assert.equal(ok.model, 'atlas-3');
  assert.equal(lastRequest.headers.authorization, 'Bearer test-key');
  assert.equal(lastRequest.headers['content-length'] > 0, true);
  await assert.rejects(() => exchange(url('/redirect'), target, headers, {}, signal()),
    error => error.safe && error.code === 'redirect_blocked');
  assert.equal(redirectHits, 0);
  await assert.rejects(() => exchange(url('/large'), target, headers, {}, signal()),
    error => error.safe && error.code === 'response_too_large');
  await assert.rejects(() => exchange(url('/rate'), target, headers, {}, signal()),
    error => error.safe && error.code === 'provider_rate_limited' && error.details.delay >= 15 * 60000);
  await assert.rejects(() => exchange(url('/rate-long'), target, headers, {}, signal()),
    error => error.safe && error.code === 'provider_rate_limited' && error.details.reviewRequired === true);
  await assert.rejects(() => exchange(url('/unauthorized'), target, headers, {}, signal()),
    error => error.code === 'provider_auth_failed');
  await assert.rejects(() => exchange(url('/server-error'), target, headers, {}, signal()),
    error => error.code === 'provider_error');
  await assert.rejects(() => exchange(url('/unsupported'), target, headers, {}, signal()),
    error => error.code === 'unsupported_parameter');
  await assert.rejects(() => exchange(url('/bad-model'), target, headers, {}, signal()),
    error => error.code === 'invalid_model');
  await assert.rejects(() => exchange(url('/bad-json'), target, headers, {}, signal()),
    error => error.code === 'invalid_response');
  await assert.rejects(() => exchange(url('/slow'), target, headers, {}, AbortSignal.timeout(30)),
    error => error.name === 'AbortError' || error.name === 'TimeoutError' || error.code === 'ABORT_ERR');
  assert.equal(protocols.openai_chat.presets.includes('legacy'), true);
});
