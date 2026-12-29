import { HUB_ACCOUNT_PROVIDERS, clientLabel, isBrowserLoginProvider } from '../../../../shared-ui/core/data.js';
import { tr } from '../../../../shared-ui/core/viewContext.js';
import { canManageAccounts, canProbe, isSubscription, probeDraft } from '../../../../shared-ui/core/accountProbes.js';
import { accountSummary, accountTabs, alertText, identity, modelStatuses, probeFields, quotaSnapshot, runRow } from '../../../../shared-ui/views/accountWorkspace.js';
import { fingerprintSettings } from './settings.js';

function credentials(state, page, bind, account) {
  const form = state.nativeAccount;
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
  const buttons = [{ title: tr('actions.cancel'), key: action('cancel') }];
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
    if (account) buttons.push({ title: tr('actions.save'), key: action('save') });
  }
  page.cards.push({ title: tr(account ? 'accounts.edit' : 'accounts.add'), note: tr('accounts.nativeHint'), settings, buttons });
}

export function accounts(state, page, stats, bind, quota, limits) {
  const action = (name, title, value = '', disabled = false) => ({
    title, disabled, key: bind('accountAction', [name, value], () => !disabled)
  });
  const records = state.accounts || [];
  const account = records.find(item => item.id === state.accountId);
  const busy = Boolean(state.accountBusy || state.accountsSaving);
  const tab = state.prefs.limitTab;
  if (state.nativeAccount && canManageAccounts(state)) return credentials(state, page, bind, account);
  page.buttons = account ? [action('back', tr('accounts.back'))]
    : accountTabs(state).map(([id, title]) => ({ ...action('tab', title, id), primary: tab === id }));
  if (tab === 'profiles' && accountTabs(state).some(([id]) => id === tab)) return fingerprintSettings(state, page, bind);
  if (tab === 'health' || !canManageAccounts(state)) return limits(state, page, stats, bind);
  if (state.accountsError || state.accountAlertError) page.notice = tr('fingerprints.error.generic');
  if (state.accountsLoading && !state.accounts) page.loading = tr('loading');
  if (!account) {
    page.metrics = accountSummary(records, state.locale);
    page.buttons.push({ title: tr('accounts.add'), key: bind('nativeCredential', ['new']) },
      action('refreshAll', tr('limits.refreshAll'), '', state.limitsRefreshing));
    page.empty = tr('accounts.empty');
  }
  for (const item of account ? [account] : records) {
    const rows = [];
    if (item.quotaProbeEnabled === false) rows.push({ title: tr('accounts.quota'), value: tr('accounts.off') });
    else rows.push({ ...quota(quotaSnapshot(item, state.locale), state.locale), title: tr('accounts.quota') });
    if (canProbe(state)) {
      const fp = item.fingerprint;
      rows.push({ title: tr('accounts.fingerprint'), value: item.fingerprintProbeEnabled ? identity(fp?.overallStatus) : tr('accounts.off'),
        note: item.fingerprintProbeEnabled && fp?.lastRunAt ? new Date(fp.lastRunAt).toLocaleString(state.locale) : '' });
      if (item.fingerprintProbeEnabled) rows.push(...modelStatuses(item).map(m => ({ title: m.requestedModel, value: identity(m.status) })));
    }
    const buttons = account ? [{ title: tr('accounts.edit'), key: bind('nativeCredential', ['edit']) },
      action('refresh', tr('accounts.refreshQuota'), item.id, busy || item.enabled === false)]
      : [action('configure', tr('accounts.configure'), item.id),
        action('toggle', tr(item.enabled === false ? 'accounts.enabled' : 'accounts.statusDisabled'), item.id),
        action('delete', tr('actions.delete'), item.id)];
    for (const alert of state.accountAlerts.filter(a => a.accountId === item.id)) {
      rows.unshift({ title: alertText(alert), warning: true, warningText: tr('accounts.warning'),
        menu: [action('ack', tr('accounts.ack'), alert.alertId, busy)] });
    }
    page.cards.push({ title: item.name, note: [clientLabel(item.provider), item.label,
      isSubscription(item.provider) ? tr('accounts.subscription') : 'API'].filter(Boolean).join(' · '), rows, buttons });
  }
  if (!account || !canProbe(state)) return;
  const draft = state.accountProbeDraft || probeDraft(account);
  const fields = probeFields(account, draft);
  const settings = list => list.map(field => ({
    ...field, key: bind('accountField', [field.id], v => !field.disabled && !busy &&
      (!field.items || field.items.some(option => option.value === v)))
  }));
  page.cards.push({ title: tr('accounts.configure'), settings: settings([...fields.quota, ...fields.fingerprint]) });
  page.cards.push({
    title: tr('accounts.models') + ' · ' + draft.models.length + '/10',
    rows: draft.models.map(m => ({ title: m.requestedModel, note: [m.expectedModel, ...m.acceptedAliases].join(' · '),
      menu: [action('remove', tr('actions.delete'), m.requestedModel, busy)] })),
    settings: settings(fields.model), buttons: [...fields.presets.map(m => action('add', '+ ' + m, m, busy)),
      action('add', tr('accounts.addModel'), '', busy)]
  });
  page.cards.push({ title: tr('fingerprints.schedule'), note: tr('accounts.cost'), settings: settings(fields.timing),
    buttons: [action('save', tr('actions.save'), '', busy), action('discard', tr('actions.cancel'), '', busy),
      action('run', tr(state.accountBusy === 'run' ? 'fingerprints.state.running' : 'accounts.run'), '',
        busy || !!state.accountProbeDraft || !account.fingerprintProbeEnabled || account.enabled === false || !draft.models.length)] });
  page.cards.push({ title: tr('fingerprints.tab.history'), note: state.accountRunsError ? tr('fingerprints.error.generic') : '',
    rows: state.accountRuns.map(run => {
      const row = runRow(run, state.locale);
      return { title: row.title, note: row.note, value: identity(row.status) };
    }) });
}
