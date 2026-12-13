'use strict';

// Electron's documented Windows Acrylic uses DWMWA_SYSTEMBACKDROP_TYPE. The
// alternate Accent mode deliberately uses the AccentBlurBehind recipe:
// DwmEnableBlurBehindWindow plus the undocumented
// SetWindowCompositionAttribute(WCA_ACCENT_POLICY) API. Keep every call lazy
// and best-effort so an unsupported Windows build can fall back to solid.

const DARK_ACCENT_ARGB = 0x3a232323;
const LIGHT_ACCENT_ARGB = 0x48f5f5f5;
const DEFAULT_ACCENT_ARGB = DARK_ACCENT_ARGB;

function windowsAccentArgb({ dark = true } = {}) {
  return dark ? DARK_ACCENT_ARGB : LIGHT_ACCENT_ARGB;
}

const WCA_ACCENT_POLICY = 19;
const ACCENT_ENABLE_ACRYLICBLURBEHIND = 4;
const DWM_BB_ENABLE = 0x1;
const DWM_BB_BLURREGION = 0x2;
const DWM_BB_TRANSITIONONMAXIMIZED = 0x4;

let accentApi = null;

function hwndOf(win) {
  const buffer = win.getNativeWindowHandle();
  return buffer.length >= 8 ? buffer.readBigUInt64LE() : BigInt(buffer.readUInt32LE());
}

function createAccentApi(koffi) {
  const user32 = koffi.load('user32.dll');
  const dwmapi = koffi.load('dwmapi.dll');
  const gdi32 = koffi.load('gdi32.dll');
  const ACCENT_POLICY = koffi.struct('TOKEN_MONITOR_ACCENT_POLICY', {
    AccentState: 'int32_t',
    AccentFlags: 'int32_t',
    GradientColor: 'uint32_t',
    AnimationId: 'int32_t'
  });
  koffi.struct('TOKEN_MONITOR_WINDOWCOMPOSITIONATTRIBDATA', {
    Attrib: 'uint32_t',
    pvData: 'void *',
    cbData: 'size_t'
  });
  koffi.struct('TOKEN_MONITOR_DWM_BLURBEHIND', {
    dwFlags: 'uint32_t',
    fEnable: 'int32_t',
    hRgnBlur: 'void *',
    fTransitionOnMaximized: 'int32_t'
  });
  koffi.struct('TOKEN_MONITOR_MARGINS', {
    cxLeftWidth: 'int32_t',
    cxRightWidth: 'int32_t',
    cyTopHeight: 'int32_t',
    cyBottomHeight: 'int32_t'
  });

  const SetWindowCompositionAttribute = user32.func(
    'bool SetWindowCompositionAttribute(uintptr_t hwnd, const TOKEN_MONITOR_WINDOWCOMPOSITIONATTRIBDATA *data)'
  );
  const DwmEnableBlurBehindWindow = dwmapi.func(
    'int DwmEnableBlurBehindWindow(uintptr_t hwnd, const TOKEN_MONITOR_DWM_BLURBEHIND *blurBehind)'
  );
  const DwmExtendFrameIntoClientArea = dwmapi.func(
    'int DwmExtendFrameIntoClientArea(uintptr_t hwnd, const TOKEN_MONITOR_MARGINS *margins)'
  );
  const CreateRectRgn = gdi32.func('void *CreateRectRgn(int left, int top, int right, int bottom)');
  const DeleteObject = gdi32.func('bool DeleteObject(void *object)');

  function setAccent(hwnd, state, argb) {
    const accent = { AccentState: state, AccentFlags: 0, GradientColor: argb >>> 0, AnimationId: 0 };
    return Boolean(SetWindowCompositionAttribute(hwnd, {
      Attrib: WCA_ACCENT_POLICY,
      pvData: koffi.as(accent, 'TOKEN_MONITOR_ACCENT_POLICY *'),
      cbData: koffi.sizeof(ACCENT_POLICY)
    }));
  }

  return {
    clear(hwnd) { return setAccent(hwnd, 0, 0); },
    apply(hwnd, argb) {
      const region = CreateRectRgn(0, 0, -1, -1);
      if (!region) return false;
      try {
        const blurBehind = {
          dwFlags: DWM_BB_ENABLE | DWM_BB_BLURREGION | DWM_BB_TRANSITIONONMAXIMIZED,
          fEnable: 1,
          hRgnBlur: region,
          fTransitionOnMaximized: 1
        };
        if (DwmEnableBlurBehindWindow(hwnd, blurBehind) < 0) return false;

        if (DwmExtendFrameIntoClientArea(hwnd, {
          cxLeftWidth: -1,
          cxRightWidth: -1,
          cyTopHeight: -1,
          cyBottomHeight: -1
        }) < 0) return false;

        return setAccent(hwnd, ACCENT_ENABLE_ACRYLICBLURBEHIND, argb);
      } finally {
        DeleteObject(region);
      }
    }
  };
}

function loadAccentApi() {
  if (accentApi !== null) return accentApi;
  try {
    accentApi = createAccentApi(require('koffi'));
  } catch (_) {
    accentApi = false;
  }
  return accentApi;
}

function applyWindowsAccentBlur(win, options = {}) {
  if ((options.platform || process.platform) !== 'win32') return false;
  if (!win || win.isDestroyed?.()) return false;
  const api = options.api || loadAccentApi();
  if (!api) return false;
  try {
    if (options.clear) return api.clear(hwndOf(win));
    const argb = options.argb ?? windowsAccentArgb({ dark: options.dark ?? true });
    return api.apply(hwndOf(win), argb) === true;
  } catch (_) {
    return false;
  }
}

// SYSTEM_POWER_STATUS.SystemStatusFlag is the fourth byte. Register once
// per HWND so toggling Battery Saver while plugged in also updates the tint.
function observeComposition(win, refresh) {
  try {
    const koffi = require('koffi');
    const status = koffi.load('kernel32.dll').func('int GetSystemPowerStatus(void *status)');
    const composition = koffi.load('dwmapi.dll').func('int DwmIsCompositionEnabled(void *enabled)');
    const user = koffi.load('user32.dll');
    const register = user.func('void *RegisterPowerSettingNotification(uintptr_t hwnd, const void *guid, uint32_t flags)');
    const unregister = user.func('int UnregisterPowerSettingNotification(void *handle)');
    // GUID_POWER_SAVING_STATUS, in Win32 byte order.
    const guid = Buffer.from('c05809e013c2ce4aac77fecced2eeea5', 'hex');
    const handle = register(hwndOf(win), guid, 0);
    if (handle) win.once('closed', () => unregister(handle));
    win.hookWindowMessage(0x0218, refresh); // WM_POWERBROADCAST
    return () => {
      const bytes = Buffer.alloc(12);
      if (composition(bytes) === 0 && !bytes.readInt32LE()) return true;
      return Boolean(status(bytes) && bytes[3] === 1);
    };
  } catch {
    return () => false;
  }
}

// A native message can arrive during window creation. Defer DWM calls until
// after the callback, coalesce notifications and release the global listener.
// Shared by Windows Mica and Acrylic so both react to Battery Saver, DWM
// composition changes, reduced transparency and high-contrast toggles.
function observeWindowsSurface(win, theme, onRefresh, observe = observeComposition) {
  let pending;
  function refresh() {
    if (pending) return;
    pending = setImmediate(() => {
      pending = null;
      if (!win.isDestroyed()) onRefresh();
    });
  }
  const compositionUnavailable = observe(win, refresh);
  win.hookWindowMessage(0x001a, refresh); // WM_SETTINGCHANGE
  win.hookWindowMessage(0x031e, refresh); // WM_DWMCOMPOSITIONCHANGED
  theme.on('updated', refresh);
  win.once('closed', () => {
    theme.off('updated', refresh);
    clearImmediate(pending);
  });
  return {
    requiresSolid() {
      return Boolean(theme.prefersReducedTransparency || theme.shouldUseHighContrastColors ||
        theme.inForcedColorsMode || compositionUnavailable());
    }
  };
}

module.exports = {
  observeAcrylic: observeWindowsSurface,
  observeWindowsSurface,
  DARK_ACCENT_ARGB,
  DEFAULT_ACCENT_ARGB,
  LIGHT_ACCENT_ARGB,
  windowsAccentArgb,
  applyWindowsAccentBlur,
  createAccentApi
};
