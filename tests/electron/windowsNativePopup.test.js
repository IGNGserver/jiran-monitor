'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  WM_JIRAN_POPUP_RESULT,
  parseAccentPaletteBuffer,
  readWindowsAccentPalette,
  windowsAnimationsEnabled,
  showWindowsPopup,
  closeWindowsPopup
} = require('../../src/electron/windowsNative');

function makePaletteBuffer() {
  return Buffer.from([
    0x99, 0xeb, 0xff, 0x00, // light3
    0x4c, 0xc2, 0xff, 0x00, // light2
    0x00, 0x91, 0xf8, 0x00, // light1
    0x00, 0x78, 0xd4, 0x00, // base
    0x00, 0x67, 0xc0, 0x00, // dark1
    0x00, 0x3e, 0x92, 0x00, // dark2
    0x00, 0x1a, 0x68, 0x00, // dark3
    0x00, 0x00, 0x00, 0x00
  ]);
}

function makeFakeWindow({ zoom = 1.5, hwndValue = 0x123456n } = {}) {
  const hooks = new Map();
  const listeners = new Map();
  const handle = Buffer.alloc(8);
  handle.writeBigUInt64LE(hwndValue, 0);
  return {
    hooks,
    isDestroyed: () => false,
    getNativeWindowHandle: () => handle,
    webContents: { getZoomFactor: () => zoom },
    hookWindowMessage: (msg, cb) => { hooks.set(msg, cb); },
    once: (event, cb) => { listeners.set(event, cb); },
    emitMessage: (msg, sessionId, resultIndex) => {
      const cb = hooks.get(msg);
      if (!cb) return;
      const wp = Buffer.alloc(8);
      wp.writeUInt32LE(sessionId >>> 0, 0);
      const lp = Buffer.alloc(8);
      lp.writeInt32LE(resultIndex | 0, 0);
      cb(wp, lp);
    },
    emitClosed: () => {
      listeners.get('closed')?.();
    }
  };
}

test('parseAccentPaletteBuffer decodes 8-slot Windows AccentPalette and rejects invalid buffers', () => {
  assert.deepEqual(parseAccentPaletteBuffer(makePaletteBuffer()), {
    light3: '#99ebff',
    light2: '#4cc2ff',
    light1: '#0091f8',
    base: '#0078d4',
    dark1: '#0067c0',
    dark2: '#003e92',
    dark3: '#001a68'
  });
  assert.equal(parseAccentPaletteBuffer(Buffer.alloc(32)), null);
  assert.equal(parseAccentPaletteBuffer(Buffer.alloc(16)), null);
  assert.equal(parseAccentPaletteBuffer(null), null);
});

test('readWindowsAccentPalette prefers native DLL and falls back cleanly to advapi32 registry', () => {
  const expected = parseAccentPaletteBuffer(makePaletteBuffer());
  const dllApi = {
    getAccentPalette: (outBuf) => {
      makePaletteBuffer().copy(outBuf);
      return 1;
    }
  };
  assert.deepEqual(readWindowsAccentPalette({ api: dllApi, platform: 'win32' }), expected);

  const regApi = {
    RegGetValueW: (_hkey, _sub, _val, _flags, _type, dataOut, sizeInOut) => {
      makePaletteBuffer().copy(dataOut);
      sizeInOut.writeUInt32LE(32, 0);
      return 0;
    }
  };
  assert.deepEqual(readWindowsAccentPalette({ api: null, regApi, platform: 'win32' }), expected);
  assert.equal(readWindowsAccentPalette({ api: dllApi, platform: 'linux' }), null);
});

test('windowsAnimationsEnabled reports native setting and defaults to true when unavailable', () => {
  assert.equal(windowsAnimationsEnabled({ api: { animationsEnabled: () => 0 }, platform: 'win32' }), false);
  assert.equal(windowsAnimationsEnabled({ api: { animationsEnabled: () => 1 }, platform: 'win32' }), true);
  assert.equal(windowsAnimationsEnabled({ api: null, platform: 'win32' }), true);
  assert.equal(windowsAnimationsEnabled({ api: { animationsEnabled: () => 0 }, platform: 'darwin' }), true);
});

test('showWindowsPopup scales coordinates by zoom, passes Win11 palette, and resolves via WM_JIRAN_POPUP_RESULT', async () => {
  const win = makeFakeWindow({ zoom: 1.5, hwndValue: 0xfeedface01n });
  const palette = parseAccentPaletteBuffer(makePaletteBuffer());
  let captured = null;

  const api = {
    popupOpen: (hwnd, json) => {
      captured = { hwnd, payload: JSON.parse(json) };
      queueMicrotask(() => {
        // Stale session message must be ignored before the real selection arrives.
        win.emitMessage(WM_JIRAN_POPUP_RESULT, captured.payload.sessionId + 99, 0);
        win.emitMessage(WM_JIRAN_POPUP_RESULT, captured.payload.sessionId, 1);
      });
      return 1;
    },
    popupClose: () => {}
  };

  const result = await showWindowsPopup(win, {
    x: 20,
    y: 40,
    width: 180,
    height: 32,
    minWidth: 200,
    selected: 0,
    items: [
      { label: '全部设备', disabled: false },
      { label: '删除', disabled: false, danger: true },
      { label: '禁用项', disabled: true }
    ]
  }, {
    platform: 'win32',
    api,
    dark: true,
    solid: false,
    reducedMotion: true,
    accentPalette: palette
  });

  assert.equal(result, 1);
  assert.equal(captured.hwnd, 0xfeedface01n);
  assert.equal(captured.payload.x, 30);
  assert.equal(captured.payload.y, 60);
  assert.equal(captured.payload.anchorWidth, 270);
  assert.equal(captured.payload.anchorHeight, 48);
  assert.equal(captured.payload.minWidth, 300);
  assert.equal(captured.payload.dark, true);
  assert.equal(captured.payload.reducedMotion, true);
  assert.equal(captured.payload.accentRgba, 0x4cc2ffff);
  assert.equal(captured.payload.accentTextRgba, 0x99ebffff);
  assert.deepEqual(captured.payload.items, [
    { label: '全部设备', disabled: false },
    { label: '删除', disabled: false, danger: true },
    { label: '禁用项', disabled: true }
  ]);
});

test('showWindowsPopup validates inputs and falls back to null when native open fails or is unavailable', async () => {
  const win = makeFakeWindow();
  const baseRequest = {
    x: 10,
    y: 20,
    width: 160,
    height: 32,
    selected: 0,
    items: [{ label: 'One', disabled: false }]
  };

  for (const invalid of [
    null,
    { ...baseRequest, x: NaN },
    { ...baseRequest, y: Infinity },
    { ...baseRequest, width: -1 },
    { ...baseRequest, items: [] },
    { ...baseRequest, selected: 1 },
    { ...baseRequest, selected: -2 },
    { ...baseRequest, items: [{ label: '', disabled: false }] },
    { ...baseRequest, items: [{ label: 'A', disabled: 'no' }] },
    { ...baseRequest, items: [{ label: 'A', disabled: false, danger: 1 }] },
    { ...baseRequest, items: Array(513).fill({ label: 'A', disabled: false }) }
  ]) {
    assert.equal(showWindowsPopup(win, invalid, { platform: 'win32', api: { popupOpen: () => 1, popupClose: () => {} } }), null);
  }

  assert.equal(showWindowsPopup(win, baseRequest, { platform: 'darwin', api: { popupOpen: () => 1, popupClose: () => {} } }), null);
  assert.equal(showWindowsPopup(win, baseRequest, { platform: 'win32', api: null }), null);

  const failed = await showWindowsPopup(win, baseRequest, {
    platform: 'win32',
    api: { popupOpen: () => 0, popupClose: () => {} }
  });
  assert.equal(failed, null);
});

test('closeWindowsPopup dismisses an active popup with -1 and invokes native close', async () => {
  const win = makeFakeWindow();
  let closeCalls = 0;
  const api = {
    popupOpen: () => 1,
    popupClose: () => { closeCalls += 1; }
  };

  const pending = showWindowsPopup(win, {
    x: 12,
    y: 24,
    width: 140,
    height: 32,
    selected: -1,
    items: [{ label: 'Rename', disabled: false }]
  }, { platform: 'win32', api, dark: false });

  assert.equal(closeWindowsPopup({ win, api, platform: 'win32' }), true);
  assert.equal(closeCalls, 1);
  assert.equal(await pending, -1);
});
