'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const {
  ACCENT_FLAG_USE_GRADIENT,
  DARK_ACCENT_ARGB,
  LIGHT_ACCENT_ARGB,
  rgbaToAbgr,
  windowsAccentArgb,
  applyWindowsAccentBlur,
  createAccentApi
} = require('../../src/electron/windowsBackdrop');

const { windowAppearance } = require('../../src/electron/windowAppearance');

test('each platform offers exactly its supported styles and defaults to the last', () => {
  for (const [platform, osRelease, liquidSupported, expected] of [
    ['linux', '6.5', true, ['regular']],
    ['win32', '10.0.19045', false, ['regular', 'acrylic']],
    ['win32', '10.0.22621', false, ['regular', 'acrylic', 'mica']],
    ['darwin', '24.1', true, ['regular', 'vibrancy']],
    ['darwin', '25.1', false, ['regular', 'vibrancy']],
    ['darwin', '25.1', true, ['regular', 'vibrancy', 'liquid-glass']]
  ]) {
    const profile = windowAppearance({ platform, osRelease, liquidSupported });
    assert.deepEqual(profile.options, expected);
    assert.equal(profile.read(), expected.at(-1));
    for (const value of ['transparent', 'unknown', ...expected]) {
      const resolved = expected.includes(value) ? value : 'regular';
      const material = profile.material(value);
      assert.equal(material.surface, resolved);
      assert.equal(material.enabled, resolved !== 'regular');
      assert.equal(material.backgroundMaterial, expected.includes('mica') && resolved === 'mica' ? 'mica' : null);
      assert.equal(material.useLegacyAccent, platform === 'win32' && resolved === 'acrylic');
    }
  }
});

test('legacy settings migrate once and only use the current platform key', () => {
  const win = windowAppearance({ platform: 'win32', osRelease: '10.0.22621' });
  const mac = windowAppearance({ platform: 'darwin', osRelease: '25.0', liquidSupported: true });
  const old = { systemGlass: true, windowsBackdrop: 'transparent', macosGlassStyle: 'vibrancy' };
  assert.equal(win.read(old), 'regular');
  assert.equal(mac.read(old), 'vibrancy');
  assert.equal(win.read({ ...old, windowSurface: 'mica' }), 'mica');
  for (const systemGlass of [false, 'off', '0']) {
    assert.equal(mac.read({ ...old, systemGlass }), 'regular');
    assert.equal(win.read({ systemGlass, windowsBackdrop: 'mica' }), 'regular');
  }
  assert.equal(win.read({ windowsBackdrop: 'acrylic' }), 'acrylic');
  assert.equal(mac.read({ macosGlassStyle: 'liquid-glass' }), 'liquid-glass');
  assert.equal(windowAppearance({ platform: 'darwin' }).read({ windowSurface: 'liquid-glass' }), 'vibrancy');
  assert.equal(windowAppearance({ platform: 'win32' }).read({ windowSurface: 'mica' }), 'acrylic');
  assert.equal(windowAppearance({ platform: 'linux' }).read(old), 'regular');
  assert.equal(mac.read({ windowSurface: 'mica' }), 'regular');
});

test('Windows 10 accent tint adapts to dark and light themes and packs ABGR with AccentFlags=2', () => {
  assert.equal(rgbaToAbgr(0x11, 0x22, 0x33, 0xaa), 0xaa332211);
  assert.equal(windowsAccentArgb({ dark: true }), DARK_ACCENT_ARGB);
  assert.equal(windowsAccentArgb({ dark: false }), LIGHT_ACCENT_ARGB);
  assert.notEqual(LIGHT_ACCENT_ARGB, DARK_ACCENT_ARGB);

  const policyCalls = [];
  const fakeKoffi = {
    load: (dll) => ({
      func: (sig) => {
        if (dll === 'user32.dll' && sig.includes('SetWindowCompositionAttribute')) {
          return (_hwnd, data) => { policyCalls.push(data.pvData); return true; };
        }
        if (dll === 'dwmapi.dll') return () => 0;
        if (dll === 'gdi32.dll' && sig.includes('CreateRectRgn')) return () => ({ region: true });
        return () => true;
      }
    }),
    struct: () => ({}),
    sizeof: () => 16,
    as: (val) => val
  };
  const accentApi = createAccentApi(fakeKoffi);
  assert.equal(accentApi.apply(1n, DARK_ACCENT_ARGB), true);
  assert.equal(policyCalls[0].AccentState, 4);
  assert.equal(policyCalls[0].AccentFlags, ACCENT_FLAG_USE_GRADIENT);
  assert.equal(policyCalls[0].GradientColor, DARK_ACCENT_ARGB);
  assert.equal(accentApi.clear(1n), true);
  assert.equal(policyCalls[1].AccentState, 0);
  assert.equal(policyCalls[1].AccentFlags, 0);

  const calls = [];
  const win = {
    isDestroyed: () => false,
    getNativeWindowHandle: () => Buffer.alloc(8)
  };
  const api = {
    apply(hwnd, argb) {
      calls.push({ hwnd, argb });
      return true;
    }
  };
  assert.equal(applyWindowsAccentBlur(win, { platform: 'win32', dark: false, api }), true);
  assert.equal(calls[0].argb, LIGHT_ACCENT_ARGB);
  assert.equal(applyWindowsAccentBlur(win, { platform: 'win32', dark: true, api }), true);
  assert.equal(calls[1].argb, DARK_ACCENT_ARGB);

  const mainSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'electron', 'main.js'), 'utf8');
  assert.match(mainSource, /applyWindowsAccentBlur\(target,\s*\{\s*dark:\s*nativeTheme\.shouldUseDarkColors\s*\}\)/);
});

test('Acrylic handles power, composition and accessibility changes per window', async () => {
  const { EventEmitter } = require('node:events');
  const { setImmediate: nextTurn } = require('node:timers/promises');
  const { observeAcrylic } = require('../../src/electron/windowsBackdrop');
  const theme = new EventEmitter();
  const win = new EventEmitter();
  win.hookWindowMessage = (id, fn) => win.on(String(id), fn);
  win.isDestroyed = () => false;
  let updates = 0;
  let powerSaver = false;
  const acrylic = observeAcrylic(win, theme, () => updates++, () => () => powerSaver);
  assert.equal(acrylic.requiresSolid(), false);
  powerSaver = true;
  assert.equal(acrylic.requiresSolid(), true);
  powerSaver = false;
  for (const key of ['prefersReducedTransparency', 'shouldUseHighContrastColors', 'inForcedColorsMode']) {
    theme[key] = true;
    assert.equal(acrylic.requiresSolid(), true);
    theme[key] = false;
  }
  theme.emit('updated');
  win.emit(String(0x001a));
  win.emit(String(0x031e));
  assert.equal(updates, 0);
  await nextTurn();
  assert.equal(updates, 1);
  theme.emit('updated');
  win.emit('closed');
  await nextTurn();
  assert.equal(updates, 1);
  assert.equal(theme.listenerCount('updated'), 0);
});

test('legacy Acrylic can be cleared and falls back on native errors', () => {
  const win = { getNativeWindowHandle: () => Buffer.from([8, 0, 0, 0]) };
  const opts = { platform: 'win32', clear: true };
  assert.equal(applyWindowsAccentBlur(win, { ...opts, api: { clear: id => id === 8n } }), true);
  assert.equal(applyWindowsAccentBlur(win, { ...opts, api: { clear() { throw Error(); } } }), false);
  assert.equal(applyWindowsAccentBlur(win, { ...opts, api: { apply() { throw Error(); } }, clear: false }), false);
});

test('Windows DWM chrome restores native 1px border for Mica and Acrylic and syncs immersive dark mode', () => {
  const {
    applyWindowsChrome,
    DWMWA_USE_IMMERSIVE_DARK_MODE,
    DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWCP_DONOTROUND,
    DWMWCP_ROUND,
    DWMWA_BORDER_COLOR,
    DWMWA_COLOR_DEFAULT,
    DWMWA_COLOR_NONE
  } = require('../../src/electron/windowsChrome');

  const record = (surface, dark) => {
    const calls = [];
    const win = { isDestroyed: () => false, getNativeWindowHandle: () => Buffer.alloc(8) };
    const api = {
      DwmSetWindowAttribute(_hwnd, attribute, buf) {
        calls.push([attribute, buf.readUInt32LE(0)]);
        return 0;
      }
    };
    assert.equal(applyWindowsChrome(win, { surface, dark, api, platform: 'win32' }), true);
    return calls;
  };

  assert.deepEqual(record('mica', true), [
    [DWMWA_USE_IMMERSIVE_DARK_MODE, 1],
    [DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND],
    [DWMWA_BORDER_COLOR, DWMWA_COLOR_DEFAULT]
  ]);
  assert.deepEqual(record('mica', false), [
    [DWMWA_USE_IMMERSIVE_DARK_MODE, 0],
    [DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND],
    [DWMWA_BORDER_COLOR, DWMWA_COLOR_DEFAULT]
  ]);
  assert.deepEqual(record('acrylic', true), [
    [DWMWA_USE_IMMERSIVE_DARK_MODE, 1],
    [DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND],
    [DWMWA_BORDER_COLOR, DWMWA_COLOR_DEFAULT]
  ]);
  assert.deepEqual(record('regular', false), [
    [DWMWA_USE_IMMERSIVE_DARK_MODE, 0],
    [DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND],
    [DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE]
  ]);
});
