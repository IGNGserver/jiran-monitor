'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { sharedDataDir, writeJsonAtomic } = require('../shared/config');

const HINT_TTL_MS = 24 * 60 * 60 * 1000;

// Cron and service restarts lose the in-process negotiation. Retain just one
// transport hint, separate from the device identity, history and session ACKs.
function createAgentCompressionHint(hubUrl, {
  file = path.join(sharedDataDir(), 'agent-compression.json'), now = Date.now
} = {}) {
  const target = createHash('sha256').update(hubUrl).digest('base64url');
  let hint;
  try {
    const stat = fs.lstatSync(file);
    if (stat.isFile() && stat.size <= 512) hint = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) { /* missing or invalid hints use normal negotiation */ }

  function current() {
    if (hint?.target !== target || typeof hint.gzip !== 'boolean' || !Number.isSafeInteger(hint.at)) return undefined;
    const age = now() - hint.at;
    return age >= 0 && age < HINT_TTL_MS ? hint.gzip : undefined;
  }

  function acknowledge(supported) {
    const prior = current();
    // A proxy may reject gzip even while the Hub keeps advertising it on
    // successful plain requests. Let a rejection stand until rediscovery.
    if (typeof supported !== 'boolean' || prior === false || prior === supported) return;
    hint = { target, gzip: supported, at: now() };
    try { writeJsonAtomic(file, hint); } catch (_) { /* optional, rediscover on the next start */ }
  }

  return { get gzip() { return current(); }, acknowledge };
}

module.exports = { createAgentCompressionHint };
