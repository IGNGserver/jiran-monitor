import { tr, escapeHtml } from '../core/viewContext.js';
import { routeText } from './trace.js';

const label = (name, params) => escapeHtml(tr('evidence.' + name, params));
const percent = n => Number.isFinite(n) ? Math.round(n * 100) + '%' : '—';

const value = text => escapeHtml(text || '—');

function runLabel(row) {
  return value(routeText(row));
}

export function renderAuditEditor(model, runs, auto = false) {
  const options = runs.filter(row => row.usable).map(row =>
    `<fluent-option value="${value(row.id)}" data-model="${value(row.model)}">${runLabel(row)}</fluent-option>`).join('');
  const history = runs.length ? `<details><summary>${label('history')} · ${runs.length}</summary>
    <div class="model-evidence-list">${runs.map(row => `<div>${runLabel(row)}</div>`).join('')}</div></details>` : '';
  return `<form data-model-evidence-form data-auto="${auto}" autocomplete="off">
    <p class="muted">${label(auto ? 'consent' : 'hint')}</p>
    <div class="model-evidence-fields">
      <label class="field"><span>${label('endpoint')}</span><input name="baseUrl" type="url" placeholder="https://api.example.com/v1" required></label>
      <label class="field"><span>${escapeHtml(tr('analysis.model'))}</span><input name="model" value="${escapeHtml(model)}" maxlength="200" required></label>
      <label class="field"><span>${escapeHtml(tr('accounts.apiKey'))}</span><input data-evidence-key type="password" autocomplete="off"></label>
      <label class="field"><span>${label('count')}</span>${auto ? '<fluent-dropdown name="probeCount"><fluent-listbox><fluent-option value="8">8</fluent-option><fluent-option selected value="12">12</fluent-option><fluent-option value="24">24</fluent-option></fluent-listbox></fluent-dropdown>' : '<input name="probeCount" type="number" min="1" max="40" value="12" required>'}</label>
    </div>
    <label ${auto ? 'hidden' : 'class="field"'}><span>${label('reference')}</span><fluent-dropdown name="referenceId"><fluent-listbox><fluent-option value="" selected>${label('none')}</fluent-option>${options}</fluent-listbox></fluent-dropdown></label>
    ${auto ? '' : label('guide')}
    <div class="model-evidence-actions">
      <fluent-button appearance="primary" type="submit" data-evidence-run>${label(auto ? 'authorize' : 'run')}</fluent-button>
      <fluent-button appearance="secondary" type="button" data-evidence-cancel>${escapeHtml(tr('actions.cancel'))}</fluent-button>
    </div>
    <div data-evidence-result role="status"></div>
    ${auto ? '' : history}
  </form>`;
}

export function renderAuditResult({ audit, samples, endpoint, probeCount, saved }) {
  const stats = label('summary', { n: audit.successfulCount, total: probeCount, pairs: audit.comparable });
  const drift = audit.responseDistance == null ? '' : label('distance', {
    answers: percent(audit.responseDistance), tokens: percent(audit.tokenDistance)
  });
  const rows = samples.map(sample => `<div>${value(sample.probeId)} · ${value(sample.error || sample.model)}
    · ${sample.usage.input ?? '—'} / ${sample.usage.output ?? '—'} · ${sample.elapsedMs} ms
    · ${value(sample.provider)} · ${value(sample.systemFingerprint)} · ${value(sample.requestId)}</div>`).join('');
  return `<div class="model-evidence-result">
    <strong>${label(audit.verdict)}</strong><span>${value(endpoint)} · ${value(audit.claimedModel)}</span>
    <span>${label('returned')} · ${value(audit.observedModels.join(', '))}</span>
    <span>${stats}</span><span>${drift}</span>
    ${!saved && audit.successfulCount ? label('unsaved') : ''}
    <details><summary>${escapeHtml(tr('usage.details'))} · ${value(samples.find(sample => sample.error)?.error || samples.length)}</summary>
      <div class="model-evidence-list">${rows}</div>
    </details>
  </div>`;
}
