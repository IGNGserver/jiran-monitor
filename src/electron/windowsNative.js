'use strict';

// Native Windows 11 WinUI 3 popup and AccentPalette bridge.
//
// Loads JiranWinNative.dll lazily via koffi. When the native DLL is unavailable
// (non-Windows host, missing build artifact, or D3D11/DComp failure), every
// popup call returns null so the renderer falls back cleanly to the WinUI 3
// CSS popover implementation.

const fs = require('node:fs');
const path = require('node:path');

const NATIVE_DLL_NAME = 'JiranWinNative.dll';
const NATIVE_ABI_VERSION = 1;
const WM_JIRAN_POPUP_RESULT = 0x8000 + 0x4A1; // WM_APP + 0x4A1
const HKEY_CURRENT_USER = 0x80000001;
const RRF_RT_REG_BINARY = 0x00000008;
const MAX_ITEMS = 512;
const MAX_LABEL_LEN = 512;

// Default Windows 11 blue AccentPalette tokens when the registry key is absent.
const DEFAULT_ACCENT_LIGHT_RGBA = 0x005fb8ff; // AccentFillColorDefault (Light)
const DEFAULT_ACCENT_DARK_RGBA = 0x60cdffff;  // AccentFillColorDefault (Dark)

// null = untested, false = unavailable, object = loaded bindings
let cachedNative = null;
let cachedReg = null;
let nextSessionId = 1;

// Per-BrowserWindow hook and active popup tracking.
const windowStates = new WeakMap();

function resolveNativeDllPath({ resourcesPath = process.resourcesPath, baseDir = __dirname } = {}) {
  const candidates = [];
  if (typeof resourcesPath === 'string' && resourcesPath) {
    candidates.push(path.join(resourcesPath, 'native', NATIVE_DLL_NAME));
  }
  candidates.push(path.resolve(baseDir, '../../build/native', NATIVE_DLL_NAME));
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch (_) {
      // Try next candidate.
    }
  }
  return null;
}

function loadWindowsNative({ platform = process.platform, dllPath } = {}) {
  if (platform !== 'win32') return null;
  if (!dllPath && cachedNative !== null) return cachedNative || null;
  const resolved = dllPath || resolveNativeDllPath();
  if (!resolved) {
    if (!dllPath) cachedNative = false;
    return null;
  }
  try {
    const koffi = require('koffi');
    const lib = koffi.load(resolved);
    const version = lib.func('int jiran_win_native_version()');
    if (version() !== NATIVE_ABI_VERSION) {
      if (!dllPath) cachedNative = false;
      return null;
    }
    const api = {
      version,
      getAccentPalette: lib.func('int jiran_win_get_accent_palette(void *out32)'),
      animationsEnabled: lib.func('int jiran_win_animations_enabled()'),
      popupOpen: lib.func('int jiran_win_popup_open(uintptr_t ownerHwnd, const char *requestJsonUtf8)'),
      popupClose: lib.func('void jiran_win_popup_close()')
    };
    if (!dllPath) cachedNative = api;
    return api;
  } catch (_) {
    if (!dllPath) cachedNative = false;
    return null;
  }
}

function loadAdvapiRegistry({ platform = process.platform } = {}) {
  if (platform !== 'win32') return null;
  if (cachedReg !== null) return cachedReg || null;
  try {
    const koffi = require('koffi');
    const advapi = koffi.load('advapi32.dll');
    cachedReg = {
      RegGetValueW: advapi.func(
        'long RegGetValueW(uintptr_t hkey, const char16_t *subKey, const char16_t *value, uint32_t flags, void *typeOut, void *dataOut, void *sizeInOut)'
      )
    };
  } catch (_) {
    cachedReg = false;
  }
  return cachedReg || null;
}

function toHexByte(value) {
  return (value & 0xff).toString(16).padStart(2, '0');
}

function rgbToHex(r, g, b) {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

// Parse Windows HKCU\...\Explorer\Accent\AccentPalette (8 x RGBA entries = 32 bytes;
// the first 7 entries are Light3, Light2, Light1, Base, Dark1, Dark2, Dark3).
function parseAccentPaletteBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 28) return null;
  let nonZero = false;
  for (let i = 0; i < 28; i += 1) {
    if (buffer[i] !== 0) {
      nonZero = true;
      break;
    }
  }
  if (!nonZero) return null;
  const entry = (slot) => {
    const offset = slot * 4;
    return rgbToHex(buffer[offset], buffer[offset + 1], buffer[offset + 2]);
  };
  return {
    light3: entry(0),
    light2: entry(1),
    light1: entry(2),
    base: entry(3),
    dark1: entry(4),
    dark2: entry(5),
    dark3: entry(6)
  };
}

function hexToRgbaUint32(hex, fallback) {
  if (typeof hex !== 'string') return fallback;
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(cleaned)) return fallback;
  const rgb = Number.parseInt(cleaned.slice(0, 6), 16);
  return (((rgb << 8) | 0xff) >>> 0);
}

function readWindowsAccentPalette({ api, regApi, platform = process.platform } = {}) {
  if (platform !== 'win32') return null;
  const buf = Buffer.alloc(32);
  const nativeApi = api !== undefined ? api : loadWindowsNative({ platform });
  if (nativeApi?.getAccentPalette) {
    try {
      if (nativeApi.getAccentPalette(buf) === 1) {
        return parseAccentPaletteBuffer(buf);
      }
    } catch (_) {
      // Fall through to direct registry probe.
    }
  }
  const reg = regApi !== undefined ? regApi : loadAdvapiRegistry({ platform });
  if (reg?.RegGetValueW) {
    try {
      const sizeBuf = Buffer.alloc(4);
      sizeBuf.writeUInt32LE(32, 0);
      const status = reg.RegGetValueW(
        HKEY_CURRENT_USER,
        'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent',
        'AccentPalette',
        RRF_RT_REG_BINARY,
        null,
        buf,
        sizeBuf
      );
      if (status === 0 && sizeBuf.readUInt32LE(0) >= 28) {
        return parseAccentPaletteBuffer(buf);
      }
    } catch (_) {
      return null;
    }
  }
  return null;
}

function windowsAnimationsEnabled({ api, platform = process.platform } = {}) {
  if (platform !== 'win32') return true;
  const nativeApi = api !== undefined ? api : loadWindowsNative({ platform });
  if (!nativeApi?.animationsEnabled) return true;
  try {
    return nativeApi.animationsEnabled() !== 0;
  } catch (_) {
    return true;
  }
}

function isWindowsNativePopupAvailable({ api, platform = process.platform } = {}) {
  if (platform !== 'win32') return false;
  const nativeApi = api !== undefined ? api : loadWindowsNative({ platform });
  return Boolean(nativeApi?.popupOpen && nativeApi?.popupClose);
}

function hwndOf(win) {
  const buf = win.getNativeWindowHandle();
  if (!Buffer.isBuffer(buf) || buf.length < 4) return 0n;
  return buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
}

function decodeWParamUint32(wParam) {
  if (Buffer.isBuffer(wParam) && wParam.length >= 4) return wParam.readUInt32LE(0);
  if (typeof wParam === 'number') return wParam >>> 0;
  if (typeof wParam === 'bigint') return Number(wParam & 0xffffffffn);
  return 0;
}

function decodeLParamInt32(lParam) {
  if (Buffer.isBuffer(lParam) && lParam.length >= 4) return lParam.readInt32LE(0);
  if (typeof lParam === 'number') return lParam | 0;
  if (typeof lParam === 'bigint') return Number(BigInt.asIntN(32, lParam));
  return -1;
}

function validatePopupRequest(request) {
  if (!request || typeof request !== 'object') return null;
  const { items, selected, x, y, width = 0, height = 0, minWidth = 0, maxHeight = 0 } = request;
  if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) return null;
  if (!Number.isInteger(selected) || selected < -1 || selected >= items.length) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (!Number.isFinite(width) || width < 0 || !Number.isFinite(height) || height < 0) return null;
  if (!Number.isFinite(minWidth) || minWidth < 0 || !Number.isFinite(maxHeight) || maxHeight < 0) return null;

  const normalizedItems = [];
  for (const item of items) {
    if (!item || typeof item.label !== 'string' || item.label.length === 0 || item.label.length > MAX_LABEL_LEN) {
      return null;
    }
    if (typeof item.disabled !== 'boolean') return null;
    if (item.danger !== undefined && typeof item.danger !== 'boolean') return null;
    normalizedItems.push({
      label: item.label,
      disabled: item.disabled,
      ...(item.danger ? { danger: true } : {})
    });
  }

  return {
    items: normalizedItems,
    selected,
    x,
    y,
    width,
    height,
    minWidth,
    maxHeight
  };
}

function ensureWindowState(win) {
  let state = windowStates.get(win);
  if (state) return state;

  state = {
    pending: null,
    hooked: false
  };

  const resolvePending = (sessionId, resultIndex) => {
    const active = state.pending;
    if (!active) return;
    if (sessionId !== null && active.sessionId !== sessionId) return;
    state.pending = null;
    active.resolve(resultIndex);
  };

  if (typeof win.hookWindowMessage === 'function') {
    win.hookWindowMessage(WM_JIRAN_POPUP_RESULT, (wParam, lParam) => {
      const sessionId = decodeWParamUint32(wParam);
      const selectedIndex = decodeLParamInt32(lParam);
      resolvePending(sessionId, selectedIndex);
    });
    state.hooked = true;
  }

  win.once?.('closed', () => {
    resolvePending(null, -1);
    windowStates.delete(win);
  });

  windowStates.set(win, state);
  return state;
}

function resolveAccentColors({ dark, accent, accentPalette }) {
  const accentHex = dark
    ? (accentPalette?.light2 || accentPalette?.light1 || accent)
    : (accentPalette?.dark1 || accentPalette?.base || accent);
  const accentTextHex = dark
    ? (accentPalette?.light3 || accentPalette?.light2 || accent)
    : (accentPalette?.dark2 || accentPalette?.dark1 || accent);
  const fallback = dark ? DEFAULT_ACCENT_DARK_RGBA : DEFAULT_ACCENT_LIGHT_RGBA;
  return {
    accentRgba: hexToRgbaUint32(accentHex, fallback),
    accentTextRgba: hexToRgbaUint32(accentTextHex, fallback)
  };
}

function showWindowsPopup(win, request, options = {}) {
  const platform = options.platform || process.platform;
  if (platform !== 'win32') return null;
  if (!win || win.isDestroyed?.()) return null;
  if (typeof win.getNativeWindowHandle !== 'function' || typeof win.hookWindowMessage !== 'function') return null;

  const validated = validatePopupRequest(request);
  if (!validated) return null;

  const api = options.api !== undefined ? options.api : loadWindowsNative({ platform });
  if (!api?.popupOpen || !api?.popupClose) return null;

  const hwnd = hwndOf(win);
  if (!hwnd) return null;

  const state = ensureWindowState(win);
  if (!state.hooked) return null;

  // Cancel any stale pending session before launching a new one.
  if (state.pending) {
    const stale = state.pending;
    state.pending = null;
    stale.resolve(-1);
  }

  const rawZoom = Number(win.webContents?.getZoomFactor?.());
  const zoom = Number.isFinite(rawZoom) && rawZoom > 0 ? rawZoom : 1;
  const sessionId = (nextSessionId++ >>> 0) || 1;
  if (nextSessionId > 0x7fffffff) nextSessionId = 1;

  const dark = Boolean(options.dark);
  const { accentRgba, accentTextRgba } = resolveAccentColors({
    dark,
    accent: options.accent,
    accentPalette: options.accentPalette
  });

  const payload = {
    sessionId,
    x: Math.round(validated.x * zoom),
    y: Math.round(validated.y * zoom),
    anchorWidth: Math.round(validated.width * zoom),
    anchorHeight: Math.round(validated.height * zoom),
    minWidth: Math.round((validated.minWidth || validated.width) * zoom),
    ...(validated.maxHeight > 0 ? { maxHeight: Math.round(validated.maxHeight * zoom) } : {}),
    selected: validated.selected,
    dark,
    solid: Boolean(options.solid),
    reducedMotion: Boolean(options.reducedMotion),
    accentRgba,
    accentTextRgba,
    items: validated.items
  };

  return new Promise((resolve) => {
    state.pending = { sessionId, resolve };
    let opened;
    try {
      opened = api.popupOpen(hwnd, JSON.stringify(payload));
    } catch (_) {
      opened = 0;
    }
    if (!opened) {
      if (state.pending?.sessionId === sessionId) {
        state.pending = null;
      }
      resolve(null);
    }
  });
}

function closeWindowsPopup({ win, api, platform = process.platform } = {}) {
  if (platform !== 'win32') return false;
  if (win) {
    const state = windowStates.get(win);
    if (state?.pending) {
      const active = state.pending;
      state.pending = null;
      active.resolve(-1);
    }
  }
  const nativeApi = api !== undefined ? api : (cachedNative || null);
  if (!nativeApi?.popupClose) return false;
  try {
    nativeApi.popupClose();
    return true;
  } catch (_) {
    return false;
  }
}

module.exports = {
  WM_JIRAN_POPUP_RESULT,
  NATIVE_DLL_NAME,
  resolveNativeDllPath,
  loadWindowsNative,
  parseAccentPaletteBuffer,
  readWindowsAccentPalette,
  windowsAnimationsEnabled,
  isWindowsNativePopupAvailable,
  showWindowsPopup,
  closeWindowsPopup
};
