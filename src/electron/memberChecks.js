'use strict';

const { randomBytes } = require('node:crypto');
const { VERSION, challenge, grade } = require('../shared/memberChallenge');

const CLIENTS = ['antigravity', 'codex', 'claude'];
const EFFORT = ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const ROUTE = ['unknown', 'plan', 'api', 'credits'];
const HOUR = 3600000;
const MAX_CHECKS = 60;
const SOURCES = ['requested', 'returned', 'recorded', 'manual'];
const WINDOWS = ['session', 'weekly', 'monthly', 'other', 'manual'];

function expect(valid, code = 'invalid_member_check') {
  if (!valid) throw Object.assign(new Error(code), { code });
}

function modelName(name) {
  return typeof name === 'string' && /^[a-z0-9][a-z0-9:._/()+ -]{0,95}$/i.test(name)
    && !/(?:@|:\/\/|(?:^|\s)(?:sk-|gh[pousr]_|eyJ|AIza|Bearer )|[a-z0-9]{25})/i.test(name) ? name : '';
}

function percent(value) {
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

// Percentage cards in a connected window must never fall back to fleet
// limits. Keep account identities, balances and unrelated providers out.
function membershipLimits(device) {
  const providers = device?.limits?.providers;
  if (!Array.isArray(providers)) return { providers: [] };
  return { providers: providers.filter(p => CLIENTS.includes(p?.provider)).map(p => ({
    provider: p.provider, plan: p.planLabel || p.plan || p.planType, status: p.status, stale: p.stale, updatedAt: p.updatedAt,
    reporting: p.reporting && { staleAt: p.reporting.staleAt, expiresAt: p.reporting.expiresAt },
    windows: (Array.isArray(p.windows) ? p.windows : [])
      .filter(w => w && !w.metric && w.showMeter !== false && (percent(w.remainingPercent) || percent(w.usedPercent)))
      .map(({ label, kind, usedPercent, remainingPercent }) => ({ label, kind, usedPercent, remainingPercent }))
  })) };
}

// Keep account identity in memory only. A missing identity is not a match.
// Only compare two independent readings of the same unexpired reset window.
function meters(device, client, now) {
  const values = [];
  const providers = device?.limits?.providers;
  if (!Array.isArray(providers)) return values;
  // The transcript has no trustworthy account identifier to join against.
  // With multiple accounts, leave the comparison to the user.
  const accounts = providers.filter(p => p?.provider === client);
  if (accounts.length !== 1) return values;
  const [p] = accounts;
  const updated = Date.parse(p.updatedAt);
  if (p.status !== 'ok' || p.stale || !p.accountKey || !Array.isArray(p.windows)
      || !(updated <= now && updated >= now - HOUR)
      || (p.reporting && !(Date.parse(p.reporting.expiresAt) > now))) return values;
  for (const w of p.windows) {
    const reset = Date.parse(w?.resetsAt);
    const remaining = w?.remainingPercent ?? (percent(w?.usedPercent) ? 100 - w.usedPercent : null);
    if (!(reset > now) || w.showMeter === false || w.metric === 'credits' || !percent(remaining)) continue;
    const key = JSON.stringify([p.accountKey, w.kind, w.label, w.windowMinutes, reset]);
    values.push({ key, kind: w.kind, updated, remaining });
  }
  return values.filter(v => values.filter(other => other.key === v.key).length === 1);
}

function reading(before, after, started) {
  const output = [];
  for (const first of before) {
    const last = after.find(v => v.key === first.key);
    if (!last || last.updated <= first.updated || last.updated < started || last.remaining > first.remaining) continue;
    output.push({ kind: ['session', 'weekly', 'monthly'].includes(first.kind) ? first.kind : 'other',
      before: first.remaining, after: last.remaining });
  }
  return output;
}

function config(raw) {
  return {
    model: modelName(raw?.model),
    effort: EFFORT.includes(raw?.effort) ? raw.effort : '',
    route: ROUTE.includes(raw?.route) ? raw.route : 'unknown'
  };
}

// Treat old or damaged preference files like untrusted input. Rebuild
// only the fields that the local results view can consume.
function summary(row) {
  if (!row || row.version !== VERSION || !Number.isSafeInteger(row.at) || !Array.isArray(row.quota)) return null;
  const quota = row.quota.filter(q => q && WINDOWS.includes(q.kind)
    && percent(q.before) && percent(q.after) && q.after <= q.before)
    .slice(0, 8).map(({ kind, before, after }) => ({ kind, before, after }));
  const marks = row.marks;
  if (marks === null ? !quota.length : !Array.isArray(marks) || marks.length !== 6
      || !marks.every(mark => mark === 1 || mark === 0)) return null;
  return {
    version: VERSION, ...config(row), at: row.at, marks, quota,
    recorded: modelName(row.recorded), recordedEffort: EFFORT.includes(row.recordedEffort) ? row.recordedEffort : '',
    source: SOURCES.includes(row.source) ? row.source : 'manual', manual: row.manual === true, mixed: row.mixed === true
  };
}

function histories(data, since, now) {
  const result = {};
  for (const client of CLIENTS) {
    const past = data?.[client]?.history;
    const history = Array.isArray(past) ? past.slice(0, MAX_CHECKS)
      .map(summary).filter(r => r && r.at >= since && r.at <= now) : [];
    result[client] = { ...config(data?.[client]), history };
  }
  return result;
}

function observed(trial, records) {
  const rows = records.filter(row => row.client === trial.client && row.trial === trial.id && row.at >= trial.at - 1000);
  const names = new Set(rows.map(row => modelName(row.observedModel || row.clientModel || row.declaredModel)).filter(Boolean));
  const source = rows.some(r => r.clientModel) ? 'recorded' : rows.some(r => r.observedModel) ? 'returned'
    : rows.some(r => r.declaredModel) ? 'requested' : 'manual';
  const efforts = new Set(rows.map(row => row.effort).filter(v => EFFORT.includes(v) && v));
  const scored = rows.filter(row => row.marks);
  const distinct = new Set(scored.map(row => row.marks.join('')));
  const ambiguous = new Set(rows.map(row => JSON.stringify([row.sessionId, row.exchange ?? row.group]))).size > 1
    || distinct.size > 1;
  return {
    source, model: names.size === 1 ? [...names][0] : '',
    effort: efforts.size === 1 ? [...efforts][0] : '',
    mixed: names.size > 1 || efforts.size > 1, ambiguous,
    count: rows.length, marks: ambiguous ? null : scored.at(-1)?.marks || null
  };
}

// The pending copy/paste exercise is in memory. Reading a status or copying a
// prompt never sends it. Only explicit confirmation stores aggregate results.
function createMemberChecks({ device, now, records, get, save, changed }) {
  const pending = new Map();

  function snapshot() {
    const data = get();
    for (const [client, trial] of pending) {
      if (now() - trial.at >= HOUR || now() < trial.at) { pending.delete(client); continue; }
      data[client].pending = {
        id: trial.id, at: trial.at, quotaOnly: trial.quotaOnly, before: trial.before, ...observed(trial, records()),
        readings: reading(trial.meters, meters(device(), client, now()), trial.at),
        prompt: trial.quotaOnly ? '' : challenge(trial.id)
      };
    }
    return data;
  }

  function command({ client, op, value, id } = {}) {
    expect(CLIENTS.includes(client));
    const data = get();
    const prefs = data[client];
    const trial = pending.get(client);
    const at = now();
    if (op === 'forget') {
      save({ ...data, [client]: config() });
      pending.delete(client);
      return;
    }
    if (op === 'cancel') {
      expect(trial && trial.id === id);
      pending.delete(client);
      changed();
      return;
    }
    if (op === 'save') {
      expect(trial && trial.id === id && at >= trial.at && at - trial.at < HOUR, 'expired_member_check');
      const info = observed(trial, records());
      const manual = typeof value?.reply === 'string' && value.reply !== '';
      expect(!info.ambiguous, 'ambiguous_member_check');
      expect(!trial.quotaOnly || !manual, 'invalid_member_answer');
      const marks = trial.quotaOnly ? null : manual ? grade(value.reply, id) : info.marks;
      expect(trial.quotaOnly || marks, 'invalid_member_answer');
      expect(!manual || !info.marks || info.marks.join('') === marks.join(''), 'ambiguous_member_check');
      let quota;
      if (trial.before !== null) {
        expect(percent(value?.after) && value.after <= trial.before, 'invalid_member_quota');
        quota = [{ kind: 'manual', before: trial.before, after: value.after }];
      } else quota = reading(trial.meters, meters(device(), client, at), trial.at);
      expect(!trial.quotaOnly || quota.length, 'invalid_member_quota');
      const result = { version: VERSION, ...config(prefs), at, marks, manual,
        recorded: info.model, recordedEffort: info.effort, source: info.source, mixed: info.mixed, quota: quota.slice(0, 8) };
      prefs.history = [result, ...prefs.history].slice(0, MAX_CHECKS);
      save(data);
      pending.delete(client);
      return;
    }
    expect(!trial || at - trial.at >= HOUR, 'pending_member_check');
    if (op === 'begin' || op === 'quota') {
      expect(value === null || percent(value), 'invalid_member_quota');
      const before = meters(device(), client, at);
      expect(op !== 'quota' || value !== null || before.length, 'invalid_member_quota');
      pending.set(client, { id: randomBytes(5).toString('hex').toUpperCase(), at, client,
        quotaOnly: op === 'quota', before: value, meters: before });
      changed();
      return;
    }
    expect((op === 'model' && (value === '' || modelName(value)))
      || (op === 'effort' && EFFORT.includes(value)) || (op === 'route' && ROUTE.includes(value)));
    prefs[op] = value;
    save(data);
  }
  return { snapshot, command, hasPending: () => pending.size > 0, reset: () => pending.clear() };
}

module.exports = { createMemberChecks, histories, meters, reading, membershipLimits };
