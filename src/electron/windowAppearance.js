'use strict';

const { themes, themeFor } = require('./renderer/registry');
const { parseBoolean } = require('../shared/config');
const { macosLiquidGlassAvailable } = require('./macosGlassMode');

// Keep the choice, menu and native window in agreement, including at startup
// before a renderer exists. Electron supports SystemBackdrop from build 22621.
function windowAppearance({ platform, osRelease, liquidSupported = false } = {}) {
  const windows = platform === 'win32';
  const mac = platform === 'darwin';
  const nativeBackdrop = windows && Number(osRelease?.split('.')[2]) >= 22621;
  const liquid = macosLiquidGlassAvailable({ platform, osRelease }) && liquidSupported;
  const capabilities = { systemBackdrop: nativeBackdrop, liquid };
  const supported = themes.filter(theme => (!theme.platform || theme.platform === platform)
    && (!theme.requires || capabilities[theme.requires]));
  const options = supported.map(theme => theme.id);
  const labels = Object.fromEntries(supported.map(theme => [theme.id, 'settings.surface.' + theme.label]));

  function resolve(value) {
    if (options.includes(value)) return value;
    const fallback = themeFor(platform, value).fallback;
    return options.includes(fallback) ? fallback : 'regular';
  }

  function read(saved = {}) {
    if (saved.windowSurface !== undefined) return resolve(saved.windowSurface);
    if (!parseBoolean(saved.systemGlass, true)) return 'regular';
    // Both platform keys were present in older settings, even on Linux.
    const legacy = mac ? saved.macosGlassStyle : windows ? saved.windowsBackdrop : null;
    return resolve(legacy ?? options.at(-1));
  }

  function material(value) {
    const surface = resolve(value);
    const profile = themeFor(platform, surface);
    const enabled = profile.design !== 'fluent';
    return {
      surface,
      enabled,
      backgroundMaterial: profile.backgroundMaterial ?? null,
      useLegacyAccent: Boolean(profile.accent)
    };
  }

  return { options, labels, read, resolve, material, profile: value => themeFor(platform, resolve(value)) };
}

module.exports = { windowAppearance };
