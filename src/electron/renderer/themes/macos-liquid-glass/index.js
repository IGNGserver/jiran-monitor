import { installListNavigation } from '../../platform/listNavigation.js';
import { installMacWorkspace, installMacSidebarFooter } from '../../platform/macos/workspace.js';
import { installMacPanels } from '../../platform/macos/macosPanels.js';
import { installMacPopups } from '../../platform/macos/macosPopups.js';
import { commitContent, revealSection, installMacMotion } from '../../platform/macos/macosMotion.js';
import { modelControls } from '../../platform/macos/controls.js';
import { renderDeviceTools } from './deviceTools.js';
import { observeLiquidGlassSidebar } from './sidebar.js';

const controls = {};
const splitLayout = () => document.body.hasAttribute('data-macos27-style');
let readingPage;
let usageLocation;

// Detail pages replace the list within a tab. Save only its reading state,
// never the discarded DOM, open popovers or the contents of an editor.
function readingSnapshot(root, prefs, snapshot) {
  const previous = usageLocation;
  usageLocation = undefined;
  if (!splitLayout() || prefs.view !== 'usage') return;
  const kind = prefs.usageTab === 'models' ? 'model' : prefs.usageTab === 'sessions' ? 'session' : null;
  if (!kind || !root.querySelector('.usage-tabpanel')) return;
  const key = (kind === 'model' ? prefs.selectedModelId : prefs.selectedSessionId) || '';
  const back = key && root.querySelector(`[data-close-${kind}]`);
  const scope = JSON.stringify([kind, prefs.period, prefs.deviceFilter, prefs.analysisClient, prefs.analysisProject, prefs.analysisModel]);
  const here = { kind, key, scope };
  usageLocation = here;
  if (back) back.id = 'usage-back-' + kind;
  if (previous?.kind !== kind) return;
  if (key === previous.key) {
    if (scope === previous.scope) here.list = previous.list;
    return;
  }
  const top = { ...snapshot, mainScrollTop: 0, openDetails: [], scrollRegions: [] };
  if (back) {
    if (!previous.key && scope === previous.scope) {
      const { mainScrollTop, openDetails, scrollRegions } = snapshot;
      here.list = { mainScrollTop, openDetails, scrollRegions };
    }
    return { ...top, active: { kind: 'id', id: back.id } };
  }
  if (key) return;
  const attribute = 'data-select-' + kind;
  const opener = previous.list && scope === previous.scope
    && root.querySelector(`[${attribute}="${CSS.escape(previous.key)}"]`);
  if (!opener) return { ...top, active: { kind: 'id', id: kind === 'model' ? 'modelSearch' : 'sessionsSearch' } };
  // A live update may have moved the row. Reveal it only after disclosure
  // and scroll restoration, and never chase a subsequent navigation.
  queueMicrotask(() => {
    if (usageLocation === here && splitLayout() && document.activeElement === opener) {
      opener.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  });
  return { ...snapshot, ...previous.list, active: { kind: 'data', attribute, value: previous.key } };
}

export const presentation = {
  compactDrawer: splitLayout,
  restoreSettingsHeading: splitLayout,
  readingSnapshot,
  // Refresh restores expansion by row key and focus by control ID.
  // Scope both to the kind so a session can't inherit an open project.
  disclosureKey(kind, key) {
    if (!splitLayout() || !key) return '';
    return 'disclosure-' + encodeURIComponent(JSON.stringify([kind, key]));
  },
  readingScroll(view, usageTab, quiet) {
    if (!splitLayout()) {
      readingPage = undefined;
      return;
    }
    // Usage commits its tab preference before routing. Compare the pages
    // actually rendered, and let only same-page hydration finish a retry.
    const tab = view === 'usage' ? usageTab : null;
    const reset = readingPage && (view !== readingPage.view || tab !== readingPage.tab);
    if (!readingPage || reset || !quiet) readingPage = { view, tab };
    const page = readingPage;
    return { reset, isCurrent: () => page === readingPage && splitLayout() };
  },
  views: {
    devices(_model, renderDefault) {
      return splitLayout() ? renderDefault({ renderToolList: renderDeviceTools, showDeviceModels: false }) : renderDefault();
    }
  },
  controls: { periods: model => { controls.periods = model; } },
  renderReading({ root, view, quiet }) {
    if (!splitLayout()) return false;
    root.dispatchEvent(new CustomEvent('workspace-rendered', { detail: { view, quiet } }));
    return true;
  },
  commitContent, revealSection, filters: 'popover', rangeFocus: 'invoker', enterView: false, animateDisclosure: false,
  modelControls, searchIcon: true, suggestions: true, containCompareBar: true
};

export function mount({ bridge, transport, info, own }) {
  const syncStyle = enabled => document.body.toggleAttribute('data-macos27-style', enabled);
  syncStyle(info?.macos27Style ?? (new URLSearchParams(location.search).get('macos27Style') === 'true'));
  own(bridge.onSettingsPush?.(settings => syncStyle(settings.macos27Style === true)));
  own(installListNavigation());
  // A rail click can occur between a clamped refresh and its next-frame
  // retry. Retire that scroll request even for a quick A → B → A switch.
  installMacWorkspace(() => { readingPage = { view: 'settings', tab: null }; });
  installMacSidebarFooter();
  installMacMotion();
  const showFilter = installMacPanels(bridge, { nativeOverlays: true, own });
  own(installMacPopups(bridge));
  const report = observeLiquidGlassSidebar(bridge, own, showFilter, controls, transport.prefs);
  const ready = report();
  own(bridge.onSettingsPush?.(() => { void report(); }));

  const afterRender = () => report(true);
  afterRender.ready = ready;
  afterRender.syncToolbar = () => report.syncToolbar(true);
  return afterRender;
}
