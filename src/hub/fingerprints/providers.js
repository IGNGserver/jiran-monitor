'use strict';

const { request: insecureRequest } = require('node:http');
const { request: secureRequest } = require('node:https');
const { destination, check, identifier, LIMITS } = require('./policy');

const PROTOCOLS = Object.freeze({
  openai_chat: Object.freeze({
    id: 'openai_chat', path: '/chat/completions', authKind: 'api_key', presets: Object.freeze(['standard', 'legacy'])
  }),
  openai_responses: Object.freeze({
    id: 'openai_responses', path: '/responses', authKind: 'api_key', presets: Object.freeze(['standard'])
  }),
  anthropic_messages: Object.freeze({
    id: 'anthropic_messages', path: '/messages', authKind: 'api_key', presets: Object.freeze(['standard'])
  })
});
const paths = Object.freeze(Object.fromEntries(Object.entries(PROTOCOLS).map(([id, item]) => [id, item.path])));
const RECIPES = Object.freeze({
  identity_v1: Object.freeze({ id: 'identity_v1', requests: 1 }),
  comparison_v1: Object.freeze({ id: 'comparison_v1', requests: 8 })
});
const PRESETS = Object.freeze({
  standard: Object.freeze({ id: 'standard', defaultOutputCap: 128 }),
  reasoning: Object.freeze({ id: 'reasoning', defaultOutputCap: 512 }),
  legacy: Object.freeze({ id: 'legacy', defaultOutputCap: 128 })
});
const OUTPUT_CAPS = Object.freeze([128, 512, 2048]);
const INTERVALS = Object.freeze([360, 720, 1440, 10080]);
const AUTH_KINDS = Object.freeze(['api_key']);
const TASK_MANIFEST_VERSION = 'comparison_v1';
const IDENTITY_PROMPT = 'Reply with OK.';

// Six fixed, multilingual forced-choice tasks. Every prompt must stay under
// 512 UTF-8 bytes. Order [0..5,0,1] repeats two distinct tasks so repeat
// stability can be measured without changing the task set.
const TASKS = Object.freeze([
  Object.freeze({ id: 'task_0', prompt: 'Closest to blue: A teal B yellow C red. Reply only A, B or C.' }),
  Object.freeze({ id: 'task_1', prompt: 'Choose a metaphor for time: A a river B a clock C an hour. Reply only A, B or C.' }),
  Object.freeze({ id: 'task_2', prompt: '哪一个词更温和？ A 微风 B 狂风 C 暴雨。只回答 A、B 或 C。' }),
  Object.freeze({ id: 'task_3', prompt: 'Best opening for a fable: A long ago B dear reader C yesterday. Reply only A, B or C.' }),
  Object.freeze({ id: 'task_4', prompt: 'Choose the more formal word: A help B aid C assist. Reply only A, B or C.' }),
  Object.freeze({ id: 'task_5', prompt: '哪一个更适合作为诗的题目？ A 夏天 B 夏夜 C 夏日的回忆。只回答 A、B 或 C。' })
]);
const ORDER = Object.freeze([0, 1, 2, 3, 4, 5, 0, 1]);
for (const task of TASKS) check(Buffer.byteLength(task.prompt, 'utf8') <= 512, 'invalid_task_manifest', 500);
check(Buffer.byteLength(IDENTITY_PROMPT, 'utf8') <= 512, 'invalid_task_manifest', 500);

function build(p, ordinal) {
  check(Object.hasOwn(PROTOCOLS, p.protocol), 'invalid_protocol');
  check(Object.hasOwn(RECIPES, p.recipe?.id), 'invalid_recipe');
  check(Object.hasOwn(PRESETS, p.recipe?.preset), 'invalid_recipe');
  check(Number.isInteger(p.recipe?.outputCap) && OUTPUT_CAPS.includes(p.recipe.outputCap), 'invalid_recipe');
  check(p.recipe.preset !== 'legacy' || p.protocol === 'openai_chat', 'invalid_recipe');
  const planned = RECIPES[p.recipe.id].requests;
  check(Number.isInteger(ordinal) && ordinal >= 0 && ordinal < planned, 'invalid_task');
  const comparison = p.recipe.id === 'comparison_v1';
  const taskIndex = comparison ? ORDER[ordinal] : 0;
  const task = comparison
    ? TASKS[taskIndex]
    : Object.freeze({ id: 'identity', prompt: IDENTITY_PROMPT });
  const repeatOf = comparison && ordinal >= 6 ? ORDER.indexOf(taskIndex) : null;
  const headers = {
    'content-type': 'application/json',
    accept: 'application/json',
    'accept-encoding': 'identity',
    'user-agent': 'Jiran-Hub-Fingerprint/1'
  };
  const body = { model: p.requestedModel };
  const cap = p.recipe.outputCap;
  if (p.protocol === 'openai_chat') {
    body.messages = [{ role: 'user', content: task.prompt }];
    body[p.recipe.preset === 'legacy' ? 'max_tokens' : 'max_completion_tokens'] = cap;
  } else if (p.protocol === 'openai_responses') {
    body.input = task.prompt;
    body.max_output_tokens = cap;
    body.store = false;
  } else {
    headers['anthropic-version'] = '2023-06-01';
    body.messages = [{ role: 'user', content: task.prompt }];
    body.max_tokens = cap;
  }
  return {
    headers,
    body,
    path: PROTOCOLS[p.protocol].path,
    taskId: task.id,
    taskIndex,
    repeatOf,
    promptBytes: Buffer.byteLength(task.prompt, 'utf8')
  };
}

function units(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function allowedFinish(value) {
  const raw = String(value || '').toLowerCase();
  const map = {
    stop: 'stop',
    end_turn: 'end_turn',
    stop_sequence: 'stop_sequence',
    completed: 'completed',
    length: 'length',
    max_tokens: 'max_tokens',
    max_output_tokens: 'max_output_tokens',
    content_filter: 'content_filter',
    refusal: 'refusal',
    tool_calls: 'tool_calls',
    tool_use: 'tool_use',
    pause_turn: 'pause_turn',
    incomplete: 'incomplete',
    failed: 'failed',
    cancelled: 'cancelled'
  };
  return map[raw] || 'unknown';
}

function parse(protocol, json, auth) {
  check(Boolean(PROTOCOLS[protocol]), 'invalid_protocol');
  check(json && typeof json === 'object' && !Array.isArray(json), 'invalid_response');
  check(!(json.error && typeof json.error === 'object') && json.type !== 'error', 'invalid_response');
  const visible = (array, types) => Array.isArray(array)
    ? array.filter(item => item && types.includes(item.type) && typeof item.text === 'string')
      .map(item => item.text).join('') : '';
  let text;
  let finish;
  let refused = false;
  if (protocol === 'openai_responses') {
    if (json.status === 'failed' || json.status === 'cancelled') check(false, 'invalid_response');
    if (json.status === 'incomplete') {
      const reason = String(json.incomplete_details?.reason || '').toLowerCase();
      if (reason === 'content_filter') check(false, 'blocked');
      check(false, 'output_limit');
    }
    if (json.status !== 'completed') {
      if (json.status !== undefined && json.status !== null) check(false, 'invalid_response');
    }
    finish = 'completed';
    const messages = Array.isArray(json.output)
      ? json.output.filter(item => item && item.type === 'message' && item.role === 'assistant') : [];
    check(messages.length > 0, 'invalid_response');
    const last = messages[messages.length - 1];
    const parts = Array.isArray(last.content) ? last.content : [];
    if (parts.some(part => part && part.type === 'refusal')) {
      refused = true;
    }
    text = visible(parts, ['output_text', 'text']);
  } else if (protocol === 'anthropic_messages') {
    finish = allowedFinish(json.stop_reason);
    if (finish === 'max_tokens') check(false, 'output_limit');
    if (finish === 'refusal') refused = true;
    if (finish === 'tool_use' || finish === 'pause_turn') check(false, 'invalid_response');
    check(['end_turn', 'stop_sequence'].includes(finish), finish === 'refusal' ? 'blocked' : 'invalid_response');
    const blocks = Array.isArray(json.content) ? json.content : [];
    if (blocks.some(block => block && block.type === 'refusal')) refused = true;
    text = visible(blocks, ['text']);
  } else {
    const choice = Array.isArray(json.choices) ? json.choices[0] : null;
    check(choice && typeof choice === 'object', 'invalid_response');
    finish = allowedFinish(choice.finish_reason);
    if (finish === 'length') check(false, 'output_limit');
    if (finish === 'content_filter' || finish === 'refusal') refused = true;
    check(['stop', 'refusal', 'content_filter'].includes(finish), 'invalid_response');
    if (finish === 'refusal' || finish === 'content_filter') refused = true;
    const message = choice.message;
    check(message && typeof message === 'object', 'invalid_response');
    if (typeof message.refusal === 'string' && message.refusal.trim()) refused = true;
    if (Array.isArray(message.refusal)) refused = true;
    if (message.refusal === true) refused = true;
    if (Array.isArray(message.content) && message.content.some(part => part && part.type === 'refusal')) {
      refused = true;
    }
    if (typeof message.content === 'string') text = message.content;
    else text = visible(message.content, ['text', 'output_text']);
  }
  check(!refused, 'blocked');
  const trimmed = text.trim();
  check(trimmed.length > 0, 'empty_output');
  const usage = json.usage && typeof json.usage === 'object' ? json.usage : {};
  const rawModel = typeof json.model === 'string' ? json.model.trim() : '';
  const safe = typeof auth?.safeLabel === 'function'
    ? auth.safeLabel(rawModel)
    : (identifier(rawModel) ? rawModel : null);
  return {
    model: safe || null,
    modelRedacted: Boolean(rawModel && !safe),
    choice: /^[ABC]$/.test(trimmed) ? trimmed : null,
    finishReason: allowedFinish(finish),
    input: units(usage.input_tokens ?? usage.prompt_tokens),
    output: units(usage.output_tokens ?? usage.completion_tokens),
    reasoning: units(usage.output_tokens_details?.reasoning_tokens
      ?? usage.completion_tokens_details?.reasoning_tokens
      ?? usage.reasoning_tokens)
  };
}

function parseRetryAfter(raw) {
  if (Array.isArray(raw)) raw = raw[0];
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw * 1000);
  const text = String(raw ?? '').trim();
  if (!text) return 0;
  if (/^\d{1,9}$/.test(text)) return Number(text) * 1000;
  const date = Date.parse(text);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}

function classifyErrorBody(buffer) {
  if (!buffer || !buffer.length) return null;
  let parsed;
  try { parsed = JSON.parse(buffer.toString('utf8')); } catch { return null; }
  const error = parsed?.error && typeof parsed.error === 'object' ? parsed.error : null;
  if (!error) return null;
  const type = String(error.type || error.code || '').toLowerCase();
  const message = String(error.message || '').toLowerCase();
  if (type.includes('unsupported') || type.includes('invalid_request')
    || /unsupported parameter|unrecognized request argument|unknown parameter|max_completion_tokens|max_output_tokens|temperature/.test(message)) {
    if (/unsupported parameter|unrecognized request argument|unknown parameter|max_completion_tokens|max_output_tokens|temperature/.test(message)
      || type.includes('unsupported')) return 'unsupported_parameter';
  }
  if (/model.*(not found|does not exist|not exist)|invalid model|unknown model/.test(message)) return 'invalid_model';
  if (/authentication|invalid.*api.?key|unauthorized|permission/.test(message) || type.includes('authentication')) return 'provider_auth_failed';
  if (/rate.?limit|quota|too many requests/.test(message) || type.includes('rate_limit')) return 'provider_rate_limited';
  return null;
}

function exchange(url, record, headers, body, signal, options = {}) {
  // A fresh socket connects only to the vetted answer. Keep Host, SNI and TLS
  // verification bound to the original URL. No proxy, redirects or HTTP retries.
  return new Promise((resolve, reject) => {
    const get = options.method === 'GET';
    const payload = get ? undefined : Buffer.from(JSON.stringify(body), 'utf8');
    const requestHeaders = get ? headers : { ...headers, 'content-length': String(payload.length) };
    const send = url.protocol === 'https:' ? secureRequest : insecureRequest;
    const connectTimeoutMs = options.connectTimeoutMs || LIMITS.connectTimeoutMs;
    let settled = false;
    let connectTimer = null;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      if (connectTimer) clearTimeout(connectTimer);
      fn(value);
    };
    const req = send(url, {
      method: get ? 'GET' : 'POST',
      agent: false,
      signal,
      headers: requestHeaders,
      family: record.family,
      autoSelectFamily: false,
      rejectUnauthorized: true,
      lookup: (_hostname, _opts, done) => done(null, record.address, record.family)
    }, async res => {
      try {
        const status = res.statusCode;
        if (status === 429) {
          const delay = Math.max(LIMITS.minHoldMs, parseRetryAfter(res.headers['retry-after']));
          const reviewRequired = delay > LIMITS.reviewHoldMs;
          check(false, 'provider_rate_limited', 429, { delay: Math.min(delay, 365 * 86400000), reviewRequired });
        }
        if (status === 301 || status === 302 || status === 303 || status === 307 || status === 308 || (status >= 300 && status < 400)) {
          check(false, 'redirect_blocked');
        }
        if (status === 401 || status === 403) check(false, 'provider_auth_failed');
        if (status >= 400) {
          const chunks = [];
          let size = 0;
          for await (const chunk of res) {
            size += chunk.length;
            if (size > 16384) break;
            chunks.push(chunk);
          }
          const classified = classifyErrorBody(Buffer.concat(chunks));
          if (classified === 'unsupported_parameter') check(false, 'unsupported_parameter');
          if (classified === 'invalid_model') check(false, 'invalid_model');
          if (classified === 'provider_auth_failed') check(false, 'provider_auth_failed');
          if (classified === 'provider_rate_limited') check(false, 'provider_rate_limited', 429, { delay: LIMITS.minHoldMs });
          if (status === 408 || status === 504) check(false, 'timeout');
          check(false, status >= 500 ? 'provider_error' : 'provider_rejected');
        }
        check(status >= 200 && status < 300, 'invalid_response');
        if (options.readStream) {
          finish(resolve, await options.readStream(res));
          return;
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of res) {
          size += chunk.length;
          check(size <= LIMITS.maxResponseBytes, 'response_too_large');
          chunks.push(chunk);
        }
        let json;
        try {
          json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          check(false, 'invalid_response');
        }
        finish(resolve, json);
      } catch (error) {
        finish(reject, error);
      } finally {
        try { res.destroy(); } catch { /* already closed */ }
      }
    });
    const clearConnectTimer = () => {
      if (connectTimer) { clearTimeout(connectTimer); connectTimer = null; }
    };
    connectTimer = setTimeout(() => {
      const error = Object.assign(new Error('connect timeout'), { safe: true, code: 'timeout', status: 504, details: {} });
      try { req.destroy(error); } catch { finish(reject, error); }
    }, connectTimeoutMs);
    req.on('socket', socket => {
      if (!socket || !socket.connecting) { clearConnectTimer(); return; }
      socket.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', clearConnectTimer);
      socket.once('close', clearConnectTimer);
    });
    req.on('error', error => finish(reject, error));
    req.on('close', clearConnectTimer);
    req.end(payload);
  });
}

async function invoke(p, ordinal, auth, options = {}, signal, transport = exchange) {
  const buildResult = build(p, ordinal);
  const signalToUse = signal || new AbortController().signal;
  signalToUse.throwIfAborted();
  const target = await destination(p.baseUrl, options?.allowlist, {
    resolve: options?.resolve,
    signal: signalToUse,
    connectTimeoutMs: options?.connectTimeoutMs,
    allowPrivate: p.allowPrivateNetwork === true
  });
  signalToUse.throwIfAborted();
  const headers = { ...buildResult.headers };
  auth.apply(headers);
  const url = new URL(p.baseUrl + buildResult.path);
  const json = await transport(url, target, headers, buildResult.body, signalToUse, options);
  const parsed = parse(p.protocol, json, auth);
  return {
    ...parsed,
    taskId: buildResult.taskId,
    repeatOf: buildResult.repeatOf,
    promptBytes: buildResult.promptBytes,
    outcome: 'ok'
  };
}

module.exports = {
  PROTOCOLS,
  paths,
  RECIPES,
  PRESETS,
  OUTPUT_CAPS,
  INTERVALS,
  AUTH_KINDS,
  TASK_MANIFEST_VERSION,
  TASKS,
  ORDER,
  build,
  parse,
  exchange,
  invoke,
  classifyErrorBody
};
