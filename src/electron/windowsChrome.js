'use strict';

// Windows-only cosmetic chrome fixes — things macOS gets natively but Electron
// can't express on win32, so we reach for the documented DWM APIs through koffi:
//
// Acrylic keeps a square system frame and its native edge. Other surfaces
// retain their rounded borderless appearance. Older systems ignore these hints.

const DWMWA_WINDOW_CORNER_PREFERENCE = 33; // dwmapi.h, Windows 11 Build 22000+
const DWMWCP_DONOTROUND = 1;
const DWMWCP_ROUND = 2; // round the corners natively (anti-aliased by the OS)
const DWMWA_BORDER_COLOR = 34; // dwmapi.h, Windows 11 Build 22000+
const DWMWA_COLOR_NONE = 0xfffffffe; // "no visible border"

// null = not yet probed, false = unavailable, object = ready
let dwm = null;

function loadDwm() {
  if (dwm !== null) return dwm;
  try {
    const koffi = require('koffi');
    const dwmapi = koffi.load('dwmapi.dll');
    dwm = {
      DwmSetWindowAttribute: dwmapi.func(
        'int DwmSetWindowAttribute(uintptr_t hwnd, uint dwAttribute, void *pvAttribute, uint cbAttribute)'
      )
    };
  } catch {
    dwm = false;
  }
  return dwm;
}

function hwndOf(win) {
  const buf = win.getNativeWindowHandle(); // pointer-sized little-endian Buffer
  return buf.length >= 8 ? buf.readBigUInt64LE() : BigInt(buf.readUInt32LE());
}

function setUintAttribute(api, hwnd, attribute, value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value >>> 0);
  api.DwmSetWindowAttribute(hwnd, attribute, buf, 4);
}

// Applied to the one application window, so its corners use the OS anti-aliased
// mask rather than a CSS approximation.
function applyWindowsChrome(win, { surface } = {}) {
  if (process.platform !== 'win32') return;
  if (!win || win.isDestroyed?.()) return;
  const api = loadDwm();
  if (!api) return;
  try {
    const hwnd = hwndOf(win);
    const square = surface === 'acrylic';
    setUintAttribute(api, hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, square ? DWMWCP_DONOTROUND : DWMWCP_ROUND);
    if (square) return;
    setUintAttribute(api, hwnd, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE);
  } catch {
    // Best-effort cosmetic tweak; never break window creation.
  }
}

module.exports = { applyWindowsChrome };
