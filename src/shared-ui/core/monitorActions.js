import { fetchJson, confirmAction } from '../transport/index.js';
import { tr } from './viewContext.js';
import { localEvidence } from './modelTrace.js';
import { presentation } from './presentation.js';

// Local model records only: indexing, aliases and read-only legacy history.
// Paid local endpoint probes (authorize/stop/manual audit) are retired and are
// not reachable from this controller; Hub Model Fingerprint profiles own any
// check that may incur charges.
const url = '/api/model-evidence/monitor';
const RETIRED_ACTIONS = new Set(['setup', 'start', 'authorize', 'stop']);
const ALLOWED_CHANGES = new Set(['enabled', 'days', 'alias', 'clear', 'member']);

export function monitorActions(state, { render, selectRecord, showToast, switchView, promptForValue }) {
  let sequence = 0;
  let pending = false;
  const local = () => state.modelEvidenceAvailable && state.desktopSettings?.hubMode === 'local';
  async function poll(refresh = false) {
    if (!local()) {
      if (state.monitor) {
        sequence++;
        state.monitor = state.trace = state.traceTarget = null;
        state.traceOnly = false;
      }
      return;
    }
    if (pending && !refresh) return;
    pending = true;
    const generation = refresh ? ++sequence : sequence;
    try {
      const membership = refresh || (presentation().fingerprintsInUsage
        ? state.prefs?.view === 'usage' && state.prefs.usageTab === 'fingerprints'
        : state.prefs?.view === 'settings');
      const result = await fetchJson(url, { body: { revision: state.monitor?.revision, membership, refresh } });
      if (generation === sequence && local() && result?.records) {
        state.monitor = result;
        render({ quiet: true });
      }
    } catch (error) { if (refresh) throw error; }
    finally { pending = false; }
  }

  async function change(action, value) {
    if (!local()) return;
    if (!ALLOWED_CHANGES.has(action)) throw Object.assign(new Error('Unsupported monitor action'), { code: 'invalid_monitor_action' });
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

  const member = presentation().memberActions?.(state, { render, showToast, change, promptForValue, refresh: () => poll(true) });
  function bind(root) {
    member?.bind(root);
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
  return { command, change, poll, bind, member: member?.command };
}
