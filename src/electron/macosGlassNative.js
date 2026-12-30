'use strict';

// Electron exposes the native NSView handle on macOS, but not AppKit's
// NSGlassEffectView. Use the Objective-C runtime through the already bundled
// koffi dependency. The bridge is deliberately lazy and best-effort: older
// macOS versions simply fall back to the Classic desktop theme.

const modeApi = require('./macosGlassMode');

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
  const { NSRect } = getRectStructTypes(koffi);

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
  const sendBoolRect = objc.func('objc_msgSend', 'bool', ['uintptr_t', 'uintptr_t', NSRect]);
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
  const selFirstResponder = selector('firstResponder');
  const selMakeFirstResponder = selector('makeFirstResponder:');
  const selSuperview = selector('superview');
  const selBounds = selector('bounds');
  const selIsFlipped = selector('isFlipped');
  const selBackingScaleFactor = selector('backingScaleFactor');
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
  const selRespondsToSelector = selector('respondsToSelector:');

  const selRelease = selector('release');
  const selInit = selector('init');
  const selSubviews = selector('subviews');
  const selCount = selector('count');
  const selObjectAtIndex = selector('objectAtIndex:');
  const selIsKindOfClass = selector('isKindOfClass:');
  const selIsHidden = selector('isHidden');
  const selSetHidden = selector('setHidden:');
  const selSetNeedsDisplay = selector('setNeedsDisplay:');
  const selSetNeedsLayout = selector('setNeedsLayout:');
  const selLayoutSubtreeIfNeeded = selector('layoutSubtreeIfNeeded');
  const selInvalidateShadow = selector('invalidateShadow');
  const selSetAppearance = selector('setAppearance:');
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
  const toolbarControls = new Map();
  const minimizeStates = new Map();
  const liquidGlassClass = objcGetClass('NSGlassEffectView');
  const nsViewClass = objcGetClass('NSView');
  const nsColorClass = objcGetClass('NSColor');
  const nsStringClass = objcGetClass('NSString');
  const nsObjectClass = objcGetClass('NSObject');
  const notificationCenterClass = objcGetClass('NSNotificationCenter');
  const caTransactionClass = objcGetClass('CATransaction');
  const NS_WINDOW_BELOW = -1;
  const NS_VIEW_MIN_X_MARGIN = 1n;
  const NS_VIEW_WIDTH_SIZABLE = 1n << 1n;
  const NS_VIEW_MIN_Y_MARGIN = 1n << 3n;
  const NS_VIEW_HEIGHT_SIZABLE = 1n << 4n;
  const NS_VIEW_MAX_Y_MARGIN = 1n << 5n;
  const pinWindowControls = modeApi.macosLiquidGlassGeneration({
    platform: process.platform, osRelease: require('node:os').release()
  }) === '27';
  // AppKit NSGlassEffectViewStyleRegular = 0 (1 is the thinner Clear style).
  const NS_GLASS_EFFECT_STYLE_REGULAR = 0;
  const BACKDROP_MODE_BY_CODE = Object.freeze({
    1: 'split-view',
    3: 'regular-fallback'
  });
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

  // Removing the edge-to-edge split controller makes AppKit lay out the
  // standard window buttons at its default inset on the next run loop.
  // Keep the host in its window until actual teardown.
  function hideSplitSidebar(nativeView) {
    const win = nativeView && sendPtr(nativeView, selWindow);
    if (!win) return false;
    const key = pointerKey(win);
    const entry = glassViews.get(key);
    if (entry?.mode !== 'split-view' || entry.floating) return false;
    if (!entry.collapsed) {
      sendVoidBool(entry.view, selSetHidden, true);
      // Restoring a minimized window must not reveal a collapsed sidebar.
      forgetSuppressedView(key, entry.view);
      entry.collapsed = true;
    }
    return true;
  }

  function removeGlassByKey(key, keepToolbar = false) {
    if (!key) return false;
    if (!keepToolbar) {
      for (const slot of toolbarSlots) removeToolbarControl(key, slot);
    }
    const entry = glassViews.get(key);
    const glassView = entry?.view;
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

  function ensureWindowTransparentBacking(nativeWindow, contentView = 0) {
    if (responds(nativeWindow, selSetOpaque)) {
      sendVoidBool(nativeWindow, selSetOpaque, false);
    }
    const clearColor = nsColorClass && selClearColor ? sendPtr(nsColorClass, selClearColor) : 0;
    if (clearColor && responds(nativeWindow, selSetBackgroundColor)) {
      sendVoidPtr(nativeWindow, selSetBackgroundColor, clearColor);
    }
    const targetContent = contentView || sendPtr(nativeWindow, selContentView);
    const contentLayer = targetContent && responds(targetContent, selLayer) ? sendPtr(targetContent, selLayer) : 0;
    const clearCgColor = clearColor && responds(clearColor, selCGColor) ? sendPtr(clearColor, selCGColor) : 0;
    if (contentLayer && clearCgColor && responds(contentLayer, selSetBackgroundColor)) {
      sendVoidPtr(contentLayer, selSetBackgroundColor, clearCgColor);
    }
  }

  function syncGlassViewHierarchy(nativeWindow, contentView, glassView, { invalidateShadow = false } = {}) {
    if (responds(glassView, selSetAppearance)) {
      // Inherit the live window/application effectiveAppearance instead of
      // holding onto a stale startup appearance snapshot.
      sendVoidPtr(glassView, selSetAppearance, 0);
    }
    if (responds(glassView, selSetNeedsLayout)) {
      sendVoidBool(glassView, selSetNeedsLayout, true);
    }
    if (responds(glassView, selLayoutSubtreeIfNeeded)) {
      sendVoid(glassView, selLayoutSubtreeIfNeeded);
    }
    if (contentView && responds(contentView, selSetNeedsLayout)) {
      sendVoidBool(contentView, selSetNeedsLayout, true);
    }
    if (responds(glassView, selSetNeedsDisplay)) {
      sendVoidBool(glassView, selSetNeedsDisplay, true);
    }
    if (invalidateShadow && responds(nativeWindow, selInvalidateShadow)) {
      sendVoid(nativeWindow, selInvalidateShadow);
    }
  }

  function applyGlass(nativeView, { sidebar, zoomFactor = 1, generation } = {}) {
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
    const cornerRadius = Math.min(radius * zoomFactor, frameWidth / 2, frameHeight / 2);
    const floating = generation ? generation === '26' : radius > 0;
    const key = pointerKey(nativeWindow);
    let entry = glassViews.get(key);
    if (entry?.view && responds(entry.view, selSuperview) && sendPtr(entry.view, selSuperview) !== contentView) {
      removeGlassByKey(key, true);
      entry = null;
    }
    loadMenuKit();
    const backdropClass = objcGetClass('JiranSidebarBackdrop');
    if (backdropClass && nsStringClass && (!entry || entry.kind === 'backdrop')) {
      let backdropView = entry?.view || 0;
      const createdNow = !backdropView;
      if (!backdropView) {
        ensureWindowTransparentBacking(nativeWindow, contentView);
        backdropView = sendPtr(backdropClass, selAlloc);
        backdropView = backdropView && sendPtrRect(backdropView, selInitWithFrame, bounds);
        if (backdropView) {
          sendVoidUint64(backdropView, selSetAutoresizingMask, NS_VIEW_WIDTH_SIZABLE | NS_VIEW_HEIGHT_SIZABLE);
          sendVoidPtrInt64Ptr(contentView, selAddSubviewPositionedRelativeTo, backdropView, NS_WINDOW_BELOW, 0);
          entry = { view: backdropView, kind: 'backdrop', floating, mode: 'regular-fallback' };
          glassViews.set(key, entry);
          const minimizeState = minimizeStates.get(key);
          if (minimizeState?.suppressed) hideViewsForMinimize(minimizeState, [backdropView]);
        }
      }
      if (backdropView) {
        sendVoidRect(backdropView, selSetFrame, bounds);
        const payload = JSON.stringify({
          x: frame.origin.x,
          y: frame.origin.y,
          width: frame.size.width,
          height: frame.size.height,
          radius: cornerRadius,
          floating
        });
        const nsPayload = sendPtrStr(nsStringClass, selStringWithUTF8String, payload);
        if (nsPayload && sendBoolPtr(backdropView, selector('jiranSyncSidebar:'), nsPayload)) {
          const modeCode = Number(sendUint64(backdropView, selector('jiranBackdropMode')));
          entry.floating = floating;
          entry.mode = BACKDROP_MODE_BY_CODE[modeCode] || 'regular-fallback';
          if (entry.collapsed) {
            const state = minimizeStates.get(key);
            if (state?.suppressed) state.hiddenViews.push(backdropView);
            else sendVoidBool(backdropView, selSetHidden, false);
            entry.collapsed = false;
          }
          if (createdNow) {
            syncGlassViewHierarchy(nativeWindow, contentView, backdropView, { invalidateShadow: true });
          }
          return true;
        }
        if (createdNow || entry?.kind === 'backdrop') {
          removeGlassByKey(key, true);
          entry = null;
        }
      }
    }

    if (entry && entry.kind !== 'glass') {
      removeGlassByKey(key, true);
      entry = null;
    }
    let glassView = entry?.view || 0;
    let createdGlass = false;
    if (!glassView) {
      ensureWindowTransparentBacking(nativeWindow, contentView);
      glassView = sendPtr(liquidGlassClass, selAlloc);
      glassView = glassView && sendPtrRect(glassView, selInitWithFrame, frame);
      if (!glassView) return false;
      createdGlass = true;
      sendVoidUint64(glassView, selSetAutoresizingMask, NS_VIEW_HEIGHT_SIZABLE);
      if (responds(glassView, selSetStyle)) sendVoidInt64(glassView, selSetStyle, NS_GLASS_EFFECT_STYLE_REGULAR);
      if (responds(glassView, selSetCornerRadius)) sendVoidDouble(glassView, selSetCornerRadius, cornerRadius);
      entry = { view: glassView, kind: 'glass', mode: 'regular-fallback' };
      glassViews.set(key, entry);
      // Electron's native handle on macOS is BridgedContentView (= contentView),
      // so pass nil (0) for relativeTo to insert below all contentView subviews.
      // Leave NSGlassEffectView's private backing layer untouched (do not force
      // wantsLayer / layer.cornerCurve directly) so AppKit owns backdrop lensing.
      sendVoidPtrInt64Ptr(contentView, selAddSubviewPositionedRelativeTo, glassView, NS_WINDOW_BELOW, 0);
      const minimizeState = minimizeStates.get(key);
      if (minimizeState?.suppressed) hideViewsForMinimize(minimizeState, [glassView]);
    }

    sendVoidRect(glassView, selSetFrame, frame);
    if (responds(glassView, selSetCornerRadius)) {
      sendVoidDouble(glassView, selSetCornerRadius, cornerRadius);
    }
    if (createdGlass) {
      syncGlassViewHierarchy(nativeWindow, contentView, glassView, { invalidateShadow: true });
    } else if (responds(glassView, selSetNeedsDisplay)) {
      sendVoidBool(glassView, selSetNeedsDisplay, true);
    }
    return true;
  }

  function refreshNativeControlAppearance(targetView) {
    if (!targetView) return;
    if (responds(targetView, selSetAppearance)) {
      sendVoidPtr(targetView, selSetAppearance, 0);
    }
    if (responds(targetView, selSetNeedsLayout)) sendVoidBool(targetView, selSetNeedsLayout, true);
    if (responds(targetView, selLayoutSubtreeIfNeeded)) sendVoid(targetView, selLayoutSubtreeIfNeeded);
    if (responds(targetView, selSetNeedsDisplay)) sendVoidBool(targetView, selSetNeedsDisplay, true);
  }

  function refreshGlass(nativeView) {
    if (!nativeView || !liquidGlassClass) return false;
    const nativeWindow = sendPtr(nativeView, selWindow);
    if (!nativeWindow) return false;
    const contentView = sendPtr(nativeWindow, selContentView);
    const key = pointerKey(nativeWindow);
    const entry = glassViews.get(key);
    const glassView = entry?.view;
    let refreshedAny = false;
    if (glassView && !entry.collapsed) {
      ensureWindowTransparentBacking(nativeWindow, contentView);
      if (entry.kind === 'backdrop' && responds(glassView, selector('jiranRefreshBackdrop'))) {
        sendVoid(glassView, selector('jiranRefreshBackdrop'));
        const modeCode = Number(sendUint64(glassView, selector('jiranBackdropMode')));
        entry.mode = BACKDROP_MODE_BY_CODE[modeCode] || entry.mode;
      } else {
        if (responds(glassView, selSetStyle)) {
          sendVoidInt64(glassView, selSetStyle, NS_GLASS_EFFECT_STYLE_REGULAR);
        }
      }
      syncGlassViewHierarchy(nativeWindow, contentView, glassView, { invalidateShadow: true });
      refreshedAny = true;
    }
    for (const slot of toolbarSlots) {
      const controlEntry = toolbarControls.get(key + ':' + slot);
      if (!controlEntry) continue;
      if (controlEntry.view) {
        refreshNativeControlAppearance(controlEntry.view);
        refreshedAny = true;
      }
      if (controlEntry.control && controlEntry.control !== controlEntry.view) {
        refreshNativeControlAppearance(controlEntry.control);
        refreshedAny = true;
      }
    }
    return refreshedAny;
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

  function applySolidBackingAppearance(backingView, frame, hexColor, fullScreen, cornerRadius = DEFAULT_WINDOW_CORNER_RADIUS) {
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
      const radius = fullScreen ? 0 : (Number.isFinite(cornerRadius) && cornerRadius >= 0 ? cornerRadius : DEFAULT_WINDOW_CORNER_RADIUS);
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

    pushIfEffectView(glassViews.get(key)?.view);
    for (const slot of toolbarSlots) {
      const entry = toolbarControls.get(key + ':' + slot);
      if (entry && !entry.detached) pushIfEffectView(entry.view);
    }

    if (liquidGlassClass && responds(contentView, selSubviews)) {
      const subviews = sendPtr(contentView, selSubviews);
      if (subviews) {
        const count = Number(sendUint64(subviews, selCount));
        for (let index = 0; index < count; index += 1) {
          const child = sendPtrUint64(subviews, selObjectAtIndex, BigInt(index));
          if (!child || child === excludeView) continue;
          const isLiquidGlass = Boolean(
            responds(child, selIsKindOfClass) && sendBoolPtr(child, selIsKindOfClass, liquidGlassClass)
          );
          if (isLiquidGlass) pushIfEffectView(child);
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
  let menuKit;
  let updateAccessibility;
  const accessibilityEntries = new Map();
  function syncToolbarAccessibility(nativeView, slots) {
    const key = pointerKey(sendPtr(nativeView, selWindow));
    const entries = slots.map(slot => toolbarControls.get(key + ':' + slot)).filter(entry => entry && !entry.detached);
    const last = accessibilityEntries.get(key) || [];
    if (last.length === entries.length && entries.every((item, i) => item === last[i] && !item.accessibilityDirty)) return;
    try {
      updateAccessibility ??= loadMenuKit()?.func('void JiranUpdateToolbarAccessibility(uintptr_t, const uintptr_t *, size_t)');
      if (!updateAccessibility) return;
      const controls = BigUint64Array.from(entries, entry => BigInt(entry.control));
      updateAccessibility(nativeView, controls.length ? controls : null, controls.length);
      for (const entry of entries) entry.accessibilityDirty = false;
      if (entries.length) accessibilityEntries.set(key, entries);
      else accessibilityEntries.delete(key);
    } catch (_) { /* A previously built native helper may lack the entry point. */ }
  }
  function loadMenuKit() {
    if (menuKit !== undefined) return menuKit;
    const path = require('node:path');
    try {
      const dir = require('electron').app.isPackaged
        ? path.resolve(process.resourcesPath, '../Frameworks')
        : path.resolve(__dirname, '../../build/native');
      menuKit = koffi.load(path.join(dir, 'JiranMenu.dylib'));
    } catch (_) { menuKit = null; }
    return menuKit;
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

  function setAlignedFrame(view, frame) {
    loadMenuKit();
    if (responds(view, selector('jiranSetAlignmentFrame:'))) {
      sendVoidRect(view, selector('jiranSetAlignmentFrame:'), frame);
    } else {
      sendVoidRect(view, selSetFrame, frame);
    }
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
    sendVoidPtr(glass, selector('setContentView:'), control);
    sendVoidPtrInt64Ptr(content, selAddSubviewPositionedRelativeTo, glass, 1, 0);
    return { view: glass, control, items, label };
  }

  function createCompareBar(content, frame, bridge, payload, label) {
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
    return entry;
  }

  function createSwitch(content, frame, bridge, label, controlSize) {
    const control = sendPtrRect(sendPtr(objcGetClass('NSSwitch'), selAlloc), selInitWithFrame, frame);
    if (!control) return null;
    sendVoidPtr(control, selector('setAccessibilityLabel:'), sendPtrStr(nsStringClass, selStringWithUTF8String, label));
    sendVoidPtr(control, selector('setTarget:'), bridge.target);
    sendVoidPtr(control, selector('setAction:'), selector('jiranAction:'));
    sendVoidInt64(control, selector('setControlSize:'), controlSize);
    sendVoidPtrInt64Ptr(content, selAddSubviewPositionedRelativeTo, control, 1, 0);
    return { view: control, control, items: [], label, controlSize };
  }

  function centeredGlassFrame(frame, height) {
    return {
      origin: { x: frame.origin.x, y: frame.origin.y + (frame.size.height - height) / 2 },
      size: { width: frame.size.width, height }
    };
  }

  function createSegmentGroup(content, frame, bridge, items, label, slot, controlSize) {
    const nsSegmentedClass = objcGetClass('NSSegmentedControl');
    const segmentClass = (loadMenuKit() && objcGetClass('JiranSegments')) || nsSegmentedClass;
    const control = sendPtr(sendPtr(segmentClass, selAlloc), selInit);
    if (!control) return null;
    sendVoidInt64(control, selector('setSegmentCount:'), items.length);
    sendVoidInt64(control, selector('setTrackingMode:'), 0); // NSSegmentSwitchTrackingSelectOne
    sendVoidBool(control, selector('setContinuous:'), false);
    if (responds(control, selector('setBorderShape:'))) sendVoidInt64(control, selector('setBorderShape:'), 1);
    // Each group switches the visible report, chart,
    // table or settings pane. Automatic draws an accented value picker
    // with separators even inside Regular glass. Let AppKit move its lens.
    if (responds(control, selector('setRole:'))) {
      sendVoidInt64(control, selector('setRole:'), 1); // NSSegmentedControlRoleTabs
    }
    // Fit the entire local slot. Insetting a second bezel doubles the rim.
    const slotFrame = { origin: { x: 0, y: 0 }, size: frame.size };
    const size = frame.size.height >= 28 && frame.size.height < 30 ? 3 : controlSize;
    sendVoidInt64(control, selector('setControlSize:'), size);
    sendVoidPtr(control, selector('setAccessibilityLabel:'), sendPtrStr(nsStringClass, selStringWithUTF8String, label));
    items.forEach(({ title }, index) => {
      sendVoidPtrInt64(control, selector('setLabel:forSegment:'), sendPtrStr(nsStringClass, selStringWithUTF8String, title), index);
    });
    sendVoidPtr(control, selector('setTarget:'), bridge.target);
    sendVoidPtr(control, selector('setAction:'), selector('jiranAction:'));
    const fit = selector('jiranFitGlassSlot:');
    if (responds(control, fit)) {
      if (!sendBoolRect(control, fit, slotFrame)) {
        sendVoid(control, selRelease);
        return createPopupPicker(content, frame, bridge, items, label, controlSize);
      }
    } else setAlignedFrame(control, slotFrame);
    const measured = contentBounds(control).size.height;
    const glassHeight = measured > 0 ? Math.min(measured, frame.size.height) : frame.size.height;
    const entry = attachGlassControl(content, centeredGlassFrame(frame, glassHeight), control, items, label);
    sendVoid(control, selRelease);
    if (!entry) return null;
    sendVoidDouble(entry.view, selSetCornerRadius, glassHeight / 2);
    return { ...entry, controlSize, glassHeight };
  }

  function createPopupPicker(content, frame, bridge, items, label, controlSize) {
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
    // Keep the native Liquid Glass capsule bezel, title, and arrows in one coordinate space.
    sendVoidBool(control, selector('setBordered:'), true);
    if (responds(control, selector('setBorderShape:'))) {
      sendVoidInt64(control, selector('setBezelStyle:'), 16); // NSBezelStyleGlass
      sendVoidInt64(control, selector('setBorderShape:'), 1); // NSControlBorderShapeCapsule
    }
    sendVoidInt64(control, selector('setControlSize:'), controlSize);
    sendVoidPtr(control, selector('setAccessibilityLabel:'), sendPtrStr(nsStringClass, selStringWithUTF8String, label));
    sendVoidInt64(sendPtr(control, selector('cell')), selector('setLineBreakMode:'), 4);
    setAlignedFrame(control, frame);
    sendPtr(control, selector('retain'));
    sendVoidPtrInt64Ptr(content, selAddSubviewPositionedRelativeTo, control, 1, 0);
    return { view: control, control, menu, items, label, controlSize };
  }

  function createToolbarButton(content, frame, bridge, slot, label, active, controlSize) {
    const symbols = {
      navigation: 'sidebar.left',
      modelback: 'chevron.backward',
      sessionback: 'chevron.backward',
      calendar: 'calendar',
      refresh: 'arrow.clockwise',
      filter: active ? 'line.3.horizontal.decrease.circle.fill' : 'line.3.horizontal.decrease'
    };
    const symbolName = symbols[slot];
    if (!symbolName) return null;
    const symbol = sendPtrStr(nsStringClass, selStringWithUTF8String, symbolName);
    const image = sendPtrPair(objcGetClass('NSImage'), selector('imageWithSystemSymbolName:accessibilityDescription:'), symbol, 0);
    if (!image) return null;
    const control = sendPtrTriple(objcGetClass('NSButton'), selector('buttonWithImage:target:action:'),
      image, bridge.target, selector('jiranAction:'));
    if (!control || !responds(control, selector('setBorderShape:'))) return null;
    const circular = slot !== 'filter';
    const title = sendPtrStr(nsStringClass, selStringWithUTF8String, label);
    sendVoidInt64(control, selector('setBezelStyle:'), 16); // NSBezelStyleGlass
    sendVoidInt64(control, selector('setBorderShape:'), circular ? 3 : 1);
    sendVoidInt64(control, selector('setControlSize:'), controlSize);
    if (!circular) {
      sendVoidInt64(control, selector('setImagePosition:'), 7);
      sendVoidPtr(control, selector('setTitle:'), title);
      sendVoidInt64(sendPtr(control, selector('cell')), selector('setLineBreakMode:'), 4);
    }
    sendVoidPtr(control, selector('setAccessibilityLabel:'), title);
    sendVoidPtr(control, selector('setToolTip:'), title);
    setAlignedFrame(control, frame);
    sendPtr(control, selector('retain'));
    sendVoidPtrInt64Ptr(content, selAddSubviewPositionedRelativeTo, control, 1, 0);
    return { view: control, control, items: [], label, active, controlSize };
  }

  // Take a fresh geometry snapshot per batch. A view can change screens,
  // backing scale or orientation between batches (including fullscreen).
  function toolbarGeometry(nativeView) {
    const win = sendPtr(nativeView, selWindow);
    if (!win) return null;
    const content = sendPtr(win, selContentView);
    const bounds = contentBounds(content);
    const flipped = sendBool(content, selIsFlipped);
    const scale = Number(sendDouble(win, selBackingScaleFactor)) || 1;
    return { win, key: pointerKey(win), content, bounds, flipped, scale };
  }

  function toolbarFrame({ bounds, flipped, scale }, layout, zoom) {
    const left = Math.round(layout.x * zoom * scale) / scale;
    const top = Math.round(layout.y * zoom * scale) / scale;
    const width = Math.round(layout.width * zoom);
    const height = Math.round(layout.height * zoom);
    if (left < 0 || top < 0 || width <= 0 || height <= 0
      || left + width > bounds.size.width || top + height > bounds.size.height) return null;
    return {
      origin: {
        x: bounds.origin.x + left,
        y: bounds.origin.y + (flipped ? top : bounds.size.height - top - height)
      },
      size: { width, height }
    };
  }

  function placeToolbarControl(entry, slot, frame) {
    if (entry.glassHeight) {
      sendVoidRect(entry.view, selSetFrame, centeredGlassFrame(frame, entry.glassHeight));
    } else if (switchSlots.includes(slot) || slot === 'comparebar') {
      sendVoidRect(entry.view, selSetFrame, frame);
    } else {
      setAlignedFrame(entry.view, frame);
    }
  }

  // AppKit moves pinned views synchronously during live resize. A cached
  // origin alone can no longer tell us if the view is in the requested slot.
  function toolbarPosition(entry, { bounds }, { origin }) {
    const position = origin.x + '/' + origin.y;
    return entry.pinned ? position + '/' + bounds.size.width + '/' + bounds.size.height : position;
  }

  // Positions never create or reveal a view, change its action, or write a
  // selection back during AppKit tracking. Validate the entire batch first.
  function moveToolbarControls(nativeView, positions, zoom) {
    const geometry = toolbarGeometry(nativeView);
    if (!geometry || !positions || typeof positions !== 'object' || Array.isArray(positions)) return false;
    const moves = [];
    for (const [slot, rect] of Object.entries(positions)) {
      if (!toolbarSlots.includes(slot) || !rect
        || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) return false;
      const entry = toolbarControls.get(geometry.key + ':' + slot);
      const frame = toolbarFrame(geometry, rect, zoom);
      if (!entry || entry.detached || !frame || entry.slotSize !== frame.size.width + '/' + frame.size.height) return false;
      moves.push({ entry, slot, frame });
    }
    for (const { entry, slot, frame } of moves) {
      const position = toolbarPosition(entry, geometry, frame);
      if (entry.position === position) continue;
      placeToolbarControl(entry, slot, frame);
      entry.position = position;
    }
    return moves.length > 0;
  }

  function syncToolbarControl(nativeView, slot, layout, zoom, onSelect, onTracking, retainDetached = false, geometry = toolbarGeometry(nativeView)) {
    if (!geometry || !toolbarSlots.includes(slot)) return false;
    const { win, key, content } = geometry;
    const bridge = getObserverBridge();
    // Hide absent slots into a per-window reuse pool during scrolling and
    // page/tab switches so returning views unhide in place without rebuilding
    // AppKit glass layers. Full clears and window close still release all views.
    if (!layout && retainDetached && win) {
      const current = toolbarControls.get(key + ':' + slot);
      if (current && !current.detached) {
        forgetSuppressedView(key, current.view);
        if (responds(win, selFirstResponder) && responds(win, selMakeFirstResponder)) {
          const responder = sendPtr(win, selFirstResponder);
          if (responder && (responder === current.view || responder === current.control)) {
            sendBoolPtr(win, selMakeFirstResponder, 0);
          }
        }
        if (responds(current.view, selSetHidden)) {
          sendVoidBool(current.view, selSetHidden, true);
        } else {
          sendVoid(current.view, selRemoveFromSuperview);
          current.removedFromSuperview = true;
        }
        current.detached = true;
      }
      return false;
    }
    if (!layout || !liquidGlassClass || !win || !bridge) {
      removeToolbarControl(key, slot);
      return false;
    }
    const { items = [], selected, label, interactive, active } = layout;
    const segmented = Object.hasOwn(segmentValues, slot);
    const index = items.length ? items.findIndex(item => item.value === selected) : 0;
    const frame = toolbarFrame(geometry, layout, zoom);
    if (!frame) {
      removeToolbarControl(key, slot);
      return false;
    }
    const { width, height } = frame.size;
    const isSwitch = switchSlots.includes(slot);
    const switchSize = width >= 54 && height >= 24 ? 0 : width >= 44 && height >= 20 ? 1 : 2;
    // Standard macOS 26/27 desktop sizes: Regular (0) for 24–29pt form controls
    // (default 28pt), Large (3) for 30–35pt toolbar chrome (default 32pt),
    // ExtraLarge (4) when zoomed >= 36pt.
    const controlSize = isSwitch ? switchSize : height >= 36 ? 4 : height >= 30 ? 3 : 0;
    if (slot === 'comparebar' && (height < 40 || width < 300 + layout.models.length * 64)
      || isSwitch && (width < 36 || height < 16)
      || index < 0) {
      removeToolbarControl(key, slot);
      return false;
    }
    const id = key + ':' + slot;
    let entry = toolbarControls.get(id);
    const { models, start, clear, remove } = layout;
    const payload = slot === 'comparebar' ? JSON.stringify({
      label, models, start, clear, remove, animate: interactive === true
    }) : undefined;
    // A selection changes the bar's contents, not its glass surface. Update
    // the actions and their snapshot together before returning to AppKit.
    if (slot === 'comparebar' && entry && entry.payload !== payload) {
      const data = sendPtrStr(nsStringClass, selStringWithUTF8String, payload);
      if (!sendBoolPtr(entry.control, selector('configure:'), data)) {
        removeToolbarControl(key, slot);
        return false;
      }
      entry.label = label;
      entry.payload = payload;
      // The comparison host survives when the user adds or removes buttons.
      entry.accessibilityDirty = true;
      entry.stateKey = null;
    }
    // Changing the sidebar action from Show to Hide must not replace the
    // button while AppKit is finishing mouse tracking or holding focus.
    if (slot === 'navigation' && entry && entry.label !== label) {
      const title = sendPtrStr(nsStringClass, selStringWithUTF8String, label);
      sendVoidPtr(entry.control, selector('setAccessibilityLabel:'), title);
      sendVoidPtr(entry.control, selector('setToolTip:'), title);
      const changed = selector('jiranNotifyActionTitleChanged');
      if (!entry.detached && responds(entry.control, changed)) sendVoid(entry.control, changed);
      entry.label = label;
    }
    let createdNow = false;
    if (!entry || entry.payload !== payload || entry.label !== label || entry.active !== active || entry.items.length !== items.length
      || (isSwitch && entry.controlSize !== switchSize)
      || (segmented && entry.slotSize !== width + '/' + height)
      || items.some((item, i) => item.value !== entry.items[i].value || item.title !== entry.items[i].title)) {
      removeToolbarControl(key, slot);
      if (slot === 'comparebar') {
        entry = createCompareBar(content, frame, bridge, payload, label);
      } else if (segmented) entry = createSegmentGroup(content, frame, bridge, items, label, slot, controlSize);
      else if (isSwitch) entry = createSwitch(content, frame, bridge, label, switchSize);
      else if (popupSlots.includes(slot)) entry = createPopupPicker(content, frame, bridge, items, label, controlSize);
      else entry = createToolbarButton(content, frame, bridge, slot, label, active, controlSize);
      if (!entry) return false;
      // Only window chrome follows the edges. Scrolling slots still take
      // their position and clipping exclusively from the reading pane.
      if (pinWindowControls && ['navigation', 'device', 'refresh', 'periods', 'calendar'].includes(slot)) {
        const trailing = slot !== 'navigation' && slot !== 'device';
        const bottom = geometry.flipped ? NS_VIEW_MAX_Y_MARGIN : NS_VIEW_MIN_Y_MARGIN;
        sendVoidUint64(entry.view, selSetAutoresizingMask, trailing ? bottom | NS_VIEW_MIN_X_MARGIN : bottom);
        entry.pinned = true;
      }
      createdNow = true;
      toolbarControls.set(id, entry);
      if (entry.menu && onTracking) {
        let tracking = false;
        const unwatch = bridge.watchTracking(entry.menu, open => {
          if (tracking === open) return;
          tracking = open;
          onTracking(open);
        });
        entry.stopTracking = () => {
          unwatch();
          if (tracking) onTracking(false);
        };
      }
      const state = minimizeStates.get(key);
      if (state?.suppressed) hideViewsForMinimize(state, [entry.view]);
    }
    const { view, control } = entry;
    const wasDetached = Boolean(entry.detached);
    if (wasDetached) {
      if (entry.removedFromSuperview) {
        sendVoidPtrInt64Ptr(content, selAddSubviewPositionedRelativeTo, view, 1, 0);
        entry.removedFromSuperview = false;
      }
      entry.detached = false;
      entry.stateKey = null;
    }
    const revealIfDetached = () => {
      if (!wasDetached) return;
      const state = minimizeStates.get(key);
      if (state?.suppressed) hideViewsForMinimize(state, [view]);
      else if (responds(view, selSetHidden)) sendVoidBool(view, selSetHidden, false);
    };
    // Scrolling the tool panel also reports the fixed chrome. Avoid native
    // layout writes when the frame and state match, while still reconciling
    // native selection drift if an earlier click was ignored by the renderer.
    const stateKey = [width, height, index, interactive, layout.checked, layout.disabled].join('/');
    const position = toolbarPosition(entry, geometry, frame);
    const moved = entry.position !== position;
    if (!createdNow && entry.stateKey === stateKey && !moved) {
      if (segmented && !entry.menu && Number(sendUint64(control, selector('selectedSegment'))) !== index) {
        sendVoidInt64(control, selector('setSelectedSegment:'), index);
      } else if (entry.menu && Number(sendUint64(control, selector('indexOfSelectedItem'))) !== index) {
        sendVoidInt64(control, selector('selectItemAtIndex:'), index);
      } else if (isSwitch && (Number(sendUint64(control, selector('state'))) === 1) !== layout.checked) {
        sendVoidInt64(control, selector('setState:'), layout.checked ? 1 : 0);
      }
      return true;
    }
    // Native actions and comparison edits invalidate stateKey.
    entry.position = position;
    entry.slotSize = width + '/' + height;
    if (entry.stateKey === stateKey) {
      placeToolbarControl(entry, slot, frame);
      return true;
    }
    entry.stateKey = stateKey;
    if (slot === 'comparebar') {
      sendVoidRect(view, selSetFrame, frame);
      sendVoidDouble(view, selSetCornerRadius, height / 2);
      if (responds(view, selector('setEffectIsInteractive:'))) {
        sendVoidBool(view, selector('setEffectIsInteractive:'), interactive === true);
      }
      bridge.actionHandlers.set(pointerKey(control), () => {
        if (entry.detached) return;
        onSelect({ index: Number(sendUint64(control, selector('actionIndex'))), models });
      });
      revealIfDetached();
      return true;
    }
    if (entry.controlSize !== controlSize) {
      sendVoidInt64(control, selector('setControlSize:'), controlSize);
      entry.controlSize = controlSize;
    }
    if (segmented && !entry.menu) {
      if (!createdNow && moved) placeToolbarControl(entry, slot, frame);
      if (entry.interactive !== interactive && responds(view, selector('setEffectIsInteractive:'))) {
        sendVoidBool(view, selector('setEffectIsInteractive:'), interactive === true);
        entry.interactive = interactive;
      }
    } else if (isSwitch) sendVoidRect(view, selSetFrame, frame);
    else setAlignedFrame(view, frame);
    // Preserve the fitted system control while a form is busy. This also
    // covers a segmented group that AppKit fitted as a pop-up button.
    const disabled = layout.disabled === true;
    if (entry.disabled !== disabled) {
      sendVoidBool(control, selector('setEnabled:'), !disabled);
      entry.disabled = disabled;
    }
    if (isSwitch) {
      const checked = () => Number(sendUint64(control, selector('state'))) === 1;
      if (checked() !== layout.checked) sendVoidInt64(control, selector('setState:'), layout.checked ? 1 : 0);
      bridge.actionHandlers.set(pointerKey(control), () => {
        if (entry.detached || disabled) return;
        entry.stateKey = null;
        onSelect(checked());
      });
      revealIfDetached();
      return true;
    }
    if (entry.menu) {
      // Leave room for the checkmark beside the inset native title.
      sendVoidDouble(entry.menu, selector('setMinimumWidth:'), width + 12);
      if (Number(sendUint64(control, selector('indexOfSelectedItem'))) !== index) {
        sendVoidInt64(control, selector('selectItemAtIndex:'), index);
      }
      bridge.actionHandlers.set(pointerKey(control), () => {
        if (entry.detached || disabled) return;
        entry.stateKey = null;
        const item = items[Number(sendUint64(control, selector('indexOfSelectedItem')))];
        if (item) onSelect(item.value);
      });
      revealIfDetached();
      return true;
    }
    if (!segmented) {
      bridge.actionHandlers.set(pointerKey(control), () => {
        if (entry.detached || disabled) return;
        onSelect(null);
      });
      revealIfDetached();
      return true;
    }
    if (Number(sendUint64(control, selector('selectedSegment'))) !== index) {
      sendVoidInt64(control, selector('setSelectedSegment:'), index);
    }
    bridge.actionHandlers.set(pointerKey(control), () => {
      if (entry.detached || disabled) return;
      entry.stateKey = null;
      const item = items[Number(sendUint64(control, selector('selectedSegment')))];
      if (item) onSelect(item.value);
    });
    revealIfDetached();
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
      applySolidBackingAppearance(backingView, frame, hexColor, state.fullScreen, state.cornerRadius);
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
      ensureWindowTransparentBacking(state.nativeWindow, state.contentView);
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
        cornerRadius: Number.isFinite(options.cornerRadius) ? options.cornerRadius : DEFAULT_WINDOW_CORNER_RADIUS,
        getBackgroundHex: typeof options.getBackgroundHex === 'function' ? options.getBackgroundHex : null,
        onRestore: typeof options.onRestore === 'function' ? options.onRestore : null
      };
      minimizeStates.set(key, state);
      // AppKit still lays out the sidebar during didDeminiaturize. Changing
      // its backing in that callback can re-enter layout and abort Electron.
      const restore = () => {
        if (minimizeStates.get(key) === state) endMinimizeBacking(state, { invokeCallback: true });
      };
      bridge.attach(key, () => beginMinimizeBacking(state),
        options.deferRestore ? () => setImmediate(restore) : restore);
    } else {
      state.contentView = contentView;
      state.fullScreen = options.fullScreen === true;
      if (Number.isFinite(options.cornerRadius)) state.cornerRadius = options.cornerRadius;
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
      popoverClass: () => loadMenuKit() && objcGetClass('JiranPopover')
    });
    return host;
  }
  let presentRange;
  let presentFilter;
  let readColors;
  return {
    readColors() {
      // Optional for older local builds of the helper. Never return a partial palette.
      try {
        readColors ??= loadMenuKit()?.func('size_t JiranReadColors(_Out_ void *output, size_t capacity)');
        if (!readColors) return;
        const buffer = Buffer.alloc(2048);
        const size = readColors(buffer, buffer.length);
        if (size > 0 && size <= buffer.length) return JSON.parse(buffer.toString('utf8', 0, size));
      } catch { /* Use the stylesheet defaults if AppKit is unavailable. */ }
    },
    showRange(win, request) {
      presentRange ??= require('./macosRange').createRangePresenter({
        present: popoverHost(), koffi, objcGetClass, selector, optionalObjcFunc, sendPtr, sendPtrRect, sendVoid, sendVoidPtr,
        sendVoidInt64, sendVoidBool, sendDouble, sendBool, responds, pointerKey
      });
      return presentRange(win, nativeHandleValue(win), request);
    },
    showFilter(win, request, onSelection) {
      presentFilter ??= require('./macosFilter').createFilterPresenter({
        present: popoverHost(), selector, objcGetClass, sendPtr, sendPtrRect, sendPtrTriple,
        sendVoid, sendVoidPtr, sendVoidInt64, sendVoidBool, sendUint64, responds
      });
      return presentFilter(win, nativeHandleValue(win), request, onSelection);
    },
    syncToolbarControl,
    toolbarGeometry,
    moveToolbarControls,
    syncToolbarAccessibility,
    withDisabledLayerActions,
    apply(nativeView, style, options = {}) {
      if (style === modeApi.MACOS_GLASS_LIQUID) return applyGlass(nativeView, options);
      const nativeWindow = nativeView && sendPtr(nativeView, selWindow);
      if (nativeWindow) removeGlassByKey(pointerKey(nativeWindow));
      return true;
    },
    refresh(nativeView) {
      return refreshGlass(nativeView);
    },
    hideSplitSidebar,
    backdropMode(nativeView) {
      if (!nativeView) return null;
      const nativeWindow = sendPtr(nativeView, selWindow);
      const entry = nativeWindow && glassViews.get(pointerKey(nativeWindow));
      return entry && !entry.collapsed ? entry.mode : null;
    },
    clear(nativeView, keepToolbar = false) {
      if (!nativeView) return false;
      if (!keepToolbar) syncToolbarAccessibility(nativeView, []);
      const nativeWindow = sendPtr(nativeView, selWindow);
      return nativeWindow ? removeGlassByKey(pointerKey(nativeWindow), keepToolbar) : false;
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
      accessibilityEntries.delete(key);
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
    const isLiquid = style === modeApi.MACOS_GLASS_LIQUID;
    const nativeView = nativeHandleValue(win);
    const ok = api.apply(nativeView, isLiquid ? modeApi.MACOS_GLASS_LIQUID : null, {
      sidebar: options.sidebar,
      zoomFactor: options.zoomFactor,
      generation: options.generation
    }) === true;
    if (ok && isLiquid) {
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

const switchSlots = ['compare', 'login', 'hidden', 'tray', 'insecure', 'monitor', 'accountquota', 'accountfingerprint', 'accountprivate', 'accountauto'];
const segmentValues = {
  columns: ['compact', 'full'],
  periods: ['today', 'yesterday', 'week', 'month', 'allTime', 'custom'],
  usage: ['tools', 'models', 'projects', 'sessions', 'fingerprints'],
  fingerprints: ['profiles', 'insights', 'history', 'alerts'],
  fpalerts: ['open', 'acknowledged', 'resolved'],
  activity: ['all', 'year'],
  heatmap: ['tokens', 'cost'],
  sync: ['local', 'client']
};
const popupSlots = [
  'accountprotocol', 'accountmode', 'accountinterval', 'accountzone',
  'device', 'provider', 'quotasource', 'usagesort', 'modelsort', 'trenddevice', 'trendrange', 'trendmetric', 'trendstack',
  'language', 'theme', 'currency', 'surface', 'motion', 'channel', 'retention', 'probes', 'baseline'
];
const toolbarSlots = [...Object.keys(segmentValues), ...switchSlots, ...popupSlots, 'calendar', 'filter', 'refresh', 'comparebar', 'navigation', 'modelback', 'sessionback'];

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
  if (layout.height > 46 || (layout.disabled !== undefined && typeof layout.disabled !== 'boolean')) return null;
  if (switchSlots.includes(slot)) {
    return layout.items === undefined && typeof layout.checked === 'boolean' && layout.width <= 64 ? layout : null;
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

// A single layout message updates the complete chrome inside one action-free
// CATransaction so retiring slots hide before incoming slots appear on the same
// compositor frame. Normal navigation and scrolling reuse pooled native views;
// clearing all slots (modals, theme veil, surface transitions) releases them.
function syncMacosToolbar(win, layouts, onSelect, onTracking, options = {}) {
  const api = options.api || loadMacosGlassApi();
  if (!api) return [];
  const handle = nativeHandleValue(win);
  const zoom = options.nativeZoom ?? win.webContents.getZoomFactor();
  // The same IPC guard and transaction protect both messages. Moves
  // acknowledge geometry only; only a full layout can transfer ownership.
  if (layouts && Object.hasOwn(layouts, 'positions')) {
    try {
      return api.withDisabledLayerActions(() => api.moveToolbarControls(handle, layouts.positions, zoom));
    } catch (_) {
      return false;
    }
  }
  // If the window is changing screens, let the guarded per-slot calls
  // retry instead of aborting a synchronous renderer request.
  let geometry;
  try { geometry = api.toolbarGeometry?.(handle); } catch (_) {}
  const retainPool = layouts?.scrolling === true || toolbarSlots.some(slot => Boolean(layouts?.[slot]));
  const runBatch = () => {
    const active = [];
    for (const slot of toolbarSlots) {
      const valid = validateToolbarSlot(slot, layouts?.[slot]);
      if (valid) {
        active.push([slot, valid]);
        continue;
      }
      try {
        api.syncToolbarControl(handle, slot, null, zoom, value => onSelect(slot, value), onTracking, retainPool && !layouts?.[slot], geometry);
      } catch (_) {
        try { api.syncToolbarControl(handle, slot, null, zoom, onSelect); } catch (_) {}
      }
    }
    const attached = [];
    for (const [slot, valid] of active) {
      try {
        if (api.syncToolbarControl(handle, slot, valid, zoom,
          value => onSelect(slot, value), onTracking, retainPool, geometry)) {
          attached.push(slot);
        }
      } catch (_) {
        try { api.syncToolbarControl(handle, slot, null, zoom, onSelect); } catch (_) {}
      }
    }
    // Mirror visual reading order without reordering controls in the layer tree.
    if (api.syncToolbarAccessibility) {
      const midY = slot => Math.round(layouts[slot].y + layouts[slot].height / 2);
      const ordered = [...attached].sort((a, b) => midY(a) - midY(b) || layouts[a].x - layouts[b].x);
      api.syncToolbarAccessibility(handle, ordered);
    }
    return attached;
  };
  return typeof api.withDisabledLayerActions === 'function'
    ? api.withDisabledLayerActions(runBatch)
    : runBatch();
}

function hideMacosSplitSidebar(win, options = {}) {
  if ((options.platform || process.platform) !== 'darwin' || !win || win.isDestroyed?.()) return false;
  const api = options.api || loadMacosGlassApi();
  try {
    return api?.hideSplitSidebar?.(nativeHandleValue(win)) === true;
  } catch (_) {
    return false;
  }
}

function clearMacosGlass(win, options = {}) {
  if ((options.platform || process.platform) !== 'darwin') return false;
  if (!win) return false;
  if (win.isDestroyed?.()) return clearTrackedWindow(win);
  const api = options.api || loadMacosGlassApi();
  if (!api) return false;
  try {
    const nativeView = nativeHandleValue(win);
    const cleared = api.clear(nativeView, options.keepToolbar === true) === true;
    if (!options.keepToolbar) clearTrackedCleanupKind(win, 'glass');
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
      cornerRadius: options.cornerRadius,
      deferRestore: options.deferRestore,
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

function refreshMacosGlass(win, options = {}) {
  if ((options.platform || process.platform) !== 'darwin') return false;
  if (!win || win.isDestroyed?.()) return false;
  const api = options.api || loadMacosGlassApi();
  if (!api || typeof api.refresh !== 'function') return false;
  try {
    return api.refresh(nativeHandleValue(win)) === true;
  } catch (_) {
    return false;
  }
}

function macosGlassBackdropMode(win, options = {}) {
  if ((options.platform || process.platform) !== 'darwin') return null;
  if (!win || win.isDestroyed?.()) return null;
  const api = options.api || loadMacosGlassApi();
  if (!api || typeof api.backdropMode !== 'function') return null;
  try {
    return api.backdropMode(nativeHandleValue(win)) || null;
  } catch (_) {
    return null;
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
  refreshMacosGlass,
  macosGlassBackdropMode,
  hideMacosSplitSidebar,
  syncMacosToolbar,
  validateToolbarSlot,
  clearMacosGlass,
  syncMacosMinimizeBacking,
  restoreMacosMinimizeBacking,
  clearMacosMinimizeBacking,
  macosLiquidGlassSupported
};
