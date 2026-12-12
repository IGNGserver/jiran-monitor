'use strict';

// Electron exposes the native NSView handle on macOS, but not AppKit's
// NSGlassEffectView. Use the Objective-C runtime through the already bundled
// koffi dependency. The bridge is deliberately lazy and best-effort: older
// macOS versions simply fall back to Electron's documented vibrancy material.

const modeApi = require('./macosGlassMode');
const { createMenuMotion } = require('./macosMenuMotion');

let macosGlassApi = null;
const OBSERVER_CLASS_NAME = 'JiranWindowMinimizeObserver';
const OBSERVER_DISPATCH_SYMBOL = Symbol.for('jiran.macosMinimizeObserverByClass');
const DEFAULT_BACKING_HEX = '#f5f5f5';
const KOFFI_RECT_TYPES = new WeakMap();

function getRectStructTypes(koffi) {
  let cached = KOFFI_RECT_TYPES.get(koffi);
  if (!cached) {
    const NSPoint = koffi.struct('TOKEN_MONITOR_NSPOINT', { x: 'double', y: 'double' });
    const NSSize = koffi.struct('TOKEN_MONITOR_NSSIZE', { width: 'double', height: 'double' });
    const NSRect = koffi.struct('TOKEN_MONITOR_NSRECT', { origin: NSPoint, size: NSSize });
    cached = { NSPoint, NSSize, NSRect };
    KOFFI_RECT_TYPES.set(koffi, cached);
  }
  return cached;
}

function getObserverDispatchStore() {
  if (!globalThis[OBSERVER_DISPATCH_SYMBOL]) {
    globalThis[OBSERVER_DISPATCH_SYMBOL] = new Map();
  }
  return globalThis[OBSERVER_DISPATCH_SYMBOL];
}

function parseHexColor(hex, fallback = DEFAULT_BACKING_HEX) {
  const source = typeof hex === 'string' ? hex.trim() : '';
  const normalized = /^#[0-9a-f]{6}$/i.test(source) ? source : fallback;
  return {
    red: Number.parseInt(normalized.slice(1, 3), 16) / 255,
    green: Number.parseInt(normalized.slice(3, 5), 16) / 255,
    blue: Number.parseInt(normalized.slice(5, 7), 16) / 255
  };
}

function nativeHandleValue(win) {
  const handle = win.getNativeWindowHandle();
  return handle.length >= 8 ? handle.readBigUInt64LE() : BigInt(handle.readUInt32LE());
}

function pointerKey(value) {
  return String(value);
}

function createMacosGlassApi(koffi) {
  const objc = koffi.load('/usr/lib/libobjc.A.dylib');
  const { NSRect, NSPoint } = getRectStructTypes(koffi);

  const objcGetClass = objc.func('objc_getClass', 'uintptr_t', ['str']);
  const selRegisterName = objc.func('sel_registerName', 'uintptr_t', ['str']);
  const sendPtr = objc.func('objc_msgSend', 'uintptr_t', ['uintptr_t', 'uintptr_t']);
  const sendPtrPair = objc.func('objc_msgSend', 'uintptr_t', ['uintptr_t', 'uintptr_t', 'uintptr_t', 'uintptr_t']);
  const sendPtrTriple = objc.func('objc_msgSend', 'uintptr_t', ['uintptr_t', 'uintptr_t', 'uintptr_t', 'uintptr_t', 'uintptr_t']);
  const sendPtrStr = objc.func('objc_msgSend', 'uintptr_t', ['uintptr_t', 'uintptr_t', 'str']);
  const sendPtrUint64 = objc.func('objc_msgSend', 'uintptr_t', ['uintptr_t', 'uintptr_t', 'uint64_t']);
  const sendPtrDoubles4 = objc.func('objc_msgSend', 'uintptr_t', [
    'uintptr_t',
    'uintptr_t',
    'double',
    'double',
    'double',
    'double'
  ]);
  const sendPtrRect = objc.func('objc_msgSend', 'uintptr_t', ['uintptr_t', 'uintptr_t', NSRect]);
  const sendRect = objc.func('objc_msgSend', NSRect, ['uintptr_t', 'uintptr_t']);
  const sendRectStret = process.arch === 'x64'
    ? objc.func('objc_msgSend_stret', 'void', [koffi.out(koffi.pointer(NSRect)), 'uintptr_t', 'uintptr_t'])
    : null;
  const sendVoid = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t']);
  const sendVoidPair = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', 'uintptr_t', 'uintptr_t']);
  const sendVoidPtr = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', 'uintptr_t']);
  const sendVoidPtrInt64 = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', 'uintptr_t', 'int64_t']);
  const sendVoidPtrInt64Ptr = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', 'uintptr_t', 'int64_t', 'uintptr_t']);
  const sendVoidPtrPtrPtrPtr = objc.func('objc_msgSend', 'void', [
    'uintptr_t',
    'uintptr_t',
    'uintptr_t',
    'uintptr_t',
    'uintptr_t',
    'uintptr_t'
  ]);
  const sendVoidInt64 = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', 'int64_t']);
  const sendVoidUint64 = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', 'uint64_t']);
  const sendVoidBool = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', 'bool']);
  const sendVoidDouble = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', 'double']);
  const sendVoidRect = objc.func('objc_msgSend', 'void', ['uintptr_t', 'uintptr_t', NSRect]);
  const sendDouble = objc.func('objc_msgSend', 'double', ['uintptr_t', 'uintptr_t']);
  const sendUint64 = objc.func('objc_msgSend', 'uint64_t', ['uintptr_t', 'uintptr_t']);
  const sendBool = objc.func('objc_msgSend', 'bool', ['uintptr_t', 'uintptr_t']);
  const sendBoolPtr = objc.func('objc_msgSend', 'bool', ['uintptr_t', 'uintptr_t', 'uintptr_t']);

  function optionalObjcFunc(name, retType, argTypes) {
    try {
      return objc.func(name, retType, argTypes);
    } catch (_) {
      return null;
    }
  }

  const selectors = new Map();
  const selector = (name) => {
    if (!selectors.has(name)) selectors.set(name, selRegisterName(name));
    return selectors.get(name);
  };

  const selWindow = selector('window');
  const selContentView = selector('contentView');
  const selSuperview = selector('superview');
  const selBounds = selector('bounds');
  const selIsFlipped = selector('isFlipped');
  const selAlloc = selector('alloc');
  const selInitWithFrame = selector('initWithFrame:');
  const selAddSubviewPositionedRelativeTo = selector('addSubview:positioned:relativeTo:');
  const selRemoveFromSuperview = selector('removeFromSuperview');
  const selSetFrame = selector('setFrame:');
  const selSetAutoresizingMask = selector('setAutoresizingMask:');
  const selSetStyle = selector('setStyle:');
  const selSetCornerRadius = selector('setCornerRadius:');
  const selSetOpaque = selector('setOpaque:');
  const selSetBackgroundColor = selector('setBackgroundColor:');
  const selClearColor = selector('clearColor');
  const selPrivateCornerRadius = selector('_cornerRadius');
  const selRespondsToSelector = selector('respondsToSelector:');
  const selRelease = selector('release');
  const selInit = selector('init');
  const selVibrantView = selector('vibrantView');
  const selSubviews = selector('subviews');
  const selCount = selector('count');
  const selObjectAtIndex = selector('objectAtIndex:');
  const selIsKindOfClass = selector('isKindOfClass:');
  const selIsHidden = selector('isHidden');
  const selSetHidden = selector('setHidden:');
  const selSetWantsLayer = selector('setWantsLayer:');
  const selLayer = selector('layer');
  const selSetMasksToBounds = selector('setMasksToBounds:');
  const selColorWithSRGBRedGreenBlueAlpha = selector('colorWithSRGBRed:green:blue:alpha:');
  const selCGColor = selector('CGColor');
  const selBegin = selector('begin');
  const selCommit = selector('commit');
  const selFlush = selector('flush');
  const selSetDisableActions = selector('setDisableActions:');
  const selDefaultCenter = selector('defaultCenter');
  const selAddObserverSelectorNameObject = selector('addObserver:selector:name:object:');
  const selRemoveObserver = selector('removeObserver:');
  const selObject = selector('object');
  const selStringWithUTF8String = selector('stringWithUTF8String:');
  const selWillMiniaturize = selector('handleWillMiniaturize:');
  const selDidDeminiaturize = selector('handleDidDeminiaturize:');

  const glassViews = new Map();
  const refreshAccessories = new Map();
  const toolbarControls = new Map();
  const minimizeStates = new Map();
  const liquidGlassClass = objcGetClass('NSGlassEffectView');
  const nsVisualEffectClass = objcGetClass('NSVisualEffectView');
  const nsViewClass = objcGetClass('NSView');
  const nsColorClass = objcGetClass('NSColor');
  const nsStringClass = objcGetClass('NSString');
  const nsObjectClass = objcGetClass('NSObject');
  const notificationCenterClass = objcGetClass('NSNotificationCenter');
  const caTransactionClass = objcGetClass('CATransaction');
  const NS_WINDOW_BELOW = -1;
  const NS_VIEW_WIDTH_SIZABLE = 1n << 1n;
  const NS_VIEW_HEIGHT_SIZABLE = 1n << 4n;
  // AppKit NSGlassEffectViewStyleRegular = 0 (1 is the thinner Clear style).
  const NS_GLASS_EFFECT_STYLE_REGULAR = 0;
  const DEFAULT_WINDOW_CORNER_RADIUS = 16;

  function responds(object, sel) {
    return Boolean(object && sendBoolPtr(object, selRespondsToSelector, sel));
  }

  function contentBounds(contentView) {
    try {
      let bounds;
      if (sendRectStret) {
        bounds = {};
        sendRectStret(bounds, contentView, selBounds);
      } else {
        bounds = sendRect(contentView, selBounds);
      }
      if (bounds && bounds.size) return bounds;
    } catch (_) {
      // Some Electron/macOS combinations do not expose NSRect through FFI.
    }
    return { origin: { x: 0, y: 0 }, size: { width: 0, height: 0 } };
  }

  function forgetSuppressedView(key, view) {
    const state = minimizeStates.get(key);
    if (state) state.hiddenViews = state.hiddenViews.filter(hidden => hidden !== view);
  }

  function removeGlassByKey(key) {
    if (!key) return false;
    for (const slot of toolbarSlots) removeToolbarControl(key, slot);
    removeRefreshAccessory(key);
    const glassView = glassViews.get(key);
    if (!glassView) return false;
    glassViews.delete(key);
    forgetSuppressedView(key, glassView);
    try { sendVoid(glassView, selRemoveFromSuperview); } catch (_) {}
    // alloc/init handed us an owned (+1) reference that this map keeps for as
    // long as the glass is shown — it is what keeps the pointer valid if the
    // window's content view goes away first. Give it back once the view is out
    // of the hierarchy so material switches also release the native view.
    try { sendVoid(glassView, selRelease); } catch (_) {}
    return true;
  }

  function ensureWindowTransparentBacking(nativeWindow) {
    if (responds(nativeWindow, selSetOpaque)) {
      sendVoidBool(nativeWindow, selSetOpaque, false);
    }
    const clearColor = nsColorClass && selClearColor ? sendPtr(nsColorClass, selClearColor) : 0;
    if (clearColor && responds(nativeWindow, selSetBackgroundColor)) {
      sendVoidPtr(nativeWindow, selSetBackgroundColor, clearColor);
    }
  }

  function resolveWindowCornerRadius(nativeWindow, fullScreen = false) {
    if (fullScreen) return 0;
    try {
      if (responds(nativeWindow, selPrivateCornerRadius)) {
        const radius = sendDouble(nativeWindow, selPrivateCornerRadius);
        if (Number.isFinite(radius) && radius >= 0) return radius;
      }
    } catch (_) {}
    return DEFAULT_WINDOW_CORNER_RADIUS;
  }

  function applyGlass(nativeView, { sidebar, zoomFactor = 1 } = {}) {
    if (!nativeView || !liquidGlassClass || !sidebar || !Number.isFinite(zoomFactor) || zoomFactor <= 0) return false;
    const { x, y, width, height, radius } = sidebar;
    if (![x, y, width, height, radius].every(Number.isFinite) || x < 0 || y < 0 || radius < 0) return false;
    const nativeWindow = sendPtr(nativeView, selWindow);
    const contentView = nativeWindow && sendPtr(nativeWindow, selContentView);
    if (!nativeWindow || !contentView) return false;

    // Chromium reports CSS pixels from the top left. AppKit uses points in
    // the content view's coordinate system, which may start at the bottom.
    const bounds = contentBounds(contentView);
    const left = x * zoomFactor;
    const top = y * zoomFactor;
    const frameWidth = Math.min(width * zoomFactor, bounds.size.width - left);
    const frameHeight = Math.min(height * zoomFactor, bounds.size.height - top);
    if (frameWidth <= 0 || frameHeight <= 0) return false;
    const flipped = sendBool(contentView, selIsFlipped);
    const frame = {
      origin: {
        x: bounds.origin.x + left,
        y: bounds.origin.y + (flipped ? top : bounds.size.height - top - frameHeight)
      },
      size: { width: frameWidth, height: frameHeight }
    };
    const key = pointerKey(nativeWindow);
    let glassView = glassViews.get(key);
    if (glassView && responds(glassView, selSuperview) && sendPtr(glassView, selSuperview) !== contentView) {
      removeGlassByKey(key);
      glassView = 0;
    }
    if (!glassView) {
      ensureWindowTransparentBacking(nativeWindow);
      glassView = sendPtr(liquidGlassClass, selAlloc);
      glassView = glassView && sendPtrRect(glassView, selInitWithFrame, frame);
      if (!glassView) return false;
      glassViews.set(key, glassView);
      // Electron's native handle on macOS is BridgedContentView (= contentView),
      // so pass nil (0) for relativeTo to insert below all contentView subviews.
      sendVoidPtrInt64Ptr(contentView, selAddSubviewPositionedRelativeTo, glassView, NS_WINDOW_BELOW, 0);
      sendVoidUint64(glassView, selSetAutoresizingMask, NS_VIEW_HEIGHT_SIZABLE);
      if (responds(glassView, selSetStyle)) sendVoidInt64(glassView, selSetStyle, NS_GLASS_EFFECT_STYLE_REGULAR);
      const minimizeState = minimizeStates.get(key);
      if (minimizeState?.suppressed) hideViewsForMinimize(minimizeState, [glassView]);
    }

    sendVoidRect(glassView, selSetFrame, frame);
    if (responds(glassView, selSetCornerRadius)) {
      const cornerRadius = Math.min(radius * zoomFactor, frameWidth / 2, frameHeight / 2);
      sendVoidDouble(glassView, selSetCornerRadius, cornerRadius);
    }
    return true;
  }

  function withDisabledLayerActions(fn) {
    if (!caTransactionClass) return fn();
    sendVoid(caTransactionClass, selBegin);
    try {
      sendVoidBool(caTransactionClass, selSetDisableActions, true);
      return fn();
    } finally {
      try { sendVoid(caTransactionClass, selCommit); } catch (_) {}
      try { sendVoid(caTransactionClass, selFlush); } catch (_) {}
    }
  }

  function applySolidBackingAppearance(backingView, nativeWindow, frame, hexColor, fullScreen) {
    if (!backingView) return;
    sendVoidRect(backingView, selSetFrame, frame);
    sendVoidUint64(backingView, selSetAutoresizingMask, NS_VIEW_WIDTH_SIZABLE | NS_VIEW_HEIGHT_SIZABLE);
    if (responds(backingView, selSetWantsLayer)) sendVoidBool(backingView, selSetWantsLayer, true);
    const layer = responds(backingView, selLayer) ? sendPtr(backingView, selLayer) : 0;
    if (layer && nsColorClass) {
      const { red, green, blue } = parseHexColor(hexColor);
      const nsColor = sendPtrDoubles4(nsColorClass, selColorWithSRGBRedGreenBlueAlpha, red, green, blue, 1.0);
      const cgColor = nsColor && responds(nsColor, selCGColor) ? sendPtr(nsColor, selCGColor) : 0;
      if (cgColor) sendVoidPtr(layer, selSetBackgroundColor, cgColor);
      const radius = resolveWindowCornerRadius(nativeWindow, fullScreen === true);
      if (responds(layer, selSetCornerRadius)) sendVoidDouble(layer, selSetCornerRadius, radius);
      if (responds(layer, selSetMasksToBounds)) sendVoidBool(layer, selSetMasksToBounds, radius > 0);
    }
    if (responds(backingView, selSetHidden)) sendVoidBool(backingView, selSetHidden, false);
  }

  function collectActiveEffectViews(nativeWindow, contentView, key, excludeView) {
    const collected = [];
    const seen = new Set();
    const pushIfEffectView = (view) => {
      if (!view || view === excludeView) return;
      const viewKey = pointerKey(view);
      if (seen.has(viewKey)) return;
      seen.add(viewKey);
      collected.push(view);
    };

    pushIfEffectView(glassViews.get(key));
    for (const slot of toolbarSlots) pushIfEffectView(toolbarControls.get(key + ':' + slot)?.view);
    if (responds(nativeWindow, selVibrantView)) {
      pushIfEffectView(sendPtr(nativeWindow, selVibrantView));
    }

    if ((nsVisualEffectClass || liquidGlassClass) && responds(contentView, selSubviews)) {
      const subviews = sendPtr(contentView, selSubviews);
      if (subviews) {
        const count = Number(sendUint64(subviews, selCount));
        for (let index = 0; index < count; index += 1) {
          const child = sendPtrUint64(subviews, selObjectAtIndex, BigInt(index));
          if (!child || child === excludeView) continue;
          const isVisualEffect = Boolean(
            nsVisualEffectClass && responds(child, selIsKindOfClass) && sendBoolPtr(child, selIsKindOfClass, nsVisualEffectClass)
          );
          const isLiquidGlass = Boolean(
            liquidGlassClass && responds(child, selIsKindOfClass) && sendBoolPtr(child, selIsKindOfClass, liquidGlassClass)
          );
          if (isVisualEffect || isLiquidGlass) pushIfEffectView(child);
        }
      }
    }
    return collected;
  }

  function hideViewsForMinimize(state, views) {
    const recorded = new Set(state.hiddenViews.map(pointerKey));
    for (const view of views) {
      if (!view || recorded.has(pointerKey(view))) continue;
      if (!responds(view, selSetHidden)) continue;
      if (responds(view, selIsHidden) && sendBool(view, selIsHidden)) continue;
      sendVoidBool(view, selSetHidden, true);
      state.hiddenViews.push(view);
      recorded.add(pointerKey(view));
    }
  }

  function unhideSuppressedViews(state) {
    for (const view of state.hiddenViews.splice(0)) {
      if (view && responds(view, selSetHidden)) {
        try { sendVoidBool(view, selSetHidden, false); } catch (_) {}
      }
    }
  }

  function createNotificationObserverBridge() {
    if (
      !notificationCenterClass
      || !nsStringClass
      || !nsObjectClass
      || typeof koffi.proto !== 'function'
      || typeof koffi.register !== 'function'
      || typeof koffi.address !== 'function'
    ) {
      return null;
    }

    const objcLookUpClass = optionalObjcFunc('objc_lookUpClass', 'uintptr_t', ['str']);
    const objcAllocateClassPair = optionalObjcFunc('objc_allocateClassPair', 'uintptr_t', ['uintptr_t', 'str', 'size_t']);
    const objcRegisterClassPair = optionalObjcFunc('objc_registerClassPair', 'void', ['uintptr_t']);
    const classAddMethod = optionalObjcFunc('class_addMethod', 'bool', ['uintptr_t', 'uintptr_t', 'uintptr_t', 'str']);
    if (!objcAllocateClassPair || !objcRegisterClassPair || !classAddMethod) return null;

    const dispatchStore = getObserverDispatchStore();
    const existingClass = objcLookUpClass ? objcLookUpClass(OBSERVER_CLASS_NAME) : 0;
    let dispatch = existingClass ? dispatchStore.get(String(existingClass)) : null;

    if (!dispatch) {
      const obsCls = existingClass || objcAllocateClassPair(nsObjectClass, OBSERVER_CLASS_NAME, 0);
      if (!obsCls) return null;

      dispatch = {
        observer: 0,
        willHandlers: new Map(),
        didHandlers: new Map(),
        actionHandlers: new Map(),
        menuHandlers: new Map(),
        fadeHandlers: new Map(),
        onWillCb: null,
        onDidCb: null
      };

      if (!existingClass) {
        const handlerProto = koffi.proto('void (uintptr_t, uintptr_t, uintptr_t)');
        const handlerPtrType = koffi.pointer(handlerProto);
        dispatch.onWillCb = koffi.register((_self, _cmd, notification) => {
          const notifWin = notification ? sendPtr(notification, selObject) : 0;
          const fn = notifWin ? dispatch.willHandlers.get(pointerKey(notifWin)) : null;
          if (typeof fn === 'function') fn();
        }, handlerPtrType);
        dispatch.onDidCb = koffi.register((_self, _cmd, notification) => {
          const notifWin = notification ? sendPtr(notification, selObject) : 0;
          const fn = notifWin ? dispatch.didHandlers.get(pointerKey(notifWin)) : null;
          if (typeof fn === 'function') fn();
        }, handlerPtrType);

        const addedWill = classAddMethod(obsCls, selWillMiniaturize, koffi.address(dispatch.onWillCb), 'v@:@');
        const addedDid = classAddMethod(obsCls, selDidDeminiaturize, koffi.address(dispatch.onDidCb), 'v@:@');
        dispatch.onAction = koffi.register((_self, _cmd, sender) => {
          dispatch.actionHandlers.get(pointerKey(sender))?.();
        }, handlerPtrType);
        const addedAction = classAddMethod(obsCls, selector('jiranAction:'), koffi.address(dispatch.onAction), 'v@:@');
        dispatch.onTracking = koffi.register((observer, cmd) => {
          dispatch.menuHandlers.get(pointerKey(observer))?.(cmd === selector('jiranMenuOpened:'));
        }, handlerPtrType);
        // NSMenuDidEndTracking arrives after the menu has disappeared.
        // Follow the first decrease of the menu window's public alphaValue.
        const fadeProto = koffi.proto('void (uintptr_t, uintptr_t, uintptr_t, uintptr_t, uintptr_t, uintptr_t)');
        dispatch.onFade = koffi.register((observer, _cmd, _key, win) => {
          const key = pointerKey(observer);
          const close = dispatch.fadeHandlers.get(key);
          if (!close) return;
          try {
            if (sendDouble(win, selector('alphaValue')) >= .999) return;
            dispatch.fadeHandlers.delete(key);
            close();
          } catch (_) { /* Native dismissal proceeds on its own. */ }
        }, koffi.pointer(fadeProto));
        dispatch.canWatchFade = classAddMethod(obsCls, selector('observeValueForKeyPath:ofObject:change:context:'),
          koffi.address(dispatch.onFade), 'v@:@@@^v');
        const trackingImp = koffi.address(dispatch.onTracking);
        const addedOpen = classAddMethod(obsCls, selector('jiranMenuOpened:'), trackingImp, 'v@:@');
        const addedClose = classAddMethod(obsCls, selector('jiranMenuClosed:'), trackingImp, 'v@:@');
        if (!addedWill || !addedDid || !addedAction || !addedOpen || !addedClose) return null;
        objcRegisterClassPair(obsCls);
      }

      const allocatedObserver = sendPtr(obsCls, selAlloc);
      dispatch.observer = allocatedObserver && sendPtr(allocatedObserver, selInit);
      if (!dispatch.observer) return null;
      dispatchStore.set(String(obsCls), dispatch);
    }

    const center = sendPtr(notificationCenterClass, selDefaultCenter);
    if (!center) return null;

    return {
      target: dispatch.observer,
      actionHandlers: dispatch.actionHandlers,
      watchFade(win, close) {
        if (!dispatch.canWatchFade || !win) return;
        const observer = sendPtr(sendPtr(objcGetClass(OBSERVER_CLASS_NAME), selAlloc), selInit);
        if (!observer) return;
        const key = pointerKey(observer);
        const path = sendPtrStr(nsStringClass, selStringWithUTF8String, 'alphaValue');
        sendPtr(win, selector('retain'));
        dispatch.fadeHandlers.set(key, close);
        sendVoidPtrPtrPtrPtr(win, selector('addObserver:forKeyPath:options:context:'), observer, path, 0, observer);
        return () => {
          dispatch.fadeHandlers.delete(key);
          const name = sendPtrStr(nsStringClass, selStringWithUTF8String, 'alphaValue');
          sendVoidPair(win, selector('removeObserver:forKeyPath:'), observer, name);
          sendVoid(observer, selRelease);
          sendPtr(win, selector('autorelease'));
        };
      },
      // Schedule once on the first menu tracking turn. Waiting for the
      // occlusion notification shows a full-size frame before the reveal.
      watchSurface(animate) {
        const schedule = optionalObjcFunc('objc_msgSend', 'void',
          ['uintptr_t', 'uintptr_t', 'uintptr_t', 'uintptr_t', 'double', 'uintptr_t']);
        const array = optionalObjcFunc('objc_msgSend', 'uintptr_t', ['uintptr_t', 'uintptr_t', 'uintptr_t']);
        if (!schedule || !array) return;
        const mode = sendPtrStr(nsStringClass, selStringWithUTF8String, 'NSEventTrackingRunLoopMode');
        const modes = array(objcGetClass('NSArray'), selector('arrayWithObject:'), mode);
        const token = sendPtr(objcGetClass('NSObject'), selector('new'));
        if (!token) return;
        const key = pointerKey(token);
        // The run loop releases the token after firing. Its address can
        // then be reused by a different control before menu dismissal.
        const stop = () => {
          if (dispatch.actionHandlers.get(key) === prepare) dispatch.actionHandlers.delete(key);
        };
        function prepare() {
          stop();
          try {
            const app = sendPtr(objcGetClass('NSApplication'), selector('sharedApplication'));
            const windows = sendPtr(app, selector('windows'));
            const count = Number(sendUint64(windows, selCount));
            for (let i = 0; i < count; i++) {
              if (animate(sendPtrUint64(windows, selObjectAtIndex, BigInt(i)))) break;
            }
          } catch (_) { /* Leave an incompatible menu to AppKit. */ }
        }
        dispatch.actionHandlers.set(key, prepare);
        try {
          schedule(dispatch.observer, selector('performSelector:withObject:afterDelay:inModes:'),
            selector('jiranAction:'), token, 0, modes);
        } catch (error) {
          stop();
          throw error;
        } finally {
          sendVoid(token, selRelease);
        }
        return stop;
      },
      watchTracking(menu, handler, notifications = [
        ['NSMenuDidBeginTrackingNotification', 'jiranMenuOpened:'],
        ['NSMenuDidEndTrackingNotification', 'jiranMenuClosed:']
      ]) {
        // Give this menu its own observer lifetime, independent of the
        // window's minimize notifications.
        const observer = sendPtr(sendPtr(objcGetClass(OBSERVER_CLASS_NAME), selAlloc), selInit);
        // A popover has independent will-close and did-close observers.
        // Key by registration so the former cannot replace the latter.
        const key = pointerKey(observer);
        dispatch.menuHandlers.set(key, handler);
        for (const [name, method] of notifications) {
          const notification = sendPtrStr(nsStringClass, selStringWithUTF8String, name);
          sendVoidPtrPtrPtrPtr(center, selAddObserverSelectorNameObject, observer, selector(method), notification, menu);
        }
        return () => {
          dispatch.menuHandlers.delete(key);
          sendVoidPtr(center, selRemoveObserver, observer);
          sendVoid(observer, selRelease);
        };
      },
      attach(key, willHandler, didHandler) {
        const wasEmpty = dispatch.willHandlers.size === 0 && dispatch.didHandlers.size === 0;
        dispatch.willHandlers.set(key, willHandler);
        dispatch.didHandlers.set(key, didHandler);
        if (wasEmpty) {
          const willName = sendPtrStr(nsStringClass, selStringWithUTF8String, 'NSWindowWillMiniaturizeNotification');
          const didName = sendPtrStr(nsStringClass, selStringWithUTF8String, 'NSWindowDidDeminiaturizeNotification');
          if (willName) sendVoidPtrPtrPtrPtr(center, selAddObserverSelectorNameObject, dispatch.observer, selWillMiniaturize, willName, 0);
          if (didName) sendVoidPtrPtrPtrPtr(center, selAddObserverSelectorNameObject, dispatch.observer, selDidDeminiaturize, didName, 0);
        }
      },
      detach(key) {
        const removedWill = dispatch.willHandlers.delete(key);
        const removedDid = dispatch.didHandlers.delete(key);
        if ((removedWill || removedDid) && dispatch.willHandlers.size === 0 && dispatch.didHandlers.size === 0) {
          try { sendVoidPtr(center, selRemoveObserver, dispatch.observer); } catch (_) {}
        }
      }
    };
  }

  let observerBridge = null;
  let observerBridgeInitialized = false;
  let animateMenu;
  let menuKit;
  function loadMenuKit() {
    if (menuKit !== undefined) return menuKit;
    const path = require('node:path');
    try {
      const dir = require('electron').app.isPackaged
        ? path.resolve(process.resourcesPath, '../Frameworks')
        : path.resolve(__dirname, '../../build/native');
      const lib = koffi.load(path.join(dir, 'JiranMenu.dylib'));
      const ptr = 'uintptr_t';
      menuKit = {
        begin: lib.func('JiranBeginMenu', ptr, [ptr, 'int']),
        attach: lib.func('JiranAttachMenu', ptr, [ptr, ptr, ptr]),
        end: lib.func('JiranEndMenu', 'void', [ptr])
      };
    } catch (_) { menuKit = null; }
    return menuKit;
  }
  function beginMenuMotion(reduceMotion, source) {
    if (!liquidGlassClass) return;
    let session;
    const kit = loadMenuKit();
    try {
      const workspace = sendPtr(objcGetClass('NSWorkspace'), selector('sharedWorkspace'));
      const still = reduceMotion || sendBool(workspace, selector('accessibilityDisplayShouldReduceMotion'));
      if (sendBool(workspace, selector('accessibilityDisplayShouldReduceTransparency'))
        || sendBool(workspace, selector('accessibilityDisplayShouldIncreaseContrast'))) return;
      animateMenu ??= createMenuMotion({
        NSPoint, optionalObjcFunc, selector, objcGetClass, sendPtr, sendPtrStr, sendVoidPtr,
        sendBool, sendBoolPtr, sendUint64, sendVoidDouble, sendVoidBool, contentBounds,
        sendDouble, sendVoid, sendVoidRect, watchFade: getObserverBridge()?.watchFade
      });
      const anchor = animateMenu.anchor(source?.win ? nativeHandleValue(source.win) : source, source?.point);
      let restore;
      if (still && !kit) return;
      session = kit?.begin(source?.win ? 0 : sendPtr(source, selector('menu')), source?.count || 0);
      const attach = session && ((glass, content) => kit.attach(session, glass, content));
      const stop = getObserverBridge()?.watchSurface(win => {
        const result = animateMenu(win, anchor, source?.win ? null : source, attach, still);
        if (typeof result === 'function') restore = result;
        return result;
      });
      return () => {
        stop?.();
        restore?.();
        restore = null;
        if (session) kit.end(session);
        session = null;
      };
    } catch (_) {
      if (session) kit.end(session);
    }
  }

  function beginPopoverMotion(reduceMotion, root, content, anchor, surface) {
    if (reduceMotion || !liquidGlassClass) return null;
    try {
      const workspace = sendPtr(objcGetClass('NSWorkspace'), selector('sharedWorkspace'));
      if (sendBool(workspace, selector('accessibilityDisplayShouldReduceMotion'))
        || sendBool(workspace, selector('accessibilityDisplayShouldReduceTransparency'))
        || sendBool(workspace, selector('accessibilityDisplayShouldIncreaseContrast'))) return null;
      animateMenu ??= createMenuMotion({
        NSPoint, optionalObjcFunc, selector, objcGetClass, sendPtr, sendPtrStr, sendVoidPtr,
        sendBool, sendBoolPtr, sendUint64, sendVoidDouble, sendVoidBool, contentBounds,
        sendDouble, sendVoid, sendVoidRect, watchFade: getObserverBridge()?.watchFade
      });
      return animateMenu.popover(root, content, anchor, surface);
    } catch (_) {
      return null;
    }
  }

  function getObserverBridge() {
    if (!observerBridgeInitialized) {
      observerBridgeInitialized = true;
      try {
        observerBridge = createNotificationObserverBridge();
      } catch (_) {
        observerBridge = null;
      }
    }
    return observerBridge;
  }

  function removeRefreshAccessory(key) {
    const accessory = refreshAccessories.get(key);
    if (!accessory) return;
    refreshAccessories.delete(key);
    getObserverBridge().actionHandlers.delete(pointerKey(accessory.button));
    sendVoid(accessory.controller, selector('removeFromParentViewController'));
    sendVoid(accessory.controller, selRelease);
  }

  function createRefreshAccessory(win, target, label) {
    const title = sendPtrStr(nsStringClass, selStringWithUTF8String, label);
    const symbol = sendPtrStr(nsStringClass, selStringWithUTF8String, 'arrow.clockwise');
    const image = sendPtrPair(objcGetClass('NSImage'), selector('imageWithSystemSymbolName:accessibilityDescription:'), symbol, 0);
    if (!image) return null;
    const button = sendPtrTriple(objcGetClass('NSButton'), selector('buttonWithImage:target:action:'),
      image, target, selector('jiranAction:'));
    if (!button || !responds(button, selector('setBorderShape:'))) return null;
    sendVoidInt64(button, selector('setBezelStyle:'), 16); // NSBezelStyleGlass
    sendVoidInt64(button, selector('setBorderShape:'), 1); // NSControlBorderShapeCapsule
    sendVoidInt64(button, selector('setControlSize:'), 3); // NSControlSizeLarge
    sendVoidInt64(button, selector('setImagePosition:'), 7); // NSImageLeading
    sendVoidPtr(button, selector('setTitle:'), title);
    sendVoidPtr(button, selector('setAccessibilityLabel:'), title);
    sendVoidPtr(button, selector('setToolTip:'), title);
    sendVoid(button, selector('sizeToFit'));

    // AppKit stretches the accessory to the titlebar height. Center the
    // button inside it at its intrinsic size with a trailing window inset.
    const { size } = contentBounds(button);
    if (size.width <= 0 || size.height <= 0) return null;
    const frame = { origin: { x: 0, y: 0 }, size: { width: size.width + 12, height: size.height } };
    const container = sendPtrRect(sendPtr(nsViewClass, selAlloc), selInitWithFrame, frame);
    if (!container) return null;
    sendPtr(container, selector('autorelease'));
    sendVoidPtr(container, selector('addSubview:'), button);
    sendVoidUint64(button, selSetAutoresizingMask, (1n << 3n) | (1n << 5n)); // Flexible top and bottom margins
    const controller = sendPtr(sendPtr(objcGetClass('NSTitlebarAccessoryViewController'), selAlloc), selInit);
    if (!controller) return null;
    sendVoidInt64(controller, selector('setLayoutAttribute:'), 6); // NSLayoutAttributeTrailing
    sendVoidPtr(controller, selector('setView:'), container);
    sendVoidPtr(win, selector('addTitlebarAccessoryViewController:'), controller);
    return { button, controller, label };
  }

  function syncRefreshAccessory(nativeView, { label, enabled, onRefresh }) {
    const win = sendPtr(nativeView, selWindow);
    const key = pointerKey(win);
    const bridge = getObserverBridge();
    if (!glassViews.has(key) || !bridge) return false;
    let accessory = refreshAccessories.get(key);
    if (accessory?.label !== label) {
      removeRefreshAccessory(key);
      accessory = createRefreshAccessory(win, bridge.target, label);
      if (!accessory) return false;
      refreshAccessories.set(key, accessory);
    }
    bridge.actionHandlers.set(pointerKey(accessory.button), onRefresh);
    sendVoidBool(accessory.button, selector('setEnabled:'), enabled);
    return true;
  }

  function removeToolbarControl(key, slot) {
    const id = key + ':' + slot;
    const entry = toolbarControls.get(id);
    if (!entry) return;
    toolbarControls.delete(id);
    entry.stopTracking?.();
    forgetSuppressedView(key, entry.view);
    if (entry.control) getObserverBridge().actionHandlers.delete(pointerKey(entry.control));
    sendVoid(entry.view, selRemoveFromSuperview);
    sendVoid(entry.view, selRelease);
  }

  function attachGlassControl(content, frame, control, items, label) {
    const glass = sendPtrRect(sendPtr(liquidGlassClass, selAlloc), selInitWithFrame, frame);
    if (!glass) return null;
    if (responds(control, selector('jiranConfigureGlass:'))) sendVoidPtr(control, selector('jiranConfigureGlass:'), glass);
    else sendVoidInt64(glass, selSetStyle, NS_GLASS_EFFECT_STYLE_REGULAR);
    const presentation = responds(control, selector('jiranPresentation'))
      ? sendPtr(control, selector('jiranPresentation')) : control;
    sendVoidPtr(glass, selector('setContentView:'), presentation);
    sendVoidPtrInt64Ptr(content, selAddSubviewPositionedRelativeTo, glass, 1, 0);
    return { view: glass, control, items, label };
  }

  function createCompareBar(content, frame, bridge, payload, label, onSelect) {
    const barClass = loadMenuKit() && objcGetClass('JiranCompareBar');
    if (!barClass) return null;
    const control = sendPtrRect(sendPtr(barClass, selAlloc), selInitWithFrame, frame);
    if (!control) return null;
    sendPtr(control, selector('autorelease'));
    const data = sendPtrStr(nsStringClass, selStringWithUTF8String, payload);
    if (!sendBoolPtr(control, selector('configure:'), data)) return null;
    sendVoidPtr(control, selector('setTarget:'), bridge.target);
    sendVoidPtr(control, selector('setAction:'), selector('jiranAction:'));
    const entry = attachGlassControl(content, frame, control, [], label);
    if (!entry) return null;
    entry.payload = payload;
    bridge.actionHandlers.set(pointerKey(control), () => onSelect(Number(sendUint64(control, selector('actionIndex')))));
    return entry;
  }

  function createSwitch(content, frame, bridge, label, slot, controlSize) {
    // Comparison uses the complete system switch. A second glass track or
    // thumb would obscure AppKit's native pressed and dragging states.
    const switchClass = (slot !== 'compare' && loadMenuKit() && objcGetClass('JiranGlassSwitch')) || objcGetClass('NSSwitch');
    const control = sendPtrRect(sendPtr(switchClass, selAlloc), selInitWithFrame, frame);
    if (!control) return null;
    sendVoidPtr(control, selector('setAccessibilityLabel:'), sendPtrStr(nsStringClass, selStringWithUTF8String, label));
    sendVoidPtr(control, selector('setTarget:'), bridge.target);
    sendVoidPtr(control, selector('setAction:'), selector('jiranAction:'));
    if (slot === 'compare') {
      // AppKit resolves the switch artwork when it joins the window.
      sendVoidInt64(control, selector('setControlSize:'), controlSize);
      sendVoidPtrInt64Ptr(content, selAddSubviewPositionedRelativeTo, control, 1, 0);
      return { view: control, control, items: [], label, controlSize };
    }
    sendPtr(control, selector('autorelease'));
    return attachGlassControl(content, frame, control, [], label);
  }

  function createSegmentGroup(content, frame, bridge, items, label) {
    const segmentClass = (loadMenuKit() && objcGetClass('JiranSegments')) || objcGetClass('NSSegmentedControl');
    const control = sendPtr(sendPtr(segmentClass, selAlloc), selInit);
    if (!control) return null;
    sendPtr(control, selector('autorelease'));
    sendVoidInt64(control, selector('setSegmentCount:'), items.length);
    sendVoidInt64(control, selector('setBorderShape:'), 1);
    if (responds(control, selector('setRole:'))) {
      // Each group switches the visible page, chart or settings pane.
      // The Tabs role lets AppKit animate its neutral glass selection.
      sendVoidInt64(control, selector('setRole:'), 1); // NSSegmentedControlRoleTabs
    }
    sendVoidPtr(control, selector('setAccessibilityLabel:'), sendPtrStr(nsStringClass, selStringWithUTF8String, label));
    items.forEach(({ title }, index) => {
      sendVoidPtrInt64(control, selector('setLabel:forSegment:'), sendPtrStr(nsStringClass, selStringWithUTF8String, title), index);
    });
    sendVoidPtr(control, selector('setTarget:'), bridge.target);
    sendVoidPtr(control, selector('setAction:'), selector('jiranAction:'));
    return attachGlassControl(content, frame, control, items, label);
  }

  function createPopupPicker(content, frame, bridge, items, label) {
    const menu = sendPtr(sendPtr(objcGetClass('NSMenu'), selAlloc), selInit);
    if (!menu) return null;
    sendPtr(menu, selector('autorelease'));
    const empty = sendPtrStr(nsStringClass, selStringWithUTF8String, '');
    for (const item of items) {
      const title = sendPtrStr(nsStringClass, selStringWithUTF8String, item.title);
      // Create distinct items even when two devices share a hostname.
      sendPtrTriple(menu, selector('addItemWithTitle:action:keyEquivalent:'), title, 0, empty);
    }
    const control = sendPtrTriple(objcGetClass('NSPopUpButton'), selector('popUpButtonWithMenu:target:action:'),
      menu, bridge.target, selector('jiranAction:'));
    if (!control) return null;
    // Keep the native bezel, title and arrows in one coordinate space.
    sendVoidBool(control, selector('setBordered:'), true);
    sendVoidPtr(control, selector('setAccessibilityLabel:'), sendPtrStr(nsStringClass, selStringWithUTF8String, label));
    sendVoidInt64(sendPtr(control, selector('cell')), selector('setLineBreakMode:'), 4);
    sendPtr(control, selector('retain'));
    sendVoidPtrInt64Ptr(content, selAddSubviewPositionedRelativeTo, control, 1, 0);
    return { view: control, control, menu, items, label };
  }

  function createToolbarButton(content, frame, bridge, slot, label, active) {
    const symbols = {
      calendar: 'calendar',
      filter: active ? 'line.3.horizontal.decrease.circle.fill' : 'line.3.horizontal.decrease'
    };
    const symbol = sendPtrStr(nsStringClass, selStringWithUTF8String, symbols[slot]);
    const image = sendPtrPair(objcGetClass('NSImage'), selector('imageWithSystemSymbolName:accessibilityDescription:'), symbol, 0);
    if (!image) return null;
    const control = sendPtrTriple(objcGetClass('NSButton'), selector('buttonWithImage:target:action:'),
      image, bridge.target, selector('jiranAction:'));
    if (!control || !responds(control, selector('setBorderShape:'))) return null;
    const title = sendPtrStr(nsStringClass, selStringWithUTF8String, label);
    sendVoidInt64(control, selector('setBezelStyle:'), 16); // NSBezelStyleGlass
    sendVoidInt64(control, selector('setBorderShape:'), slot === 'calendar' ? 3 : 1);
    if (slot !== 'calendar') {
      sendVoidInt64(control, selector('setImagePosition:'), 7);
      sendVoidPtr(control, selector('setTitle:'), title);
      sendVoidInt64(sendPtr(control, selector('cell')), selector('setLineBreakMode:'), 4);
    }
    sendVoidPtr(control, selector('setAccessibilityLabel:'), title);
    sendVoidPtr(control, selector('setToolTip:'), title);
    sendVoidRect(control, selSetFrame, frame);
    sendPtr(control, selector('retain'));
    sendVoidPtrInt64Ptr(content, selAddSubviewPositionedRelativeTo, control, 1, 0);
    return { view: control, control, items: [], label, active };
  }

  function syncToolbarControl(nativeView, slot, layout, zoom, onSelect, onTracking) {
    if (!toolbarSlots.includes(slot)) return false;
    const win = sendPtr(nativeView, selWindow);
    const key = pointerKey(win);
    const bridge = getObserverBridge();
    if (!layout || !glassViews.has(key) || !bridge) {
      removeToolbarControl(key, slot);
      return false;
    }
    const { items = [], selected, label, interactive, active } = layout;
    const segmented = Object.hasOwn(segmentValues, slot);
    const index = items.length ? items.findIndex(item => item.value === selected) : 0;
    const content = sendPtr(win, selContentView);
    const bounds = contentBounds(content);
    const left = Math.round(layout.x * zoom);
    const top = Math.round(layout.y * zoom);
    const width = Math.round(layout.width * zoom);
    const height = Math.round(layout.height * zoom);
    // Use the mini (36 × 16), small or regular switch that fits the
    // measured slot. Below mini, keep the zoomed renderer control.
    const compareSize = width >= 54 && height >= 24 ? 0 : width >= 44 && height >= 20 ? 1 : 2;
    if (slot === 'comparebar' && (height < 44 || width < 300 + layout.models.length * 64)
      || slot === 'compare' && (width < 36 || height < 16)
      || index < 0 || left < 0 || top < 0 || width <= 0 || height <= 0
      || left + width > bounds.size.width || top + height > bounds.size.height) {
      removeToolbarControl(key, slot);
      return false;
    }
    const frame = {
      origin: {
        x: bounds.origin.x + left,
        y: bounds.origin.y + (sendBool(content, selIsFlipped) ? top : bounds.size.height - top - height)
      },
      size: { width, height }
    };
    const id = key + ':' + slot;
    let entry = toolbarControls.get(id);
    const { models, start, clear, remove } = layout;
    const payload = slot === 'comparebar' ? JSON.stringify({ label, models, start, clear, remove }) : undefined;
    if (!entry || entry.payload !== payload || entry.label !== label || entry.active !== active || entry.items.length !== items.length
      || (slot === 'compare' && entry.controlSize !== compareSize)
      || items.some((item, i) => item.value !== entry.items[i].value || item.title !== entry.items[i].title)) {
      removeToolbarControl(key, slot);
      if (slot === 'comparebar') {
        entry = createCompareBar(content, frame, bridge, payload, label, index => onSelect({ index, models }));
      } else if (segmented) entry = createSegmentGroup(content, frame, bridge, items, label);
      else if (switchSlots.includes(slot)) entry = createSwitch(content, frame, bridge, label, slot, compareSize);
      else if (popupSlots.includes(slot)) entry = createPopupPicker(content, frame, bridge, items, label);
      else entry = createToolbarButton(content, frame, bridge, slot, label, active);
      if (!entry) return false;
      toolbarControls.set(id, entry);
      if (entry.menu && onTracking) {
        let tracking = false;
        let stopMotion;
        const unwatch = bridge.watchTracking(entry.menu, open => {
          if (tracking === open) return;
          tracking = open;
          stopMotion?.();
          if (!open) {
            sendVoidBool(entry.control, selector('setHighlighted:'), false);
            const cell = sendPtr(entry.control, selector('cell'));
            if (cell) sendVoidBool(cell, selector('setHighlighted:'), false);
            sendVoidBool(entry.control, selector('setNeedsDisplay:'), true);
            const win = sendPtr(entry.control, selWindow);
            if (win && sendPtr(win, selector('firstResponder')) === entry.control) {
              sendBoolPtr(win, selector('makeFirstResponder:'), 0);
            }
          }
          stopMotion = open ? beginMenuMotion(entry.reduceMotion, entry.control) : null;
          onTracking(open);
        });
        entry.stopTracking = () => {
          unwatch();
          stopMotion?.();
          if (tracking) onTracking(false);
        };
      }
      const state = minimizeStates.get(key);
      if (state?.suppressed) hideViewsForMinimize(state, [entry.view]);
    }
    if (entry.menu) entry.reduceMotion = layout.reduceMotion === true;
    const { view, control } = entry;
    // Scrolling the tool panel also reports the fixed chrome. Avoid native
    // layout and selection writes for controls whose frame and state match.
    const frameKey = [frame.origin.x, frame.origin.y, width, height, index, interactive, layout.checked, layout.disabled].join('/');
    if (entry.frameKey === frameKey) return true;
    entry.frameKey = frameKey;
    if (slot === 'comparebar') {
      sendVoidRect(view, selSetFrame, frame);
      sendVoidDouble(view, selSetCornerRadius, height / 2);
      return true;
    }
    // Use standard AppKit sizes as the user zooms the desktop.
    const controlSize = slot === 'compare' ? compareSize : height >= (entry.menu ? 36 : 38) ? 4 : height >= 32 ? 3 : 0;
    if (entry.controlSize !== controlSize) {
      sendVoidInt64(control, selector('setControlSize:'), controlSize);
      entry.controlSize = controlSize;
    }
    sendVoidRect(view, selSetFrame, frame);
    if (slot === 'compare') {
      sendVoidBool(control, selector('setEnabled:'), !layout.disabled);
    } else if (segmented || switchSlots.includes(slot)) {
      sendVoidDouble(view, selSetCornerRadius, height / 2);
      if (responds(view, selector('setEffectIsInteractive:'))) {
        sendVoidBool(view, selector('setEffectIsInteractive:'), interactive === true);
      }
    }
    if (switchSlots.includes(slot)) {
      if (responds(control, selector('setMotionEnabled:'))) {
        sendVoidBool(control, selector('setMotionEnabled:'), interactive === true);
      }
      const checked = () => Number(sendUint64(control, selector('state'))) === 1;
      if (checked() !== layout.checked) sendVoidInt64(control, selector('setState:'), layout.checked ? 1 : 0);
      bridge.actionHandlers.set(pointerKey(control), () => {
        entry.frameKey = null;
        onSelect(checked());
      });
      return true;
    }
    if (entry.menu) {
      // Leave room for the checkmark beside the inset native title.
      sendVoidDouble(entry.menu, selector('setMinimumWidth:'), width + 12);
      if (Number(sendUint64(control, selector('indexOfSelectedItem'))) !== index) {
        sendVoidInt64(control, selector('selectItemAtIndex:'), index);
      }
      bridge.actionHandlers.set(pointerKey(control), () => {
        const item = items[Number(sendUint64(control, selector('indexOfSelectedItem')))];
        if (item) onSelect(item.value);
      });
      return true;
    }
    if (!segmented) {
      bridge.actionHandlers.set(pointerKey(control), () => onSelect(null));
      return true;
    }
    if (Number(sendUint64(control, selector('selectedSegment'))) !== index) {
      sendVoidInt64(control, selector('setSelectedSegment:'), index);
    }
    if (responds(control, selector('jiranShowSelection:'))) {
      sendVoidBool(control, selector('setMotionEnabled:'), interactive === true);
      sendVoidInt64(control, selector('jiranShowSelection:'), index);
    }
    bridge.actionHandlers.set(pointerKey(control), () => {
      const item = items[Number(sendUint64(control, selector('selectedSegment')))];
      if (item) onSelect(item.value);
    });
    return true;
  }

  function ensureBackingView(state, frame) {
    if (state.backingView) return state.backingView;
    if (!nsViewClass) return 0;
    const allocated = sendPtr(nsViewClass, selAlloc);
    const backingView = allocated && sendPtrRect(allocated, selInitWithFrame, frame);
    if (!backingView) return 0;
    state.backingView = backingView;
    return backingView;
  }

  function beginMinimizeBacking(state) {
    if (!state || !state.nativeWindow || !state.contentView) return false;
    // Switch inside an action-free CATransaction and flush immediately so AppKit's
    // pre-minimize backing capture sees the opaque solid view instead of deactivated blur.
    return withDisabledLayerActions(() => {
      const frame = contentBounds(state.contentView);
      const backingView = ensureBackingView(state, frame);
      if (!backingView) return false;
      const hexColor = typeof state.getBackgroundHex === 'function' ? state.getBackgroundHex() : DEFAULT_BACKING_HEX;
      applySolidBackingAppearance(backingView, state.nativeWindow, frame, hexColor, state.fullScreen);
      sendVoidPtrInt64Ptr(state.contentView, selAddSubviewPositionedRelativeTo, backingView, NS_WINDOW_BELOW, 0);
      const effectViews = collectActiveEffectViews(state.nativeWindow, state.contentView, state.key, backingView);
      hideViewsForMinimize(state, effectViews);
      state.suppressed = true;
      return true;
    });
  }

  function endMinimizeBacking(state, options = {}) {
    if (!state) return false;
    const wasSuppressed = state.suppressed || state.hiddenViews.length > 0;
    if (!wasSuppressed) return false;
    withDisabledLayerActions(() => {
      unhideSuppressedViews(state);
      if (state.backingView) {
        if (responds(state.backingView, selSetHidden)) {
          try { sendVoidBool(state.backingView, selSetHidden, true); } catch (_) {}
        }
        try { sendVoid(state.backingView, selRemoveFromSuperview); } catch (_) {}
      }
      ensureWindowTransparentBacking(state.nativeWindow);
      state.suppressed = false;
    });
    if (options.invokeCallback !== false && typeof state.onRestore === 'function') {
      try { state.onRestore(); } catch (_) {}
    }
    return true;
  }

  function removeMinimizeByKey(key, options = {}) {
    if (!key) return false;
    const state = minimizeStates.get(key);
    if (!state) return false;
    minimizeStates.delete(key);
    if (observerBridge) observerBridge.detach(key);
    if (options.windowDestroyed !== true) {
      endMinimizeBacking(state, { invokeCallback: false });
    } else {
      state.hiddenViews.length = 0;
      state.suppressed = false;
    }
    if (state.backingView) {
      const view = state.backingView;
      state.backingView = 0;
      try { sendVoid(view, selRemoveFromSuperview); } catch (_) {}
      try { sendVoid(view, selRelease); } catch (_) {}
    }
    return true;
  }

  function syncMinimizeBacking(nativeView, options = {}) {
    if (!nativeView || !nsViewClass) return false;
    const bridge = getObserverBridge();
    if (!bridge) return false;
    const nativeWindow = sendPtr(nativeView, selWindow);
    const contentView = nativeWindow && sendPtr(nativeWindow, selContentView);
    if (!nativeWindow || !contentView) return false;

    const key = pointerKey(nativeWindow);
    let state = minimizeStates.get(key);
    if (!state) {
      state = {
        key,
        nativeWindow,
        contentView,
        backingView: 0,
        suppressed: false,
        hiddenViews: [],
        fullScreen: options.fullScreen === true,
        getBackgroundHex: typeof options.getBackgroundHex === 'function' ? options.getBackgroundHex : null,
        onRestore: typeof options.onRestore === 'function' ? options.onRestore : null
      };
      minimizeStates.set(key, state);
      bridge.attach(
        key,
        () => beginMinimizeBacking(state),
        () => endMinimizeBacking(state, { invokeCallback: true })
      );
    } else {
      state.contentView = contentView;
      state.fullScreen = options.fullScreen === true;
      if (typeof options.getBackgroundHex === 'function') state.getBackgroundHex = options.getBackgroundHex;
      if (typeof options.onRestore === 'function') state.onRestore = options.onRestore;
    }

    if (state.suppressed) {
      beginMinimizeBacking(state);
    }
    return true;
  }

  let host;
  function popoverHost() {
    host ??= require('./macosPopover').createPopoverHost({
      objcGetClass, selector, optionalObjcFunc, sendPtr, sendPtrStr, sendPtrRect, sendVoid, sendVoidPtr,
      sendVoidInt64, sendVoidBool, sendVoidRect, sendBool, contentBounds, getObserverBridge, pointerKey,
      beginMenuMotion, beginPopoverMotion,
      glassPopoverClass: () => {
        const workspace = sendPtr(objcGetClass('NSWorkspace'), selector('sharedWorkspace'));
        if (!liquidGlassClass || sendBool(workspace, selector('accessibilityDisplayShouldReduceTransparency'))
          || sendBool(workspace, selector('accessibilityDisplayShouldIncreaseContrast')) || !loadMenuKit()) return 0;
        return objcGetClass('JiranGlassPopover');
      }
    });
    return host;
  }
  let presentRange;
  let presentFilter;
  return {
    beginMenuMotion,
    showRange(win, request) {
      presentRange ??= require('./macosRange').createRangePresenter({
        present: popoverHost(), koffi, objcGetClass, selector, optionalObjcFunc, sendPtr, sendPtrRect, sendVoidPtr,
        sendVoidInt64, sendVoidBool, sendDouble, sendBool, pointerKey
      });
      return presentRange(win, nativeHandleValue(win), request);
    },
    showFilter(win, request, onSelection) {
      presentFilter ??= require('./macosFilter').createFilterPresenter({
        present: popoverHost(), selector, objcGetClass, sendPtr, sendPtrRect, sendPtrTriple,
        sendVoid, sendVoidPtr, sendVoidInt64, sendVoidBool, sendUint64
      });
      return presentFilter(win, nativeHandleValue(win), request, onSelection);
    },
    syncRefreshAccessory,
    syncToolbarControl,
    apply(nativeView, style, options = {}) {
      if (style === modeApi.MACOS_GLASS_LIQUID) return applyGlass(nativeView, options);
      const nativeWindow = nativeView && sendPtr(nativeView, selWindow);
      if (nativeWindow) removeGlassByKey(pointerKey(nativeWindow));
      return true;
    },
    clear(nativeView) {
      if (!nativeView) return false;
      const nativeWindow = sendPtr(nativeView, selWindow);
      return nativeWindow ? removeGlassByKey(pointerKey(nativeWindow)) : false;
    },
    syncMinimizeBacking(nativeView, options = {}) {
      return syncMinimizeBacking(nativeView, options);
    },
    restoreMinimizeBacking(nativeView) {
      if (!nativeView) return false;
      const nativeWindow = sendPtr(nativeView, selWindow);
      const state = nativeWindow ? minimizeStates.get(pointerKey(nativeWindow)) : null;
      return state ? endMinimizeBacking(state, { invokeCallback: true }) : false;
    },
    clearMinimizeBacking(nativeView) {
      if (!nativeView) return false;
      const nativeWindow = sendPtr(nativeView, selWindow);
      return nativeWindow ? removeMinimizeByKey(pointerKey(nativeWindow), { windowDestroyed: false }) : false;
    },
    windowKeyFor(nativeView) {
      if (!nativeView) return null;
      const nativeWindow = sendPtr(nativeView, selWindow);
      return nativeWindow ? pointerKey(nativeWindow) : null;
    },
    clearByKey(key, options = {}) {
      const removedGlass = removeGlassByKey(key);
      const removedMinimize = removeMinimizeByKey(key, options);
      return removedGlass || removedMinimize;
    },
    supported: Boolean(liquidGlassClass)
  };
}

function loadMacosGlassApi() {
  if (macosGlassApi !== null) return macosGlassApi;
  if (process.platform !== 'darwin') {
    macosGlassApi = false;
    return macosGlassApi;
  }
  try {
    macosGlassApi = createMacosGlassApi(require('koffi'));
  } catch (_) {
    macosGlassApi = false;
  }
  return macosGlassApi;
}

const trackedWindowCleanups = new WeakMap();

function clearTrackedWindow(win) {
  const entry = trackedWindowCleanups.get(win);
  if (!entry?.key || typeof entry.api?.clearByKey !== 'function') return false;
  const pendingKey = entry.key;
  const pendingApi = entry.api;
  entry.key = null;
  entry.hasGlass = false;
  entry.hasMinimize = false;
  try {
    return pendingApi.clearByKey(pendingKey, { windowDestroyed: true }) === true;
  } catch (_) {
    return false;
  }
}

function registerWindowCleanup(win, api, key, kind = 'glass') {
  if (!win || !api || !key || typeof api.clearByKey !== 'function') return;
  let entry = trackedWindowCleanups.get(win);
  if (!entry) {
    entry = { api, key, hasGlass: false, hasMinimize: false, cleanupInstalled: false };
    trackedWindowCleanups.set(win, entry);
  } else {
    entry.api = api;
    entry.key = key;
  }
  if (kind === 'minimize') entry.hasMinimize = true;
  else entry.hasGlass = true;
  if (!entry.cleanupInstalled && typeof win.once === 'function') {
    entry.cleanupInstalled = true;
    win.once('closed', () => {
      clearTrackedWindow(win);
      trackedWindowCleanups.delete(win);
    });
  }
}

function clearTrackedCleanupKind(win, kind) {
  const entry = trackedWindowCleanups.get(win);
  if (!entry) return;
  if (kind === 'minimize') entry.hasMinimize = false;
  else entry.hasGlass = false;
  if (!entry.hasGlass && !entry.hasMinimize) entry.key = null;
}

function applyMacosGlass(win, style, options = {}) {
  if ((options.platform || process.platform) !== 'darwin') return false;
  if (!win || win.isDestroyed?.()) return false;
  const api = options.api || loadMacosGlassApi();
  if (!api) return false;
  try {
    const normalizedStyle = modeApi.normalizeMacosGlassStyle(style);
    const nativeView = nativeHandleValue(win);
    const ok = api.apply(nativeView, normalizedStyle, {
      sidebar: options.sidebar,
      zoomFactor: options.zoomFactor
    }) === true;
    if (ok && normalizedStyle === modeApi.MACOS_GLASS_LIQUID) {
      const key = typeof api.windowKeyFor === 'function' ? api.windowKeyFor(nativeView) : null;
      if (key) registerWindowCleanup(win, api, key, 'glass');
    } else if (ok) {
      clearTrackedCleanupKind(win, 'glass');
    }
    return ok;
  } catch (_) {
    return false;
  }
}

function syncMacosRefreshButton(win, options) {
  try {
    return loadMacosGlassApi()?.syncRefreshAccessory(nativeHandleValue(win), options) === true;
  } catch (_) {
    return false;
  }
}

const switchSlots = ['compare', 'login', 'hidden', 'tray', 'insecure'];
const segmentValues = {
  columns: ['compact', 'full'],
  periods: ['today', 'yesterday', 'week', 'month', 'allTime', 'custom'],
  usage: ['tools', 'models', 'projects', 'sessions'],
  activity: ['all', 'year'],
  heatmap: ['tokens', 'cost'],
  sync: ['local', 'client']
};
const popupSlots = [
  'device', 'provider', 'usagesort', 'modelsort', 'trenddevice', 'trendrange', 'trendmetric', 'trendstack',
  'language', 'theme', 'currency', 'surface', 'motion', 'channel'
];
const toolbarSlots = [...Object.keys(segmentValues), ...switchSlots, ...popupSlots, 'calendar', 'filter', 'comparebar'];

function validateToolbarSlot(slot, layout) {
  if (!toolbarSlots.includes(slot) || !layout || ![layout.x, layout.y, layout.width, layout.height].every(Number.isFinite)
    || layout.height <= 0 || layout.width <= 0
    || typeof layout.label !== 'string' || !layout.label || layout.label.length > 512) return null;
  if (slot === 'comparebar') {
    const { models, start, clear, remove } = layout;
    const valid = text => typeof text === 'string' && text.length > 0 && text.length <= 512;
    return layout.height <= 64 && layout.items === undefined && Array.isArray(models) && models.length <= 4
      && Array.from(models).every(valid) && new Set(models).size === models.length && valid(start)
      && (models.length ? valid(clear) && valid(remove) : clear === '' && remove === '') ? layout : null;
  }
  if (layout.height > 46) return null;
  if (switchSlots.includes(slot)) {
    return layout.items === undefined && typeof layout.checked === 'boolean' && layout.width <= 64
      && (layout.disabled === undefined || (slot === 'compare' && typeof layout.disabled === 'boolean')) ? layout : null;
  }
  const allowed = segmentValues[slot];
  if (popupSlots.includes(slot)) {
    const { items } = layout;
    return Array.isArray(items) && items.length > 0 && items.length <= 512
      && items.every(item => typeof item?.value === 'string' && item.value.length <= 512
        && typeof item.title === 'string' && item.title.length <= 512)
      && items.some(item => item.value === layout.selected) ? layout : null;
  }
  if (!allowed) return layout.items === undefined ? layout : null;
  const { items } = layout;
  return Array.isArray(items) && items.length > 0 && items.length <= allowed.length
    && items.every(item => allowed.includes(item?.value) && typeof item.title === 'string' && item.title.length <= 80)
    && items.some(item => item.value === layout.selected) ? layout : null;
}

// A single layout message updates the complete chrome. Missing slots detach
// their native views so a previous page can never intercept the next click.
function syncMacosToolbar(win, layouts, onSelect, onTracking) {
  const api = loadMacosGlassApi();
  if (!api) return [];
  const handle = nativeHandleValue(win);
  const zoom = win.webContents.getZoomFactor();
  return toolbarSlots.filter(slot => {
    try {
      return api.syncToolbarControl(handle, slot, validateToolbarSlot(slot, layouts?.[slot]), zoom,
        value => onSelect(slot, value), onTracking);
    } catch (_) {
      try { api.syncToolbarControl(handle, slot, null, zoom, onSelect); } catch (_) {}
      return false;
    }
  });
}

function clearMacosGlass(win, options = {}) {
  if ((options.platform || process.platform) !== 'darwin') return false;
  if (!win) return false;
  if (win.isDestroyed?.()) return clearTrackedWindow(win);
  const api = options.api || loadMacosGlassApi();
  if (!api) return false;
  try {
    const nativeView = nativeHandleValue(win);
    const cleared = api.clear(nativeView) === true;
    clearTrackedCleanupKind(win, 'glass');
    if (options.keepMinimizeBacking !== true && typeof api.clearMinimizeBacking === 'function') {
      api.clearMinimizeBacking(nativeView);
      clearTrackedCleanupKind(win, 'minimize');
    }
    return cleared;
  } catch (_) {
    return clearTrackedWindow(win);
  }
}

function syncMacosMinimizeBacking(win, options = {}) {
  if ((options.platform || process.platform) !== 'darwin') return false;
  if (!win || win.isDestroyed?.()) return false;
  const api = options.api || loadMacosGlassApi();
  if (!api || typeof api.syncMinimizeBacking !== 'function') return false;
  try {
    const nativeView = nativeHandleValue(win);
    const ok = api.syncMinimizeBacking(nativeView, {
      fullScreen: options.fullScreen ?? Boolean(win.isFullScreen?.()),
      getBackgroundHex: options.getBackgroundHex,
      onRestore: options.onRestore
    }) === true;
    if (ok) {
      const key = typeof api.windowKeyFor === 'function' ? api.windowKeyFor(nativeView) : null;
      if (key) registerWindowCleanup(win, api, key, 'minimize');
    }
    return ok;
  } catch (_) {
    return false;
  }
}

function restoreMacosMinimizeBacking(win, options = {}) {
  if ((options.platform || process.platform) !== 'darwin') return false;
  if (!win || win.isDestroyed?.()) return false;
  const api = options.api || loadMacosGlassApi();
  if (!api || typeof api.restoreMinimizeBacking !== 'function') return false;
  try {
    return api.restoreMinimizeBacking(nativeHandleValue(win)) === true;
  } catch (_) {
    return false;
  }
}

function clearMacosMinimizeBacking(win, options = {}) {
  if ((options.platform || process.platform) !== 'darwin') return false;
  if (!win) return false;
  if (win.isDestroyed?.()) return clearTrackedWindow(win);
  const api = options.api || loadMacosGlassApi();
  if (!api || typeof api.clearMinimizeBacking !== 'function') return false;
  try {
    const cleared = api.clearMinimizeBacking(nativeHandleValue(win)) === true;
    clearTrackedCleanupKind(win, 'minimize');
    return cleared;
  } catch (_) {
    return clearTrackedWindow(win);
  }
}

function macosLiquidGlassSupported(options = {}) {
  const api = options.api || loadMacosGlassApi();
  return Boolean(api?.supported);
}

module.exports = {
  createMacosGlassApi,
  loadMacosGlassApi,
  applyMacosGlass,
  syncMacosRefreshButton,
  syncMacosToolbar,
  validateToolbarSlot,
  clearMacosGlass,
  syncMacosMinimizeBacking,
  restoreMacosMinimizeBacking,
  clearMacosMinimizeBacking,
  macosLiquidGlassSupported
};
