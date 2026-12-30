import { HUB_ACCOUNT_PROVIDERS, clientLabel, isBrowserLoginProvider } from '../../../../shared-ui/core/data.js';
import { tr } from '../../../../shared-ui/core/viewContext.js';
import { canManageAccounts, canProbe, canRun, hasSources, probeDraft, publicEndpoint, reported } from '../../../../shared-ui/core/accountProbes.js';
import { canUseFingerprints } from '../../../../shared-ui/core/modelFingerprintActions.js';
import { accountNote, accountSummary, accountTabs, alertLabels, alertText, directorySelection, identity,
  checkCost, modelStatuses, originLabel, preferenceFields, probeFields, quotaSnapshot, runRow, sourceFields, sourceNote, titleFor } from '../../../../shared-ui/views/accountWorkspace.js';
import { fingerprintSettings } from './settings.js';

function credentials(state, page, bind, account) {
  const form = state.nativeAccount || { name: account.name, label: account.label, provider: account.provider,
    baseUrl: publicEndpoint(account.credentialMetadata?.baseUrl), adapter: account.credentialMetadata?.adapter || 'newapi' };
  const provider = form.provider;
  const action = (key, accepts) => bind('nativeCredential', [key], accepts);
  const input = (key, label, secret = false) => ({
    id: 'credential-' + key, kind: secret ? 'password' : 'text', title: tr(label),
    ...secret ? {} : { selected: form[key] || '' },
    key: action(key, value => typeof value === 'string' && value.length <= 16384)
  });
  const options = HUB_ACCOUNT_PROVIDERS.map(({ id, label }) => ({
    value: id, title: id === 'thirdparty' ? tr('accounts.channels') : label || clientLabel(id)
  }));
  const settings = account ? [] : [{
    id: 'accountProvider', kind: 'choice', title: tr('accounts.provider'), selected: provider, items: options,
    key: action('provider', value => options.some(item => item.value === value))
  }];
  settings.push(input('name', 'accounts.name'), input('label', 'accounts.label'));
  const buttons = [];
  if (isBrowserLoginProvider(provider)) {
    buttons.unshift({ title: tr(account ? 'accounts.oauthRestart' : 'accounts.oauthStart'), key: action('oauth') });
    if (state.oauthSession?.provider === provider) settings.push(input('redirectUrl', 'accounts.oauthStep2', true));
    if (account) buttons.push({ title: tr('accounts.clearCredential'), key: action('clear') });
  } else {
    if (provider === 'thirdparty') {
      settings.push(input('baseUrl', 'accounts.thirdPartyBaseUrl'), {
        id: 'adapter', title: tr('accounts.thirdPartyAdapter'), kind: 'choice', selected: form.adapter,
        items: [{ value: 'newapi', title: 'New API / OneAPI' }, { value: 'custom', title: tr('accounts.custom') }],
        key: action('adapter', value => ['newapi', 'custom'].includes(value))
      });
    }
    if (['thirdparty', 'deepseek', 'openrouter', 'minimax'].includes(provider)) settings.push(input('apiKey', 'accounts.apiKey', true));
    else settings.push(input('credentialJson', 'accounts.modeJson', true));

  }
  page.cards.push({ title: tr(account ? 'accounts.edit' : 'accounts.add'), note: tr('accounts.nativeHint'), settings, buttons });
}

export function accounts(state, page, stats, bind, quota, limits) {
  const action = (name, title, value = '', disabled = false) => ({
    title, disabled, key: bind('accountAction', [name, value], () => !disabled)
  });
  const account = state.accounts?.find(item => item.id === state.accountId);
  const busy = Boolean(state.accountBusy || state.accountsSaving);
  const tab = state.prefs.limitTab;
  const settings = list => list.map(field => ({
    ...field, disabled: busy || field.disabled, key: bind('accountField', [field.id], v => !field.disabled && !busy &&
      (!field.items || field.items.some(option => option.value === v)))
  }));
  function pane(close, build) {
    const start = page.cards.length;
    page.paneClose = close;
    build();
    for (const card of page.cards.slice(start)) card.inPane = true;
  }
  page.buttons = accountTabs(state).map(([id, title]) => ({ ...action('tab', title, id), primary: tab === id }));
  if (tab === 'profiles' && canUseFingerprints(state)) return fingerprintSettings(state, page, bind);
  if (tab === 'health' || !canManageAccounts(state)) return limits(state, page, stats, bind);
  if (tab === 'sources' && hasSources(state)) {
    page.notice = tr(state.sourceError ? 'fingerprints.error.generic' : 'accounts.sourceWeb');
    for (const source of state.accountSources || []) {
      const buttons = [action('source.edit', tr('actions.edit'), source.sourceId, busy)];
      if (source.keyConfigured) buttons.push(action('source.revoke-key', tr('accounts.revoke-key'), source.sourceId, busy));
      page.cards.push({ title: source.sourceName, note: sourceNote(source, state.locale) + ' · ' + source.sourceId, buttons });
    }
    const source = state.accountSourceDraft;
    if (source) pane(action('source.cancel', tr('actions.close'), '', busy), () => {
      page.cards.push({ title: tr('accounts.sources'), settings: settings(sourceFields(source)),
        buttons: [action('source.save', tr('actions.save'), source.sourceId, busy)] });
    });
    return;
  }
  if (state.accountsError || state.accountAlertError) page.notice = tr('fingerprints.error.generic');
  if (state.accountsLoading && !state.accounts) page.loading = tr('loading');
  const { records, filters, archived } = directorySelection(state);
  if (filters.length) page.fields = settings(filters);
  if (archived) page.buttons.push(action('archived', archived));
  page.metrics = accountSummary(records, state.locale);
  const analysis = tab === 'analysis';
  if (!analysis && state.authorization.capabilities?.hubAccounts !== false) page.buttons.push({ title: tr('accounts.add'), key: bind('nativeCredential', ['new']) },
    action('refreshAll', tr('limits.refreshHub'), '', state.limitsRefreshing));
  else if (analysis && canUseFingerprints(state)) page.buttons.push(action('tab', tr('accounts.advanced'), 'profiles'));
  page.empty = tr('accounts.empty');
  for (const item of records) {
    const rows = alertLabels(item).map(title => ({ title, warning: true }));
    if (item.quotaProbeEnabled === false && !item.limits) rows.push({ title: tr('accounts.quota'), value: tr(reported(item) ? 'limits.awaitingReport' : 'accounts.off') });
    else rows.push({ ...quota(quotaSnapshot(item, state.locale), state.locale), title: tr('accounts.quota') });
    if (reported(item)) {
      rows.push(...modelStatuses(item).map(m => {
        const row = runRow(m, state.locale);
        return { title: row.note, note: row.title, value: identity(m.status) };
      }));
    } else if (canProbe(state) && canRun(item)) {
      const fp = item.fingerprint;
      rows.push({ title: tr('accounts.fingerprint'), value: item.fingerprintProbeEnabled ? identity(fp?.overallStatus) : tr('accounts.off'),
        note: item.fingerprintProbeEnabled && fp?.lastRunAt ? new Date(fp.lastRunAt).toLocaleString(state.locale) : '' });
      if (item.fingerprintProbeEnabled) rows.push(...modelStatuses(item).map(m => ({ title: m.requestedModel, value: identity(m.status) })));
    }
    for (const alert of (state.accountAlerts || []).filter(a => a.accountId === item.id)) {
      rows.unshift({ title: alertText(alert), warning: true, warningText: tr('accounts.warning'),
        menu: [action('ack', tr('accounts.ack'), alert.alertId, busy)] });
    }
    page.cards.push({ title: titleFor(item), note: [originLabel(item), accountNote(item)].filter(Boolean).join(' · '),
      rows, buttons: [action('configure', tr('accounts.configure'), item.id)] });
  }
  if (!account && state.nativeAccount && !state.accountId) {
    pane({ title: tr('actions.close'), key: bind('nativeCredential', ['cancel']) }, () => credentials(state, page, bind));
  }
  if (!account) return;
  pane(action('back', tr('actions.close'), '', busy), () => {
    const external = reported(account);
    const draft = state.accountProbeDraft || probeDraft(account);
    const fields = probeFields(account, draft, state);
    const enabled = canProbe(state) && !external;
    const prefs = preferenceFields(account, state).filter(p => p.id !== 'quotaIntervalMinutes' || draft.quotaProbeEnabled);
    page.cards.push({ title: titleFor(account), note: accountNote(account), settings: settings(prefs) });
    if (!external && account.capabilities?.editCredential !== false) credentials(state, page, bind, account);
    if (enabled) {
      page.cards.push({ title: tr('accounts.configure'), settings: settings([...fields.quota, ...fields.fingerprint]),
        buttons: [action('refresh', tr('accounts.refreshQuota'), account.id, busy || account.enabled === false)] });
    }
    if (enabled && fields.fingerprint.length && draft.fingerprintProbeEnabled) {
      const buttons = fields.presets.map(m => action('add', '+ ' + m, m, busy));
      if (fields.model.length) buttons.push(action('catalog', tr('accounts.refresh'), '', busy || state.accountCatalog?.loading));
      if (fields.manual.length) buttons.push(action('add', tr('accounts.addModel'), '', busy));
      page.cards.push({
        title: tr('accounts.models') + ' · ' + draft.models.length + '/10', note: fields.catalogNote,
        rows: draft.models.map(m => ({ title: m.requestedModel, note: m.expectedModel === m.requestedModel ? '' : m.expectedModel,
          menu: [action('remove', tr('actions.delete'), m.requestedModel, busy)] }))
      });
      page.cards.push({ settings: settings([...fields.model, ...fields.manual, ...fields.endpoint]), buttons });
      page.cards.push({ title: tr('fingerprints.schedule'), note: checkCost(draft), settings: settings(fields.timing),
        buttons: [action('run', tr(state.accountBusy === 'run' ? 'fingerprints.state.running' : 'accounts.run'), '',
          busy || !!state.accountProbeDraft || !account.fingerprintProbeEnabled || account.enabled === false || !draft.models.length)] });
    }
    const actions = [state.nativeAccount && !external ? { title: tr('actions.save'), key: bind('nativeCredential', ['save']) }
      : action('save', tr('actions.save'), '', busy)];
    if (!external) actions.push(action('toggle', tr(account.enabled === false ? 'accounts.enabled' : 'accounts.statusDisabled'), account.id, busy),
      action('delete', tr('actions.delete'), account.id, busy));
    page.cards.push({ title: tr('fingerprints.tab.history'), note: state.accountRunsError ? tr('fingerprints.error.generic') : '',
      buttons: actions, rows: (state.accountRuns || []).map(run => {
        const row = runRow(run, state.locale);
        return { title: row.title, note: row.note, value: identity(row.status) };
      }) });
  });
}
