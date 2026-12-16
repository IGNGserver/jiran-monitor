import { tr } from '../../../../shared-ui/core/viewContext.js';
import { localEvidence } from '../../../../shared-ui/core/modelTrace.js';
import { coverage, firstDifference, groups, prioritizedCalls, routeText, recordText, traceStatus } from '../../../../shared-ui/views/trace.js';

export function traceRows(state, page, bind, rows, kind = 'model') {
  const session = kind === 'session';
  const count = state.traceLimit || 30;
  const buttons = [];
  if (rows.length > count) buttons.push({ title: tr('evidence.more'), key: bind('trace', ['more']) });
  if (session && state.traceTarget?.[3]) buttons.push({ title: tr('evidence.back'), key: bind('trace', ['return', state.traceTarget[3]]) });
  if (!rows.length && !buttons.length) return;
  const selected = row => session && state.traceTarget?.[1] === row.at && state.traceTarget[2] === row.ordinal;
  const ranked = session ? [...rows].sort((a, b) => Number(selected(b)) - Number(selected(a))) : rows;
  page.cards.push({ title: tr(kind === 'events' ? 'evidence.timeline' : 'evidence.inspectModel'), buttons, rows: ranked.slice(0, count).map(row => {
    const { title, note, time } = recordText(row);
    const menu = row.metadataMatch === false ? [{ title: tr(row.alias ? 'evidence.undo' : 'evidence.mark'),
      key: bind('trace', ['alias', row.aliasKey]) }] : undefined;
    return { title: [row.different && '◇', time, title].filter(Boolean).join(' · '), note, menu,
      more: tr('actions.more'), selected: Boolean(selected(row)),
      key: !session && row.sessionKey ? bind('trace', ['jump', [row.sessionKey, row.at, row.ordinal, row.model]]) : undefined };
  }) });
}

export function traceModel(state, page, bind, name) {
  const summary = state.trace?.models.get(name);
  if (summary) {
    page.detail.note = [page.detail.note, traceStatus(summary), firstDifference(summary), coverage(summary), tr('evidence.privacy')].filter(Boolean).join(' · ');
    page.detail.rows.push(...groups(summary));
    traceRows(state, page, bind, prioritizedCalls(summary.rows));
  }
  traceTools(state, page, bind, name);
}

export function traceTools(state, page, bind, model = '') {
  const data = localEvidence(state);
  if (!data) return;
  const buttons = [];
  const applies = row => !model || row.model === model;
  if (!model) {
    page.cards.push({ title: tr('evidence.title'), note: tr('evidence.privacy'), settings: [
      { id: 'monitor', kind: 'switch', checked: data.enabled, title: tr('evidence.local'),
        key: bind('trace', ['enabled'], v => typeof v === 'boolean') },
      { id: 'retention', kind: 'choice', selected: String(data.days), title: tr('evidence.days'),
        items: [7, 30, 90].map(count => ({ value: String(count), title: tr('trends.range.days', { count }) })),
        key: bind('trace', ['days'], v => ['7', '30', '90'].includes(v)) }
    ] });
    buttons.push({ title: tr('evidence.clear'), key: bind('trace', ['clear']) });
  }
  if (data.enabled) buttons.push({ title: tr('evidence.auto'), key: bind('trace', ['setup', { model, automatic: true }]) });
  buttons.push({ title: tr('evidence.start'), key: bind('trace', ['setup', { model, automatic: false }]) });
  const rows = data.jobs.filter(applies).map(job => ({ title: routeText(job), value: tr('evidence.stop'), key: bind('trace', ['stop', job.route]) }));
  if (!model) rows.push(...data.aliases.map(alias => ({
    title: alias.filter(Boolean).join(' · '), value: tr('evidence.undo'), key: bind('trace', ['alias', alias])
  })));
  rows.push(...data.runs.filter(applies).map(run => ({ title: routeText(run) })));
  page.cards.push({ title: tr('evidence.history'), buttons, ...(rows.length ? { rows } : {}) });
}
