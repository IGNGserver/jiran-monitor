'use strict';

// Local model evidence helpers only. Active paid endpoint checks are retired
// from the desktop app: Hub Model Fingerprint profiles own any request that may
// incur charges. This module keeps only the pure normalization/feature helpers
// used by local trace analysis (sessionDetail) and compatibility; it contains
// no network path.
// Model evidence stays independent from the usage collector: the collector
// reports what a client recorded, never an endpoint observation.

const MODEL_EVIDENCE_VERSION = 2;
const DEFAULT_PROBE_COUNT = 12;
const MAX_PROBE_COUNT = 40;

// Short forced-choice tasks. Changing a prompt invalidates its historical comparison.
const PROBES = Object.freeze([
  ['en-order', 'Which comes first alphabetically, oat or oak? Reply only A for oat or B for oak.'],
  ['zh-order', '按数值比较，0.11 和 0.9 哪个更大？前者答 A，后者答 B。'],
  ['en-code', 'What is 17 % 5 in Python? Reply with just the digit.'],
  ['zh-code', '布尔表达式 (真 且 假) 或 真 的值是真吗？仅答 1 或 0。'],
  ['en-count', 'How many lowercase r letters are in strawberry? Reply with one digit.'],
  ['zh-count', '字符串 abbaaba 中有几个 a？只回答数字。'],
  ['en-logic', 'All limes are fruit. No fruit is metal. Can a lime be metal? Reply Y or N.'],
  ['zh-logic', '甲比乙早，丙比甲早，乙最晚吗？是答 Y，否答 N。'],
  ['en-unit', 'Which is longer, 100 cm or 2 m? Return A for the first, B for the second.'],
  ['zh-unit', '三刻钟相当于多少分钟？只返回数字。'],
  ['en-parity', 'Is the sum of 13 and 15 odd? Reply Y or N.'],
  ['zh-parity', '三个连续整数的和一定能被三整除吗？只回答 Y 或 N。']
].map(([id, prompt]) => Object.freeze({ id, locale: id.startsWith('zh') ? 'zh-CN' : 'en', prompt })));

function finiteNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeBaseUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let parsed;
  try { parsed = new URL(raw); } catch (_) { return ''; }
  const localHttp = parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !localHttp) return '';
  if (parsed.username || parsed.password || parsed.href.includes('?') || parsed.href.includes('#')) return '';
  return parsed.href.replace(/\/+$/, '');
}

function chooseProbes(count = DEFAULT_PROBE_COUNT, seed = 1) {
  const size = Math.max(1, Math.min(MAX_PROBE_COUNT, Math.trunc(finiteNumber(count, DEFAULT_PROBE_COUNT))));
  let state = (Math.abs(Math.trunc(finiteNumber(seed, 1))) || 1) >>> 0;
  const rows = [...PROBES];
  for (let i = rows.length - 1; i > 0; i -= 1) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return Array.from({ length: size }, (_, i) => rows[i % rows.length]);
}

// A small deterministic hash is enough for grouping probe outputs. It is not
// used as a security primitive and deliberately does not persist raw prompts.
function stableResponseHash(value) {
  let hash = 2166136261;
  for (const char of String(value || '').trim().toLowerCase()) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function normalizeCallEvidence(input = {}) {
  const declaredModel = String(input.declaredModel || input.model || '').trim();
  const observedModel = String(input.observedModel || input.responseModel || '').trim();
  const provider = String(input.provider || input.providerId || '').trim();
  const requestId = String(input.requestId || input.request_id || '').trim();
  const clientRequestId = String(input.clientRequestId || input.client_request_id || '').trim();
  const systemFingerprint = String(input.systemFingerprint || input.system_fingerprint || '').trim();
  const hasMetadata = Boolean(observedModel || systemFingerprint);
  return {
    source: String(input.source || 'local-record').trim(),
    declaredModel,
    observedModel,
    provider,
    requestId,
    clientRequestId,
    systemFingerprint,
    effort: String(input.effort || '').trim(),
    evidence: hasMetadata ? 'provider-metadata' : 'client-record',
    metadataMatch: declaredModel && observedModel ? declaredModel === observedModel : null
  };
}

// Compare like prompts. Changing the mix of languages between runs can
// change the token average even on an identical endpoint.
const MIN_COMPARABLE = 8;

function fingerprintFeatures(samples = []) {
  const usable = samples.filter(sample => !sample.error && sample.responseHash);
  const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  const meanUsage = field => mean(usable.map(sample => sample.usage?.[field]).filter(Number.isFinite));
  const probes = {};
  for (const id of new Set(usable.map(sample => sample.probeId).filter(Boolean))) {
    const rows = usable.filter(sample => sample.probeId === id);
    const counts = new Map();
    for (const row of rows) counts.set(row.responseHash, (counts.get(row.responseHash) || 0) + 1);
    probes[id] = {
      repeated: rows.length > 1,
      input: mean(rows.map(row => row.usage?.input).filter(Number.isFinite)),
      responses: Object.fromEntries([...counts].map(([key, n]) => [key, n / rows.length]))
    };
  }
  const repeats = Object.values(probes).filter(p => p.repeated);
  const noise = repeats.length ? mean(repeats.map(p => 1 - Math.max(...Object.values(p.responses)))) : null;
  return { noise, sampleCount: usable.length, inputMean: meanUsage('input'), outputMean: meanUsage('output'), probes };
}

function compareFingerprint(observed, reference) {
  const common = Object.keys(observed.probes).filter(id => reference?.probes?.[id]);
  const comparable = common.length;
  if (comparable < MIN_COMPARABLE) return { verdict: 'inconclusive', comparable };
  let drift = 0;
  let metered = 0;
  let tokenDelta = 0;
  for (const id of common) {
    const left = observed.probes[id];
    const right = reference.probes[id];
    // Total variation distance between output distributions for this probe.
    const keys = new Set([...Object.keys(left.responses), ...Object.keys(right.responses)]);
    for (const key of keys) drift += Math.abs((left.responses[key] || 0) - (right.responses[key] || 0)) / 2;
    if (left.input > 0 && right.input > 0) {
      metered++;
      tokenDelta += Math.abs(left.input - right.input) / Math.max(left.input, right.input);
    }
  }
  const responseDistance = drift / comparable;
  const tokenDistance = metered >= MIN_COMPARABLE ? tokenDelta / metered : null;
  // Exploratory drift thresholds, never a probability of model identity.
  const noisy = (observed.noise || 0) > 0.1 || (reference.noise || 0) > 0.1;
  const verdict = tokenDistance >= 0.3 ? 'anomaly'
    : noisy ? 'inconclusive'
    : responseDistance >= 0.75 ? 'anomaly'
    : responseDistance <= 0.25 && tokenDistance !== null && tokenDistance <= 0.1 ? 'match' : 'inconclusive';
  return { verdict, comparable, responseDistance, tokenDistance };
}

module.exports = {
  MODEL_EVIDENCE_VERSION,
  MIN_COMPARABLE,
  PROBES,
  chooseProbes,
  compareFingerprint,
  fingerprintFeatures,
  normalizeBaseUrl,
  normalizeCallEvidence,
  stableResponseHash
};
