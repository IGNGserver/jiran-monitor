import { usageMetricCard } from './rows.js';
import { panel, usageDetailPane } from './sections.js';
import {
  modelAnalyticsRows,
  modelClientRows,
  modelDeviceRows,
  modelHistoryComparison,
  relatedSessions,
  analysisFilters
} from '../core/analysis.js';
import { clientLabel, modelColor, tokenMetricsForRow } from '../core/data.js';
import { formatCost, formatNumber, formatRelative } from '../core/format.js';
import { tr, escapeHtml, appState, viewHelper } from '../core/viewContext.js';
import { historySource, renderSparkline } from './trends.js';

const activePeriod = (...args) => viewHelper('activePeriod')(...args);
const viewStats = (...args) => viewHelper('viewStats')(...args);
const renderTokenMix = (...args) => viewHelper('renderTokenMix')(...args);
const emptyHtml = (key) => viewHelper('emptyHtml')(key);
const uiIcon = (name) => {
  try {
    return viewHelper('uiIcon')(name);
  } catch {
    return '';
  }
};

const currency = () => appState().prefs.currency;
const cost = (value, estimated = false) => value === null || value === undefined ? '—' : `${estimated ? '~' : ''}${formatCost(value, currency())}`;
const percent = (value) => Number.isFinite(value) ? `${value >= 0 ? '+' : ''}${value.toFixed(1)}%` : '—';
const rate = (value) => Number.isFinite(value) ? `${formatNumber(value, { maximumFractionDigits: 1 })}%` : '—';

function ownMetric(period, field, key) {
  if (period?.metricAvailability?.components === false || period?.metricAvailability?.modelComponents === false) return false;
  return Boolean(period?.[field] && Object.prototype.hasOwnProperty.call(period[field], key));
}

function modelTitle(model, { select = false, swatch = false } = {}) {
  const dot = swatch ? `<span class="swatch" style="background:${modelColor(model)}"></span>` : '';
  const title = select
    ? `<button type="button" class="model-link" data-select-model="${escapeHtml(model)}">${dot}<strong title="${escapeHtml(model)}">${escapeHtml(model)}</strong></button>`
    : `${dot}<strong title="${escapeHtml(model)}">${escapeHtml(model)}</strong>`;
  return `<div class="model-identity">${title}<button type="button" class="copy-model" data-copy-model="${escapeHtml(model)}" aria-label="${escapeHtml(tr('analysis.copyModel'))}" title="${escapeHtml(tr('analysis.copyModel'))}">${uiIcon('copy')}</button></div>`;
}

function validComparedRows(rows, period) {
  const selected = Array.isArray(appState().prefs.modelCompare) ? appState().prefs.modelCompare : [];
  if (!selected.length) return [];
  const rawPeriod = activePeriod({ applyAnalysis: false });
  const fallbackRows = modelAnalyticsRows(rawPeriod);
  const seen = new Set();
  const out = [];
  for (const key of selected) {
    if (seen.has(key)) continue;
    const match = rows.find((row) => row.key === key);
    if (match) {
      seen.add(key);
      out.push({ row: match, sourcePeriod: period });
      continue;
    }
    const fallback = fallbackRows.find((row) => row.key === key);
    if (fallback) {
      seen.add(key);
      out.push({ row: fallback, sourcePeriod: rawPeriod });
    }
  }
  return out;
}

function renderCompareBar(compared) {
  if (!appState().modelCompareMode || appState().modelCompareDrawerOpen) return '';
  const count = compared.length;
  const chips = compared.map(({ row }) => `
    <button type="button" class="analysis-chip" data-compare-model="${escapeHtml(row.key)}" aria-label="${escapeHtml(tr('analysis.removeCompare'))} · ${escapeHtml(row.key)}" title="${escapeHtml(tr('analysis.removeCompare'))}">
      <span>${escapeHtml(row.key)}</span>${uiIcon('close')}
    </button>
  `).join('');
  return `<div class="model-compare-bar" role="region" aria-label="${escapeHtml(tr('analysis.compareTitle'))}">
    <div class="model-compare-bar-items">
      <span class="muted tiny">${escapeHtml(tr('analysis.compareSelected', { count }))}</span>
      ${chips}
    </div>
    <div class="model-compare-bar-actions">
      ${count ? `<fluent-button appearance="transparent" type="button" data-clear-compare>${escapeHtml(tr('analysis.clearCompare'))}</fluent-button>` : ''}
      <fluent-button appearance="primary" type="button" data-open-compare-drawer ${count < 2 ? 'disabled' : ''}>${escapeHtml(tr('analysis.startCompare', { count }))}</fluent-button>
    </div>
  </div>`;
}

function renderComparisonDrawer(compared) {
  const open = Boolean(appState().modelCompareDrawerOpen) && compared.length >= 2;
  if (!open) return '';
  const maxTokens = Math.max(...compared.map(({ row }) => row.tokens || 0));
  const maxCache = Math.max(...compared.map(({ row }) => (Number.isFinite(row.cacheHitPercent) ? row.cacheHitPercent : -1)));
  const validRates = compared.map(({ row }) => row.costPerMillion).filter((v) => Number.isFinite(v) && v > 0);
  const minRate = validRates.length ? Math.min(...validRates) : null;

  const body = `
    <p class="muted tiny model-compare-summary-note">${escapeHtml(tr('analysis.compareHint'))}</p>
    <div class="table-scroll">
      <table class="data-table model-compare-table">
        <thead>
          <tr>
            <th scope="col" class="col-primary">${escapeHtml(tr('analysis.model'))}</th>
            <th scope="col" class="col-num">${escapeHtml(tr('stats.tokens'))}</th>
            <th scope="col" class="col-num">${escapeHtml(tr('stats.cost'))}</th>
            <th scope="col" class="col-num">${escapeHtml(tr('usage.output'))}</th>
            <th scope="col" class="col-num">${escapeHtml(tr('usage.cacheRate'))}</th>
            <th scope="col" class="col-num">${escapeHtml(tr('analysis.costPerMillion'))}</th>
            <th scope="col" class="col-num">${escapeHtml(tr('analysis.clients'))}</th>
            <th scope="col" class="col-action"><span class="sr-only">${escapeHtml(tr('actions.close'))}</span></th>
          </tr>
        </thead>
        <tbody>
          ${compared.map(({ row, sourcePeriod }) => {
            const bestTokens = maxTokens > 0 && row.tokens === maxTokens;
            const bestCache = maxCache > 0 && row.cacheHitPercent === maxCache;
            const bestRate = minRate !== null && row.costPerMillion === minRate;
            return `<tr>
              <td class="col-primary">${modelTitle(row.key, { swatch: true })}</td>
              <td class="col-num${bestTokens ? ' is-best' : ''}">${formatNumber(row.tokens)}</td>
              <td class="col-num">${escapeHtml(cost(row.cost, row.costEstimated))}</td>
              <td class="col-num">${ownMetric(sourcePeriod, 'modelOutputs', row.key) ? formatNumber(row.outputTokens) : '—'}</td>
              <td class="col-num${bestCache ? ' is-best' : ''}">${rate(row.cacheHitPercent)}</td>
              <td class="col-num${bestRate ? ' is-best' : ''}">${row.costPerMillion === null ? '—' : escapeHtml(cost(row.costPerMillion, row.costEstimated))}</td>
              <td class="col-num">${formatNumber(row.clients)}</td>
              <td class="col-action"><button type="button" class="icon-text-btn" data-compare-model="${escapeHtml(row.key)}" aria-label="${escapeHtml(tr('analysis.removeCompare'))} · ${escapeHtml(row.key)}" title="${escapeHtml(tr('analysis.removeCompare'))}">${uiIcon('close')}</button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>
    <div class="drawer-actions management-form-actions">
      <fluent-button appearance="transparent" type="button" data-clear-compare>${escapeHtml(tr('analysis.clearCompare'))}</fluent-button>
      <fluent-button appearance="primary" type="button" data-close-management-drawer>${escapeHtml(tr('actions.close'))}</fluent-button>
    </div>
  `;

  return `<div class="drawer management-drawer model-compare-drawer" data-management-drawer="compare" aria-hidden="false">
    <div class="drawer-backdrop" data-close-management-drawer></div>
    <aside class="drawer-panel management-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="model-compare-title" tabindex="-1">
      <header class="drawer-head">
        <div>
          <h2 id="model-compare-title">${escapeHtml(tr('analysis.compareTitle'))}</h2>
          <p class="muted tiny">${escapeHtml(tr('analysis.compareSelected', { count: compared.length }))}</p>
        </div>
        <fluent-button appearance="transparent" icon-only type="button" class="icon-btn" data-close-management-drawer aria-label="${escapeHtml(tr('actions.close'))}">${uiIcon('close')}</fluent-button>
      </header>
      <div class="drawer-body">${body}</div>
    </aside>
  </div>`;
}

function sortHeader(sortKey, labelKey, { direction = 'descending', colClass = 'col-num' } = {}) {
  const activeSort = appState().prefs.modelSort || 'tokens-desc';
  const isActive = activeSort === sortKey;
  const icon = isActive ? uiIcon(direction === 'ascending' ? 'sortAsc' : 'sortDesc') : '';
  return `<th scope="col" aria-sort="${isActive ? direction : 'none'}" class="${colClass}"><button type="button" class="table-sort${isActive ? ' active' : ''}" data-model-sort="${sortKey}"><span>${escapeHtml(tr(labelKey))}</span>${icon}</button></th>`;
}

function modelTable(rows, period, compared) {
  const compareMode = Boolean(appState().modelCompareMode);
  const expanded = Boolean(appState().modelShowAllColumns);
  const comparedKeys = new Set(compared.map(({ row }) => row.key));
  const atLimit = comparedKeys.size >= 4;
  const totalTokens = Math.max(1, rows.reduce((sum, row) => sum + (row.tokens || 0), 0));

  return `<div class="table-scroll"><table class="data-table model-workspace-table${expanded ? ' is-expanded' : ''}"><caption class="sr-only">${escapeHtml(tr('usage.tabs.models'))}</caption><thead><tr>
    ${compareMode ? `<th scope="col" class="col-check"><span class="sr-only">${escapeHtml(tr('analysis.compare'))}</span></th>` : ''}
    ${sortHeader('name-asc', 'analysis.model', { direction: 'ascending', colClass: 'col-primary' })}
    ${sortHeader('tokens-desc', 'stats.tokens')}
    ${sortHeader('cost-desc', 'stats.cost')}
    <th scope="col" class="col-num">${escapeHtml(tr('usage.cacheRate'))}</th>
    ${sortHeader('output-desc', 'usage.output')}
    ${expanded ? `${sortHeader('cache-desc', 'usage.cacheRead')}<th scope="col" class="col-num">${escapeHtml(tr('analysis.costPerMillion'))}</th><th scope="col" class="col-num">${escapeHtml(tr('analysis.clients'))}</th>` : ''}
  </tr></thead><tbody>${rows.map((row) => {
    const selected = comparedKeys.has(row.key);
    const sharePct = Math.round(((row.tokens || 0) / totalTokens) * 100);
    const barWidth = Math.max(2, Math.min(100, sharePct));
    const color = modelColor(row.key);
    return `<tr class="model-data-row${selected ? ' is-compared' : ''}">
      ${compareMode ? `<td class="col-check"><input type="checkbox" data-compare-model="${escapeHtml(row.key)}" ${selected ? 'checked' : ''} ${!selected && atLimit ? 'disabled' : ''} aria-label="${escapeHtml(tr('analysis.compareModel', { model: row.key }))}" /></td>` : ''}
      <td class="col-primary"><div class="model-primary-cell">${modelTitle(row.key, { select: true, swatch: true })}<div class="model-share-track"><span style="width:${barWidth}%;background:${color}"></span></div></div></td>
      <td class="col-num" data-label="${escapeHtml(tr('stats.tokens'))}">${formatNumber(row.tokens)}<span class="model-num-sub">${sharePct}%</span></td>
      <td class="col-num" data-label="${escapeHtml(tr('stats.cost'))}">${escapeHtml(cost(row.cost, row.costEstimated))}</td>
      <td class="col-num" data-label="${escapeHtml(tr('usage.cacheRate'))}">${rate(row.cacheHitPercent)}</td>
      <td class="col-num" data-label="${escapeHtml(tr('usage.output'))}">${ownMetric(period, 'modelOutputs', row.key) ? formatNumber(row.outputTokens) : '—'}</td>
      ${expanded ? `<td class="col-num" data-label="${escapeHtml(tr('usage.cacheRead'))}">${ownMetric(period, 'modelCacheReads', row.key) ? formatNumber(row.cacheReadTokens) : '—'}</td>
      <td class="col-num" data-label="${escapeHtml(tr('analysis.costPerMillion'))}">${row.costPerMillion === null ? '—' : escapeHtml(cost(row.costPerMillion, row.costEstimated))}</td>
      <td class="col-num" data-label="${escapeHtml(tr('analysis.clients'))}">${formatNumber(row.clients)}</td>` : ''}
    </tr>`;
  }).join('')}</tbody></table></div>`;
}

function renderModelTrend(comparison, modelName = '') {
  if (comparison?.available === false) return panel(tr('analysis.modelTrend'), `<p class="muted">${escapeHtml(tr('analysis.historyProjectUnavailable'))}</p>`);
  const daily = (comparison?.daily || []).slice(-30);
  if (!daily.length) return '';
  const partial = comparison.partial ? `<div class="page-notice" role="note">${escapeHtml(tr('analysis.historyPartial'))}</div>` : '';
  const meta = [modelName, tr('trends.range.days', { count: daily.length })].filter(Boolean).join(' · ');
  return `${partial}${panel(tr('analysis.modelTrend'), renderSparkline(daily, appState().prefs.trendsMetric === 'cost' ? 'cost' : 'tokens'), meta)}`;
}

function renderModelDetail(period) {
  const model = String(appState().prefs.selectedModelId || '');
  const rows = modelAnalyticsRows(period);
  const row = rows.find((item) => item.key === model) || modelAnalyticsRows(activePeriod({ applyAnalysis: false })).find((item) => item.key === model);
  const backBtn = `<fluent-button appearance="transparent" type="button" class="model-detail-back" data-close-model>${uiIcon('back')}<span>${escapeHtml(tr('usage.tabs.models'))}</span></fluent-button>`;
  if (!row) return `${backBtn}${emptyHtml('empty.models')}`;
  const metrics = tokenMetricsForRow(period, 'model', model, row.tokens);
  const filters = analysisFilters(appState().prefs);
  const comparison = modelHistoryComparison(historySource(), model, filters);
  const clients = modelClientRows(period, model);
  const deviceDistributionAvailable = !appState().customPeriod && !filters.project;
  const devices = deviceDistributionAvailable ? modelDeviceRows(viewStats(), appState().prefs.period, model, filters.client) : [];
  const allRelatedSessions = relatedSessions(period, model);
  const sessions = allRelatedSessions.slice(0, 20);
  const relatedProjects = new Map();
  for (const session of allRelatedSessions) {
    const projectId = String(session.projectId || session.projectLabel || '');
    const key = String(session.projectKey || (session.deviceId && projectId ? `${session.deviceId}:${projectId}` : projectId) || '');
    if (!key) continue;
    const currentProject = relatedProjects.get(key) || { key, name: session.projectLabel || key, tokens: 0, cost: 0, sessions: 0 };
    currentProject.tokens += Number(session.models?.[model] || 0);
    currentProject.cost += Number(session.modelCosts?.[model] || 0);
    currentProject.sessions += 1;
    relatedProjects.set(key, currentProject);
  }
  const compared = Array.isArray(appState().prefs.modelCompare) ? appState().prefs.modelCompare : [];
  const notes = [
    comparison ? tr('analysis.comparisonWindow', { days: comparison.days, previous: comparison.previousDays }) : '',
    row.costEstimated ? tr('analysis.allocatedCost') : ''
  ].filter(Boolean);

  return `<section class="model-detail-view">
    <div class="model-detail-header">
      <div>${backBtn}<h2>${modelTitle(model, { swatch: true })}</h2><p class="muted">${escapeHtml(tr('analysis.detailHint'))}</p></div>
      <div class="page-commands">
        <fluent-button appearance="secondary" type="button" data-compare-model="${escapeHtml(model)}">${uiIcon('compare')}<span>${escapeHtml(compared.includes(model) ? tr('analysis.removeCompare') : tr('analysis.addCompare'))}</span></fluent-button>
        <fluent-button appearance="transparent" type="button" data-jump-view="settings" data-jump-section="consumption" data-jump-usage-tab="pricing" data-pricing-model="${escapeHtml(model)}">${escapeHtml(tr('nav.pricing'))}</fluent-button>
      </div>
    </div>
    <div class="usage-metric-strip model-detail-metrics">
      ${usageMetricCard(tr('stats.tokens'), formatNumber(row.tokens), comparison ? tr('analysis.previousPeriod', { value: percent(comparison.tokenChange) }) : '')}
      ${usageMetricCard(tr('stats.cost'), cost(row.cost, row.costEstimated), comparison ? tr('analysis.previousPeriod', { value: percent(comparison.costChange) }) : '')}
      ${usageMetricCard(tr('usage.output'), ownMetric(period, 'modelOutputs', model) ? formatNumber(row.outputTokens) : '—', ownMetric(period, 'modelOutputs', model) && row.tokens ? `${formatNumber((row.outputTokens / row.tokens) * 100, { maximumFractionDigits: 1 })}%` : '')}
      ${usageMetricCard(tr('usage.cacheRate'), rate(row.cacheHitPercent), ownMetric(period, 'modelCacheReads', model) ? `${formatNumber(row.cacheReadTokens)} ${tr('usage.cacheRead')}` : tr('data.unavailable'))}
      ${usageMetricCard(tr('analysis.costPerMillion'), row.costPerMillion === null ? '—' : cost(row.costPerMillion, row.costEstimated), tr('analysis.effectiveRate'))}
      ${usageMetricCard(tr('analysis.sessions'), formatNumber(row.sessions), tr('analysis.clientsCount', { count: row.clients }))}
    </div>
    ${notes.length ? `<div class="notice model-comparison-note">${escapeHtml(notes.join(' · '))}</div>` : ''}
    <div class="model-detail-grid">
      <div>${panel(tr('usage.breakdown'), renderTokenMix(metrics))}${renderModelTrend(comparison, model)}</div>
      <div>${panel(tr('analysis.clients'), clients.length ? `<div class="model-source-list">${clients.map((client) => `<button type="button" class="model-source-row" data-filter-client="${escapeHtml(client.key)}"><span>${escapeHtml(clientLabel(client.key))}</span><strong>${formatNumber(client.tokens)}</strong><span>${escapeHtml(cost(client.cost, client.costEstimated))}</span></button>`).join('')}</div>` : `<p class="muted">${escapeHtml(tr('analysis.noJointData'))}</p>`)}
      ${panel(tr('home.devices'), !deviceDistributionAvailable ? `<p class="muted">${escapeHtml(tr('analysis.deviceRangeUnavailable'))}</p>` : devices.length ? `<div class="model-source-list">${devices.map((device) => `<button type="button" class="model-source-row" data-jump-view="devices" data-jump-device="${escapeHtml(device.key)}"><span>${escapeHtml(device.name)}</span><strong>${formatNumber(device.tokens)}</strong><span>${escapeHtml(cost(device.cost, device.costEstimated))}</span></button>`).join('')}</div>` : `<p class="muted">${escapeHtml(tr('data.unavailable'))}</p>`)}</div>
    </div>
    <div class="model-detail-grid">
      ${panel(tr('usage.tabs.projects'), relatedProjects.size ? `<div class="model-source-list">${[...relatedProjects.values()].sort((a, b) => b.tokens - a.tokens).map((project) => `<button type="button" class="model-source-row" data-filter-project="${escapeHtml(project.key)}"><span>${escapeHtml(project.name)}</span><strong>${formatNumber(project.tokens)}</strong><span>${formatNumber(project.sessions)}</span></button>`).join('')}</div><p class="muted tiny">${escapeHtml(tr('analysis.sessionDerived'))}</p>` : `<p class="muted">${escapeHtml(tr('data.unavailable'))}</p>`)}
      ${panel(tr('usage.tabs.sessions'), sessions.length ? `<div class="model-session-list">${sessions.map((session) => `<button type="button" class="model-source-row" data-select-session="${escapeHtml(session.key)}"><span>${escapeHtml(session.projectLabel || session.sessionId || session.key)}</span><strong>${formatNumber(session.tokens)}</strong><span title="${session.costEstimated ? escapeHtml(tr('analysis.allocatedCost')) : ''}">${escapeHtml(`${cost(session.cost, session.costEstimated)} · ${formatRelative(session.lastUsedAt || session.startedAt, appState().locale)}`)}</span></button>`).join('')}</div>` : `<p class="muted">${escapeHtml(tr('data.unavailable'))}</p>`)}
    </div>
  </section>`;
}

// Rank before applying the text query so suggestions stay put as the user types.
function frequentModels(period, query) {
  const models = Object.entries(period?.models || {})
    .filter(([name, tokens]) => name.trim() && name.length <= 256 && Number.isFinite(tokens) && tokens > 0)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .slice(0, 3);
  if (!models.length) return '';
  return `<div class="model-suggestions" role="group" aria-labelledby="frequentModels">
    <span id="frequentModels">${escapeHtml(tr('analysis.frequentModels'))}</span>
    ${models.map(([model]) => {
      const name = escapeHtml(model);
      return `<button type="button" data-model-suggestion="${name}" aria-pressed="${model === query}" title="${name}"><span class="swatch" style="background:${modelColor(model)}"></span><span>${name}</span></button>`;
    }).join('')}
  </div>`;
}

function modelDisplayControls(compareMode, expanded, count, rowCount) {
  const disabled = rowCount < 2 && !compareMode;
  const title = escapeHtml(tr('analysis.compareModels'));
  if (!appState().anchoredFilters) {
    return `<fluent-button appearance="${compareMode ? 'primary' : 'secondary'}" type="button" aria-pressed="${compareMode}" data-toggle-compare-mode ${disabled ? 'disabled' : ''}>${uiIcon('compare')}<span>${escapeHtml(compareMode ? tr('analysis.exitCompare') : `${tr('analysis.compareModels')}${count ? ` · ${count}` : ''}`)}</span></fluent-button>
      <fluent-button appearance="transparent" type="button" data-toggle-model-columns ${rowCount ? '' : 'disabled'}>${uiIcon('columns')}<span>${escapeHtml(expanded ? tr('analysis.compactColumns') : tr('analysis.moreColumns'))}</span></fluent-button>`;
  }
  const choices = [['compact', 'analysis.compactColumns'], ['full', 'analysis.fullColumns']];
  const value = expanded ? 'full' : 'compact';
  return `<label class="model-compare-toggle" for="modelCompare">
    <span id="modelCompareLabel">${title}</span>
    <fluent-switch id="modelCompare" name="modelCompare" role="switch" aria-labelledby="modelCompareLabel"${compareMode ? ' checked' : ''}${disabled ? ' disabled' : ''}></fluent-switch>
  </label>
  <fluent-radio-group class="mode-toggle-group" name="modelColumns" value="${value}" orientation="horizontal" aria-label="${escapeHtml(tr('analysis.modelColumns'))}"${rowCount ? '' : ' disabled'}>
    ${choices.map(([id, key]) => `<label class="mode-toggle${value === id ? ' selected' : ''}" for="model-${id}">
      <fluent-radio id="model-${id}" value="${id}" aria-labelledby="model-${id}-label"${value === id ? ' checked' : ''}></fluent-radio>
      <span id="model-${id}-label">${escapeHtml(tr(key))}</span>
    </label>`).join('')}
  </fluent-radio-group>`;
}

export function renderModelWorkspace(period = activePeriod()) {
  const detail = appState().prefs.selectedModelId ? renderModelDetail(period) : '';
  if (detail && !appState().micaWorkspace) return detail;
  const prefs = appState().prefs;
  const rows = modelAnalyticsRows(period, { query: prefs.modelQuery, sort: prefs.modelSort });
  const compared = validComparedRows(rows, period);
  const compareMode = Boolean(appState().modelCompareMode);
  const expanded = Boolean(appState().modelShowAllColumns);

  const mac = appState().anchoredFilters;
  const showSearchIcon = mac || appState().micaWorkspace;
  const controls = `<div class="toolbar-row view-toolbar model-toolbar">
    <label class="field model-search-field"><span class="sr-only">${escapeHtml(tr('analysis.searchModels'))}</span>${showSearchIcon ? uiIcon('search') : ''}<input id="modelSearch" data-model-search type="search" value="${escapeHtml(prefs.modelQuery || '')}" placeholder="${escapeHtml(tr('analysis.searchModels'))}" autocomplete="off" /></label>
    <div class="model-toolbar-actions">
      <label class="field inline-field model-sort-mobile"><span>${escapeHtml(tr('analysis.sort'))}</span><fluent-dropdown data-model-sort-select><fluent-listbox>${[['tokens-desc', 'stats.tokens'], ['cost-desc', 'stats.cost'], ['output-desc', 'usage.output'], ['cache-desc', 'usage.cacheRead'], ['name-asc', 'analysis.model']].map(([value, key]) => `<fluent-option value="${value}"${prefs.modelSort === value || (!prefs.modelSort && value === 'tokens-desc') ? ' selected' : ''}>${escapeHtml(tr(key))}</fluent-option>`).join('')}</fluent-listbox></fluent-dropdown></label>
      ${modelDisplayControls(compareMode, expanded, compared.length, rows.length)}
      <fluent-button appearance="transparent" type="button" data-export-models ${rows.length ? '' : 'disabled'}>${uiIcon('download')}<span>${escapeHtml(tr('analysis.exportCsv'))}</span></fluent-button>
    </div>
    ${mac ? frequentModels(period, prefs.modelQuery) : ''}
  </div>`;

  const note = rows.some(row => row.costEstimated)
    ? `<div class="notice model-comparison-note">${escapeHtml(tr('analysis.allocatedCost'))}</div>` : '';
  const table = rows.length
    ? panel(tr('usage.tabs.models'), modelTable(rows, period, compared), tr('analysis.results', { count: rows.length }))
    : emptyHtml('empty.models');
  const bar = renderCompareBar(compared);
  // Bound the sticky bar to the results so it cannot cover the search and
  // comparison controls when the toolbar wraps in a compact Mac window.
  const results = mac && bar ? `<div class="model-compare-results">${table}${bar}</div>` : table + bar;
  return controls + note + results + renderComparisonDrawer(compared) + usageDetailPane(tr('usage.tabs.models'), detail);
}

export function modelRowsForExport() {
  return modelAnalyticsRows(activePeriod(), { query: appState().prefs.modelQuery, sort: appState().prefs.modelSort });
}
