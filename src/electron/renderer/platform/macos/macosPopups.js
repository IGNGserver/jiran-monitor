import { installNativeMenus } from '../nativeMenus.js';
import { anchorMoved } from './macosFilter.js';

export function installMacPopups(bridge) {
  return installNativeMenus(bridge, {
    acceptAnchor(trigger, rect, cancelled = false) {
      if (!document.body.hasAttribute('data-macos27-style')) return true;
      return !cancelled && rect.width > 0 && rect.height > 0
        && !trigger.closest('#analysis-filter-panel[popover]:not(:popover-open)')
        && !anchorMoved(trigger, rect);
    },
    placement: (rect, selected) => ({ x: rect.left, y: selected >= 0 ? rect.top : rect.bottom + 3 })
  });
}
