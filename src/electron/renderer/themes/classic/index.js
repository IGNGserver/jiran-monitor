import { installListNavigation } from '../../platform/listNavigation.js';
import { renderDeviceModels, renderToolList } from './deviceTools.js';
import { reportedCosts } from '../../platform/modelCosts.js';
import { disclosureKey, readingSnapshot } from './reading.js';

// The middle size keeps a keyboard-accessible rail behind the menu trigger.
// Opening it overlays the content without changing the reading width.
export const presentation = {
  views: {
    devices: (_model, renderDefault) => renderDefault({ renderToolList, renderDeviceModels, reportedCosts })
  },
  reportedCosts,
  disclosureKey,
  readingSnapshot,
  compactLayout: true,
  compactDrawer: () => true,
  drawerQuery: '(width < 1008px)',
  railQuery: '(640px < width < 1008px)',
  persistentRail: () => matchMedia(presentation.railQuery).matches
};

export function mount({ own }) {
  own(installListNavigation());
}
