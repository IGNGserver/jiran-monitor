import { installListNavigation } from '../../platform/listNavigation.js';

// The middle size keeps a keyboard-accessible rail behind the menu trigger.
// Opening it overlays the content without changing the reading width.
export const presentation = {
  compactLayout: true,
  compactDrawer: () => true,
  drawerQuery: '(width < 1008px)',
  railQuery: '(640px < width < 1008px)',
  persistentRail: () => matchMedia(presentation.railQuery).matches
};

export function mount({ own }) {
  own(installListNavigation());
}
