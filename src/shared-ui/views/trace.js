import { tr, escapeHtml as esc, appState } from '../core/viewContext.js';
import { clientLabel } from '../core/data.js';
import { localEvidence, summarize } from '../core/modelTrace.js';

const label = (name, args) => tr('evidence.' + name, args);
const date = value => new Date(value).toLocaleString(appState().locale);
const pct = n => Number.isFinite(n) ? Math.round(100 * n) + '%' : '—';
const join = (...values) => values.filter(Boolean).join(' · ');
const button = (action, text, value) => `<fluent-button appearance="transparent" type="button" data-trace="${action}" data-value="${esc(JSON.stringify(value ?? null))}">${esc(text)}</fluent-button>`;

export function traceStatus(summary, quiet = false) {
  if ((!summary?.rows.length && !summary?.confirmed) || (quiet && !summary.attention)) return '';
  return (summary.attention ? '◇ ' : '') + join(label(summary.status), summary.differences.length);
}

export function traceBadge(summary, quiet) {
  const text = traceStatus(summary, quiet);
  return text ? `<span class="trace-status${summary.differences.length ? ' trace-warning' : ''}">${esc(text)}</span>` : '';
}

export function coverage(summary) {
  return join(label('scope', { total: summary.rows.length, pairs: summary.compared, n: summary.differences.length,
    sessions: summary.affected }), appState().trace?.partial && label('partial'),
  tr('trends.range.days', { count: appState().trace?.days }));
}

export function recordText(row) {
  const title = row.probe ? join(row.model, label('confirmed')) : join('#' + row.exchange,
    (row.declaredModel || '—') + ' → ' + (row.observedModel || '—'),
    row.alias && label('alias'), row.changed && label('changed'));
  const note = row.probe ? join(row.endpoint, row.route?.slice(0, 8)) : join(clientLabel(row.client), row.provider || label('unknown'),
    row.effort, row.changed && row.prior, row.systemFingerprint, row.requestId && 'request_id ' + row.requestId,
    row.clientRequestId && 'client_request_id ' + row.clientRequestId);
  return { title, note, time: date(row.at) };
}

export function routeText(row) {
  const route = join(row.endpoint, row.route?.slice(0, 8), row.model);
  if (!row.createdAt) return join(route, label(row.failed ? 'failed' : row.busy ? 'running' : 'waiting'),
    row.next && date(row.next), label('count') + ' ' + row.probeCount);
  return join(route, date(row.createdAt), label(row.confirmed ? 'confirmed' :
    row.automatic && row.usable && !row.referenceId ? 'baseline' : row.verdict),
  row.names?.join(', '), row.comparable && label('distance', { answers: pct(row.responseDistance), tokens: pct(row.tokenDistance) }),
  row.noise != null && label('noise') + ' ' + pct(row.noise));
}

export function groups(summary) {
  const sources = new Map();
  for (const row of summary.rows) {
    const name = join(clientLabel(row.client), row.provider || label('unknown'));
    if (!sources.has(name)) sources.set(name, []);
    sources.get(name).push(row);
  }
  return [...sources].map(([title, rows]) => ({ title, note: coverage(summarize(rows)) }));
}

function callRow(row, inSession) {
  const { title, note, time } = recordText(row);
  const target = !inSession && row.sessionKey ? button('jump', tr('analysis.openSession'), [row.sessionKey, row.at, row.ordinal, row.model]) : '';
  const alias = row.metadataMatch === false ? button('alias', label(row.alias ? 'undo' : 'mark'), row.aliasKey) : '';
  const id = JSON.stringify([row.client, row.sessionId, row.at, row.ordinal, row.route]);
  const selected = inSession && appState().traceTarget?.[1] === row.at && appState().traceTarget?.[2] === row.ordinal;
  return `<details class="trace-record" data-trace-day="${row.day}" data-row-key="${esc(id)}"${selected ? ' open' : ''}>
    <summary>${esc(join(time, title))}${row.different ? traceBadge(summarize([row])) : ''}</summary>
    <div class="row-sub">${esc(note)}</div>${target}${alias}</details>`;
}

function calls(rows, inSession = false) {
  const limit = appState().traceLimit || 30;
  return `<div class="trace-records">${rows.slice(0, limit).map(row => callRow(row, inSession)).join('')}
    ${rows.length > limit ? button('more', label('more')) : ''}</div>`;
}

export function traceTimeline(events) {
  if (!events?.length) return '';
  const day = appState().traceDay;
  const ordered = day ? [...events].sort((a, b) => Number(b.day === day) - Number(a.day === day)) : events;
  return `<details class="trace-timeline" data-row-key="trace-timeline"><summary>◇ ${esc(label('timeline'))} · ${events.length}</summary>${calls(ordered)}</details>`;
}

export function traceFilter() {
  if (!appState().trace) return '';
  return `<fluent-button appearance="${appState().traceOnly ? 'primary' : 'transparent'}" aria-pressed="${Boolean(appState().traceOnly)}" data-trace="only">${esc(label('only'))}</fluent-button>`;
}

export function firstDifference(summary) {
  const first = summary.differences.at(-1);
  return first ? label('first', { time: date(first.at) }) : '';
}

export function prioritizedCalls(rows) {
  const rank = row => row.different ? 2 : row.changed ? 1 : 0;
  return [...rows].sort((a, b) => rank(b) - rank(a));
}

export function traceDetail(summary, inSession = false) {
  if (!summary?.rows.length) return '';
  const rows = inSession ? summary.rows : prioritizedCalls(summary.rows);
  const first = !inSession && firstDifference(summary);
  return `<div class="trace-detail">${first ? `<strong>${esc(first)}</strong>` : ''}<div class="row-sub">${esc(coverage(summary))}</div>
    ${!inSession ? groups(summary).map(g => `<div class="trace-source"><strong>${esc(g.title)}</strong><span class="row-sub">${esc(g.note)}</span></div>`).join('') : ''}
    <div class="row-sub">${esc(label('privacy'))}</div>
    ${inSession ? calls(rows, true) : `<details data-row-key="trace-calls"${summary.attention ? ' open' : ''}><summary>${esc(label('inspectModel'))}</summary>${calls(rows)}</details>`}</div>`;
}

export function sessionTrace(raw) {
  const rows = appState().trace?.session(raw);
  if (!rows) return '';
  const focus = appState().traceTarget;
  const summary = summarize(rows);
  if (focus) {
    const idx = rows.findIndex(row => row.at === focus[1] && row.ordinal === focus[2]);
    if (idx >= 0) rows.unshift(...rows.splice(idx, 1));
  }
  return (focus?.[3] ? button('return', label('back'), focus[3]) : '') + traceDetail(summary, true);
}

export function monitorTools(model = '') {
  const data = localEvidence(appState());
  if (!data) return '';
  const relevant = row => !model || row.model === model;
  const runs = data.runs.filter(relevant);
  return `<div class="trace-controls" data-evidence-model="${esc(model)}">
    ${data.jobs.filter(relevant).map(job => `<div>${esc(routeText(job))} ${button('stop', label('stop'), job.route)}</div>`).join('')}
    <div class="page-commands">
      ${data.enabled ? `<fluent-button appearance="transparent" type="button" data-evidence-open="auto">${esc(label('auto'))}</fluent-button>` : ''}
      <fluent-button appearance="transparent" type="button" data-evidence-open="manual">${esc(label('start'))}</fluent-button>
      ${!model ? button('clear', label('clear')) : ''}
    </div>
    <div data-evidence-editor aria-live="polite"></div>
    ${runs.length ? `<details data-row-key="trace-runs"><summary>${esc(label('history'))} · ${runs.length}</summary>
      <div class="model-evidence-list" tabindex="0">${runs.map(run => `<div>${esc(routeText(run))}</div>`).join('')}</div></details>` : ''}
    ${!model ? data.aliases.map(alias => `<div>${esc(join(...alias))}${button('alias', label('undo'), alias)}</div>`).join('') : ''}
  </div>`;
}
