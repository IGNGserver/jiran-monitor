import { fetchJson, confirmAction } from '../transport/index.js';
import { tr } from './viewContext.js';
import { localEvidence } from './modelTrace.js';

const url = '/api/model-evidence/monitor';

export function monitorActions(state, { render, selectRecord, showToast }) {
  let sequence = 0;
  let pending = false;
  const local = () => state.modelEvidenceAvailable && state.desktopSettings?.hubMode === 'local';
  async function poll() {
    if (!local()) {
      if (state.monitor) {
        sequence++;
        state.monitor = state.trace = state.traceTarget = null;
        state.traceOnly = false;
      }
      return;
    }
    if (pending) return;
    pending = true;
    const generation = sequence;
    try {
      const result = await fetchJson(url, { body: { revision: state.monitor?.revision } });
      if (generation === sequence && local() && result?.records) {
        state.monitor = result;
        render({ quiet: true });
      }
    } catch { /* Retry on the next poll, including during local mode startup. */ }
    finally { pending = false; }
  }

  async function change(action, value) {
    if (!local()) return;
    const generation = ++sequence;
    const result = await fetchJson(url, { method: 'POST', body: { action, value } });
    if (generation !== sequence || !local()) return;
    state.monitor = result;
    if (!result.enabled || action === 'clear') {
      state.traceOnly = false;
      state.traceTarget = null;
    }
    render({ quiet: true });
  }

  async function command(action, value) {
    const data = localEvidence(state);
    if (!data) return;
    try {
      if (action === 'only') { state.traceOnly = !state.traceOnly; return render(); }
      if (action === 'more') { state.traceLimit = (state.traceLimit || 30) + 50; return render(); }
      if (action === 'jump') {
        state.traceTarget = value;
        return selectRecord('sessions', value[0]);
      }
      if (action === 'return') return selectRecord('models', value);
      if (action === 'setup') {
        const input = await state.presentation.monitorDialog(value, data.runs);
        if (!input || !local()) return;
        if (input.automatic) return await change('authorize', { ...input, authorized: true });
        const result = await fetchJson('/api/model-evidence', { method: 'POST', body: input });
        showToast(tr('evidence.' + result.audit.verdict));
        state.monitor = { ...data, revision: undefined };
        return await poll();
      }
      if (action === 'clear' && !await confirmAction(tr('evidence.clearHint'))) return;
      if (action === 'days') value = Number(value);
      await change(action, value);
    } catch { showToast(tr('evidence.invalid')); }
  }

  function bind(root) {
    void poll();
    setInterval(poll, 5000);
    root.addEventListener('click', event => {
      const target = event.target.closest('[data-trace]');
      if (target?.dataset.trace === 'event') {
        state.traceDay = JSON.parse(target.dataset.value);
        render();
        const timeline = root.querySelector('.trace-timeline');
        if (!timeline) return;
        timeline.open = true;
        const row = [...timeline.querySelectorAll('[data-trace-day]')].find(item => item.dataset.traceDay === state.traceDay);
        if (row) row.open = true;
        (row || timeline).querySelector('summary').focus();
        return;
      }
      if (target) void command(target.dataset.trace, JSON.parse(target.dataset.value || 'null'));
    });
    root.addEventListener('change', event => {
      const field = event.target.closest('[data-monitor-field]');
      if (field) void command(field.dataset.monitorField, field.matches('fluent-switch') ? field.checked : field.value);
    });
  }
  return { command, change, poll, bind };
}
