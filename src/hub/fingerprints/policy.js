'use strict';

const { isIP } = require('node:net');
const { lookup } = require('node:dns/promises');
const { createHash } = require('node:crypto');
const { hostnameIsNonPublic } = require('../../shared/thirdPartyLimits');
const accountCrypto = require('../accountCrypto');

const LIMITS = Object.freeze({
  maxProfiles: 50,
  maxEnabledSchedules: 20,
  maxQueuedRuns: 20,
  maxActiveRuns: 2,
  maxActivePerOrigin: 1,
  maxActivePerProfile: 1,
  manualAdmissionsPerMinute: 4,
  routeCooldownSeconds: 60,
  manualSuppressionSeconds: 900,
  windowHours: 24,
  requestsPerHub: 96,
  outputUnitsPerHub: 49152,
  requestsPerOrigin: 48,
  requestsPerRoute: 32,
  maxBatchRequests: 8,
  maxBatchOutputUnits: 16384,
  maxOutputCap: 2048,
  queueTtlMs: 10 * 60 * 1000,
  leaseMs: 90 * 1000,
  heartbeatMs: 20 * 1000,
  callTimeoutStandardMs: 30 * 1000,
  callTimeoutReasoningMs: 60 * 1000,
  runTimeoutStandardMs: 5 * 60 * 1000,
  runTimeoutReasoningMs: 9 * 60 * 1000,
  connectTimeoutMs: 5 * 1000,
  progressLeaseMs: 120 * 1000,
  workerStaleMs: 2 * 60 * 1000,
  maxResponseBytes: 262144,
  maxRequestBytes: 16384,
  minHoldMs: 15 * 60 * 1000,
  reviewHoldMs: 24 * 60 * 60 * 1000,
  samplesRetentionDays: 14,
  runsRetentionDays: 90,
  incidentsRetentionDays: 90,
  auditRetentionDays: 180,
  reservationsRetentionHours: 48,
  referencesRetentionDays: 90,
  tombstonesRetentionDays: 91,
  maxIncidentRunIds: 10,
  maxSummaryBytes: 8192,
  maxIncidentSummaryBytes: 2048
});

function check(ok, code = 'invalid_profile', status = 422, details = {}) {
  if (!ok) throw Object.assign(new Error(code), { safe: true, code, status, details });
}
const hash = value => createHash('sha256').update(value).digest('hex');
const isId = value => typeof value === 'string'
  && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

const CREDENTIAL_LIKE = /(?:^|[^A-Za-z0-9])(?:sk-|sk_|ghp_|gho_|github_pat_|bearer\b|basic\b|eyJ[a-zA-Z0-9_-]{6,}|xox[baprs]-|AKIA[0-9A-Z]{8,}|ASIA[0-9A-Z]{8,}|glpat-|AIza[0-9A-Za-z_-]{8,}|nvapi-|hf_[A-Za-z0-9]{8,})/i;

function identifier(value) {
  return typeof value === 'string'
    && value.length >= 1
    && value.length <= 160
    && /^[A-Za-z0-9][A-Za-z0-9._:/+-]*$/.test(value)
    && !value.includes('://')
    && !CREDENTIAL_LIKE.test(value)
    && !/[A-Za-z0-9_-]{64,}/.test(value);
}

function canonical(raw) {
  check(typeof raw === 'string' && raw.length >= 1 && raw.length <= 512
    && !/[\u0000-\u0020\u007f\\]/.test(raw)
    && !raw.includes('%') && !raw.includes('@') && !raw.includes('?') && !raw.includes('#'),
  'invalid_endpoint');
  const shape = /^(https?):\/\/([^/?#]+)(\/[^?#]*)?$/i.exec(raw);
  check(Boolean(shape), 'invalid_endpoint');
  const rawPath = shape[3] || '/';
  const pathParts = rawPath.split('/').slice(1);
  if (pathParts.at(-1) === '') pathParts.pop();
  check(pathParts.every(segment => segment.length > 0
    && /^[A-Za-z0-9._-]+$/.test(segment)
    && segment !== '.'
    && segment !== '..'), 'invalid_endpoint');
  const lower = pathParts.map(segment => segment.toLowerCase());
  check(!(lower.length === 1 && lower[0] === 'chat')
    && !(lower.at(-1) === 'completions')
    && !(lower.at(-1) === 'responses')
    && !(lower.at(-1) === 'messages'), 'invalid_endpoint');
  let url;
  try { url = new URL(raw); } catch { check(false, 'invalid_endpoint'); }
  check(['https:', 'http:'].includes(url.protocol), 'invalid_endpoint');
  check(!url.username && !url.password && !url.search && !url.hash, 'invalid_endpoint');
  check(url.hostname && !url.hostname.endsWith('.') && url.port !== '0', 'invalid_endpoint');
  check((url.pathname || '/').length <= 256, 'invalid_endpoint');
  // URL normalizes default ports; strip a trailing slash so the canonical base
  // has one stable representation for equality and credential binding.
  return url.href.replace(/\/$/, '');
}

function originOf(base) {
  return new URL(canonical(base)).origin;
}

function createAllowlist(raw) {
  const entries = [];
  const text = typeof raw === 'string' ? raw : '';
  for (const item of text.split(',').map(part => part.trim()).filter(Boolean)) {
    const base = canonical(item);
    const url = new URL(base);
    entries.push(Object.freeze({ base, origin: url.origin, originOnly: url.pathname === '/' }));
  }
  const frozen = Object.freeze(entries);
  return Object.freeze({
    entries: frozen,
    get size() { return frozen.length; },
    has(value) {
      let base;
      try { base = canonical(value); } catch { return false; }
      return matchesAllowlist({ entries: frozen }, base);
    }
  });
}

function matchesAllowlist(allowlist, base) {
  if (!allowlist) return false;
  if (typeof allowlist.has === 'function' && !Array.isArray(allowlist.entries)) {
    // A plain Set or custom matcher is supported for tests and callers.
    try { if (allowlist.has(base)) return true; } catch { /* fall through */ }
  }
  const entries = Array.isArray(allowlist.entries) ? allowlist.entries : [];
  if (!entries.length) {
    if (typeof allowlist.has === 'function') {
      try { return Boolean(allowlist.has(base)); } catch { return false; }
    }
    return false;
  }
  const origin = new URL(base).origin;
  return entries.some(entry => entry.base === base || (entry.originOnly && entry.origin === origin));
}

function hostIsBlockedName(host) {
  const normalized = String(host || '').toLowerCase().replace(/\.$/, '');
  return hostnameIsNonPublic(normalized);
}

function parseIpv6Groups(address) {
  const raw = String(address || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!raw || raw.includes('%')) return null;
  const halves = raw.split('::');
  if (halves.length > 2) return null;
  const parsePart = part => {
    if (!part) return [];
    const pieces = part.split(':');
    const groups = [];
    for (let index = 0; index < pieces.length; index += 1) {
      const piece = pieces[index];
      if (index === pieces.length - 1 && piece.includes('.')) {
        if (isIP(piece) !== 4) return null;
        const octets = piece.split('.').map(Number);
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(piece)) return null;
        groups.push(Number.parseInt(piece, 16));
      }
    }
    return groups;
  };
  const left = parsePart(halves[0]);
  const right = halves.length === 2 ? parsePart(halves[1]) : [];
  if (!left || !right) return null;
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  return [...left, ...Array(missing).fill(0), ...right];
}

function ipv4Octets(address) {
  if (isIP(address) !== 4) return null;
  const octets = String(address).split('.').map(Number);
  return octets.length === 4 && octets.every(part => Number.isInteger(part) && part >= 0 && part <= 255)
    ? octets : null;
}

function isBlockedMetadataAddress(address) {
  const octets = ipv4Octets(address);
  if (octets) {
    const [a, b, c] = octets;
    if (a === 169 && b === 254) return true; // link-local + cloud metadata (169.254.169.254)
    if (a === 100 && b === 100 && c === 100 && octets[3] === 200) return true; // Alibaba metadata
    if (a === 168 && b === 63 && c === 129 && octets[3] === 16) return true; // OpenStack metadata
    return false;
  }
  const groups = parseIpv6Groups(address);
  if (!groups) return false;
  // IPv4-mapped ::ffff:a.b.c.d
  if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff) {
    const mapped = [(groups[6] >> 8) & 0xff, groups[6] & 0xff, (groups[7] >> 8) & 0xff, groups[7] & 0xff].join('.');
    return isBlockedMetadataAddress(mapped);
  }
  // AWS IMDSv6 fd00:ec2::254 and link-local fe80::/10.
  if (groups[0] === 0xfd00 && groups[1] === 0x0ec2) return true;
  return (groups[0] & 0xffc0) === 0xfe80;
}

function isPrivateAddress(address) {
  if (isBlockedMetadataAddress(address)) return false;
  const octets = ipv4Octets(address);
  if (octets) {
    const [a, b] = octets;
    return a === 10
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || a === 127
      || (a === 100 && b >= 64 && b <= 127);
  }
  const groups = parseIpv6Groups(address);
  if (!groups) return false;
  const zeroPrefix = groups.slice(0, 7).every(group => group === 0);
  if (zeroPrefix && groups[7] === 1) return true; // ::1 loopback
  if (groups.every(group => group === 0)) return false; // ::
  // IPv4-mapped private addresses.
  if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff) {
    const mapped = [(groups[6] >> 8) & 0xff, groups[6] & 0xff, (groups[7] >> 8) & 0xff, groups[7] & 0xff].join('.');
    return isPrivateAddress(mapped);
  }
  return (groups[0] & 0xfe00) === 0xfc00; // fc00::/7 unique local
}

function isPublicUnicast(address) {
  const family = isIP(address);
  if (family === 4) {
    if (hostnameIsNonPublic(address)) return false;
    if (/^(192\.88\.99\.|198\.51\.100\.|203\.0\.113\.|192\.0\.2\.)/.test(address)) return false;
    return true;
  }
  if (family !== 6) return false;
  if (hostnameIsNonPublic(address)) return false;
  const groups = parseIpv6Groups(address);
  if (!groups) return false;
  const first = groups[0];
  // Global unicast 2000::/3, excluding documentation, benchmarking, transition.
  if ((first & 0xe000) !== 0x2000) return false;
  if (groups[0] === 0x2001 && (groups[1] === 0x0db8 || (groups[1] & 0xfff0) === 0x0010 || groups[1] === 0x0002)) return false;
  if (first === 0x2002 || (first & 0xfff0) === 0x3fff) return false;
  return true;
}

async function resolveAddresses(host, resolve, { signal, connectTimeoutMs = LIMITS.connectTimeoutMs }) {
  // dns.lookup does not consume AbortSignal. Bound the wait before a socket
  // exists, including profile validation and worker shutdown.
  signal?.throwIfAborted();
  let timer, onAbort;
  let records;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('lookup timed out')), connectTimeoutMs);
      onAbort = () => reject(signal.reason);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    const result = await Promise.race([resolve(host, { all: true, verbatim: true }), deadline]);
    records = Array.isArray(result) ? result : [result];
  } catch {
    signal?.throwIfAborted();
    check(false, 'dns_failure');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
  const normalized = (records || []).filter(Boolean)
    .map(item => typeof item === 'string'
      ? { address: item, family: isIP(item) }
      : { address: item.address, family: item.family || isIP(item.address) })
    .filter(item => item.address && (item.family === 4 || item.family === 6));
  check(normalized.length > 0, 'dns_failure');
  return normalized;
}

async function destination(base, allowlist, options = {}) {
  const config = typeof options === 'function' ? { resolve: options } : (options || {});
  const resolve = typeof config.resolve === 'function' ? config.resolve : lookup;
  const allowPrivate = config.allowPrivate === true;
  const url = new URL(canonical(base));
  const host = url.hostname.replace(/^\[|\]$/g, '');
  check(!['metadata.google.internal', 'instance-data.ec2.internal'].includes(host.toLowerCase()),
    'unsafe_endpoint');
  const lan = allowPrivate || matchesAllowlist(allowlist, canonical(base));
  const isLiteral = Boolean(isIP(host));
  if (!lan) {
    check(url.protocol === 'https:', 'unsafe_endpoint');
    check(!url.port || url.port === '443', 'unsafe_endpoint');
    check(!isLiteral, 'unsafe_endpoint');
    check(host.includes('.') && !hostIsBlockedName(host), 'unsafe_endpoint');
  } else {
    check(url.protocol === 'https:' || url.protocol === 'http:', 'unsafe_endpoint');
    check(!url.port || (Number(url.port) > 0 && Number(url.port) <= 65535), 'unsafe_endpoint');
  }
  const records = isLiteral
    ? [{ address: host, family: isIP(host) }]
    : await resolveAddresses(host, resolve, config);
  const addresses = records.map(record => record.address);
  if (lan) {
    const privateRecords = addresses.filter(address => isPrivateAddress(address));
    const publicRecords = addresses.filter(address => isPublicUnicast(address));
    check(privateRecords.length + publicRecords.length === addresses.length, 'unsafe_endpoint');
    check(privateRecords.length === 0 || publicRecords.length === 0, 'unsafe_endpoint');
    check(privateRecords.length > 0 || publicRecords.length > 0, 'unsafe_endpoint');
    if (privateRecords.length) {
      // Keep the whole vetted answer pinned; never allow a metadata address.
      check(privateRecords.every(address => !isBlockedMetadataAddress(address)), 'unsafe_endpoint');
      return records.find(record => isPrivateAddress(record.address));
    }
    return records.find(record => isPublicUnicast(record.address));
  }
  check(addresses.every(address => isPublicUnicast(address)), 'unsafe_endpoint');
  return records[0];
}

function decodeKeyMaterial(value) {
  check(typeof value === 'string' && (/^[0-9a-f]{64}$/i.test(value) || /^[\w+/]{43}=$/.test(value)),
    'keyring_unavailable', 503);
  const key = Buffer.from(value, value.length === 64 ? 'hex' : 'base64');
  check(key.length === 32 && (value.length === 64 || key.toString('base64') === value), 'keyring_unavailable', 503);
  return key;
}

function keyring(current, previous = []) {
  check(current !== undefined && current !== null && current !== '', 'keyring_unavailable', 503);
  check(Array.isArray(previous), 'keyring_unavailable', 503);
  try {
    return accountCrypto.createCredentialKeyring(decodeKeyMaterial(current), previous.map(decodeKeyMaterial));
  } catch (error) {
    if (error?.safe) throw error;
    check(false, 'keyring_unavailable', 503);
  }
}

function context(p) {
  return JSON.stringify([
    'hub-fingerprint-v1',
    'credential-binding',
    p.id,
    p.authKind || 'api_key',
    Number(p.bindingRev),
    p.protocol,
    p.baseUrl
  ]);
}

function plan(p) {
  return hash(JSON.stringify([
    'manual-v1',
    p.id,
    p.authKind || 'api_key',
    Number(p.bindingRev),
    p.baseUrl,
    p.protocol,
    p.requestedModel,
    p.expectedModel,
    p.acceptedAliases || [],
    p.recipe,
    p.allowPrivateNetwork === true
  ]));
}

function schedulePlan(p, intervalMinutes) {
  return hash(JSON.stringify(['schedule-v1', plan(p), intervalMinutes]));
}

function schedulePlans(p, intervals) {
  return Object.fromEntries(intervals.map(interval => [String(interval), schedulePlan(p, interval)]));
}

function seal(p, key, ring) {
  check(ring, 'keyring_unavailable', 503);
  check(p.authKind === 'api_key' && typeof key === 'string'
    && key.length >= 1 && key.length <= 4096
    && /^[\x21-\x7e]+$/.test(key), 'invalid_credential');
  check(!JSON.stringify(p).includes(key), 'credential_in_profile');
  const boundContext = context(p);
  return accountCrypto.encryptCredential(
    { purpose: 'hub_fingerprint_binding', context: boundContext, key },
    ring.current.key,
    { aad: boundContext }
  );
}

// Resolvers may later exchange a scoped grant. Callers never receive the stored
// value; the key is applied only at the trusted outbound transport boundary.
function resolveAuthorizer(p, envelope, ring) {
  check(p.authKind === 'api_key', 'unsupported_auth', 422);
  check(ring, 'keyring_unavailable', 503);
  if (!envelope || typeof envelope !== 'object') check(false, 'binding_unavailable', 409);
  const boundContext = context(p);
  let value;
  try {
    value = accountCrypto.decryptCredential(
      envelope,
      ring.current.key,
      ring.entries.slice(1).map(entry => entry.key),
      { aad: boundContext }
    );
  } catch {
    check(false, 'binding_unavailable', 409);
  }
  check(value && typeof value === 'object'
    && value.purpose === 'hub_fingerprint_binding'
    && value.context === boundContext
    && typeof value.key === 'string'
    && /^[\x21-\x7e]{1,4096}$/.test(value.key), 'binding_unavailable', 409);
  return {
    apply(headers) {
      if (p.protocol === 'anthropic_messages') headers['x-api-key'] = value.key;
      else headers.authorization = 'Bearer ' + value.key;
    },
    safeLabel(name) {
      if (!identifier(name)) return null;
      if (value.key.includes(name) || name.includes(value.key)) return null;
      return name;
    },
    contains(text) { return typeof text === 'string' && text.includes(value.key); },
    rewrap() {
      return accountCrypto.encryptCredential(
        { purpose: 'hub_fingerprint_binding', context: boundContext, key: value.key },
        ring.current.key,
        { aad: boundContext }
      );
    }
  };
}

function jsonWithinLimit(value, limit) {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8') <= limit;
  } catch {
    return false;
  }
}

module.exports = {
  LIMITS,
  check,
  hash,
  isId,
  identifier,
  canonical,
  originOf,
  createAllowlist,
  matchesAllowlist,
  destination,
  keyring,
  context,
  plan,
  schedulePlan,
  schedulePlans,
  seal,
  resolveAuthorizer,
  isPrivateAddress,
  isPublicUnicast,
  isBlockedMetadataAddress,
  jsonWithinLimit
};
