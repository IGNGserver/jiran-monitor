import { installListNavigation } from '../../platform/listNavigation.js';
import { installMacWorkspace, installMacSidebarFooter } from '../../platform/macos/workspace.js';
import { installMacPanels } from '../../platform/macos/macosPanels.js';
import { installMacPopups } from '../../platform/macos/macosPopups.js';
import { commitContent, revealSection } from '../../platform/macos/macosMotion.js';
import { modelControls } from '../../platform/macos/controls.js';
import { observeLiquidGlassSidebar } from './sidebar.js';

const controls = {};
export const presentation = {
  controls: { periods: model => { controls.periods = model; } },
  commitContent, revealSection, filters: 'popover', rangeFocus: 'invoker', enterView: false, animateDisclosure: false,
  modelControls, searchIcon: true, suggestions: true, containCompareBar: true
};

export function mount({ bridge, own }) {
  own(installListNavigation());
  installMacWorkspace();
  installMacSidebarFooter();
  const showFilter = installMacPanels(bridge, { nativeOverlays: true, own });
  own(installMacPopups(bridge));
  const report = observeLiquidGlassSidebar(bridge, own, showFilter, controls);
  const ready = report();
  own(bridge.onSettingsPush?.(() => { void report(); }));

  const afterRender = () => report(true);
  afterRender.ready = ready;
  afterRender.syncToolbar = () => report.syncToolbar(true);
  return afterRender;
}
