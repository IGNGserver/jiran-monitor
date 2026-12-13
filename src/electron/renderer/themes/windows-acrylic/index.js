import { installListNavigation } from '../../platform/listNavigation.js';
import { installNativeMenus } from '../../platform/nativeMenus.js';
import { installAcrylicMotion } from './workspace.js';
import { installRangeCalendar } from '../../rangeCalendar.js';

export const presentation = { enterOffset: 20, animateDisclosure: false };

export function mount({ bridge, own }) {
  own(installListNavigation());
  // The host menu tracks row commands. The Win10 inline ComboBox retains its own layout.
  own(installNativeMenus(bridge, {
    dropdowns: false, placement: rect => ({ x: rect.left, y: rect.bottom + 2 })
  }));
  own(installAcrylicMotion({ installRangeCalendar }));
}
