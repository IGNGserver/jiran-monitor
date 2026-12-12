'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { createPopoverHost } = require('../../src/electron/macosPopover');
const { rangeAnchor } = require('../../src/electron/macosRange');

test('calendar clicks animate the date panel once and respect native and app fallbacks', async () => {
  for (const mode of ['full', 'reduce', 'system-reduce', 'no-glass']) {
    const win = Object.assign(new EventEmitter(), { webContents: { getZoomFactor: () => 1 } });
    const observers = new Map();
    const calls = [];
    const identity = x => x;
    const noop = () => {};
    const flags = {};
    const host = createPopoverHost({
      selector: identity, objcGetClass: identity, optionalObjcFunc: () => noop,
      sendPtr: (obj, key) => key === 'surface' ? 'glass' : obj, sendPtrRect: identity,
      sendVoid: noop, sendVoidPtr: noop, sendVoidInt64: noop,
      sendBool: (_, key) => key === 'accessibilityDisplayShouldReduceMotion' && mode === 'system-reduce',
      sendVoidBool: (_, key, value) => { flags[key] = value; },
      contentBounds: () => ({ origin: { x: 0, y: 0 }, size: { width: 900, height: 700 } }),
      glassPopoverClass: () => mode === 'no-glass' ? null : 'JiranGlassPopover',
      getObserverBridge: () => ({
        watchTracking(_, callback, notices) {
          for (const [name] of notices) observers.set(name, callback);
          return noop;
        }
      }),
      beginPopoverMotion(still, root, content, anchor, surface) {
        calls.push([still, anchor, surface]);
        return { close: () => calls.push('close'), restore: () => calls.push('restore') };
      }
    });
    const result = host(win, 1, {
      x: 830, y: 62, width: 38, height: 38, from: 0, to: 1000, locale: 'en', reduceMotion: mode === 'reduce'
    }, rangeAnchor, { width: 358, height: 168 }, noop);
    if (mode === 'full') {
      assert.equal(flags['setDateEditor:'], true);
      observers.get('JiranGlassPopoverWillShow')(true);
      observers.get('JiranGlassPopoverWillShow')(true);
      observers.get('JiranGlassPopoverWillClose')(false);
      observers.get('JiranGlassPopoverDidClose')(false);
      assert.deepEqual(calls, [
        [false, { origin: { x: 830, y: 600 }, size: { width: 38, height: 38 } }, 'glass'], 'close', 'restore'
      ]);
    } else {
      assert.equal(flags['setAnimates:'], mode === 'no-glass');
      observers.get('NSPopoverWillShowNotification')(true);
      observers.get('NSPopoverDidCloseNotification')(false);
      assert.deepEqual(calls, []);
    }
    assert.deepEqual(await result, { action: 'cancel' });
    assert.equal(win.listenerCount('resize'), 0);
  }
});
