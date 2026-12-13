// Section headings keep the same reading order across dashboards and forms.
// Only icon and action slots accept markup produced by the renderer.
import { escapeHtml, appState, tr } from '../core/viewContext.js';

export function sectionHeading(title, { meta = '', action = '', icon = '' } = {}) {
  return `<header class="panel-head">
    <h2 class="panel-title">${icon}${escapeHtml(title)}</h2>
    ${action || (meta ? `<span class="panel-meta tiny">${escapeHtml(meta)}</span>` : '')}
  </header>`;
}

export function panel(title, body, meta = '', action = '') {
  return `<section class="panel">${sectionHeading(title, { meta, action })}${body}</section>`;
}

// The selected record is still owned by the Usage route. A modal pane keeps
// the list in place underneath it and uses the same back action as the page.
export function usageDetailPane(label, detail) {
  return detail ? `<dialog class="usage-detail-pane" aria-label="${escapeHtml(label)}">${detail}</dialog>` : '';
}

// A range in flight has no measured zero. Keep the surrounding page usable.
export function rangeStatus() {
  const failed = Boolean(appState().presetRangeFailedKey);
  return `<div class="history-load-status range-status" role="${failed ? 'alert' : 'status'}">
    ${failed ? `<span>${escapeHtml(tr('range.failed'))}</span><fluent-button appearance="transparent" type="button" data-retry-range>${tr('actions.retry')}</fluent-button>`
      : `<fluent-spinner size="small"></fluent-spinner><span>${escapeHtml(tr('loading'))}</span>`}
  </div>`;
}
