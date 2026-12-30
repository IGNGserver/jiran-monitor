'use strict';

const { sendJson } = require('../../shared/http');
const { createFixedWindowRateLimiter } = require('../../shared/hubRateLimit');
const { authenticate } = require('./auth');
const { QuotaError, parseBatch } = require('./validation');
const { manage, submit, sourceInfo } = require('./service');
const { createReportSummary } = require('./summary');

const MAX_BODY_BYTES = 256 * 1024;
const BODY_TIMEOUT_MS = 10000;

function readTextBody(req, maxBytes = MAX_BODY_BYTES, timeoutMs = BODY_TIMEOUT_MS) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return Promise.reject(new QuotaError(413, 'payload_too_large'));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let bytes = 0;
    let text = '';
    const cleanup = () => {
      clearTimeout(timer);
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('aborted', onAborted);
      req.removeListener('error', onError);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      text = '';
      cleanup();
      req.on('error', () => {});
      reject(error);
    };
    const onData = (chunk) => {
      if (settled) return;
      bytes += Buffer.byteLength(chunk, 'utf8');
      if (bytes > maxBytes) {
        fail(new QuotaError(413, 'payload_too_large'));
        return;
      }
      text += chunk;
    };
    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(text);
    };
    const onAborted = () => fail(new QuotaError(400, 'invalid_json'));
    const onError = () => fail(new QuotaError(400, 'invalid_json'));
    const timer = setTimeout(() => fail(new QuotaError(408, 'body_timeout')), timeoutMs);
    req.setEncoding('utf8');
    req.on('data', onData);
    req.once('end', onEnd);
    req.once('aborted', onAborted);
    req.once('error', onError);
  });
}

function parseStrictJson(text) {
  if (!text.trim()) throw new QuotaError(400, 'invalid_json');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new QuotaError(400, 'invalid_json');
  }
  const stack = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      const start = i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i++;
        i++;
      }
      const frame = stack[stack.length - 1];
      if (frame?.type === 'object' && frame.expectKey) {
        const key = JSON.parse(text.slice(start, i + 1));
        if (frame.keys.has(key)) throw new QuotaError(400, 'invalid_json');
        frame.keys.add(key);
        frame.expectKey = false;
      }
    } else if (ch === '{') {
      stack.push({ type: 'object', keys: new Set(), expectKey: true });
    } else if (ch === '[') {
      stack.push({ type: 'array' });
    } else if (ch === '}' || ch === ']') {
      stack.pop();
    } else if (ch === ',') {
      const frame = stack[stack.length - 1];
      if (frame?.type === 'object') frame.expectKey = true;
    }
  }
  return parsed;
}

async function body(req) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'])
    || !/^identity$/i.test(req.headers['content-encoding'] ?? 'identity')) {
    throw new QuotaError(415, 'unsupported_media_type');
  }
  const text = await readTextBody(req);
  return parseStrictJson(text);
}

function admit(result) {
  if (!result.ok) {
    throw Object.assign(new QuotaError(429, 'rate_limited'), { retry: Math.max(1, Math.ceil(result.retryAfterMs / 1000)) });
  }
}

function createQuotaRoutes({ store, invalidate, logger, clock = Date.now }) {
  const summary = createReportSummary({ store, invalidate, logger, clock });
  const peers = createFixedWindowRateLimiter({ limit: 270 });
  const failures = createFixedWindowRateLimiter({ limit: 30 });
  const requests = createFixedWindowRateLimiter({ limit: 30 });
  const submitted = createFixedWindowRateLimiter({ limit: 1000 });
  const writing = new Set();
  const audit = (action, sourceId, result) => logger.info?.('[hub-quota] ' + JSON.stringify({
    at: new Date(clock()), action, sourceId, result
  }));

  async function report(req, url, peer, context) {
    admit(peers.take(peer, clock()));
    admit(failures.check(peer, clock()));
    let auth;
    try {
      auth = await authenticate(req, url, store);
    } catch (error) {
      if (error.status === 401) admit(failures.take(peer, clock()));
      throw error;
    }
    const { sourceId } = auth;
    context.sourceId = sourceId;
    admit(requests.take(sourceId, clock()));
    const input = await body(req);
    const now = clock();
    const version = url.pathname === '/api/account-reports' ? 2 : 1;
    const accounts = parseBatch(input, now, version);
    admit(submitted.take(sourceId, now, accounts.length));
    if (writing.has(sourceId)) throw new QuotaError(503, 'hub_busy');
    writing.add(sourceId);
    try {
      const result = await submit(store, auth, accounts, new Date(now), version);
      if (result.summary.created || result.summary.updated) summary.changed(false);
      audit('report', sourceId, result.summary);
      return result;
    } finally {
      writing.delete(sourceId);
    }
  }

  async function admin(req, url, context) {
    const match = /^\/api\/quota-sources(?:\/([0-9a-f-]{36})(?:\/(rotate-key|revoke-key))?)?$/.exec(url.pathname);
    if (!match) throw new QuotaError(404, 'not_found');
    const [, id, operation] = match;
    if (id) context.sourceId = id;
    if (req.method === 'GET' && !operation) {
      const sources = (await store.list(new Date(clock()))).map(sourceInfo);
      if (!id) return { sources };
      const source = sources.find(s => s.sourceId === id);
      if (!source) throw new QuotaError(404, 'not_found');
      return { source };
    }
    let action;
    if (req.method === 'POST') action = id ? operation : 'create';
    if (id && !operation && req.method === 'DELETE') action = 'delete';
    if (id && !operation && req.method === 'PATCH') action = 'patch';
    if (!action) throw new QuotaError(404, 'not_found');
    const input = action === 'create' || action === 'patch' ? await body(req) : null;
    const { changed, ...result } = await manage(store, action, id, input, new Date(clock()));
    if (changed) summary.changed(true);
    audit(action, id || result.source.sourceId, 'ok');
    return result;
  }

  async function route(req, res, url, peer) {
    const reporting = url.pathname === '/api/quota-reports' || url.pathname === '/api/account-reports';
    const context = { sourceId: undefined };
    try {
      if (reporting && req.method !== 'POST') throw new QuotaError(404, 'not_found');
      const result = await (reporting ? report(req, url, peer, context) : admin(req, url, context));
      return sendJson(res, 200, { ok: true, ...result });
    } catch (error) {
      const failure = error instanceof QuotaError ? error : new QuotaError(503, 'hub_busy');
      if (!(error instanceof QuotaError)) {
        // The database could have committed before the connection failed.
        summary.changed(!reporting);
        logger.warn?.('[hub-quota] storage operation failed');
      }
      if (failure.status !== 429) audit(reporting ? 'report' : 'manage', context.sourceId, failure.code);
      return sendJson(res, failure.status, {
        ok: false, error: failure.code, ...(failure.issues ? { issues: failure.issues } : {})
      }, {
        ...(!req.complete ? { connection: 'close' } : {}),
        ...(failure.retry ? { 'retry-after': String(failure.retry) } : {})
      });
    }
  }
  return { route, summary };
}

module.exports = { createQuotaRoutes, parseStrictJson };
