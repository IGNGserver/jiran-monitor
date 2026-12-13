import { installListNavigation } from '../../platform/listNavigation.js';
import { installMicaWorkspace } from './workspace.js';

export const presentation = {
  filters: 'popover',
  details: 'dialog',
  searchIcon: true,
  activityChart: 'line',
  settings: 'stack',
  animateDisclosure: false,
  quotaLines({ provider, duplicate, detail, reset }, formatReset) {
    return [duplicate ? '' : provider, detail, reset && formatReset(reset)];
  },
  enterView({ root, view, initial }) {
    root.dispatchEvent(new CustomEvent('workspace:view-enter', { detail: { view, initial } }));
  }
};

export function mount({ bridge, own }) {
  own(installListNavigation());
  own(installMicaWorkspace(bridge));
}
