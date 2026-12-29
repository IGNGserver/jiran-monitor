import { quotaSummary, reportedAmount } from '../core/overviewModel.js';
// Overview view: the fleet summary a user lands on.
//
// Extracted from app.js so a view can be read and tested on its own. Renders from
// the app's shared state; anything host-specific goes through transport/.

import { rangeStatus, panel } from './sections.js';
import {
  formatCompact,
  formatCost,
  formatCredits,
  formatNumber,
  formatReset,
  formatSharePercent
} from '../core/format.js';
import {
  clampHomeLimitAccountCount,
  clientLabel,
  countActiveDays,
  devicePlatformLabel,
  deviceRows,
  historyDaily,
  limitAttentionLevel,
  limitCards,
  limitRemainingTone,
  lowestMeterWindow,
  quotaAttentionLevel,
  modelRows,
  toolRows
} from '../core/data.js';
import { tr, escapeHtml, appState, toolIconHtml, viewHelper } from '../core/viewContext.js';
import { traceBadge } from './trace.js';
import { historySource, renderSparkline, renderHeatmap, renderHistoryScopeNotice } from './trends.js';
import { formatLimitBadge, formatLimitHint, groupAntigravityWindows, localizeWindowLabel } from './limits.js';
import { renderAnalysisScopeBar } from './analysis.js';
import { filterHistoryForAnalysis, filterPeriodByAnalysis, hasAnalysisFilters } from '../core/analysis.js';

const emptyHtml = (key) => viewHelper('emptyHtml')(key);
const viewStats = (...args) => viewHelper('viewStats')(...args);
const activePeriod = (...args) => viewHelper('activePeriod')(...args);
const formatDuration = (...args) => viewHelper('formatDuration')(...args);
const uiIcon = (...args) => viewHelper('uiIcon')(...args);
const segButtons = (...args) => viewHelper('segButtons')(...args);
const renderCompletenessNotice = (...args) => viewHelper('renderCompletenessNotice')(...args);

export function homeDeviceRows(stats, { preserveMissingCosts = false } = {}) {
  const devicePeriod = appState().customPeriod ? 'today' : appState().prefs.period;
  return deviceRows(stats, devicePeriod).map((row) => {
    const period = row.periods[devicePeriod];
    if (!hasAnalysisFilters(appState().prefs) || appState().customPeriod) {
      return preserveMissingCosts && period?.costUsd == null ? { ...row, cost: null } : row;
    }
    const scoped = filterPeriodByAnalysis(period || {}, appState().prefs);
    return { ...row, value: Number(scoped.totalTokens || 0),
      cost: preserveMissingCosts && scoped.costUsd == null ? null : Number(scoped.costUsd || 0) };
  }).sort((a, b) => b.value - a.value).slice(0, 5);
}

function homeMeter(remaining, tone, stale) {
  const pct = remaining == null ? 0 : Math.max(0, Math.min(100, Math.round(remaining)));
  const text = remaining == null ? '—' : appState().presentation?.remainingLabel?.(pct) ?? `${pct}%`;
  return {
    value: `<span class="home-limit-val remaining-tone-${tone}">${escapeHtml(text)}</span>`,
    bar: `<div class="home-limit-bar meter-${tone}${stale ? ' meter-stale' : ''}"><span style="width:${pct}%"></span></div>`
  };
}

// The account minimum determines priority, but each independent pool has
// its own limiting window. Keep that window's cadence beside its reading.
export function antigravityReadings(card) {
  if (card.provider !== 'antigravity') return [];
  const windows = card.windows.filter(w => w.showMeter && w.remaining != null);
  if (!windows.length) return [];
  const grouped = groupAntigravityWindows(windows);
  const rows = (grouped?.groups || []).map(({ title, items }) => {
    const window = lowestMeterWindow(items);
    return { title, cadence: window.displayLabel, remaining: window.remaining };
  });
  for (const window of grouped?.ungrouped ?? windows) {
    rows.push({ title: localizeWindowLabel(window), remaining: window.remaining });
  }
  return rows;
}

function renderAntigravityMeters(card) {
  const rows = antigravityReadings(card);
  if (!rows.length) return '';
  return `<div class="home-limit-pools">${rows.map(({ title, cadence, remaining }) => {
    const meter = homeMeter(remaining, limitRemainingTone(remaining), card.stale);
    return `<div class="home-limit-pool">
      <span>${escapeHtml(title)}${cadence ? ` <span class="muted">${escapeHtml(cadence)}</span>` : ''}</span>
      ${meter.bar}${meter.value}
    </div>`;
  }).join('')}</div>`;
}

// A stale reading must not promise a reset or present an old percentage as current.
export function overviewAlert(cards, locale) {
  const attention = cards.filter(card => quotaAttentionLevel(card) !== 'none');
  const card = attention.find(item => quotaAttentionLevel(item) === 'critical') || attention[0];
  if (!card) return null;
  const hint = formatLimitHint(card);
  const summary = quotaSummary(card, clientLabel(card.provider), hint);
  const limiting = hint ? [] : antigravityReadings(card).filter(row => row.remaining === card.lowestRemaining);
  const scope = limiting.map(row => [row.title, row.cadence].filter(Boolean).join(' ')).join(' · ');
  const detail = hint || (card.lowestRemaining == null ? '' :
    tr('limits.remainingPercent', { percent: Math.round(card.lowestRemaining) }));
  return {
    critical: quotaAttentionLevel(card) === 'critical',
    message: [!summary.duplicate && summary.provider, card.name, scope, detail,
      limiting.length <= 1 && summary.reset && tr('limits.reset') + ' ' + formatReset(summary.reset, locale),
      attention.length > 1 && tr('limits.attentionSummary', { count: attention.length })
    ].filter(Boolean).join(' · ')
  };
}

export function renderHome({ groupActivity = false } = {}) {
  const period = activePeriod();
  const stats = viewStats();
  const costs = appState().presentation?.reportedCosts;
  const top = (rows, prices) => costs ? costs(rows.slice(0, 5), prices) : rows.slice(0, 5);
  const rowCost = row => costs && row.cost === null ? '—' : formatCost(row.cost, appState().prefs.currency);
  const tools = top(toolRows(period), period.clientCosts);
  const models = top(modelRows(period), period.modelCosts);
  const devices = homeDeviceRows(stats, { preserveMissingCosts: Boolean(costs) });
  const allLimits = limitCards(stats, appState().locale);
  const alert = appState().presentation?.compactLayout && overviewAlert(allLimits, appState().locale);
  const attentionLimits = allLimits.filter((card) => quotaAttentionLevel(card) !== 'none');
  const hasCriticalAttention = attentionLimits.some((card) => quotaAttentionLevel(card) === 'critical');
  const limits = allLimits
    .slice()
    .sort((a, b) => {
      const rank = (card) => {
        const level = quotaAttentionLevel(card);
        if (level === 'critical') return 0;
        if (level === 'warn' || card.stale) return 1;
        if (limitRemainingTone(card.lowestRemaining) === 'warn') return 2;
        return 3;
      };
      return rank(a) - rank(b) || String(a.name || '').localeCompare(String(b.name || ''));
    })
    .slice(0, clampHomeLimitAccountCount(appState().prefs.homeLimitAccountCount, 3));
  const history = historySource();
  const historyAnalysis = filterHistoryForAnalysis(history, appState().prefs, { custom: Boolean(appState().customPeriod) });
  const scopedHistory = { ...history, daily: historyAnalysis.daily };
  const daily = historyDaily(scopedHistory, 14);
  const heatDaily = historyDaily(scopedHistory, 90);
  const historyDeviceId = String(appState().prefs.deviceFilter || '').trim();
  const historyPending = Boolean(historyDeviceId)
    && appState().historyLoading
    && appState().historyLoadingDeviceId === historyDeviceId;
  const historyError = appState().historyError
    && appState().historyErrorDeviceId === historyDeviceId;
  const hasHistory = daily.length > 0 && historyAnalysis.available;
  const heatMetric = appState().prefs.heatmapMetric === 'tokens' ? 'tokens' : 'cost';
  const activeDaysWindow = appState().prefs.activeDaysWindow === 'year' ? 'year' : 'all';
  const scopedSummary = hasAnalysisFilters(appState().prefs) && !appState().customPeriod;
  const summary = scopedSummary ? null : history?.summary || null;
  const displayActiveDays = hasHistory ? countActiveDays(historyAnalysis.daily, activeDaysWindow) : null;
  const summaryActiveDays = Number(summary?.activeDays);
  const activeDaysValue = scopedSummary
    ? displayActiveDays
    : activeDaysWindow === 'year'
      ? displayActiveDays
      : (Number.isFinite(summaryActiveDays) ? summaryActiveDays : displayActiveDays);

  const totalTokens = Math.max(1, period.totalTokens || 0);

  // Tools: interactive visual proportion bars with client icons
  const toolsBody = tools.length
    ? `<div class="stack">${tools.map((row) => {
        const pct = (row.value / totalTokens) * 100;
        const credits = formatCredits(row.credits);
        const creditsText = credits ? ` · ${credits} ${tr('stats.credits')}` : '';
        return `
          <fluent-button appearance="secondary" type="button" class="home-interactive-row" data-jump-view="tool" data-jump-tool="${escapeHtml(row.key)}">
            <div class="row">
              <div class="row-main">
                ${toolIconHtml(row.key)}
                <div class="row-copy">
                  <div class="row-name">${escapeHtml(row.name)}</div>
                  <div class="row-sub">${row.value > 0 ? `${escapeHtml(formatSharePercent(pct))} · ${escapeHtml(rowCost(row))}` : ''}${creditsText ? escapeHtml(creditsText) : ''}</div>
                </div>
              </div>
              <div class="row-metrics">
                <div class="row-value">${row.value > 0 ? escapeHtml(formatCompact(row.value)) : escapeHtml(`${credits} ${tr('stats.credits')}`)}</div>
              </div>
            </div>
            <div class="share-meter"><span style="width:${Math.max(0, Math.min(100, pct))}%; background:${row.color}"></span></div>
          </fluent-button>
        `;
      }).join('')}</div>`
    : emptyHtml('empty.usage');

  // Models: interactive visual proportion bars with model colors
  const modelsBody = models.length
    ? `<div class="stack">${models.map((row) => {
        const pct = (row.value / totalTokens) * 100;
        return `
          <fluent-button appearance="secondary" type="button" class="home-interactive-row" data-select-model="${escapeHtml(row.key)}" data-jump-view="usage" data-jump-usage-tab="models">
            <div class="row">
              <div class="row-main">
                <span class="swatch" style="background:${row.color}"></span>
                <div class="row-copy">
                  <div class="row-name">${escapeHtml(row.name)}</div>
                  <div class="row-sub">${escapeHtml(formatSharePercent(pct))} · ${rowCost(row)}</div>${traceBadge(appState().trace?.models.get(row.key), true)}
                </div>
              </div>
              <div class="row-metrics">
                <div class="row-value">${formatCompact(row.value)}</div>
              </div>
            </div>
            <div class="share-meter"><span style="width:${Math.max(0, Math.min(100, pct))}%; background:${row.color}"></span></div>
          </fluent-button>
        `;
      }).join('')}</div>`
    : emptyHtml('empty.usage');

  // Devices: cards with status & quick jump
  const devicesBody = devices.length
    ? `<div class="stack">${devices.map((row) => `
        <fluent-button appearance="secondary" type="button" class="home-interactive-row" data-jump-view="device" data-jump-device="${escapeHtml(row.key)}">
          <div class="row">
            <div class="row-main">
              <span class="swatch" style="background:${row.color}"></span>
              <div class="row-copy">
                <div class="row-name">${escapeHtml(row.name)}</div>
                <div class="row-sub">${escapeHtml(row.platformDisplay || devicePlatformLabel(row.platform, row.osName, row.osVersion))}${row.stale ? ` · ${escapeHtml(tr('devices.stale'))}` : ''}</div>
              </div>
            </div>
            <div class="row-metrics">
              <div class="row-value">${formatCompact(row.value)}</div>
              <div class="row-cost">${rowCost(row)}</div>
            </div>
          </div>
        </fluent-button>
      `).join('')}</div>`
    : emptyHtml('empty.usage');

  // Limits: graphical cards with progress bars and remaining tone
  const attentionBanner = attentionLimits.length
    ? `<div class="home-attention-bar${hasCriticalAttention ? ' is-critical' : ''}" role="status"><span class="home-attention-bar-copy">${uiIcon('warning')}<span>${escapeHtml(tr('limits.attentionSummary', { count: attentionLimits.length }))}</span></span></div>`
    : '';
  const limitsBody = limits.length
    ? `${attentionBanner}<div class="home-limits-grid">${limits.map((card) => {
        const attention = limitAttentionLevel(card);
        const isAbnormal = attention !== 'none';
        const remaining = card.lowestRemaining;
        const tone = isAbnormal
          ? (attention === 'critical' ? 'critical' : 'warn')
          : (remaining == null ? 'unknown' : limitRemainingTone(remaining));
        const pools = renderAntigravityMeters(card);
        const amount = reportedAmount(card);
        const meter = card.isReported && remaining == null
          ? { value: amount ? `<span class="row-value">${escapeHtml(amount)}</span>` : '', bar: '' }
          : pools ? { value: '', bar: pools } : homeMeter(remaining, tone, card.stale);
        const badgeHtml = isAbnormal ? formatLimitBadge(card) : '';
        const hintText = isAbnormal ? formatLimitHint(card) : '';
        const summary = quotaSummary(card, clientLabel(card.provider), hintText);
        if (pools) summary.reset = null;
        const subParts = (appState().presentation?.quotaLines?.(summary, reset =>
          tr('limits.reset') + ' ' + formatReset(reset, appState().locale))
          ?? [summary.provider, summary.detail]).filter(Boolean);
        const cardClass = `home-limit-card${isAbnormal ? ` has-attention attention-${attention}` : ''}`;
        return `
          <fluent-button appearance="secondary" type="button" class="${cardClass}" data-jump-view="accounts"${hintText ? ` title="${escapeHtml(hintText)}"` : ''}>
            <div class="home-limit-head">
              <div class="home-limit-identity">
                ${toolIconHtml(card.provider)}
                <span class="home-limit-name">${escapeHtml(card.name)}</span>
              </div>
              ${badgeHtml || meter.value ? `<div class="home-limit-trail">${badgeHtml}${meter.value}</div>` : ''}
            </div>
            ${meter.bar}
            ${subParts.length ? `<div class="home-limit-sub${hintText ? ' home-limit-sub-hint' : ''}">${escapeHtml(subParts.join(' · '))}</div>` : ''}
          </fluent-button>
        `;
      }).join('')}</div>`
    : emptyHtml('empty.limits');

  const activeTime = Number(summary?.activeTimeMs || 0);
  const completeness = renderCompletenessNotice(stats, appState().prefs.period);

  const viewAllAction = (targetView) => `<fluent-button appearance="secondary" type="button" class="panel-head-action" data-jump-view="${targetView}"><span>${tr(`nav.${targetView}`)}</span>${uiIcon('arrowUpRight')}</fluent-button>`;

  const stat = (key, value) => `<div class="home-pill"><span class="home-pill-label">${tr(key)}${groupActivity ? '' : ':'}</span><span class="home-pill-val">${escapeHtml(String(value))}</span></div>`;
  const activeDays = stat('home.activeDays', formatNumber(activeDaysValue));
  const highlights = scopedSummary ? '' : [
    stat('home.streak', formatNumber(summary?.currentStreak || 0) + 'd'),
    stat('home.peakDay', formatCompact(summary?.peakDayTokens || 0)),
    activeTime > 0 ? stat('home.activeTime', formatDuration(activeTime)) : ''
  ].join('');
  const windowPicker = `<fluent-radio-group class="seg" name="activeDaysWindow" data-selection="activeDaysWindow" value="${activeDaysWindow}" orientation="horizontal" aria-label="${tr('home.activeDaysWindow')}">
          ${segButtons([['all', tr('home.activeDaysWindow.all')], ['year', tr('home.activeDaysWindow.year')]], activeDaysWindow, 'active-days-window')}
        </fluent-radio-group>`;
  const sparklineHeader = hasHistory && !groupActivity ? `
    <div class="home-sparkline-head">
      <div class="home-sparkline-pills">${activeDays}${highlights}</div>
      <div class="home-sparkline-controls">${windowPicker}${viewAllAction('trends')}</div>
    </div>
  ` : '';

  const historyNotice = !historyAnalysis.available
    ? `<div class="empty-inline" role="status">${escapeHtml(tr('analysis.historyProjectUnavailable'))}</div>`
    : historyAnalysis.partial
      ? `<div class="page-notice" role="note">${escapeHtml(tr('analysis.historyPartial'))}</div>`
      : '';
  const historyStateBlock = historyPending
    ? `<div class="history-load-status" role="status"><fluent-spinner size="small">${tr('loading')}</fluent-spinner><span>${tr('loading')}</span></div>`
    : historyError
      ? `<div class="history-load-status" role="alert"><span>${escapeHtml(tr('error.generic'))}</span><fluent-button appearance="transparent" type="button" data-retry-history>${tr('actions.retry')}</fluent-button></div>`
      : historyNotice || `<div class="empty-inline" role="status">${tr('empty.history')}</div>`;
  const sparklineBlock = hasHistory
    ? `${historyNotice}${sparklineHeader}${renderSparkline(daily, 'tokens', { line: appState().presentation?.activityChart === 'line' })}`
    : historyStateBlock;

  const heatmapBody = heatDaily.length
    ? `
      <div class="toolbar-row">
        ${groupActivity ? `<span class="panel-meta tiny">${escapeHtml(tr('trends.range.days', { count: heatDaily.length }))}</span>` : ''}
        <fluent-radio-group class="seg" name="heatmapMetric" data-selection="heatmapMetric" value="${heatMetric}" orientation="horizontal" aria-label="${tr('home.heatmapMetric')}">
          ${segButtons([['tokens', tr('stats.tokens')], ['cost', tr('stats.cost')]], heatMetric, 'heatmap-metric')}
        </fluent-radio-group>
      </div>
      ${renderHeatmap(heatDaily, heatMetric)}
    `
    : emptyHtml('empty.history');

  const range = hasHistory ? tr('trends.range.days', { count: daily.length }) : '';
  const activityAction = groupActivity && hasHistory
    ? `<span class="panel-meta tiny">${escapeHtml(range)} · ${escapeHtml(tr('stats.tokens'))}</span>${viewAllAction('trends')}`
    : '';
  const activity = `<div class="overview-activity${hasHistory ? '' : ' is-empty'}">${panel(tr('home.activity'), sparklineBlock, range, activityAction)}</div>`;
  const health = `<aside class="overview-health">${panel(tr('home.limits'), limitsBody, '', viewAllAction('accounts'))}${panel(tr('home.devices') + (appState().customPeriod ? ' · ' + tr('period.today') : ''), period.unresolved ? rangeStatus() : devicesBody, '', viewAllAction('device'))}</aside>`;
  const stacked = groupActivity && Math.abs(tools.length - models.length) >= 2;
  const breakdowns = `<div class="overview-breakdowns${stacked ? ' is-stacked' : ''}">${panel(tr('home.tools'), period.unresolved ? rangeStatus() : toolsBody, '', viewAllAction('tool'))}${panel(tr('home.models'), period.unresolved ? rangeStatus() : modelsBody, '', viewAllAction('model'))}</div>`;

  // Only active days follows the all-time/year setting. The chart and
  // calendar each have their own reporting window.
  const summaryBody = groupActivity && hasHistory ? `
    <div class="overview-history">
      <div class="home-sparkline-head">
        <div class="overview-days">${activeDays}${windowPicker}</div>
        ${highlights ? `<div class="home-sparkline-pills">${highlights}</div>` : ''}
      </div>
      <div class="overview-calendar">${heatmapBody}</div>
    </div>` : heatmapBody;
  const summaryPanel = heatDaily.length && (!groupActivity || hasHistory)
    ? panel(tr('home.summary'), summaryBody) : '';
  const workspace = groupActivity
    ? `<div class="overview-primary">${activity}${breakdowns}${summaryPanel}</div>${health}`
    : activity + health + breakdowns;
  return `
    ${renderAnalysisScopeBar({ compact: true, hideWhenIdle: true, showTrigger: false })}
    ${completeness}
    ${renderHistoryScopeNotice()}
    ${alert ? `<fluent-button appearance="secondary" class="overview-alert${alert.critical ? ' is-critical' : ''}" data-jump-view="accounts">
      ${uiIcon('warning')}<span>${escapeHtml(alert.message)}</span>${uiIcon('arrowUpRight')}</fluent-button>` : ''}
    <div class="overview-workspace">${workspace}</div>
    ${groupActivity ? '' : summaryPanel}
  `;
}
