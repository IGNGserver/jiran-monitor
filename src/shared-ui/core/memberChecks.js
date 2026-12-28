// Shared by Classic, Liquid Glass and WinUI. Keep client records, returned
// labels and a person's chosen expectation visibly distinct.
import { tr } from './viewContext.js';
import { localEvidence } from './modelTrace.js';
import { isMembershipPage } from './modelFingerprintActions.js';
import { limitCards } from './data.js';

export const MEMBER_CLIENTS = ['antigravity', 'codex', 'claude'];
const names = { antigravity: 'Antigravity', codex: 'Codex', claude: 'Claude Code' };
const efforts = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const routes = ['unknown', 'plan', 'api', 'credits'];
const label = (key, params) => tr('member.' + key, params);
const join = (...items) => items.filter(Boolean).join(' · ');
const effort = value => value === 'xhigh' ? 'Extra high' : value ? value[0].toUpperCase() + value.slice(1) : '';
const amount = number => String(Math.round(number * 1000) / 1000);
const marksTotal = a => a.reduce((sum, n) => sum + n, 0);
const nameOf = r => r.clientModel || r.observedModel || r.declaredModel || '';
const keyFor = row => JSON.stringify([row.sessionId, row.group ?? row.exchange]);
const cache = new WeakMap();

export function membershipEvidence(state) {
  if (state.desktopSettings?.hubMode === 'client') {
    return isMembershipPage(state) ? state.membershipMonitor : null;
  }
  return localEvidence(state);
}

export function memberIndex(monitor, client) {
  let stored = cache.get(monitor);
  if (!stored) { stored = new Map(); cache.set(monitor, stored); }
  if (stored.has(client)) return stored.get(client);
  const prefs = monitor.memberChecks[client];
  const aliases = new Set((monitor.aliases || []).map(pair => JSON.stringify(pair)));
  const calls = client === 'antigravity' ? monitor.antigravity.rows : monitor.records.filter(r => r.client === client);
  const models = new Set();
  const groups = new Map();
  const breakdown = new Map();
  const rows = calls.map(r => {
    const model = nameOf(r);
    const alias = r.metadataMatch === false && (r.alias === true || aliases.has(JSON.stringify([client, r.provider, r.declaredModel, r.observedModel])));
    const differ = Boolean((r.metadataMatch === false && !alias)
      || (model && prefs.model && model !== prefs.model && !(alias && r.declaredModel === prefs.model)));
    const effortDiffers = Boolean(prefs.effort && r.effort && prefs.effort !== r.effort);
    if (model) models.add(model);
    const source = r.clientModel ? 'recorded' : r.observedModel ? 'returned' : model ? 'requested' : 'missing';
    const bucket = JSON.stringify([model, r.effort || '', source]);
    if (!breakdown.has(bucket)) breakdown.set(bucket, { model, setting: r.effort, source, count: 0 });
    breakdown.get(bucket).count++;
    const key = keyFor(r);
    if (r.group || r.exchange) {
      if (!groups.has(key)) groups.set(key, new Set());
      if (model) groups.get(key).add(model);
    }
    return { r, model, key, differ, effortDiffers, alias, source };
  });
  const multi = new Set([...groups].filter(([, group]) => group.size > 1).map(([key]) => key));
  const result = { rows, multi, models: [...models], differences: rows.filter(r => r.differ || r.effortDiffers),
    multiple: rows.filter(row => multi.has(row.key)),
    breakdown: [...breakdown.values()].sort((a, b) => b.count - a.count) };
  stored.set(client, result);
  return result;
}

function comparisonKey(run) {
  if (run.mixed || !run.marks) return '';
  const model = run.recorded || run.model;
  const setting = run.recordedEffort || run.effort;
  if (!model || !setting) return '';
  return JSON.stringify([run.version, run.route, model, setting, run.source, run.manual, Boolean(run.recordedEffort)]);
}

export function compareChecks(history, index) {
  const run = history[index];
  const key = comparisonKey(run);
  const first = key && history.slice(index + 1).findLast(row => comparisonKey(row) === key);
  if (!first) return null;
  return { at: first.at, delta: marksTotal(run.marks) - marksTotal(first.marks),
    changed: run.marks.flatMap((mark, i) => first.marks[i] === mark ? [] : [i + 1]) };
}

function quotaText(entry) {
  const type = entry.kind === 'manual' ? label('manual') : entry.kind === 'other' ? label('quota')
    : tr('limits.window.' + entry.kind);
  const delta = amount(entry.before - entry.after);
  return type + ' ' + amount(entry.before) + '% → ' + amount(entry.after) + '% (' + (delta === '0' ? '' : '−') + delta + ' pp)';
}

function subjects(marks) {
  return ['code', 'logic', 'math'].map((key, index) => ({
    title: label(key), value: (marks[index * 2] + marks[index * 2 + 1]) + '/2'
  }));
}

function outcome(total, mixed, comparison) {
  if (mixed) return label('mixedScore');
  if (!comparison) return label(total === 6 ? 'perfect' : 'retryScore');
  if (comparison.delta === 0) return label('sameScore');
  return label(comparison.delta < 0 ? 'fewer' : 'moreCorrect', { n: Math.abs(comparison.delta) });
}

function checkResult(run, { client, date, locale, comparison, preview = false }) {
  const total = marksTotal(run.marks);
  const missed = run.marks.flatMap((mark, i) => mark ? [] : [i + 1]);
  const separator = /^(zh|ja)/.test(locale) ? '、' : ', ';
  const baseline = comparison ? label('firstScore', { time: date(comparison.at), score: total - comparison.delta })
    : preview || run.mixed ? '' : label('noComparison');
  return {
    score: total + '/6',
    title: outcome(total, run.mixed, comparison),
    context: join(label(preview ? 'notSaved' : 'latestCheck'), names[client],
      !run.mixed && (preview ? run.model : run.recorded), !run.mixed && effort(preview ? run.effort : run.recordedEffort), date(run.at),
      run.manual ? label('pasted') : run.source && label(run.source)),
    detail: [missed.length && label('missed', { tasks: missed.join(separator) }), baseline, label('testLimit')].filter(Boolean).join(' '),
    subjects: subjects(run.marks),
    tone: run.mixed || comparison?.delta < 0 ? 'warn' : total === 6 ? 'ok' : 'neutral'
  };
}

function historyRow(history, index, date) {
  const run = history[index];
  const comparison = compareChecks(history, index);
  const badge = run.source && run.source !== 'manual' ? label(run.source) : '';
  const billing = label(run.route === 'unknown' ? 'unknownBilling' : run.route);
  const breakdown = run.marks && subjects(run.marks).map(({ title, value }) => title + ' ' + value).join(' · ');
  const delta = comparison && (comparison.delta > 0 ? '+' : '') + comparison.delta;
  const note = comparison && join(label('delta', { time: date(comparison.at), delta }),
    comparison.changed.length && label('changed', { tasks: comparison.changed.join(', ') }));
  return {
    title: join(date(run.at), run.recorded || run.model, effort(run.recordedEffort || run.effort), billing),
    value: run.marks ? marksTotal(run.marks) + '/6' : label('quota'),
    verdict: run.marks ? outcome(marksTotal(run.marks), run.mixed, comparison) : undefined,
    sub: join(run.marks && badge, breakdown, note,
      run.marks && run.manual && label('pasted'), run.quota.map(quotaText).join(' · ')),
    warn: run.mixed || comparison?.delta < 0
  };
}

function callRow({ r, key, model, differ, effortDiffers, alias, source }, index, date) {
  const pair = r.declaredModel && r.observedModel ? r.declaredModel + ' → ' + r.observedModel : model;
  const multi = index.multi.has(key);
  return {
    title: join(date(r.at), r.exchange && label('question', { n: r.exchange })),
    value: join(pair || '—', effort(r.effort) || '—'),
    sub: join(label(source), alias && tr('evidence.alias'), multi && label('multi'), differ && label('modelDiff'),
      effortDiffers && label('effortDiff'), r.label && r.label !== model && r.label),
    warn: differ || effortDiffers
  };
}

// This small presentation vocabulary is projected into host-native controls
// in WinUI. It never includes a session ID, question, raw reply or account key.
export function memberCards(state) {
  const monitor = membershipEvidence(state);
  const connected = state.desktopSettings?.hubMode === 'client';
  const button = (action, primary = false) => ({ title: label(action), action, primary });
  if (isMembershipPage(state)) {
    if (state.desktopSettings.collectionPaused || monitor?.paused) return [{ title: label('title'), note: label('resume') }];
    if (!monitor) return [{ title: label('title'), note: state.membershipFailed ? label('error') : label('scanning'),
      buttons: state.membershipFailed ? [button('refresh')] : [] }];
    if (monitor.enabled === false) return [{ title: label('title'), note: label('disabled'), buttons: [button('enable', true)] }];
  }
  if (!monitor) return [];
  if (!monitor.memberChecks) return [{ title: label('title'), note: label('paused') }];
  const client = MEMBER_CLIENTS.includes(state.memberClient) ? state.memberClient : 'antigravity';
  const prefs = monitor.memberChecks[client];
  const trial = prefs.pending;
  const dateFormat = new Intl.DateTimeFormat(state.locale || 'en', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const date = at => dateFormat.format(new Date(at));
  const index = memberIndex(monitor, client);
  const latest = index.rows[0];
  const choice = (id, selected, options) => ({ id, title: label(id), selected, items: options.map(([value, title]) => ({ value, title })) });
  const fields = [choice('client', client, MEMBER_CLIENTS.map(id => [id, names[id]]))];
  if (!trial) {
    fields.push(choice('model', prefs.model || '__none', [['__none', label('noTarget')],
      ...[...new Set([prefs.model, ...index.models.slice(0, 24)].filter(Boolean))].map(id => [id, id]),
      ['__custom', label('custom')]]));
    fields.push(choice('effort', prefs.effort || '__none', [['__none', label('noTarget')], ...efforts.map(id => [id, effort(id)])]));
    fields.push(choice('route', prefs.route, routes.map(id => [id, label(id)])));
  }
  const partial = client === 'antigravity' ? monitor.antigravity.partial : monitor.partial;
  const canRead = client !== 'antigravity' || monitor.antigravity.scanned;
  const summary = {
    title: label('title'), note: join(label(connected ? 'deviceOnly' : 'scope', { days: monitor.days }), partial && label('partial')),
    settings: fields, buttons: [button('refresh')], metrics: [
      [label('lastModel'), latest?.model || '—'], [label('lastEffort'), effort(latest?.r.effort) || '—'],
      [label('calls'), String(index.rows.length)], [label('multi'), String(index.multi.size)]
    ],
    hint: join(latest ? date(latest.r.at) : canRead ? label('empty') : label('scanning'),
      index.differences.length && label('review', { n: index.differences.length }), label('limits'))
  };
  const quotaRows = limitCards(connected ? monitor : state.stats, state.locale).filter(card => card.provider === client).flatMap((card, i) =>
    card.windows.filter(w => w.showMeter && w.remaining != null && !w.metric).map(w => ({
      title: join('#' + (i + 1), card.plan, w.label),
      value: amount(w.remaining) + '%', sub: join(card.stale || card.status !== 'ok' ? tr('limits.stale') : '',
        Number.isFinite(Date.parse(card.updatedAt)) && date(Date.parse(card.updatedAt)))
    }))).slice(0, 8);
  const measure = { title: label('test'), note: label('guide'), buttons: [], rows: [] };
  if (trial) {
    measure.note = join(names[client], prefs.model, effort(prefs.effort), label(prefs.route === 'unknown' ? 'unknownBilling' : prefs.route),
      date(trial.at), trial.quotaOnly ? label('quota') : 'JIRAN-V1-' + trial.id, label('pending'));
    if (trial.before !== null) measure.rows.push({ title: label('before'), value: amount(trial.before) + '%' });
    for (const entry of trial.readings) measure.rows.push({ title: label('quota'), value: quotaText(entry) });
    if (!trial.quotaOnly) {
      if (trial.marks && !trial.ambiguous) {
        measure.result = checkResult(trial, { client, date, locale: state.locale, preview: true });
        measure.note = join(label('found'), 'JIRAN-V1-' + trial.id);
      } else {
        measure.rows.push({ title: trial.ambiguous ? label('ambiguous') : label('waiting'),
          value: join(trial.model, effort(trial.effort), trial.mixed && label('multi')),
          sub: trial.ambiguous ? '' : label('pasteHint'), warn: trial.mixed || trial.ambiguous });
      }
      measure.buttons.push(button('copy'));
    }
    if (!trial.ambiguous) measure.buttons.push(button(trial.quotaOnly || trial.marks ? 'save' : 'paste', true));
    measure.buttons.push(button('cancel'));
  } else {
    // An unanswered exercise must never show a previous score as its own.
    const scored = prefs.history.findIndex(run => run.marks);
    if (scored >= 0) summary.result = checkResult(prefs.history[scored], {
      client, date, locale: state.locale, comparison: compareChecks(prefs.history, scored)
    });
    measure.buttons.push(button('begin', true), button('withQuota'), button('quota'));
  }
  const quota = { title: label('meter'), note: join(label(client + 'Guide'),
    label(connected && !quotaRows.length ? 'noReading' : 'meterHint')), rows: quotaRows };
  const filter = state.memberFilter || 'all';
  const list = filter === 'breakdown' ? index.breakdown : filter === 'mixed' ? index.multiple
    : filter === 'different' ? index.differences : index.rows;
  const limit = state.memberLimit || 6;
  const calls = { title: label('log'), note: label('logHint'),
    settings: [choice('filter', filter, ['all', 'breakdown', 'different', 'mixed'].map(id => [id, label(id)]))],
    rows: list.slice(0, limit).map(row => filter === 'breakdown' ? {
      title: join(row.model || '—', effort(row.setting) || '—'), value: label('calls') + ' ' + row.count,
      sub: label(row.source)
    } : callRow(row, index, date)),
    hint: list.length ? '' : label('noMatch'), buttons: list.length > limit ? [button('more')] : [] };
  const history = { title: label('history'), note: label('historyHint'),
    rows: prefs.history.slice(0, state.memberHistoryLimit || 6).map((_, i) => historyRow(prefs.history, i, date)),
    hint: prefs.history.length ? '' : label('noHistory'),
    buttons: [...(prefs.history.length > (state.memberHistoryLimit || 6) ? [button('older')] : []), button('forget')] };
  return [summary, measure, quota, calls, history];
}
