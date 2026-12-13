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

const bridge = window.tokenMonitor;
if (!bridge) {
  throw new Error('preload bridge is unavailable; the renderer cannot reach the main process');
}

// Icons ship with the shared UI assets. A relative path keeps `file://`
// resolution working from both the dev checkout and an asar-packed build.
configureIconBase('../../shared-ui/icons/clients');
const transport = configureTransport(createIpcTransport(bridge));

// The renderer shell owns a real client-area title bar on every desktop OS.
// Mark the platform before the shared stylesheet and app module render so the
// native chrome offsets are deterministic from first paint.
function applyPlatformClass(platform) {
  const normalized = platform === 'darwin' ? 'mac' : platform;
  if (!normalized) return;
  document.body.classList.remove('is-mac', 'is-win32', 'is-linux');
  document.body.classList.add(`is-${normalized}`);
}

function loadStyle(file) {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = file;
    link.onload = resolve;
    link.onerror = () => reject(new Error('Cannot load ' + file));
    document.head.append(link);
  });
}

function designFor(platform, surface) {
  if (platform === 'win32' && ['acrylic', 'mica'].includes(surface)) return 'windows';
  if (platform === 'darwin' && ['vibrancy', 'liquid-glass'].includes(surface)) return 'macos';
  return 'fluent';
}

function observeLiquidGlassSidebar(installGlassToolbar) {
  const body = document.body;
  const sidebar = document.getElementById('navigationPane');
  const compact = window.matchMedia('(max-width: 860px)');
  const opaque = window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const refresh = document.getElementById('refreshBtn');
  function controlsAvailable() {
    if (refresh.closest('[inert]')) return false;
    // AppKit sits above the document. Keep it out of the way until the
    // compact sidebar has actually finished sliding off the reading pane.
    if (compact.matches && getComputedStyle(sidebar).visibility === 'visible') return false;
    // A closing dialog remains painted during its exit transition.
    return Array.from(document.querySelectorAll('[aria-modal="true"]'))
      .every(dialog => dialog.matches('#rangePopover[data-native-pending]') ||
        dialog.closest('[hidden], .hidden, [aria-hidden="true"]'));
  }
  const reportToolbar = installGlassToolbar(bridge, () => !opaque.matches && controlsAvailable(), transport.prefs);

  let lastLayout;
  let revision = 0;

  function reportLayout(force = false) {
    if (body.dataset.windowSurface !== 'liquid-glass') return;
    let bounds = null;
    if (!compact.matches && !opaque.matches && !body.hasAttribute('data-macos27-style')) {
      const { x, y, width, height } = sidebar.getBoundingClientRect();
      const radius = Number.parseFloat(getComputedStyle(sidebar).borderTopLeftRadius);
      bounds = { x, y, width, height, radius };
    } else {
      body.removeAttribute('data-native-glass-sidebar');
    }

    reportToolbar(force === true);
    const layout = JSON.stringify([bounds, document.documentElement.lang]);
    // With solid navigation, a focus refresh only needs to remeasure controls.
    // Sending null again would tear down the toolbar that just regained focus.
    if (layout === lastLayout && (!bounds || force !== true)) return;
    const request = ++revision;
    lastLayout = layout;
    bridge.setLiquidGlassSidebar(bounds).then((attached) => {
      if (request !== revision) return;
      body.toggleAttribute('data-native-glass-sidebar', Boolean(attached?.sidebar));
      // The split layout keeps its independent AppKit controls throughout.
      if (!bounds && !body.hasAttribute('data-macos27-style')) reportToolbar(true);
    }).catch(() => {
      if (request !== revision) return;
      body.removeAttribute('data-native-glass-sidebar');
    });
  }

  const observer = new MutationObserver(reportLayout);
  observer.observe(sidebar, { attributes: true, attributeFilter: ['aria-modal'] });
  for (const type of ['transitionend', 'transitioncancel']) {
    sidebar.addEventListener(type, event => {
      if (event.target === sidebar && event.propertyName === 'visibility') reportLayout();
    });
  }
  observer.observe(body, { childList: true });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  for (const id of ['rangePopover', 'settingsDrawer', 'app']) {
    observer.observe(document.getElementById(id), { attributes: true, attributeFilter: ['aria-hidden', 'inert', 'data-native-pending'] });
  }
  observer.observe(document.getElementById('content'), { childList: true });
  new ResizeObserver(reportLayout).observe(sidebar);
  document.addEventListener('visibilitychange', () => reportLayout());
  window.addEventListener('resize', () => reportLayout());
  window.addEventListener('focus', () => reportLayout(true));
  compact.addEventListener('change', () => reportLayout());
  opaque.addEventListener('change', () => reportLayout());
  return reportLayout;
}

function applyMacColors(style, palette) {
  const hex = /^#[a-f0-9]{8}$/i;
  for (const role of ['accent', 'label', 'window', 'separator', 'blue', 'purple', 'teal',
    'orange', 'pink', 'green', 'indigo', 'brown', 'red']) {
    const light = palette?.light?.[role];
    const dark = palette?.dark?.[role];
    const key = '--mac-native-' + role;
    if (hex.test(light) && hex.test(dark)) {
      style.setProperty(key, `light-dark(${light}, ${dark})`);
    } else style.removeProperty(key);
  }
}

function applySystemAppearance(appearance) {
  if (!appearance) return;
  document.body.toggleAttribute('data-window-inactive', !appearance.active);
  document.body.toggleAttribute('data-window-solid', Boolean(appearance.solid));
  document.body.toggleAttribute('data-window-maximized', Boolean(appearance.maximized));
  if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(appearance.accent)) {
    document.body.style.setProperty('--system-accent', `#${appearance.accent.slice(0, 6)}`);
  }
  if (document.body.dataset.design === 'macos') {
    if (document.body.dataset.windowSurface === 'liquid-glass') {
      applyMacColors(document.body.style, appearance.macColors);
    }
    if (Number.isFinite(appearance.nativeZoom) && appearance.nativeZoom > 0) {
      document.body.style.setProperty('--mac-applied-zoom', String(appearance.nativeZoom));
    }
    if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(appearance.sidebarBlue)) {
      document.body.style.setProperty('--mac-blue', appearance.sidebarBlue);
    } else document.body.style.removeProperty('--mac-blue');
  }
  const palette = appearance.accentPalette;
  if (palette && typeof palette === 'object') {
    for (const key of ['light3', 'light2', 'light1', 'base', 'dark1', 'dark2', 'dark3']) {
      if (typeof palette[key] === 'string' && /^#[0-9a-f]{6}$/i.test(palette[key])) {
        document.body.style.setProperty(`--win-accent-palette-${key}`, palette[key]);
      }
    }
  }
}

// A material change creates a fresh BrowserWindow. Keep the retiring window's
// controls and styles intact until the replacement has finished its first paint.
const urlParams = new URLSearchParams(location.search);
applyPlatformClass(urlParams.get('platform'));
const initialMacosGen = urlParams.get('macosGen');
if (initialMacosGen) {
  document.body.dataset.macosGen = document.documentElement.dataset.macosGen = initialMacosGen;
}
// A focus event can arrive while the initial app info and style sheets load.
let latestAppearance;
const stopAppearance = bridge.onSystemAppearance?.(value => {
  latestAppearance = value;
  if (document.body.dataset.design && document.body.dataset.design !== 'fluent') applySystemAppearance(value);
});
let info;
try {
  info = await bridge.getAppInfo?.();
} catch {
  // The main process also supplies the initial platform and surface in the URL.
}
const platform = info?.platform || urlParams.get('platform');
const surface = info?.effectiveWindowSurface || urlParams.get('windowSurface');
const macosGen = info?.macosGen || initialMacosGen || '';
applyPlatformClass(platform);
if (macosGen) {
  document.body.dataset.macosGen = document.documentElement.dataset.macosGen = macosGen;
}
let design = designFor(platform, surface);
if (design !== 'fluent') {
  try {
    await Promise.all([loadStyle(design + '/base.css'), loadStyle(design + '/' + surface + '.css')]);
  } catch (error) {
    console.warn(error);
    design = 'fluent';
  }
}
document.body.dataset.design = design;
document.body.dataset.windowSurface = document.documentElement.dataset.windowSurface =
  design === 'fluent' ? 'regular' : surface;

if (design === 'fluent') stopAppearance?.();
else applySystemAppearance(latestAppearance ?? info?.systemAppearance);
if (design === 'windows' && surface === 'mica') {
  const { installMicaWorkspace } = await import('./windows/mica.js');
  installMicaWorkspace(bridge);
}
if (design === 'windows' && surface === 'acrylic') {
  const [{ installAcrylicMotion }, { installRangeCalendar }] = await Promise.all([
    import('./windows/acrylic.js'),
    import('./rangeCalendar.js')
  ]);
  installAcrylicMotion({ installRangeCalendar });
}
let reportGlassLayout;
if (design === 'macos') {
  const { installGlassToolbar, installMacWorkspace, installMacSidebarFooter } = await import('./macosToolbar.js');
  const { installMacPanels } = await import('./macosPanels.js');
  const { installMacPopups } = await import('./macosPopups.js');
  const { installMacMotion } = await import('./macosMotion.js');
  // On macOS 26+, AppKit unconditionally renders NSPopover/NSMenu in Liquid
  // Glass at the OS level, so Vibrancy routes directly to classic Sequoia DOM
  // overlays there while keeping native AppKit popovers/menus on macOS <= 15.
  const nativeOverlays = surface === 'liquid-glass' || (surface === 'vibrancy' && !macosGen);
  if (surface === 'liquid-glass') {
    const syncStyle = enabled => document.body.toggleAttribute('data-macos27-style', enabled);
    syncStyle(info?.macos27Style ?? (urlParams.get('macos27Style') === 'true'));
    bridge.onSettingsPush?.(settings => syncStyle(settings.macos27Style === true));
  }
  installMacWorkspace();
  installMacSidebarFooter();
  installMacPanels(bridge, { nativeOverlays });
  if (nativeOverlays) installMacPopups(bridge);
  // Keep Frosted Glass (Vibrancy) strictly isolated from Liquid Glass native chrome.
  if (surface === 'liquid-glass') {
    reportGlassLayout = observeLiquidGlassSidebar(installGlassToolbar);
    reportGlassLayout();
    bridge.onSettingsPush?.(() => reportGlassLayout());
  }
  installMacMotion();
}

await import('../../shared-ui/app.js');
if (reportGlassLayout) {
  requestAnimationFrame(() => reportGlassLayout(true));
}
