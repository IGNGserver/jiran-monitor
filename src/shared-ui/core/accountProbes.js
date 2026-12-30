import { canUseFingerprints } from './modelFingerprintActions.js';

const subscriptions = new Set([
  'codex', 'antigravity', 'claude', 'cursor', 'copilot', 'gemini', 'grok', 'warp', 'qoder', 'opencode', 'ollama'
]);
export const isSubscription = provider => subscriptions.has(provider);
export const canManageAccounts = state => state.authorization?.authenticated === true
  && (state.authorization.capabilities?.hubAccounts !== false || state.authorization.capabilities?.accountDirectory === true);
export const canProbe = state => canManageAccounts(state) && state.authorization.capabilities?.hubAccounts !== false
  && state.authorization.capabilities?.accountProbes === true;
export const hasDirectory = state => canManageAccounts(state) && state.authorization.capabilities?.accountDirectory === true;
export const hasSources = state => canManageAccounts(state) && state.authorization.capabilities?.hubQuotaReports === true;
export const reported = account => account?.origin === 'reported' || account?.id?.startsWith('reported_');
export const fixedProtocol = account => account.provider === 'codex' ? 'codex_cli'
  : account.provider === 'antigravity' ? 'antigravity' : '';
export const canRun = account => !reported(account) && (account.capabilities?.runFingerprint
  ?? (account.provider !== 'antigravity'));
export const validAccountId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
export const protocols = ['openai_chat', 'openai_responses', 'anthropic_messages'];
export const intervals = [360, 720, 1440, 10080];

// The Hub accepts public endpoint paths only. Keep pasted URL credentials
// and token-shaped values out of editable state and native projections too.
const secretLike = /(?:^|[^A-Za-z0-9])(?:sk[-_]|gh[po]_|github_pat_|bearer\b|basic\b|eyJ[a-zA-Z0-9_-]{6,}|xox[baprs]-|AKIA[0-9A-Z]{8,}|ASIA[0-9A-Z]{8,}|glpat-|AIza[0-9A-Za-z_-]{8,}|nvapi-|hf_[A-Za-z0-9]{8,})/i;
export function publicEndpoint(value) {
  return typeof value === 'string' && value.length <= 512 && !/[\s\\%@?#]/.test(value) && !secretLike.test(value) ? value : '';
}

export function preferences(account) {
  const p = account.preferences || {};
  return {
    alias: p.alias || '', group: p.group || '', note: p.note || '',
    notifyMismatch: p.notifyMismatch !== false, notifyStale: Boolean(p.notifyStale), notifyLowQuota: Boolean(p.notifyLowQuota),
    ...reported(account) ? {} : { quotaIntervalMinutes: String(p.quotaIntervalMinutes || 0) }
  };
}

export function probeDraft(account) {
  const config = account.fingerprintConfig || {};
  const schedule = config.schedule || {};
  return {
    quotaProbeEnabled: account.quotaProbeEnabled !== false,
    fingerprintProbeEnabled: account.fingerprintProbeEnabled === true,
    protocol: fixedProtocol(account) || config.protocol || 'openai_chat',
    baseUrl: publicEndpoint(config.baseUrl), allowPrivateNetwork: Boolean(config.allowPrivateNetwork),
    models: (config.models || []).map(({ requestedModel, expectedModel, acceptedAliases }) =>
      ({ requestedModel, expectedModel: expectedModel || requestedModel, acceptedAliases: acceptedAliases || [] })),
    requestedModel: '', expectedModel: '', acceptedAliases: '',
    frequency: schedule.mode === 'daily_time' ? 'daily_time' : intervals.includes(schedule.intervalMinutes || 1440) ? String(schedule.intervalMinutes || 1440) : 'custom',
    scheduled: Boolean(schedule.enabled), mode: schedule.mode || 'interval',
    intervalUnit: '1', intervalMinutes: String(schedule.intervalMinutes || 1440), timeOfDay: schedule.timeOfDay || '09:00',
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

export function intervalInMinutes(draft) {
  const amount = Number(draft.intervalMinutes);
  const unit = draft.frequency === 'custom' ? Number(draft.intervalUnit) : 1;
  return Number.isInteger(amount) && [1, 60, 1440].includes(unit) ? amount * unit : NaN;
}

export function probePatch(account, draft, acceptedVersion) {
  const { quotaProbeEnabled, fingerprintProbeEnabled, models, mode, scheduled, timeOfDay, timeZone } = draft;
  const schedule = { enabled: scheduled, mode, ...(mode === 'daily_time'
    ? { timeOfDay, timeZone } : { intervalMinutes: intervalInMinutes(draft) }) };
  const endpoint = fixedProtocol(account) ? { protocol: fixedProtocol(account) }
    : { protocol: draft.protocol, baseUrl: draft.baseUrl.trim(), allowPrivateNetwork: draft.allowPrivateNetwork };
  return {
    quotaProbeEnabled, ...(canRun(account) ? { fingerprintProbeEnabled } : {}),
    ...(acceptedVersion ? { disclaimerAcceptedVersion: acceptedVersion } : {}),
    ...(canRun(account) ? { fingerprintConfig: { ...endpoint, models, schedule } } : {})
  };
}

// Share concurrent reads until navigation, a write or an invalidation makes
// the result obsolete. Late replies must be harmless even if IPC ignores abort.
function sharedRead(load) {
  let active;
  function read() {
    if (active) return active.promise;
    const controller = new AbortController();
    const promise = load(controller.signal).finally(() => {
      if (active?.controller === controller) active = null;
    });
    active = { controller, promise };
    return promise;
  }
  function cancel() {
    active?.controller.abort();
    active = null;
  }
  return { read, cancel };
}

export function createAccountController({
  state, request, confirmAction, notify, tr, render, toast, reload, navigate, visible = () => true
}) {
  const seen = new Set();
  let catalogSeq = 0;
  let sourcesSeq = 0;
  const alertRead = sharedRead(loadAlerts);
  const runRead = sharedRead(loadRuns);
  let pending = null;
  let refreshing = null;
  let initialAlerts;
  let deferredRecords = false;
  const needsRecords = () => state.prefs.view === 'accounts' && canManageAccounts(state)
    && state.prefs.limitTab !== 'health' && !(state.prefs.limitTab === 'profiles' && canUseFingerprints(state));
  const quiet = () => render({ quiet: true });
  const selected = () => state.accounts?.find(a => a.id === state.accountId);
  const api = (path, options) => request('/api/accounts' + path, { secret: state.secret, ...options });
  const version = () => state.authorization?.capabilities?.disclaimerVersion;
  function reset() {
    clearTimeout(pending?.timer);
    clearTimeout(initialAlerts);
    pending = refreshing = null;
    deferredRecords = false;
    alertRead.cancel();
    seen.clear();
    sourcesSeq++;
    state.accountSources = null;
    state.accountFilter = '';
    state.accountArchived = false;
    state.sourceError = false;
    state.accountSourceDraft = null;
    state.accountAlerts = [];
    state.accountModal = state.accountBusy = false;
    state.accountAlertError = false;
    select();
  }
  function select() {
    catalogSeq++;
    state.accountCatalog = null;
    state.accountPrefsDraft = null;
    runRead.cancel();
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
  function alerts({ fresh = false } = {}) {
    clearTimeout(initialAlerts);
    if (fresh) alertRead.cancel();
    return alertRead.read();
  }
  async function loadAlerts(signal) {
    if (!canProbe(state)) return;
    try {
      const response = await api('/alerts?state=open', { signal });
      if (signal.aborted || !canProbe(state)) return;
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
      if (!signal.aborted) state.accountAlertError = true;
    } finally {
      if (!signal.aborted) quiet();
    }
  }
  async function catalog(force = false) {
    const account = selected();
    if (!hasDirectory(state) || !canProbe(state) || !account || account.enabled === false || !canRun(account) || !account.capabilities?.modelCatalog
      || account.credentialConfigured === false || (!force && state.accountCatalog)
      || !(state.accountProbeDraft || account).fingerprintProbeEnabled) return;
    const seq = ++catalogSeq;
    state.accountCatalog = { ...state.accountCatalog, loading: true };
    if (force) render();
    try {
      const data = await api('/' + encodeURIComponent(account.id) + '/models' + (force ? '?refresh=1' : ''));
      if (seq !== catalogSeq || selected()?.id !== account.id) return;
      const models = [...new Set((data.models || []).filter(m => typeof m === 'string' && !secretLike.test(m)
        && /^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,159}$/.test(m) && !m.includes('://')))];
      state.accountCatalog = { models, stale: Boolean(data.stale), error: !models.length };
    } catch {
      if (seq === catalogSeq) state.accountCatalog = { ...state.accountCatalog, loading: false, error: true };
    } finally {
      if (seq === catalogSeq) quiet();
    }
  }
  async function loadRuns(signal) {
    const id = state.accountId;
    const external = reported(selected()) || id?.startsWith('reported_');
    if (!id || !(external ? hasDirectory(state) : canProbe(state)) || !needsRecords() || !visible()) return;
    try {
      const result = external
        ? await request('/api/account-directory/' + encodeURIComponent(id) + '/history', { secret: state.secret, signal })
        : await api('/' + encodeURIComponent(id) + '/fingerprint/runs', { signal });
      if (signal.aborted || id !== state.accountId || !(external ? hasDirectory(state) : canProbe(state))) return;
      state.accountRuns = (external ? result.modelChecks : result.runs) || [];
      state.accountRunsError = false;
    } catch {
      if (!signal.aborted) state.accountRunsError = true;
    } finally {
      if (!signal.aborted) quiet();
    }
  }
  async function sources() {
    if (!hasSources(state) || state.prefs.limitTab !== 'sources') return;
    const seq = ++sourcesSeq;
    try {
      const result = await request('/api/quota-sources', { secret: state.secret });
      if (seq !== sourcesSeq) return;
      state.accountSources = result.sources || [];
      state.sourceError = false;
    } catch {
      if (seq === sourcesSeq) state.sourceError = true;
    } finally { quiet(); }
  }
  async function sourceAction(action, id, reveal) {
    if (!hasSources(state) || state.accountBusy || state.prefs.limitTab !== 'sources') return;
    const generation = state.authorizationGeneration;
    const current = () => generation === state.authorizationGeneration && state.prefs.limitTab === 'sources';
    const source = state.accountSources?.find(s => s.sourceId === id);
    if (id && !source) return;
    if (action === 'cancel') {
      state.accountSourceDraft = null;
      render();
      return;
    }
    if (action === 'edit') {
      if (!id && state.presentation?.backgroundController) return;
      state.accountSourceDraft = {
        sourceId: id, sourceName: source?.sourceName || '', sourceKind: source?.sourceKind || 'account_pool',
        enabled: source?.enabled ?? true, staleAfterSeconds: String(source?.staleAfterSeconds ?? 900),
        expireAfterSeconds: String(source?.expireAfterSeconds ?? 86400), accountLimit: String(source?.accountLimit ?? 64)
      };
      render();
      return;
    }
    let path = '/api/quota-sources' + (source ? '/' + encodeURIComponent(id) : '');
    const options = { method: 'POST', secret: state.secret };
    if (action === 'save') {
      const draft = state.accountSourceDraft;
      if (!draft || draft.sourceId !== id) return;
      const { sourceName, sourceKind, enabled, staleAfterSeconds, expireAfterSeconds, accountLimit } = draft;
      options.method = id ? 'PATCH' : 'POST';
      options.body = { sourceName, sourceKind, enabled, staleAfterSeconds: +staleAfterSeconds,
        expireAfterSeconds: +expireAfterSeconds, accountLimit: +accountLimit };
    } else if (source && ['rotate-key', 'revoke-key'].includes(action)) {
      if (!await ask(tr('accounts.invalidate', { name: source.sourceName }), tr('accounts.' + action)) || !current()) return;
      path += '/' + action;
    } else return;
    if ((!id || action === 'rotate-key') && (state.presentation?.backgroundController || !reveal)) return;
    state.accountBusy = action;
    render();
    try {
      const result = await request(path, options);
      if (!current()) return;
      state.accountSourceDraft = null;
      if (result.key) reveal(result.key);
      else toast(tr('accounts.updated'));
      await refresh();
    } catch {
      if (current()) toast(tr('fingerprints.error.generic'));
    } finally {
      if (generation === state.authorizationGeneration) {
        state.accountBusy = false;
        quiet();
      }
    }
  }
  function scheduleRefresh() {
    // Legacy Hubs send the alert and its stats frame separately. Use a fixed
    // window and one trailing refresh so a busy stream cannot starve reads.
    if (!pending || pending.timer != null || refreshing) return;
    pending.timer = setTimeout(() => { void refresh({ history: false }); }, 100);
  }
  function invalidate(reason) {
    if (!canManageAccounts(state)) return;
    const alert = reason === 'account-alert' || reason === 'account-alert-acknowledged';
    if (reason !== 'account-update' && !(hasDirectory(state) && ['account-preferences', 'quota-update'].includes(reason)) && (!canProbe(state) || (!alert && reason !== 'account-fingerprint'))) return;
    if (!alert && !needsRecords()) return;
    if (!alert && !visible()) {
      deferredRecords = true;
      return;
    }
    if (alert) alertRead.cancel();
    pending ??= { history: false };
    pending.history ||= reason === 'account-alert' || reason === 'account-fingerprint';
    scheduleRefresh();
  }
  function reveal() {
    if (!deferredRecords || !visible()) return;
    deferredRecords = false;
    if (needsRecords()) return refresh({ fresh: true });
  }
  async function refresh({ history = true, waitForStream = false, fresh = false } = {}) {
    if (pending) {
      clearTimeout(pending.timer);
      history ||= pending.history;
      pending = null;
      fresh = true;
    }
    if (fresh) {
      alertRead.cancel();
      if (history) runRead.cancel();
    }
    // Prefer the post-handshake read to cover changes during connection setup.
    // A blocked stream must never prevent REST-only clients from seeing alerts.
    const deferAlerts = waitForStream && canProbe(state);
    if (deferAlerts) {
      clearTimeout(initialAlerts);
      initialAlerts = setTimeout(alerts, 1000);
    }
    // Keep alert verification available to desktop notifications while hidden.
    // The account list and history only need one catch-up on reveal.
    const records = needsRecords();
    deferredRecords = records && !visible();
    const task = Promise.allSettled([
      deferAlerts ? null : alerts(), history ? runRead.read() : null, records && !deferredRecords ? reload() : null,
      records && !deferredRecords ? sources() : null
    ]);
    refreshing = task;
    await task;
    if (refreshing === task) {
      if (needsRecords() && visible()) await catalog();
      refreshing = null;
      scheduleRefresh();
    }
  }
  async function field(key, value, repaint = true) {
    if (key === 'accountFilter' && hasDirectory(state) && typeof value === 'string') {
      state.accountFilter = value;
      render();
      return;
    }
    if (key.startsWith('source.') && hasSources(state) && state.accountSourceDraft && !state.accountBusy) {
      const name = key.slice(7);
      if (name !== 'sourceId' && Object.hasOwn(state.accountSourceDraft, name) && typeof state.accountSourceDraft[name] === typeof value
        && (typeof value !== 'string' || (value.length <= 64 && !secretLike.test(value)))) {
        state.accountSourceDraft[name] = value;
        if (repaint) render();
        return;
      }
      return false;
    }
    const account = selected();
    if (!account || state.accountBusy || state.accountsSaving || state.accountModal) return;
    if (hasDirectory(state) && Object.hasOwn(preferences(account), key)) {
      const original = preferences(account);
      if (typeof original[key] !== typeof value || (typeof value === 'string'
        && (secretLike.test(value) || value.length > (key === 'note' ? 256 : 64)))) return false;
      state.accountPrefsDraft = { ...state.accountPrefsDraft, [key]: value };
      if (repaint) render();
      return;
    }
    if (reported(account) || !canProbe(state) || (!canRun(account) && key !== 'quotaProbeEnabled')) return;
    if (key === 'catalogSelection') {
      if (value && state.accountCatalog?.models?.includes(value)) return command('add', value);
      return;
    }
    const draft = state.accountProbeDraft || probeDraft(account);
    if ((fixedProtocol(account) && ['baseUrl', 'allowPrivateNetwork', 'protocol'].includes(key))
      || (account.capabilities?.manualModel === false && ['requestedModel', 'expectedModel', 'acceptedAliases'].includes(key))
      || (account.capabilities?.editSchedule === false && ['scheduled', 'mode', 'intervalMinutes', 'intervalUnit', 'frequency', 'timeOfDay', 'timeZone'].includes(key))) return;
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
    if (key === 'frequency') draft.mode = value === 'daily_time' ? 'daily_time' : 'interval';
    if (key === 'frequency' && value !== 'custom' && value !== 'daily_time') {
      draft.intervalMinutes = value;
      draft.intervalUnit = '1';
    }
    draft[key] = value;
    state.accountProbeDraft = draft;
    if (key === 'fingerprintProbeEnabled' && value) void catalog();
    if (repaint) render();
  }
  async function command(action, value, credentialPatch) {
    if (!canManageAccounts(state) || state.accountBusy || state.accountsSaving || state.accountModal) return;
    const account = selected();
    const generation = state.authorizationGeneration;
    const current = () => generation === state.authorizationGeneration && account?.id === state.accountId;
    if (action === 'archived' && hasDirectory(state)) {
      state.accountArchived = !state.accountArchived;
      await reload();
      return;
    }
    if (action !== 'ack' && !account) return;
    if (action === 'discard') {
      state.accountPrefsDraft = null;
      state.accountProbeDraft = null;
      state.accountAccepted = '';
      render();
      return;
    }
    if (action !== 'save' && (reported(account) || !canProbe(state))) return;
    if (action === 'catalog') return catalog(true);
    if (action === 'add' || action === 'remove') {
      if (!canRun(account)) return;
      if (action === 'add' && account.capabilities?.manualModel === false && !state.accountCatalog?.models?.includes(value)) return;
      const draft = state.accountProbeDraft || probeDraft(account);
      if (action === 'remove') draft.models = draft.models.filter(item => item.requestedModel !== value);
      else if (!addModel(draft, value)) return toast(tr('accounts.modelLimit'));
      state.accountProbeDraft = draft;
      render();
      return;
    }
    let path;
    let preferencePatch;
    let draftEndpointChanged = false;
    let options = { method: 'POST' };
    if (action === 'ack') {
      if (!state.accountAlerts.some(item => item.alertId === value)) return;
      path = '/alerts/' + encodeURIComponent(value) + '/ack';
    } else if (action === 'run') {
      if (!canRun(account) || state.accountProbeDraft || !account.fingerprintProbeEnabled || account.enabled === false) return;
      const models = account.fingerprintConfig?.models?.map(item => item.requestedModel) || [];
      if (!models.length || !await ask(tr('accounts.confirmRun', {
        name: account.name, models: models.join(', ')
      }), tr('accounts.run')) || !current()) return;
      path = '/' + encodeURIComponent(account.id) + '/fingerprint/run';
      options = { ...options, body: { confirmed: true, models }, timeoutMs: 600000 };
    } else if (action === 'save') {
      const draft = state.accountProbeDraft;
      preferencePatch = hasDirectory(state) && state.accountPrefsDraft ? { ...state.accountPrefsDraft } : null;
      if (preferencePatch && Object.hasOwn(preferencePatch, 'quotaIntervalMinutes')) {
        const minutes = Number(preferencePatch.quotaIntervalMinutes);
        if (!Number.isInteger(minutes) || (minutes !== 0 && (minutes < 5 || minutes > 10080))) return toast(tr('accounts.quotaMinutes'));
        preferencePatch.quotaIntervalMinutes = minutes;
      }
      if (!reported(account) && (draft || credentialPatch)) {
        if (draft) {
          if (!canProbe(state)) return;
          draftEndpointChanged = ['protocol', 'baseUrl', 'allowPrivateNetwork'].some(key => draft[key] !== probeDraft(account)[key]);
          if (draft.requestedModel.trim() || (draft.fingerprintProbeEnabled && !draft.models.length)) return toast(tr('accounts.modelLimit'));
          if (draft.mode === 'interval' && (!Number.isInteger(intervalInMinutes(draft))
            || intervalInMinutes(draft) < 30 || intervalInMinutes(draft) > 10080)) return toast(tr('accounts.minutes'));
          if (((draft.quotaProbeEnabled && !account.quotaProbeEnabled) || (draft.fingerprintProbeEnabled && !account.fingerprintProbeEnabled))
            && (!await consent(account) || !current())) return;
        }
        path = '/' + encodeURIComponent(account.id);
        options = { method: 'PATCH', body: { ...credentialPatch, ...draft ? probePatch(account, draft, state.accountAccepted) : {} } };
      }
      if (!path && !preferencePatch) return toast(tr('accounts.updated'));
    } else return;
    state.accountBusy = action;
    render();
    let committed = false;
    try {
      if (path) await api(path, options);
      if (generation !== state.authorizationGeneration) return;
      if (action === 'save') {
        committed = Boolean(path);
        if (current()) {
          state.accountProbeDraft = null;
          state.accountAccepted = '';
          if (credentialPatch?.credential || credentialPatch?.enabled || draftEndpointChanged) {
            invalidateCatalog();
          }
        }
        if (preferencePatch) {
          await request('/api/account-directory/' + encodeURIComponent(account.id) + '/preferences',
            { secret: state.secret, method: 'PATCH', body: preferencePatch });
          if (current()) state.accountPrefsDraft = null;
        }
        if (current()) toast(tr('accounts.updated'));
      }
      if (action === 'ack') {
        state.accountAlerts = state.accountAlerts.filter(item => item.alertId !== value);
      }
      if (generation !== state.authorizationGeneration) return;
      await refresh({ history: action === 'run' || reported(account), fresh: true });
      return true;
    } catch {
      if (generation === state.authorizationGeneration) {
        toast(tr(committed ? 'accounts.partial' : 'fingerprints.error.generic'));
        if (committed) await refresh();
      }
    } finally {
      if (generation === state.authorizationGeneration) {
        state.accountBusy = false;
        quiet();
      }
    }
  }
  function invalidateCatalog() {
    catalogSeq++;
    state.accountCatalog = null;
  }
  return { reset, select, consent, alerts, runs: runRead.read, refresh, invalidate, reveal, command, field, catalog, sourceAction, invalidateCatalog };
}
