'use strict';

// The renderer owns values and commands. Never pass arbitrary template fields
// (especially roles, accelerators or submenus) through to the application menu.
function showMacPopup(Menu, win, request, beginMenuMotion) {
  const { x, y, items, selected } = request || {};
  if (!Array.isArray(items) || !items.length || items.length > 512
    || !items.every(item => typeof item?.label === 'string' && item.label.length > 0
      && item.label.length <= 512 && typeof item.disabled === 'boolean')
    || !Number.isInteger(selected) || selected < -1 || selected >= items.length
    || !Number.isFinite(x) || !Number.isFinite(y)) return null;

  const zoom = win.webContents.getZoomFactor();
  const [width, height] = win.getContentSize();
  const position = (value, limit) => Math.max(0, Math.min(limit, Math.round(value * zoom)));
  return new Promise(resolve => {
    const menu = Menu.buildFromTemplate(items.map(({ label, disabled }, index) => ({
      label,
      enabled: !disabled,
      ...(selected >= 0 ? { type: 'checkbox', checked: index === selected } : {}),
      click: () => resolve(index)
    })));
    let stop;
    function finishMotion() {
      stop?.();
      stop = null;
    }
    if (beginMenuMotion) {
      const point = {
        x: position(Number.isFinite(request.anchorX) ? request.anchorX : x, width),
        y: position(Number.isFinite(request.anchorY) ? request.anchorY : y, height)
      };
      // AppKit can begin tracking before Electron emits menu-will-show.
      stop = beginMenuMotion(request.reduceMotion === true, { win, point, count: items.length });
      if (stop) menu.once('menu-will-close', finishMotion);
    }
    try {
      menu.popup({
        window: win, x: position(x, width), y: position(y, height),
        ...(selected >= 0 ? { positioningItem: selected } : {}),
        callback: () => {
          finishMotion();
          // Allow the action dispatched by AppKit on dismissal to run first.
          setImmediate(() => resolve(-1));
        }
      });
    } catch (error) {
      finishMotion();
      throw error;
    }
  });
}

module.exports = { showMacPopup };
