'use strict';

const { MACOS_GLASS_LIQUID, macosLiquidGlassGeneration } = require('./macosGlassMode');

const MACOS_TRAFFIC_LIGHT_POSITION = Object.freeze({ x: 14, y: 12 });
// macOS 26 (Tahoe) embeds traffic lights concentrically inside the 10pt floating
// glass sidebar; macOS 27 (Golden Gate) centers them inside the 52pt unified toolbar.
const MACOS_26_TRAFFIC_LIGHT_POSITION = Object.freeze({ x: 20, y: 18 });
const MACOS_27_TRAFFIC_LIGHT_POSITION = Object.freeze({ x: 16, y: 18 });

function macosTrafficLightPosition({ platform = process.platform, osRelease, surface } = {}) {
  if (surface === MACOS_GLASS_LIQUID) {
    const gen = macosLiquidGlassGeneration({ platform, osRelease });
    if (gen === '26') return MACOS_26_TRAFFIC_LIGHT_POSITION;
    if (gen === '27') return MACOS_27_TRAFFIC_LIGHT_POSITION;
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
  MACOS_26_TRAFFIC_LIGHT_POSITION,
  MACOS_27_TRAFFIC_LIGHT_POSITION,
  macosTrafficLightPosition,
  applyMacosNativeWindowButtons
};
