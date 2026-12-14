// Shared row rendering used by more than one view.
//
// Kept out of any single view because both the usage and devices views render the
// same expandable metric rows; having one import the other would invert their
// relationship for the sake of a helper.

import { clientIconPath } from '../core/data.js';
import { formatCost, formatCredits, formatNumber, formatRelative, formatSharePercent } from '../core/format.js';
import { appState, escapeHtml, tr, viewHelper } from '../core/viewContext.js';

const emptyHtml = (key) => viewHelper('emptyHtml')(key);
const rowHtml = (...args) => viewHelper('rowHtml')(...args);

export function renderListView(rows, emptyKey, { showIcon = false } = {}) {
  if (!rows.length) return emptyHtml(emptyKey);
  return `<div class="stack">${rows.map((row) => rowHtml(row, {
    showIcon,
    sub: row.sub || (row.lastUsedAt ? formatRelative(row.lastUsedAt, appState().locale) : '')
  })).join('')}</div>`;
}

export function usageMetricCard(label, value, detail = '', className = '') {
  const extraClass = className ? ` ${escapeHtml(className)}` : '';
  return `<div class="usage-metric-card${extraClass}"><span class="summary-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong>${detail ? `<span class="row-sub">${escapeHtml(detail)}</span>` : ''}</div>`;
}

export function shareBarHtml(rows, { clientIcons = true } = {}) {
  if (!rows.length) return emptyHtml('empty.usage');
  // `credits` is only ever attached to client rows, so model and project rows
  // passed through here render unchanged. Provenance is not rendered as a
  // marker on any row; the tool detail panel carries the explanation.
  return `<div class="stack share-list">${rows.map((row) => {
    const credits = formatCredits(row.credits);
    const percent = Number.isFinite(row.percent) ? Math.max(0, Math.min(100, row.percent)) : null;
    const label = formatSharePercent(percent);
    return `
    <div class="share-row">
      <div class="row">
        <div class="row-main">
          ${clientIcons && (row.client || row.key)
            ? `<img class="client-icon" src="${clientIconPath(row.client || row.key)}" alt="" />`
            : `<span class="swatch" style="background:${row.color}"></span>`}
          <div class="row-copy">
            <div class="row-name">${escapeHtml(row.name)}</div>
            <div class="row-sub">${escapeHtml(label)}${credits ? escapeHtml(` · ${credits} ${tr('stats.credits')}`) : ''}</div>
          </div>
        </div>
        <div class="row-metrics">
          <div class="row-value">${escapeHtml(formatNumber(row.value))}</div>
          <div class="row-cost">${row.cost === null ? '—' : escapeHtml(formatCost(row.cost, appState().prefs.currency))}</div>
        </div>
      </div>
      ${percent == null ? '' : `<div class="share-meter" aria-hidden="true"><span style="width:${percent}%; background:${row.color}"></span></div>`}
    </div>
  `;}).join('')}</div>`;
}
