'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const {
  MACOS_TRAFFIC_LIGHT_POSITION,
  MACOS_26_TRAFFIC_LIGHT_POSITION,
  MACOS_27_TRAFFIC_LIGHT_POSITION,
  macosTrafficLightPosition,
  applyMacosNativeWindowButtons
} = require('../../src/electron/macosWindowChrome');
const { macosLiquidGlassGeneration, macosNativeOverlaysEnabled } = require('../../src/electron/macosGlassMode');

const ROOT = path.join(__dirname, '..', '..');

function read(...parts) {
  return fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
}

test('macOS native traffic lights are positioned and shown for normal windows', () => {
  const calls = [];
  const win = {
    isDestroyed: () => false,
    setWindowButtonPosition: (position) => calls.push(['position', position]),
    setWindowButtonVisibility: (visible) => calls.push(['visibility', visible])
  };

  assert.equal(applyMacosNativeWindowButtons(win, { platform: 'darwin' }), true);
  assert.deepEqual(calls, [
    ['position', MACOS_TRAFFIC_LIGHT_POSITION],
    ['visibility', true]
  ]);
});

test('collapsed macOS floating bubbles hide native traffic lights', () => {
  const calls = [];
  const win = {
    isDestroyed: () => false,
    setWindowButtonPosition: (position) => calls.push(['position', position]),
    setWindowButtonVisibility: (visible) => calls.push(['visibility', visible])
  };

  assert.equal(applyMacosNativeWindowButtons(win, { platform: 'darwin', visible: false }), true);
  assert.deepEqual(calls, [['visibility', false]]);
});

test('native traffic-light helper is inert off macOS', () => {
  const calls = [];
  const win = {
    setWindowButtonPosition: () => calls.push('position'),
    setWindowButtonVisibility: () => calls.push('visibility')
  };

  assert.equal(applyMacosNativeWindowButtons(win, { platform: 'linux' }), false);
  assert.deepEqual(calls, []);
});

test('macOS traffic light positions differentiate Classic, macOS 26, and macOS 27', () => {
  assert.equal(macosLiquidGlassGeneration({ platform: 'darwin', osRelease: '24.5.0' }), '');
  assert.equal(macosLiquidGlassGeneration({ platform: 'darwin', osRelease: '25.0.0' }), '26');
  assert.equal(macosLiquidGlassGeneration({ platform: 'darwin', osRelease: '25.4.1' }), '26');
  assert.equal(macosLiquidGlassGeneration({ platform: 'darwin', osRelease: '26.0.0' }), '27');
  assert.equal(macosLiquidGlassGeneration({ platform: 'linux', osRelease: '25.0.0' }), '');

  assert.equal(macosNativeOverlaysEnabled({ platform: 'darwin', osRelease: '25.0.0', surface: 'liquid-glass' }), true);
  assert.equal(macosNativeOverlaysEnabled({ platform: 'darwin', osRelease: '26.0.0', surface: 'liquid-glass' }), true);
  assert.equal(macosNativeOverlaysEnabled({ platform: 'darwin', osRelease: '24.5.0', surface: 'regular' }), false);
  assert.equal(macosNativeOverlaysEnabled({ platform: 'darwin', osRelease: '24.5.0', surface: 'vibrancy' }), false);
  assert.equal(macosNativeOverlaysEnabled({ platform: 'linux', osRelease: '25.0.0', surface: 'liquid-glass' }), false);

  assert.deepEqual(MACOS_26_TRAFFIC_LIGHT_POSITION, { x: 18, y: 18 });
  assert.deepEqual(macosTrafficLightPosition({ platform: 'darwin', surface: 'liquid-glass', osRelease: '25.1.0' }), MACOS_26_TRAFFIC_LIGHT_POSITION);
  assert.deepEqual(macosTrafficLightPosition({ platform: 'darwin', surface: 'liquid-glass', osRelease: '26.0.0' }), MACOS_27_TRAFFIC_LIGHT_POSITION);
  assert.deepEqual(macosTrafficLightPosition({ platform: 'darwin', surface: 'regular', osRelease: '25.1.0' }), MACOS_TRAFFIC_LIGHT_POSITION);

  for (const [surface, osRelease, expected] of [
    ['regular', '25.2.0', MACOS_TRAFFIC_LIGHT_POSITION],
    ['liquid-glass', '25.2.0', MACOS_26_TRAFFIC_LIGHT_POSITION],
    ['liquid-glass', '26.0.0', MACOS_27_TRAFFIC_LIGHT_POSITION]
  ]) {
    const calls = [];
    const win = {
      isDestroyed: () => false,
      setWindowButtonPosition: (position) => calls.push(['position', position]),
      setWindowButtonVisibility: (visible) => calls.push(['visibility', visible])
    };
    assert.equal(applyMacosNativeWindowButtons(win, { platform: 'darwin', surface, osRelease }), true);
    assert.deepEqual(calls, [['position', expected], ['visibility', true]]);
  }
});

test('the main window uses native controls with an inset title bar on macOS', () => {
  const main = read('src', 'electron', 'main.js');
  // A normal window keeps its frame; on macOS the title bar is inset so the
  // traffic lights sit on the app's own toolbar above the sidebar.
  assert.match(main, /applyMacosNativeWindowButtons\(win,\s*\{\s*surface,\s*osRelease:\s*os\.release\(\)\s*\}\)/);
  assert.match(main, /titleBarStyle: 'hiddenInset'/, 'macOS uses an inset title bar');
  assert.match(main, /visualEffectState:\s*'followWindow'/, 'macOS window materials follow window active state');
  assert.match(main, /pendingActiveReveal\.has\(win\)\s*\|\|\s*win\.isFocused\(\)/, 'cold-start hidden window must not publish stale inactive gray state before first reveal');
  assert.match(main, /win\.on\('show',\s*handleRevealAppearance\)/, 'window show must re-publish system appearance and refresh Liquid Glass');
  assert.match(main, /win\.on\('restore',\s*handleRevealAppearance\)/, 'window restore must re-publish system appearance and refresh Liquid Glass');
  assert.match(main, /win\.webContents\.on\('did-finish-load',\s*publishAppearance\)/, 'finished load must publish fresh system appearance');
  assert.match(main, /refreshMacosGlass\(win\)/, 'focus and reveal must refresh macOS NSGlassEffectView');
  assert.match(main, /nativeTheme\?\.on\?\.\('updated'/, 'macOS Liquid Glass must refresh when OS light/dark appearance changes');
  assert.match(main, /ipcMain\.on\('window:chromeReady',\s*onChromeReady\)/, 'cold-start Liquid Glass window waits for chrome and sidebar glass before first reveal');
  assert.match(main, /waitForChrome:\s*options\.waitForContent !== true && Boolean\(profile\.nativeToolbar\)/, 'cold-start Liquid Glass enables waitForChrome reveal gating');
  assert.match(main, /resolvedTheme/, 'loadWindowFile passes resolved light/dark theme synchronously for first paint');
  assert.match(main, /attachedLiquidGlassWindows\.add\(win\)/, 'first Liquid Glass sidebar attachment refreshes transparent backing and appearance');
  assert.match(main, /AppleColorPreferencesChangedNotification/, 'macOS listens for live system accent color changes');
  assert.match(main, /macosGen:/, 'loadWindowFile passes macOS generation synchronously for first paint');
  assert.match(main, /platform:\s*process\.platform/, 'loadWindowFile passes platform synchronously for first paint');
  assert.match(main, /ipcMain\.handle\('window:glassToolbar'[\s\S]*!appearance\(\)\.profile\(settings.windowSurface\)\.nativeToolbar\) return \[\];/,
    'Liquid Glass toolbar IPC must stay isolated from Classic mode');
  assert.match(main, /ipcMain\.on\('window:glassToolbarSync'[\s\S]*!appearance\(\)\.profile\(settings.windowSurface\)\.nativeToolbar\) return \[\];/,
    'synchronous Liquid Glass toolbar IPC must share the Classic isolation guard');
  assert.match(main, /ipcMain\.handle\('window:range'[\s\S]*!macosNativeOverlaysAllowed\(\)/,
    'date range native popover must only run when macOS native overlays are allowed');
  assert.match(main, /ipcMain\.handle\('window:filter'[\s\S]*!macosNativeOverlaysAllowed\(\)/,
    'filter native popover must only run when macOS native overlays are allowed');
  assert.match(main, /ipcMain\.handle\('window:popup'[\s\S]*!macosNativeOverlaysAllowed\(\)/,
    'native popup menus must only run when macOS native overlays are allowed');
  assert.doesNotMatch(main, /setVibrancy\(/, 'retired macOS vibrancy calls are removed');
  assert.doesNotMatch(main, /setVisualEffectState\(/, 'dead BrowserWindow.setVisualEffectState calls are removed');
  assert.match(main, /previousRuntimeSettings\.windowSurface !== settings\.windowSurface\) \{\s*rebuildWindow\(\)/, 'material changes must detach previous native views');
  assert.match(main, /createWindow\(bounds,\s*\{\s*waitForContent:\s*true,\s*inactive:\s*!wasFocused\s*\}\)/, 'rebuildWindow waits for content before revealing');
  assert.match(main, /win\.once\('closed',\s*\(\)\s*=>\s*\{\s*clearMacosGlass\(win\);/, 'closing window cleans up macOS glass view');
  assert.match(main, /syncMacosMinimizeBacking\(win,\s*macosMinimizeBackingOptions\(win,\s*source\)\)/, 'macOS material updates wire solid minimize backing for Liquid Glass');
  assert.match(main, /restoreMacosMinimizeBacking\(win\)/, 'reveal handlers safeguard minimize backing restoration');

  // Desktop width clears traffic lights over the sidebar without indenting main topbar;
  // compact drawer width indents the topbar and drawer sidebar below traffic lights.
  const desktopCss = read('src', 'electron', 'renderer', 'desktop.css');
  assert.match(desktopCss, /body\.is-mac \.sidebar\s*\{\s*padding-top:\s*calc\(44px \+ var\(--safe-top\)\)/);
  const topbarBase = desktopCss.match(/(?:^|\n)body\.is-mac \.topbar\s*\{([^}]*)\}/);
  assert.ok(topbarBase, 'the topbar must define macOS drag styling');
  assert.doesNotMatch(topbarBase[1], /padding-left\s*:\s*78px/,
    'desktop layout must not indent topbar because traffic lights sit over the sidebar');
  assert.match(desktopCss, /@media \(max-width:\s*860px\)\s*\{[\s\S]*body\.is-mac \.topbar\s*\{\s*padding-left:\s*78px;[\s\S]*body\.is-mac \.sidebar\s*\{\s*padding-top:\s*calc\(48px \+ var\(--safe-top\)\);/);
  assert.match(desktopCss, /-webkit-app-region: drag/, 'the topbar is a drag region on macOS');
  assert.match(desktopCss, /-webkit-app-region: no-drag/, 'interactive children must opt out of dragging');
});
