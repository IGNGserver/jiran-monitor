const modes = { balanced: [30, 180], compact: [7, 30] };

function policyMode(policy) {
  if (!policy.enabled) return 'full';
  return Object.keys(modes).find(key =>
    policy.rawDays === modes[key][0] && policy.hourlyDays === modes[key][1]) || 'custom';
}

function policyOf(draft) {
  const { enabled, includeDeleted, rawDays, hourlyDays } = draft;
  if (!/^\d+$/.test(rawDays) || !/^\d+$/.test(hourlyDays)
    || Number(rawDays) < 1 || Number(rawDays) > 3650 || Number(hourlyDays) > 3650
    || (Number(hourlyDays) !== 0 && Number(hourlyDays) < Number(rawDays))) return null;
  return { enabled, includeDeleted, rawDays: Number(rawDays), hourlyDays: Number(hourlyDays) };
}

export function storageActions(model) {
  const { data, draft, busy, preview } = model;
  const policy = policyOf(draft);
  const dirty = !policy || Object.keys(policy).some(key => policy[key] !== data.policy[key]);
  const available = !busy && !data.job.running && !!policy;
  return {
    dirty, policy, save: available && dirty, preview: available && policy.enabled,
    run: available && policy.enabled && !dirty && Boolean(preview?.token)
  };
}

// Only the selected, owner-authorized Web section reads the database. A new
// authorization discards the draft, preview token and any pending response.
export function createStorageController({ state, request, confirmAction, tr, render, toast, visible }) {
  let timer;
  let pending;
  const quiet = () => render({ quiet: true });
  const active = () => visible() && state.authorization?.authenticated === true
    && state.authorization.capabilities?.hubStorage === true
    && state.prefs.view === 'settings' && state.prefs.managementSection === 'storage';
  function reset() {
    clearTimeout(timer);
    pending?.abort();
    state.storage = null;
    state.formDrafts?.delete('storage');
  }

  function schedule() {
    clearTimeout(timer);
    if (active() && state.storage?.data?.job.running && !state.storage.error) {
      timer = setTimeout(() => void sync(), 5000);
    }
  }

  function adopt(model, data, replace = false) {
    if (!data?.policy || !data.job || !data.bytes) throw new Error('invalid_storage_response');
    model.data = data;
    model.preview = null;
    if (!model.draft || replace) {
      model.draft = { ...data.policy, mode: policyMode(data.policy) };
      state.formDrafts?.delete('storage');
    }
  }

  async function sync() {
    clearTimeout(timer);
    if (!active()) {
      if (state.storage) state.storage.preview = null;
      return;
    }
    const model = state.storage ??= {};
    if (model.busy) return;
    model.busy = 'load';
    model.error = '';
    pending = new AbortController();
    try {
      const data = await request('/api/storage', { secret: state.secret, signal: pending.signal });
      if (model === state.storage) adopt(model, data, !model.draft || !storageActions(model).dirty);
    } catch {
      if (model === state.storage) {
        model.preview = null;
        model.error = 'storage.failed';
      }
    } finally {
      model.busy = '';
      if (model === state.storage && active()) {
        quiet();
        schedule();
      }
    }
  }

  function edit(key, value) {
    const model = state.storage;
    if (!active() || !model?.draft || model.busy && model.busy !== 'load' || model.data.job.running) return;
    const draft = model.draft;
    if (key === 'mode') {
      if (value === 'full') Object.assign(draft, model.data.policy, { enabled: false });
      else if (Object.hasOwn(modes, value)) {
        [draft.rawDays, draft.hourlyDays] = modes[value];
      } else if (value !== 'custom') return;
      draft.enabled = value !== 'full';
      draft.mode = value;
    } else if (key === 'includeDeleted') draft.includeDeleted = Boolean(value);
    else if (draft.mode === 'custom' && ['rawDays', 'hourlyDays'].includes(key)) draft[key] = value;
    else return;
    model.preview = null;
    model.error = '';
    if (storageActions(model).dirty) state.formDrafts?.set('storage', { dirty: true });
    else state.formDrafts?.delete('storage');
    render();
  }

  async function act(action) {
    if (!active()) return;
    if (action === 'load') return sync();
    const model = state.storage;
    if (!model?.draft || !['preview', 'save', 'run'].includes(action)) return;
    const actions = storageActions(model);
    if (!actions[action]) return;
    const { policy } = actions;
    model.busy = action;
    model.error = '';
    try {
      if (action === 'run' || (action === 'save' && policy.enabled)) {
        const prompt = tr(action === 'run' ? 'storage.confirmRun' : 'storage.confirmSchedule');
        const accepted = await confirmAction(prompt + '\n\n' + tr('storage.warning'), { danger: true });
        if (!accepted || model !== state.storage || !active()) return;
      }
      const token = model.preview?.token;
      if (action === 'run' && !token) return;
      model.preview = null;
      pending = new AbortController();
      const path = action === 'save' ? '/api/storage' : '/api/storage/' + action;
      quiet();
      const result = await request(path, {
        method: action === 'save' ? 'PUT' : 'POST', body: action === 'run' ? { token } : policy,
        timeoutMs: 30000, secret: state.secret, signal: pending.signal
      });
      if (model !== state.storage) return;
      if (action === 'save') {
        adopt(model, result, true);
        toast(tr('toast.saved'));
      } else if (action === 'preview') {
        if (active()) model.preview = result;
      } else {
        model.data.job = { running: true, processed: 0 };
        toast(tr('storage.started'));
      }
    } catch (error) {
      model.preview = null;
      model.error = [409, 410].includes(error.status) ? 'storage.stale' : 'storage.failed';
    } finally {
      model.busy = '';
      if (model === state.storage && active()) {
        quiet();
        schedule();
      }
    }
  }

  return { reset, sync, edit, act };
}
