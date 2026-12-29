'use strict';

// Local model records (desktop local mode).
//
// Active paid endpoint probes were retired: this service only indexes local
// session metadata for trace/aliases and reads legacy fingerprint history
// read-only. It makes no network/provider requests and keeps no paid job state.
// Hub Model Fingerprint profiles own any active check that may incur charges.

const fs = require('node:fs');
const { writePrivateJsonAtomic } = require('../shared/credentialStore');
const { loadCallEvidence } = require('./callEvidence');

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

function monitorError(message, code) {
  return Object.assign(new Error(message), { code });
}

// This service is owned by the desktop local mode, independently of any window.
// Only allowlisted summaries leave it; it never contacts a provider.
function createModelMonitor({ file, home, store, device, read = loadCallEvidence, now = Date.now }) {
  let prefs;
  let cache = new Map();
  let records = [];
  let partial = false;
  let revision = 0;
  let active = false;
  let scanning;
  let controller;
  let timer;
  let lastPrune = 0;

  function settings() {
    if (!prefs) {
      let saved = {};
      try { saved = JSON.parse(fs.readFileSync(file(), 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      // `budget` and legacy job fields may exist in older files; they are never
      // read for execution and are kept harmlessly for backward compatibility.
      prefs = { enabled: true, days: 30, aliases: [], after: 0, ...saved };
    }
    return prefs;
  }

  function save(patch) {
    const next = { ...settings(), ...patch };
    writePrivateJsonAtomic(file(), next);
    prefs = next;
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
    schedule(1500);
  }

  async function tick() {
    if (!active || scanning === controller.signal) return;
    let more = false;
    const signal = controller.signal;
    scanning = signal;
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
    } finally {
      if (scanning === signal) scanning = undefined;
      if (!signal.aborted) schedule(more ? 400 : 15000);
    }
  }

  function snapshot(previous) {
    if (previous === revision) return { revision };
    const { enabled, days, aliases } = settings();
    // `runs` is legacy read-only history; no new paid audit runs are created.
    // `jobs` stays an empty array for older renderers.
    return { enabled, days, aliases, partial, revision, records, runs: store.list(200), jobs: [] };
  }

  function change({ action, value } = {}) {
    const current = settings();
    if (action === 'enabled' && typeof value === 'boolean') {
      save({ enabled: value });
      reset();
    } else if (action === 'days' && [7, 30, 90].includes(value)) {
      save({ days: value });
      store.prune(now() - value * DAY);
      reset();
    } else if (action === 'clear') {
      reset();
      save({ aliases: [], after: now() + 1 });
      store.prune(Infinity);
    } else if (action === 'alias' && Array.isArray(value) && value.length === 4
        && value.every(item => typeof item === 'string' && item.length <= 256) && value[2] && value[3]) {
      const key = JSON.stringify(value);
      const aliases = current.aliases.filter(item => JSON.stringify(item) !== key);
      if (aliases.length === current.aliases.length) aliases.push(value);
      save({ aliases: aliases.slice(-100) });
    } else if (action === 'authorize' || action === 'stop') {
      // Retired local paid probe actions. Reject without side effects.
      throw monitorError('Local active probes are retired', 'invalid_monitor_action');
    } else {
      throw monitorError('Invalid monitor action', 'invalid_monitor_action');
    }
    schedule(100);
    return snapshot();
  }

  return { start, snapshot, change, tick };
}

module.exports = { createModelMonitor, candidates };
