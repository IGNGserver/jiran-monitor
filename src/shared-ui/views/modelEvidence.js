// Retired local paid audit form.
//
// Local endpoint checks were retired in favour of Hub Model Fingerprint
// profiles. This module intentionally renders no form, secret input or action;
// it only explains the replacement where a legacy renderer asks for it.

import { tr, escapeHtml } from '../core/viewContext.js';

export function renderAuditRetired() {
  return `<p class="row-sub" data-evidence-retired role="note">${escapeHtml(tr('evidence.retired'))} ${escapeHtml(tr('evidence.connectHub'))}</p>`;
}
