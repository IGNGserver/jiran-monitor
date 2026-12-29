const subscriptions = new Set([
  'codex', 'antigravity', 'claude', 'cursor', 'copilot', 'gemini', 'grok', 'warp', 'qoder', 'opencode', 'ollama'
]);
export const isSubscription = provider => subscriptions.has(provider);
export const canManageAccounts = state => state.authorization?.authenticated === true
  && state.authorization.capabilities?.hubAccounts !== false;
export const canProbe = state => canManageAccounts(state) && state.authorization.capabilities?.accountProbes === true;
export const validAccountId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
export const protocols = ['openai_chat', 'openai_responses', 'anthropic_messages'];
export const intervals = [360, 720, 1440, 10080];

// The Hub accepts public endpoint paths only. Keep pasted URL credentials
// and token-shaped values out of editable state and native projections too.
const secretLike = /(?:^|[^A-Za-z0-9])(?:sk[-_]|gh[po]_|github_pat_|bearer\b|basic\b|eyJ[a-zA-Z0-9_-]{6,}|xox[baprs]-|AKIA[0-9A-Z]{8,}|ASIA[0-9A-Z]{8,}|glpat-|AIza[0-9A-Za-z_-]{8,}|nvapi-|hf_[A-Za-z0-9]{8,})/i;
export function publicEndpoint(value) {
  return typeof value === 'string' && value.length <= 512 && !/[\s\\%@?#]/.test(value) && !secretLike.test(value) ? value : '';
}

export function probeDraft(account) {
  const config = account.fingerprintConfig || {};
  const schedule = config.schedule || {};
  return {
    quotaProbeEnabled: account.quotaProbeEnabled !== false,
    fingerprintProbeEnabled: account.fingerprintProbeEnabled === true,
    protocol: account.provider === 'codex' ? 'codex_cli' : config.protocol || 'openai_chat',
    baseUrl: publicEndpoint(config.baseUrl), allowPrivateNetwork: Boolean(config.allowPrivateNetwork),
    models: (config.models || []).map(({ requestedModel, expectedModel, acceptedAliases }) =>
      ({ requestedModel, expectedModel: expectedModel || requestedModel, acceptedAliases: acceptedAliases || [] })),
    requestedModel: '', expectedModel: '', acceptedAliases: '',
    scheduled: Boolean(schedule.enabled), mode: schedule.mode || 'interval',
    intervalMinutes: String(schedule.intervalMinutes || 1440), timeOfDay: schedule.timeOfDay || '09:00',
    timeZone: schedule.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  };
}

export function addModel(draft, preset) {
  const requestedModel = (preset || draft.requestedModel).trim();
  const expectedModel = preset || draft.expectedModel.trim() || requestedModel;
  const acceptedAliases = preset ? [] : [...new Set(draft.acceptedAliases.split(/[,，\s]+/).filter(Boolean))];
  const valid = id => /^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,159}$/.test(id) && !id.includes('://');
  if (![requestedModel, expectedModel, ...acceptedAliases].every(valid) || draft.models.length >= 10 || acceptedAliases.length > 32
    || draft.models.some(item => item.requestedModel === requestedModel)) return false;
  draft.models.push({ requestedModel, expectedModel, acceptedAliases });
  if (!preset) draft.requestedModel = draft.expectedModel = draft.acceptedAliases = '';
  return true;
}

export function probePatch(account, draft, acceptedVersion) {
  const { quotaProbeEnabled, fingerprintProbeEnabled, models, mode, scheduled, timeOfDay, timeZone } = draft;
  const schedule = { enabled: scheduled, mode, ...(mode === 'daily_time'
    ? { timeOfDay, timeZone } : { intervalMinutes: Number(draft.intervalMinutes) }) };
  const endpoint = account.provider === 'codex' ? { protocol: 'codex_cli' }
    : { protocol: draft.protocol, baseUrl: draft.baseUrl.trim(), allowPrivateNetwork: draft.allowPrivateNetwork };
  return {
    quotaProbeEnabled, fingerprintProbeEnabled,
    ...(acceptedVersion ? { disclaimerAcceptedVersion: acceptedVersion } : {}),
    fingerprintConfig: { ...endpoint, models, schedule }
  };
}

export function createAccountController({ state, request, confirmAction, notify, tr, render, toast, reload, navigate }) {
  const seen = new Set();
  let alertSeq = 0;
  let runSeq = 0;
  const quiet = () => render({ quiet: true });
  const selected = () => state.accounts?.find(a => a.id === state.accountId);
  const api = (path, options) => request('/api/accounts' + path, { secret: state.secret, ...options });
  const version = () => state.authorization?.capabilities?.disclaimerVersion;
  function reset() {
    alertSeq++;
    runSeq++;
    seen.clear();
    state.accountAlerts = [];
    state.accountModal = state.accountBusy = false;
    state.accountAlertError = false;
    select();
  }
  function select() {
    runSeq++;
    state.accountRuns = [];
    state.accountRunsError = false;
    state.accountProbeDraft = null;
    state.accountAccepted = '';
  }
  async function ask(message, confirmLabel) {
    if (state.accountModal) return false;
    const generation = state.authorizationGeneration;
    state.accountModal = true;
    try {
      return Boolean(await confirmAction(message, { confirmLabel, cancelLabel: tr('actions.cancel'), danger: true })) && generation === state.authorizationGeneration;
    } finally {
      state.accountModal = false;
      quiet();
    }
  }
  async function consent(account) {
    if (!isSubscription(account.provider)) return true;
    const current = version();
    if (!current) return false;
    if (account.disclaimerAcceptedVersion === current || state.accountAccepted === current) return true;
    if (!await ask(tr('accounts.risk'), tr('accounts.disclaimerAgree')) || version() !== current) return false;
    state.accountAccepted = current;
    return true;
  }
  async function alerts() {
    if (!canProbe(state)) return;
    const seq = ++alertSeq;
    try {
      const response = await api('/alerts?state=open');
      if (seq !== alertSeq || !canProbe(state)) return;
      const open = new Map();
      for (const alert of response.alerts || []) {
        const { accountId, alertId, kind, state: status } = alert;
        if (status !== 'open' || kind !== 'fingerprint_mismatch' || !validAccountId(accountId) || !validAccountId(alertId)) continue;
        open.set(alertId, alert);
        if (!seen.has(alertId)) {
          if (open.size === 1) toast(tr('accounts.warning'));
          seen.add(alertId);
          if (seen.size > 512) seen.delete(seen.values().next().value);
          void Promise.resolve(notify?.({ accountId, alertId, kind, state: status })).catch(() => {});
        }
      }
      state.accountAlerts = [...open.values()];
      state.accountAlertError = false;
      const target = open.get(state.accountAlertId);
      if (target && !state.accountId && state.prefs.view === 'accounts') navigate(target.accountId, target.alertId, true);
    } catch {
      if (seq === alertSeq) state.accountAlertError = true;
    } finally {
      if (seq === alertSeq) quiet();
    }
  }
  async function runs() {
    const id = state.accountId;
    if (!id || !canProbe(state) || state.prefs.view !== 'accounts') return;
    const seq = ++runSeq;
    try {
      const result = await api('/' + encodeURIComponent(id) + '/fingerprint/runs');
      if (seq !== runSeq) return;
      state.accountRuns = result.runs || [];
      state.accountRunsError = false;
    } catch {
      if (seq === runSeq) state.accountRunsError = true;
    } finally {
      if (seq === runSeq) quiet();
    }
  }
  async function refresh() {
    const visible = state.prefs.view === 'accounts' && canManageAccounts(state);
    await Promise.allSettled([alerts(), runs(), visible ? reload() : null]);
  }
  async function field(key, value, repaint = true) {
    const account = selected();
    if (!account || !canProbe(state) || state.accountBusy || state.accountsSaving || state.accountModal) return;
    const draft = state.accountProbeDraft || probeDraft(account);
    if (!Object.hasOwn(draft, key) || key === 'models' || typeof draft[key] !== typeof value) return;
    if (typeof value === 'string' && (value.length > 4096 || secretLike.test(value)
      || (key === 'baseUrl' && publicEndpoint(value) !== value))) {
      toast(tr('error.generic'));
      return false;
    }
    if (['quotaProbeEnabled', 'fingerprintProbeEnabled'].includes(key) && value && !await consent(account)) {
      render();
      return;
    }
    if (selected()?.id !== account.id) return;
    draft[key] = value;
    state.accountProbeDraft = draft;
    if (repaint) render();
  }
  async function command(action, value) {
    if (!canProbe(state) || state.accountBusy || state.accountModal) return;
    const account = selected();
    const generation = state.authorizationGeneration;
    const current = () => generation === state.authorizationGeneration && account?.id === state.accountId;
    if (action !== 'ack' && !account) return;
    if (action === 'discard') {
      state.accountProbeDraft = null;
      state.accountAccepted = '';
      render();
      return;
    }
    if (action === 'add' || action === 'remove') {
      const draft = state.accountProbeDraft || probeDraft(account);
      if (action === 'remove') draft.models = draft.models.filter(item => item.requestedModel !== value);
      else if (!addModel(draft, value)) return toast(tr('accounts.modelLimit'));
      state.accountProbeDraft = draft;
      render();
      return;
    }
    let path;
    let options = { method: 'POST' };
    if (action === 'ack') {
      if (!state.accountAlerts.some(item => item.alertId === value)) return;
      path = '/alerts/' + encodeURIComponent(value) + '/ack';
    } else if (action === 'run') {
      if (state.accountProbeDraft || !account.fingerprintProbeEnabled || account.enabled === false) return;
      const models = account.fingerprintConfig?.models?.map(item => item.requestedModel) || [];
      if (!models.length || !await ask(tr('accounts.confirmRun', {
        name: account.name, models: models.join(', ')
      }), tr('accounts.run')) || !current()) return;
      path = '/' + encodeURIComponent(account.id) + '/fingerprint/run';
      options = { ...options, body: { confirmed: true, models }, timeoutMs: 600000 };
    } else if (action === 'save') {
      const draft = state.accountProbeDraft;
      if (!draft) return;
      if (draft.requestedModel.trim() || (draft.fingerprintProbeEnabled && !draft.models.length)) return toast(tr('accounts.modelLimit'));
      if (((draft.quotaProbeEnabled && !account.quotaProbeEnabled) || (draft.fingerprintProbeEnabled && !account.fingerprintProbeEnabled))
        && (!await consent(account) || !current())) return;
      path = '/' + encodeURIComponent(account.id);
      options = { method: 'PATCH', body: probePatch(account, draft, state.accountAccepted) };
    } else return;
    state.accountBusy = action;
    render();
    try {
      await api(path, options);
      if (generation !== state.authorizationGeneration) return;
      if (action === 'save' && current()) {
        state.accountProbeDraft = null;
        state.accountAccepted = '';
        toast(tr('accounts.updated'));
      }
      if (action === 'ack') {
        alertSeq++;
        state.accountAlerts = state.accountAlerts.filter(item => item.alertId !== value);
      }
      await refresh();
    } catch {
      if (generation === state.authorizationGeneration) toast(tr('fingerprints.error.generic'));
    } finally {
      if (generation === state.authorizationGeneration) {
        state.accountBusy = false;
        quiet();
      }
    }
  }
  return { reset, select, consent, alerts, runs, refresh, command, field };
}
