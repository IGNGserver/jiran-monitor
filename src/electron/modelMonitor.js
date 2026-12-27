'use strict';

// Device-local model records and on-demand membership checks.
//
// Active paid endpoint probes were retired: this service only indexes local
// session metadata for trace/aliases and reads legacy fingerprint history
// read-only. It makes no network/provider requests and keeps no paid job state.
// Hub Model Fingerprint profiles own any active check that may incur charges.

const fs = require('node:fs');
const { writePrivateJsonAtomic } = require('../shared/credentialStore');
const { loadCallEvidence } = require('./callEvidence');
const { createMemberChecks, histories, membershipLimits } = require('./memberChecks');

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

// Scope each group to an opaque number for this snapshot. Raw session IDs,
// per-call test codes and marks, account keys and legacy runs stay in main.
function membershipRows(rows, aliases) {
  const groups = new Map();
  return rows.map(row => {
    const { client, at, exchange, clientModel, declaredModel, observedModel, metadataMatch, label, effort } = row;
    const key = JSON.stringify([client, row.sessionId, row.group ?? exchange]);
    if ((row.group || exchange) && !groups.has(key)) groups.set(key, groups.size + 1);
    const alias = metadataMatch === false && aliases.has(JSON.stringify([client, row.provider, declaredModel, observedModel]));
    return { client, at, exchange, group: groups.get(key), clientModel, declaredModel, observedModel,
      metadataMatch, label, effort, alias };
  });
}

function createModelMonitor({ file, home, store, device, read = loadCallEvidence, now = Date.now,
  scan = (options, signal) => loadCallEvidence({ antigravity: options }, signal) }) {
  let prefs;
  let cache = new Map();
  let records = [];
  let partial = false;
  let revision = 0;
  let active = false;
  let membershipOnly = false;
  let lastLimits;
  let scanning;
  let controller;
  let timer;
  let lastPrune = 0;
  let agy = new Map();
  let agyRecords = [];
  let agyPartial = false;
  let lastScan = 0;
  let inFlight;
  const history = () => histories(settings().members, Math.max(settings().after, now() - settings().days * DAY), now());
  const members = createMemberChecks({
    device, now, records: () => records.concat(agyRecords), get: history,
    save: members => save({ members }), changed: () => { revision++; }
  });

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
    members.reset();
    agy.clear();
    agyRecords = [];
    lastScan = 0;
    lastLimits = undefined;
    inFlight = null;
    agyPartial = false;
    records = [];
    partial = false;
    revision++;
  }

  function schedule(ms) {
    clearTimeout(timer);
    if (active && !membershipOnly) timer = setTimeout(() => void tick().catch(() => { partial = true; revision++; }), ms);
  }

  function start(enabled, { membershipOnly: scoped = false } = {}) {
    if (enabled && active && membershipOnly === scoped) return;
    if (membershipOnly !== scoped) lastPrune = 0;
    membershipOnly = scoped;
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
        if (!membershipOnly) store.prune(since);
        if (settings().members) {
          const members = history();
          if (Object.keys(members).some(k => members[k].history.length !== settings().members[k]?.history?.length)) save({ members });
        }
        lastPrune = now();
        revision++;
      }
      if (!enabled) return;
      const source = device();
      if (!source) return;
      const all = candidates(source, since).filter(row => !membershipOnly || row.client === 'codex' || row.client === 'claude');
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

  // Antigravity's transcript index is independent of the usage collector.
  // Read it on a workspace with membership checks or on refresh, never on a
  // stats frame. Bounded worker batches can resume on the next poll.
  async function inspect(previous, force = false) {
    if (!active || !settings().enabled) return snapshot(previous);
    if (inFlight) {
      // Each caller has its own revision, including a newly opened window.
      const signal = controller.signal;
      await inFlight;
      signal.throwIfAborted();
      return snapshot(previous);
    }
    if (!force && lastScan && now() - lastScan < 15000) return snapshot(previous);
    const signal = controller.signal;
    const since = Math.max(settings().after, now() - settings().days * DAY);
    const known = Object.fromEntries([...agy].map(([id, entry]) => [id, entry.stamp]));
    async function load() {
      const [result] = await Promise.all([scan({ home, since, known }, signal), force || membershipOnly ? tick() : null]);
      signal.throwIfAborted();
      const next = new Map();
      let dirty = false;
      for (const entry of result.entries) {
        const { sessionId, stamp } = entry;
        if (!entry.rows) {
          if (agy.has(sessionId)) next.set(sessionId, agy.get(sessionId));
          continue;
        }
        dirty = true;
        const rows = entry.rows.map((row, ordinal) => ({ ...row, ordinal, at: Date.parse(row.timestamp),
          client: 'antigravity', sessionId })).filter(row => row.at >= since && row.at <= now());
        next.set(sessionId, { stamp, rows, partial: entry.partial });
      }
      const all = [...next.values()].flatMap(entry => entry.rows).filter(row => row.at >= since)
        .sort((a, b) => b.at - a.at || b.ordinal - a.ordinal);
      const partial = result.partial || result.more || all.length > MAX_RECORDS || [...next.values()].some(entry => entry.partial);
      const visible = all.slice(0, MAX_RECORDS);
      const keep = new Set(visible);
      for (const entry of next.values()) entry.rows = entry.rows.filter(row => keep.has(row));
      if (dirty || !lastScan || agy.size !== next.size || partial !== agyPartial || visible.length !== agyRecords.length
          || force || members.hasPending()) revision++;
      agy = next;
      agyPartial = partial;
      agyRecords = visible;
      lastScan = result.more ? 0 : now();
      return snapshot(previous);
    }
    const request = load();
    inFlight = request;
    try { return await request; }
    finally { if (request === inFlight) inFlight = null; }
  }

  function snapshot(previous) {
    if (membershipOnly) {
      const { enabled, days, aliases } = settings();
      const available = active && enabled;
      const limits = membershipLimits(available ? device() : null);
      const stamp = JSON.stringify(limits);
      if (stamp !== lastLimits) { lastLimits = stamp; revision++; }
      if (previous === revision) return { revision };
      const known = new Set(aliases.map(pair => JSON.stringify(pair)));
      return { enabled, days, paused: !active, revision, partial, limits,
        memberChecks: available ? members.snapshot() : null,
        records: membershipRows(records, known),
        antigravity: { rows: membershipRows(agyRecords, known), partial: agyPartial, scanned: Boolean(lastScan || agyRecords.length) }
      };
    }
    if (previous === revision) return { revision };
    const { enabled, days, aliases } = settings();
    // `runs` is legacy read-only history; no new paid audit runs are created.
    // `jobs` stays an empty array for older renderers.
    return { enabled, days, aliases, partial, revision, records, runs: store.list(200), jobs: [],
      memberChecks: active && enabled ? members.snapshot() : null,
      antigravity: { rows: agyRecords, partial: agyPartial, scanned: Boolean(lastScan || agyRecords.length) }
    };
  }

  function change({ action, value } = {}) {
    if (membershipOnly && action !== 'enabled' && action !== 'member') {
      throw monitorError('Unsupported membership action', 'invalid_monitor_action');
    }
    const current = settings();
    if (action === 'enabled' && typeof value === 'boolean') {
      save({ enabled: value });
      reset();
    } else if (action === 'days' && [7, 30, 90].includes(value)) {
      save({ days: value, members: histories(settings().members, now() - value * DAY, now()) });
      store.prune(now() - value * DAY);
      reset();
    } else if (action === 'clear') {
      reset();
      save({ aliases: [], after: now() + 1, members: {} });
      store.prune(Infinity);
    } else if (action === 'alias' && Array.isArray(value) && value.length === 4
        && value.every(item => typeof item === 'string' && item.length <= 256) && value[2] && value[3]) {
      const key = JSON.stringify(value);
      const aliases = current.aliases.filter(item => JSON.stringify(item) !== key);
      if (aliases.length === current.aliases.length) aliases.push(value);
      save({ aliases: aliases.slice(-100) });
    } else if (action === 'member' && active && current.enabled && value) {
      members.command(value);
      return snapshot();
    } else if (action === 'authorize' || action === 'stop') {
      // Retired local paid probe actions. Reject without side effects.
      throw monitorError('Local active probes are retired', 'invalid_monitor_action');
    } else {
      throw monitorError('Invalid monitor action', 'invalid_monitor_action');
    }
    schedule(100);
    return snapshot();
  }

  // Fail closed during mode changes, including before the first start().
  // The scoped route must never return the local-mode trace document.
  function membership({ revision, refresh, action, value }) {
    if (!membershipOnly) throw monitorError('Membership view is inactive', 'not_supported');
    return action ? change({ action, value }) : inspect(revision, refresh);
  }

  return { start, snapshot, change, tick, inspect, membership };
}

module.exports = { createModelMonitor, candidates };
