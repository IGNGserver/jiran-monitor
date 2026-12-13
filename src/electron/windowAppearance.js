'use strict';

const { parseBoolean } = require('../shared/config');
const { macosLiquidGlassAvailable, macosLiquidGlassGeneration } = require('./macosGlassMode');

// Keep the choice, menu and native window in agreement, including at startup
// before a renderer exists. Electron supports SystemBackdrop from build 22621.
function windowAppearance({ platform, osRelease, liquidSupported = false } = {}) {
  const windows = platform === 'win32';
  const mac = platform === 'darwin';
  const nativeBackdrop = windows && Number(osRelease?.split('.')[2]) >= 22621;
  const liquid = macosLiquidGlassAvailable({ platform, osRelease }) && liquidSupported;
  const options = ['regular'];
  if (windows) options.push('acrylic');
  if (nativeBackdrop) options.push('mica');
  if (mac) options.push('vibrancy');
  if (liquid) options.push('liquid-glass');

  function resolve(value) {
    if (options.includes(value)) return value;
    if (windows && value === 'mica') return 'acrylic';
    if (mac && value === 'liquid-glass') return 'vibrancy';
    return 'regular';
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
    const enabled = surface !== 'regular';
    return {
      surface,
      enabled,
      backgroundMaterial: surface === 'mica' && nativeBackdrop ? 'mica' : null,
      useLegacyAccent: surface === 'acrylic' && windows
    };
  }

  function macos27Style(saved = {}) {
    if (!liquid || read(saved) !== 'liquid-glass') return false;
    if (typeof saved.macos27Style === 'boolean') return saved.macos27Style;
    return macosLiquidGlassGeneration({ platform, osRelease }) === '27';
  }

  return { options, read, resolve, material, macos27Style };
}

module.exports = { windowAppearance };
