'use strict';

// Shared by CASpringAnimation and the inverse transform on the menu text.
const dampingRatio = .70;
const springDuration = .42;
const popupLevel = 101; // NSPopUpMenuWindowLevel

// Grow the presentation layer around the press without moving the hit targets.
// A keyboard-opened menu may have the pointer on another screen.
function cubicProgress(x1, y1, x2, y2, x) {
  let t = x;
  for (let i = 0; i < 6; i++) {
    const cx = 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t - x;
    const dx = 3 * (1 - t) * (1 - t) * x1 + 6 * (1 - t) * t * (x2 - x1) + 3 * t * t * (1 - x2);
    if (Math.abs(dx) < 1e-6) break;
    t = Math.max(0, Math.min(1, t - cx / dx));
  }
  return 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
}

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
  sendDouble, sendVoid, sendVoidRect, watchFade
}) {
  const ptr = 'uintptr_t';
  const sendFloat = optionalObjcFunc('objc_msgSend', 'void', [ptr, ptr, 'float']);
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
  function animate(win, source, trigger, attach, still) {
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
    const expand = [.24, .62, .27, 1];
    const settle = [.32, 0, .36, 1];
    const collapse = [.28, 0, .36, 1];
    const installed = new Map();
    const key = path => string('jiran.menu.' + path);
    function install(target, path, animation) {
      if (path.startsWith('position.')) sendVoidBool(animation, selector('setAdditive:'), true);
      sendVoidPair(target, selector('addAnimation:forKey:'), animation, key(path));
      if (!installed.has(target)) installed.set(target, new Set());
      installed.get(target).add(path);
    }
    function animateValue(target, path, from, to, duration, ease, hold = false) {
      const spring = typeof ease === 'number';
      const animation = object(objcGetClass(spring ? 'CASpringAnimation' : 'CABasicAnimation'),
        selector('animationWithKeyPath:'), string(path));
      sendVoidPtr(animation, selector('setFromValue:'), number(from));
      sendVoidPtr(animation, selector('setToValue:'), number(to));
      if (spring) {
        // Unit mass. Use the same spring for each axis and its translation.
        sendVoidDouble(animation, selector('setMass:'), 1);
        sendVoidDouble(animation, selector('setStiffness:'), ease * ease);
        sendVoidDouble(animation, selector('setDamping:'), 2 * dampingRatio * ease);
      } else {
        sendVoidPtr(animation, selector('setTimingFunction:'), timing(...ease));
      }
      sendVoidDouble(animation, selector('setDuration:'), duration);
      if (hold) {
        sendVoidBool(animation, selector('setRemovedOnCompletion:'), false);
        sendVoidPtr(animation, selector('setFillMode:'), string('forwards'));
      }
      install(target, path, animation);
    }

    const content = sendPtr(view, selector('contentView'));
    const nativeLabels = content && sendPtr(content, selector('layer'));
    const rows = nativeLabels && attach?.(view, nativeLabels);
    const labels = rows || nativeLabels;
    const compact = Boolean(source && watchFade && labels && labels !== layer && width <= 520 && height <= 440);
    const labelPivot = compact ? point(labels, selector('anchorPoint')) : null;
    const radius = (compact || rows) ? sendDouble(view, selector('cornerRadius')) : 0;
    const bubble = Math.min(width, height) / 2;
    const resting = Math.min(bubble, rows ? 18 : radius + 3);
    if (still) {
      if (!rows) return false;
      sendVoidDouble(view, selector('setCornerRadius:'), resting);
      return () => sendVoidDouble(view, selector('setCornerRadius:'), radius);
    }
    // Wide fields begin as a short capsule. The shorter dimension
    // reaches the resting size first, then the long edge bounces back.
    const diameter = Math.min(36, bubble * 1.25);
    const axes = [
      { axis: 'x', length: width, frequency: width > height ? 20 : 27 },
      { axis: 'y', length: height, frequency: height > width ? 20 : 27 }
    ];
    function initialScale(length) {
      const aspect = Math.min(1.25, Math.sqrt(length / (2 * bubble)));
      return diameter * aspect / length;
    }
    function displacement(axis, length, factor) {
      if (!compact) return origin[axis] * (1 - factor);
      return origin[axis] - (.5 - pivot[axis]) * length * factor;
    }
    // Let AppKit interpolate the glass and its shadow. Keep the small
    // increase at rest within the inset around the native selection.
    const rounding = [.64, 0, .36, 1];
    const roundDuration = .36;
    function roundTo(value, duration) {
      const context = objcGetClass('NSAnimationContext');
      sendVoid(context, selector('beginGrouping'));
      try {
        const group = sendPtr(context, selector('currentContext'));
        sendVoidDouble(group, selector('setDuration:'), duration);
        sendVoidPtr(group, selector('setTimingFunction:'), timing(...rounding));
        sendVoidDouble(sendPtr(view, selector('animator')), selector('setCornerRadius:'), value);
      } finally {
        sendVoid(context, selector('endGrouping'));
      }
    }
    const lensPath = 'filters.jiranLens.inputScale';
    const blurPath = 'filters.jiranFocus.inputRadius';
    const clip = compact && rows && sendPtr(rows, selector('superlayer'));
    const clipFilters = clip && sendPtr(clip, selector('filters'));
    // Resolve names now: a dismissal runs in a later autorelease pool.
    const names = clipFilters && object(clipFilters, selector('valueForKeyPath:'), string('@distinctUnionOfObjects.name'));
    const has = name => Boolean(names && sendBoolPtr(names, selector('containsObject:'), string(name)));
    const clipNames = new Set(['jiranLens', 'jiranFocus'].filter(has));
    const hasClipFilter = name => clipNames.has(name);
    // Native labels: compensate for the expanding glass so the type appears
    // at reading size through the rim instead of stretching with the bubble.
    // Owned rows (iPadOS style): hold every row where it will rest on screen
    // and let the growing glass uncover it, bending only along the rim.
    function revealLabels(axis, length, initial, frequency) {
      if (!labelPivot) return;
      const scales = sendPtr(objcGetClass('NSMutableArray'), selector('array'));
      const shifts = sendPtr(objcGetClass('NSMutableArray'), selector('array'));
      const steps = rows ? 40 : 16;
      const duration = rows ? springDuration : .3;
      const damping = dampingRatio;
      const omega = Math.sqrt(1 - damping * damping);
      const offset = length * (.5 - labelPivot[axis]);
      const start = displacement(axis, length, initial);
      const lever = length * (pivot[axis] - labelPivot[axis]);
      for (let i = 0; i <= steps; i++) {
        const time = frequency * duration * i / steps;
        const decay = i === steps ? 0
          : Math.exp(-damping * time) * (Math.cos(omega * time) + damping / omega * Math.sin(omega * time));
        const glass = 1 - (1 - initial) * decay;
        if (rows) {
          // Exact inverse of the glass spring: scale and additive offset.
          const scale = 1 / Math.max(.12, glass);
          sendVoidPtr(scales, selector('addObject:'), number(scale));
          sendVoidPtr(shifts, selector('addObject:'), number(-(start * decay + lever * (1 - glass)) * scale));
          continue;
        }
        // Leave the native selection inset inside the moving corners.
        const inset = .115 * (1 + Math.cos(Math.PI * i / steps));
        const scale = i === steps ? 1 : (1 - inset) / Math.max(.85, glass);
        sendVoidPtr(scales, selector('addObject:'), number(scale));
        sendVoidPtr(shifts, selector('addObject:'), number(offset * (1 - scale)));
      }
      for (const [path, values] of [['transform.scale.' + axis, scales], ['position.' + axis, shifts]]) {
        const anim = object(objcGetClass('CAKeyframeAnimation'), selector('animationWithKeyPath:'), string(path));
        sendVoidPtr(anim, selector('setValues:'), values);
        sendVoidDouble(anim, selector('setDuration:'), duration);
        install(labels, path, anim);
      }
    }
    // Soften only the hosted labels. Never change the menu material or
    // install filters permanently on an AppKit-owned layer.
    let blurFilters;
    const ownsBlur = () => blurFilters && sendPtr(labels, selector('filters')) === blurFilters;
    function focusLabels() {
      const filters = objcGetClass('CIFilter');
      if (!filters || Number(sendUint64(sendPtr(labels, selector('filters')), selector('count')))) return;
      const filter = object(filters, selector('filterWithName:'), string('CIGaussianBlur'));
      if (!filter) return;
      sendVoidPtr(filter, selector('setName:'), string('jiranFocus'));
      sendVoidPair(filter, selector('setValue:forKey:'), number(0), string('inputRadius'));
      const array = object(objcGetClass('NSArray'), selector('arrayWithObject:'), filter);
      sendVoidPtr(labels, selector('setFilters:'), array);
      blurFilters = sendPtr(labels, selector('filters'));
      if (!blurFilters) return;
      retained.push(retain(blurFilters));
      animateValue(labels, blurPath, 6, 0, .23, [.6, 0, .38, 1]);
    }
    function open() {
      if (compact) {
        if (radius > 0) sendVoidDouble(view, selector('setCornerRadius:'), bubble);
        for (const { axis, length, frequency } of axes) {
          const scale = initialScale(length);
          revealLabels(axis, length, scale, frequency);
          animateValue(layer, 'transform.scale.' + axis, scale, 1, springDuration, frequency);
          animateValue(layer, 'position.' + axis, displacement(axis, length, scale), 0, springDuration, frequency);
        }
        if (clip) {
          // The type is already in place under the glass. It sharpens
          // while the rim bends it, like the iPadOS pop-up menu.
          animateValue(labels, 'opacity', .35, 1, .12, [.4, 0, .6, 1]);
          animateValue(clip, 'cornerRadius', bubble, resting, roundDuration, rounding);
          if (hasClipFilter('jiranLens')) animateValue(clip, lensPath, 40, 0, .34, [.42, 0, .3, 1]);
          if (hasClipFilter('jiranFocus')) animateValue(clip, blurPath, 9, 0, .3, [.5, 0, .4, 1]);
        } else {
          animateValue(labels, 'opacity', 0, 1, .26, [.65, 0, .5, 1]);
          focusLabels();
        }
      } else {
        const scale = Math.max(rows ? .46 : .85, 1 - 60 / Math.max(width, height));
        animateValue(layer, 'transform.scale', scale, 1, .18, expand);
        for (const { axis, length } of axes) {
          animateValue(layer, 'position.' + axis, displacement(axis, length, scale), 0, .18, expand);
        }
      }
      // Keep the white frosted glass at full opacity when rows are attached
      // so it never blends gray with the button underneath.
      if (!clip) animateValue(layer, 'opacity', .45, 1, .115, expand);
    }
    if (!watchFade || !source) {
      open();
      return true;
    }

    const transaction = objcGetClass('CATransaction');
    const retain = target => target && sendPtr(target, selector('retain'));
    const button = trigger && sendPtr(trigger, selector('layer'));
    const parent = sendPtr(win, selector('parentWindow'));
    const retained = [layer, compact && labels, compact && view, button].filter(Boolean).map(retain);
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
    // Reflect light only along the moving edge. The center stays clear
    // so AppKit keeps sampling the live backdrop through its own glass.
    let rim;
    let mask;
    function addReflection() {
      const gradient = objcGetClass('CAGradientLayer');
      if (!gradient) return;
      rim = sendPtr(gradient, selector('layer'));
      mask = sendPtr(objcGetClass('CALayer'), selector('layer'));
      const frame = { origin: { x: 0, y: 0 }, size };
      sendVoidRect(rim, selector('setFrame:'), frame);
      sendVoidRect(mask, selector('setFrame:'), frame);
      const white = sendPtr(objcGetClass('NSColor'), selector('whiteColor'));
      const colors = sendPtr(objcGetClass('NSMutableArray'), selector('array'));
      const stops = [.25, 0, 0, .25, 1];
      for (const alpha of flipped ? stops.reverse() : stops) {
        const color = sendObjectDouble(white, selector('colorWithAlphaComponent:'), alpha);
        sendVoidPtr(colors, selector('addObject:'), sendPtr(color, selector('CGColor')));
      }
      sendVoidPtr(rim, selector('setColors:'), colors);
      sendVoidPtr(mask, selector('setCornerCurve:'), string('continuous'));
      sendVoidDouble(mask, selector('setCornerRadius:'), resting);
      if (sendFloat) {
        sendVoidDouble(mask, selector('setShadowRadius:'), 3);
        sendFloat(mask, selector('setShadowOpacity:'), .8);
      }
      sendVoidDouble(mask, selector('setBorderWidth:'), 1.5);
      sendVoidPtr(mask, selector('setBorderColor:'), sendPtr(white, selector('CGColor')));
      sendVoidPtr(rim, selector('setMask:'), mask);
      sendVoidPtr(layer, selector('addSublayer:'), rim);
      retained.push(retain(rim), retain(mask));
      animateValue(mask, 'cornerRadius', bubble, resting, roundDuration, rounding);
      animateValue(rim, 'opacity', 1, 0, roundDuration, [.58, 0, .62, 1], true);
    }
    function holdLabels(axis, length, fromScale, toScale, fromPos, toPos, duration) {
      if (!labelPivot) return;
      const scales = sendPtr(objcGetClass('NSMutableArray'), selector('array'));
      const shifts = sendPtr(objcGetClass('NSMutableArray'), selector('array'));
      const steps = 40;
      const lever = length * (pivot[axis] - labelPivot[axis]);
      for (let i = 0; i <= steps; i++) {
        const u = cubicProgress(collapse[0], collapse[1], collapse[2], collapse[3], i / steps);
        const glass = fromScale + (toScale - fromScale) * u;
        const pos = fromPos + (toPos - fromPos) * u;
        const scale = 1 / Math.max(.12, glass);
        sendVoidPtr(scales, selector('addObject:'), number(scale));
        sendVoidPtr(shifts, selector('addObject:'), number(-(pos + lever * (1 - glass)) * scale));
      }
      for (const [path, values] of [['transform.scale.' + axis, scales], ['position.' + axis, shifts]]) {
        const anim = object(objcGetClass('CAKeyframeAnimation'), selector('animationWithKeyPath:'), string(path));
        sendVoidPtr(anim, selector('setValues:'), values);
        sendVoidDouble(anim, selector('setDuration:'), duration);
        sendVoidBool(anim, selector('setRemovedOnCompletion:'), false);
        sendVoidPtr(anim, selector('setFillMode:'), string('forwards'));
        install(labels, path, anim);
      }
    }
    // The native fade is already running. Never delay item dispatch,
    // order the window back in or replay the menu as a screenshot.
    function close() {
      if (trigger) {
        sendVoidBool(trigger, selector('setHighlighted:'), false);
        const cell = sendPtr(trigger, selector('cell'));
        if (cell) sendVoidBool(cell, selector('setHighlighted:'), false);
        sendVoidBool(trigger, selector('setNeedsDisplay:'), true);
      }
      update(() => {
        const shown = sendPtr(layer, selector('presentationLayer')) || layer;
        const position = point(layer, selector('position'));
        const offset = point(shown, selector('position'));
        if (!compact) animateValue(layer, 'transform.scale', current(layer, 'transform.scale.x'), .78, .155, collapse, true);
        for (const { axis, length } of axes) {
          const path = 'transform.scale.' + axis;
          const fromScale = current(layer, path);
          const end = compact ? initialScale(length) : .78;
          const fromPos = offset[axis] - position[axis];
          const toPos = displacement(axis, length, end);
          if (compact) animateValue(layer, path, fromScale, end, .19, collapse, true);
          animateValue(layer, 'position.' + axis, fromPos, toPos, compact ? .19 : .155, collapse, true);
          if (clip) holdLabels(axis, length, fromScale, end, fromPos, toPos, .19);
        }
        if (rim) {
          animateValue(mask, 'cornerRadius', current(mask, 'cornerRadius'), bubble, .12, rounding, true);
          animateValue(rim, 'opacity', current(rim, 'opacity'), .86, .11, settle, true);
        }
        if (clip) animateValue(clip, 'cornerRadius', current(clip, 'cornerRadius'), bubble, .12, rounding, true);
        // Keep rim displacement off during close so the shrinking edge never
        // pulls the stationary rows sideways while they fade out.
        if (hasClipFilter('jiranFocus')) animateValue(clip, blurPath, current(clip, blurPath), 4, .08, settle, true);
        if (ownsBlur()) animateValue(labels, blurPath, current(labels, blurPath), 5, .09, settle, true);
        if (compact) animateValue(labels, 'opacity', current(labels, 'opacity'), 0, clip ? .05 : .075, settle, true);
        if (button) {
          if (clip) {
            const fromOpacity = current(button, 'opacity');
            const values = sendPtr(objcGetClass('NSMutableArray'), selector('array'));
            const times = sendPtr(objcGetClass('NSMutableArray'), selector('array'));
            for (const v of [fromOpacity, fromOpacity, 1]) sendVoidPtr(values, selector('addObject:'), number(v));
            for (const t of [0, .35, 1]) sendVoidPtr(times, selector('addObject:'), number(t));
            const anim = object(objcGetClass('CAKeyframeAnimation'), selector('animationWithKeyPath:'), string('opacity'));
            sendVoidPtr(anim, selector('setValues:'), values);
            sendVoidPtr(anim, selector('setKeyTimes:'), times);
            sendVoidDouble(anim, selector('setDuration:'), .16);
            install(button, 'opacity', anim);
          } else {
            animateValue(button, 'opacity', current(button, 'opacity'), 1, .135, settle);
          }
        }
      });
      if (radius > 0) roundTo(bubble, .12);
    }

    let unwatch;
    let restored = false;
    function restore() {
      if (restored) return;
      restored = true;
      unwatch?.();
      update(() => {
        if (radius > 0) sendVoidDouble(view, selector('setCornerRadius:'), radius);
        if (ownsBlur()) sendVoidPtr(labels, selector('setFilters:'), 0);
        if (rim) sendVoid(rim, selector('removeFromSuperlayer'));
        for (const [target, paths] of installed) {
          for (const path of paths) sendVoidPtr(target, selector('removeAnimationForKey:'), key(path));
        }
      });
      for (const target of retained) sendPtr(target, selector('autorelease'));
    }
    try {
      unwatch = watchFade(parent, close);
      update(() => {
        open();
        if (radius > 0 && unwatch) addReflection();
        if (button && unwatch) animateValue(button, 'opacity', 1, 0, .07, expand, true);
      });
      if (radius > 0) roundTo(resting, roundDuration);
      return restore;
    } catch (error) {
      restore();
      throw error;
    }
  }
  function popover(root, sourceContent, anchor, surface) {
    if (!point || !sendObjectDouble || !object || !sendVoidPair || !curve || !root || !sourceContent || !anchor) return null;
    const popWin = sendPtr(root, selector('window'));
    const sourceWin = sendPtr(sourceContent, selector('window'));
    const popView = surface || (popWin && sendPtr(popWin, selector('contentView')));
    if (!popWin || !sourceWin || !popView || !convertViewPoint || !convertScreen) return null;
    const layerSel = selector('layer');
    for (const target of [popView, root]) {
      if (!sendPtr(target, layerSel)) sendVoid(target, selector('layoutSubtreeIfNeeded'));
    }
    const popLayer = sendPtr(popView, layerSel);
    const contentLayer = sendPtr(root, layerSel);
    if (!popLayer || !contentLayer) return null;
    const size = contentBounds(popView).size;
    if (!size.width || !size.height) return null;
    const center = { x: anchor.origin.x + anchor.size.width / 2, y: anchor.origin.y + anchor.size.height / 2 };
    const screenPt = convertScreen(sourceWin, selector('convertPointToScreen:'),
      convertViewPoint(sourceContent, selector('convertPoint:toView:'), center, 0));
    const local = convertViewPoint(popView, selector('convertPoint:fromView:'),
      convertScreen(popWin, selector('convertPointFromScreen:'), screenPt), 0);
    const pivot = point(popLayer, selector('anchorPoint'));
    const origin = { x: local.x - size.width * pivot.x, y: local.y - size.height * pivot.y };
    const startScale = {
      x: Math.max(.22, Math.min(.7, anchor.size.width / size.width)),
      y: Math.max(.16, Math.min(.6, anchor.size.height / size.height))
    };
    const timing = (...values) => curve(objcGetClass('CAMediaTimingFunction'), selector('functionWithControlPoints::::'), ...values);
    const expand = [.24, .62, .27, 1];
    const settle = [.32, 0, .36, 1];
    const collapse = [.28, 0, .36, 1];
    const transaction = objcGetClass('CATransaction');
    const retain = target => target && sendPtr(target, selector('retain'));
    const retained = [popLayer, contentLayer].map(retain);
    const installed = new Map();
    const key = path => string('jiran.popover.' + path);
    function update(body) {
      sendVoid(transaction, selector('begin'));
      try {
        sendVoidBool(transaction, selector('setDisableActions:'), true);
        body();
      } finally {
        sendVoid(transaction, selector('commit'));
      }
    }
    function animateValue(target, path, from, to, duration, ease, hold = false) {
      const spring = typeof ease === 'number';
      const anim = object(objcGetClass(spring ? 'CASpringAnimation' : 'CABasicAnimation'),
        selector('animationWithKeyPath:'), string(path));
      sendVoidPtr(anim, selector('setFromValue:'), number(from));
      sendVoidPtr(anim, selector('setToValue:'), number(to));
      if (spring) {
        sendVoidDouble(anim, selector('setMass:'), 1);
        sendVoidDouble(anim, selector('setStiffness:'), ease * ease);
        sendVoidDouble(anim, selector('setDamping:'), 2 * dampingRatio * ease);
      } else {
        sendVoidPtr(anim, selector('setTimingFunction:'), timing(...ease));
      }
      sendVoidDouble(anim, selector('setDuration:'), duration);
      if (hold) {
        sendVoidBool(anim, selector('setRemovedOnCompletion:'), false);
        sendVoidPtr(anim, selector('setFillMode:'), string('forwards'));
      }
      if (path.startsWith('position.')) sendVoidBool(anim, selector('setAdditive:'), true);
      sendVoidPair(target, selector('addAnimation:forKey:'), anim, key(path));
      if (!installed.has(target)) installed.set(target, new Set());
      installed.get(target).add(path);
    }
    function current(target, path) {
      const shown = sendPtr(target, selector('presentationLayer')) || target;
      const value = object(shown, selector('valueForKeyPath:'), string(path));
      return sendDouble(value, selector('doubleValue'));
    }
    let blurFilters;
    const ownsBlur = () => blurFilters && sendPtr(contentLayer, selector('filters')) === blurFilters;
    const blurPath = 'filters.jiranPopoverFocus.inputRadius';
    update(() => {
      for (const axis of ['x', 'y']) {
        const frequency = surface ? (axis === 'x' ? 20 : 27) : 22;
        const duration = surface ? springDuration : .40;
        animateValue(popLayer, 'transform.scale.' + axis, startScale[axis], 1, duration, frequency);
        animateValue(popLayer, 'position.' + axis, origin[axis], 0, duration, frequency);
      }
      animateValue(popLayer, 'opacity', .55, 1, .11, expand);
      animateValue(contentLayer, 'opacity', .2, 1, .16, [.48, 0, .45, 1]);
      const filters = objcGetClass('CIFilter');
      if (!surface && filters && !Number(sendUint64(sendPtr(contentLayer, selector('filters')), selector('count')))) {
        const filter = object(filters, selector('filterWithName:'), string('CIGaussianBlur'));
        if (filter) {
          sendVoidPtr(filter, selector('setName:'), string('jiranPopoverFocus'));
          sendVoidPair(filter, selector('setValue:forKey:'), number(0), string('inputRadius'));
          const array = object(objcGetClass('NSArray'), selector('arrayWithObject:'), filter);
          sendVoidPtr(contentLayer, selector('setFilters:'), array);
          blurFilters = sendPtr(contentLayer, selector('filters'));
          if (blurFilters) {
            retained.push(retain(blurFilters));
            animateValue(contentLayer, blurPath, 7, 0, .22, [.55, 0, .38, 1]);
          }
        }
      }
    });
    let closed = false;
    let restored = false;
    function close() {
      if (closed || restored) return;
      closed = true;
      update(() => {
        const shown = sendPtr(popLayer, selector('presentationLayer')) || popLayer;
        const pos = point(popLayer, selector('position'));
        const offset = point(shown, selector('position'));
        for (const axis of ['x', 'y']) {
          animateValue(popLayer, 'transform.scale.' + axis, current(popLayer, 'transform.scale.' + axis), startScale[axis], .17, collapse, true);
          animateValue(popLayer, 'position.' + axis, offset[axis] - pos[axis], origin[axis], .17, collapse, true);
        }
        animateValue(popLayer, 'opacity', current(popLayer, 'opacity'), 0, .15, settle, true);
        animateValue(contentLayer, 'opacity', current(contentLayer, 'opacity'), 0, .075, settle, true);
      });
    }
    function restore() {
      if (restored) return;
      restored = true;
      update(() => {
        if (ownsBlur()) sendVoidPtr(contentLayer, selector('setFilters:'), 0);
        for (const [target, paths] of installed) {
          for (const path of paths) sendVoidPtr(target, selector('removeAnimationForKey:'), key(path));
        }
      });
      for (const target of retained) sendPtr(target, selector('autorelease'));
    }
    return { close, restore };
  }
  return Object.assign(animate, { anchor, popover });
}

module.exports = { createMenuMotion, menuOrigin };
