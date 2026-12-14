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

test('split date fallback keeps keyboard focus visible and distinguishes stale anchors from pending scans', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const { anchorMoved } = require('../../src/electron/renderer/platform/macos/macosFilter');
  const source = fs.readFileSync(require.resolve('../../src/electron/renderer/platform/macos/macosPanels'), 'utf8')
    .replace(/^import .*$/gm, '').replaceAll('export function', 'function');
  let split = true, y = 65, reply, revealDay, scroll, progress, focus;
  const actions = [], offsets = [], attributes = new Set(), observers = new Map();
  const card = { append() {}, offsetWidth: 348, offsetHeight: 360, style: { setProperty() {} }, scrollTop: 70 };
  const trigger = {
    closest: () => null,
    getBoundingClientRect: () => ({ x: 510, y, top: y, left: 510, right: 540, bottom: y + 30, width: 30, height: 30 })
  };
  const field = { value: '2026-05-31T12:00', focus() { focus = 'field'; } };
  const apply = { disabled: false };
  const error = { classList: { contains: () => false } };
  const nodes = { '.popover-card': card, '#rangeFrom': field, '#rangeTo': field, '#rangeApply': apply,
    '#rangeError': error, '#rangeClose': { focus() { focus = 'cancel'; } } };
  const range = {
    classList: { contains: () => false }, querySelector: key => nodes[key],
    hasAttribute: name => attributes.has(name), setAttribute: name => attributes.add(name),
    removeAttribute: name => attributes.delete(name), matches: () => attributes.has('data-native-loading')
  };
  const document = {
    body: { hasAttribute: () => split }, documentElement: { dataset: {} },
    getElementById: id => ({ rangePopover: range, customRangeBtn: trigger, content: { addEventListener() {} } })[id],
    createElement: () => ({ setAttribute() {} }), querySelector: () => ({ addEventListener() {} }),
    addEventListener(type, fn) { if (type === 'scroll') scroll = fn; }
  };
  vm.runInNewContext(source + '\ninstallMacPanels(bridge, { own() {} })', {
    document, anchorMoved, innerHeight: 375, innerWidth: 562, window: { addEventListener() {} },
    bridge: { showRange: () => new Promise(resolve => { reply = resolve; }) },
    installMacFilter: () => null, installRangeCalendar(range, options) { revealDay = options.revealDay; return () => {}; },
    dispatchAction: (...args) => actions.push(args), toDatetimeLocalValue: date => date.toISOString(),
    matchMedia: () => ({ matches: false }), setTimeout(fn) { progress = fn; },
    MutationObserver: class {
      constructor(fn) { this.fn = fn; }
      observe(target) { observers.set(target, this.fn); }
    },
    ResizeObserver: class { observe() {} }
  });
  const day = { scrollIntoView(options) { offsets.push({ ...options }); } };
  revealDay(day);
  assert.deepEqual(offsets, [{ block: 'nearest', inline: 'nearest', container: 'nearest', behavior: 'instant' }]);
  const open = observers.get(range);
  const first = open();
  y -= 50;
  reply({ action: 'clear' });
  await first;
  assert.deepEqual(actions.splice(0), [['openRange', false]]);
  const second = open();
  reply({ action: 'apply', from: 1, to: 2 });
  await second;
  apply.disabled = true;
  y += 50;
  progress();
  scroll();
  assert.equal(focus, 'cancel');
  apply.disabled = false;
  observers.get(error)();
  assert.equal(focus, 'field');
  assert.equal(card.scrollTop, 0);
  assert.deepEqual(actions.splice(0), [['applyRange']]);
  y -= 20;
  scroll();
  assert.deepEqual(actions.splice(0), [['openRange', false]]);
  assert.ok(attributes.has('data-anchor-lost'));
  split = false;
  y += 20;
  revealDay(day);
  scroll();
  assert.equal(offsets.length, 1);
  assert.deepEqual(actions, []);
});
