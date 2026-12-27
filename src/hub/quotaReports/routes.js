'use strict';

const { readJsonBody, sendJson } = require('../../shared/http');
const { createFixedWindowRateLimiter } = require('../../shared/hubRateLimit');
const { authenticate } = require('./auth');
const { QuotaError, parseBatch } = require('./validation');
const { manage, submit, sourceInfo } = require('./service');
const { createReportSummary } = require('./summary');

async function body(req) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'])
    || !/^identity$/i.test(req.headers['content-encoding'] ?? 'identity')) {
    throw new QuotaError(415, 'unsupported_media_type');
  }
  try {
    return await readJsonBody(req, 256 * 1024, 10000);
  } catch (error) {
    if (error.code === 'body_timeout') throw new QuotaError(408, 'body_timeout');
    if (error.code === 'payload_too_large') throw new QuotaError(413, 'payload_too_large');
    throw new QuotaError(400, 'invalid_json');
  }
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

  async function report(req, url, peer) {
    admit(peers.take(peer, clock()));
    let auth;
    try {
      auth = await authenticate(req, url, store);
    } catch (error) {
      if (error.status === 401) admit(failures.take(peer, clock()));
      throw error;
    }
    const { sourceId } = auth;
    admit(requests.take(sourceId, clock()));
    const input = await body(req);
    const now = clock();
    const accounts = parseBatch(input, now);
    admit(submitted.take(sourceId, now, accounts.length));
    if (writing.has(sourceId)) throw new QuotaError(503, 'hub_busy');
    writing.add(sourceId);
    try {
      const result = await submit(store, auth, accounts, new Date(now));
      if (result.summary.created || result.summary.updated) summary.changed(false);
      audit('report', sourceId, result.summary);
      return result;
    } finally {
      writing.delete(sourceId);
    }
  }

  async function admin(req, url) {
    const match = /^\/api\/quota-sources(?:\/([0-9a-f-]{36})(?:\/(rotate-key|revoke-key))?)?$/.exec(url.pathname);
    if (!match) throw new QuotaError(404, 'not_found');
    const [, id, operation] = match;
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
    const reporting = url.pathname === '/api/quota-reports';
    try {
      if (reporting && req.method !== 'POST') throw new QuotaError(404, 'not_found');
      const result = await (reporting ? report(req, url, peer) : admin(req, url));
      return sendJson(res, 200, { ok: true, ...result });
    } catch (error) {
      const failure = error instanceof QuotaError ? error : new QuotaError(503, 'hub_busy');
      if (!(error instanceof QuotaError)) {
        // The database could have committed before the connection failed.
        summary.changed(!reporting);
        logger.warn?.('[hub-quota] storage operation failed');
      }
      if (failure.status !== 429) audit(reporting ? 'report' : 'manage', undefined, failure.code);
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

module.exports = { createQuotaRoutes };
