'use strict';

(function initMacosGlassMode(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TokenMonitorMacosGlassMode = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const MACOS_GLASS_LIQUID = 'liquid-glass';
  // macOS 26 (Tahoe) uses Darwin 25.x; macOS 27 (Golden Gate) uses Darwin 26.x.
  const MACOS_26_DARWIN_MAJOR = 25;
  const MACOS_27_DARWIN_MAJOR = 26;
  const MACOS_LIQUID_GLASS_DARWIN_MAJOR = MACOS_26_DARWIN_MAJOR;

  function darwinMajor(osRelease) {
    const major = Number.parseInt(String(osRelease || '').split('.')[0], 10);
    return Number.isFinite(major) ? major : 0;
  }

  function macosLiquidGlassAvailable({ platform, osRelease } = {}) {
    return platform === 'darwin' && darwinMajor(osRelease) >= MACOS_LIQUID_GLASS_DARWIN_MAJOR;
  }

  function macosLiquidGlassGeneration({ platform, osRelease } = {}) {
    if (platform !== 'darwin') return '';
    const major = darwinMajor(osRelease);
    if (major >= MACOS_27_DARWIN_MAJOR) return '27';
    if (major >= MACOS_26_DARWIN_MAJOR) return '26';
    return '';
  }

  function macosNativeOverlaysEnabled({ platform, surface } = {}) {
    return platform === 'darwin' && surface === MACOS_GLASS_LIQUID;
  }

  return {
    MACOS_GLASS_LIQUID,
    MACOS_26_DARWIN_MAJOR,
    MACOS_27_DARWIN_MAJOR,
    MACOS_LIQUID_GLASS_DARWIN_MAJOR,
    darwinMajor,
    macosLiquidGlassAvailable,
    macosLiquidGlassGeneration,
    macosNativeOverlaysEnabled
  };
});
