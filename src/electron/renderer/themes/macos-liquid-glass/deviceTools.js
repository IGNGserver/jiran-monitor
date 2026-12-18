import { clientIconPath } from '../../../../shared-ui/core/data.js';
import { formatCost, formatCredits, formatNumber, formatSharePercent } from '../../../../shared-ui/core/format.js';
import { appState, escapeHtml, tr, viewHelper } from '../../../../shared-ui/core/viewContext.js';

function modelRow(model, costs, currency) {
  return `<span class="mac-tool-model">
    <span class="mac-model-name"><span class="swatch" aria-hidden="true" style="background:${model.color}"></span>${escapeHtml(model.name)}</span>
    <span class="mac-model-share">${escapeHtml(formatSharePercent(model.percent))}</span>
    <span class="mac-model-tokens">${formatNumber(model.value)} ${escapeHtml(tr('stats.tokens'))}</span>
    <span class="mac-model-cost">${costs?.[model.key] == null ? '—' : escapeHtml(formatCost(model.cost, currency))}</span>
  </span>`;
}

export function renderDeviceTools(tools, device, period, clientModelCosts) {
  if (!tools.length) return viewHelper('emptyHtml')('empty.usage');
  const currency = appState().prefs.currency;
  return `<div class="mac-device-tools">${tools.map(tool => {
    // deviceBreakdownRows ranks each tool's own models by descending tokens.
    // Keep its leader visible even when the remaining rows are collapsed.
    const costs = clientModelCosts?.[tool.key];
    const [leader, ...others] = tool.models;
    const credits = formatCredits(tool.credits);
    const meta = [formatSharePercent(tool.percent), leader && tr('usage.modelCount', { count: tool.models.length }),
      credits && `${credits} ${tr('stats.credits')}`].filter(Boolean).join(' · ');
    const content = `<img class="client-icon" src="${escapeHtml(clientIconPath(tool.key))}" alt="">
      <span class="mac-tool-name">${escapeHtml(tool.name)}<small>${escapeHtml(meta)}</small></span>
      <span class="mac-tool-amount">${formatNumber(tool.value)}<small>${tool.cost == null ? '—' : escapeHtml(formatCost(tool.cost, currency))}</small></span>
      <span class="share-meter" aria-hidden="true"><span style="width:${Math.min(100, tool.percent)}%; background:${tool.color}"></span></span>
      ${leader ? modelRow(leader, costs, currency) : ''}`;
    if (!others.length) return `<div class="mac-tool-group"><div class="mac-tool-heading">${content}</div></div>`;
    // The shared refresh snapshot restores disclosure and keyboard focus by
    // identity, even if the tools changed rank or the leading model changed.
    const key = 'device-tool-' + encodeURIComponent(JSON.stringify([device, period, tool.key]));
    return `<details class="mac-tool-group" data-row-key="${key}">
      <summary class="mac-tool-heading" id="${key}">${viewHelper('uiIcon')('chevronDown')}${content}</summary>
      <ul class="mac-tool-breakdown" aria-label="${escapeHtml(tool.name + ' · ' + tr('tools.models'))}">
        ${others.map(model => `<li>${modelRow(model, costs, currency)}</li>`).join('')}
      </ul>
    </details>`;
  }).join('')}</div>`;
}
