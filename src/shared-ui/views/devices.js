// Devices view: the fleet table and the selected device's detail panels.
//
// Extracted from app.js so a view can be read and tested on its own. Renders from
// the app's shared state; anything host-specific goes through transport/.

import { sectionHeading } from './sections.js';
import {
  formatCompact,
  formatCost,
  formatNumber,
  formatRelative
} from '../core/format.js';
import {
  periodTokenMetrics,
  agentRuntimeLabel,
  clientLabel,
  clientStatusEntries,
  deviceBreakdownRows,
  devicePlatformLabel,
  deviceRows,
  wslStatusSummary
} from '../core/data.js';
import { tr, escapeHtml, appState, viewHelper } from '../core/viewContext.js';
import { shareBarHtml, usageMetricCard } from './rows.js';

const emptyHtml = (key) => viewHelper('emptyHtml')(key);
const viewStats = (...args) => viewHelper('viewStats')(...args);
const renderTokenMix = (...args) => viewHelper('renderTokenMix')(...args);
const uiIcon = (name) => {
  try {
    return viewHelper('uiIcon')(name);
  } catch {
    return '';
  }
};



export function renderDeviceStatusBlocks(device) {
  const clientEntries = clientStatusEntries(device?.clientStatus || device?.raw?.clientStatus);
  const wsl = wslStatusSummary(device?.wslStatus || device?.raw?.wslStatus);
  const parts = [];
  if (clientEntries.length) {
    const id = escapeHtml(appState().presentation?.disclosureKey?.('device-status', device.key) || '');
    const activeCount = clientEntries.filter((entry) => entry.state === 'active').length;
    const waitingCount = clientEntries.filter((entry) => entry.state === 'waiting').length;
    const missingCount = clientEntries.filter((entry) => entry.state === 'missing').length;
    const tags = clientEntries.map((entry) => {
      const tone = entry.state === 'active' ? 'ok' : (entry.state === 'waiting' ? 'warn' : 'stale');
      const label = tr(`devices.status.${entry.state}`);
      return `<span class="badge ${tone}">${escapeHtml(clientLabel(entry.client))} · ${escapeHtml(label)}</span>`;
    }).join('');
    parts.push(`<div class="status-block">
      <div class="device-status-summary"><span class="row-sub">${tr('devices.clientStatus')}</span><div class="device-status-counts"><span class="badge ok">${tr('devices.status.active')} · ${activeCount}</span><span class="badge warn">${tr('devices.status.waiting')} · ${waitingCount}</span><span class="badge stale">${tr('devices.status.missing')} · ${missingCount}</span></div></div>
      <details class="device-status-details"${id ? ` data-row-key="${id}"` : ''}><summary${id ? ` id="${id}"` : ''}>${tr('devices.clientStatus')} · ${clientEntries.length}</summary><div class="status-tags"${id ? ` id="${id}-tags"` : ''}>${tags}</div></details>
    </div>`);
  }
  if (wsl) {
    const stateLabel = tr(`devices.wsl.${wsl.state}`);
    const detail = [
      wsl.detected.length ? `${tr('devices.wsl.detected')}: ${wsl.detected.map(clientLabel).join(', ')}` : '',
      wsl.withData.length ? `${tr('devices.wsl.withData')}: ${wsl.withData.map(clientLabel).join(', ')}` : ''
    ].filter(Boolean).join(' · ');
    parts.push(`<div class="status-block"><div class="row-sub">${tr('devices.wslStatus')}</div><div class="status-tags"><span class="badge ${wsl.state === 'active' ? 'ok' : 'warn'}">${escapeHtml(stateLabel)}</span></div>${detail ? `<div class="row-sub" style="margin-top:6px">${escapeHtml(detail)}</div>` : ''}</div>`);
  }
  return parts.length ? `<div class="device-status-stack">${parts.join('')}</div>` : '';
}

function defaultToolList(tools) {
  const groups = tools.filter(tool => tool.models?.length).slice(0, 6);
  const summary = shareBarHtml(tools.slice(0, 12));
  if (!groups.length) return summary;
  return summary + `<div class="device-tool-models">${groups.map(tool =>
    `<div class="device-tool-model-group"><div class="row-sub">${escapeHtml(tool.name)}</div>${shareBarHtml(tool.models.slice(0, 6), { clientIcons: false })}</div>`
  ).join('')}</div>`;
}

function defaultDeviceModels(models) {
  return shareBarHtml(models.slice(0, 12), { clientIcons: false });
}

export function renderDevices({
  renderToolList = defaultToolList, showDeviceModels = true, renderDeviceModels = defaultDeviceModels, reportedCosts
} = {}) {
  const periodKey = appState().customPeriod ? 'today' : (appState().prefs.period || 'today');
  const stats = viewStats();
  const rows = deviceRows(stats, periodKey);
  if (!rows.length) return emptyHtml('empty.usage');
  const selectedId = appState().prefs.selectedDeviceId || rows[0].key;
  const selected = rows.find((row) => row.key === selectedId) || rows[0];
  const breakdown = deviceBreakdownRows(selected.raw || selected, periodKey, { includeModels: showDeviceModels });
  const source = selected.periods[periodKey];
  const tools = reportedCosts ? reportedCosts(breakdown.tools, source?.clientCosts) : breakdown.tools;
  const deviceCost = (row, value) => reportedCosts && row.periods[periodKey]?.costUsd == null
    ? '—' : formatCost(value, appState().prefs.currency);
  const activeDevices = rows.filter((row) => !row.stale).length;
  const fleetSummary = `<div class="usage-metric-strip device-summary-strip">
    ${usageMetricCard(tr('devices.summary'), rows.length)}
    ${usageMetricCard(tr('devices.live'), activeDevices)}
    ${usageMetricCard(tr('devices.stale'), rows.length - activeDevices)}
  </div>`;
  const detailMeta = [
    selected.deviceId,
    selected.receivedAt ? `${tr('devices.lastSeen')} ${formatRelative(selected.receivedAt, appState().locale)}` : '',
    selected.projectsEnabled === false ? tr('projects.incomplete') : ''
  ].filter(Boolean).join(' · ');
  const customRangeNotice = appState().customPeriod
    ? `<div class="notice" role="status">${escapeHtml(tr('devices.customRangeNotice'))}</div>`
    : '';
  const activeDeviceFilter = String(appState().prefs.deviceFilter || '').trim();
  const deviceFilterNotice = activeDeviceFilter
    ? `<div class="notice devices-filter-notice" role="status"><span>${escapeHtml(tr('devices.filteredNotice', { device: selected.name || activeDeviceFilter }))}</span><fluent-button appearance="transparent" type="button" data-clear-device-filter>${escapeHtml(tr('devices.showAllDevices'))}</fluent-button></div>`
    : '';

  return `
    ${deviceFilterNotice}
    ${customRangeNotice}
    ${fleetSummary}
    <div class="grid-2 devices-layout"${appState().prefs.selectedDeviceId === selected.key ? ' data-detail-selected' : ''}>
      <section class="panel">
        ${sectionHeading(tr('devices.title'), { meta: tr('devices.lastSeen') })}
        <div class="device-list" role="list">
          ${rows.map((row) => {
            const lastSeen = formatRelative(row.updatedAt, appState().locale);
            const platform = row.platformDisplay || devicePlatformLabel(row.platform, row.osName, row.osVersion);
    const actions = appState().authorization?.authenticated === true
              ? `<details class="row-action-menu"><summary aria-haspopup="menu" aria-label="${escapeHtml(tr('actions.more'))}" data-management-focus="device-${escapeHtml(row.key)}">${uiIcon('moreHorizontal')}</summary><div class="row-action-popover"><fluent-button appearance="transparent" type="button" data-rename-device="${escapeHtml(row.key)}">${tr('devices.rename')}</fluent-button><fluent-button appearance="transparent" type="button" class="danger-btn" data-delete-device="${escapeHtml(row.key)}">${tr('devices.delete')}</fluent-button></div></details>`
              : '';
            return `<article class="device-list-row${row.key === selected.key ? ' selected' : ''}" role="listitem">
              <button type="button" class="device-row-select" data-select-device="${escapeHtml(row.key)}" aria-current="${row.key === selected.key ? 'true' : 'false'}" title="${escapeHtml(row.name)}">
                <span class="row-name">${escapeHtml(row.name)}</span>
                <span class="device-row-description"><span>${escapeHtml(platform)}</span><span class="badge ${row.stale ? 'stale' : 'ok'}">${escapeHtml(row.stale ? tr('devices.stale') : tr('devices.live'))}</span></span>
              </button>
              <div class="device-row-actions">${appState().presentation?.compactLayout ? `<span class="device-row-usage">${escapeHtml(formatCompact(row.value))} · ${escapeHtml(deviceCost(row, row.cost))}</span>` : ''}<span class="device-row-last-seen" aria-label="${escapeHtml(`${tr('devices.updated')} ${lastSeen}`)}" title="${escapeHtml(`${tr('devices.updated')} ${lastSeen}`)}">${escapeHtml(lastSeen)}</span>${actions}</div>
            </article>`;
          }).join('')}
        </div>
      </section>
      <section class="panel">
        ${appState().presentation?.compactLayout ? `<fluent-button appearance="transparent" class="list-back" data-list-back="device">${uiIcon('back')}${escapeHtml(tr('devices.title'))}</fluent-button>` : ''}
        ${sectionHeading(selected.name, { meta: [
            selected.platformDisplay || devicePlatformLabel(selected.platform, selected.osName, selected.osVersion),
            selected.agentRuntimeLabel || agentRuntimeLabel(selected.agentRuntime),
            selected.stale ? tr('devices.stale') : tr('devices.live')
          ].filter(Boolean).join(' · ') })}
        ${detailMeta ? `<div class="device-detail-meta muted tiny">${escapeHtml(detailMeta)}</div>` : ''}
        ${selected.stale ? `<div class="notice warn device-stale-notice" role="status">${escapeHtml(`${tr('devices.stale')} · ${tr('devices.lastSeen')} ${formatRelative(selected.updatedAt, appState().locale)}`)}</div>` : ''}
        <div class="summary-grid" style="margin:12px 0 16px">
          <div class="summary-chip"><span class="summary-label">${tr('stats.tokens')}</span><strong>${formatNumber(breakdown.totalTokens)}</strong></div>
          <div class="summary-chip"><span class="summary-label">${tr('stats.cost')}</span><strong>${deviceCost(selected, breakdown.totalCost)}</strong></div>
        </div>
        <div class="usage-detail-label">${escapeHtml(tr('usage.breakdown'))}</div>
        ${renderTokenMix(periodTokenMetrics(selected.raw?.periods?.[periodKey] || {}))}
        ${renderDeviceStatusBlocks(selected)}
        <div class="device-detail-breakdowns">
          <section class="device-detail-section"><h3>${tr('devices.tools')}</h3>${renderToolList(tools, selected.key, periodKey, source?.clientModelCosts)}</section>
          ${showDeviceModels ? `<section class="device-detail-section"><h3>${tr('devices.models')}</h3>${renderDeviceModels(breakdown.models, source?.modelCosts)}</section>` : ''}
        </div>
      </section>
    </div>
  `;
}
