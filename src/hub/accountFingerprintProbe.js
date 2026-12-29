'use strict';

const { SUBSCRIPTION_PROVIDERS } = require('./accountProbeConfig');
const { codexAuthIdentity } = require('../shared/codexAuth');
const { canonical, check, destination, identifier, LIMITS } = require('./fingerprints/policy');
const { exchange, paths } = require('./fingerprints/providers');

const API_BASES = {
  deepseek: 'https://api.deepseek.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  minimax: 'https://api.minimax.io/v1',
  zai: 'https://api.z.ai/api/paas/v4'
};

function codexRequest(credential, metadata, model) {
  let auth = credential.authJson || credential;
  if (typeof auth === 'string') {
    try { auth = JSON.parse(auth); } catch { auth = {}; }
  }
  const tokens = auth?.tokens || {};
  const key = credential.accessToken || credential.access_token || credential.fields?.accessToken
    || tokens.access_token || tokens.accessToken || credential.token || credential.value;
  const accountId = metadata?.accountId || metadata?.providerAccountId || credential.account_id
    || codexAuthIdentity(auth).providerAccountId
    || codexAuthIdentity({ id_token: credential.idToken || credential.id_token }).providerAccountId
    || codexAuthIdentity({ id_token: key }).providerAccountId;
  const headers = { originator: 'codex_cli_rs', accept: 'text/event-stream' };
  if (accountId) {
    check(identifier(accountId), 'invalid_account_id');
    headers['chatgpt-account-id'] = accountId;
  }
  return {
    key, headers, path: '/responses',
    body: {
      model, instructions: 'You are a connectivity check. Reply with OK.',
      input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Reply with OK.' }] }],
      store: false, stream: true
    }
  };
}

function apiRequest(credential, protocol, model, provider) {
  const profile = credential.profile || credential;
  const key = profile.apiKey || profile.fields?.apiKey || profile.key
    || (!SUBSCRIPTION_PROVIDERS.has(provider) && profile.value);
  const headers = { accept: 'application/json' };
  if (protocol === 'anthropic_messages') headers['anthropic-version'] = '2023-06-01';
  const prompt = 'Reply with OK.';
  const body = protocol === 'openai_responses'
    ? { model, input: prompt, max_output_tokens: 32, store: false }
    : { model, messages: [{ role: 'user', content: prompt }], max_tokens: 32 };
  return { key, headers, body, path: paths[protocol] };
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

async function probeIdentity({ account, credential, metadata = {} }, config, model, options, signal) {
  const codex = config.protocol === 'codex_cli';
  const base = canonical(config.baseUrl || metadata?.baseUrl || metadata?.endpoint || API_BASES[account.provider]);
  const { key, headers, path, body } = codex
    ? codexRequest(credential, metadata, model.requestedModel)
    : apiRequest(credential, config.protocol, model.requestedModel, account.provider);
  check(typeof key === 'string' && /^[\x21-\x7e]{1,16384}$/.test(key), 'credential_required');
  const target = await destination(base, codex ? null : options.allowlist, {
    resolve: options.resolve, signal, allowPrivate: config.allowPrivateNetwork
  });
  signal.throwIfAborted();
  headers['content-type'] = 'application/json';
  if (config.protocol === 'anthropic_messages') headers['x-api-key'] = key;
  else headers.authorization = 'Bearer ' + key;
  const url = new URL(base + (new URL(base).pathname === '/' ? '/v1' : '') + path);
  const readStream = codex ? readCodexStream : null;
  const json = options.fetchImpl
    ? await fetchResponse(options.fetchImpl, url, headers, body, signal, readStream)
    : await (options.transport || exchange)(url, target, headers, body, signal, { readStream });
  check(json && typeof json === 'object' && !Array.isArray(json) && !json.error
    && !['failed', 'cancelled'].includes(json.status), 'invalid_response');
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
