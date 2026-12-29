import { tr, escapeHtml, appState, settingsOptionList } from '../core/viewContext.js';
import { storageActions } from '../core/storageActions.js';

function bytesLabel(bytes, locale) {
  if (bytes == null || !Number.isFinite(Number(bytes))) return '—';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let amount = Math.max(0, Number(bytes));
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) {
    amount /= 1024;
    index++;
  }
  return amount.toLocaleString(locale, { maximumFractionDigits: 2 }) + ' ' + units[index];
}

const label = (key, params) => escapeHtml(tr(key, params));

function button(action, key, enabled, appearance = 'outline') {
  return `<fluent-button type="button" appearance="${appearance}" data-storage-action="${action}"${enabled ? '' : ' disabled'}>${label(key)}</fluent-button>`;
}

function metrics(entries) {
  return `<dl class="storage-metrics">${entries.map(([key, value]) =>
    `<div><dt>${label(key)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl>`;
}

function byDevice(entries, count) {
  const rows = Object.entries(entries || {}).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return '';
  const names = new Map((appState().stats?.devices || []).map(device => [device.deviceId, device.hostname]));
  return `<div class="settings-session-list">
    <strong>${label('storage.byDevice')}</strong>
    ${rows.map(([id, n]) => `<div class="settings-session-row">
      <span class="settings-session-copy"><strong>${escapeHtml(names.get(id) || id)}</strong></span>
      <span>${escapeHtml(count(n))}</span></div>`).join('')}
  </div>`;
}

function policyFields(model) {
  const { data, draft, busy } = model;
  const disabled = (busy && busy !== 'load') || data.job.running ? ' disabled' : '';
  const modes = ['full', 'balanced', 'compact', 'custom'].map(id => [id, tr('storage.' + id)]);
  const days = (key, min) => `<label class="field"><span>${label('storage.' + key)}</span>
    <input type="number" min="${min}" max="3650" step="1" inputmode="numeric" required
      name="${key}" data-storage-field="${key}" value="${escapeHtml(draft[key])}"${disabled}></label>`;
  return `<div class="storage-policy" data-draft-key="storage">
    <label class="field"><span>${label('storage.policy')}</span>
      <fluent-dropdown name="mode" data-storage-field="mode" aria-label="${label('storage.policy')}"${disabled}>
        ${settingsOptionList(modes, draft.mode)}
      </fluent-dropdown>
    </label>
    ${draft.mode === 'custom' ? `<div class="form-grid">${days('rawDays', 1)}${days('hourlyDays', 0)}</div>` : ''}
    ${draft.enabled ? `<label class="storage-switch" for="storage-deleted">
      <span id="storage-deleted-label">${label('storage.deleted')}</span>
      <fluent-switch id="storage-deleted" name="includeDeleted" data-storage-field="includeDeleted" aria-labelledby="storage-deleted-label"${draft.includeDeleted ? ' checked' : ''}${disabled}></fluent-switch>
    </label>` : ''}
  </div>`;
}

export function renderStoragePanel() {
  const { storage: model, locale } = appState();
  const { data, preview, busy, error } = model || {};
  const refresh = button('load', error ? 'actions.retry' : 'accounts.refresh', !busy, 'transparent');
  const failure = error ? `<p role="alert" class="form-error">${label(error)}</p>` : '';
  if (!data) return failure ? failure + refresh : `<p role="status">${label('storage.loading')}</p>`;
  const { job, bytes, diagnostics } = data;
  const { policy, dirty, save, run, preview: canPreview } = storageActions(model);
  const size = value => bytesLabel(value, locale);
  const count = value => value == null ? '—' : Number(value).toLocaleString(locale);
  const time = job.lastRunAt ? new Date(job.lastRunAt).toLocaleString(locale) : tr('storage.never');
  return `<div class="settings-sessions-head"><strong>${label('storage.database')}</strong>${refresh}</div>
    ${metrics([['storage.total', size(bytes.total)], ['storage.raw', size(bytes.raw)], ['storage.rollups', size(bytes.rollups)]])}
    <p class="muted tiny">${label('storage.kept')}</p>
    ${policyFields(model)}
    ${dirty ? `<p class="muted tiny">${label('storage.unsaved')}</p>` : ''}
    ${policy ? '' : `<p class="form-error" role="alert">${label('storage.invalid')}</p>`}
    ${model.draft.enabled ? `<p class="muted tiny">${label('storage.schedule')}</p>
      <div class="notice warn">${label('storage.warning')}</div>` : ''}
    ${failure}
    <div class="drawer-actions settings-actions storage-actions">
      ${button('save', busy === 'save' ? 'actions.saving' : 'actions.save', save, 'primary')}
      ${model.draft.enabled ? button('preview', busy === 'preview' ? 'storage.loading' : 'storage.preview', canPreview) : ''}
    </div>
    ${preview ? `<div class="storage-preview" role="status">
      <strong>${label('storage.estimate')}</strong>
      ${metrics([['storage.rawRows', count(preview.rawRows)], ['storage.hourlyRows', count(preview.hourlyRows)], ['storage.estimatedBytes', size(preview.estimatedBytes)]])}
      <span class="muted tiny">${label('storage.estimateHint')}</span>
      ${dirty ? `<p>${label('storage.saveFirst')}</p>` : button('run', 'storage.run', run)}
    </div>` : ''}
    <div role="status" class="storage-job">
      ${job.error ? `<p class="form-error">${label('storage.jobFailed')}</p>` : ''}
      ${job.running ? label('storage.running', { count: count(job.processed) })
        : label('storage.lastRun', { time, count: count(job.processed) })}
    </div>
    <details class="storage-diagnostics" data-row-key="storage-diagnostics">
      <summary>${label('storage.diagnostics')}</summary>
      ${metrics(['written', 'filteredZero', 'precisionNoise', 'costOnly'].map(key => ['storage.' + key, count(diagnostics?.[key])]))}
      ${byDevice(diagnostics?.byDevice, count)}
    </details>`;
}
