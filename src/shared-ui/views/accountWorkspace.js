import { clientLabel, limitCards, quotaAttentionLevel } from '../core/data.js';
import { formatRelative } from '../core/format.js';
import { canManageAccounts, canProbe, intervals, isSubscription, probeDraft, protocols, publicEndpoint } from '../core/accountProbes.js';
import { canUseFingerprints } from '../core/modelFingerprintActions.js';
import { appState, escapeHtml as esc, optionList, toolIconHtml, tr, viewHelper } from '../core/viewContext.js';
import { formatLimitBadge, formatLimitHint, renderLimitCardWindows, renderLimits } from './limits.js';
import { renderModelFingerprintSection } from './modelFingerprints.js';

export function accountTabs(state) {
  const tabs = [['overview', tr('nav.overview')], ['health', tr('limits.health')]];
  if (canUseFingerprints(state)) tabs.push(['profiles', tr('management.section.modelFingerprints')]);
  return tabs;
}

export function quotaSnapshot(account, locale) {
  const provider = { provider: account.provider, status: account.status, ...account.limits };
  if (account.enabled === false) provider.status = 'disabled';
  return limitCards({ limits: { providers: [provider] } }, locale)[0];
}

export function accountSummary(records, locale) {
  const healthy = records.filter(account => {
    const card = quotaSnapshot(account, locale);
    return account.quotaProbeEnabled !== false && card.status === 'ok' && !card.stale && quotaAttentionLevel(card) === 'none';
  });
  return [
    { title: tr('status.accounts'), value: records.length },
    { title: tr('limits.healthy'), value: healthy.length },
    { title: tr('accounts.alerts'), value: records.reduce((n, a) => n + (a.fingerprint?.openAlertsCount || 0), 0) }
  ];
}

export function identity(status) {
  return tr(({ unexpected: 'accounts.mismatch', failed: 'fingerprints.state.failed', running: 'fingerprints.state.running',
    expected: 'accounts.statusOk', accepted_alias: 'fingerprints.identity.acceptedAlias' })[status] || 'fingerprints.unknown');
}
function badge(status) {
  const tone = ['expected', 'accepted_alias'].includes(status) ? 'ok' : ['unexpected', 'failed'].includes(status) ? 'warn bad' : 'stale';
  return `<span class="badge ${tone}">${esc(identity(status))}</span>`;
}

export function modelStatuses(account) {
  return (account.fingerprintConfig?.models || []).map(({ requestedModel }) => {
    const run = account.fingerprint?.models?.find(item => item.requestedModel === requestedModel);
    return { requestedModel, status: run?.state === 'completed' ? run.identityStatus : run?.state || 'unknown' };
  });
}
export function runRow(run, locale) {
  const time = Date.parse(run.startedAt);
  return {
    title: [Number.isFinite(time) ? new Date(time).toLocaleString(locale) : '—',
      tr(run.triggerSource === 'scheduled' ? 'fingerprints.source.scheduled' : 'fingerprints.source.manual')].join(' · '),
    note: [`${tr('fingerprints.requested')} ${run.requestedModel} → ${tr('fingerprints.reported')} ${run.reportedModel || '—'}`,
      tr('accounts.usage', { ms: run.latencyMs ?? '—', input: run.inputTokens ?? '—', output: run.outputTokens ?? '—' }),
      /^[a-z0-9_]{1,64}$/.test(run.errorCode || '') && run.errorCode].filter(Boolean).join(' · '),
    status: run.state === 'completed' ? run.identityStatus : run.state
  };
}

// A shared list of public fields for the DOM and WinUI. Credentials never enter this projection.
export function probeFields(account, draft) {
  const field = (id, label, pairs, disabled = false) => ({
    id, title: tr(label), disabled,
    ...(typeof draft[id] === 'boolean' ? { kind: 'switch', checked: draft[id] }
      : { kind: pairs ? 'choice' : 'text', selected: draft[id], items: pairs?.map(([value, title]) => ({ value, title })) })
  });
  const codex = account.provider === 'codex';
  const names = ['openaiChat', 'openaiResponses', 'anthropicMessages'];
  const protocol = field('protocol', 'fingerprints.protocol', codex ? [['codex_cli', 'Codex CLI']]
    : protocols.map((id, i) => [id, tr('fingerprints.protocol.' + names[i])]), codex);
  const timing = [field('scheduled', 'accounts.auto'), field('mode', 'fingerprints.schedule',
    [['interval', tr('accounts.interval')], ['daily_time', tr('accounts.daily')]])];
  if (draft.mode === 'daily_time') {
    const zones = [...new Set([draft.timeZone, 'UTC', ...(Intl.supportedValuesOf?.('timeZone') || [])])];
    timing.push(field('timeOfDay', 'accounts.time'), field('timeZone', 'accounts.zone', zones.map(zone => [zone, zone])));
  } else {
    const options = intervals.map(n => [String(n), tr(n < 1440 ? 'fingerprints.schedule.hours' : 'fingerprints.schedule.days',
      { count: n < 1440 ? n / 60 : n / 1440 })]);
    if (!intervals.includes(Number(draft.intervalMinutes))) options.push([draft.intervalMinutes, new Intl.NumberFormat(appState().locale, { style: 'unit', unit: 'minute' }).format(Number(draft.intervalMinutes))]);
    timing.push(field('intervalMinutes', 'accounts.interval', options));
  }
  return {
    quota: [field('quotaProbeEnabled', 'accounts.quota')],
    fingerprint: [field('fingerprintProbeEnabled', 'accounts.fingerprint'), protocol,
      ...codex ? [] : [field('baseUrl', 'accounts.override'), field('allowPrivateNetwork', 'fingerprints.form.allowPrivateNetwork')]],
    model: [field('requestedModel', 'fingerprints.requested'), field('expectedModel', 'accounts.expected'),
      field('acceptedAliases', 'accounts.aliases')],
    presets: codex ? ['gpt-6.3-astra', 'gpt-6.2-sol'] : draft.protocol === 'anthropic_messages'
      ? ['claude-sonnet-4-5', 'claude-haiku-4-5'] : ['gpt-4o', 'deepseek-chat'],
    timing
  };
}

function controls(fields) {
  return fields.map(({ id, title, checked, kind, selected, items, disabled }) => {
    const attr = `id="probe-${id}" data-probe-field="${id}" aria-label="${esc(title)}"${disabled ? ' disabled' : ''}`;
    const control = kind === 'switch' ? `<fluent-switch name="${id}" ${attr}${checked ? ' checked' : ''}></fluent-switch>`
      : kind === 'choice' ? `<fluent-dropdown ${attr}>${optionList(items.map(i => [i.value, i.title]), selected)}</fluent-dropdown>`
        : `<input ${attr} type="${id === 'timeOfDay' ? 'time' : id === 'baseUrl' ? 'url' : 'text'}" autocomplete="off" value="${esc(selected)}">`;
    return `<label class="field account-control"><span>${esc(title)}</span>${control}</label>`;
  }).join('');
}
function button(action, label, value = '', disabled = false, primary = false) {
  return `<fluent-button type="button" appearance="${primary ? 'primary' : 'secondary'}" data-account-action="${action}"${action === 'new' ? ' data-account-add' : ''}
    data-value="${esc(value)}"${disabled ? ' disabled' : ''}>${esc(label)}</fluent-button>`;
}

function quota(account) {
  if (account.quotaProbeEnabled === false) return tr('accounts.off');
  const card = quotaSnapshot(account, appState().locale);
  const time = account.lastSuccessAt || card.updatedAt;
  return `<div class="account-line">${formatLimitBadge(card)}
    <small>${time ? esc(tr('limits.lastFetched', { time: formatRelative(time, appState().locale) })) : '—'}</small></div>
    ${renderLimitCardWindows(card)}<small>${esc(formatLimitHint(card))}</small>`;
}
function fingerprint(account) {
  if (!account.fingerprintProbeEnabled) return tr('accounts.off');
  const fp = account.fingerprint;
  return `<div class="account-line">${badge(fp?.overallStatus)}
    <small>${tr('fingerprints.lastCheck')} · ${fp?.lastRunAt ? esc(formatRelative(fp.lastRunAt, appState().locale)) : '—'}</small></div>
    <div class="account-line">${modelStatuses(account).map(m => `<span>${esc(m.requestedModel)} ${badge(m.status)}</span>`).join('')}</div>`;
}

export function alertText(alert) {
  return [tr('accounts.mismatch'), alert.model, alert.reportedModel].filter(Boolean).join(' · ');
}
function alerts(account, compact = false) {
  const state = appState();
  const open = (state.accountAlerts || []).filter(a => a.accountId === account.id)
    .sort((a, b) => Number(b.alertId === state.accountAlertId) - Number(a.alertId === state.accountAlertId));
  if (!open.length) return account.fingerprint?.openAlertsCount ? `<p class="notice warn">${tr('accounts.mismatch')}</p>` : '';
  return open.slice(0, compact ? 1 : undefined).map(a => `<div class="notice warn account-line" role="alert">
    ${esc(alertText(a))}${button('ack', tr('accounts.ack'), a.alertId, state.accountBusy)}</div>`).join('');
}
export function accountBanner(state) {
  const alert = state.accountAlerts?.[0];
  if (!alert || state.accountId === alert.accountId || state.presentation?.backgroundController) return '';
  return `<aside class="notice warn account-line" role="alert">${esc(tr('accounts.warning'))}
    ${button('alert', tr('accounts.configure'), alert.alertId)}</aside>`;
}
function card(account) {
  const id = esc(account.id);
  return `<article class="panel account-tile">
    <header class="account-line">${toolIconHtml(account.provider)}<strong>${esc(account.name || clientLabel(account.provider))}</strong>
      <span class="badge">${isSubscription(account.provider) ? tr('accounts.subscription') : 'API'}</span>
      ${button('configure', tr('accounts.configure'), account.id)}</header>
    <small>${esc([clientLabel(account.provider), account.label, account.accountEmail].filter(Boolean).join(' · '))}</small>
    ${alerts(account, true)}
    <strong>${tr('accounts.quota')}</strong>${quota(account)}
    ${canProbe(appState()) ? `<strong>${tr('accounts.fingerprint')}</strong>${fingerprint(account)}` : ''}
    <div class="account-line"><fluent-button appearance="transparent" data-account-toggle="${id}">${tr(account.enabled === false ? 'accounts.enabled' : 'accounts.statusDisabled')}</fluent-button>
      <fluent-button appearance="transparent" class="danger-btn" data-account-delete="${id}">${tr('actions.delete')}</fluent-button></div>
  </article>`;
}
function config(account) {
  const state = appState();
  const d = state.accountProbeDraft || probeDraft(account);
  const fields = probeFields(account, d);
  const busy = state.accountBusy || state.accountsSaving;
  const enabled = canProbe(state);
  const runs = (state.accountRuns || []).map(run => runRow(run, state.locale));
  const models = d.models.map(m => `<div class="account-line"><strong>${esc(m.requestedModel)}</strong>
    <span>→ ${esc([m.expectedModel, ...m.acceptedAliases].join(' · '))}</span>
    ${button('remove', tr('actions.delete'), m.requestedModel, busy)}</div>`).join('');
  return `<div class="account-config" data-account-config aria-busy="${Boolean(busy)}">
    <header class="account-line">${button('back', tr('accounts.back'))}<h2>${esc(account.name)}</h2></header>
    ${enabled ? `<section class="panel account-tile"><h3>${tr('accounts.alerts')}</h3>${alerts(account) || '—'}</section>` : ''}
    <section class="panel account-line"><strong>${tr('fingerprints.credential')}</strong>
      <span>${esc(publicEndpoint(account.credentialMetadata?.baseUrl) || clientLabel(account.provider))}</span>
      <fluent-button data-account-edit="${esc(account.id)}">${tr('actions.edit')}</fluent-button></section>
    <section class="panel account-tile">${enabled ? controls(fields.quota) : tr('accounts.quota')}
      ${quota(account)}
      <fluent-button data-account-refresh="${esc(account.id)}"${busy || account.enabled === false ? ' disabled' : ''}>${tr('accounts.refreshQuota')}</fluent-button>
    </section>
    ${enabled ? `<fieldset class="panel account-tile"${busy ? ' disabled' : ''}>
      ${controls(fields.fingerprint)}${fingerprint(account)}
      <strong>${tr('accounts.models')} · ${d.models.length}/10</strong>${models}
      <div class="account-line">${fields.presets.map(m => button('add', '+ ' + m, m, d.models.length >= 10)).join('')}</div>
      <div class="account-fields">${controls(fields.model)}</div>
      ${button('add', tr('accounts.addModel'), '', d.models.length >= 10)}
      <div class="account-fields">${controls(fields.timing)}</div>
      <p class="muted tiny">${tr('accounts.cost')}</p>
      <div class="account-line">${button('save', tr('actions.save'), '', busy, true)}
        ${button('discard', tr('actions.cancel'), '', busy)}
        ${button('run', tr(state.accountBusy === 'run' ? 'fingerprints.state.running' : 'accounts.run'), '',
          busy || !account.fingerprintProbeEnabled || !d.models.length || account.enabled === false || state.accountProbeDraft)}</div>
    </fieldset>
    <section class="panel account-tile"><h3>${tr('fingerprints.tab.history')}</h3>
      ${state.accountRunsError ? tr('fingerprints.error.generic') : ''}
      ${runs.map(row => `<div class="account-line">${esc(row.title)} ${badge(row.status)}<span>${esc(row.note)}</span></div>`).join('') || '—'}
    </section>` : ''}</div>`;
}

export function renderAccountWorkspace(options) {
  const state = appState();
  const requested = state.prefs?.limitTab;
  const tab = requested === 'profiles' && !canUseFingerprints(state) ? 'overview' : requested;
  const health = tab === 'health';
  const local = state.authorization?.role === 'local';
  const tabs = `<div class="account-line account-tabs">${accountTabs(state).map(([id, title]) =>
    button('tab', title, id, false, (tab || 'overview') === id)).join('')}</div>`;
  if (tab === 'profiles' && canUseFingerprints(state)) return tabs + renderModelFingerprintSection();
  if (local) return tabs + `<div class="notice">${tr('fingerprints.connectHub')}</div>` + renderLimits(options);
  if (health || !canManageAccounts(state)) return tabs + renderLimits(options);
  if (state.accountsLoading && !state.accounts) return viewHelper('loadingHtml')();
  if (state.accountsError && !state.accounts) return viewHelper('managementError')(tr('accounts.title'), state.accountsError, 'accounts-retry');
  const records = state.accounts || [];
  const selected = records.find(a => a.id === state.accountId);
  if (selected) return config(selected);
  const summary = accountSummary(records, state.locale).map(({ title, value }) =>
    `<div class="summary-chip"><span class="summary-label">${esc(title)}</span><strong>${value}</strong></div>`).join('');
  return `${tabs}<div class="summary-grid account-summary">${summary}</div>
    <div class="account-line account-actions">${button('new', tr('accounts.add'), '', false, true)}
      <fluent-button data-limits-refresh-all${state.limitsRefreshing ? ' disabled' : ''}>${tr('limits.refreshAll')}</fluent-button></div>
    ${state.accountAlertError || state.accountsError ? `<p class="notice warn">${tr('fingerprints.error.generic')}</p>` : ''}
    <div class="account-grid">${records.map(card).join('') || viewHelper('emptyHtml')('accounts.empty')}</div>`;
}
