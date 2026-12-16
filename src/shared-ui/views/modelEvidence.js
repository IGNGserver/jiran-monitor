import { tr, escapeHtml, appState } from '../core/viewContext.js';
import { sectionHeading } from './sections.js';

const label = (name, params) => escapeHtml(tr('evidence.' + name, params));
const percent = n => Number.isFinite(n) ? Math.round(n * 100) + '%' : '—';
const date = value => value ? new Date(value).toLocaleString(appState().locale) : '—';
const value = text => escapeHtml(text || '—');

export function renderModelEvidencePanel(model, session) {
  const { modelEvidenceAvailable, desktopSettings, health, authorization } = appState();
  const local = desktopSettings?.hubMode ? desktopSettings.hubMode === 'local'
    : (authorization || health)?.capabilities?.modelEvidence === true;
  if (!modelEvidenceAvailable || !local) return '';
  const canInspect = session?.sessionId && ['claude', 'codex', 'opencode'].includes(session.client);
  const inspect = canInspect ? `<fluent-button appearance="secondary" type="button" data-evidence-calls
    data-client="${value(session.client)}" data-session="${value(session.sessionId)}">${label('inspect')}</fluent-button>` : '';
  return `<section class="panel model-evidence-panel" data-evidence-model="${escapeHtml(model)}">
    ${sectionHeading(tr('evidence.title'))}
    <div class="model-evidence-actions">${inspect}
      <fluent-button appearance="secondary" type="button" data-evidence-open>${label('start')}</fluent-button>
    </div>
    <div data-evidence-calls-result aria-live="polite"></div>
    <div data-evidence-editor aria-live="polite"></div>
  </section>`;
}

export function renderCalls(rows) {
  if (!rows.length) return `<p class="muted">${label('empty')}</p>`;
  return `<p>${label('calls')}</p><div class="model-evidence-list" tabindex="0">${rows.map(row =>
    `<details><summary>#${row.exchange} · ${value(date(row.timestamp))} · ${value(row.observedModel || row.declaredModel)}
      ${row.metadataMatch === false ? label('metadata_mismatch') : ''}</summary>
      <div>${label('declared')} · ${value(row.declaredModel)} · ${value(row.provider)} · ${value(row.effort)}</div>
      <div>${label('returned')} · ${value(row.observedModel)} · ${value(row.systemFingerprint)}</div>
      <div>request_id · ${value(row.requestId)} / client_request_id · ${value(row.clientRequestId)}</div>
    </details>`).join('')}</div>`;
}

function runLabel(row) {
  return [row.endpoint, row.model, date(row.createdAt), tr('evidence.' + row.verdict)].map(value).join(' · ');
}

export function renderAuditEditor(model, runs) {
  const options = runs.filter(row => row.usable).map(row =>
    `<fluent-option value="${value(row.id)}" data-model="${value(row.model)}">${runLabel(row)}</fluent-option>`).join('');
  const history = runs.length ? `<details><summary>${label('history')} · ${runs.length}</summary>
    <div class="model-evidence-list">${runs.map(row => `<div>${runLabel(row)}</div>`).join('')}</div></details>` : '';
  return `<form data-model-evidence-form autocomplete="off">
    <p class="muted">${label('hint')}</p>
    <div class="model-evidence-fields">
      <label class="field"><span>${label('endpoint')}</span><input name="baseUrl" type="url" placeholder="https://api.example.com/v1" required></label>
      <label class="field"><span>${escapeHtml(tr('analysis.model'))}</span><input name="model" value="${escapeHtml(model)}" maxlength="200" required></label>
      <label class="field"><span>${escapeHtml(tr('accounts.apiKey'))}</span><input data-evidence-key type="password" autocomplete="off"></label>
      <label class="field"><span>${label('count')}</span><input name="probeCount" type="number" min="1" max="40" value="12" required></label>
    </div>
    <label class="field"><span>${label('reference')}</span><fluent-dropdown name="referenceId"><fluent-listbox><fluent-option value="" selected>${label('none')}</fluent-option>${options}</fluent-listbox></fluent-dropdown></label>
    <span class="muted">${label('guide')}</span>
    <div class="model-evidence-actions">
      <fluent-button appearance="primary" type="submit" data-evidence-run>${label('run')}</fluent-button>
      <fluent-button appearance="secondary" type="button" data-evidence-cancel>${escapeHtml(tr('actions.cancel'))}</fluent-button>
    </div>
    <div data-evidence-result role="status"></div>
    ${history}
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
