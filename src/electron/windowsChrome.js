'use strict';

// Windows-only cosmetic chrome fixes — things macOS gets natively but Electron
// can't express on win32, so we reach for the documented DWM APIs through koffi:
//
// - Acrylic keeps a square system frame and its native edge.
// - Mica keeps Windows 11's native 8px rounded corners and native 1px DWM
//   border (DWMWA_COLOR_DEFAULT, honoring the user's accent-border preference).
// - Immersive dark mode is synced explicitly so in-app theme overrides match
//   the DWM backdrop, border and shadow immediately.
// Older systems ignore unsupported attributes.

const DWMWA_USE_IMMERSIVE_DARK_MODE = 20; // dwmapi.h, Windows 10 20H1+ / Windows 11
const DWMWA_WINDOW_CORNER_PREFERENCE = 33; // dwmapi.h, Windows 11 Build 22000+
const DWMWCP_DONOTROUND = 1;
const DWMWCP_ROUND = 2; // round the corners natively (anti-aliased by the OS)
const DWMWA_BORDER_COLOR = 34; // dwmapi.h, Windows 11 Build 22000+
const DWMWA_COLOR_DEFAULT = 0xffffffff; // restore the OS-drawn 1px native border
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

// Applied to the one application window, so its corners, native border and
// dark-mode frame match Windows 11 conventions rather than a CSS approximation.
function applyWindowsChrome(win, { surface, dark, api: customApi, platform } = {}) {
  if ((platform || process.platform) !== 'win32') return false;
  if (!win || win.isDestroyed?.()) return false;
  const api = customApi || loadDwm();
  if (!api) return false;
  try {
    const hwnd = hwndOf(win);
    const square = surface === 'acrylic';
    if (typeof dark === 'boolean') {
      setUintAttribute(api, hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, dark ? 1 : 0);
    }
    setUintAttribute(api, hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, square ? DWMWCP_DONOTROUND : DWMWCP_ROUND);
    if (square) return true;
    setUintAttribute(
      api,
      hwnd,
      DWMWA_BORDER_COLOR,
      surface === 'mica' ? DWMWA_COLOR_DEFAULT : DWMWA_COLOR_NONE
    );
    return true;
  } catch {
    // Best-effort cosmetic tweak; never break window creation.
    return false;
  }
}

module.exports = {
  applyWindowsChrome,
  DWMWA_USE_IMMERSIVE_DARK_MODE,
  DWMWA_WINDOW_CORNER_PREFERENCE,
  DWMWCP_DONOTROUND,
  DWMWCP_ROUND,
  DWMWA_BORDER_COLOR,
  DWMWA_COLOR_DEFAULT,
  DWMWA_COLOR_NONE
};
