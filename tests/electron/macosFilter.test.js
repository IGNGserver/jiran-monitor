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
  const menus = [];
  const changes = [];
  const closed = [];
  const identity = x => x;
  const noop = () => {};
  const show = createFilterPresenter({
    present: (_win, _view, _request, _anchor, _size, build) => build({
      add: (control, _rect, action) => { controls.push({ control, action }); return control; },
      trackMenu: menu => menus.push(menu),
      close: (...args) => closed.push(args), label: noop, frame: noop, string: identity, autorelease: identity, alloc: () => ({})
    }),
    selector: identity, objcGetClass: identity, sendPtr: identity, sendPtrRect: identity,
    sendPtrTriple: noop, sendVoidPtr: noop, sendVoidInt64: noop, sendUint64: c => c.selection,
    sendVoidBool: (c, method, value) => { if (method === 'setEnabled:') c.enabled = value; }
  });
  const item = request();
  item.fields[1].disabled = true;
  show({}, {}, item, (...args) => changes.push(args));
  const [clear, , , client, model, , apply, remove] = controls;
  assert.equal(menus.length, item.fields.length + 2);
  assert.equal(clear.control.enabled, false);
  client.control.selection = 2;
  client.action();
  client.action();
  model.control.selection = 1;
  model.action();
  assert.deepEqual(changes, [[1, 0, 2]]);
  assert.equal(clear.control.enabled, true);
  assert.deepEqual(closed, []);
  apply.control.selection = 2;
  apply.action();
  remove.control.selection = 1;
  remove.action();
  assert.deepEqual(closed, [['apply', { index: 1 }], ['delete', { index: 0 }]]);
});
