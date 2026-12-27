'use strict';

const crypto = require('node:crypto');
const { QuotaError } = require('./validation');

function digest(value) {
  return crypto.createHash('sha256').update(value).digest();
}

function issueKey() {
  const keyId = crypto.randomUUID();
  const secret = crypto.randomBytes(32).toString('base64url');
  return { key: keyId + '.' + secret, keyId, keyDigest: digest(secret) };
}

function invalidKey() {
  return new QuotaError(401, 'invalid_reporting_key');
}

function active(source) {
  return Boolean(source?.enabled && !source.revoked_at && source.key_digest);
}

async function authenticate(req, url, store) {
  const match = /^JiranQuota ([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.([a-zA-Z0-9_-]{43})$/.exec(req.headers.authorization);
  if (!match || url.search || url.hash || url.username || url.password || req.headersDistinct.authorization.length !== 1
    || ['cookie', 'x-jiran-secret', 'x-token-monitor-secret', 'x-jiran-session', 'x-token-monitor-session']
      .some(header => req.headers[header] !== undefined)) throw invalidKey();
  const [, keyId, secret] = match;
  const source = await store.lookup(keyId);
  const expected = source?.key_digest ?? Buffer.alloc(32);
  if (!crypto.timingSafeEqual(digest(secret), expected) || !active(source)) throw invalidKey();
  return { sourceId: source.source_id, keyId, version: source.key_version };
}

module.exports = { issueKey, authenticate, active, invalidKey };
