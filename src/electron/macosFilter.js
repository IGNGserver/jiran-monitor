'use strict';

const { t } = require('../shared-ui/core/i18n.js');
const { popoverAnchor } = require('./macosPopover');

function validTitles(items, limit) {
  return Array.isArray(items) && items.length <= limit
    && items.every(item => typeof item === 'string' && item.trim() && item.length <= 512 && !item.includes('\0'));
}

function filterAnchor(request, bounds, zoom, flipped) {
  return popoverAnchor(request, bounds, zoom, flipped, 280);
}

function validFilter(request) {
  const fields = request?.fields;
  return Number.isSafeInteger(request?.id) && request.id > 0
    && Array.isArray(fields) && [2, 3].includes(fields.length)
    && fields.every((field, i) => field?.name === ['client', 'model', 'project'][i]
      && typeof field.disabled === 'boolean' && validTitles(field.items, 512)
      && Number.isInteger(field.selected) && field.selected >= 0 && field.selected < field.items.length)
    && validTitles(request.saved, 20) && typeof request.projectActive === 'boolean';
}

function createFilterPresenter({
  present, selector, objcGetClass, sendPtr, sendPtrRect, sendPtrTriple, sendVoid, sendVoidPtr,
  sendVoidInt64, sendVoidBool, sendUint64, responds
}) {
  return (win, nativeView, request, onSelection) => {
    if (!request || request.anchorLost === true) return present(win, nativeView, request, filterAnchor, { filter: true });
    if (!validFilter(request)) return null;
    const { fields, saved, locale } = request;
    const tr = key => t(locale, 'analysis.' + key);
    const rowStep = 34;
    const height = 114 + fields.length * rowStep + (saved.length ? 36 : 0);
    return present(win, nativeView, request, filterAnchor, { width: 356, height, filter: true }, controls => {
      const { add, label, close, string, frame, alloc, autorelease } = controls;
      const glass = request?.liquidGlass !== undefined
        ? Boolean(request.liquidGlass) && Boolean(objcGetClass('NSGlassEffectView'))
        : Boolean(objcGetClass('NSGlassEffectView'));
      function button(title, rect, action, primary = false) {
        const button = autorelease(sendPtrRect(alloc('NSButton'), selector('initWithFrame:'), rect));
        sendVoidInt64(button, selector('setBezelStyle:'), glass ? 16 : 1);
        sendVoidInt64(button, selector('setControlSize:'), glass ? 3 : 0);
        if (glass) sendVoidInt64(button, selector('setBorderShape:'), 1);
        if (primary) {
          const accent = sendPtr(objcGetClass('NSColor'), selector('controlAccentColor'));
          if (accent) sendVoidPtr(button, selector('setBezelColor:'), accent);
        }
        sendVoidPtr(button, selector('setTitle:'), string(title));
        return add(button, rect, action);
      }
      function populate(menu, titles) {
        const empty = string('');
        // addItemWithTitle: on NSPopUpButton silently merges duplicate names.
        for (const name of titles) {
          sendPtrTriple(menu, selector('addItemWithTitle:action:keyEquivalent:'), string(name), 0, empty);
        }
      }
      function picker(title, titles, rect, selected, choose) {
        const control = autorelease(sendPtrRect(alloc('NSPopUpButton'), selector('initWithFrame:'), rect));
        sendVoidBool(control, selector('setBordered:'), true);
        if (glass && responds?.(control, selector('setBorderShape:'))) {
          sendVoidInt64(control, selector('setBezelStyle:'), 16); // NSBezelStyleGlass
          sendVoidInt64(control, selector('setBorderShape:'), 1); // NSControlBorderShapeCapsule
        }
        sendVoidInt64(control, selector('setControlSize:'), 0);
        const menu = sendPtr(control, selector('menu'));
        populate(menu, titles);
        sendVoidPtr(control, selector('setAccessibilityLabel:'), string(title));
        sendVoidInt64(sendPtr(control, selector('cell')), selector('setLineBreakMode:'), 4);
        sendVoidInt64(control, selector('selectItemAtIndex:'), selected);
        return add(control, rect, () => {
          const index = Number(sendUint64(control, selector('indexOfSelectedItem')));
          if (index >= 0 && index < Number(sendUint64(control, selector('numberOfItems')))) choose(index);
        });
      }
      const clear = button(tr('clear'), frame(16, 14, 96, 28), () => close('clear'));
      button(tr('saveView'), frame(120, 14, 134, 28), () => close('save'));
      const done = button(t(locale, 'actions.close'), frame(262, 14, 78, 28), () => close('cancel'), true);
      sendVoidPtr(done, selector('setKeyEquivalent:'), string('\x1b'));
      const selected = fields.map(field => field.selected);
      const updateClear = () => sendVoidBool(clear, selector('setEnabled:'),
        selected.some(Boolean) || (fields.length === 2 && request.projectActive));
      updateClear();
      const pickers = fields.map((field, i) => {
        const y = height - 42 - i * rowStep;
        const title = tr(field.name);
        const fieldLabel = label(title, frame(16, y + 4, 72, 18));
        if (responds?.(fieldLabel, selector('jiranAlignTrailing'))) sendVoid(fieldLabel, selector('jiranAlignTrailing'));
        const control = picker(title, field.items, frame(96, y, 244, 26), field.selected, index => {
          if (field.disabled || selected[i] === index) return;
          selected[i] = index;
          updateClear();
          onSelection(request.id, i, index);
        });
        sendVoidBool(control, selector('setEnabled:'), !field.disabled);
        return control;
      });
      if (saved.length) {
        for (const [i, action] of ['apply', 'delete'].entries()) {
          const title = tr(i ? 'deleteSavedView' : 'savedViews');
          picker(title, [title, ...saved], frame(16 + i * 166, 94, 158, 26), 0, index => {
            if (index) close(action, { index: index - 1 });
          });
        }
      }
      const hintText = () => tr(fields.length === 2 ? 'trendsScopeHint' : fields[0].disabled ? 'customDisabled' : 'snapshotHint');
      const hint = hintText();
      const note = label(hint, frame(16, 48, 324, 40));
      sendVoidBool(note, selector('setUsesSingleLineMode:'), false);
      sendVoidInt64(note, selector('setLineBreakMode:'), 0);
      sendVoidPtr(note, selector('setTextColor:'), sendPtr(objcGetClass('NSColor'), selector('secondaryLabelColor')));
      sendVoidPtr(note, selector('setToolTip:'), string(hint));
      controls.onUpdate(next => {
        if (next.fields.length !== fields.length) return false;
        request.projectActive = next.projectActive;
        next.fields.forEach((field, i) => {
          const control = pickers[i];
          const current = fields[i];
          if (JSON.stringify(current.items) !== JSON.stringify(field.items)) {
            const menu = sendPtr(control, selector('menu'));
            sendVoid(menu, selector('removeAllItems'));
            populate(menu, field.items);
            current.items = field.items;
          }
          current.disabled = field.disabled;
          selected[i] = field.selected;
          sendVoidBool(control, selector('setEnabled:'), !field.disabled);
          sendVoidInt64(control, selector('selectItemAtIndex:'), field.selected);
        });
        const message = string(hintText());
        sendVoidPtr(note, selector('setStringValue:'), message);
        sendVoidPtr(note, selector('setToolTip:'), message);
        updateClear();
        return true;
      });
    });
  };
}

module.exports = { createFilterPresenter, validFilter, filterAnchor };
