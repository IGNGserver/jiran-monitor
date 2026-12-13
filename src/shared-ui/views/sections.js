// Section headings keep the same reading order across dashboards and forms.
// Only icon and action slots accept markup produced by the renderer.
import { escapeHtml } from '../core/viewContext.js';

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
