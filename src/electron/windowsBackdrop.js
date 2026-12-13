'use strict';

// Observe Windows power, DWM composition and accessibility state so Mica
// switches to a solid fallback under Battery Saver, disabled composition,
// reduced transparency or high contrast. Keep every Win32 call lazy and
// best-effort.

function hwndOf(win) {
  const buffer = win.getNativeWindowHandle();
  return buffer.length >= 8 ? buffer.readBigUInt64LE() : BigInt(buffer.readUInt32LE());
}

// SYSTEM_POWER_STATUS.SystemStatusFlag is the fourth byte. Register once
// per HWND so toggling Battery Saver while plugged in also updates the surface.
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
function observeWindowsSurface(win, theme, onRefresh, observe = observeComposition) {
  let pending;
  let pendingSource = null;
  function refresh(source = 'surface') {
    // A surface/power/composition notification must never be downgraded to a
    // theme-only echo when coalesced in the same turn.
    if (pendingSource !== 'surface') pendingSource = source;
    if (pending) return;
    pending = setImmediate(() => {
      const reason = pendingSource || 'surface';
      pending = null;
      pendingSource = null;
      if (!win.isDestroyed()) onRefresh(reason);
    });
  }
  const onSurfaceEvent = () => refresh('surface');
  const onThemeEvent = () => refresh('theme');
  const compositionUnavailable = observe(win, onSurfaceEvent);
  win.hookWindowMessage(0x001a, onSurfaceEvent); // WM_SETTINGCHANGE
  win.hookWindowMessage(0x031e, onSurfaceEvent); // WM_DWMCOMPOSITIONCHANGED
  theme.on('updated', onThemeEvent);
  win.once('closed', () => {
    theme.off('updated', onThemeEvent);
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
  observeWindowsSurface
};
