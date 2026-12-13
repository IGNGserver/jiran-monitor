'use strict';

function popoverAnchor(request, bounds, zoom, flipped, maxWidth) {
  if (!request || ![request.x, request.y, request.width, request.height, zoom].every(Number.isFinite)
    || !['en', 'zh-CN', 'zh-TW', 'ja', 'ko'].includes(request.locale)
    || request.width <= 0 || request.width > maxWidth || request.height <= 0 || request.height > 64
    || request.x < 0 || request.y < 0 || zoom <= 0) return null;
  const x = request.x * zoom;
  const y = request.y * zoom;
  const width = request.width * zoom;
  const height = request.height * zoom;
  if (x + width > bounds.size.width || y + height > bounds.size.height) return null;
  return {
    origin: { x: bounds.origin.x + x, y: bounds.origin.y + (flipped ? y : bounds.size.height - y - height) },
    size: { width, height }
  };
}

// Each editor owns its own dismissal and animation lifetime.
function createPopoverHost({
  objcGetClass, selector, optionalObjcFunc, sendPtr, sendPtrStr, sendPtrRect, sendVoid, sendVoidPtr,
  sendVoidInt64, sendVoidBool, sendVoidRect, sendBool, contentBounds, getObserverBridge, pointerKey,
  popoverClass
}) {
  const ptr = 'uintptr_t';
  const sendObject = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, ptr]);
  const setArgument = optionalObjcFunc('objc_msgSend', 'void', [ptr, ptr, 'void *', 'int64_t']);
  const later = optionalObjcFunc('objc_msgSend', 'void', [ptr, ptr, ptr, ptr, 'double']);
  const string = text => sendPtrStr(objcGetClass('NSString'), selector('stringWithUTF8String:'), text);
  const frame = (x, y, width, height) => ({ origin: { x, y }, size: { width, height } });
  const alloc = name => sendPtr(objcGetClass(name), selector('alloc'));
  const autorelease = object => sendPtr(object, selector('autorelease'));
  const filters = new WeakMap();
  const dates = new WeakMap();
  // Ordering a popover changes the Electron window's first responder. Run
  // that operation on the next Cocoa run-loop turn so Electron never
  // re-enters V8 on the FFI call stack. NSInvocation copies the arguments.
  function queueShow(popover, anchor, content, edge) {
    const method = selector('showRelativeToRect:ofView:preferredEdge:');
    const signature = sendObject(popover, selector('methodSignatureForSelector:'), method);
    const call = sendObject(objcGetClass('NSInvocation'), selector('invocationWithMethodSignature:'), signature);
    sendVoidPtr(call, selector('setTarget:'), popover);
    sendVoidPtr(call, selector('setSelector:'), method);
    const rect = new Float64Array([anchor.origin.x, anchor.origin.y, anchor.size.width, anchor.size.height]);
    const set = selector('setArgument:atIndex:');
    setArgument(call, set, rect, 2);
    setArgument(call, set, new BigUint64Array([BigInt(content)]), 3);
    setArgument(call, set, new BigUint64Array([BigInt(edge)]), 4);
    sendVoid(call, selector('retainArguments'));
    later(call, selector('performSelector:withObject:afterDelay:'), selector('invoke'), 0, 0);
  }

  return function present(win, nativeView, request, getAnchor, size, build) {
    const active = size?.filter ? filters : dates;
    const previous = active.get(win);
    if (request?.anchorLost === true) {
      if (active === dates || previous?.id === request.id) previous?.invalidate();
      return null;
    }
    if (request?.update === true) {
      if (active !== filters || !previous?.update || previous.id !== request.id) return null;
      return previous.update(request);
    }
    if (previous) {
      previous.cancel();
      // A second calendar activation during the return animation must
      // neither present another panel nor request the renderer fallback.
      if (request && active === dates) return { action: 'cancel' };
    }
    const bridge = getObserverBridge();
    if (!request || !later || !setArgument || !sendObject || !bridge || !nativeView) return null;
    const content = sendPtr(sendPtr(nativeView, selector('window')), selector('contentView'));
    if (!content || !sendPtr(content, selector('window'))) return null;
    const flipped = sendBool(content, selector('isFlipped'));
    const anchor = getAnchor(request, contentBounds(content), request.nativeZoom ?? win.webContents.getZoomFactor(), flipped);
    if (!anchor) return null;
    const root = autorelease(sendPtrRect(alloc('NSView'), selector('initWithFrame:'), frame(0, 0, size.width, size.height)));
    const vc = autorelease(sendPtr(alloc('NSViewController'), selector('init')));
    sendVoidPtr(vc, selector('setView:'), root);
    const handlers = [];
    function add(control, rect, action) {
      sendVoidRect(control, selector('setFrame:'), rect);
      sendVoidPtr(root, selector('addSubview:'), control);
      if (action) {
        sendVoidPtr(control, selector('setTarget:'), bridge.target);
        sendVoidPtr(control, selector('setAction:'), selector('jiranAction:'));
        const key = pointerKey(control);
        handlers.push(key);
        bridge.actionHandlers.set(key, action);
      }
      return control;
    }
    function label(text, rect) {
      const field = autorelease(sendPtrRect(alloc('NSTextField'), selector('initWithFrame:'), rect));
      for (const property of ['setBezeled:', 'setDrawsBackground:', 'setEditable:', 'setSelectable:']) {
        sendVoidBool(field, selector(property), false);
      }
      sendVoidPtr(field, selector('setStringValue:'), string(text));
      return add(field, rect);
    }
    const still = request.reduceMotion === true || sendBool(sendPtr(objcGetClass('NSWorkspace'),
      selector('sharedWorkspace')), selector('accessibilityDisplayShouldReduceMotion'));
    const panelClass = popoverClass?.();
    const popover = sendPtr(panelClass ? sendPtr(panelClass, selector('alloc')) : alloc('NSPopover'), selector('init'));
    sendVoidPtr(popover, selector('setContentViewController:'), vc);
    if (panelClass) sendVoidBool(popover, selector('setDateEditor:'), active === dates);
    else sendVoidInt64(popover, selector('setBehavior:'), 1); // NSPopoverBehaviorTransient
    sendVoidBool(popover, selector('setAnimates:'), !still);
    let result = { action: 'cancel' };
    let finished = false;
    let closing = false;
    function close(action, details) {
      if (finished || closing) return;
      closing = true;
      result = { action, ...details };
      later(popover, selector('performSelector:withObject:afterDelay:'), selector('close'), 0, 0);
    }
    let cleanup;
    let update;
    try {
      cleanup = build({ add, label, close, string, frame, alloc, autorelease,
        onUpdate: callback => { update = callback; } });
    } catch (_) {
      for (const key of handlers) bridge.actionHandlers.delete(key);
      sendVoid(popover, selector('release'));
      return null;
    }
    const cancel = () => close('cancel');
    // A normal dismissal animates back to its trigger. After navigation
    // or resize there is no longer a valid destination for that animation.
    const invalidate = () => {
      if (finished || closing) return;
      if (request.split) sendVoidBool(popover, selector('setAnimates:'), false);
      cancel();
    };
    return new Promise(resolve => {
      let checkShown;
      function finish() {
        if (finished) return;
        finished = true;
        clearTimeout(checkShown);
        if (active.get(win)?.cancel === cancel) {
          active.delete(win);
          if (active === dates) filters.get(win)?.calendar?.(false);
        }
        for (const event of ['hide', 'closed', 'resize']) win.removeListener(event, invalidate);
        for (const key of handlers) {
          bridge.actionHandlers.delete(key);
          cleanup?.(key);
        }
        // Never release an AppKit sender inside its action/notification.
        setImmediate(() => {
          stopWatching();
          sendVoid(popover, selector('release'));
        });
        resolve(result);
      }
      // Once shown, a quick dismissal must never start the fallback editor
      // while AppKit is still animating the native window out.
      const stopWatching = bridge.watchTracking(popover, shown => {
        if (!shown) return finish();
        clearTimeout(checkShown);
        if (panelClass && active === filters && dates.has(win)) sendVoidBool(popover, selector('setCalendarOpen:'), true);
      }, [
        ['NSPopoverDidShowNotification', 'jiranMenuOpened:'],
        ['NSPopoverDidCloseNotification', 'jiranMenuClosed:']
      ]);
      active.set(win, {
        cancel, invalidate, id: request.id, update,
        calendar: panelClass && active === filters ? open => sendVoidBool(popover, selector('setCalendarOpen:'), open) : null
      });
      if (active === dates) filters.get(win)?.calendar?.(true);
      for (const event of ['hide', 'closed', 'resize']) win.once(event, invalidate);
      try {
        queueShow(popover, anchor, content, flipped ? 3 : 1);
        // An anchor can disappear during the run-loop turn. AppKit does
        // not send a did-close notification if presentation never began.
        checkShown = setTimeout(() => {
          if (finished || sendBool(popover, selector('isShown'))) return;
          if (!closing) result = null;
          finish();
        }, 500);
        return;
      } catch (_) { /* Resume the shared form below. */ }
      result = null;
      finish();
    });
  };
}

module.exports = { popoverAnchor, createPopoverHost };
