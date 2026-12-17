import { traceModel, traceRows } from './trace.js';
import { filteredTraceModels, summarize } from '../../../../shared-ui/core/modelTrace.js';
import { traceStatus } from '../../../../shared-ui/views/trace.js';
import { appState, tr } from '../../../../shared-ui/core/viewContext.js';
import {
  clientLabel, clientStatusEntries, deviceBreakdownRows, deviceRows, mapRows, modelsForTool,
  periodTokenMetrics, projectRows, sessionRows, toolRows, wslStatusSummary
} from '../../../../shared-ui/core/data.js';
import {
  analysisFilters, modelAnalyticsRows, modelClientRows, modelDeviceRows, modelHistoryComparison, relatedSessions
} from '../../../../shared-ui/core/analysis.js';
import { formatCost, formatCredits, formatNumber, formatRelative, formatSharePercent } from '../../../../shared-ui/core/format.js';
import { reportedCosts } from '../modelCosts.js';
import { historySource } from '../../../../shared-ui/views/trends.js';

export const money = amount => amount == null ? '—' : formatCost(amount, appState().prefs.currency);
const num = amount => amount == null ? '—' : formatNumber(amount);
const pct = amount => amount == null ? '—' : Math.round(amount) + '%';

export function quantity(row) {
  const credits = formatCredits(row.credits);
  return {
    title: row.name || row.key, value: num(row.value ?? row.tokens),
    note: [row.sub, (row.costEstimated ? '~' : '') + money(row.cost),
      credits && credits + ' ' + tr('stats.credits'), row.estimated && tr('usage.estimatedHint')].filter(Boolean).join(' · '),
    percent: row.percent
  };
}

function breakdown(metrics) {
  if (!metrics || metrics.available === false) return [{ title: tr('usage.breakdown'), note: tr('data.unavailable') }];
  return [
    ...(metrics.inputTokens == null ? [] : [{ title: tr('usage.input'), value: num(metrics.inputTokens) }]),
    { title: tr('usage.output'), value: num(metrics.outputTokens) },
    { title: tr('usage.cacheRead'), value: num(metrics.cacheReadTokens) },
    { title: tr('usage.cacheWrite'), value: num(metrics.cacheWriteTokens) },
    { title: tr('usage.uncached'), value: num(metrics.uncachedInputTokens) },
    { title: tr('usage.cacheRate'), value: pct(metrics.cacheHitPercent) }
  ];
}

function modelDetail(state, page, stats, period, item, bind) {
  const name = item.key;
  const filters = analysisFilters(state.prefs);
  const clients = modelClientRows(period, name);
  const comparison = modelHistoryComparison(historySource(), name, filters);
  const machines = state.customPeriod || filters.project ? [] : modelDeviceRows(stats, state.prefs.period, name, filters.client);
  page.backKey = bind('selectRecord', ['models', '']);
  page.detail = {
    title: name,
    note: item.costEstimated ? tr('analysis.allocatedCost') : '',
    rows: [
      { title: tr('stats.tokens'), value: num(item.tokens) },
      { title: tr('stats.cost'), value: money(item.cost) },
      ...breakdown(item),
      { title: tr('analysis.costPerMillion'), value: money(item.costPerMillion) },
      ...clients.map(row => quantity({ ...row, name: clientLabel(row.name) })),
      ...machines.map(quantity)
    ]
  };
  traceModel(state, page, bind, name);
  const eventDays = new Set(state.trace?.events.filter(r => r.model === name).map(r => r.day));
  if (comparison?.daily.length) page.cards.push({ title: tr('analysis.modelTrend'), line: true,
    points: comparison.daily.slice(-60).map(day => ({ title: day.date, value: day.tokens, label: num(day.tokens), event: eventDays.has(day.date) ? tr('evidence.timeline') : '' })) });
  const affected = new Set(state.trace?.models.get(name)?.differences.map(item => item.sessionKey));
  const related = relatedSessions(period, name).sort((a, b) => Number(affected.has(b.key)) - Number(affected.has(a.key)));
  if (related.length) page.cards.push({ title: tr('analysis.sessions'), rows: related.slice(0, 20).map(row => ({
    ...quantity({ ...row, name: row.sessionId || row.key, sub: row.projectLabel }), key: bind('selectRecord', ['sessions', row.key])
  })) });
}

function controls(state, page, tab, bind) {
  const field = tab.slice(0, -1);
  const options = [['tokens-desc', 'stats.tokens'], ['cost-desc', 'stats.cost']];
  if (tab === 'sessions') options.unshift(['recent-desc', 'analysis.recent']);
  else options.push(['name-asc', 'analysis.name']);
  if (tab === 'models') options.push(['output-desc', 'usage.output'], ['cache-desc', 'usage.cacheRead']);
  page.fields = [
    { kind: 'search', title: tr('analysis.search' + tab[0].toUpperCase() + tab.slice(1)),
      selected: state.prefs[field + 'Query'] || '', key: bind('searchUsage', [field + 'Query']) },
    { title: tr('analysis.sort'), selected: state.prefs[field + 'Sort'] || options[0][0],
      items: options.map(([value, name]) => ({ value, title: tr(name) })), key: bind('setSort', [tab]) }
  ];
}

export function usage(state, page, stats, period, bind) {
  const prefs = state.prefs;
  const tab = prefs.usageTab || 'tools';
  page.tabs = { selected: tab, title: page.title, key: bind('selectUsageTab'),
    items: ['tools', 'models', 'projects', 'sessions'].map(value => ({ value, title: tr('usage.tabs.' + value) })) };
  const metrics = periodTokenMetrics(period);
  page.metrics = [
    { title: tr('stats.tokens'), value: num(metrics.totalTokens) },
    { title: tr('stats.cost'), value: money(period.costUsd) },
    { title: tr('usage.output'), value: metrics.available === false ? '—' : num(metrics.outputTokens) },
    { title: tr('usage.cacheRate'), value: pct(metrics.cacheHitPercent) }
  ];
  const card = { title: tr('usage.tabs.' + tab), rows: [] };
  page.cards.push(card);
  if (tab !== 'tools') controls(state, page, tab, bind);
  if (tab === 'tools') {
    const tools = reportedCosts(toolRows(period), period.clientCosts);
    const selected = tools.find(row => row.key === prefs.selectedToolId);
    card.rows = tools.map(row => ({
      ...quantity(row), selected: selected === row, key: bind('selectListRow', [{ selectTool: row.key }])
    }));
    if (selected) {
      const models = reportedCosts(modelsForTool(period, selected), period.clientModelCosts?.[selected.key]);
      page.backKey = bind('selectListRow', [{ selectTool: '' }]);
      page.detail = { title: selected.name, rows: [
        ...(selected.metrics ? breakdown(selected.metrics) : []),
        ...(models.length ? models.map(quantity) : [{ title: tr('tools.models'), note: tr('tools.modelsUnavailable') }])
      ] };
    }
  } else if (tab === 'models') {
    const rows = filteredTraceModels(state, modelAnalyticsRows(period, { query: prefs.modelQuery, sort: prefs.modelSort }));
    const compared = prefs.modelCompare || [];
    // A direct link from Overview may be outside the saved list search.
    const detail = prefs.selectedModelId && (rows.find(row => row.key === prefs.selectedModelId)
      || modelAnalyticsRows(period).find(row => row.key === prefs.selectedModelId));
    card.rows = rows.map(row => ({
      ...quantity({ ...row, sub: traceStatus(state.trace?.models.get(row.key)) }), selected: detail === row, key: bind('selectRecord', [tab, row.key]), more: tr('actions.more'),
      menu: [{ title: tr(compared.includes(row.key) ? 'analysis.removeCompare' : 'analysis.addCompare'),
        key: bind('toggleComparison', [row.key]) }, { title: tr('analysis.copyModel'), key: bind('copyModel', [row.key]) }]
    }));
    page.buttons = [{ title: tr('analysis.exportCsv'), key: bind('exportModels') }];
    if (state.trace) page.buttons.push({ title: (state.traceOnly ? '✓ ' : '') + tr('evidence.only'), key: bind('trace', ['only']) });
    if (detail) modelDetail(state, page, stats, period, detail, bind);
    if (compared.length) {
      const values = modelAnalyticsRows(period).filter(row => compared.includes(row.key));
      page.cards.push({ title: tr('analysis.compareTitle'), note: tr('analysis.compareHint'),
        buttons: [{ title: tr('analysis.clearCompare'), key: bind('clearComparison') }],
        rows: values.map(row => ({ ...quantity(row), meters: [...breakdown(row),
          { title: tr('analysis.costPerMillion'), value: money(row.costPerMillion) }] })) });
    }
  } else if (tab === 'projects') {
    const query = String(prefs.projectQuery || '').trim().toLocaleLowerCase();
    const projects = projectRows(period, { incomplete: stats.projectsIncomplete && prefs.period === 'allTime' });
    card.empty = tr('empty.projects');
    if (state.customPeriod) page.notice = tr('usage.rangeDetailsUnavailable');
    if (projects.incomplete) page.notice = tr('projects.incomplete');
    card.rows = projects.rows.filter(row => (row.name + ' ' + row.key).toLocaleLowerCase().includes(query))
      .sort((a, b) => prefs.projectSort === 'cost-desc' ? b.cost - a.cost :
        prefs.projectSort === 'name-asc' ? a.name.localeCompare(b.name) : b.value - a.value).map(quantity);
  } else {
    const remote = state.sessionAnalytics || {};
    const online = remote.enabled && !state.customPeriod;
    const source = online ? { ...period, sessions: Object.fromEntries(remote.rows.map(row => [row.key, row])) } : period;
    const sessions = sessionRows(source, online ? { limit: Math.max(200, remote.rows.length) } : {});
    const query = String(prefs.sessionQuery || '').trim().toLocaleLowerCase();
    const rows = (online && remote.stale ? [] : sessions.rows).filter(row => online || [row.key, row.name, row.sub, row.client].join(' ').toLocaleLowerCase().includes(query))
      .sort((a, b) => prefs.sessionSort === 'tokens-desc' ? b.value - a.value :
        prefs.sessionSort === 'cost-desc' ? b.cost - a.cost : Date.parse(b.lastUsedAt) - Date.parse(a.lastUsedAt));
    const id = prefs.selectedSessionId;
    const selected = (!online || !remote.stale) && sessions.rows.find(row => row.key === id) || (id && period.sessions?.[id]
      ? sessionRows({ ...period, sessions: { [id]: period.sessions[id] } }).rows[0] : null);
    card.empty = tr(online && (remote.loading || remote.stale) ? 'loading' : 'empty.sessions');
    if (state.customPeriod) page.notice = tr('usage.rangeDetailsUnavailable');
    if (online && remote.error) page.notice = tr('error.generic');
    const total = online ? remote.total : sessions.total;
    if (total > rows.length) card.note = tr(online ? 'sessions.pageCount' : 'sessions.truncated', { shown: rows.length, total });
    if (online && (remote.nextCursor || remote.error)) card.buttons = [
      { title: tr(remote.nextCursor ? 'sessions.loadMore' : 'actions.retry'), disabled: remote.loading, key: bind('moreSessions') }];
    card.rows = rows.map(row => ({ ...quantity({ ...row, sub: [row.sub, state.trace && traceStatus(summarize(state.trace.session(row.raw)), true)].filter(Boolean).join(' · ') }),
      selected: selected === row, key: bind('selectRecord', [tab, row.key]) }));
    if (selected) {
      if (state.trace) traceRows(state, page, bind, state.trace.session(selected.raw), 'session');
      page.backKey = bind('selectRecord', [tab, '']);
      page.detail = { title: selected.name, note: [selected.sub, formatRelative(selected.lastUsedAt, state.locale)].join(' · '),
        rows: [
          { title: tr('stats.tokens'), value: num(selected.value) },
          { title: tr('stats.cost'), value: money(selected.cost) },
          { title: tr('analysis.client'), value: clientLabel(selected.client) },
          { title: tr('analysis.project'), value: selected.raw?.projectLabel || selected.raw?.project || '—' },
          ...breakdown(selected.metrics),
          ...mapRows(selected.raw?.models || {}, selected.raw?.modelCosts || {}, { kind: 'model' }).map(quantity)
        ] };
    }
  }
}

export function devices(state, page, stats, bind) {
  const period = state.customPeriod ? 'today' : state.prefs.period;
  const rows = deviceRows(stats, period);
  const selected = rows.find(row => row.key === state.prefs.selectedDeviceId);
  if (state.customPeriod) page.notice = tr('devices.customRangeNotice');
  page.metrics = [
    { title: tr('devices.summary'), value: rows.length },
    { title: tr('devices.live'), value: rows.filter(row => !row.stale).length },
    { title: tr('devices.stale'), value: rows.filter(row => row.stale).length }
  ];
  page.cards.push({ title: page.title, rows: rows.map(row => ({
    ...quantity(row), note: [row.platformDisplay, tr(row.stale ? 'devices.stale' : 'devices.live'),
      formatRelative(row.updatedAt, state.locale), money(row.periods[period]?.costUsd)].filter(Boolean).join(' · '),
    selected: row === selected, key: bind('selectListRow', [{ selectDevice: row.key }]),
    more: tr('actions.more'),
    menu: state.authorization?.authenticated ? ['rename', 'delete'].map(name => ({
      title: tr('devices.' + name), key: bind('handleRowAction', [{ name: name + '-device', value: row.key }])
    })) : null
  })) });
  if (!selected) return;
  const source = selected.periods[period] || {};
  const data = deviceBreakdownRows(selected.raw, period, { includeModels: false });
  const status = clientStatusEntries(selected.clientStatus);
  const wsl = wslStatusSummary(selected.wslStatus);
  page.backKey = bind('selectListRow', [{ selectDevice: '' }]);
  const health = status.map(entry => ({ title: clientLabel(entry.client), value: tr('devices.status.' + entry.state) }));
  if (wsl) health.push({ title: tr('devices.wslStatus'), value: tr('devices.wsl.' + wsl.state) });
  const tools = reportedCosts(data.tools, source.clientCosts).map(tool => {
    const models = reportedCosts(tool.models, source.clientModelCosts?.[tool.key]);
    const row = quantity(tool);
    const count = models.length ? tr('usage.modelCount', { count: models.length }) : tr('tools.modelsUnavailable');
    return {
      ...row, note: [formatSharePercent(tool.percent), row.note, count].join(' · '),
      meters: models.map(model => quantity({ ...model, sub: formatSharePercent(model.percent) })),
      ...(models.length > 1 ? {
        disclosure: JSON.stringify([selected.key, period, tool.key]),
        moreModels: tr('analysis.other') + ' · ' + tr('usage.modelCount', { count: models.length - 1 })
      } : {})
    };
  });
  const metrics = periodTokenMetrics(source);
  page.detail = {
    title: selected.name,
    note: [selected.deviceId, selected.platformDisplay, selected.agentRuntimeLabel,
      tr(selected.stale ? 'devices.stale' : 'devices.live'), formatRelative(selected.updatedAt, state.locale),
      selected.projectsEnabled ? '' : tr('projects.incomplete')].filter(Boolean).join(' · '),
    rows: [
      { title: tr('stats.tokens'), value: num(data.totalTokens) },
      { title: tr('stats.cost'), value: money(source.costUsd) },
      { title: tr('usage.breakdown'), note: metrics.available === false ? tr('data.unavailable') :
        breakdown(metrics).map(item => item.title + ' ' + item.value).join(' · ') },
      { title: tr('devices.tools'), note: tools.length ? '' : tr('empty.usage') },
      ...tools,
      ...(health.length ? [{ title: tr('devices.clientStatus'), meters: health }] : [])
    ]
  };
}
