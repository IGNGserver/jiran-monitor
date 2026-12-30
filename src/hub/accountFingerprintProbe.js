'use strict';

const { antigravityClient, apiAccess, requireKey, codexAccess } = require('./accountModels');
const { canonical, check, destination, identifier, LIMITS } = require('./fingerprints/policy');
const { exchange, paths } = require('./fingerprints/providers');

function codexRequest(credential, metadata, model) {
  const { key, headers } = codexAccess(credential, metadata);
  return {
    key, headers, path: '/responses',
    body: {
      model, instructions: 'You are a connectivity check. Reply with OK.',
      input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Reply with OK.' }] }],
      store: false, stream: true
    }
  };
}

function apiRequest(resolved, config, model) {
  const { protocol } = config;
  const { headers, key, base } = apiAccess(resolved, config);
  const prompt = 'Reply with OK.';
  const body = protocol === 'openai_responses'
    ? { model, input: prompt, max_output_tokens: 32, store: false }
    : { model, messages: [{ role: 'user', content: prompt }], max_tokens: 32 };
  return { key, base, headers, body, path: paths[protocol] };
}

// Read across arbitrary HTTP chunk boundaries. Never retain prompts, completions
// or raw provider errors in the run record.
async function readCodexStream(stream) {
  const decoder = new TextDecoder();
  let bytes = 0;
  let pending = '';
  let model;
  let usage;
  let completed = false;
  function line(text) {
    if (!text.startsWith('data:')) return false;
    const data = text.slice(5).trim();
    if (!data) return false;
    if (data === '[DONE]') return true;
    const event = JSON.parse(data);
    check(!['error', 'response.failed', 'response.incomplete'].includes(event.type), 'provider_error');
    if (event.type === 'response.created' || event.type === 'response.completed') {
      model = event.response?.model || model;
      if (event.type === 'response.completed') {
        usage = event.response?.usage;
        completed = true;
      }
    }
    return false;
  }
  for await (const chunk of stream) {
    bytes += chunk.byteLength;
    check(bytes <= LIMITS.maxResponseBytes, 'response_too_large');
    const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n');
    pending = lines.pop();
    if (lines.some(line)) {
      check(completed || model, 'invalid_response');
      return { model, usage };
    }
  }
  line(pending + decoder.decode());
  check(completed, 'invalid_response');
  return { model, usage };
}

// The deployed transport is exchange(), which pins the vetted DNS answer.
// This fetch adapter is for injected, offline Response fixtures only.
async function fetchResponse(fetchImpl, url, headers, body, signal, readStream) {
  const response = await fetchImpl(url.href, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal });
  check(response.ok && response.body, 'provider_error');
  if (readStream) return readStream(response.body);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    check(bytes <= LIMITS.maxResponseBytes, 'response_too_large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function units(value) {
  return Number.isInteger(value) && value >= 0 && value <= 0xffffffff ? value : null;
}

async function probeIdentity(resolved, config, model, options, signal) {
  if (config.protocol === 'antigravity') {
    check(resolved.account.provider === 'antigravity', 'invalid_protocol');
    const { call, project, key } = await antigravityClient(resolved, options, signal);
    const result = await call('generateContent', {
      project, model: model.requestedModel,
      request: {
        contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }],
        generationConfig: { maxOutputTokens: 32 }
      }
    });
    const data = result?.response || result;
    check(!result?.error && !data?.error && data?.candidates?.length > 0, 'invalid_response');
    return evidence({
      model: data.modelVersion || data.model,
      usage: { input_tokens: data.usageMetadata?.promptTokenCount, output_tokens: data.usageMetadata?.candidatesTokenCount }
    }, key, model);
  }
  const codex = config.protocol === 'codex_cli';
  const request = codex
    ? codexRequest(resolved.credential, resolved.metadata, model.requestedModel)
    : apiRequest(resolved, config, model.requestedModel);
  const { key, headers, path, body } = request;
  const base = request.base || canonical(config.baseUrl);
  requireKey(key);
  const target = await destination(base, codex ? null : options.allowlist, {
    resolve: options.resolve, signal, allowPrivate: config.allowPrivateNetwork
  });
  signal.throwIfAborted();
  headers['content-type'] = 'application/json';
  if (codex) headers.authorization = 'Bearer ' + key;
  const url = new URL(base + (new URL(base).pathname === '/' ? '/v1' : '') + path);
  const readStream = codex ? readCodexStream : null;
  const json = options.fetchImpl
    ? await fetchResponse(options.fetchImpl, url, headers, body, signal, readStream)
    : await (options.transport || exchange)(url, target, headers, body, signal, { readStream });
  check(json && typeof json === 'object' && !Array.isArray(json) && !json.error
    && !['failed', 'cancelled'].includes(json.status), 'invalid_response');
  return evidence(json, key, model);
}

function evidence(json, key, model) {
  const reportedModel = identifier(json.model) && !json.model.includes(key) && !key.includes(json.model)
    ? json.model : '';
  const identityStatus = !reportedModel ? 'unknown'
    : reportedModel === model.expectedModel ? 'expected'
      : model.acceptedAliases.includes(reportedModel) ? 'accepted_alias' : 'unexpected';
  return {
    reportedModel, identityStatus,
    inputTokens: units(json.usage?.input_tokens ?? json.usage?.prompt_tokens),
    outputTokens: units(json.usage?.output_tokens ?? json.usage?.completion_tokens)
  };
}

module.exports = { probeIdentity };
