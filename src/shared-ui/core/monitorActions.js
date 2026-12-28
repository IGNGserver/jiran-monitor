import { fetchJson, confirmAction } from '../transport/index.js';
import { tr } from './viewContext.js';
import { localEvidence } from './modelTrace.js';
import { isMembershipPage } from './modelFingerprintActions.js';
import { presentation } from './presentation.js';

// Local model records only: indexing, aliases and read-only legacy history.
// Paid local endpoint probes (authorize/stop/manual audit) are retired and are
// not reachable from this controller; Hub Model Fingerprint profiles own any
// check that may incur charges.
const url = '/api/model-evidence/monitor';
const membershipUrl = '/api/model-evidence/membership';
const RETIRED_ACTIONS = new Set(['setup', 'start', 'authorize', 'stop']);
const ALLOWED_CHANGES = new Set(['enabled', 'days', 'alias', 'clear', 'member']);

export function monitorActions(state, { render, selectRecord, showToast, switchView, promptForValue }) {
  let sequence = 0;
  let scope;
  let pending;
  const local = () => state.modelEvidenceAvailable && state.desktopSettings?.hubMode === 'local';
  const connected = () => state.desktopSettings?.hubMode === 'client' && isMembershipPage(state);
  const target = () => connected() ? membershipUrl : local() ? url : '';

  // Retire stale reads immediately on navigation. A pending exercise lives
  // in main and can be resumed after leaving the membership pane.
  function sync() {
    const next = [target(), isMembershipPage(state), !!state.desktopSettings?.collectionPaused].join(':');
    if (next === scope) return;
    scope = next;
    sequence++;
    pending = null;
    state.membershipMonitor = null;
    state.membershipFailed = false;
    if (!local()) {
      state.monitor = state.trace = state.traceTarget = null;
      state.traceOnly = false;
    }
    void poll();
  }

  async function poll(refresh = false) {
    const path = target();
    if (!path) return;
    if (!refresh && path === membershipUrl && !state.presentation?.backgroundController && globalThis.document?.hidden) return;
    if (pending && !refresh) return;
    const field = path === membershipUrl ? 'membershipMonitor' : 'monitor';
    const generation = ++sequence;
    pending = generation;
    try {
      const membership = isMembershipPage(state);
      const result = await fetchJson(path, { body: { revision: state[field]?.revision, membership, refresh } });
      if (generation === sequence && path === target() && result?.records) {
        state[field] = result;
        state.membershipFailed = false;
        render({ quiet: true });
      }
    } catch (error) {
      if (generation !== sequence || path !== target()) return;
      if (isMembershipPage(state) && !state[field]) {
        state.membershipFailed = true;
        render({ quiet: true });
      }
      if (refresh) throw error;
    } finally { if (pending === generation) pending = null; }
  }

  async function change(action, value) {
    const path = target();
    if (!path) return;
    if (!ALLOWED_CHANGES.has(action) || (path === membershipUrl && !['member', 'enabled'].includes(action))) {
      throw Object.assign(new Error('Unsupported monitor action'), { code: 'invalid_monitor_action' });
    }
    const generation = ++sequence;
    pending = generation;
    let result;
    try { result = await fetchJson(path, { method: 'POST', body: { action, value } }); }
    finally { if (pending === generation) pending = null; }
    if (generation !== sequence || path !== target()) return;
    if (path === membershipUrl) state.membershipMonitor = result;
    else state.monitor = result;
    if (!result.enabled || action === 'clear') {
      state.traceOnly = false;
      state.traceTarget = null;
    }
    const scored = action === 'member' && value?.op === 'save' && isMembershipPage(state)
      && value.client === (state.memberClient || 'antigravity')
      && result.memberChecks?.[value.client]?.history?.[0]?.marks;
    if (scored) render({ quiet: true, revealMemberResult: true });
    else render({ quiet: true });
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
  return { command, change, poll, sync, bind, member: member?.command };
}
