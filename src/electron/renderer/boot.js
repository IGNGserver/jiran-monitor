import { prepareTheme, windowLifetime } from './lifecycle.js';
import { configurePresentation } from '../../shared-ui/core/presentation.js';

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

const urlParams = new URLSearchParams(location.search);
const enteringSurfaceTransition = urlParams.get('surfaceTransition') === '1';
const restoreScrollTop = Math.max(0, Math.round(Number(urlParams.get('scrollTop')) || 0));

function prefersReducedMotion() {
  const pref = document.documentElement.dataset.motion || 'system';
  if (pref === 'reduce') return true;
  if (pref === 'full') return false;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextAnimationFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function applyRestoredScrollTop() {
  if (restoreScrollTop <= 0) return;
  const main = document.querySelector('.main');
  if (main) main.scrollTop = restoreScrollTop;
}

let resolveAfterRender;
const afterRenderGate = new Promise((resolve) => { resolveAfterRender = resolve; });
let leaveSafetyTimer = null;

function cancelSurfaceTransition() {
  if (leaveSafetyTimer !== null) {
    clearTimeout(leaveSafetyTimer);
    leaveSafetyTimer = null;
  }
  delete document.documentElement.dataset.surfaceTransition;
  document.getElementById('app')?.removeAttribute('data-theme-transitioning');
}

async function prepareSurfaceTransition(state) {
  if (leaveSafetyTimer !== null) clearTimeout(leaveSafetyTimer);
  document.documentElement.dataset.surfaceTransition = 'leaving';
  document.getElementById('app')?.setAttribute('data-theme-transitioning', '');
  const notify = Promise.resolve(bridge.prepareSurfaceTransition?.(state)).catch(() => {});
  const leaveDelay = prefersReducedMotion() ? Promise.resolve() : sleep(150);
  leaveSafetyTimer = setTimeout(() => {
    leaveSafetyTimer = null;
    cancelSurfaceTransition();
    bridge.cancelSurfaceTransition?.();
  }, 3000);
  await Promise.all([notify, leaveDelay]);
}

async function awaitThemeReady() {
  await Promise.race([afterRenderGate, sleep(600)]);
  applyRestoredScrollTop();
  await nextAnimationFrame();
  applyRestoredScrollTop();
  await nextAnimationFrame();
}

const transport = configureTransport(createIpcTransport(bridge, {
  prepareSurfaceTransition,
  cancelSurfaceTransition,
  awaitThemeReady
}));

// The renderer shell owns a real client-area title bar on every desktop OS.
// Mark the platform before the shared stylesheet and app module render so the
// native chrome offsets are deterministic from first paint.
function applyPlatformClass(platform) {
  const normalized = platform === 'darwin' ? 'mac' : platform;
  if (!normalized) return;
  document.body.classList.remove('is-mac', 'is-win32', 'is-linux');
  document.body.classList.add(`is-${normalized}`);
}

function loadStyle(file, track) {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = file;
    link.onload = resolve;
    link.onerror = () => reject(new Error('Cannot load ' + file));
    track(link);
    document.head.append(link);
  });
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
applyPlatformClass(urlParams.get('platform'));
const initialTheme = urlParams.get('resolvedTheme');
if (initialTheme === 'light' || initialTheme === 'dark') {
  document.documentElement.dataset.theme = initialTheme;
}
const initialSurface = urlParams.get('windowSurface');
if (initialSurface && initialSurface !== 'regular') {
  for (const node of [document.body, document.documentElement]) {
    node.setAttribute('data-window-material', '');
  }
}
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
const resolvedTheme = info?.resolvedTheme || initialTheme;
if (resolvedTheme === 'light' || resolvedTheme === 'dark') {
  document.documentElement.dataset.theme = resolvedTheme;
}
const macosGen = info?.macosGen || initialMacosGen || '';
applyPlatformClass(platform);
if (macosGen) {
  document.body.dataset.macosGen = document.documentElement.dataset.macosGen = macosGen;
}
const lifetime = windowLifetime();
lifetime.own(() => {
  if (leaveSafetyTimer !== null) {
    clearTimeout(leaveSafetyTimer);
    leaveSafetyTimer = null;
  }
});
if (enteringSurfaceTransition) {
  let revealed = false;
  let revealCleanupTimer = null;
  let revealFallbackTimer = null;
  const finishReveal = () => {
    if (revealCleanupTimer !== null) {
      clearTimeout(revealCleanupTimer);
      revealCleanupTimer = null;
    }
    delete document.documentElement.dataset.surfaceTransition;
    document.getElementById('app')?.removeAttribute('data-theme-transitioning');
  };
  const revealCurtain = () => {
    if (revealed) return;
    revealed = true;
    if (revealFallbackTimer !== null) {
      clearTimeout(revealFallbackTimer);
      revealFallbackTimer = null;
    }
    applyRestoredScrollTop();
    if (prefersReducedMotion()) {
      finishReveal();
      return;
    }
    document.documentElement.dataset.surfaceTransition = 'revealing';
    revealCleanupTimer = setTimeout(finishReveal, 260);
  };
  lifetime.own(bridge.onSurfaceReveal?.(revealCurtain));
  revealFallbackTimer = setTimeout(revealCurtain, 2800);
  lifetime.own(() => {
    if (revealFallbackTimer !== null) clearTimeout(revealFallbackTimer);
    if (revealCleanupTimer !== null) clearTimeout(revealCleanupTimer);
  });
}
window.addEventListener('pagehide', event => {
  if (!event.persisted) lifetime.dispose();
});
const { theme, entry, dispose } = await prepareTheme(platform, surface, loadStyle);
lifetime.own(dispose);
document.body.dataset.design = theme.design;
for (const node of [document.body, document.documentElement]) {
  node.dataset.windowSurface = theme.id;
  node.toggleAttribute('data-window-material', theme.design !== 'fluent');
}
if (theme.design === 'fluent') stopAppearance?.();
else {
  lifetime.own(stopAppearance);
  applySystemAppearance(latestAppearance ?? info?.systemAppearance);
}
configurePresentation(entry.presentation);
lifetime.own(() => configurePresentation());
const afterRender = entry.mount({ bridge, transport, info, macosGen, own: lifetime.own });
// Let native window materials (e.g. macOS Liquid Glass sidebar) attach before
// cold-start reveal so the first on-screen frame never composites gray chrome.
if (afterRender?.ready) {
  try { await afterRender.ready; } catch { /* CSS fallback stays operable */ }
}
void document.body.offsetHeight;
await import('../../shared-ui/app.js');
bridge.signalChromeReady?.();
if (typeof afterRender === 'function') {
  requestAnimationFrame(() => {
    Promise.resolve(afterRender()).catch(() => {}).finally(resolveAfterRender);
  });
} else {
  resolveAfterRender();
}
