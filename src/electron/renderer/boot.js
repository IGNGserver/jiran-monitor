// Desktop client boot module.
//
// Installs the IPC transport, points the client-icon resolver at the packaged
// asset tree, and then loads the shared UI. The app import is dynamic for the
// same reason as the Hub's: ES module imports evaluate before this module's
// body, and the shared UI reads prefs and credentials while it initialises, so
// the transport must be installed first.

import { createIpcTransport } from '../../shared-ui/transport/ipcTransport.js';
import { configureTransport } from '../../shared-ui/transport/index.js';
import { configureIconBase } from '../../shared-ui/core/data.js';
import { installGlassToolbar, installMacWorkspace } from './macosToolbar.js';
import { installMacPanels } from './macosPanels.js';
import { installMacPopups } from './macosPopups.js';

const bridge = window.tokenMonitor;
if (!bridge) {
  throw new Error('preload bridge is unavailable; the renderer cannot reach the main process');
}

// Icons ship with the shared UI assets. A relative path keeps `file://`
// resolution working from both the dev checkout and an asar-packed build.
configureIconBase('../../shared-ui/icons/clients');
configureTransport(createIpcTransport(bridge));

// The renderer shell owns a real client-area title bar on every desktop OS.
// Mark the platform before the shared stylesheet and app module render so the
// native chrome offsets are deterministic from first paint.
function applyPlatformClass(platform) {
  const normalized = platform === 'darwin' ? 'mac' : platform;
  if (!normalized) return;
  document.body.classList.remove('is-mac', 'is-win32', 'is-linux');
  document.body.classList.add(`is-${normalized}`);
}

function applyWindowSurfaceClass(surface) {
  const target = document.documentElement;
  const body = document.body;
  const valid = ['regular', 'transparent', 'acrylic', 'mica', 'vibrancy', 'liquid-glass'].includes(surface) ? surface : 'regular';
  target.dataset.windowSurface = valid;
  body.dataset.windowSurface = valid;
}

function observeLiquidGlassSidebar() {
  const body = document.body;
  if (!body.classList.contains('is-mac')) return () => {};
  const sidebar = document.getElementById('navigationPane');
  const compact = window.matchMedia('(max-width: 860px)');
  const opaque = window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const refresh = document.getElementById('refreshBtn');
  function controlsAvailable() {
    if (refresh.closest('[inert]') || document.querySelector('#analysis-filter-panel:popover-open')) return false;
    // A closing dialog remains painted during its exit transition.
    return Array.from(document.querySelectorAll('[aria-modal="true"]'))
      .every(dialog => dialog.matches('#rangePopover[data-native-pending]') ||
        dialog.closest('[hidden], .hidden, [aria-hidden="true"]'));
  }
  bridge.onWindowRefresh(() => {
    if (controlsAvailable() && !refresh.disabled) refresh.click();
  });
  const reportToolbar = installGlassToolbar(bridge, controlsAvailable);

  let lastLayout;
  let revision = 0;

  function reportLayout() {
    const liquid = body.dataset.windowSurface === 'liquid-glass';
    let bounds = null;
    if (liquid && !compact.matches && !opaque.matches) {
      const { x, y, width, height } = sidebar.getBoundingClientRect();
      const radius = Number.parseFloat(getComputedStyle(sidebar).borderTopLeftRadius);
      bounds = { x, y, width, height, radius };
    } else {
      body.removeAttribute('data-native-glass-sidebar');
      body.removeAttribute('data-native-glass-refresh');
    }

    reportToolbar();
    const enabled = Boolean(bounds) && controlsAvailable() && !refresh.disabled;
    const layout = JSON.stringify([bounds, enabled, document.documentElement.lang]);
    if (layout === lastLayout) return;
    const request = ++revision;
    lastLayout = layout;
    if (!liquid) return;
    bridge.setLiquidGlassSidebar(bounds, enabled).then((attached) => {
      if (request !== revision) return;
      body.toggleAttribute('data-native-glass-sidebar', Boolean(attached?.sidebar));
      body.toggleAttribute('data-native-glass-refresh', Boolean(attached?.refresh));
    }).catch(() => {
      if (request !== revision) return;
      body.removeAttribute('data-native-glass-sidebar');
      body.removeAttribute('data-native-glass-refresh');
    });
  }

  document.addEventListener('toggle', event => {
    if (event.target.id === 'analysis-filter-panel') reportLayout();
  }, true);
  const observer = new MutationObserver(reportLayout);
  observer.observe(body, { childList: true });
  observer.observe(refresh, { attributes: true, attributeFilter: ['disabled', 'aria-busy'] });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  for (const id of ['rangePopover', 'settingsDrawer', 'app']) {
    observer.observe(document.getElementById(id), { attributes: true, attributeFilter: ['aria-hidden', 'inert', 'data-native-pending'] });
  }
  observer.observe(document.getElementById('content'), { childList: true });
  new ResizeObserver(reportLayout).observe(sidebar);
  document.addEventListener('visibilitychange', reportLayout);
  window.addEventListener('resize', reportLayout);
  compact.addEventListener('change', reportLayout);
  opaque.addEventListener('change', reportLayout);
  return reportLayout;
}

function applyMacAppearance(appearance) {
  if (!appearance) return;
  document.body.toggleAttribute('data-window-inactive', !appearance.active);
  if (/^[0-9a-f]{8}$/i.test(appearance.accent)) {
    document.body.style.setProperty('--mac-system-accent', `#${appearance.accent.slice(0, 6)}`);
  }
}

try {
  const urlParams = new URLSearchParams(window.location.search);
  const initialPlatform = urlParams.get('platform');
  if (initialPlatform) {
    applyPlatformClass(initialPlatform);
  }
  const initialSurface = urlParams.get('windowSurface');
  if (initialSurface) {
    applyWindowSurfaceClass(initialSurface);
  }
  const info = await bridge.getAppInfo?.();
  if (info?.platform) applyPlatformClass(info.platform);
  applyMacAppearance(info?.macAppearance);
  if (info?.effectiveWindowSurface) {
    applyWindowSurfaceClass(info.effectiveWindowSurface);
  }
} catch (_) {
  // Platform classes are cosmetic; the shared UI still boots if app info is
  // unavailable during an early packaged launch.
}

if (document.body.classList.contains('is-mac')) {
  bridge.onMacAppearance?.(applyMacAppearance);
  installMacWorkspace();
  installMacPanels(bridge);
  installMacPopups(bridge);
}
const reportGlassLayout = observeLiquidGlassSidebar();
reportGlassLayout();
bridge.onSettingsPush?.((settings) => {
  if (settings?.effectiveWindowSurface) {
    applyWindowSurfaceClass(settings.effectiveWindowSurface);
    reportGlassLayout();
  }
});

await import('../../shared-ui/app.js');
