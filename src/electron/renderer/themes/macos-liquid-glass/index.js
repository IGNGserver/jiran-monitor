import { installListNavigation } from '../../platform/listNavigation.js';
import { installMacWorkspace, installMacSidebarFooter } from '../../platform/macos/workspace.js';
import { installMacPanels } from '../../platform/macos/macosPanels.js';
import { installMacPopups } from '../../platform/macos/macosPopups.js';
import { installMacMotion } from '../../platform/macos/macosMotion.js';
import { modelControls } from '../../platform/macos/controls.js';
import { observeLiquidGlassSidebar } from './sidebar.js';

const controls = {};
const splitLayout = () => document.body.hasAttribute('data-macos27-style');
export const presentation = {
  compactDrawer: splitLayout,
  controls: { periods: model => { controls.periods = model; } },
  renderReading({ root, view, quiet }) {
    if (!splitLayout()) return false;
    root.dispatchEvent(new CustomEvent('workspace-rendered', { detail: { view, quiet } }));
    return true;
  },
  filters: 'popover', rangeFocus: 'invoker', enterView: false, animateDisclosure: false,
  modelControls, searchIcon: true, suggestions: true, containCompareBar: true
};

export function mount({ bridge, transport, info, own }) {
  const syncStyle = enabled => document.body.toggleAttribute('data-macos27-style', enabled);
  syncStyle(info?.macos27Style ?? (new URLSearchParams(location.search).get('macos27Style') === 'true'));
  own(bridge.onSettingsPush?.(settings => syncStyle(settings.macos27Style === true)));
  own(installListNavigation());
  installMacWorkspace();
  installMacSidebarFooter();
  const showFilter = installMacPanels(bridge, { nativeOverlays: true, own });
  own(installMacPopups(bridge));
  const report = observeLiquidGlassSidebar(bridge, own, showFilter, controls, transport.prefs);
  const ready = report();
  own(bridge.onSettingsPush?.(() => { void report(); }));
  installMacMotion();
  const afterRender = () => report(true);
  afterRender.ready = ready;
  return afterRender;
}
