import { prepareTheme, windowLifetime } from './lifecycle.js';
import { configurePresentation } from '../../shared-ui/core/presentation.js';
import { renderMemberChecks } from '../../shared-ui/views/memberChecks.js';
import { memberActions } from '../../shared-ui/core/memberActions.js';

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
  if (window.matchMedia?.('(prefers-contrast: more), (forced-colors: active), (prefers-reduced-transparency: reduce)')?.matches) return true;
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

let resolveThemeMount;
const themeMountGate = new Promise((resolve) => { resolveThemeMount = resolve; });
let postRenderSync = null;
let activeThemeId = 'regular';
let leaveSafetyTimer = null;

const VEIL_HIDE_MS = 85;
const VEIL_SWITCH_MS = 70;
const VEIL_REVEAL_MS = 135;
const VEIL_COMMIT_CAP_MS = 250;
const VEIL_SAFETY_MS = 1200;

let veilSeq = 0;
let veilActive = false;
let veilSafetyTimer = null;

function veilColorFor(themeName) {
  return themeName === 'dark' ? '#1c1c1e' : '#f5f5f7';
}

function clearVeilSafetyTimer() {
  if (veilSafetyTimer !== null) {
    clearTimeout(veilSafetyTimer);
    veilSafetyTimer = null;
  }
}

function cleanupThemeVeil(seq, onFinish) {
  if (seq !== veilSeq) return;
  clearVeilSafetyTimer();
  veilActive = false;
  const root = document.documentElement;
  const veil = document.getElementById('themeTransitionVeil');
  delete root.dataset.themeVeil;
  root.removeAttribute('data-theme-switching');
  if (!root.dataset.surfaceTransition) {
    document.getElementById('app')?.removeAttribute('data-theme-transitioning');
  }
  if (veil) veil.style.removeProperty('background-color');
  if (typeof postRenderSync === 'function') {
    void Promise.resolve(postRenderSync()).catch(() => {});
  }
  onFinish?.();
}

async function boundedPromise(fn, capMs) {
  if (typeof fn !== 'function') return undefined;
  let promise;
  try {
    promise = Promise.resolve(fn());
  } catch {
    return undefined;
  }
  if (!Number.isFinite(capMs) || capMs <= 0) return promise.catch(() => undefined);
  let timer = null;
  return Promise.race([
    promise.catch(() => undefined),
    new Promise((resolve) => { timer = setTimeout(() => resolve(undefined), capMs); })
  ]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

// Coordinated T1 light/dark veil for macOS Liquid Glass: detaches floating
// AppKit controls, dissolves through a matching opaque veil while Chromium and
// NSGlassEffectView flip together, morphs the veil to the target tone while
// Cocoa propagates effectiveAppearance, then unveils both layers in lockstep.
async function runHostThemeTransition(options = {}) {
  if (activeThemeId !== 'liquid-glass') return null;
  const {
    targetTheme = null,
    force = false,
    apply,
    commit,
    afterCommit,
    onFinish
  } = options;
  const root = document.documentElement;
  const currentTheme = root.dataset.theme || 'light';
  const visualChange = force || veilActive || !targetTheme || targetTheme !== currentTheme;
  if (!visualChange) {
    apply?.();
    const commitResult = await boundedPromise(commit, VEIL_COMMIT_CAP_MS);
    afterCommit?.(commitResult);
    onFinish?.();
    return { animated: false, skipped: true };
  }

  const seq = ++veilSeq;
  const wasVeiled = veilActive && (root.dataset.themeVeil === 'hiding' || root.dataset.themeVeil === 'switching');
  veilActive = true;
  clearVeilSafetyTimer();
  const appRoot = document.getElementById('app');
  const veil = document.getElementById('themeTransitionVeil');
  appRoot?.setAttribute('data-theme-transitioning', '');

  if (prefersReducedMotion() || document.hidden || !veil) {
    root.setAttribute('data-theme-switching', '');
    try {
      apply?.();
      const commitResult = await boundedPromise(commit, VEIL_COMMIT_CAP_MS);
      if (seq === veilSeq) afterCommit?.(commitResult);
      void getComputedStyle(root).color;
    } finally {
      await nextAnimationFrame();
      cleanupThemeVeil(seq, onFinish);
    }
    return { animated: false, skipped: false };
  }

  veilSafetyTimer = setTimeout(() => cleanupThemeVeil(seq, onFinish), VEIL_SAFETY_MS);

  if (!wasVeiled) {
    veil.style.backgroundColor = veilColorFor(currentTheme);
    root.dataset.themeVeil = 'hiding';
    const detachToolbar = typeof postRenderSync?.syncToolbar === 'function'
      ? Promise.resolve(postRenderSync.syncToolbar()).catch(() => {})
      : Promise.resolve();
    await nextAnimationFrame();
    await Promise.all([detachToolbar, sleep(VEIL_HIDE_MS)]);
    if (seq !== veilSeq) {
      return { animated: true, skipped: false, superseded: true };
    }
  } else {
    root.dataset.themeVeil = 'hiding';
  }

  root.setAttribute('data-theme-switching', '');
  apply?.();
  const commitResult = await boundedPromise(commit, VEIL_COMMIT_CAP_MS);
  if (seq !== veilSeq) {
    return { animated: true, skipped: false, superseded: true };
  }
  afterCommit?.(commitResult);
  void getComputedStyle(root).color;

  const finalTheme = root.dataset.theme || currentTheme;
  root.dataset.themeVeil = 'switching';
  await nextAnimationFrame();
  if (seq !== veilSeq) return { animated: true, skipped: false, superseded: true };
  veil.style.removeProperty('background-color');
  if (finalTheme !== currentTheme || wasVeiled) {
    await sleep(VEIL_SWITCH_MS);
    if (seq !== veilSeq) return { animated: true, skipped: false, superseded: true };
  }

  root.removeAttribute('data-theme-switching');
  root.dataset.themeVeil = 'revealing';
  await nextAnimationFrame();
  if (seq !== veilSeq) return { animated: true, skipped: false, superseded: true };
  await sleep(VEIL_REVEAL_MS);
  cleanupThemeVeil(seq, onFinish);
  return { animated: true, skipped: false };
}

function cancelSurfaceTransition() {
  if (leaveSafetyTimer !== null) {
    clearTimeout(leaveSafetyTimer);
    leaveSafetyTimer = null;
  }
  delete document.documentElement.dataset.surfaceTransition;
  if (!veilActive) {
    document.getElementById('app')?.removeAttribute('data-theme-transitioning');
  }
  if (typeof postRenderSync === 'function') {
    void Promise.resolve(postRenderSync()).catch(() => {});
  }
}

async function prepareSurfaceTransition(state) {
  if (leaveSafetyTimer !== null) clearTimeout(leaveSafetyTimer);
  document.documentElement.dataset.surfaceTransition = 'leaving';
  document.getElementById('app')?.setAttribute('data-theme-transitioning', '');
  const releaseDomSlots = typeof postRenderSync?.syncToolbar === 'function'
    ? Promise.resolve(postRenderSync.syncToolbar()).catch(() => {})
    : Promise.resolve();
  const notify = Promise.resolve(bridge.prepareSurfaceTransition?.(state)).catch(() => {});
  leaveSafetyTimer = setTimeout(() => {
    leaveSafetyTimer = null;
    cancelSurfaceTransition();
    bridge.cancelSurfaceTransition?.();
  }, 3000);
  if (controller) {
    // WinUI owns the visible window: await the native curtain ack and its
    // leave fade instead of waiting on rAF inside the hidden BrowserWindow.
    await notify;
    return;
  }
  // Confirm the curtain's initial frame has painted before counting the leave
  // transition duration so the retiring window visibly covers before rebuild.
  await nextAnimationFrame();
  await nextAnimationFrame();
  const curtain = document.getElementById('surfaceTransitionCurtain');
  const animations = curtain?.getAnimations?.() || [];
  const leaveDelay = prefersReducedMotion() || animations.length === 0
    ? Promise.resolve()
    : Promise.race([
      Promise.allSettled(animations.map(animation => animation.finished)),
      sleep(300)
    ]);
  await Promise.all([notify, releaseDomSlots, leaveDelay]);
}

async function awaitThemeReady() {
  await Promise.race([themeMountGate, sleep(600)]);
  applyRestoredScrollTop();
  await nextAnimationFrame();
  // Run theme layout sync *after* app.js has rendered real data into #content
  // so native surfaces measure final geometry rather than an empty shell.
  if (typeof postRenderSync === 'function') {
    await Promise.race([
      Promise.resolve().then(() => postRenderSync()).catch(() => {}),
      sleep(500)
    ]);
  }
  applyRestoredScrollTop();
  await nextAnimationFrame();
  applyRestoredScrollTop();
  await nextAnimationFrame();
}

const controller = urlParams.get('winUI') === '1' && urlParams.get('platform') === 'win32'
  && urlParams.get('windowSurface') === 'mica'
  ? (await import('./platform/winui/controller.js')).createController(bridge) : null;
const transport = configureTransport(createIpcTransport(controller?.transport || bridge, {
  prepareSurfaceTransition,
  cancelSurfaceTransition,
  awaitThemeReady,
  runThemeTransition: (options) => (activeThemeId === 'liquid-glass' ? runHostThemeTransition(options) : null),
  isThemeTransitioning: () => veilActive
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
  for (const role of ['accent', 'label', 'focus', 'selection', 'selection-ink',
    'window', 'canvas', 'panel', 'separator', 'blue', 'purple', 'teal',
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
      document.body.toggleAttribute('data-mac-show-borders', appearance.macColors?.showBorders === true);
    }
    if (Number.isFinite(appearance.nativeZoom) && appearance.nativeZoom > 0) {
      document.body.style.setProperty('--mac-applied-zoom', String(appearance.nativeZoom));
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
  clearVeilSafetyTimer();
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
    if (!veilActive) {
      document.getElementById('app')?.removeAttribute('data-theme-transitioning');
    }
    if (typeof postRenderSync === 'function') {
      void Promise.resolve(postRenderSync()).catch(() => {});
    }
    document.dispatchEvent(new Event('toggle'));
  };
  const revealCurtain = () => {
    if (revealed) return;
    revealed = true;
    if (revealFallbackTimer !== null) {
      clearTimeout(revealFallbackTimer);
      revealFallbackTimer = null;
    }
    applyRestoredScrollTop();
    if (urlParams.get('focusSurface') === '1' && document.activeElement === document.body) {
      document.getElementById('windowSurfaceInput')?.focus({ preventScroll: true });
    }
    if (prefersReducedMotion()) {
      finishReveal();
      return;
    }
    document.documentElement.dataset.surfaceTransition = 'revealing';
    revealCleanupTimer = setTimeout(finishReveal, 230);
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
const { theme, entry, dispose } = controller
  ? { theme: { design: 'fluent', id: 'mica' }, entry: controller }
  : await prepareTheme(platform, surface, loadStyle);
activeThemeId = theme.id;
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
configurePresentation({ ...entry.presentation, fingerprintsInUsage: platform === 'darwin', renderMemberChecks, memberActions });
lifetime.own(() => configurePresentation());
const afterRender = entry.mount({ bridge, transport, info, macosGen, own: lifetime.own });
postRenderSync = typeof afterRender === 'function' ? afterRender : null;
// Let native window materials (e.g. macOS Liquid Glass sidebar) attach before
// cold-start reveal so the first on-screen frame never composites gray chrome.
if (afterRender?.ready) {
  try { await afterRender.ready; } catch { /* CSS fallback stays operable */ }
}
resolveThemeMount();
void document.body.offsetHeight;
await import('../../shared-ui/app.js');
bridge.signalChromeReady?.();
