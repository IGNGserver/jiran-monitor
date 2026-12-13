import { analysisFilters, hasAnalysisFilters } from '../core/analysis.js';
import { clientLabel } from '../core/data.js';
import { tr, escapeHtml, appState, viewHelper } from '../core/viewContext.js';

const activePeriod = (...args) => viewHelper('activePeriod')(...args);
const viewStats = (...args) => viewHelper('viewStats')(...args);
const uiIcon = (name) => {
  try {
    return viewHelper('uiIcon')(name);
  } catch {
    return '';
  }
};

function optionsFromHistory(daily = [], dimension) {
  const keys = new Set();
  const mapKey = dimension === 'model' ? 'perModel' : 'perClient';
  for (const day of daily || []) {
    for (const key of Object.keys(day?.[mapKey] || {})) {
      if (key) keys.add(key);
    }
  }
  return [...keys];
}

function optionsFor(period, dimension, historyDailyRows = null) {
  if (Array.isArray(historyDailyRows)) {
    if (dimension === 'project') return [];
    return optionsFromHistory(historyDailyRows, dimension);
  }
  if (dimension === 'client') return Object.keys(period?.clients || {});
  if (dimension === 'model') return Object.keys(period?.models || {});
  return Object.entries(period?.projects || {}).map(([key, project]) => [key, project?.projectLabel || project?.name || key]);
}

function filterSelect(dimension, selected, options, disabled) {
  const list = [...options];
  if (selected && !list.some((item) => (Array.isArray(item) ? item[0] : item) === selected)) {
    list.push(selected);
  }
  const normalized = list.map((item) => Array.isArray(item) ? item : [item, dimension === 'client' ? clientLabel(item) : item])
    .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const label = tr(`analysis.${dimension}`);
  return `<label class="field analysis-filter-field"><span>${escapeHtml(label)}</span><fluent-dropdown data-analysis-filter="${dimension}" ${disabled ? 'disabled' : ''}><fluent-listbox>
    <fluent-option value=""${selected ? '' : ' selected'}>${escapeHtml(tr('analysis.all', { dimension: label }))}</fluent-option>
    ${normalized.map(([value, text]) => `<fluent-option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(text)}</fluent-option>`).join('')}
  </fluent-listbox></fluent-dropdown></label>`;
}

function usesAnchoredFilters() {
  const { anchoredFilters, micaWorkspace, prefs } = appState();
  return (anchoredFilters || micaWorkspace) && ['usage', 'trends'].includes(prefs.view);
}

export function renderAnalysisFilterTrigger({ includeProject = true } = {}) {
  const filters = analysisFilters(appState().prefs);
  const activeCount = Object.entries(filters)
    .filter(([dimension, value]) => Boolean(value) && (includeProject || dimension !== 'project'))
    .length;
  const open = Boolean(appState().analysisFilterOpen);
  const label = `${uiIcon('filter')}<span>${escapeHtml(tr('analysis.filters'))}${activeCount ? ` · ${activeCount}` : ''}</span>`;
  if (usesAnchoredFilters()) {
    return `<button type="button" class="filter-trigger-btn" data-analysis-toggle${activeCount ? ' data-active' : ''} popovertarget="analysis-filter-panel" aria-haspopup="dialog" aria-expanded="false">${label}</button>`;
  }
  return `<fluent-button appearance="${activeCount || open ? 'primary' : 'secondary'}" type="button" class="filter-trigger-btn" data-analysis-toggle aria-expanded="${open ? 'true' : 'false'}" aria-controls="analysis-filter-panel">${label}</fluent-button>`;
}

export function renderAnalysisScopeBar({
  compact = false,
  hideWhenIdle = false,
  showTrigger = true,
  includeProject = true,
  historyDailyRows = null
} = {}) {
  const prefs = appState().prefs;
  const filters = analysisFilters(prefs);
  const isHistoryMode = Array.isArray(historyDailyRows);
  const rawPeriod = isHistoryMode ? null : activePeriod({ applyAnalysis: false });
  const filtered = isHistoryMode ? null : activePeriod();
  const custom = Boolean(appState().customPeriod) && !isHistoryMode;
  const active = Object.entries(filters).filter(([, value]) => Boolean(value));
  const open = Boolean(appState().analysisFilterOpen);
  const saved = Array.isArray(prefs.savedAnalysisViews) ? prefs.savedAnalysisViews : [];

  const anchored = usesAnchoredFilters();
  const hasNotices = (custom && hasAnalysisFilters(prefs))
    || filtered?.analysisProvenance === 'partial-joint'
    || filtered?.analysisProvenance === 'session-derived';

  if (!anchored && hideWhenIdle && !active.length && !open && !hasNotices) {
    return '';
  }

  const chips = active.map(([dimension, value]) => {
    const project = rawPeriod?.projects?.[value];
    const label = dimension === 'client' ? clientLabel(value) : dimension === 'project' ? (project?.projectLabel || value) : value;
    return `<button type="button" class="analysis-chip" data-clear-analysis="${dimension}" title="${escapeHtml(tr('analysis.removeFilter'))}"><span>${escapeHtml(tr(`analysis.${dimension}`))}: ${escapeHtml(label)}</span>${uiIcon('close')}</button>`;
  }).join('');

  const scopeCount = isHistoryMode
    ? optionsFromHistory(historyDailyRows, 'model').length
    : Object.keys(filtered?.models || {}).length;

  const savedViewsHtml = saved.length
    ? `<div class="analysis-saved-chips">${saved.map((view) => `
        <span class="saved-view-pill">
          <button type="button" class="saved-view-apply" data-apply-saved-view="${escapeHtml(view.id)}">${escapeHtml(view.name)}</button>
          <button type="button" class="saved-view-delete" data-delete-saved-view="${escapeHtml(view.id)}" aria-label="${escapeHtml(tr('analysis.deleteSavedView'))}" title="${escapeHtml(tr('analysis.deleteSavedView'))}">${uiIcon('close')}</button>
        </span>
      `).join('')}</div>`
    : '';

  const showSummaryRow = showTrigger || active.length > 0;
  const summaryHtml = showSummaryRow ? `<div class="analysis-scope-summary">
      ${showTrigger ? renderAnalysisFilterTrigger({ includeProject }) : ''}
      <div class="analysis-chips">${chips}${active.length ? `<button type="button" class="analysis-clear" data-clear-analysis="all">${escapeHtml(tr('analysis.clear'))}</button>` : (showTrigger ? `<span class="muted tiny">${escapeHtml(tr('analysis.scopeHint'))}</span>` : '')}</div>
      ${showTrigger || active.length ? `<span class="analysis-result-count muted tiny">${escapeHtml(tr('analysis.modelCount', { count: scopeCount }))}</span>` : ''}
    </div>` : '';

  const hintText = isHistoryMode
    ? tr('analysis.trendsScopeHint')
    : (custom ? tr('analysis.customDisabled') : tr('analysis.snapshotHint'));

  return `<section class="analysis-scope${compact ? ' is-compact' : ''}${active.length ? ' has-filters' : ''}" aria-label="${escapeHtml(tr('analysis.title'))}">
    ${summaryHtml}
    ${custom && hasAnalysisFilters(prefs) ? `<div class="notice warn analysis-scope-notice">${escapeHtml(tr('analysis.rangeLocalOnly'))}</div>` : ''}
    ${filtered?.analysisProvenance === 'partial-joint' ? `<div class="notice warn analysis-scope-notice">${escapeHtml(tr('analysis.noJointData'))}</div>` : ''}
    ${filtered?.analysisProvenance === 'session-derived' ? `<div class="notice analysis-scope-notice">${escapeHtml(tr('analysis.sessionDerived'))}</div>` : ''}
    <div id="analysis-filter-panel" class="analysis-filter-panel${open || anchored ? '' : ' hidden'}"${anchored ? ` popover="auto" role="dialog" aria-label="${escapeHtml(tr('analysis.filters'))}"` : ''}>
      <div class="analysis-filter-grid${includeProject ? '' : ' cols-2'}">
        ${filterSelect('client', filters.client, optionsFor(rawPeriod, 'client', historyDailyRows), custom)}
        ${filterSelect('model', filters.model, optionsFor(rawPeriod, 'model', historyDailyRows), custom)}
        ${includeProject ? filterSelect('project', filters.project, optionsFor(rawPeriod, 'project', historyDailyRows), custom) : ''}
      </div>
      <div class="analysis-saved-row">
        <fluent-button appearance="secondary" type="button" data-save-analysis-view>${escapeHtml(tr('analysis.saveView'))}</fluent-button>
        ${active.length ? `<fluent-button appearance="transparent" type="button" data-clear-analysis="all">${escapeHtml(tr('analysis.clear'))}</fluent-button>` : ''}
      </div>
      ${savedViewsHtml}
      <div class="muted tiny" style="margin-top:8px">${escapeHtml(hintText)}</div>
    </div>
  </section>`;
}

export function analysisDeviceName() {
  const id = String(appState().prefs.deviceFilter || '');
  return viewStats()?.devices?.find((device) => device.deviceId === id)?.hostname || id;
}
