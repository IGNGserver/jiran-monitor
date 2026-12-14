'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { showCommandMenu } = require('../../src/electron/commandMenu');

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
  assert.equal(await showCommandMenu(menu, win, request), 0);
});

test('the applied split layout zoom wins over a stale host zoom after navigation', async () => {
  const menu = fakeMenu((items, options) => {
    assert.deepEqual([options.x, options.y], [34, 68]);
    options.callback();
  });
  const stale = { ...win, webContents: { getZoomFactor: () => 1 } };
  assert.equal(await showCommandMenu(menu, stale, request, 1.35), -1);
});

test('action menus have no selection and dismissal never invokes an action', async () => {
  const menu = fakeMenu((items, options) => {
    assert.equal(options.positioningItem, undefined);
    assert.ok(items.every(item => item.checked === undefined));
    options.callback();
  });
  assert.equal(await showCommandMenu(menu, win, { ...request, selected: -1 }), -1);
});

test('unsupported menus fall back to the shared control', () => {
  for (const invalid of [{ x: NaN }, { y: Infinity }, { items: [] }, { selected: 3 },
    { items: [null] }, { items: Array(513).fill(request.items[0]) }]) {
    assert.equal(showCommandMenu(null, win, { ...request, ...invalid }), null);
  }
});

test('native menu keeps the system presentation and accepts duplicate device titles by index', async () => {
  const menu = fakeMenu((items, options) => {
    assert.equal(options.positioningItem, 0);
    assert.deepEqual(items.map(item => item.label), ['Studio', 'Studio']);
    items[1].click();
    options.callback();
  });
  const item = { label: 'Studio', disabled: false };
  assert.equal(await showCommandMenu(menu, win, { ...request, items: [item, item], selected: 0 }), 1);
});
