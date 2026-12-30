import { clientLabel, limitCards, quotaAttentionLevel } from '../core/data.js';
import { formatRelative } from '../core/format.js';
import { canManageAccounts, canProbe, canRun, fixedProtocol, hasDirectory, hasSources, intervalInMinutes, intervals, isSubscription, preferences, probeDraft, protocols, reported } from '../core/accountProbes.js';
import { canUseFingerprints } from '../core/modelFingerprintActions.js';
import { appState, escapeHtml as esc, optionList, toolIconHtml, tr, viewHelper } from '../core/viewContext.js';
import { formatLimitBadge, formatLimitHint, renderLimitCardWindows, renderLimits } from './limits.js';
import { renderModelFingerprintSection } from './modelFingerprints.js';

export function accountTabs(state) {
  const tabs = [['overview', tr('nav.overview')], ['health', tr('limits.health')]];
  if (hasDirectory(state)) tabs.push(['analysis', tr('accounts.analysis')]);
  else if (canUseFingerprints(state)) tabs.push(['profiles', tr('management.section.modelFingerprints')]);
  if (hasSources(state)) tabs.push(['sources', tr('accounts.sources')]);
  return tabs;
}

export function quotaSnapshot(account, locale) {
  const provider = { provider: account.provider, status: account.status, ...account.limits };
  if (account.enabled === false) provider.status = 'disabled';
  return limitCards({ limits: { providers: [provider] } }, locale)[0]
    || { provider: account.provider, status: 'unavailable', windows: [], stale: true, isReported: true };
}

export function accountSummary(records, locale) {
  const healthy = records.filter(account => {
    const card = quotaSnapshot(account, locale);
    return account.quotaProbeEnabled !== false && card.status === 'ok' && !card.stale && quotaAttentionLevel(card) === 'none';
  });
  return [
    { title: tr('status.accounts'), value: records.length },
    { title: tr('limits.healthy'), value: healthy.length },
    { title: tr(records.some(a => a.alerts) ? 'accounts.notifications' : 'accounts.alerts'), value: records.reduce((n, a) => n + (a.alerts?.length ?? a.fingerprint?.openAlertsCount ?? 0), 0) }
  ];
}

export function identity(status) {
  return tr(({ mismatch: 'accounts.mismatch', match: 'accounts.statusOk', degraded: 'accounts.degraded',
    expired: 'accounts.expired', disabled: 'accounts.off', unexpected: 'accounts.mismatch', failed: 'fingerprints.state.failed', running: 'fingerprints.state.running',
    expected: 'accounts.statusOk', accepted_alias: 'fingerprints.identity.acceptedAlias' })[status] || 'fingerprints.unknown');
}
function badge(status) {
  const tone = ['expected', 'accepted_alias', 'match'].includes(status) ? 'ok' : ['unexpected', 'failed', 'mismatch', 'degraded'].includes(status) ? 'warn bad' : 'stale';
  return `<span class="badge ${tone}">${esc(identity(status))}</span>`;
}

export function modelStatuses(account) {
  if (reported(account)) return account.modelChecks || [];
  return (account.fingerprintConfig?.models || []).map(({ requestedModel }) => {
    const run = account.fingerprint?.models?.find(item => item.requestedModel === requestedModel);
    return { requestedModel, status: run?.state === 'completed' ? run.identityStatus : run?.state || 'unknown' };
  });
}
export function runRow(run, locale) {
  if (run.checkedAt) return {
    title: new Date(run.checkedAt).toLocaleString(locale) + ' · ' + tr('limits.externalReport'),
    note: [run.requestedModel + ' → ' + (run.reportedModel || '—'),
      run.confidence != null && tr('accounts.confidence', { value: run.confidence }),
      run.samples != null && tr('accounts.samples', { value: run.samples }),
      run.expiresAt && tr('accounts.expires', { value: new Date(run.expiresAt).toLocaleString(locale) })].filter(Boolean).join(' · '),
    status: run.status
  };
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
export function checkCost(draft) {
  const minutes = draft.mode === 'daily_time' ? 1440 : intervalInMinutes(draft);
  if (!draft.scheduled || !draft.models.length) return tr('accounts.cost');
  if (!(minutes >= 30 && minutes <= 10080)) return tr('accounts.minutes');
  return tr('accounts.weeklyEstimate', { count: draft.models.length,
    weekly: Math.round(draft.models.length * 100800 / minutes) / 10 }) + ' ' + tr('accounts.cost');
}

export function probeFields(account, draft, state = appState()) {
  const field = (id, label, pairs, disabled = false) => ({
    id, title: tr(label), disabled,
    ...(typeof draft[id] === 'boolean' ? { kind: 'switch', checked: draft[id] }
      : { kind: pairs ? 'choice' : 'text', selected: draft[id], items: pairs?.map(([value, title]) => ({ value, title })) })
  });
  const directory = hasDirectory(state);
  const fixed = fixedProtocol(account);
  const codex = account.provider === 'codex';
  const names = ['openaiChat', 'openaiResponses', 'anthropicMessages'];
  const protocol = field('protocol', 'fingerprints.protocol', codex ? [['codex_cli', 'Codex CLI']]
    : protocols.map((id, i) => [id, tr('fingerprints.protocol.' + names[i])]), codex);
  const timing = account.capabilities?.editSchedule === false ? [] : [field('scheduled', 'accounts.auto')];
  if (timing.length && draft.scheduled) {
    const options = intervals.map(n => [String(n), tr(n < 1440 ? 'fingerprints.schedule.hours' : 'fingerprints.schedule.days',
      { count: n < 1440 ? n / 60 : n / 1440 })]);
    options.push(['daily_time', tr('accounts.daily')], ['custom', tr('accounts.customInterval')]);
    timing.push(field('frequency', 'fingerprints.schedule', options));
    if (draft.mode === 'daily_time') {
      const zones = [...new Set([draft.timeZone, 'UTC', ...(Intl.supportedValuesOf?.('timeZone') || [])])];
      timing.push(field('timeOfDay', 'accounts.time'), field('timeZone', 'accounts.zone', zones.map(zone => [zone, zone])));
    } else if (draft.frequency === 'custom') timing.push(field('intervalMinutes', 'accounts.interval'),
      field('intervalUnit', 'accounts.unit', [['1', tr('accounts.min')], ['60', tr('accounts.hour')], ['1440', tr('accounts.day')]]));
  }
  const catalog = state.accountCatalog;
  const manual = account.capabilities?.manualModel ?? !directory;
  const options = (catalog?.models || []).filter(m => !draft.models.some(item => item.requestedModel === m));
  const model = account.capabilities?.modelCatalog ? [
    { ...field('catalogSelection', 'accounts.addModel', [['', tr('accounts.choose')], ...options.map(m => [m, m])],
      draft.models.length >= 10 || !options.length), selected: '' }
  ] : [];
  return {
    quota: [field('quotaProbeEnabled', 'accounts.quota')],
    fingerprint: canRun(account) ? [field('fingerprintProbeEnabled', 'accounts.fingerprint')] : [],
    endpoint: fixed ? (!directory && codex ? [protocol] : [])
      : [protocol, field('baseUrl', 'accounts.override'), field('allowPrivateNetwork', 'fingerprints.form.allowPrivateNetwork')],
    model,
    manual: manual ? [field('requestedModel', 'accounts.models'), ...fixed ? [] :
      [field('expectedModel', 'accounts.expected'), field('acceptedAliases', 'accounts.aliases')]] : [],
    catalogNote: !account.capabilities?.modelCatalog ? '' : catalog?.loading ? tr('loading')
      : catalog?.error ? tr('accounts.catalogError') : catalog?.stale ? tr('accounts.cached') : '',
    presets: directory ? [] : codex ? ['gpt-6.3-astra', 'gpt-6.2-sol'] : draft.protocol === 'anthropic_messages'
      ? ['claude-sonnet-4-5', 'claude-haiku-4-5'] : ['gpt-4o', 'deepseek-chat'],
    timing
  };
}

export function preferenceFields(account, state) {
  if (!hasDirectory(state)) return [];
  const prefs = { ...preferences(account), ...state.accountPrefsDraft };
  return Object.entries(prefs).map(([id, value]) => ({
    id, title: tr('accounts.' + (id === 'quotaIntervalMinutes' ? 'quotaMinutes' : id)),
    ...id === 'alias' ? { placeholder: titleFor(account) } : {},
    ...typeof value === 'boolean' ? { kind: 'switch', checked: value } : { kind: 'text', selected: value }
  }));
}

export function controls(fields) {
  return fields.map(({ id, title, checked, kind, selected, items, disabled, placeholder }) => {
    const attr = `id="probe-${id}" data-probe-field="${id}" aria-label="${esc(title)}"${placeholder ? ` placeholder="${esc(placeholder)}"` : ''}${disabled ? ' disabled' : ''}`;
    const numeric = id === 'intervalMinutes' || id === 'quotaIntervalMinutes';
    const control = kind === 'switch' ? `<fluent-switch name="${id}" ${attr}${checked ? ' checked' : ''}></fluent-switch>`
      : kind === 'choice' ? `<fluent-dropdown ${attr}>${optionList(items.map(i => [i.value, i.title]), selected)}</fluent-dropdown>`
        : `<input ${attr} type="${numeric ? 'number' : id === 'timeOfDay' ? 'time' : id === 'baseUrl' ? 'url' : 'text'}" ${numeric ? 'max="10080" min="' + (id === 'intervalMinutes' ? 1 : 0) + '"' : ''} autocomplete="off" value="${esc(selected)}">`;
    return `<label class="field account-control"><span>${esc(title)}</span>${control}</label>`;
  }).join('');
}
export function button(action, label, value = '', disabled = false, primary = false) {
  return `<fluent-button type="button" appearance="${primary ? 'primary' : 'secondary'}" data-account-action="${action}"${action === 'new' ? ' data-account-add' : ''}
    data-value="${esc(value)}"${disabled ? ' disabled' : ''}>${esc(label)}</fluent-button>`;
}

function quota(account) {
  if (account.quotaProbeEnabled === false && !account.limits) {
    return tr(reported(account) ? 'limits.awaitingReport' : 'accounts.off');
  }
  const card = quotaSnapshot(account, appState().locale);
  const time = account.lastSuccessAt || card.updatedAt;
  return `<div class="account-line">${formatLimitBadge(card)}
    <small>${time ? esc(tr('limits.lastFetched', { time: formatRelative(time, appState().locale) })) : '—'}</small></div>
    ${renderLimitCardWindows(card)}<small>${esc(formatLimitHint(card))}</small>`;
}
function fingerprint(account, compact = false) {
  if (reported(account)) return modelStatuses(account).map(m => {
    const row = runRow(m, appState().locale);
    return `<div class="account-line">${badge(m.status)}<span>${esc(row.note)}</span><small>${esc(row.title)}</small></div>`;
  }).join('') || tr('limits.awaitingReport');
  if (!account.fingerprintProbeEnabled) return tr('accounts.off');
  const fp = account.fingerprint;
  return `<div class="account-line">${badge(fp?.overallStatus)}
    <small>${tr('fingerprints.lastCheck')} · ${fp?.lastRunAt ? esc(formatRelative(fp.lastRunAt, appState().locale)) : '—'}</small></div>
    ${compact ? '' : `<div class="account-line">${modelStatuses(account).map(m => `<span>${esc(m.requestedModel)} ${badge(m.status)}</span>`).join('')}</div>`}`;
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

export function titleFor(account) {
  return account.displayName || account.name || clientLabel(account.provider);
}
export function originLabel(account) {
  return reported(account) ? tr('limits.externalReport') : isSubscription(account.provider) ? tr('accounts.subscription') : 'API';
}
export function alertLabels(account) {
  const keys = { stale: 'limits.stale', mismatch: 'accounts.mismatch', degraded: 'accounts.degraded', low_quota: 'accounts.low' };
  return (account.alerts || []).filter(key => Object.hasOwn(keys, key)).map(key => tr(keys[key]));
}
export function accountNote(account) {
  const names = [account.archived ? tr('accounts.archived') : account.enabled === false && tr('accounts.statusDisabled'), clientLabel(account.provider), account.sourceName, account.preferences?.group, account.label, account.accountEmail];
  return [...new Set(names.filter(value => value && value !== titleFor(account)))].join(' · ');
}
function card(account) {
  return `<article class="panel account-tile">
    <header class="account-line">${toolIconHtml(account.provider)}<strong>${esc(titleFor(account))}</strong>
      <span class="badge">${esc(originLabel(account))}</span>
      ${button('configure', tr('accounts.configure'), account.id)}</header>
    <small>${esc(accountNote(account))}</small>
    ${alertLabels(account).map(label => `<span class="badge warn">${esc(label)}</span>`).join('')}
    ${alerts(account, true)}
    <strong>${tr('accounts.quota')}</strong>${quota(account)}
    ${reported(account) || (canProbe(appState()) && canRun(account)) ? `<strong>${tr('accounts.fingerprint')}</strong>${fingerprint(account)}` : ''}
  </article>`;
}

export function config(account, credential) {
  const state = appState();
  const d = state.accountProbeDraft || probeDraft(account);
  const fields = probeFields(account, d);
  const busy = state.accountBusy || state.accountsSaving || state.oauthLoading;
  const external = reported(account);
  const enabled = canProbe(state) && !external;
  const runs = (state.accountRuns || []).map(run => runRow(run, state.locale));
  const statuses = modelStatuses(account);
  const models = d.models.map(m => `<div class="account-line"><strong>${esc(m.requestedModel)}</strong>
    ${badge(statuses.find(item => item.requestedModel === m.requestedModel)?.status)}
    ${m.expectedModel !== m.requestedModel || m.acceptedAliases.length ? `<span>→ ${esc([m.expectedModel, ...m.acceptedAliases].join(' · '))}</span>` : ''}
    ${button('remove', tr('actions.delete'), m.requestedModel, busy)}</div>`).join('');
  const prefs = preferenceFields(account, state);
  const editor = d.fingerprintProbeEnabled && fields.fingerprint.length > 0;
  const manual = fields.manual.length ? `<div class="account-fields">${controls(fields.manual)}</div>
    ${button('add', tr('accounts.addModel'), '', d.models.length >= 10)}` : '';
  return `<div class="account-config" data-account-config aria-busy="${Boolean(busy)}">
    ${alerts(account)}
    ${external && account.models?.length ? `<small>${esc(account.models.join(' · '))}</small>` : ''}
    ${prefs.length ? `<section class="panel account-tile"><div class="account-fields">${controls(prefs.slice(0, 2))}</div>${controls(prefs.slice(2, 3))}</section>` : ''}
    ${credential ? `<section class="panel account-tile"><h3>${tr('fingerprints.credential')}</h3>${credential}</section>` : ''}
    <section class="panel account-tile">${enabled ? controls(fields.quota) : `<h3>${tr('accounts.quota')}</h3>`}
      ${quota(account)}
      ${external ? '' : `${d.quotaProbeEnabled ? controls(prefs.filter(p => p.id === 'quotaIntervalMinutes')) : ''}
        <fluent-button data-account-refresh="${esc(account.id)}"${busy || account.enabled === false ? ' disabled' : ''}>${tr('accounts.refreshQuota')}</fluent-button>`}
    </section>
    ${external ? `<section class="panel account-tile"><h3>${tr('accounts.fingerprint')}</h3><small>${tr('accounts.externalHint')}</small>${fingerprint(account)}</section>` : ''}
    ${enabled && fields.fingerprint.length ? `<fieldset class="panel account-tile"${busy ? ' disabled' : ''}>
      ${controls(fields.fingerprint)}
      ${editor ? `${fingerprint(account, true)}
        ${fields.endpoint.length ? `<details data-row-key="account-endpoint"><summary>${tr('fingerprints.protocol')}</summary>${controls(fields.endpoint)}</details>` : ''}
        <strong>${tr('accounts.models')} · ${d.models.length}/10</strong>${models}
        ${fields.model.length ? `${controls(fields.model)}<div class="account-line">
          ${button('catalog', tr('accounts.refresh'), '', state.accountCatalog?.loading)}<small>${esc(fields.catalogNote)}</small></div>` : ''}
        ${fields.presets.length ? `<div class="account-line">${fields.presets.map(m => button('add', '+ ' + m, m, d.models.length >= 10)).join('')}</div>` : ''}
        ${fields.model.length && manual ? `<details data-row-key="manual-model"><summary>${tr('accounts.manual')}</summary>${manual}</details>` : manual}
        ${controls(fields.timing.slice(0, 2))}<div class="account-fields">${controls(fields.timing.slice(2))}</div>
        <p class="muted tiny" data-check-cost aria-live="polite">${esc(checkCost(d))}</p>
        ${button('run', tr(state.accountBusy === 'run' ? 'fingerprints.state.running' : 'accounts.run'), '',
          busy || !account.fingerprintProbeEnabled || !d.models.length || account.enabled === false || state.accountProbeDraft)}` : ''}
    </fieldset>` : ''}
    ${prefs.length ? `<section class="panel account-tile"><h3>${tr('accounts.notifications')}</h3>${controls(prefs.filter(p => p.kind === 'switch'))}</section>` : ''}
    ${enabled || external ? `<section class="panel account-tile"><h3>${tr('fingerprints.tab.history')}</h3>
      ${state.accountRunsError ? tr('fingerprints.error.generic') : ''}
      ${runs.map(row => `<div class="account-line">${esc(row.title)} ${badge(row.status)}<span>${esc(row.note)}</span></div>`).join('') || '—'}
    </section>` : ''}
    ${external ? '' : `<fluent-button appearance="transparent" class="danger-btn" data-account-delete="${esc(account.id)}">${tr('actions.delete')}</fluent-button>`}
    <div class="drawer-actions">
      ${button('back', tr('actions.cancel'), '', busy)}
      ${button('save', tr('actions.save'), '', busy, true)}
    </div>
  </div>`;
}

export function directorySelection(state) {
  const all = state.accounts || [];
  const labels = new Map();
  const values = account => [
    reported(account) ? 'source:' + account.sourceId : 'managed',
    account.preferences?.group ? 'group:' + account.preferences.group : null
  ];
  for (const account of all) {
    const [source, group] = values(account);
    labels.set(source, reported(account) ? tr('limits.sourceFilter') + ' · ' + account.sourceName : tr('limits.hubManaged'));
    if (group) labels.set(group, tr('accounts.group') + ' · ' + account.preferences.group);
  }
  const filter = hasDirectory(state) && labels.has(state.accountFilter) ? state.accountFilter : '';
  let records = filter ? all.filter(a => values(a).includes(filter)) : all;
  if (state.prefs?.limitTab === 'analysis') {
    records = records.filter(a => a.alerts?.length || a.fingerprint?.openAlertsCount || modelStatuses(a).length)
      .sort((a, b) => (b.alerts?.length || 0) - (a.alerts?.length || 0));
  }
  return {
    records,
    filters: hasDirectory(state) && labels.size > 1 ? [{
      id: 'accountFilter', kind: 'choice', title: tr('limits.sourceFilter'), selected: filter,
      items: [...new Map([['', tr('limits.allSources')], ...labels])].map(([value, title]) => ({ value, title }))
    }] : [],
    archived: hasSources(state) && hasDirectory(state) ? tr(state.accountArchived ? 'accounts.hideArchived' : 'accounts.showArchived') : ''
  };
}

export function renderAccountWorkspace(options) {
  const state = appState();
  const tab = state.prefs?.limitTab || 'overview';
  const tabs = `<div class="account-line account-tabs">${accountTabs(state).map(([id, title]) =>
    button('tab', title, id, false, (tab === 'profiles' && hasDirectory(state) ? 'analysis' : tab) === id)).join('')}</div>`;
  if (tab === 'profiles' && canUseFingerprints(state)) return tabs + renderModelFingerprintSection();
  if (state.authorization?.role === 'local') return tabs + `<div class="notice">${tr('fingerprints.connectHub')}</div>` + renderLimits(options);
  if (tab === 'health' || !canManageAccounts(state)) return tabs + renderLimits(options);
  if (tab === 'sources' && hasSources(state)) return tabs + sourcesView(state);
  if (state.accountsLoading && !state.accounts) return viewHelper('loadingHtml')();
  if (state.accountsError && !state.accounts) return viewHelper('managementError')(tr('accounts.title'), state.accountsError, 'accounts-retry');
  const { records, filters, archived } = directorySelection(state);
  const summary = accountSummary(records, state.locale).map(({ title, value }) =>
    `<div class="summary-chip"><span class="summary-label">${esc(title)}</span><strong>${value}</strong></div>`).join('');
  const analysis = tab === 'analysis';
  const actions = analysis ? (canUseFingerprints(state) ? button('tab', tr('accounts.advanced'), 'profiles') : '')
    : state.authorization.capabilities?.hubAccounts === false ? '' : button('new', tr('accounts.add'), '', false, true)
      + `<fluent-button data-limits-refresh-all${state.limitsRefreshing ? ' disabled' : ''}>${tr('limits.refreshHub')}</fluent-button>`;
  return `${tabs}<div class="summary-grid account-summary">${summary}</div>
    <div class="account-line account-actions">${controls(filters)}${archived ? button('archived', archived) : ''}${actions}</div>
    ${state.accountAlertError || state.accountsError ? `<p class="notice warn">${tr('fingerprints.error.generic')}</p>` : ''}
    <div class="account-grid">${records.map(card).join('') || viewHelper('emptyHtml')('accounts.empty')}</div>`;
}

export function sourceFields(draft) {
  return Object.entries(draft).filter(([id]) => id !== 'sourceId').map(([id, value]) => ({
    id: 'source.' + id, title: tr('accounts.' + id),
    ...typeof value === 'boolean' ? { kind: 'switch', checked: value } : id === 'sourceKind' ? {
      kind: 'choice', selected: value, items: ['account_pool', 'quota_checker', 'custom'].map(k => ({ value: k, title: tr('accounts.kind.' + k) }))
    } : { kind: 'text', selected: value }
  }));
}

export function sourceNote(source, locale) {
  return [tr('accounts.kind.' + source.sourceKind), source.enabled ? tr('accounts.enabled') : tr('accounts.off'),
    source.keyConfigured ? tr('accounts.credentialPresent') : tr('accounts.revoked'),
    (source.accountCount ?? 0) + '/' + source.accountLimit, source.lastReportAt && formatRelative(source.lastReportAt, locale)]
    .filter(Boolean).join(' · ');
}

function sourcesView(state) {
  const draft = state.accountSourceDraft;
  const action = (name, id = '') => button('source.' + name, tr('accounts.' + name), id, state.accountBusy);
  const items = (state.accountSources || []).map(source => {
    const id = source.sourceId;
    return `<article class="panel account-tile"><h3>${esc(source.sourceName)}</h3>
      <small>${esc(sourceNote(source, state.locale))}</small><code>${esc(id)}</code>
      <div class="account-line">${action('edit', id)}${action('rotate-key', id)}${source.keyConfigured ? action('revoke-key', id) : ''}</div>
    </article>`;
  }).join('');
  return `<div class="account-actions account-line">${button('source.edit', tr('accounts.addSource'), '', state.accountBusy)}</div>
    ${!state.sourceError && !state.accountSources ? tr('loading') : ''}
    ${state.sourceError ? `<p class="notice warn">${tr('fingerprints.error.generic')}</p>` : ''}
    <div class="account-grid">${items}</div>
    ${draft ? `<div class="drawer management-drawer account-center" data-management-drawer="source">
      <div class="drawer-backdrop" data-close-management-drawer></div>
      <aside class="drawer-panel management-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="source-title" tabindex="-1">
        <header class="drawer-head"><h2 id="source-title">${tr('accounts.sources')}</h2></header>
        <div class="drawer-body"><div class="account-config">${controls(sourceFields(draft))}
          <div class="drawer-actions">${button('source.cancel', tr('actions.cancel'), '', state.accountBusy)}
          ${button('source.save', tr('actions.save'), draft.sourceId, state.accountBusy, true)}</div>
        </div></div>
      </aside></div>` : ''}`;
}
