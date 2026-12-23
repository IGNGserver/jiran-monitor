'use strict';

const crypto = require('node:crypto');
const { createMemoryFingerprintStore } = require('./fingerprintStore');
const { createFingerprints, handle } = require('../../src/hub/fingerprints/routes');
const { TASKS } = require('../../src/hub/fingerprints/providers');

const COMPARISON_ANSWERS = Object.freeze(['A', 'B', 'A', 'B', 'A', 'B']);
const COMPARISON_TASKS = Object.freeze(TASKS.map((task, index) => [task.prompt, COMPARISON_ANSWERS[index]]));

function newKey() {
  return crypto.randomBytes(32).toString('hex');
}

function taskAnswer(body) {
  const prompt = Array.isArray(body.messages)
    ? String(body.messages[0]?.content || '')
    : String(body.input || '');
  if (prompt === 'Reply with OK.') return { text: 'OK.', choice: null };
  const match = COMPARISON_TASKS.find(([taskPrompt]) => taskPrompt === prompt);
  if (match) return { text: match[1], choice: match[1] };
  return { text: 'A', choice: 'A' };
}

function successResponse(protocol, body, options = {}) {
  const model = options.model === undefined ? (options.expectedModel || 'atlas-3') : options.model;
  const text = options.text === undefined ? taskAnswer(body).text : options.text;
  const usage = options.usage || { input: 7, output: 2, reasoning: 0 };
  if (protocol === 'openai_responses') {
    return {
      ...(model === null ? {} : { model }),
      status: 'completed',
      output: [{
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text }]
      }],
      usage: {
        input_tokens: usage.input,
        output_tokens: usage.output,
        output_tokens_details: usage.reasoning === null ? undefined : { reasoning_tokens: usage.reasoning }
      }
    };
  }
  if (protocol === 'anthropic_messages') {
    return {
      ...(model === null ? {} : { model }),
      content: [{ type: 'text', text }],
      stop_reason: options.stopReason || 'end_turn',
      usage: { input_tokens: usage.input, output_tokens: usage.output }
    };
  }
  return {
    ...(model === null ? {} : { model }),
    choices: [{
      message: { content: text },
      finish_reason: options.finishReason || 'stop'
    }],
    usage: {
      prompt_tokens: usage.input,
      completion_tokens: usage.output,
      completion_tokens_details: usage.reasoning === null ? undefined : { reasoning_tokens: usage.reasoning }
    }
  };
}

function createHarness(t, options = {}) {
  const ctx = {
    clock: 1_700_000_000_000,
    calls: [],
    env: {
      JIRAN_FP_ENABLED: '1',
      JIRAN_FP_KEY: options.key || newKey(),
      ...(options.env || {})
    }
  };
  ctx.store = createMemoryFingerprintStore({ now: () => ctx.clock });
  ctx.advance = (ms, { heartbeat = true } = {}) => {
    ctx.clock += ms;
    if (heartbeat) ctx.store.state.control.lastTickAt = ctx.clock;
  };
  ctx.resolve = options.resolve || (async (host) => {
    if (host === 'gateway.example') {
      return [
        { address: '93.184.216.34', family: 4 },
        { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 }
      ];
    }
    const error = new Error('not found');
    error.code = 'ENOTFOUND';
    throw error;
  });
  ctx.transport = options.transport || (async (url, target, headers, body) => {
    ctx.calls.push({ url: String(url), target, headers: { ...headers }, body: JSON.parse(JSON.stringify(body)) });
    const protocol = url.pathname.endsWith('/responses')
      ? 'openai_responses'
      : url.pathname.endsWith('/messages') ? 'anthropic_messages' : 'openai_chat';
    return successResponse(protocol, body, ctx.responseOptions || {});
  });
  ctx.service = createFingerprints({
    store: ctx.store,
    env: ctx.env,
    resolve: ctx.resolve,
    transport: ctx.transport,
    scanIntervalMs: 3_600_000,
    maintenanceIntervalMs: 3_600_000,
    logger: { warn() {} }
  });
  ctx.options = {
    ring: ctx.service.ring,
    allowlist: ctx.service.allowlist,
    worker: ctx.service.worker,
    resolve: ctx.resolve
  };
  ctx.call = (method, path, body = {}, query = {}) => handle(
    ctx.store,
    ctx.options,
    method,
    path,
    new URLSearchParams(query),
    body
  );
  ctx.createProfile = async (overrides = {}) => {
    const profileId = overrides.profileId || crypto.randomUUID();
    const body = {
      profileId,
      name: 'Primary route',
      baseUrl: 'https://gateway.example/v1',
      protocol: 'openai_chat',
      requestedModel: 'chat-default',
      expectedModel: 'atlas-3',
      acceptedAliases: [],
      recipe: { id: 'identity_v1', preset: 'standard', outputCap: 128 },
      credential: { kind: 'api_key', apiKey: 'test-secret-api-key' },
      ...overrides
    };
    const result = await ctx.call('POST', 'profiles', body);
    return result.profile;
  };
  ctx.run = async (profile, planVersion = profile.planVersion) => {
    const result = await ctx.call('POST', `profiles/${profile.id}/runs`, {
      operationId: crypto.randomUUID(),
      baseRevision: profile.configRevision,
      acceptedPlanVersion: planVersion
    });
    return result;
  };
  ctx.pump = async () => {
    ctx.service.worker.wake();
    await ctx.service.worker.drain();
  };
  if (options.start !== false) ctx.service.start();
  t.after(async () => { await ctx.service.stop(); });
  return ctx;
}

module.exports = {
  createHarness,
  newKey,
  successResponse,
  COMPARISON_ANSWERS,
  COMPARISON_TASKS,
  taskAnswer
};
