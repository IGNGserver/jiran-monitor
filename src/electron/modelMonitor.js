'use strict';

const fs = require('node:fs');
const { writePrivateJsonAtomic } = require('../shared/credentialStore');
const { normalizeBaseUrl } = require('../shared/modelEvidence');
const { loadCallEvidence } = require('./callEvidence');
const { routeId } = require('./modelEvidenceStore');

const DAY = 86400000;
const SUPPORTED = new Set(['claude', 'codex', 'opencode']);
const MAX_RECORDS = 10000;
const MAX_SESSIONS = 500;

function candidates(device, since) {
  const found = new Map();
  for (const period of [device?.allTime, device?.month, device?.today]) {
    for (const row of Object.values(period?.sessions || {})) {
      const { client, sessionId, lastUsedAt, startedAt, totalTokens } = row;
      if (!SUPPORTED.has(client) || !sessionId || /[\\/]/.test(sessionId)) continue;
      const at = Date.parse(lastUsedAt || startedAt) || 0;
      if (at && at < since) continue;
      const key = client + ':' + sessionId;
      if (found.has(key) && found.get(key).at >= at) continue;
      found.set(key, { key, client, sessionId, at, stamp: [at, totalTokens].join(':') });
    }
  }
  return [...found.values()].sort((a, b) => b.at - a.at);
}

// This service is owned by the desktop local mode, independently of any
// window. Only allowlisted summaries leave it. Keys live in jobs until stop.
function createModelMonitor({ file, home, store, device, read = loadCallEvidence, now = Date.now }) {
  let prefs;
  let cache = new Map();
  let records = [];
  let partial = false;
  let revision = 0;
  let active = false;
  let scanning = false;
  let controller;
  let timer;
  let running;
  let lastPrune = 0;
  const jobs = new Map();

  function settings() {
    if (!prefs) {
      let saved = {};
      try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      prefs = { enabled: true, days: 30, aliases: [], budget: {}, after: 0, ...saved };
    }
    return prefs;
  }

  function save(patch) {
    const next = { ...settings(), ...patch };
    writePrivateJsonAtomic(file(), next);
    prefs = next;
    revision++;
  }

  function stopJobs() {
    running?.abort();
    jobs.clear();
    revision++;
  }

  function reset() {
    controller?.abort();
    controller = new AbortController();
    cache.clear();
    records = [];
    partial = false;
    revision++;
  }

  function schedule(ms) {
    clearTimeout(timer);
    if (active) timer = setTimeout(() => void tick().catch(() => { partial = true; revision++; }), ms);
  }

  function start(enabled) {
    if (enabled && active) return;
    active = enabled;
    reset();
    stopJobs();
    schedule(1500);
  }

  async function probe(job) {
    const time = now();
    const before = prefs.budget[job.route] || 0;
    if (running || (before && time - before < DAY) || job.failed || store.busy) return;
    if (!records.some(row => (row.declaredModel || row.observedModel) === job.model && row.at > before && row.at <= time)) return;
    // Reserve the entire group before sending, including aborted/failed runs.
    // Keep the activity watermark after cooldown. A different route's
    // reservation must never make old activity look new again.
    const budget = Object.fromEntries(Object.entries(prefs.budget).filter(([, at]) => time - at <= 91 * DAY));
    save({ budget: { ...budget, [job.route]: time } });
    const abort = running = new AbortController();
    job.busy = true;
    try {
      const result = await store.run(job, abort.signal, true);
      job.failed = !result.saved || result.audit.successfulCount !== result.probeCount;
    } catch { job.failed = true; }
    finally {
      running = null;
      job.busy = false;
      revision++;
    }
  }

  async function tick() {
    if (!active || scanning) return;
    scanning = true;
    let more = false;
    const signal = controller.signal;
    try {
      const { days, enabled, after } = settings();
      const since = Math.max(after, now() - days * DAY);
      if (now() - lastPrune >= DAY) {
        store.prune(since);
        lastPrune = now();
        revision++;
      }
      if (!enabled) return;
      const source = device();
      if (!source) return;
      const all = candidates(source, since);
      const sessions = all.slice(0, MAX_SESSIONS);
      const pending = sessions.filter(row => cache.get(row.key)?.stamp !== row.stamp);
      const batch = pending.slice(0, 24);
      more = pending.length > batch.length;
      const results = batch.length ? await read({ home, batch }, signal) : [];
      if (signal.aborted) return;
      const next = new Map(sessions.filter(row => cache.has(row.key)).map(row => [row.key, cache.get(row.key)]));
      batch.forEach(({ key, stamp, client, sessionId }, index) => {
        const rows = results[index].map((row, i) => ({
          ...row, at: Date.parse(row.timestamp), client, sessionId, ordinal: i
        })).filter(row => row.at >= since && row.at <= now());
        next.set(key, { stamp, rows });
      });
      const merged = [...next.values()].flatMap(entry => entry.rows).filter(row => row.at >= since)
        .sort((a, b) => b.at - a.at);
      const incomplete = more || all.length > MAX_SESSIONS || merged.length > MAX_RECORDS
        || [...next.values()].some(entry => entry.rows.length >= 2000 || !entry.rows.length);
      const visible = merged.slice(0, MAX_RECORDS);
      // Do not retain older session rows behind the presentation limit.
      if (merged.length > MAX_RECORDS) {
        const keep = new Set(visible);
        for (const entry of next.values()) entry.rows = entry.rows.filter(row => keep.has(row));
      }
      if (batch.length || visible.length !== records.length || incomplete !== partial) revision++;
      records = visible;
      cache = next;
      partial = incomplete;
      for (const job of jobs.values()) {
        if (signal.aborted) break;
        await probe(job);
      }
    } finally {
      scanning = false;
      schedule(more ? 400 : 15000);
    }
  }

  function snapshot(previous) {
    if (previous === revision) return { revision };
    const { enabled, days, aliases, budget } = settings();
    return { enabled, days, aliases, partial, revision, records, runs: store.list(200),
      jobs: [...jobs.values()].map(({ model, endpoint, route, probeCount, failed, busy }) =>
        ({ model, endpoint, route, probeCount, failed, busy, next: budget[route] ? budget[route] + DAY : null })) };
  }

  function change({ action, value }) {
    const current = settings();
    if (action === 'enabled' && typeof value === 'boolean') {
      save({ enabled: value });
      if (!value) stopJobs();
      reset();
    } else if (action === 'days' && [7, 30, 90].includes(value)) {
      save({ days: value });
      store.prune(now() - value * DAY);
      reset();
    } else if (action === 'clear') {
      stopJobs();
      reset();
      save({ aliases: [], after: now() + 1 });
      store.prune(Infinity);
    } else if (action === 'alias' && Array.isArray(value) && value.length === 4
        && value.every(item => typeof item === 'string' && item.length <= 256) && value[2] && value[3]) {
      const key = JSON.stringify(value);
      const aliases = current.aliases.filter(item => JSON.stringify(item) !== key);
      if (aliases.length === current.aliases.length) aliases.push(value);
      save({ aliases: aliases.slice(-100) });
    } else if (action === 'stop' && jobs.has(value)) {
      if (jobs.get(value).busy) running?.abort();
      jobs.delete(value);
      revision++;
    } else if (action === 'authorize' && current.enabled && active && value?.authorized === true) {
      const baseUrl = normalizeBaseUrl(value.baseUrl);
      const model = String(value.model || '').trim();
      const apiKey = String(value.apiKey || '').trim();
      const probeCount = Number(value.probeCount);
      if (!baseUrl || !model || model.length > 200 || (apiKey && (model.includes(apiKey) || baseUrl.includes(apiKey)))
        || ![8, 12, 24].includes(probeCount) || jobs.size >= 10) throw new Error('Invalid monitor');
      const route = routeId(baseUrl, model);
      if (jobs.has(route)) throw new Error('Already monitoring');
      jobs.set(route, { route, model, baseUrl, apiKey, probeCount, endpoint: new URL(baseUrl).host });
      revision++;
    } else throw new Error('Invalid monitor action');
    schedule(100);
    return snapshot();
  }

  async function manual(input, signal) {
    const result = await store.run(input, signal);
    revision++;
    return result;
  }

  return { start, snapshot, change, tick, manual };
}

module.exports = { createModelMonitor, candidates };
