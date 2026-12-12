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
  sendBool, sendBoolPtr, sendUint64, sendVoidDouble, sendVoidBool, contentBounds,
  sendDouble, sendVoidInt64, sendVoid
}) {
  const ptr = 'uintptr_t';
  const point = optionalObjcFunc('objc_msgSend', NSPoint, [ptr, ptr]);
  const sendObjectDouble = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, 'double']);
  const object = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, ptr]);
  const sendVoidPair = optionalObjcFunc('objc_msgSend', 'void', [ptr, ptr, ptr, ptr]);
  const curve = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, 'float', 'float', 'float', 'float']);
  const string = text => sendPtrStr(objcGetClass('NSString'), selector('stringWithUTF8String:'), text);
  const number = n => sendObjectDouble(objcGetClass('NSNumber'), selector('numberWithDouble:'), n);

  const convertToWindow = optionalObjcFunc('objc_msgSend', NSPoint, [ptr, ptr, NSPoint, ptr]);
  const convertScreen = optionalObjcFunc('objc_msgSend', NSPoint, [ptr, ptr, NSPoint]);

  // Capture the source before AppKit starts its tracking loop. A menu can
  // open above its control, on a second screen or with the pointer elsewhere.
  function anchor(view, local) {
    if (!view || !convertToWindow || !convertScreen) return;
    const win = sendPtr(view, selector('window'));
    if (!win) return;
    const { origin, size } = contentBounds(view);
    const center = { x: origin.x + size.width / 2, y: origin.y + size.height / 2 };
    if (local) {
      center.x = origin.x + local.x;
      center.y = origin.y + (sendBool(view, selector('isFlipped')) ? local.y : size.height - local.y);
    }
    const base = convertToWindow(view, selector('convertPoint:toView:'), center, 0);
    return convertScreen(win, selector('convertPointToScreen:'), base);
  }

  // Only operate on an existing public glass content view belonging to a
  // popup-level window. No private window classes or view hierarchy walks.
  function animate(win, source, trigger) {
    if (!point || !sendObjectDouble || !object || !sendVoidPair || !curve || !win) return false;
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
    const location = source
      ? convertScreen(win, selector('convertPointFromScreen:'), source)
      : point(win, selector('mouseLocationOutsideOfEventStream'));
    if (source) {
      location.x = Math.max(0, Math.min(size.width, location.x));
      location.y = Math.max(0, Math.min(size.height, location.y));
    }
    const origin = menuOrigin(size, location, point(layer, selector('anchorPoint')), sendBool(view, selector('isFlipped')));
    const timing = (...values) => curve(objcGetClass('CAMediaTimingFunction'), selector('functionWithControlPoints::::'), ...values);
    const expand = timing(.28, .58, .31, 1.13);
    function animateValue(target, path, from, to, duration, ease, additive = false) {
      const animation = object(objcGetClass('CABasicAnimation'), selector('animationWithKeyPath:'), string(path));
      sendVoidPtr(animation, selector('setFromValue:'), path === 'filters' ? from : number(from));
      sendVoidPtr(animation, selector('setToValue:'), path === 'filters' ? to : number(to));
      sendVoidPtr(animation, selector('setTimingFunction:'), ease);
      sendVoidDouble(animation, selector('setDuration:'), duration);
      if (additive) sendVoidBool(animation, selector('setAdditive:'), true);
      sendVoidPair(target, selector('addAnimation:forKey:'), animation, string('jiran.menu.' + path));
    }

    // A filter is presentation-only. Never install one on the backing
    // glass or replace filters already owned by the system.
    function softenReveal(target) {
      const filterClass = objcGetClass('CIFilter');
      if (!filterClass || Number(sendUint64(sendPtr(target, selector('filters')), selector('count')))) return;
      function gaussian(radius) {
        const filter = object(filterClass, selector('filterWithName:'), string('CIGaussianBlur'));
        if (!filter) return null;
        sendVoidPair(filter, selector('setValue:forKey:'), number(radius), string('inputRadius'));
        return object(objcGetClass('NSArray'), selector('arrayWithObject:'), filter);
      }
      const blurred = gaussian(4);
      const sharp = gaussian(0);
      if (blurred && sharp) animateValue(target, 'filters', blurred, sharp, .19, timing(.35, 0, .26, 1));
    }
    const content = sendPtr(view, selector('contentView'));
    const labels = content && sendPtr(content, selector('layer'));
    const { width, height } = size;
    // Don't stretch long scrolling menus across the screen or squeeze a
    // single-layer menu's labels. Use a short, uniform reveal in both cases.
    if (!labels || labels === layer || height > 440 || width > 520) {
      const scale = Math.max(.82, 1 - 64 / Math.max(width, height));
      animateValue(layer, 'transform.scale', scale, 1, .21, expand);
      animateValue(layer, 'position.x', origin.x * (1 - scale), 0, .21, expand, true);
      animateValue(layer, 'position.y', origin.y * (1 - scale), 0, .21, expand, true);
      animateValue(layer, 'opacity', .35, 1, .12, expand);
      return true;
    }

    // The glass and its hosted menu share one presentation transform. The
    // shorter axis fills first, then the capsule relaxes into the menu rim.
    const transaction = objcGetClass('CATransaction');
    const oldRadius = sendDouble(view, selector('cornerRadius'));
    const oldStyle = Number(sendUint64(view, selector('style')));
    const oldTint = sendPtr(sendPtr(view, selector('tintColor')), selector('retain'));
    const neutral = sendPtr(objcGetClass('NSColor'), selector('windowBackgroundColor'));
    const tint = sendObjectDouble(neutral, selector('colorWithAlphaComponent:'), .035);
    const radius = Math.min(width / 2, height / 2, Math.max(oldRadius, 17));
    // Menu tracking can outlive the toolbar slot that opened it.
    const button = trigger && sendPtr(sendPtr(trigger, selector('layer')), selector('retain'));
    const retained = sendPtr(view, selector('retain'));
    function update(body) {
      sendVoid(transaction, selector('begin'));
      try {
        sendVoidBool(transaction, selector('setDisableActions:'), true);
        body();
      } finally {
        sendVoid(transaction, selector('commit'));
      }
    }
    function restore() {
      update(() => {
        if (button) sendVoidPtr(button, selector('removeAnimationForKey:'), string('jiran.menu.opacity'));
        sendVoidPtr(view, selector('setTintColor:'), oldTint);
        sendVoidDouble(view, selector('setCornerRadius:'), oldRadius);
        if (oldStyle !== 0) sendVoidInt64(view, selector('setStyle:'), oldStyle);
      });
      if (button) sendVoid(button, selector('release'));
      sendVoid(oldTint, selector('release'));
      sendPtr(retained, selector('autorelease'));
    }
    try {
      update(() => {
        if (oldStyle !== 0) sendVoidInt64(view, selector('setStyle:'), 0); // Regular
        sendVoidPtr(view, selector('setTintColor:'), tint);
        sendVoidDouble(view, selector('setCornerRadius:'), Math.min(width / 2, height / 2, 54));
        const sx = Math.min(.83, Math.max(.23, 64 / width));
        const sy = Math.min(.86, Math.max(.28, 36 / height));
        const rise = timing(.17, .76, .31, 1.07);
        animateValue(layer, 'transform.scale.x', sx, 1, .32, expand);
        animateValue(layer, 'transform.scale.y', sy, 1, .27, rise);
        animateValue(layer, 'position.x', origin.x * (1 - sx), 0, .32, expand, true);
        animateValue(layer, 'position.y', origin.y * (1 - sy), 0, .27, rise, true);
        animateValue(layer, 'opacity', .15, 1, .15, timing(.26, .15, .34, 1));
        if (button) animateValue(button, 'opacity', 0, 1, .24, timing(.84, 0, .95, .05));
        softenReveal(labels);
        animateValue(labels, 'opacity', 0, 1, .21, timing(.52, 0, .38, 1));
        animateValue(labels, 'transform.scale', 1.045, 1, .20, timing(.32, 0, .29, 1));
      });
      // Animate the glass itself. Clipping its outer layer would cut off
      // the system shadow and leave a rectangular edge after the transition.
      const context = objcGetClass('NSAnimationContext');
      sendVoid(context, selector('beginGrouping'));
      try {
        const group = sendPtr(context, selector('currentContext'));
        sendVoidDouble(group, selector('setDuration:'), .28);
        sendVoidPtr(group, selector('setTimingFunction:'), timing(.38, 0, .28, 1));
        sendVoidDouble(sendPtr(view, selector('animator')), selector('setCornerRadius:'), radius);
      } finally {
        sendVoid(context, selector('endGrouping'));
      }
      return restore;
    } catch (error) {
      restore();
      throw error;
    }
  }
  return Object.assign(animate, { anchor });
}

module.exports = { createMenuMotion, menuOrigin };
