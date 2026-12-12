'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { showMacPopup } = require('../../src/electron/macosPopup');

const win = { getContentSize: () => [900, 650], webContents: { getZoomFactor: () => 1.5 } };
const request = {
  x: 25, y: 50, selected: 1,
  items: [{ label: 'A', disabled: false, role: 'quit', accelerator: 'Cmd+Q' },
    { label: 'B', disabled: false }, { label: 'C', disabled: true }]
};

function fakeMenu(track) {
  return { buildFromTemplate: items => ({ popup: options => track(items, options) }) };
}

test('pop-up buttons anchor the checked choice at the zoomed control and expose no renderer commands', async () => {
  const menu = fakeMenu((items, options) => {
    assert.equal(options.window, win);
    assert.deepEqual([options.x, options.y, options.positioningItem], [38, 75, 1]);
    assert.deepEqual(items.map(item => item.checked), [false, true, false]);
    assert.equal(items[2].enabled, false);
    assert.deepEqual(Object.keys(items[0]).sort(), ['checked', 'click', 'enabled', 'label', 'type']);
    options.callback();
    items[0].click();
  });
  assert.equal(await showMacPopup(menu, win, request), 0);
});

test('action menus have no selection and dismissal never invokes an action', async () => {
  const menu = fakeMenu((items, options) => {
    assert.equal(options.positioningItem, undefined);
    assert.ok(items.every(item => item.checked === undefined));
    options.callback();
  });
  assert.equal(await showMacPopup(menu, win, { ...request, selected: -1 }), -1);
});

test('unsupported menus fall back to the shared control', () => {
  for (const invalid of [{ x: NaN }, { y: Infinity }, { items: [] }, { selected: 3 },
    { items: [null] }, { items: Array(513).fill(request.items[0]) }]) {
    assert.equal(showMacPopup(null, win, { ...request, ...invalid }), null);
  }
});

test('menu motion observes the opening only while the system menu is showing', async () => {
  const { EventEmitter } = require('node:events');
  const calls = [];
  const menu = new EventEmitter();
  menu.popup = options => {
    assert.deepEqual(calls, []);
    menu.emit('menu-will-show');
    menu.emit('menu-will-close');
    options.callback();
  };
  const begin = reduce => {
    calls.push(reduce);
    return () => calls.push('stop');
  };
  await showMacPopup({ buildFromTemplate: () => menu }, win, { ...request, reduceMotion: true }, begin);
  assert.deepEqual(calls, [true, 'stop']);
});
