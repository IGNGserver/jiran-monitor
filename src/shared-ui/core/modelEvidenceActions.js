import { setFluentDropdownValue } from './fluent.js';
import { fetchJson, isCapable } from '../transport/index.js';
import { tr } from './viewContext.js';
import { renderAuditEditor, renderAuditResult, renderCalls } from '../views/modelEvidence.js';

// Keep the editor inside its owning detail pane. A reply can update this
// region while a dialog defers background workspace renders.
export function bindModelEvidence(root, writeHtml, replay) {
  if (!isCapable('modelEvidence')) return;
  let active = null;

  function filterReferences(form, selected = '') {
    const referenceId = form.querySelector('fluent-dropdown');
    const model = form.elements.model;
    for (const option of referenceId.querySelectorAll('fluent-option')) {
      option.disabled = Boolean(option.value && option.dataset.model !== model.value.trim());
    }
    setFluentDropdownValue(referenceId, selected);
  }

  root.addEventListener('input', event => {
    if (event.target.matches('[data-model-evidence-form] [name="model"]')) filterReferences(event.target.form);
  });

  root.addEventListener('click', async event => {
    const button = event.target.closest('[data-evidence-open], [data-evidence-calls], [data-evidence-cancel]');
    if (!button) return;
    const panel = button.closest('[data-evidence-model]');
    const editor = panel.querySelector('[data-evidence-editor]');
    if (button.hasAttribute('data-evidence-cancel')) {
      active?.abort();
      editor.replaceChildren();
      panel.querySelector('[data-evidence-open]').focus();
      replay();
      return;
    }
    const calls = button.hasAttribute('data-evidence-calls');
    const target = calls ? panel.querySelector('[data-evidence-calls-result]') : editor;
    if (button.disabled) return;
    if (target.childElementCount) {
      if (calls) {
        target.replaceChildren();
        replay();
      } else target.querySelector('input')?.focus();
      return;
    }
    button.disabled = true;
    writeHtml(target, '<span>' + tr('evidence.running') + '</span>');
    try {
      if (calls) {
        const { client, session } = button.dataset;
        const rows = await fetchJson('/api/model-evidence/calls', { body: { client, sessionId: session } });
        writeHtml(target, renderCalls(rows));
      } else {
        const { runs } = await fetchJson('/api/model-evidence/history');
        writeHtml(editor, renderAuditEditor(panel.dataset.evidenceModel, runs));
        filterReferences(editor.querySelector('form'));
        editor.querySelector('input').focus();
      }
    } catch {
      target.textContent = tr('error.generic');
    } finally {
      button.disabled = false;
    }
  });

  root.addEventListener('submit', async event => {
    const form = event.target.closest('[data-model-evidence-form]');
    if (!form) return;
    event.preventDefault();
    if (active) return;
    const controller = new AbortController();
    active = controller;
    const key = form.querySelector('[data-evidence-key]');
    const output = form.querySelector('[data-evidence-result]');
    const body = {
      baseUrl: form.elements.baseUrl.value.trim(),
      model: form.elements.model.value.trim(),
      probeCount: Number(form.elements.probeCount.value),
      referenceId: form.querySelector('fluent-dropdown').value || '',
      apiKey: key.value.trim()
    };
    key.value = '';
    const fields = form.querySelectorAll('input, fluent-dropdown, [data-evidence-run]');
    fields.forEach(field => { field.disabled = true; });
    writeHtml(output, '<span>' + tr('evidence.running') + '</span>');
    try {
      const result = await fetchJson('/api/model-evidence', { method: 'POST', body, signal: controller.signal });
      if (!form.isConnected || controller.signal.aborted) return;
      const { runs } = await fetchJson('/api/model-evidence/history');
      if (!form.isConnected || controller.signal.aborted) return;
      const editor = form.parentElement;
      writeHtml(editor, renderAuditEditor(body.model, runs));
      const next = editor.querySelector('form');
      next.elements.baseUrl.value = body.baseUrl;
      next.elements.probeCount.value = body.probeCount;
      filterReferences(next, runs.some(row => row.id === body.referenceId) ? body.referenceId : '');
      writeHtml(next.querySelector('[data-evidence-result]'), renderAuditResult(result));
    } catch {
      output.textContent = tr('evidence.failed');
    } finally {
      fields.forEach(field => { field.disabled = false; });
      active = null;
    }
  });

  return () => active?.abort();
}
