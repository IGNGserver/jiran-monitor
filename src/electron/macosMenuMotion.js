'use strict';

const popupLevel = 101; // NSPopUpMenuWindowLevel
const visible = 2; // NSWindowOcclusionStateVisible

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
  sendBool, sendBoolPtr, sendUint64, sendVoidDouble, sendVoidBool, contentBounds
}) {
  const ptr = 'uintptr_t';
  const point = optionalObjcFunc('objc_msgSend', NSPoint, [ptr, ptr]);
  const makeNumber = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, 'double']);
  const object = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, ptr]);
  const add = optionalObjcFunc('objc_msgSend', 'void', [ptr, ptr, ptr, ptr]);
  const curve = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, 'float', 'float', 'float', 'float']);
  const string = text => sendPtrStr(objcGetClass('NSString'), selector('stringWithUTF8String:'), text);
  const number = n => makeNumber(objcGetClass('NSNumber'), selector('numberWithDouble:'), n);

  // Only operate on an existing public glass content view belonging to a
  // popup-level window. No private window classes or view hierarchy walks.
  return function animate(win) {
    if (!point || !makeNumber || !object || !add || !curve || !win) return false;
    const level = selector('level');
    if (Number(sendUint64(win, level)) !== popupLevel
      || Number(sendUint64(sendPtr(win, selector('parentWindow')), level)) !== popupLevel
      || !(Number(sendUint64(win, selector('occlusionState'))) & visible)) return false;
    const view = sendPtr(win, selector('contentView'));
    if (!sendBoolPtr(view, selector('isKindOfClass:'), objcGetClass('NSGlassEffectView'))) return false;
    const layer = sendPtr(view, selector('layer'));
    if (!layer) return false;
    const size = contentBounds(view).size;
    if (!size.width || !size.height) return false;
    const origin = menuOrigin(size, point(win, selector('mouseLocationOutsideOfEventStream')),
      point(layer, selector('anchorPoint')), sendBool(view, selector('isFlipped')));
    const ease = curve(objcGetClass('CAMediaTimingFunction'), selector('functionWithControlPoints::::'), .18, .84, .26, 1.03);
    function animateValue(path, from, to, duration, additive = false) {
      const animation = object(objcGetClass('CABasicAnimation'), selector('animationWithKeyPath:'), string(path));
      sendVoidPtr(animation, selector('setFromValue:'), number(from));
      sendVoidPtr(animation, selector('setToValue:'), number(to));
      sendVoidPtr(animation, selector('setTimingFunction:'), ease);
      sendVoidDouble(animation, selector('setDuration:'), duration);
      if (additive) sendVoidBool(animation, selector('setAdditive:'), true);
      add(layer, selector('addAnimation:forKey:'), animation, string('jiran.menu.' + path));
    }
    const scale = Math.max(.53, 1 - 100 / Math.max(size.width, size.height));
    animateValue('transform.scale', scale, 1, .30);
    animateValue('position.x', origin.x * (1 - scale), 0, .30, true);
    animateValue('position.y', origin.y * (1 - scale), 0, .30, true);
    animateValue('opacity', .52, 1, .14);
    return true;
  };
}

module.exports = { createMenuMotion, menuOrigin };
