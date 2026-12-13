import { installListNavigation } from '../../platform/listNavigation.js';
import { installMacWorkspace, installMacSidebarFooter } from '../../platform/macos/workspace.js';
import { installMacPanels } from '../../platform/macos/macosPanels.js';
import { installMacPopups } from '../../platform/macos/macosPopups.js';
import { installMacMotion } from '../../platform/macos/macosMotion.js';
import { modelControls } from '../../platform/macos/controls.js';
import { installClassicWorkspace } from './classic.js';

export const presentation = {
  filters: 'popover', rangeFocus: 'invoker', enterView: false, animateDisclosure: false,
  modelControls, searchIcon: true, suggestions: true, containCompareBar: true
};

export function mount({ bridge, info, macosGen, own }) {
  own(installListNavigation());
  const nativeOverlays = info?.nativeOverlays ?? !macosGen;
  installMacWorkspace();
  installMacSidebarFooter();
  installClassicWorkspace(info?.classicSymbols);
  installMacPanels(bridge, { nativeOverlays, own });
  if (nativeOverlays) own(installMacPopups(bridge));
  installMacMotion({ classic: true });
}
