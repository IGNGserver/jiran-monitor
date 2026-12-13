import { installNativeMenus } from '../nativeMenus.js';

export function installMacPopups(bridge) {
  return installNativeMenus(bridge, {
    placement: (rect, selected) => ({ x: rect.left, y: selected >= 0 ? rect.top : rect.bottom + 3 })
  });
}
