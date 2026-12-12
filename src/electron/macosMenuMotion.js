'use strict';

const popupLevel = 101; // NSPopUpMenuWindowLevel

// Grow the presentation layer around the press without moving the hit targets.
// A keyboard-opened menu may have the pointer on another screen.
function menuOrigin(size, point, anchor, flipped) {
  const { width, height } = size;
  const inside = point.x >= -8 && point.x <= width + 8 && point.y >= -8 && point.y <= height + 8;
  const x = inside ? Math.max(0, Math.min(width, point.x)) : width / 2;
  const y = inside ? Math.max(0, Math.min(height, point.y)) : height;
  return { x: x - width * anchor.x, y: (flipped ? height - y : y) - height * anchor.y };
}

function createMenuMotion({
  NSPoint, optionalObjcFunc, selector, objcGetClass, sendPtr, sendPtrStr, sendVoidPtr,
  sendBool, sendBoolPtr, sendUint64, sendVoidDouble, sendVoidBool, contentBounds,
  sendDouble, sendVoid, watchFade
}) {
  const ptr = 'uintptr_t';
  const point = optionalObjcFunc('objc_msgSend', NSPoint, [ptr, ptr]);
  const sendObjectDouble = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, 'double']);
  const object = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, ptr]);
  const sendVoidPair = optionalObjcFunc('objc_msgSend', 'void', [ptr, ptr, ptr, ptr]);
  const curve = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, 'float', 'float', 'float', 'float']);
  const string = text => sendPtrStr(objcGetClass('NSString'), selector('stringWithUTF8String:'), text);
  const number = n => sendObjectDouble(objcGetClass('NSNumber'), selector('numberWithDouble:'), n);

  const convertViewPoint = optionalObjcFunc('objc_msgSend', NSPoint, [ptr, ptr, NSPoint, ptr]);
  const convertScreen = optionalObjcFunc('objc_msgSend', NSPoint, [ptr, ptr, NSPoint]);

  // Capture the source before AppKit starts its tracking loop. A menu can
  // open above its control, on a second screen or with the pointer elsewhere.
  function anchor(view, local) {
    if (!view || !convertViewPoint || !convertScreen) return;
    const win = sendPtr(view, selector('window'));
    if (!win) return;
    const { origin, size } = contentBounds(view);
    const center = { x: origin.x + size.width / 2, y: origin.y + size.height / 2 };
    if (local) {
      center.x = origin.x + local.x;
      center.y = origin.y + (sendBool(view, selector('isFlipped')) ? local.y : size.height - local.y);
    }
    const base = convertViewPoint(view, selector('convertPoint:toView:'), center, 0);
    return convertScreen(win, selector('convertPointToScreen:'), base);
  }

  // Only operate on an existing public glass content view belonging to a
  // popup-level window. No private window classes or view hierarchy walks.
  function animate(win, source, trigger, onReturn) {
    if (!point || !sendObjectDouble || !object || !sendVoidPair || !curve || !win) return false;
    const level = selector('level');
    if (Number(sendUint64(win, level)) !== popupLevel
      || Number(sendUint64(sendPtr(win, selector('parentWindow')), level)) !== popupLevel
      || !sendBool(win, selector('isVisible'))) return false;
    const view = sendPtr(win, selector('contentView'));
    if (!sendBoolPtr(view, selector('isKindOfClass:'), objcGetClass('NSGlassEffectView'))) return false;
    // Some tracking loops start before AppKit has prepared the backing
    // layer. Finish pending layout in this turn rather than animate late.
    const layerSelector = selector('layer');
    if (!sendPtr(view, layerSelector)) {
      sendVoid(view, selector('layoutSubtreeIfNeeded'));
      if (!sendPtr(view, layerSelector)) sendVoid(win, selector('displayIfNeeded'));
    }
    const layer = sendPtr(view, layerSelector);
    if (!layer) return false;
    const size = contentBounds(view).size;
    if (!size.width || !size.height) return false;
    const base = source
      ? convertScreen(win, selector('convertPointFromScreen:'), source)
      : point(win, selector('mouseLocationOutsideOfEventStream'));
    const flipped = sendBool(view, selector('isFlipped'));
    // The glass window includes a shadow margin. Express the source in
    // the glass view itself, even for a menu that opens above its trigger.
    const local = source ? convertViewPoint(view, selector('convertPoint:fromView:'), base, 0) : base;
    const { width, height } = size;
    const pivot = point(layer, selector('anchorPoint'));
    const origin = source
      ? { x: local.x - width * pivot.x, y: local.y - height * pivot.y }
      : menuOrigin(size, local, pivot, flipped);
    const timing = (...values) => curve(objcGetClass('CAMediaTimingFunction'), selector('functionWithControlPoints::::'), ...values);
    // A dismissal runs in a later autorelease pool. Keep only coordinates.
    const expand = [.24, .62, .27, 1.035];
    const settle = [.32, 0, .36, 1];
    const collapse = [.25, .08, .32, 1];
    const key = path => string('jiran.menu.' + path);
    function animateValue(target, path, from, to, duration, ease, hold = false) {
      const animation = object(objcGetClass('CABasicAnimation'), selector('animationWithKeyPath:'), string(path));
      sendVoidPtr(animation, selector('setFromValue:'), number(from));
      sendVoidPtr(animation, selector('setToValue:'), number(to));
      sendVoidPtr(animation, selector('setTimingFunction:'), timing(...ease));
      sendVoidDouble(animation, selector('setDuration:'), duration);
      if (path.startsWith('position.')) sendVoidBool(animation, selector('setAdditive:'), true);
      if (hold) {
        sendVoidBool(animation, selector('setRemovedOnCompletion:'), false);
        sendVoidPtr(animation, selector('setFillMode:'), string('forwards'));
      }
      sendVoidPair(target, selector('addAnimation:forKey:'), animation, key(path));
    }

    const content = sendPtr(view, selector('contentView'));
    const labels = content && sendPtr(content, selector('layer'));
    const compact = labels && labels !== layer && width <= 520 && height <= 440;
    const extent = Math.max(width, height);
    const scale = compact ? Math.max(.22, Math.min(.62, 74 / extent)) : Math.max(.85, 1 - 60 / extent);
    // Center the compact end of the animation on the actual button, even
    // when AppKit positions the checked row at one edge of the menu.
    function displacement(factor) {
      if (!source || !compact) return { x: origin.x * (1 - factor), y: origin.y * (1 - factor) };
      return {
        x: origin.x - (.5 - pivot.x) * width * factor,
        y: origin.y - (.5 - pivot.y) * height * factor
      };
    }
    // AppKit owns the glass material, its shadow and the concentric inset
    // of the selection. A single transform keeps those radii in proportion.
    function open() {
      const duration = compact ? .28 : .18;
      const start = displacement(scale);
      animateValue(layer, 'transform.scale', scale, 1, duration, expand);
      animateValue(layer, 'position.x', start.x, 0, duration, expand);
      animateValue(layer, 'position.y', start.y, 0, duration, expand);
      animateValue(layer, 'opacity', .48, 1, .105, expand);
      if (compact) animateValue(labels, 'opacity', .04, 1, .155, settle);
    }
    if (!watchFade || !source) {
      open();
      return true;
    }

    const transaction = objcGetClass('CATransaction');
    const retain = target => target && sendPtr(target, selector('retain'));
    const button = trigger && sendPtr(trigger, selector('layer'));
    const parent = sendPtr(win, selector('parentWindow'));
    const retained = [layer, compact && labels, button].filter(Boolean).map(retain);
    function update(body) {
      sendVoid(transaction, selector('begin'));
      try {
        sendVoidBool(transaction, selector('setDisableActions:'), true);
        body();
      } finally {
        sendVoid(transaction, selector('commit'));
      }
    }
    function current(target, path) {
      const shown = sendPtr(target, selector('presentationLayer')) || target;
      const value = object(shown, selector('valueForKeyPath:'), string(path));
      return sendDouble(value, selector('doubleValue'));
    }
    // The native fade is already running. Never delay item dispatch,
    // order the window back in or replay the menu as a screenshot.
    function close() {
      onReturn?.();
      update(() => {
        const shown = sendPtr(layer, selector('presentationLayer')) || layer;
        const position = point(layer, selector('position'));
        const offset = point(shown, selector('position'));
        const end = compact ? Math.max(.12, Math.min(.38, 48 / extent)) : .78;
        const destination = displacement(end);
        const duration = .155;
        animateValue(layer, 'transform.scale', current(layer, 'transform.scale.x'), end, duration, collapse, true);
        animateValue(layer, 'position.x', offset.x - position.x, destination.x, duration, collapse, true);
        animateValue(layer, 'position.y', offset.y - position.y, destination.y, duration, collapse, true);
        if (compact) animateValue(labels, 'opacity', current(labels, 'opacity'), 0, .085, settle, true);
        if (button) animateValue(button, 'opacity', current(button, 'opacity'), 1, .135, settle);
      });
    }

    let unwatch;
    let restored = false;
    function restore() {
      if (restored) return;
      restored = true;
      unwatch?.();
      update(() => {
        for (const path of ['transform.scale', 'position.x', 'position.y', 'opacity']) {
          sendVoidPtr(layer, selector('removeAnimationForKey:'), key(path));
        }
        if (compact) sendVoidPtr(labels, selector('removeAnimationForKey:'), key('opacity'));
        if (button) sendVoidPtr(button, selector('removeAnimationForKey:'), key('opacity'));
      });
      for (const target of retained) sendPtr(target, selector('autorelease'));
    }
    try {
      unwatch = watchFade(parent, close);
      update(() => {
        open();
        if (button && unwatch) animateValue(button, 'opacity', 1, 0, .07, expand, true);
      });
      return restore;
    } catch (error) {
      restore();
      throw error;
    }
  }
  return Object.assign(animate, { anchor });
}

module.exports = { createMenuMotion, menuOrigin };
