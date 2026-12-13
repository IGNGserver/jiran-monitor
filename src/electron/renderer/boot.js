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

function applySystemAppearance(appearance) {
  if (!appearance) return;
  document.body.toggleAttribute('data-window-inactive', !appearance.active);
  document.body.toggleAttribute('data-window-solid', Boolean(appearance.solid));
  document.body.toggleAttribute('data-window-maximized', Boolean(appearance.maximized));
  if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(appearance.accent)) {
    document.body.style.setProperty('--system-accent', `#${appearance.accent.slice(0, 6)}`);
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
const lifetime = windowLifetime();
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
const afterRender = entry.mount({ bridge, info, macosGen, own: lifetime.own });
await import('../../shared-ui/app.js');
if (afterRender) requestAnimationFrame(afterRender);
