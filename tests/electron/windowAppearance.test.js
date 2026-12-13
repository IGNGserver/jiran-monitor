'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { windowAppearance } = require('../../src/electron/windowAppearance');

test('each platform offers exactly its supported styles and defaults to the last', () => {
  for (const [platform, osRelease, liquidSupported, expected] of [
    ['linux', '6.5', true, ['regular']],
    ['win32', '10.0.19045', false, ['regular']],
    ['win32', '10.0.22621', false, ['regular', 'mica']],
    ['darwin', '24.1', true, ['regular']],
    ['darwin', '25.1', false, ['regular']],
    ['darwin', '25.1', true, ['regular', 'liquid-glass']]
  ]) {
    const profile = windowAppearance({ platform, osRelease, liquidSupported });
    assert.deepEqual(profile.options, expected);
    assert.equal(profile.read(), expected.at(-1));
    for (const value of ['transparent', 'acrylic', 'vibrancy', 'unknown', ...expected]) {
      const resolved = expected.includes(value) ? value : 'regular';
      const material = profile.material(value);
      assert.equal(material.surface, resolved);
      assert.equal(material.enabled, resolved !== 'regular');
      assert.equal(material.backgroundMaterial, expected.includes('mica') && resolved === 'mica' ? 'mica' : null);
    }
  }
});

test('legacy and retired settings migrate cleanly and retire to Classic', () => {
  const win = windowAppearance({ platform: 'win32', osRelease: '10.0.22621' });
  const mac = windowAppearance({ platform: 'darwin', osRelease: '25.0', liquidSupported: true });
  const old = { systemGlass: true, windowsBackdrop: 'transparent', macosGlassStyle: 'vibrancy' };
  assert.equal(win.read(old), 'regular');
  assert.equal(mac.read(old), 'regular');
  assert.equal(win.read({ ...old, windowSurface: 'mica' }), 'mica');
  for (const systemGlass of [false, 'off', '0']) {
    assert.equal(mac.read({ ...old, systemGlass }), 'regular');
    assert.equal(win.read({ systemGlass, windowsBackdrop: 'mica' }), 'regular');
  }
  assert.equal(win.read({ windowsBackdrop: 'acrylic' }), 'regular');
  assert.equal(win.read({ windowSurface: 'acrylic' }), 'regular');
  assert.equal(win.read({ windowsBackdrop: 'mica' }), 'mica');
  assert.equal(mac.read({ macosGlassStyle: 'liquid-glass' }), 'liquid-glass');
  assert.equal(mac.read({ windowSurface: 'vibrancy' }), 'regular');
  assert.equal(windowAppearance({ platform: 'darwin' }).read({ windowSurface: 'liquid-glass' }), 'regular');
  assert.equal(windowAppearance({ platform: 'win32' }).read({ windowSurface: 'mica' }), 'regular');
  assert.equal(windowAppearance({ platform: 'linux' }).read(old), 'regular');
  assert.equal(mac.read({ windowSurface: 'mica' }), 'regular');
});

test('Windows surface observer handles power, composition and accessibility changes per window', async () => {
  const { EventEmitter } = require('node:events');
  const { setImmediate: nextTurn } = require('node:timers/promises');
  const { observeWindowsSurface } = require('../../src/electron/windowsBackdrop');
  const theme = new EventEmitter();
  const win = new EventEmitter();
  win.hookWindowMessage = (id, fn) => win.on(String(id), fn);
  win.isDestroyed = () => false;
  let updates = 0;
  let powerSaver = false;
  const surface = observeWindowsSurface(win, theme, () => updates++, () => () => powerSaver);
  assert.equal(surface.requiresSolid(), false);
  powerSaver = true;
  assert.equal(surface.requiresSolid(), true);
  powerSaver = false;
  for (const key of ['prefersReducedTransparency', 'shouldUseHighContrastColors', 'inForcedColorsMode']) {
    theme[key] = true;
    assert.equal(surface.requiresSolid(), true);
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

test('Windows DWM chrome restores native 1px border for Mica and syncs immersive dark mode', () => {
  const {
    applyWindowsChrome,
    DWMWA_USE_IMMERSIVE_DARK_MODE,
    DWMWA_WINDOW_CORNER_PREFERENCE,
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
  assert.deepEqual(record('regular', false), [
    [DWMWA_USE_IMMERSIVE_DARK_MODE, 0],
    [DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND],
    [DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE]
  ]);
});
