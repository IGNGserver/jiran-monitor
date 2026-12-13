'use strict';

const { popoverAnchor } = require('./macosPopover');
const { t } = require('../shared-ui/core/i18n.js');

// Only the anchor and the two editable instants cross IPC. AppKit owns the
// popover's focus loop, calendar overlay, positioning and dismissal.
function rangeAnchor(request, bounds, zoom, flipped) {
  if (![request?.from, request?.to].every(ms => Number.isFinite(ms) && ms >= -62135596800000 && ms < 253402300800000)) return null;
  return popoverAnchor(request, bounds, zoom, flipped, 128);
}

// Restrict Return handling to our own picker instances. Keep arrows, Tab,
// escape, accessibility shortcuts and ordinary editing in NSDatePicker.
function isRangeReturn(code, modifiers) {
  return (code === 36 || code === 76) && (modifiers & 0x1e0000) === 0;
}

function createRangePresenter({
  present, koffi, objcGetClass, selector, optionalObjcFunc, sendPtr, sendPtrRect, sendVoid, sendVoidPtr,
  sendVoidInt64, sendVoidBool, sendDouble, sendBool, responds, pointerKey
}) {
  const sendDate = optionalObjcFunc('objc_msgSend', 'uintptr_t', ['uintptr_t', 'uintptr_t', 'double']);
  const ptr = 'uintptr_t';
  const sendObject = optionalObjcFunc('objc_msgSend', ptr, [ptr, ptr, ptr]);
  const pickerClass = objcGetClass('NSDatePicker');
  const className = 'JiranRangeDatePicker';
  const actions = new Map();
  const subclass = optionalObjcFunc('objc_allocateClassPair', ptr, [ptr, 'str', 'size_t']);
  const register = optionalObjcFunc('objc_registerClassPair', 'void', [ptr]);
  const addMethod = optionalObjcFunc('class_addMethod', 'bool', [ptr, ptr, ptr, 'str']);
  const forward = optionalObjcFunc('objc_msgSendSuper', 'void', ['void *', ptr, ptr]);
  const keyCode = optionalObjcFunc('objc_msgSend', 'uint16_t', [ptr, ptr]);
  if (!sendDate || !sendObject || !pickerClass || !subclass || !register || !addMethod || !forward || !keyCode) return () => null;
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

  return (win, nativeView, request) => present(win, nativeView, request, rangeAnchor, { width: 348, height: 160 }, controls => {
    const { add, label, close, string, frame, alloc, autorelease } = controls;
    const glass = request?.liquidGlass !== undefined
      ? Boolean(request.liquidGlass) && Boolean(objcGetClass('NSGlassEffectView'))
      : Boolean(objcGetClass('NSGlassEffectView'));
    const tr = key => t(request.locale, key);
    const locale = sendObject(objcGetClass('NSLocale'), selector('localeWithLocaleIdentifier:'), string(request.locale));
    function picker(key, ms, y) {
      const text = tr(key);
      const fieldLabel = label(text, frame(16, y + 3, 66, 18));
      if (responds?.(fieldLabel, selector('jiranAlignTrailing'))) sendVoid(fieldLabel, selector('jiranAlignTrailing'));
      const rect = frame(90, y, 242, 26);
      const control = autorelease(sendPtrRect(alloc(className), selector('initWithFrame:'), rect));
      sendVoidInt64(control, selector('setDatePickerStyle:'), 0); // Text field and stepper
      sendVoidInt64(control, selector('setDatePickerElements:'), 0x00e0 | 0x000c); // YMD + hour, minute
      sendVoidPtr(control, selector('setLocale:'), locale);
      sendVoidPtr(control, selector('setAccessibilityLabel:'), string(text));
      sendVoidBool(control, selector('setPresentsCalendarOverlay:'), true);
      sendVoidPtr(control, selector('setDateValue:'), sendDate(objcGetClass('NSDate'), selector('dateWithTimeIntervalSince1970:'), ms / 1000));
      return add(control, rect, validate);
    }
    function button(key, x, width, action, shortcut, primary = false) {
      const rect = frame(x, glass ? 12 : 14, width, glass ? 32 : 28);
      const control = autorelease(sendPtrRect(alloc('NSButton'), selector('initWithFrame:'), rect));
      sendVoidInt64(control, selector('setBezelStyle:'), glass ? 16 : 1);
      sendVoidInt64(control, selector('setControlSize:'), glass ? 3 : 0);
      if (glass) sendVoidInt64(control, selector('setBorderShape:'), 1);
      if (primary) {
        const accent = sendPtr(objcGetClass('NSColor'), selector('controlAccentColor'));
        if (accent) sendVoidPtr(control, selector('setBezelColor:'), accent);
      }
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
    const from = picker('range.from', request.from, 116);
    const to = picker('range.to', request.to, 82);
    const summary = label('', frame(16, 52, 316, 20));
    button('range.clear', 16, 86, () => close('clear'));
    button('actions.cancel', 158, 82, () => close('cancel'), '\x1b');
    const submit = () => { if (validate()) close('apply', { from: read(from), to: read(to) }); };
    for (const control of [from, to]) actions.set(pointerKey(control), submit);
    const apply = button('range.apply', 248, 84, submit, '\r', true);
    validate();

    return key => actions.delete(key);
  });
}

module.exports = { createRangePresenter, rangeAnchor, isRangeReturn };
