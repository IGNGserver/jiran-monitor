'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { validFilter, filterAnchor, createFilterPresenter } = require('../../src/electron/macosFilter');

function request() {
  return {
    x: 140, y: 60, width: 180, height: 36, locale: 'en', id: 1, projectActive: false,
    fields: ['client', 'model', 'project'].map(name => ({
      name, selected: 0, disabled: false, items: ['All', 'Same title', 'Same title']
    })),
    saved: ['First view', 'Second view']
  };
}

test('filter anchors respect window bounds, orientation and zoom', () => {
  const bounds = { origin: { x: 0, y: 10 }, size: { width: 480, height: 500 } };
  assert.deepEqual(filterAnchor(request(), bounds, 1.5, false),
    { origin: { x: 210, y: 366 }, size: { width: 270, height: 54 } });
  assert.equal(filterAnchor(request(), bounds, 1.5, true).origin.y, 100);
  assert.equal(filterAnchor(request(), bounds, 2, true), null);
});

test('only valid Usage or Trends fields and bounded menus reach AppKit', () => {
  for (const edit of [
    r => { r.id = 0; }, r => { r.saved = Array(21).fill('name'); },
    r => { r.fields[0].selected = 3; }, r => { r.fields[0].items = Array(513).fill('x'); },
    r => { r.fields[1].items = ['a\0b']; }, r => { r.fields[0].disabled = 1; },
    r => { r.fields.reverse(); }, r => { r.fields.length = 1; }
  ]) {
    const item = request();
    edit(item);
    assert.equal(validFilter(item), false);
  }
  const item = request();
  assert.ok(validFilter(item));
  item.fields.pop();
  assert.ok(validFilter(item));
});

test('native selections keep duplicate labels distinct, update live and route saved actions by index', () => {
  const controls = [];
  let bounds, update;
  const menus = [];
  const changes = [];
  const closed = [];
  const identity = x => x;
  const noop = () => {};
  const show = createFilterPresenter({
    present: (_win, _view, _request, _anchor, size, build) => {
      bounds = size;
      build({
        add: (control, rect, action) => { controls.push({ control, rect, action }); return control; },
        onUpdate: callback => { update = callback; },
        close: (...args) => closed.push(args), label: () => ({}), frame: (x, y, width, height) => ({ x, y, width, height }),
        string: identity, autorelease: identity, alloc: () => ({})
      });
    },
    selector: identity, objcGetClass: identity, sendPtr: (control, method) => {
      if (method === 'menu' && !menus.includes(control)) menus.push(control);
      return control;
    }, sendPtrRect: identity,
    sendPtrTriple: (menu, _method, title) => (menu.items ??= []).push(title),
    sendVoid: menu => { menu.items = []; }, sendVoidPtr: noop,
    sendVoidInt64: (c, method, value) => { c[method] = value; }, sendUint64: (c, method) => method === 'numberOfItems' ? c.items.length : c.selection,
    sendVoidBool: (c, method, value) => { if (method === 'setEnabled:') c.enabled = value; },
    responds: () => true
  });
  const item = request();
  item.fields[1].disabled = true;
  show({}, {}, item, (...args) => changes.push(args));
  const [clear, , , client, model, , apply, remove] = controls;
  assert.equal(menus.length, item.fields.length + 2);
  assert.ok(bounds.filter);
  for (const [i, { rect, control }] of controls.entries()) {
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= bounds.width && rect.y + rect.height <= bounds.height);
    assert.equal(control['setControlSize:'], i < 3 ? 3 : 0);
    assert.equal(control['setBezelStyle:'], 16);
    assert.equal(control['setBorderShape:'], 1);
    for (const { rect: other } of controls.slice(0, i)) {
      assert.ok(rect.x >= other.x + other.width || other.x >= rect.x + rect.width ||
        rect.y >= other.y + other.height || other.y >= rect.y + rect.height, 'native controls do not overlap');
    }
  }
  assert.equal(clear.control.enabled, false);
  client.control.selection = 2;
  client.action();
  client.action();
  model.control.selection = 1;
  model.action();
  assert.deepEqual(changes, [[1, 0, 2]]);
  assert.equal(clear.control.enabled, true);
  assert.deepEqual(closed, []);
  const month = request();
  month.fields[1].items.push('New model');
  month.fields[1].selected = 1;
  assert.ok(update(month));
  assert.equal(model.control.enabled, true);
  assert.equal(model.control['selectItemAtIndex:'], 1);
  assert.deepEqual(menus[1].items, month.fields[1].items);
  model.control.selection = 3;
  model.action();
  assert.deepEqual(changes.at(-1), [1, 1, 3]);
  assert.equal(update({ ...month, fields: month.fields.slice(0, 2) }), false);
  assert.deepEqual(closed, []);
  apply.control.selection = 2;
  apply.action();
  remove.control.selection = 1;
  remove.action();
  assert.deepEqual(closed, [['apply', { index: 1 }], ['delete', { index: 0 }]]);

  // Vibrancy mode suppresses NSBezelStyleGlass on both action buttons and pickers
  // and uses Regular controlSize across all controls.
  controls.length = 0;
  show({}, {}, { ...request(), liquidGlass: false }, () => {});
  for (const [i, { control }] of controls.entries()) {
    assert.equal(control['setBezelStyle:'], i < 3 ? 1 : undefined);
    assert.equal(control['setControlSize:'], 0);
    assert.equal(control['setBorderShape:'], undefined);
  }
});

test('split filters stay with stationary buttons and retire on a new tab or a moving anchor', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const source = fs.readFileSync(require.resolve('../../src/electron/renderer/macosFilter.js'), 'utf8');
  const events = {};
  const requests = [];
  let tab = 'tools';
  let y = 110;
  let finish;
  let split = true;
  const button = {
    getBoundingClientRect: () => ({ x: 100, y, width: 64, height: 32 }),
    closest: () => null, setAttribute() {}
  };
  const panel = { matches: () => false, querySelectorAll: () => [] };
  const content = {
    querySelector(selector) {
      if (selector === '.usage-header-bar') return tab && {};
      if (selector === '.usage-tabpanel') return { getAttribute: () => tab };
      if (selector.startsWith('[data-analysis-toggle]')) return button;
      if (selector.startsWith('#analysis-filter-panel')) return panel;
    }
  };
  const bridge = {
    onFilterSelection() {},
    async showFilter(options) {
      requests.push(options);
      if (options?.fields) return new Promise(resolve => { finish = resolve; });
      finish({ action: 'cancel' });
    }
  };
  const check = vm.runInNewContext(source.replaceAll('export function', 'function') + '\ninstallMacFilter(bridge, content)', {
    bridge, content, Event,
    document: {
      body: { hasAttribute: () => split },
      documentElement: { dataset: {} },
      getElementById: () => ({ setAttribute() {}, removeAttribute() {} }),
      addEventListener(name, fn) { events[name] = fn; }, dispatchEvent() {}
    },
    matchMedia: () => ({ matches: false }),
    MutationObserver: class { constructor(fn) { events.render = fn; } observe() {} }
  });
  const open = () => events.click({ target: { closest: () => button }, preventDefault() {} });
  const tools = open();
  check(true);
  assert.equal(requests.length, 1);
  tab = 'models';
  events.render();
  assert.equal(requests[1].anchorLost, true);
  assert.equal(requests[1].id, requests[0].id);
  await tools;

  tab = '';
  const trends = open();
  check(true);
  assert.equal(requests.length, 3);
  y -= 25;
  check(true);
  check(true);
  assert.equal(requests.length, 4);
  assert.equal(requests[3].id, requests[2].id);
  await trends;

  split = false;
  const unified = open();
  check(true);
  assert.equal(requests.at(-1), null);
  await unified;
});
