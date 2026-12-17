import { escapeHtml, tr, viewHelper } from '../../../../shared-ui/core/viewContext.js';
import { shareBarHtml } from '../../../../shared-ui/views/rows.js';
import { reportedModelCosts } from '../../platform/modelCosts.js';

const modelList = models => shareBarHtml(models, { clientIcons: false });

export function renderDeviceModels(models, costs) {
  return modelList(reportedModelCosts(models, costs));
}

export function renderToolList(tools, device, period, costs) {
  if (!tools.length) return viewHelper('emptyHtml')('empty.usage');
  return `<div class="classic-device-tools">${tools.map(tool => {
    const [leader, ...rest] = reportedModelCosts(tool.models, costs?.[tool.key]);
    const heading = shareBarHtml([tool]) + (leader ? modelList([leader]) : '');
    if (!rest.length) return `<div class="classic-tool">${heading}</div>`;
    const id = 'classic-tool-' + encodeURIComponent(JSON.stringify([device, period, tool.key]));
    const count = tr('usage.modelCount', { count: tool.models.length });
    return `<details class="classic-tool" data-row-key="${id}">
      <summary id="${id}">${heading}<span class="classic-model-count">${escapeHtml(count)}${viewHelper('uiIcon')('chevronDown')}</span></summary>
      ${modelList(rest)}
    </details>`;
  }).join('')}</div>`;
}
