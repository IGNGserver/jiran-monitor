import { fetchJson, confirmAction } from '../transport/index.js';
import { tr } from './viewContext.js';
import { localEvidence } from './modelTrace.js';

// Local model records only: indexing, aliases and read-only legacy history.
// Paid local endpoint probes (authorize/stop/manual audit) are retired and are
// not reachable from this controller; Hub Model Fingerprint profiles own any
// check that may incur charges.
const url = '/api/model-evidence/monitor';
const RETIRED_ACTIONS = new Set(['setup', 'start', 'authorize', 'stop']);
const ALLOWED_CHANGES = new Set(['enabled', 'days', 'alias', 'clear']);

export function monitorActions(state, { render, selectRecord, showToast, switchView }) {
  let sequence = 0;
  let scope;
  let pending;
  const local = () => state.modelEvidenceAvailable && state.desktopSettings?.hubMode === 'local';

  // Invalidate in-flight reads when collection pauses or the desktop changes mode.
  function sync() {
    const next = local() ? !!state.desktopSettings.collectionPaused : null;
    if (next === scope) return;
    scope = next;
    sequence++;
    pending = null;
    if (!local()) {
      state.monitor = state.trace = state.traceTarget = null;
      state.traceOnly = false;
      return;
    }
    void poll();
  }

  async function poll() {
    if (!local() || pending) return;
    const generation = ++sequence;
    pending = generation;
    try {
      const result = await fetchJson(url, { body: { revision: state.monitor?.revision } });
      if (generation === sequence && local() && result?.records) {
        state.monitor = result;
        render({ quiet: true });
      }
    } catch { /* Retry on the next poll, including during local mode startup. */ }
    finally { if (pending === generation) pending = null; }
  }

  async function change(action, value) {
    if (!local()) return;
    if (!ALLOWED_CHANGES.has(action)) throw Object.assign(new Error('Unsupported monitor action'), { code: 'invalid_monitor_action' });
    const generation = ++sequence;
    pending = generation;
    let result;
    try { result = await fetchJson(url, { method: 'POST', body: { action, value } }); }
    finally { if (pending === generation) pending = null; }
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
    if (RETIRED_ACTIONS.has(action)) return;
    try {
      if (action === 'only') { state.traceOnly = !state.traceOnly; return render(); }
      if (action === 'more') { state.traceLimit = (state.traceLimit || 30) + 50; return render(); }
      if (action === 'jump') {
        state.traceTarget = value;
        return selectRecord('sessions', value[0]);
      }
      if (action === 'return') return selectRecord('models', value);
      if (action === 'settings') {
        if (typeof switchView === 'function') switchView('settings');
        return;
      }
      if (action === 'clear' && !await confirmAction(tr('evidence.clearHint'))) return;
      if (action === 'days') value = Number(value);
      await change(action, value);
    } catch { showToast(tr('evidence.invalid')); }
  }

  function bind(root) {
    sync();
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
  return { command, change, poll, sync, bind };
}
