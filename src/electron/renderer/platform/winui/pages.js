import { accounts } from './accounts.js';
import {
  ALL_DEVICES_OPTION_VALUE, clientLabel, countActiveDays,
  clampHomeLimitAccountCount, deviceOptionValue, historyDaily, limitCards, modelRows,
  quotaAttentionLevel, toolRows
} from '../../../../shared-ui/core/data.js';
import { analysisFilters, filterHistoryForAnalysis, topNWithOther } from '../../../../shared-ui/core/analysis.js';
import { currentRates, formatCompact, formatReset, formatNumber, formatRelative, toDatetimeLocalValue } from '../../../../shared-ui/core/format.js';
import { syncHealthStateLabel, syncHealthFailureLabel } from '../../../../shared-ui/core/syncHealth.js';
import { appState, tr, viewHelper } from '../../../../shared-ui/core/viewContext.js';
import { quotaSummary, reportedAmount } from '../../../../shared-ui/core/overviewModel.js';
import { antigravityReadings, homeDeviceRows, overviewAlert } from '../../../../shared-ui/views/home.js';
import { optionsFor } from '../../../../shared-ui/views/analysis.js';
import { historySource, rangeScopeNotice } from '../../../../shared-ui/views/trends.js';
import { groupAntigravityWindows, limitPageModel, limitStatusRank, formatLimitHint, formatLimitNextRetry, localizeWindowLabel, reportTimeLabel } from '../../../../shared-ui/views/limits.js';
import { reportedCosts } from '../modelCosts.js';
import { usage, devices, quantity, money } from './records.js';
import { buildTrace } from '../../../../shared-ui/core/modelTrace.js';
import { traceStatus } from '../../../../shared-ui/views/trace.js';
import { traceRows } from './trace.js';
import { settings } from './settings.js';

function filters(state, page, period, bind) {
  const values = analysisFilters(state.prefs);
  const daily = page.view === 'trends' ? historyDaily(historySource(), state.prefs.trendsRange) : null;
  const fields = [];
  for (const [dimension, selected] of Object.entries(values)) {
    if (daily && dimension === 'project') continue;
    const title = tr('analysis.' + dimension);
    const entries = optionsFor(period, dimension, daily);
    const items = entries.map(key => Array.isArray(key)
      ? { value: key[0], title: key[1] }
      : { value: key, title: dimension === 'client' ? clientLabel(key) : key });
    if (selected && !items.some(item => item.value === selected)) items.push({ value: selected, title: selected });
    items.unshift({ value: '', title: tr('analysis.all', { dimension: title }) });
    fields.push({ title, items, selected, disabled: !daily && Boolean(state.customPeriod),
      key: bind('setFilter', [dimension], value => items.some(item => item.value === value)) });
  }
  page.filter = {
    title: tr('analysis.filters'), fields,
    buttons: [
      { title: tr('analysis.clear'), key: bind('clearFilters', ['all']) },
      { title: tr('analysis.saveView'), key: bind('saveFilters') },
      ...(state.prefs.savedAnalysisViews || []).flatMap(item => [
        { title: item.name, key: bind('applyFilters', [item.id]) },
        { title: tr('analysis.deleteSavedView') + ' · ' + item.name, key: bind('deleteFilters', [item.id]) }
      ])
    ]
  };
  page.meta = [page.meta, ...Object.values(values)].filter(Boolean).join(' · ');
}

function series(daily, metric) {
  const format = viewHelper('formatTrendValue');
  return daily.map((day, i) => {
    const value = viewHelper('trendValue')(day, metric);
    const missing = day.analysisUnknown || day[metric === 'activeTime' ? 'activeTimeMs' : metric] == null || !Number.isFinite(value);
    const gap = i > 0 && Date.parse(day.date) - Date.parse(daily[i - 1].date) > 86400000;
    return { title: day.date, gap, value: missing ? null : value, label: missing ? '—' : format(value, metric) };
  });
}

// Reserve the last swatch for Other. Preserve identities across ranking changes
// while keeping only the visible series for each breakdown in this window.
function swatches(keys, previous) {
  const palette = new Map();
  const free = new Set([0, 1, 2, 3, 4, 5, 6, 7]);
  for (const key of keys) {
    if (key === '__other__') palette.set(key, 8);
    else if (free.delete(previous?.get(key))) palette.set(key, previous.get(key));
  }
  for (const key of keys) {
    if (palette.has(key)) continue;
    const slot = free.values().next().value;
    palette.set(key, slot);
    free.delete(slot);
  }
  return palette;
}

function historyPlaceholder(state, page, bind) {
  const device = String(state.prefs.deviceFilter || '').trim();
  if (state.history && state.historyDeviceId === device) return '';
  if (state.historyError && state.historyErrorDeviceId === device) {
    page.buttons = [{ title: tr('actions.retry'), key: bind('retryHistory') }];
    return tr('error.generic');
  }
  // Navigation paints before ensureHistory starts. Only a response for
  // this scope (or its first-paint preview) can establish an empty history.
  return historySource() ? '' : tr('loading');
}

function trends(state, page, bind, chrome) {
  const prefs = state.prefs;
  const history = filterHistoryForAnalysis(historySource(), prefs, { custom: Boolean(state.customPeriod) });
  const metric = prefs.trendsMetric || 'tokens';
  const stack = prefs.trendsStack === 'model' ? 'model' : 'client';
  const daily = historyDaily(history, prefs.trendsRange || '30');
  const field = (name, title, selected, options) => ({
    id: name, title: tr(title), selected, key: bind('setTrend', [name]),
    items: options.map(([value, title]) => ({ value, title }))
  });
  page.fields = [
    field('trendsRange', 'trends.range', String(prefs.trendsRange || 30), ['7', '30', '90', '365', 'all'].map(n =>
      [n, n === 'all' ? tr('trends.range.all') : tr('trends.range.days', { count: n })])),
    field('trendsMetric', 'trends.metric', metric, [['tokens', tr('stats.tokens')], ['cost', tr('stats.cost')], ['activeTime', tr('home.activeTime')]]),
    field('trendsStack', 'trends.stack', stack, ['client', 'model'].map(key => [key, tr('trends.stack.' + key)]))
  ];
  const placeholder = historyPlaceholder(state, page, bind);
  if (placeholder) {
    if (page.buttons) page.notice = placeholder;
    else page.loading = placeholder;
    return;
  }
  if (!history.available || (metric === 'activeTime' && !history.activeTimeAvailable)) {
    page.notice = tr(history.available ? 'analysis.historyActiveTimeUnavailable' : 'analysis.historyProjectUnavailable');
    return;
  }
  if (!daily.length) {
    page.notice = tr('empty.history');
    return;
  }
  if (history.partial) page.notice = tr('analysis.historyPartial');
  const days = daily.filter(day => !day.analysisUnknown);
  const format = viewHelper('formatTrendValue');
  // The graph contract can supply daily activity without per-tool times.
  // Do not let an absent attribution become a selectable zero series.
  const data = topNWithOther(days, stack, 8, metric);
  const grouped = data.days.some(day => day.total > 0) && (metric !== 'activeTime' ||
    data.days.every(day => !day.activeTimeMs || day.total === day.activeTimeMs));
  const keys = grouped ? data.keys : [];
  const isolated = keys.includes(state.trendsIsolatedSeries) ? state.trendsIsolatedSeries : '';
  const label = key => key === '__other__' ? tr('analysis.other') : stack === 'client' ? clientLabel(key) : key;
  const palettes = chrome.palettes ??= {};
  const colors = palettes[stack] = swatches(keys, palettes[stack]);
  let index = 0;
  const events = state.trace ? buildTrace(state, viewHelper('activePeriod')(), new Date(), daily)?.events || [] : [];
  const daysWithChanges = new Set(events.map(row => row.day));
  const points = series(daily, metric).map((point, i) => {
    if (daysWithChanges.has(point.title)) point.event = tr('evidence.timeline');
    if (!grouped || daily[i].analysisUnknown) return point;
    const values = data.days[index++].values;
    if (point.value == null) return point;
    return isolated ? { ...point, value: values[isolated], label: format(values[isolated], metric) }
      : { ...point, parts: keys.map(key => values[key]) };
  });
  const rows = keys.map(key => ({
    title: label(key), value: format(data.days.reduce((n, day) => n + day.values[key], 0), metric),
    key: bind('isolateSeries', [key]), selected: key === isolated, color: colors.get(key)
  }));
  page.metrics = [['tokens', 'stats.tokens'], ['cost', 'stats.cost'], ['activeTime', 'home.activeTime']]
    .map(([id, title]) => ({ title: tr(title), value: !days.some(day => day[id === 'activeTime' ? 'activeTimeMs' : id] != null) ? '—'
      : format(days.reduce((n, day) => n + (viewHelper('trendValue')(day, id) || 0), 0), id) }));
  const { rates } = currentRates();
  const plot = {
    metric, color: colors.get(isolated) ?? 0,
    series: isolated ? [] : rows.map(({ title, color }) => ({ title, color })),
    day: tr('trends.bucket.day'), week: tr('trends.bucket.week'), month: tr('trends.bucket.month'),
    incomplete: tr('trends.incomplete'),
    currency: metric === 'cost' ? rates[prefs.currency] || rates.USD : undefined
  };
  page.cards.push({ title: isolated ? label(isolated) : grouped ? page.title : tr('trends.allUsage'), points, rows, plot, empty: tr('empty.history') });
  traceRows(state, page, bind, events, 'events');
}

function quota(card, locale) {
  const warning = quotaAttentionLevel(card) !== 'none';
  const pools = card.provider === 'antigravity' && groupAntigravityWindows(card.windows);
  const windows = pools ? [
    ...pools.groups.flatMap(group => group.items.map(item => ({
      ...item, displayLabel: group.title + ' · ' + item.displayLabel
    }))),
    ...pools.ungrouped
  ] : card.windows;
  return {
    title: card.name, value: card.lowestRemaining == null ? '' : Math.round(card.lowestRemaining) + '%',
    note: [card.plan, card.status === 'ok' && !warning ? tr('accounts.statusOk') : '',
      card.status === 'disabled' ? tr('accounts.statusDisabled') : '', formatLimitNextRetry(card, locale),
      card.isReported && card.stale && tr('limits.stale'),
      card.isReported && card.status === 'unavailable' && tr('limits.statusUnavailable'),
      card.isReported ? reportTimeLabel(card, locale) : card.updatedAt && formatRelative(card.updatedAt, locale)].filter(Boolean).join(' · '),
    warning,
    warningText: formatLimitHint(card) || tr('limits.attention'),
    meters: windows.map(window => ({
      title: window.displayLabel || localizeWindowLabel(window),
      value: !window.showMeter && window.value || (window.remaining == null ? '—' : Math.round(window.remaining) + '%'),
      percent: window.showMeter ? window.remaining : null,
      note: [window.showMeter && window.value, window.detail,
        window.resetsAt && tr('limits.reset') + ' ' + formatReset(window.resetsAt, locale)].filter(Boolean).join(' · ')
    }))
  };
}

function limits(state, page, stats, bind) {
  const { cards, groups, counts, providerOptions, sourceOptions } = limitPageModel(stats, state);
  function selector(title, options, selected, action) {
    const items = options.map(([value, title]) => ({ value, title }));
    return { title, items, selected: selected || items[0].value,
      key: bind(action, [], value => items.some(item => item.value === value)) };
  }
  page.fields = [selector(tr('limits.filter'), providerOptions, state.limitProvider, 'selectProvider')];
  if (sourceOptions.length) {
    page.fields.push(selector(tr('limits.sourceFilter'), sourceOptions, state.limitSource, 'selectQuotaSource'));
  }
  page.metrics = Object.entries(counts).map(([key, value]) => ({ title: tr('limits.' + key), value }));
  for (const [provider, { sections }] of groups) {
    const rows = sections.flatMap(({ title, rows }) => [
      ...(title ? [{ title, value: tr('limits.accountsCount', { count: rows.length }) }] : []),
      ...rows.map(card => quota(card, state.locale))
    ]);
    page.cards.push({ title: clientLabel(provider), rows });
  }
  if (!cards.length) page.notice = tr('empty.limits');
}

function overview(state, page, stats, period, bind) {
  const { prefs, locale } = state;
  const tokens = period.totalTokens || 0;
  const scope = tr('period.' + page.periods.selected);
  page.metrics = [
    { title: scope + ' · ' + tr('stats.tokens'), value: formatCompact(tokens), tip: formatNumber(tokens),
      note: [tokens && period.cacheReadTokens && tr('stats.cacheReadShare', { percent: Math.round(period.cacheReadTokens / tokens * 1000) / 10 }),
        period.archivedTokens && tr('stats.archived', { value: formatCompact(period.archivedTokens) })].filter(Boolean).join(' · ') },
    { title: scope + ' · ' + tr('stats.cost'), value: money(period.costUsd) },
    { title: tr('stats.devices'), value: stats.devices?.length || 0 },
    { title: tr('stats.live'), value: page.live }
  ];
  const history = filterHistoryForAnalysis(historySource(), prefs, { custom: Boolean(state.customPeriod) });
  const placeholder = historyPlaceholder(state, page, bind);
  const daily = history.available && !placeholder ? history.daily : [];
  if (!history.available) page.notice = tr('analysis.historyProjectUnavailable');
  if (history.partial) page.notice = tr('analysis.historyPartial');
  const activityWindow = prefs.activeDaysWindow || 'all';
  const metric = prefs.heatmapMetric || 'tokens';
  const limits = limitCards(stats, locale).sort((a, b) => limitStatusRank(a) - limitStatusRank(b));
  const jump = view => bind('navigate', [view]);
  const alert = overviewAlert(limits, locale);
  if (alert) page.notice = [page.notice, alert.message].filter(Boolean).join(' · ');
  page.cards.push(
    { title: tr('home.activity'), key: jump('trends'), points: series(daily.slice(-14), 'tokens'), line: true,
      note: daily.length ? tr('home.activeDays') + ' · ' + countActiveDays(daily, activityWindow) : '',
      empty: placeholder || tr('empty.history'),
      fields: [{ key: bind('setChoice', ['activeDaysWindow']), selected: activityWindow, title: tr('home.activeDaysWindow'),
        items: ['all', 'year'].map(value => ({ value, title: tr('home.activeDaysWindow.' + value) })) }] },
    { title: tr('home.limits'), key: jump('accounts'), empty: tr('empty.limits'),
      rows: limits.slice(0, clampHomeLimitAccountCount(prefs.homeLimitAccountCount, 3)).map(card => {
        const summary = quotaSummary(card, clientLabel(card.provider), quotaAttentionLevel(card) === 'none' ? '' : formatLimitHint(card));
        const meters = antigravityReadings(card).map(row => ({
          title: [row.title, row.cadence].filter(Boolean).join(' · '),
          value: Math.round(row.remaining) + '%', percent: row.remaining
        }));
        const note = [!summary.duplicate && summary.provider, summary.detail,
          !meters.length && summary.reset && tr('limits.reset') + ' ' + formatReset(summary.reset, locale)].filter(Boolean).join(' · ');
        const row = quota(card, locale);
        return { ...row, value: reportedAmount(card) || row.value, note, meters, percent: meters.length ? null : card.lowestRemaining };
      }) },
    { title: tr('home.tools'), key: jump('tool'), rows: reportedCosts(toolRows(period).slice(0, 5), period.clientCosts).map(row => ({
      ...quantity(row), key: bind('openListRow', [{ selectTool: row.key }])
    })) },
    { title: tr('home.devices') + (state.customPeriod ? ' · ' + tr('period.today') : ''), key: jump('devices'),
      rows: homeDeviceRows(stats, { preserveMissingCosts: true }).map(row => ({
        ...quantity(row), note: [row.platformDisplay, row.stale && tr('devices.stale'), money(row.cost)].filter(Boolean).join(' · '),
        key: bind('openListRow', [{ selectDevice: row.key }])
      })) },
    { title: tr('home.models'), key: jump('model'), rows: reportedCosts(modelRows(period).slice(0, 5), period.modelCosts).map(row => ({
      ...quantity({ ...row, sub: traceStatus(state.trace?.models.get(row.key), true) }),
      key: bind('selectRecord', ['models', row.key])
    })) },
    { title: tr('home.heatmap'), heat: true, points: series(daily.slice(-90), metric), empty: placeholder || tr('empty.history'),
      fields: [{ key: bind('setChoice', ['heatmapMetric']), selected: metric, title: tr('home.heatmapMetric'),
        items: ['tokens', 'cost'].map(value => ({ value, title: tr('stats.' + value) })) }] }
  );
}

export function makePage(model, chrome, bind) {
  const state = appState();
  const { prefs, quiet, viewStats, activePeriod } = model;
  const view = prefs.view;
  const stats = viewStats();
  const period = activePeriod();
  const all = state.stats?.devices || [];
  const items = [{ title: tr('filters.allDevices'), value: ALL_DEVICES_OPTION_VALUE },
    ...all.map(device => ({ value: deviceOptionValue(device.deviceId), title: device.hostname || device.deviceId }))];
  const scoped = chrome.scoped;
  const now = Date.now();
  const theme = prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : 'system';
  const documentTheme = typeof document !== 'undefined' ? document.documentElement?.dataset?.theme : '';
  const resolvedTheme = theme === 'system'
    ? (state.desktopSettings?.resolvedTheme === 'dark' || state.desktopSettings?.resolvedTheme === 'light'
      ? state.desktopSettings.resolvedTheme
      : (documentTheme === 'dark' || documentTheme === 'light' ? documentTheme : ''))
    : theme;
  const page = {
    type: 'page', view, quiet, reduceMotion: state.desktopSettings?.reduceMotion === 'on', brand: tr('brand.name'), title: tr('nav.' + view),
    locale: state.locale, theme, ...(resolvedTheme ? { resolvedTheme } : {}), live: chrome.live, refresh: tr('accounts.refresh'),
    nav: ['overview', 'usage', 'trends', 'devices', 'accounts', 'settings'].map(value =>
      ({ value, title: tr('nav.' + value), key: bind('navigate', [value]) })),
    insights: tr('nav.groupInsights'), resources: tr('nav.groupResources'),
    sync: ['local', 'upload', 'rest', 'stream'].map(key => {
      const status = state.desktopSyncHealth?.[key];
      return { title: tr('settings.sync.health' + key[0].toUpperCase() + key.slice(1)),
        value: syncHealthStateLabel(status?.state || 'unknown', tr),
        note: status?.failureCode ? syncHealthFailureLabel(status.failureCode, tr) : '' };
    }),
    meta: scoped ? chrome.scopeMeta : '', periods: scoped ? chrome.periods : null,
    device: (scoped || view === 'trends') && (all.length > 1 || prefs.deviceFilter || state.desktopSettings?.hubMode === 'client')
      ? { title: tr('filters.device'), items, selected: prefs.deviceFilter ? deviceOptionValue(prefs.deviceFilter) : ALL_DEVICES_OPTION_VALUE,
        key: bind('selectDevice', [], value => items.some(item => item.value === value)) } : null,
    range: scoped && chrome.range ? {
      title: tr('range.title'), from: tr('range.from'), to: tr('range.to'), apply: tr('range.apply'),
      clear: tr('range.clear'), clearKey: bind('clearRange'), invalid: tr('range.invalid'),
      start: toDatetimeLocalValue(new Date(state.customRange?.from || now - 86400000)),
      end: toDatetimeLocalValue(new Date(state.customRange?.to || now))
    } : null,
    cards: [], empty: tr('empty.usage'), save: tr('actions.save'), back: tr('actions.close')
  };
  if (scoped && period.unresolved) {
    if (state.presetRangeFailedKey) {
      page.notice = tr('range.failed');
      page.buttons = [{ title: tr('actions.retry'), key: bind('selectPeriod', [prefs.period]) }];
    } else page.loading = tr('loading');
    return page;
  }
  if (model.detailStatus) {
    if (model.detailStatus === 'loading') page.loading = tr('loading');
    else {
      page.notice = tr('error.generic');
      page.buttons = [{ title: tr('actions.retry'), key: bind('retryDetail') }];
    }
    return page;
  }

  if (['usage', 'trends', 'overview'].includes(view)) filters(state, page, activePeriod({ applyAnalysis: false }), bind);
  if (view === 'overview') overview(state, page, stats, period, bind);
  if (view === 'usage') usage(state, page, stats, period, bind);
  if (view === 'trends') trends(state, page, bind, chrome);
  if (view === 'devices') devices(state, page, stats, bind);
  if (view === 'accounts') accounts(state, page, stats, bind, quota, limits);
  if (view === 'limits') limits(state, page, stats, bind);
  if (view === 'settings') settings(state, page, bind);
  const mismatch = state.accountAlerts?.find(a => a.accountId !== state.accountId);
  if (mismatch) page.cards.unshift({ title: tr('accounts.mismatch'), note: tr('accounts.warning'),
    buttons: [{ title: tr('accounts.configure'), key: bind('accountAction', ['alert', mismatch.alertId]) }] });
  if (period.analysisProvenance === 'partial-joint') page.notice ??= tr('analysis.noJointData');
  if (period.analysisProvenance === 'session-derived') page.notice ??= tr('analysis.sessionDerived');
  if (state.customPeriod && scoped) page.notice = [rangeScopeNotice(state), page.notice].filter(Boolean).join(' ');
  if (state.error && !state.stats) page.notice = tr('error.generic');
  return page;
}
