// Limits view: per-provider quota cards and their reset windows.
//
// Extracted from app.js so a view can be read and tested on its own. Renders
// from the app's shared state; anything host-specific goes through transport/.

import { panel, sectionHeading } from './sections.js';
import { usageMetricCard } from './rows.js';
import {
  formatRelative,
  formatReset
} from '../core/format.js';
import {
  ALL_PROVIDERS_OPTION_VALUE,
  ALL_QUOTA_SOURCES,
  MANAGED_QUOTA_SOURCE,
  clientLabel,
  limitCards,
  limitRemainingTone,
  quotaAttentionLevel,
  statusRows
} from '../core/data.js';
import { tr, escapeHtml, appState, toolIconHtml, viewHelper, optionList } from '../core/viewContext.js';
import { canManageAccounts } from '../core/accountProbes.js';

const emptyHtml = (key) => viewHelper('emptyHtml')(key);
const viewStats = (...args) => viewHelper('viewStats')(...args);
export function localizeWindowLabel(window) {
  if (window?.kind === 'balanceUsd') return tr('limits.balanceUsd');
  if (window?.kind === 'balance') return tr('limits.balance');
  if (window?.kind === 'resetCredits') return tr('limits.resetCredits');
  if (window?.kind === 'named') return window?.label || tr('limits.window.named');
  if (window?.kind === 'credits') return tr('limits.credits');
  if (window?.kind === 'session') return tr('limits.window.session');
  if (window?.kind === 'weekly') return tr('limits.window.weekly');
  if (window?.kind === 'billing' || window?.kind === 'monthly') return tr('limits.window.monthly');
  return window?.label || '—';
}

export function groupAntigravityWindows(windows = []) {
  const groups = new Map();
  const ungrouped = [];
  const suffixPattern = /\s+(?:5-hour|weekly)$/i;

  for (const window of windows) {
    const rawLabel = String(window.label || '').trim();
    // Older local probes send the pool name alone, without a cadence suffix.
    const groupName = rawLabel.replace(suffixPattern, '').trim();
    if ((window.kind === 'session' || window.kind === 'weekly') && groupName && !/^(session|5-hour|weekly)$/i.test(groupName)) {
      const cleanWindow = {
        ...window,
        displayLabel: window.kind === 'session' ? tr('limits.window.session') : tr('limits.window.weekly')
      };
      if (!groups.has(groupName)) groups.set(groupName, []);
      groups.get(groupName).push(cleanWindow);
    } else {
      ungrouped.push(window);
    }
  }

  if (groups.size === 0) return null;
  return {
    groups: [...groups.entries()].map(([title, items]) => ({ title, items })),
    ungrouped
  };
}

export function renderSingleLimitWindow(window, stale = false) {
  const isBalanceKind = window.kind === 'balance' || window.kind === 'balanceUsd';
  const showMeter = window.showMeter !== false && window.remaining != null && !isBalanceKind;
  const tone = showMeter && !stale ? limitRemainingTone(window.remaining) : 'unknown';
  // The bar can read either way round, but the tone keeps describing how much is
  // left, so "low quota" stays red whichever way the number is phrased.
  const meterFill = window.remaining;
  const primary = (isBalanceKind || !showMeter)
    ? (window.value || (window.remaining != null ? `${Math.round(window.remaining)}%` : '—'))
    : appState().presentation?.remainingLabel?.(Math.round(meterFill)) ?? `${Math.round(meterFill)}%`;
  const metricHint = window.metric === 'credits' ? tr('limits.credits') : window.metric === 'resets' ? tr('limits.resetCredits') : '';
  const label = window.displayLabel || localizeWindowLabel(window);
  const detail = [
    window.value && showMeter ? window.value : '',
    window.detail,
    window.resetsAt ? `${tr('limits.reset')} ${formatReset(window.resetsAt, appState().locale)}` : ''
  ].filter(Boolean).join(' ');
  const isWide = window.kind === 'named' || window.kind === 'resetCredits' || isBalanceKind;

  return `
  <div class="limit-window${isWide ? ' limit-window-wide' : ''}">
    <div class="limit-window-label">
      <span>${escapeHtml(label)}${metricHint && metricHint !== label ? ` · ${escapeHtml(metricHint)}` : ''}</span>
      <strong class="remaining-tone remaining-tone-${tone}">${escapeHtml(String(primary))}</strong>
    </div>
    ${showMeter ? `<div class="meter meter-${tone}${stale ? ' meter-stale' : ''}"><span style="width:${Math.max(0, Math.min(100, meterFill))}%"></span></div>` : ''}
    ${detail ? `<div class="row-sub limit-window-detail">${escapeHtml(detail)}</div>` : ''}
  </div>`;
}

export function renderLimitCardWindows(card) {
  const renderWindow = window => renderSingleLimitWindow(window, card.isReported && card.stale);
  if (!card.windows || !card.windows.length) {
    if (card.isReported) return '';
    return renderSingleLimitWindow({ label: '—', remaining: null, showMeter: false });
  }

  if (card.provider === 'antigravity') {
    const agyGrouped = groupAntigravityWindows(card.windows);
    if (agyGrouped) {
      const groupsHtml = agyGrouped.groups.map((group) => `
        <div class="limit-window-group">
          <div class="limit-window-group-title">${escapeHtml(group.title)}</div>
          <div class="limit-window-group-items">
            ${group.items.map(renderWindow).join('')}
          </div>
        </div>
      `).join('');
      const ungroupedHtml = agyGrouped.ungrouped.length
        ? `<div class="limit-window-group-items" style="margin-top:8px">${agyGrouped.ungrouped.map(renderWindow).join('')}</div>`
        : '';
      return `<div class="limit-windows limit-windows-antigravity-grouped">${groupsHtml}${ungroupedHtml}</div>`;
    }
  }

  return `<div class="limit-windows">${card.windows.map(renderWindow).join('')}</div>`;
}

export function formatLimitBadge(card) {
  const status = String(card.status || '').toLowerCase();
  if (card.isReported && card.stale && status === 'ok') {
    return `<span class="badge stale">${escapeHtml(tr('limits.stale'))}</span>`;
  }
  let badge;
  if (status === 'ok') {
    badge = quotaAttentionLevel(card) === 'critical' && !card.stale
      ? `<span class="badge warn bad">${escapeHtml(tr('limits.attention'))}</span>`
      : `<span class="badge ok">${escapeHtml(tr('accounts.statusOk'))}</span>`;
  } else if (status === 'pending' || status === 'refreshing') {
    badge = `<span class="badge">${escapeHtml(tr('accounts.statusRefreshing'))}</span>`;
  } else if (status === 'disabled') {
    badge = `<span class="badge">${escapeHtml(tr('accounts.statusDisabled'))}</span>`;
  } else if (status === 'unauthorized') {
    // Distinguish a retired plan from a stale credential: both need user action,
    // but only one is fixed by re-pasting. `region:'retired'` is set by the
    // Gemini adapter when Google reports the tier as no longer served.
    const retired = String(card.region || '').toLowerCase() === 'retired';
    badge = `<span class="badge warn bad">${escapeHtml(tr(retired ? 'limits.statusRetired' : 'limits.statusNeedsCredentials'))}</span>`;
  } else if (status === 'notconfigured') {
    badge = `<span class="badge">${escapeHtml(tr('limits.statusNotConfigured'))}</span>`;
  } else if (status === 'unavailable') {
    badge = `<span class="badge warn">${escapeHtml(tr('limits.statusUnavailable'))}</span>`;
  } else if (status === 'error') {
    badge = `<span class="badge warn bad">${escapeHtml(tr('limits.statusError'))}</span>`;
  } else {
    badge = `<span class="badge warn">${escapeHtml(card.status || tr('accounts.statusError'))}</span>`;
  }
  if (!card.stale) return badge;
  // Keep the failure reason visible. Showing only "stale" made a credential
  // expiry and a transient outage look identical; the stale marker is an
  // additional fact, not a replacement for the status.
  return `<span class="badge-stack">${badge}<span class="badge stale">${escapeHtml(tr('limits.stale'))}</span></span>`;
}

/**
 * One actionable line under a card that is not producing numbers. The point is
 * to name the fix ("update the credential") rather than echo the status, because
 * a bare "Error" leaves the user unable to tell an expired cookie from an
 * outage.
 */
export function formatLimitHint(card) {
  const status = String(card.status || '').toLowerCase();
  if (card.isReported) {
    return [
      status === 'unavailable' && tr('limits.awaitingReport'),
      card.stale && card.windows?.length && tr('limits.lastKnownQuota')
    ].filter(Boolean).join(' · ');
  }
  const staleHint = card.stale ? tr('limits.hintStale') : '';
  let hint = '';
  if (status === 'ok' || status === 'disabled') {
    // A stale healthy/disabled row still gets the last-known-values note below.
  } else if (status === 'unauthorized') {
    hint = String(card.region || '').toLowerCase() === 'retired'
      ? tr('limits.hintRetired')
      : tr('limits.hintNeedsCredentials');
  } else if (status === 'notconfigured') {
    hint = tr('limits.hintNotConfigured');
  } else if (status === 'sourceratelimited' || status === 'ratelimited') {
    hint = tr('limits.hintRateLimited');
  } else if (status === 'unavailable' || status === 'error') {
    hint = tr('limits.hintUnavailable');
  }
  return [hint, staleHint].filter(Boolean).join(' ');
}

/**
 * The scheduler's next due time, rendered only when it explains a card that is
 * not currently fresh. Older Hubs omit `nextRefreshAt`, so an absent value is
 * silent rather than an error.
 */
export function formatLimitNextRetry(card, locale = 'en') {
  const status = String(card?.status || '').toLowerCase();
  if (card?.isReported || !card?.nextRefreshAt) return '';
  if (!card.stale && (status === 'ok' || status === 'disabled')) return '';
  return tr('limits.nextRetry', { time: formatRelative(card.nextRefreshAt, locale) });
}

function canManageLimitAccounts() {
  return canManageAccounts(appState());
}

export function reportTimeLabel(card, locale) {
  const observed = card.reportedAt || card.receivedAt;
  return observed ? tr('limits.reportedAt', { time: formatRelative(observed, locale) }) : '';
}

function renderLimitRow(card, { compact, hideProvider, canManage }) {
  const locale = appState().locale;
  const account = card.accountEmail !== card.name ? card.accountEmail : '';
  const source = card.isReported
    ? (!hideProvider && tr('limits.reportedBy', { source: card.reportingSourceName }))
    : String(card.source || '').toUpperCase();
  const description = [hideProvider ? '' : clientLabel(card.provider), card.plan, source, account]
    .filter(Boolean).join(' · ');
  const hint = formatLimitHint(card);
  const action = canManage && !card.isReported && card.status !== 'ok'
    ? `<fluent-button appearance="transparent" type="button" class="limit-account-action" data-jump-view="accounts">${tr('management.section.accounts')}</fluent-button>`
    : '';
  const nextRetry = formatLimitNextRetry(card, locale);
  const time = card.isReported ? reportTimeLabel(card, locale)
    : tr('limits.lastFetched', { time: formatRelative(card.updatedAt, locale) });
  return `<li class="limit-card${compact ? ' limit-card-compact' : ''}">
    <div class="limit-head">
      ${hideProvider ? '' : toolIconHtml(card.provider)}
      <div class="row-copy">
        <div class="row-name">${escapeHtml(card.name)}</div>
        <div class="limit-account-meta">${formatLimitBadge(card)}<span class="row-sub">${escapeHtml(description)}</span></div>
      </div>
    </div>
    <div class="limit-card-windows">${renderLimitCardWindows(card)}</div>
    ${hint || action ? `<div class="limit-card-followup">${hint ? `<p class="muted tiny limit-card-hint">${escapeHtml(hint)}</p>` : ''}${action}</div>` : ''}
    <div class="limit-card-foot" title="${escapeHtml(card.updatedAt ? formatReset(card.updatedAt, locale) : '')}">
      ${escapeHtml(time)}${nextRetry ? ` · ${escapeHtml(nextRetry)}` : ''}
    </div>
  </li>`;
}

export function renderLimitCards(cards, { compact = false, hideProvider = false } = {}) {
  if (!cards.length) return emptyHtml('empty.limits');
  const options = { compact, hideProvider, canManage: canManageLimitAccounts() };
  return `<ul class="limit-list${compact ? ' limit-list-compact' : ''}">${cards.map((card) => renderLimitRow(card, options)).join('')}</ul>`;
}

export function limitStatusRank(card) {
  if (card.stale) return 1;
  if (quotaAttentionLevel(card) !== 'none') return 0;
  return String(card.status).toLowerCase() === 'disabled' ? 3 : 2;
}

function quotaSources(cards, locale) {
  const names = new Map();
  for (const card of cards) {
    if (card.isReported) names.set(card.reportingSourceId, card.reportingSourceName);
  }
  const sources = [...names].sort(([id, name], [otherId, other]) =>
    name.localeCompare(other, locale) || id.localeCompare(otherId));
  if (cards.some(card => !card.isReported)) sources.unshift([MANAGED_QUOTA_SOURCE, tr('limits.hubManaged')]);
  return sources;
}

// Health is an attribute of an account. Even exhausted accounts stay with
// their provider and retain their own reset times and recovery actions.
export function groupLimitCards(cards) {
  const groups = new Map();
  let stale = 0;
  let attention = 0;
  let healthy = 0;
  for (const card of cards) {
    if (card.stale) stale++;
    else if (quotaAttentionLevel(card) !== 'none') attention++;
    else if (String(card.status).toLowerCase() === 'ok') healthy++;
    const key = card.provider || 'other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(card);
  }
  return { groups, stale, attention, healthy };
}

// Preserve urgency within each source. Renaming a source or reusing a display
// alias cannot merge accounts since their source IDs stay distinct.
function sourceSections(cards, sources) {
  const bySource = new Map();
  for (const card of cards) {
    const id = card.reportingSourceId;
    if (!bySource.has(id)) bySource.set(id, []);
    bySource.get(id).push(card);
  }
  const sections = [];
  for (const [id, name] of sources) {
    const rows = bySource.get(id);
    if (!rows) continue;
    const managedTitle = bySource.size > 1 ? name : '';
    const title = id === MANAGED_QUOTA_SOURCE ? managedTitle : `${name} · ${tr('limits.externalReport')}`;
    sections.push({ id, title, rows });
  }
  return sections;
}

// One selection and grouping model for the browser and native workspace.
export function limitPageModel(stats, state) {
  const all = limitCards(stats, state.locale);
  const providers = [...new Set(all.map(card => card.provider))].sort();
  const sources = quotaSources(all, state.locale);
  const hasReports = all.some(card => card.isReported);
  if (!providers.includes(state.limitProvider)) state.limitProvider = '';
  if (!hasReports || !sources.some(([id]) => id === state.limitSource)) state.limitSource = '';
  const cards = all.filter(card => (!state.limitProvider || card.provider === state.limitProvider)
    && (!state.limitSource || card.reportingSourceId === state.limitSource))
    .sort((a, b) => limitStatusRank(a) - limitStatusRank(b) || a.name.localeCompare(b.name, state.locale)
      || a.key.localeCompare(b.key));
  const { groups: providersWithCards, ...counts } = groupLimitCards(cards);
  const groups = new Map();
  for (const [provider, rows] of providersWithCards) {
    groups.set(provider, { count: rows.length, sections: sourceSections(rows, sources) });
  }
  return {
    cards, groups, counts,
    providerOptions: [[ALL_PROVIDERS_OPTION_VALUE, tr('filters.allProviders')], ...providers.map(id => [id, clientLabel(id)])],
    sourceOptions: hasReports ? [[ALL_QUOTA_SOURCES, tr('limits.allSources')], ...sources] : []
  };
}

function accountSection(provider, { sections, count }) {
  const meta = tr('limits.accountsCount', { count });
  return `<section class="panel provider-limit-group">
    ${sectionHeading(clientLabel(provider), { icon: toolIconHtml(provider), meta })}
    ${sections.map(({ title, rows }) => {
      const heading = title ? `<h3 class="limit-source-heading"><span>${escapeHtml(title)}</span>
        <span class="panel-meta">${tr('limits.accountsCount', { count: rows.length })}</span></h3>` : '';
      return heading + renderLimitCards(rows, { compact: true, hideProvider: true });
    }).join('')}
  </section>`;
}

export function renderLimits({ filterFirst = false } = {}) {
  const { cards, groups, counts, sourceOptions, providerOptions } = limitPageModel(viewStats(), appState());
  const { healthy, attention, stale } = counts;
  const healthSummary = `<div class="usage-metric-strip limit-health-strip">
    ${usageMetricCard(tr('limits.healthy'), healthy, '', healthy > 0 ? 'is-healthy' : '')}
    ${usageMetricCard(tr('limits.attention'), attention, '', attention > 0 ? 'is-attention' : '')}
    ${usageMetricCard(tr('limits.stale'), stale, '', stale > 0 ? 'is-stale' : '')}
  </div>`;
  const refreshAction = canManageLimitAccounts() && cards.some(card => !card.isReported)
    ? `<fluent-button appearance="transparent" type="button" class="ghost-btn" data-limits-refresh-all ${appState().limitsRefreshing ? 'disabled' : ''}>${tr(sourceOptions.length ? 'limits.refreshHub' : 'limits.refreshAll')}</fluent-button>`
    : '';
  const filter = `
    <div class="toolbar-row view-toolbar">
      <label class="field inline-field">
        <span>${tr('limits.filter')}</span>
        <fluent-dropdown data-limit-provider>
          ${optionList(providerOptions, appState().limitProvider || ALL_PROVIDERS_OPTION_VALUE)}
        </fluent-dropdown>
      </label>
      ${sourceOptions.length ? `<label class="field inline-field">
        <span>${tr('limits.sourceFilter')}</span>
        <fluent-dropdown data-limit-source>
          ${optionList(sourceOptions, appState().limitSource || ALL_QUOTA_SOURCES)}
        </fluent-dropdown>
      </label>` : ''}
      <span class="panel-meta tiny">${tr('limits.accountsCount', { count: cards.length })}</span>
      ${refreshAction}
    </div>`;
  // Status rows already include each source and its live quota windows.
  if (appState().prefs.limitTab === 'health') {
    return `${healthSummary}${filter}${renderStatus(cards)}`;
  }
  const providerGroups = [...groups].map(([provider, rows]) => accountSection(provider, rows)).join('');
  const header = filterFirst ? filter + healthSummary : healthSummary + filter;
  return `${header}${providerGroups ? `<div class="provider-limit-groups">${providerGroups}</div>` : emptyHtml('empty.limits')}`;
}

export function renderStatus(cards) {
  const rows = statusRows(viewStats(), appState().locale, cards);
  if (!rows.length) return emptyHtml('empty.status');
  const summary = `
    <div class="summary-grid" style="margin-bottom:16px">
      <div class="summary-chip"><span class="summary-label">${tr('status.accounts')}</span><strong>${rows.length}</strong></div>
      <div class="summary-chip"><span class="summary-label">${tr('status.okCount')}</span><strong>${rows.filter((r) => r.health === 'ok').length}</strong></div>
      <div class="summary-chip"><span class="summary-label">${tr('status.warnCount')}</span><strong>${rows.filter((r) => r.health !== 'ok').length}</strong></div>
    </div>`;
  return panel(tr('nav.status'), summary + renderLimitCards(rows, { compact: true }));
}
