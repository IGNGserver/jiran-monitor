'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { createPopoverHost } = require('../../src/electron/macosPopover');
const { rangeAnchor } = require('../../src/electron/macosRange');

test('date and filter anchors follow the scale applied to the split window', () => {
  const host = createPopoverHost({
    selector: name => name, optionalObjcFunc: () => () => {},
    sendPtr: x => x, sendBool: () => false, contentBounds: () => ({}),
    getObserverBridge: () => ({})
  });
  const win = { webContents: { getZoomFactor: () => 1 } };
  const scales = [];
  const anchor = (_, bounds, zoom) => { scales.push(zoom); return null; };
  for (const filter of [false, true]) {
    host(win, 1, { nativeZoom: 1.35 }, anchor, { filter });
    host(win, 1, {}, anchor, { filter });
  }
  assert.deepEqual(scales, [1.35, 1, 1.35, 1]);
});

test('the calendar toggles a single system popover and honors motion preferences', async () => {
  for (const mode of ['full', 'reduce', 'system-reduce', 'no-glass', 'split', 'moved', 'resized']) {
    const win = Object.assign(new EventEmitter(), { webContents: { getZoomFactor: () => 1 } });
    const observers = new Map();
    const queued = [];
    const identity = x => x;
    const noop = () => {};
    const flags = {};
    const host = createPopoverHost({
      selector: identity, objcGetClass: identity, optionalObjcFunc: (_, type) => type === 'void'
        ? (_obj, method, op) => { if (method.startsWith('performSelector:')) queued.push(op); }
        : noop,
      sendPtr: (obj, key) => key === 'surface' ? 'glass' : obj, sendPtrRect: identity,
      sendVoid: noop, sendVoidPtr: noop, sendVoidInt64: noop,
      sendBool: (_, key) => key === 'accessibilityDisplayShouldReduceMotion' && mode === 'system-reduce',
      sendVoidBool: (_, key, value) => { flags[key] = value; },
      contentBounds: () => ({ origin: { x: 0, y: 0 }, size: { width: 900, height: 700 } }),
      popoverClass: () => mode === 'no-glass' ? null : 'JiranPopover',
      getObserverBridge: () => ({
        watchTracking(_, callback, notices) {
          for (const [name] of notices) observers.set(name, callback);
          return noop;
        }
      })
    });
    const split = ['split', 'moved', 'resized'].includes(mode);
    const toggle = () => host(win, 1, {
      split,
      x: 830, y: 62, width: 38, height: 38, from: 0, to: 1000, locale: 'en', reduceMotion: mode === 'reduce'
    }, rangeAnchor, { width: 358, height: 168 }, noop);
    const result = toggle();
    assert.equal(flags['setAnimates:'], split || mode === 'full' || mode === 'no-glass');
    if (mode !== 'no-glass') assert.equal(flags['setDateEditor:'], true);
    observers.get('NSPopoverDidShowNotification')(true);
    if (mode === 'moved') {
      host(win, 1, { anchorLost: true }, rangeAnchor, {});
      assert.equal(flags['setAnimates:'], false);
    } else if (mode === 'resized') {
      win.emit('resize');
      assert.equal(flags['setAnimates:'], false);
    } else {
      assert.deepEqual(await toggle(), { action: 'cancel' });
      assert.deepEqual(await toggle(), { action: 'cancel' });
      if (split) assert.equal(flags['setAnimates:'], true);
    }
    assert.deepEqual(queued, ['invoke', 'close']);
    observers.get('NSPopoverDidCloseNotification')(false);
    assert.deepEqual(await result, { action: 'cancel' });
    assert.equal(win.listenerCount('resize'), 0);
  }
});
