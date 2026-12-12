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
  sendVoidInt64, sendVoidBool, sendUint64
}) {
  return (win, nativeView, request, onSelection) => {
    if (!request) return present(win, nativeView, null, filterAnchor, { filter: true });
    if (!validFilter(request)) return null;
    const { fields, saved, locale } = request;
    const tr = key => t(locale, 'analysis.' + key);
    const height = 132 + fields.length * 46 + (saved.length ? 46 : 0);
    return present(win, nativeView, request, filterAnchor, { width: 384, height, filter: true }, controls => {
      const { add, label, close, string, frame, alloc, autorelease } = controls;
      const glass = Boolean(objcGetClass('NSGlassEffectView'));
      function button(title, rect, action) {
        const button = autorelease(sendPtrRect(alloc('NSButton'), selector('initWithFrame:'), rect));
        sendVoidInt64(button, selector('setBezelStyle:'), glass ? 16 : 1);
        sendVoidInt64(button, selector('setControlSize:'), 3);
        if (glass) sendVoidInt64(button, selector('setBorderShape:'), 1);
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
        sendVoidInt64(control, selector('setControlSize:'), glass ? 4 : 3);
        const menu = sendPtr(control, selector('menu'));
        controls.trackMenu(menu, control);
        populate(menu, titles);
        sendVoidPtr(control, selector('setAccessibilityLabel:'), string(title));
        sendVoidInt64(sendPtr(control, selector('cell')), selector('setLineBreakMode:'), 4);
        sendVoidInt64(control, selector('selectItemAtIndex:'), selected);
        return add(control, rect, () => {
          const index = Number(sendUint64(control, selector('indexOfSelectedItem')));
          if (index >= 0 && index < Number(sendUint64(control, selector('numberOfItems')))) choose(index);
        });
      }
      const clear = button(tr('clear'), frame(16, 14, 110, 34), () => close('clear'));
      button(tr('saveView'), frame(132, 14, 144, 34), () => close('save'));
      const done = button(t(locale, 'actions.close'), frame(282, 14, 86, 34), () => close('cancel'));
      sendVoidPtr(done, selector('setKeyEquivalent:'), string('\x1b'));
      const selected = fields.map(field => field.selected);
      const updateClear = () => sendVoidBool(clear, selector('setEnabled:'),
        selected.some(Boolean) || (fields.length === 2 && request.projectActive));
      updateClear();
      const pickers = fields.map((field, i) => {
        const y = height - 54 - i * 46;
        const title = tr(field.name);
        label(title, frame(18, y + 9, 83, 20));
        const control = picker(title, field.items, frame(102, y, 266, 38), field.selected, index => {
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
          picker(title, [title, ...saved], frame(16 + i * 180, 112, 172, 38), 0, index => {
            if (index) close(action, { index: index - 1 });
          });
        }
      }
      const hintText = () => tr(fields.length === 2 ? 'trendsScopeHint' : fields[0].disabled ? 'customDisabled' : 'snapshotHint');
      const hint = hintText();
      const note = label(hint, frame(18, 54, 348, 52));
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
