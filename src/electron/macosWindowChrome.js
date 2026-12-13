'use strict';

const { MACOS_GLASS_VIBRANCY, MACOS_GLASS_LIQUID, macosLiquidGlassGeneration } = require('./macosGlassMode');

// Original Fluent desktop shell keeps compact titlebar insets.
const MACOS_TRAFFIC_LIGHT_POSITION = Object.freeze({ x: 14, y: 12 });
// Classic macOS 15 Frosted Glass (Vibrancy) centers traffic lights inside the
// 52pt unified toolbar above the full-height vibrant sidebar.
const MACOS_VIBRANCY_TRAFFIC_LIGHT_POSITION = Object.freeze({ x: 16, y: 19 });
// macOS 26 (Tahoe) aligns traffic lights concentrically with the 26pt outer
// window radius, 10pt floating sidebar inset, 16pt sidebar corner (center 26,26),
// and the 52pt unified toolbar midline.
const MACOS_26_TRAFFIC_LIGHT_POSITION = Object.freeze({ x: 20, y: 20 });
// macOS 27 (Golden Gate) aligns traffic lights to the 52pt unified toolbar
// inside the edge-to-edge Liquid Glass sidebar.
const MACOS_27_TRAFFIC_LIGHT_POSITION = Object.freeze({ x: 18, y: 20 });

function macosTrafficLightPosition({ platform = process.platform, osRelease, surface } = {}) {
  if (surface === MACOS_GLASS_LIQUID) {
    const gen = macosLiquidGlassGeneration({ platform, osRelease });
    if (gen === '26') return MACOS_26_TRAFFIC_LIGHT_POSITION;
    if (gen === '27') return MACOS_27_TRAFFIC_LIGHT_POSITION;
  }
  if (surface === MACOS_GLASS_VIBRANCY) {
    return MACOS_VIBRANCY_TRAFFIC_LIGHT_POSITION;
  }
  return MACOS_TRAFFIC_LIGHT_POSITION;
}

function applyMacosNativeWindowButtons(win, options = {}) {
  const platform = options.platform || process.platform;
  if (platform !== 'darwin') return false;
  if (!win || win.isDestroyed?.()) return false;

  const visible = options.visible !== false;
  const position = options.position || macosTrafficLightPosition({
    platform,
    osRelease: options.osRelease,
    surface: options.surface
  });
  let applied = false;

  if (visible && typeof win.setWindowButtonPosition === 'function') {
    try {
      win.setWindowButtonPosition({ x: Number(position.x), y: Number(position.y) });
    } catch (_) {}
  }
  if (typeof win.setWindowButtonVisibility === 'function') {
    try {
      win.setWindowButtonVisibility(visible);
      applied = true;
    } catch (_) {}
  }
  return applied;
}

module.exports = {
  MACOS_TRAFFIC_LIGHT_POSITION,
  MACOS_VIBRANCY_TRAFFIC_LIGHT_POSITION,
  MACOS_26_TRAFFIC_LIGHT_POSITION,
  MACOS_27_TRAFFIC_LIGHT_POSITION,
  macosTrafficLightPosition,
  applyMacosNativeWindowButtons
};
