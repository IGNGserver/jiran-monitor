import { appState } from '../../../../shared-ui/core/viewContext.js';
import { isRangeScopeSelection } from '../../../../shared-ui/core/dateRanges.js';

function scope(prefs) {
  const { customRange } = appState();
  const period = isRangeScopeSelection({ period: prefs.period, customRange })
    ? [customRange.kind, customRange.from, customRange.to] : prefs.period;
  return JSON.stringify([period, prefs.deviceFilter || '', prefs.analysisClient || '',
    prefs.analysisModel || '', prefs.analysisProject || '']);
}

export function disclosureKey(kind, key) {
  const context = kind === 'device-status' ? '' : scope(appState().prefs);
  return 'classic-' + encodeURIComponent(JSON.stringify([kind, key, context]));
}

// Keep one return point for the current usage tab. The shared renderer
// restores the keyed rows before focusing the button inside an open row.
let location;
export function readingSnapshot(root, prefs, snapshot) {
  const previous = location;
  location = null;
  const tab = prefs.usageTab;
  if (prefs.view !== 'usage' || !['models', 'sessions'].includes(tab) || !root.querySelector('.usage-tabpanel')) return;
  const model = tab === 'models';
  const kind = model ? 'model' : 'session';
  const id = (model ? prefs.selectedModelId : prefs.selectedSessionId) || '';
  const current = { tab, id, scope: scope(prefs) };
  location = current;
  const back = root.querySelector('[data-close-' + kind + ']');
  if (back) back.id = 'classic-back-' + kind;
  if (model && !id) {
    for (const link of root.querySelectorAll('.model-link[data-select-model]')) {
      link.id = disclosureKey(kind, link.dataset.selectModel);
    }
  }
  const sameList = previous?.tab === tab && previous.scope === current.scope;
  if (sameList && previous.id === id) {
    current.list = previous.list;
    return;
  }
  const top = { ...snapshot, mainScrollTop: 0, scrollRegions: [], openDetails: [] };
  if (back) {
    if (sameList && !previous.id) {
      const { mainScrollTop, scrollRegions, openDetails } = snapshot;
      current.list = { mainScrollTop, scrollRegions, openDetails };
    }
    return { ...top, active: { kind: 'id', id: back.id } };
  }
  if (id || previous?.tab !== tab || !previous.id) return;
  const attribute = 'data-select-' + kind;
  const opener = sameList && previous.list && root.querySelector(`[${attribute}="${CSS.escape(previous.id)}"]`);
  if (!opener) return { ...top, active: { kind: 'id', id: model ? 'modelSearch' : 'sessionsSearch' } };
  queueMicrotask(() => {
    if (location === current && document.activeElement === opener) {
      opener.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  });
  return { ...snapshot, ...previous.list, active: { kind: 'data', attribute, value: previous.id } };
}
