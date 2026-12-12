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
  present, selector, objcGetClass, sendPtr, sendPtrRect, sendPtrTriple, sendVoidPtr,
  sendVoidInt64, sendVoidBool, sendUint64
}) {
  return (win, nativeView, request, onSelection) => {
    if (!request) return present(win, nativeView, null, filterAnchor);
    if (!validFilter(request)) return null;
    const { fields, saved, locale } = request;
    const tr = key => t(locale, 'analysis.' + key);
    const height = 118 + fields.length * 36 + (saved.length ? 36 : 0);
    return present(win, nativeView, request, filterAnchor, { width: 368, height }, controls => {
      const { add, label, close, string, frame, alloc, autorelease } = controls;
      function button(title, rect, action) {
        const button = autorelease(sendPtrRect(alloc('NSButton'), selector('initWithFrame:'), rect));
        sendVoidInt64(button, selector('setBezelStyle:'), 1);
        sendVoidPtr(button, selector('setTitle:'), string(title));
        return add(button, rect, action);
      }
      function picker(title, titles, rect, selected, choose) {
        const control = autorelease(sendPtrRect(alloc('NSPopUpButton'), selector('initWithFrame:'), rect));
        const menu = sendPtr(control, selector('menu'));
        controls.trackMenu(menu, control);
        const empty = string('');
        // addItemWithTitle: on NSPopUpButton silently merges duplicate names.
        for (const name of titles) {
          sendPtrTriple(menu, selector('addItemWithTitle:action:keyEquivalent:'), string(name), 0, empty);
        }
        sendVoidPtr(control, selector('setAccessibilityLabel:'), string(title));
        sendVoidInt64(sendPtr(control, selector('cell')), selector('setLineBreakMode:'), 4);
        sendVoidInt64(control, selector('selectItemAtIndex:'), selected);
        return add(control, rect, () => {
          const index = Number(sendUint64(control, selector('indexOfSelectedItem')));
          if (index >= 0 && index < titles.length) choose(index);
        });
      }
      const clear = button(tr('clear'), frame(12, 10, 110, 32), () => close('clear'));
      button(tr('saveView'), frame(126, 10, 144, 32), () => close('save'));
      const done = button(t(locale, 'actions.close'), frame(274, 10, 82, 32), () => close('cancel'));
      sendVoidPtr(done, selector('setKeyEquivalent:'), string('\x1b'));
      const selected = fields.map(field => field.selected);
      const updateClear = () => sendVoidBool(clear, selector('setEnabled:'),
        selected.some(Boolean) || (fields.length === 2 && request.projectActive));
      updateClear();
      fields.forEach((field, i) => {
        const y = height - 44 - i * 36;
        const title = tr(field.name);
        label(title, frame(18, y + 4, 83, 20));
        const control = picker(title, field.items, frame(102, y, 252, 28), field.selected, index => {
          if (field.disabled || selected[i] === index) return;
          selected[i] = index;
          updateClear();
          onSelection(request.id, i, index);
        });
        sendVoidBool(control, selector('setEnabled:'), !field.disabled);
      });
      if (saved.length) {
        for (const [i, action] of ['apply', 'delete'].entries()) {
          const title = tr(i ? 'deleteSavedView' : 'savedViews');
          picker(title, [title, ...saved], frame(12 + i * 174, 94, 170, 28), 0, index => {
            if (index) close(action, { index: index - 1 });
          });
        }
      }
      const hint = tr(fields.length === 2 ? 'trendsScopeHint' : fields[0].disabled ? 'customDisabled' : 'snapshotHint');
      const note = label(hint, frame(18, 42, 332, 50));
      sendVoidBool(note, selector('setUsesSingleLineMode:'), false);
      sendVoidInt64(note, selector('setLineBreakMode:'), 0);
      sendVoidPtr(note, selector('setTextColor:'), sendPtr(objcGetClass('NSColor'), selector('secondaryLabelColor')));
      sendVoidPtr(note, selector('setToolTip:'), string(hint));
    });
  };
}

module.exports = { createFilterPresenter, validFilter, filterAnchor };
