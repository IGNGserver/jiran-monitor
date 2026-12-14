import { installListNavigation } from '../../platform/listNavigation.js';
import { installMacWorkspace, installMacSidebarFooter } from '../../platform/macos/workspace.js';
import { installMacPanels } from '../../platform/macos/macosPanels.js';
import { installMacPopups } from '../../platform/macos/macosPopups.js';
import { commitContent, revealSection } from '../../platform/macos/macosMotion.js';
import { modelControls } from '../../platform/macos/controls.js';
import { observeLiquidGlassSidebar } from './sidebar.js';

const controls = {};
let syncImmediate = null;

// SF-Symbol-inspired monochrome wireframe glyphs for the macOS 26 secondary
// settings menu (rendered at 16px in system accent to step down cleanly from
// the 18px primary Liquid Glass sidebar icons).
const SETTINGS_NAV_ICONS = Object.freeze({
  display: '<rect x="3" y="4.5" width="18" height="12.5" rx="2"/><path d="M9 20h6M12 17v3"/>',
  behaviour: '<path d="M4 7h4M12 7h8M4 12h10M18 12h2M4 17h6M14 17h6"/><circle cx="10" cy="7" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="12" cy="17" r="2"/>',
  connection: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="3.75" ry="8.5"/><path d="M3.9 9.5h16.2M3.9 14.5h16.2"/>',
  accounts: '<circle cx="12" cy="8" r="3"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  consumption: '<path d="M5 7h14M5 12h14M5 17h8"/><path d="M17 16v4M15 18h4"/>',
  preferences: '<path d="M4 7h4M12 7h8M4 12h10M18 12h2M4 17h6M14 17h6"/><circle cx="10" cy="7" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="12" cy="17" r="2"/>',
  advanced: '<path d="m14.7 6.3 3-3a4 4 0 0 0 1.1 4.9l-6.4 6.4-2-2 6.4-6.4a4 4 0 0 0-4.9-1.1z"/><path d="m11.4 13.6-6.7 6.7a1.4 1.4 0 0 1-2-2l6.7-6.7"/>'
});

function decorateSettingsNav(nav) {
  if (!nav) return;
  for (const link of nav.querySelectorAll('.settings-section-link')) {
    if (link.querySelector('.settings-section-ico')) continue;
    const key = link.dataset.settingsNav || '';
    const paths = SETTINGS_NAV_ICONS[key] || SETTINGS_NAV_ICONS.preferences;
    const labelText = link.textContent || '';
    const ico = document.createElement('span');
    ico.className = 'settings-section-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.innerHTML = `<svg class="ui-icon" data-icon-name="settings-${key}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;
    const label = document.createElement('span');
    label.className = 'settings-section-label';
    label.textContent = labelText;
    link.replaceChildren(ico, label);
  }
}

export const presentation = {
  controls: { periods: model => { controls.periods = model; } },
  afterRender: meta => syncImmediate?.(meta),
  decorateSettingsNav,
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
  syncImmediate = meta => report.syncToolbarImmediate(meta);
  own(() => { syncImmediate = null; });
  const ready = report();
  own(bridge.onSettingsPush?.(() => { void report(); }));

  const afterRender = () => report(true);
  afterRender.ready = ready;
  afterRender.syncToolbar = () => report.syncToolbar(true);
  return afterRender;
}
