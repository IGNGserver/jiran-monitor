// Trends view: charts over the daily history series.
//
// Extracted from app.js so a view can be read and tested on its own. The module
// renders from the app's shared state and never reaches for host APIs — anything
// environment-specific goes through transport/.

import { buildTrace } from '../core/modelTrace.js';
import { traceTimeline } from './trace.js';
import { panel } from './sections.js';
import { usageMetricCard } from './rows.js';
import {
  formatCompact,
  formatCost,
  formatNumber,
  formatSharePercent
} from '../core/format.js';
import { ALL_DEVICES_OPTION_VALUE, clientLabel, deviceOptionValue, heatmapValue, historyDaily } from '../core/data.js';
import { filterHistoryForAnalysis, hasAnalysisFilters, topNWithOther } from '../core/analysis.js';
import { renderAnalysisScopeBar, renderAnalysisFilterTrigger } from './analysis.js';
import {
  tr,
  escapeHtml,
  appState,
  viewHelper
} from '../core/viewContext.js';

// Helpers the app owns and installs on the view context. Binding them at module
// scope keeps the extracted render code byte-identical to what it replaced,
// instead of threading a context object through every helper.
const emptyHtml = (key) => viewHelper('emptyHtml')(key);
const formatDuration = (...args) => viewHelper('formatDuration')(...args);
const trendValue = (...args) => viewHelper('trendValue')(...args);
const formatTrendValue = (...args) => viewHelper('formatTrendValue')(...args);

export function renderCompletenessNotice(stats, periodName) {
  if (!stats) return '';
  const notes = [];
  if (periodName === 'allTime' && stats.projectsIncomplete) notes.push(tr('data.projectsIncomplete'));
  const omittedSessions = Number(stats.sessionDetailsOmitted?.[periodName] || 0);
  if (omittedSessions > 0) notes.push(tr('data.sessionsOmitted', { count: omittedSessions }));
  const omittedProjects = Number(stats.periodProjectsOmitted?.[periodName] || 0);
  if (omittedProjects > 0) notes.push(tr('data.projectsOmitted', { count: omittedProjects }));
  if (!notes.length) return '';
  return `<div class="notice warn completeness-notice" role="status"><strong>${escapeHtml(tr('data.partial'))}</strong><span>${escapeHtml(notes.join(' '))}</span></div>`;
}

export function rangeScopeNotice(state) {
  const period = state.customPeriod;
  if (!period) return '';
  if (period.source === 'local_fallback_after_hub_error') return tr('range.localFallback');
  if (period.coverage?.head === 'missing') return tr('analysis.historyPartial');
  return state.desktopSettings?.hubMode === 'local' ? '' : tr('usage.customRangeGlobal');
}

export function renderHistoryScopeNotice() {
  const notices = [];
  const scope = rangeScopeNotice(appState());
  if (scope) notices.push(scope);
  return notices.map((notice) => `<div class="notice" role="status">${escapeHtml(notice)}</div>`).join('');
}


export function historySource() {
  const deviceId = String(appState().prefs.deviceFilter || '').trim();
  if (appState().history && appState().historyDeviceId === deviceId) return appState().history;
  return deviceId ? null : (appState().stats?.historyPreview || null);
}

export function historyHasBreakdown(history) {
  return (history?.daily || []).some((day) => {
    const clients = day?.perClient && Object.keys(day.perClient).length > 0;
    const models = day?.perModel && Object.keys(day.perModel).length > 0;
    return Boolean(clients || models);
  });
}

function niceCeiling(value, minimum = 1) {
  const n = Math.max(minimum, Number(value) || minimum);
  const exp = Math.floor(Math.log10(n));
  const base = 10 ** exp;
  const mantissa = n / base;
  const nice = mantissa <= 1 ? 1 : mantissa <= 2 ? 2 : mantissa <= 5 ? 5 : 10;
  return nice * base;
}

function yAxisScale(maxValue, tickCount = 4, minimum = 1) {
  const top = niceCeiling(maxValue, minimum);
  const ticks = [];
  for (let i = 0; i <= tickCount; i += 1) ticks.push((top * i) / tickCount);
  return { top, ticks };
}

function renderYAxis({ pad, width, height, top, ticks, labels }) {
  const innerH = height - pad.top - pad.bottom;
  const lines = ticks.map((value, index) => {
    const y = height - pad.bottom - (innerH * value) / Math.max(Number.EPSILON, top);
    return `
      <line class="grid-line" x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" />
      <text class="axis-label axis-y" x="${pad.left - 8}" y="${y + 3}" text-anchor="end">${escapeHtml(labels[index])}</text>
    `;
  }).join('');
  return lines;
}

function tipText(parts) {
  return parts.filter(Boolean).join(' · ');
}

function missingReadings(daily, field) {
  return appState().presentation?.preserveHistoryGaps && daily.some(day =>
    day.analysisUnknown || day[field] == null || !Number.isFinite(Number(day[field])));
}

function unavailableMetric(daily, metric) {
  const unavailable = metric === 'cost'
    ? missingReadings(daily, 'cost') || daily.some(day => day.cost === null)
    : metric === 'activeTime' && missingReadings(daily, 'activeTimeMs');
  return unavailable
    ? `<div class="page-notice" role="note">${escapeHtml(tr('data.unavailable'))}</div>` : '';
}

function dayTip(day, tokens, cost) {
  const preserve = appState().presentation?.preserveHistoryGaps;
  if (preserve && day.analysisUnknown) return tipText([day.date, tr('data.unavailable')]);
  return tipText([
    day.date || '',
    `${formatNumber(tokens)} ${tr('stats.tokens')}`,
    cost || (preserve && day.cost != null) ? formatCost(cost, appState().prefs.currency) : ''
  ]);
}

function formatAxisTick(value, metric) {
  if (metric === 'cost') return formatCost(value, appState().prefs.currency);
  if (metric === 'activeTime') return formatDuration(value);
  return formatCompact(value);
}

// Use the same date slots for drawing, pointer targets and axis labels.
// The four-unit minimum in short ranges would cover adjacent dates in a year.
function chartSlots(daily, width, ticks, metric) {
  const labels = ticks.map(value => formatAxisTick(value, metric));
  const left = Math.max(58, ...labels.map(label => label.length * 8 + 12));
  const right = 16;
  const slot = (width - left - right) / daily.length;
  const barW = Math.min(slot * 0.85, Math.max(4, slot - 4));
  return { left, right, slot, barW, labels };
}

function dateLabels(daily, left, slot, width, y) {
  const indices = new Set([0, Math.floor(daily.length / 2), daily.length - 1]);
  return [...indices].map(index => {
    const x = Math.min(width - 24, left + (index + 0.5) * slot);
    return `<text class="axis-label" x="${x}" y="${y}" text-anchor="middle">${escapeHtml(String(daily[index].date || '').slice(5))}</text>`;
  }).join('');
}

// Preserve missing days as gaps. An isolated observation still needs a dot
// and every day keeps its own full-height hit target, including measured zero.
function activityLine(points, baseline, topY) {
  const segments = [];
  for (const point of points) {
    const previous = segments.at(-1)?.at(-1);
    if (!previous || point.time - previous.time !== 86400000) segments.push([]);
    segments.at(-1).push(point);
  }
  return segments.map((segment) => {
    const coords = segment.map(({ x, y }) => x + ',' + y).join(' ');
    return `<polygon class="activity-area" points="${segment[0].x},${baseline} ${coords} ${segment.at(-1).x},${baseline}"/>
      <polyline class="activity-line" fill="none" points="${coords}"/>`;
  }).join('') + segments.map((segment) => segment.map((p) => `
    <g class="activity-day${segment.length === 1 ? ' isolated' : ''}">
      <line class="activity-guide" x1="${p.x}" y1="${topY}" x2="${p.x}" y2="${baseline}" pointer-events="none"/>
      <rect class="chart-hit" fill="transparent" x="${p.x - p.slot / 2}" y="0" width="${p.slot}" height="${baseline + 6}" data-tip="${escapeHtml(p.tip)}"/>
      <circle cx="${p.x}" cy="${p.y}" r="4" pointer-events="none"/>
    </g>`).join('')).join('');
}

function eventMarks(events, daily, left, slot) {
  if (!events.length) return '';
  const dates = new Set(events.map(event => event.day));
  return daily.map((day, i) => dates.has(day.date)
    ? `<path class="trace-mark" d="M${left + (i + 0.5) * slot} 3 l5 5 -5 5 -5 -5 Z" data-trace="event" data-value="${escapeHtml(JSON.stringify(day.date))}" data-tip="${escapeHtml(day.date + ' · ' + tr('evidence.timeline'))}"/>` : '').join('');
}

export function renderSparkline(daily, metric = 'tokens', { line = false, events = [] } = {}) {
  if (!daily.length) return emptyHtml('empty.history');
  const unavailable = unavailableMetric(daily, metric);
  if (unavailable) return unavailable;
  const valueMetric = metric === 'cost' ? 'cost' : 'tokens';
  const width = line ? 540 : 720;
  const height = 240;
  const values = daily.map((day) => Number(day[valueMetric] || 0));
  const minimum = valueMetric === 'cost' ? 0.0001 : 1;
  const { top, ticks } = yAxisScale(Math.max(minimum, ...values), 4, minimum);
  const { left, right, slot, barW, labels } = chartSlots(daily, width, ticks, valueMetric);
  const pad = { top: 18, right, bottom: 32, left };
  const innerH = height - pad.top - pad.bottom;
  const marks = daily.map((day, index) => {
    const tokens = Number(day.tokens || 0);
    const cost = Number(day.cost || 0);
    const value = Number(day[valueMetric] || 0);
    const h = Math.max(value > 0 ? 2 : 0, (innerH * value) / top);
    const x = pad.left + index * slot + (slot - barW) / 2;
    const y = height - pad.bottom - h;
    const tip = dayTip(day, tokens, cost);
    if (line) {
      if (day[valueMetric] == null || !Number.isFinite(value)) return null;
      return { time: Date.parse(day.date), x: x + barW / 2, y, slot, tip };
    }
    return `<g class="chart-bar"><rect class="bar-seg chart-hit" x="${x}" y="${value > 0 ? y : height - pad.bottom - 2}" width="${barW}" height="${value > 0 ? h : 2}" rx="3" fill="var(--accent)" opacity="${value > 0 ? 0.9 : 0.25}" data-tip="${escapeHtml(tip)}"></rect></g>`;
  });

  return `
    <div class="chart-wrap">
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${line ? escapeHtml(tr('home.activity')) : `${escapeHtml(tr('nav.trends'))} · ${escapeHtml(tr(valueMetric === 'cost' ? 'stats.cost' : 'stats.tokens'))}`}">
        ${renderYAxis({ pad, width, height, top, ticks, labels })}
        <line class="axis-base" x1="${pad.left}" y1="${height - pad.bottom}" x2="${width - pad.right}" y2="${height - pad.bottom}" />
        ${line ? activityLine(marks.filter(Boolean), height - pad.bottom, pad.top) : marks.join('')}
        ${eventMarks(events, daily, left, slot)}${dateLabels(daily, left, slot, width, height - 10)}
      </svg>
    </div>
    ${appState().presentation?.chartDetails?.('activity', daily, valueMetric) || ''}
  `;
}

export function renderHeatmap(daily, metric = 'tokens') {
  if (!daily.length) return emptyHtml('empty.history');
  const unavailable = unavailableMetric(daily, metric);
  if (unavailable) return unavailable;
  const heatMetric = metric === 'cost' ? 'cost' : 'tokens';
  const values = daily.map((day) => heatmapValue(day, heatMetric));
  const max = Math.max(1, ...values);
  const cell = 14;
  const gap = 3;
  const first = daily[0]?.date;
  const startDow = first ? new Date(`${first}T00:00:00Z`).getUTCDay() : 0;
  const weeks = Math.ceil((daily.length + startDow) / 7);
  const left = 38;
  const top = 4;
  const width = left + weeks * (cell + gap) + 8;
  const height = top + 7 * (cell + gap) + 8;
  const weekdayFormatter = new Intl.DateTimeFormat(appState().locale, { weekday: 'short', timeZone: 'UTC' });
  const dowLabels = Array.from({ length: 7 }, (_, index) => weekdayFormatter.format(new Date(Date.UTC(2023, 0, index + 1))))
    .map((label, index) => `<text class="axis-label" x="${left - 5}" y="${top + index * (cell + gap) + cell - 2}" text-anchor="end">${escapeHtml(label)}</text>`)
    .join('');
  const cells = daily.map((day, index) => {
    const pos = index + startDow;
    const week = Math.floor(pos / 7);
    const dow = pos % 7;
    const tokens = Number(day.tokens || 0);
    const cost = Number(day.cost || 0);
    const value = heatmapValue(day, heatMetric);
    const ratio = value / max;
    const level = value <= 0 ? 0 : ratio < 0.25 ? 1 : ratio < 0.5 ? 2 : ratio < 0.75 ? 3 : 4;
    const x = left + week * (cell + gap);
    const y = top + dow * (cell + gap);
    const tip = dayTip(day, tokens, cost);
    return `<rect class="heat heat-${heatMetric} lvl-${level} chart-hit" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" data-tip="${escapeHtml(tip)}"></rect>`;
  }).join('');
  return `
    <div class="chart-wrap chart-wrap-heat">
      <svg class="chart-svg chart-svg-heat" style="min-width:${Math.max(320, width)}px;height:${height + 12}px" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(tr('home.summary'))}">
        ${dowLabels}
        ${cells}
      </svg>
    </div>
    ${appState().presentation?.chartDetails?.('heatmap', daily, heatMetric) || ''}
  `;
}

function trendSeriesLabel(stackBy, key) {
  if (key === '__other__') return tr('analysis.other');
  return stackBy === 'model' ? key : clientLabel(key);
}

function incompleteSeries(daily, property, metric) {
  if (!appState().presentation?.preserveHistoryGaps || metric === 'tokens') return false;
  // A known daily reading can have an incomplete breakdown. Check before
  // collapsing "Other", which would turn missing contributions into zeros.
  const field = metric === 'activeTime' ? 'activeTimeMs' : metric;
  return daily.some(day => {
    const rows = Object.values(day[property] || {});
    return (!rows.length && day[field] > 0) || rows.some(row => row?.[field] == null || !Number.isFinite(Number(row[field])));
  });
}

export function renderStackedBars(daily, stackBy, metric = 'tokens', events = []) {
  if (!daily.length) return emptyHtml('empty.history');
  const unavailable = unavailableMetric(daily, metric);
  if (unavailable) return unavailable;
  const property = stackBy === 'model' ? 'perModel' : 'perClient';
  if (incompleteSeries(daily, property, metric)) daily = daily.map(day => ({ ...day, [property]: {} }));
  const collapsed = topNWithOther(daily, stackBy, 8, metric);
  if (collapsed.totalKeys > 8) {
    daily = collapsed.days.map((day) => ({
      ...day,
      [property]: Object.fromEntries(collapsed.keys.map((key) => [key, {
        tokens: metric === 'tokens' ? day.values[key] : 0,
        cost: metric === 'cost' ? day.values[key] : 0,
        activeTimeMs: metric === 'activeTime' ? day.values[key] : 0
      }]))
    }));
  }
  const width = 760;
  const height = 280;
  const seriesKeys = new Map();
  for (const day of daily) {
    const map = stackBy === 'model' ? (day.perModel || {}) : (day.perClient || {});
    for (const [key, value] of Object.entries(map)) {
      const amount = trendValue(value, metric);
      if (amount > 0) seriesKeys.set(key, (seriesKeys.get(key) || 0) + amount);
    }
  }
  let topKeys = [...seriesKeys.entries()]
    .sort((a, b) => {
      if (a[0] === '__other__') return 1;
      if (b[0] === '__other__') return -1;
      return b[1] - a[1] || a[0].localeCompare(b[0]);
    })
    .slice(0, collapsed.totalKeys > 8 ? 9 : 8)
    .map(([key]) => key);
  const useTotalsFallback = topKeys.length === 0;
  if (useTotalsFallback) {
    topKeys = ['total'];
    for (const day of daily) {
      const amount = trendValue(day, metric);
      if (amount > 0) seriesKeys.set('total', (seriesKeys.get('total') || 0) + amount);
    }
  }

  const dayTotals = daily.map((day) => {
    if (useTotalsFallback) return trendValue(day, metric);
    const map = stackBy === 'model' ? (day.perModel || {}) : (day.perClient || {});
    return topKeys.reduce((sum, key) => sum + trendValue(map[key], metric), 0);
  });
  const minimum = metric === 'cost' ? 0.0001 : 1;
  const { top, ticks } = yAxisScale(Math.max(...dayTotals, minimum), 4, minimum);
  const { left, right, slot, barW, labels } = chartSlots(daily, width, ticks, metric);
  const pad = { top: 18, right, bottom: 36, left };
  const palette = [
    '--chart-series-1',
    '--chart-series-2',
    '--chart-series-3',
    '--chart-series-4',
    '--chart-series-5',
    '--chart-series-6',
    '--chart-series-7',
    '--chart-series-8'
  ];
  let paletteIndex = 0;
  const colorMap = Object.fromEntries(topKeys.map((key) => {
    if (useTotalsFallback) return [key, 'var(--accent)'];
    if (key === '__other__') return [key, 'var(--chart-series-other)'];
    const token = palette[paletteIndex % palette.length];
    paletteIndex += 1;
    return [key, `var(${token})`];
  }));
  const requestedIsolate = String(appState().trendsIsolatedSeries || '');
  const activeIsolated = !useTotalsFallback && requestedIsolate && topKeys.includes(requestedIsolate) ? requestedIsolate : '';

  const details = appState().presentation?.chartDetails;
  const series = details && !useTotalsFallback ? [] : null;
  const aggregateLabel = appState().presentation?.preserveHistoryGaps ? tr('trends.allUsage') : tr('stats.tokens');
  const bars = daily.map((day, index) => {
    const map = useTotalsFallback
      ? { total: day }
      : (stackBy === 'model' ? (day.perModel || {}) : (day.perClient || {}));
    let y = height - pad.bottom;
    const x = pad.left + index * slot + (slot - barW) / 2;
    const barsForDay = [];
    const tipLines = [];
    for (const key of topKeys) {
      const amount = trendValue(map[key], metric);
      if (amount <= 0) continue;
      const h = Math.max(1, ((height - pad.top - pad.bottom) * amount) / top);
      y -= h;
      const label = useTotalsFallback
        ? aggregateLabel
        : trendSeriesLabel(stackBy, key);
      tipLines.push(`${label}: ${formatTrendValue(amount, metric)}`);
      const isDimmed = Boolean(activeIsolated && key !== activeIsolated);
      barsForDay.push(`<rect class="bar-seg chart-hit${isDimmed ? ' is-dimmed' : ''}" x="${x}" y="${y}" width="${barW}" height="${h}" fill="${colorMap[key]}"${isDimmed ? ' opacity="0.2"' : ''} data-series-key="${escapeHtml(key)}" data-tip="${escapeHtml(tipText([day.date || '', `${label}: ${formatTrendValue(amount, metric)}`]))}"></rect>`);
    }
    const total = dayTotals[index];
    series?.push(tipLines);
    const totalTip = details && day.analysisUnknown ? tipText([day.date, tr('data.unavailable')]) : tipText([
      day.date || '',
      formatTrendValue(total, metric) + (details && metric === 'tokens' ? ' ' + tr('stats.tokens') : ''),
      (details ? metric !== 'cost' && day.cost != null : Number(day.cost || 0)) ? formatCost(day.cost, appState().prefs.currency) : '',
      ...(!details || !useTotalsFallback ? tipLines : [])
    ]);
    // Full-height invisible hit area so empty days and gaps still show the day total.
    const dayHitArea = `<rect class="chart-hit chart-hit-day" x="${pad.left + index * slot}" y="${pad.top}" width="${slot}" height="${height - pad.top - pad.bottom}" fill="transparent" data-tip="${escapeHtml(totalTip)}"></rect>`;
    const barGroup = barsForDay.length ? `<g class="chart-bar">${barsForDay.join('')}</g>` : '';
    return `${dayHitArea}${barGroup}`;
  }).join('');



  const legendTotal = topKeys.reduce((sum, seriesKey) => sum + (seriesKeys.get(seriesKey) || 0), 0);
  const legend = topKeys.map((key, index) => {
    const amount = seriesKeys.get(key) || 0;
    const percent = legendTotal ? (amount / legendTotal) * 100 : 0;
    const isIsolated = activeIsolated === key;
    const isDimmed = Boolean(activeIsolated && !isIsolated);
    const label = useTotalsFallback ? aggregateLabel : trendSeriesLabel(stackBy, key);
    return `
      <li class="trend-rank-item">
        <button type="button" class="trend-rank-row${isIsolated ? ' is-isolated' : isDimmed ? ' is-dimmed' : ''}"${useTotalsFallback ? ' disabled' : ` data-isolate-series="${escapeHtml(key)}" aria-pressed="${isIsolated ? 'true' : 'false'}"`}>
          <span class="trend-rank-index">${index + 1}</span>
          <span class="swatch" style="background:${colorMap[key]}"></span>
          <span class="trend-rank-name" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
          <span class="trend-rank-value">${escapeHtml(formatTrendValue(amount, metric))}</span>
          <span class="trend-rank-share">${escapeHtml(formatSharePercent(percent))}</span>
        </button>
      </li>
    `;
  }).join('');

  return `
    <div class="trend-chart-layout">
      <div class="chart-wrap trend-plot">
        <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(tr('nav.trends'))} · ${escapeHtml(tr(stackBy === 'model' ? 'nav.model' : 'nav.tool'))}">
          ${renderYAxis({ pad, width, height, top, ticks, labels })}
          <line class="axis-base" x1="${pad.left}" y1="${height - pad.bottom}" x2="${width - pad.right}" y2="${height - pad.bottom}" />
          ${bars}
          ${eventMarks(events, daily, left, slot)}${dateLabels(daily, left, slot, width, height - 12)}
        </svg>
      </div>
      <aside class="trend-ranking" aria-label="${escapeHtml(stackBy === 'model' ? tr('nav.model') : tr('nav.tool'))}">
        <div class="trend-ranking-head">
          <h3>${escapeHtml(stackBy === 'model' ? tr('nav.model') : tr('nav.tool'))}</h3>
          ${activeIsolated ? `<fluent-button appearance="transparent" type="button" data-clear-isolate-series>${escapeHtml(tr('analysis.showAllSeries'))}</fluent-button>` : ''}
        </div>
        ${!useTotalsFallback && topKeys.length > 1 ? `<p class="trend-ranking-hint">${escapeHtml(tr('analysis.isolateSeriesHint'))}</p>` : ''}
        <ol>${legend || `<li>${emptyHtml('empty.history')}</li>`}</ol>
      </aside>
    </div>
    ${details?.('trend', daily, metric, dayTotals, series) || ''}
  `;
}

function renderTrendBreakdownTable(daily, stackBy, metric) {
  const preserve = appState().presentation?.preserveHistoryGaps;
  const sourceKey = stackBy === 'model' ? 'perModel' : 'perClient';
  const totals = new Map();
  for (const day of daily) {
    for (const [key, value] of Object.entries(day?.[sourceKey] || {})) {
      const row = totals.get(key) || { tokens: 0, cost: 0, activeTimeMs: null };
      if (preserve && value?.cost == null) row.missingCost = true;
      if (preserve && value?.activeTimeMs == null) row.missingTime = true;
      row.tokens += Number(value?.tokens || 0);
      row.cost += Number(value?.cost || 0);
      if (value && Object.hasOwn(value, 'activeTimeMs')) {
        row.activeTimeMs = Number(row.activeTimeMs || 0) + Number(value.activeTimeMs || 0);
      }
      totals.set(key, row);
    }
  }

  const hasSeriesMetric = [...totals.values()].some((row) => trendValue(row, metric) > 0);
  if (!hasSeriesMetric) {
    const aggregate = daily.reduce((row, day) => ({
      tokens: row.tokens + Number(day?.tokens || 0),
      cost: row.cost + Number(day?.cost || 0),
      activeTimeMs: row.activeTimeMs + Number(day?.activeTimeMs || 0)
    }), { tokens: 0, cost: 0, activeTimeMs: 0 });
    totals.clear();
    aggregate.missingCost = missingReadings(daily, 'cost');
    aggregate.missingTime = missingReadings(daily, 'activeTimeMs');
    totals.set('', aggregate);
  }

  const rows = [...totals.entries()]
    .sort((a, b) => trendValue(b[1], metric) - trendValue(a[1], metric) || a[0].localeCompare(b[0]));
  const totalMetric = rows.reduce((sum, [, row]) => sum + trendValue(row, metric), 0);
  const partialTotal = hasSeriesMetric ? incompleteSeries(daily, sourceKey, metric)
    : metric !== 'tokens' && missingReadings(daily, metric === 'activeTime' ? 'activeTimeMs' : metric);
  const label = stackBy === 'model' ? tr('nav.model') : tr('nav.tool');
  const title = tr('trends.tableTitle', { group: label });
  const rowHtml = rows.map(([key, row]) => {
    const value = trendValue(row, metric);
    const share = totalMetric > 0 ? (value / totalMetric) * 100 : 0;
    const name = key ? trendSeriesLabel(stackBy, key) : tr('trends.allUsage');
    return '<tr><th scope="row">' + escapeHtml(name)
      + '</th><td>' + escapeHtml(formatNumber(row.tokens))
      + '</td><td>' + (row.missingCost ? '—' : escapeHtml(formatCost(row.cost, appState().prefs.currency)))
      + '</td><td>' + (row.missingTime || row.activeTimeMs == null ? '—' : escapeHtml(formatDuration(row.activeTimeMs)))
      + '</td><td>' + (partialTotal ? '—' : escapeHtml(formatSharePercent(share))) + '</td></tr>';
  }).join('');
  const body = '<div class="trends-table-wrap" tabindex="0" aria-label="' + escapeHtml(title) + '">'
    + '<table class="trends-breakdown-table"><thead><tr>'
    + '<th scope="col">' + escapeHtml(label) + '</th>'
    + '<th scope="col">' + escapeHtml(tr('stats.tokens')) + '</th>'
    + '<th scope="col">' + escapeHtml(tr('stats.cost')) + '</th>'
    + '<th scope="col">' + escapeHtml(tr('home.activeTime')) + '</th>'
    + '<th scope="col">' + escapeHtml(tr('trends.share')) + '</th>'
    + '</tr></thead><tbody>' + rowHtml + '</tbody></table></div>';
  return panel(title, body, tr(metric === 'activeTime' ? 'home.activeTime' : metric === 'cost' ? 'stats.cost' : 'stats.tokens'));
}

export function renderTrends() {
  const deviceId = String(appState().prefs.deviceFilter || '').trim();
  const devices = appState().stats?.devices || [];
  const history = historySource();
  const historyLoading = appState().historyLoading
    && !history
    && appState().historyLoadingDeviceId === deviceId;
  const historyError = appState().historyError
    && appState().historyErrorDeviceId === deviceId;
  const rangeLimit = appState().prefs.trendsRange === 'all' ? 0 : appState().prefs.trendsRange;
  const unfilteredRangeDaily = historyLoading || historyError ? [] : historyDaily(history, rangeLimit);
  const historyAnalysis = filterHistoryForAnalysis(history, appState().prefs, { custom: Boolean(appState().customPeriod) });
  const scopedHistory = { ...history, daily: historyAnalysis.daily };
  const daily = historyLoading || historyError
    ? []
    : historyDaily(scopedHistory, rangeLimit);
  const events = appState().trace ? buildTrace(appState(), viewHelper('activePeriod')(), new Date(), daily)?.events || [] : [];
  const hasHistory = daily.length > 0 && historyAnalysis.available;
  const trendMetric = ['tokens', 'cost', 'activeTime'].includes(appState().prefs.trendsMetric) ? appState().prefs.trendsMetric : 'tokens';
  const activeTimeUnavailable = trendMetric === 'activeTime' && !historyAnalysis.activeTimeAvailable;
  const rangeSummary = daily.reduce((summary, day) => ({
    tokens: summary.tokens + Number(day?.tokens || 0),
    cost: summary.cost + Number(day?.cost || 0),
    activeTime: summary.activeTime + Number(day?.activeTimeMs || 0)
  }), { tokens: 0, cost: 0, activeTime: 0 });
  // Reserve the same rows across a device switch without showing the old
  // device's counters (or presenting missing values as zero).
  const missingCost = missingReadings(daily, 'cost');
  const missingTime = !historyAnalysis.activeTimeAvailable || missingReadings(daily, 'activeTimeMs');
  const trendSummary = historyLoading || hasHistory ? `<div class="usage-metric-strip trend-summary">
    ${usageMetricCard(tr('home.activeDays'), historyLoading ? '—' : formatNumber(daily.filter((day) => Number(day?.tokens || 0) > 0 || Number(day?.cost || 0) > 0).length))}
    ${usageMetricCard(tr('stats.tokens'), historyLoading ? '—' : formatNumber(rangeSummary.tokens))}
    ${usageMetricCard(tr('stats.cost'), historyLoading || missingCost ? '—' : formatCost(rangeSummary.cost, appState().prefs.currency))}
    ${usageMetricCard(tr('home.activeTime'), historyLoading || missingTime ? '—' : formatDuration(rangeSummary.activeTime))}
  </div>` : '';
  const selectedDevice = devices.find((device) => String(device.deviceId || '') === deviceId);
  const deviceOptions = [
    `<fluent-option value="${ALL_DEVICES_OPTION_VALUE}"${deviceId ? '' : ' selected'}>${escapeHtml(tr('filters.allDevices'))}</fluent-option>`,
    ...devices.map((device) => `<fluent-option value="${escapeHtml(deviceOptionValue(device.deviceId || ''))}"${String(device.deviceId || '') === deviceId ? ' selected' : ''}>${escapeHtml(device.hostname || device.deviceId || tr('devices.title'))}</fluent-option>`)
  ].join('');
  const trendSelect = (key, label, value, options) => '<label class="field trends-filter-group"><span>'
    + escapeHtml(label)
    + '</span><fluent-dropdown data-trends-setting="' + key + '" aria-label="' + escapeHtml(label) + '">'
    + '<fluent-listbox>' + options.map(([optionValue, optionLabel]) => '<fluent-option value="' + escapeHtml(optionValue) + '"'
      + (String(optionValue) === String(value) ? ' selected' : '')
      + '>' + escapeHtml(optionLabel) + '</fluent-option>').join('') + '</fluent-listbox>'
    + '</fluent-dropdown></label>';
  const historyContent = historyLoading
    ? `<div class="history-load-status trend-loading" role="status"><fluent-spinner size="small">${escapeHtml(tr('loading'))}</fluent-spinner><span>${escapeHtml(tr('loading'))}</span></div>`
    : historyError
      ? `<div class="history-load-status" role="alert"><span>${escapeHtml(tr('error.generic'))}</span><fluent-button appearance="transparent" type="button" data-retry-history>${escapeHtml(tr('actions.retry'))}</fluent-button></div>`
      : !historyAnalysis.available
        ? `<div class="empty-inline" role="status">${escapeHtml(tr('analysis.historyProjectUnavailable'))}</div>`
        : activeTimeUnavailable
          ? `<div class="empty-inline" role="status">${escapeHtml(tr('analysis.historyActiveTimeUnavailable'))}</div>`
          : hasHistory ? renderStackedBars(daily, appState().prefs.trendsStack, trendMetric, events) + traceTimeline(events) : emptyHtml('empty.history');
  const historyFilterNotice = historyAnalysis.partial && hasAnalysisFilters(appState().prefs) && !appState().customPeriod
    ? `<div class="page-notice" role="note">${escapeHtml(tr('analysis.historyPartial'))}</div>`
    : '';
  return `
    <div class="trends-toolbar" role="group" aria-label="${tr('nav.trends')}">
      <label class="field trends-device-filter"><span>${escapeHtml(tr('trends.device'))}</span><fluent-dropdown data-trends-device aria-label="${escapeHtml(tr('trends.device'))}" title="${escapeHtml(selectedDevice?.hostname || selectedDevice?.deviceId || tr('filters.allDevices'))}"><fluent-listbox>${deviceOptions}</fluent-listbox></fluent-dropdown></label>
      ${trendSelect('trendsRange', tr('trends.range'), appState().prefs.trendsRange, ['7', '30', '90', '365', 'all'].map((range) => [range, range === 'all' ? tr('trends.range.all') : tr('trends.range.days', { count: range })]))}
      ${trendSelect('trendsMetric', tr('trends.metric'), trendMetric, [['tokens', tr('stats.tokens')], ['cost', tr('stats.cost')], ['activeTime', tr('home.activeTime')]])}
      ${trendSelect('trendsStack', tr('trends.stack'), appState().prefs.trendsStack === 'model' ? 'model' : 'client', [['client', tr('trends.stack.client')], ['model', tr('trends.stack.model')]])}
      ${renderAnalysisFilterTrigger({ includeProject: false })}
    </div>
    ${renderAnalysisScopeBar({ compact: true, hideWhenIdle: true, showTrigger: false, includeProject: false, historyDailyRows: unfilteredRangeDaily })}
    ${renderHistoryScopeNotice()}
    ${historyFilterNotice}
    ${trendSummary}
    ${panel(tr('nav.trends'), historyContent, hasHistory ? `${daily[0].date} – ${daily.at(-1).date}` : selectedDevice?.hostname || '')}
    ${hasHistory && !activeTimeUnavailable ? renderTrendBreakdownTable(daily, appState().prefs.trendsStack === 'model' ? 'model' : 'client', trendMetric) : ''}
  `;
}
