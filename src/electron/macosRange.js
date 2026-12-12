'use strict';

const { t } = require('../shared-ui/core/i18n.js');

// Only the anchor and the two editable instants cross IPC. AppKit owns the
// popover's focus loop, calendar overlay, positioning and dismissal.
function rangeAnchor(request, bounds, zoom, flipped) {
  if (!request || ![request.from, request.to, request.x, request.y, request.width, request.height, zoom].every(Number.isFinite)
    || ![request.from, request.to].every(ms => ms >= -62135596800000 && ms < 253402300800000)
    || !['en', 'zh-CN', 'zh-TW', 'ja', 'ko'].includes(request.locale)
    || request.width <= 0 || request.width > 128 || request.height <= 0 || request.height > 64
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

// Restrict Return handling to our own picker instances. Keep arrows, Tab,
// escape, accessibility shortcuts and ordinary editing in NSDatePicker.
function isRangeReturn(code, modifiers) {
  return (code === 36 || code === 76) && (modifiers & 0x1e0000) === 0;
}

function createRangePresenter({
  koffi, objcGetClass, selector, optionalObjcFunc, sendPtr, sendPtrStr, sendPtrRect, sendVoid, sendVoidPtr,
  sendVoidInt64, sendVoidBool, sendVoidRect, sendDouble, sendBool, contentBounds, getObserverBridge, pointerKey
}) {
  const sendDate = optionalObjcFunc('objc_msgSend', 'uintptr_t', ['uintptr_t', 'uintptr_t', 'double']);
  const ptr = 'uintptr_t';
  const sendObject = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, ptr]);
  const setArgument = optionalObjcFunc('objc_msgSend', 'void', [ptr, ptr, 'void *', 'int64_t']);
  const later = optionalObjcFunc('objc_msgSend', 'void', [ptr, ptr, ptr, ptr, 'double']);
  const string = text => sendPtrStr(objcGetClass('NSString'), selector('stringWithUTF8String:'), text);
  const frame = (x, y, width, height) => ({ origin: { x, y }, size: { width, height } });
  const alloc = name => sendPtr(objcGetClass(name), selector('alloc'));
  const autorelease = object => sendPtr(object, selector('autorelease'));
  const active = new WeakMap();
  const pickerClass = objcGetClass('NSDatePicker');
  const className = 'JiranRangeDatePicker';
  const actions = new Map();
  const subclass = optionalObjcFunc('objc_allocateClassPair', ptr, [ptr, 'str', 'size_t']);
  const register = optionalObjcFunc('objc_registerClassPair', 'void', [ptr]);
  const addMethod = optionalObjcFunc('class_addMethod', 'bool', [ptr, ptr, ptr, 'str']);
  const forward = optionalObjcFunc('objc_msgSendSuper', 'void', ['void *', ptr, ptr]);
  const keyCode = optionalObjcFunc('objc_msgSend', 'uint16_t', [ptr, ptr]);
  if (!pickerClass || !subclass || !register || !addMethod || !forward || !keyCode) return () => null;
  const rangePicker = subclass(pickerClass, className, 0);
  if (!rangePicker) return () => null;
  const keyDown = koffi.register((self, cmd, event) => {
    const submit = actions.get(pointerKey(self));
    if (submit && isRangeReturn(keyCode(event, selector('keyCode')), Number(sendPtr(event, selector('modifierFlags'))))) {
      if (!sendBool(event, selector('isARepeat'))) submit();
      return;
    }
    forward(new BigUint64Array([BigInt(self), BigInt(pickerClass)]), cmd, event);
  }, koffi.pointer(koffi.proto('void (uintptr_t, uintptr_t, uintptr_t)')));
  if (!addMethod(rangePicker, selector('keyDown:'), koffi.address(keyDown), 'v@:@')) {
    koffi.unregister(keyDown);
    return () => null;
  }
  register(rangePicker);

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

  return function present(win, nativeView, request) {
    active.get(win)?.();
    const bridge = getObserverBridge();
    if (!request || !later || !setArgument || !sendObject || !sendDate || !bridge || !nativeView) return null;
    const content = sendPtr(sendPtr(nativeView, selector('window')), selector('contentView'));
    if (!content || !sendPtr(content, selector('window'))) return null;
    const flipped = sendBool(content, selector('isFlipped'));
    const anchor = rangeAnchor(request, contentBounds(content), win.webContents.getZoomFactor(), flipped);
    if (!anchor) return null;
    const tr = key => t(request.locale, key);
    const root = autorelease(sendPtrRect(alloc('NSView'), selector('initWithFrame:'), frame(0, 0, 358, 168)));
    const vc = autorelease(sendPtr(alloc('NSViewController'), selector('init')));
    sendVoidPtr(vc, selector('setView:'), root);
    const locale = sendObject(objcGetClass('NSLocale'), selector('localeWithLocaleIdentifier:'), string(request.locale));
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
    function picker(key, ms, y) {
      const text = tr(key);
      label(text, frame(16, y + 4, 72, 20));
      const rect = frame(92, y, 248, 28);
      const control = autorelease(sendPtrRect(alloc(className), selector('initWithFrame:'), rect));
      sendVoidInt64(control, selector('setDatePickerStyle:'), 0); // Text field and stepper
      sendVoidInt64(control, selector('setDatePickerElements:'), 0x00e0 | 0x000c); // YMD + hour, minute
      sendVoidPtr(control, selector('setLocale:'), locale);
      sendVoidPtr(control, selector('setAccessibilityLabel:'), string(text));
      sendVoidBool(control, selector('setPresentsCalendarOverlay:'), true);
      sendVoidPtr(control, selector('setDateValue:'), sendDate(objcGetClass('NSDate'), selector('dateWithTimeIntervalSince1970:'), ms / 1000));
      return add(control, rect, validate);
    }
    function button(key, x, action, shortcut) {
      const rect = frame(x, 12, 92, 32);
      const control = autorelease(sendPtrRect(alloc('NSButton'), selector('initWithFrame:'), rect));
      sendVoidInt64(control, selector('setBezelStyle:'), 1);
      sendVoidPtr(control, selector('setTitle:'), string(tr(key)));
      if (shortcut) sendVoidPtr(control, selector('setKeyEquivalent:'), string(shortcut));
      return add(control, rect, action);
    }
    const read = picker => Math.round(1000 * sendDouble(sendPtr(picker, selector('dateValue')), selector('timeIntervalSince1970')));
    function validate() {
      const minutes = Math.round((read(to) - read(from)) / 60000);
      const valid = minutes > 0;
      const duration = [['day', Math.floor(minutes / 1440)], ['hour', Math.floor(minutes / 60) % 24], ['minute', minutes % 60]];
      const text = valid ? duration.filter(([, value]) => value).map(([unit, value]) =>
        new Intl.NumberFormat(request.locale, { style: 'unit', unit, unitDisplay: 'short' }).format(value)
      ).join(' ') : tr('range.invalid');
      const color = sendPtr(objcGetClass('NSColor'), selector(valid ? 'secondaryLabelColor' : 'systemRedColor'));
      sendVoidPtr(summary, selector('setTextColor:'), color);
      sendVoidPtr(summary, selector('setStringValue:'), string(text));
      sendVoidBool(apply, selector('setEnabled:'), valid);
      return valid;
    }
    const from = picker('range.from', request.from, 120);
    const to = picker('range.to', request.to, 82);
    const summary = label('', frame(16, 51, 326, 21));
    button('range.clear', 12, () => close('clear'));
    button('actions.cancel', 159, () => close('cancel'), '\x1b');
    const submit = () => { if (validate()) close('apply'); };
    for (const control of [from, to]) actions.set(pointerKey(control), submit);
    const apply = button('range.apply', 254, submit, '\r');
    validate();

    const popover = sendPtr(alloc('NSPopover'), selector('init'));
    sendVoidPtr(popover, selector('setContentViewController:'), vc);
    sendVoidInt64(popover, selector('setBehavior:'), 1); // NSPopoverBehaviorTransient
    if (request.reduceMotion === true) sendVoidBool(popover, selector('setAnimates:'), false);
    let result = { action: 'cancel' };
    let finished = false;
    let closing = false;
    function close(action) {
      if (finished || closing) return;
      closing = true;
      result = action === 'apply' ? { action, from: read(from), to: read(to) } : { action };
      later(popover, selector('performSelector:withObject:afterDelay:'), selector('close'), 0, 0);
    }
    const cancel = () => close('cancel');
    return new Promise(resolve => {
      let checkShown;
      function finish() {
        if (finished) return;
        finished = true;
        clearTimeout(checkShown);
        if (active.get(win) === cancel) active.delete(win);
        for (const event of ['hide', 'closed', 'resize']) win.removeListener(event, cancel);
        for (const key of handlers) {
          bridge.actionHandlers.delete(key);
          actions.delete(key);
        }
        // Never release an AppKit sender inside its action/notification.
        setImmediate(() => {
          stopWatching();
          sendVoid(popover, selector('release'));
        });
        resolve(result);
      }
      const stopWatching = bridge.watchTracking(popover, finish, [['NSPopoverDidCloseNotification', 'jiranMenuClosed:']]);
      active.set(win, cancel);
      for (const event of ['hide', 'closed', 'resize']) win.once(event, cancel);
      try {
        queueShow(popover, anchor, content, flipped ? 3 : 1);
        // An anchor can disappear during the run-loop turn. AppKit does
        // not send a did-close notification if presentation never began.
        checkShown = setTimeout(() => {
          if (finished || closing || sendBool(popover, selector('isShown'))) return;
          result = null;
          finish();
        }, 500);
        return;
      } catch (_) { /* Resume the shared form below. */ }
      result = null;
      finish();
    });
  };
}

module.exports = { createRangePresenter, rangeAnchor, isRangeReturn };
