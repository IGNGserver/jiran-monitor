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
});

test('split filters stay with stationary buttons and retire on a new tab or a moving anchor', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const source = fs.readFileSync(require.resolve('../../src/electron/renderer/platform/macos/macosFilter.js'), 'utf8');
  const events = {};
  const requests = [];
  let tab = 'tools';
  let y = 110;
  let finish;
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
  const { show, check } = vm.runInNewContext(source.replace(/^import .*$/m, '').replaceAll('export function', 'function') + '\ninstallMacFilter(bridge, content, () => {})', {
    bridge, content, Event,
    document: {
      body: {},
      documentElement: { dataset: {} },
      getElementById: () => ({ setAttribute() {}, removeAttribute() {} }),
      addEventListener(name, fn) { events[name] = fn; }, dispatchEvent() {}
    },
    matchMedia: () => ({ matches: false }),
    MutationObserver: class { constructor(fn) { events.render = fn; } observe() {} }
  });
  const open = show;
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

});

test('split fallback filters stay with the opening tab and anchor across scroll and redraw', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const source = ['macosFilter', 'macosPanels'].map(name =>
    fs.readFileSync(require.resolve('../../src/electron/renderer/platform/macos/' + name), 'utf8')
      .replace(/^import .*$/gm, '').replaceAll('export function', 'function')).join('\n');
  const events = {};
  const observed = new Set();
  let tab = 'models', y = 60, expanded, focused = 0;
  const button = {
    closest: () => null,
    getBoundingClientRect: () => ({ x: 320, y, left: 320, right: 420, top: y, bottom: y + 30, width: 100, height: 30 }),
    setAttribute(name, value) { if (name === 'aria-expanded') expanded = value; }
  };
  const content = {
    querySelector: selector => selector === '.usage-tabpanel' ? { getAttribute: () => tab } : button,
    addEventListener(type, fn) { events[type] = fn; }
  };
  const rangePopover = { querySelector: () => ({ append() {} }), classList: { contains: () => true } };
  const document = {
    body: {},
    getElementById: id => ({ content, rangePopover })[id],
    createElement: () => ({ setAttribute() {} }),
    querySelector: () => ({ addEventListener() {} }),
    addEventListener(type, fn) { events[type] = fn; }
  };
  vm.runInNewContext(source + '\ninstallMacPanels({}, { nativeOverlays: false, own() {} })', {
    document, window: { addEventListener() {} }, queueMicrotask, innerWidth: 700, innerHeight: 720,
    installRangeCalendar: () => () => {},
    MutationObserver: class { observe() {} },
    ResizeObserver: class {
      observe(node) { observed.add(node); }
      unobserve(node) { observed.delete(node); }
    }
  });
  async function show(previous) {
    if (previous) {
      previous.isConnected = false;
      events['workspace-rendered']();
    }
    const panel = {
      id: 'analysis-filter-panel', isConnected: true, open: true, dataset: previous ? { resumed: '' } : {},
      style: { setProperty() {} }, offsetWidth: 200, offsetHeight: 120,
      matches: () => panel.open, hasAttribute: name => name === 'data-resumed' && 'resumed' in panel.dataset,
      setAttribute(name) { panel[name] = true; }, removeAttribute(name) { delete panel[name]; },
      querySelectorAll: () => [], querySelector: () => ({ focus() { focused++; } }),
      hidePopover() {
        events.beforetoggle({ target: panel, newState: 'closed' });
        panel.open = false;
      }
    };
    events.beforetoggle({ target: panel, newState: 'open', preventDefault() { panel.open = false; } });
    await Promise.resolve();
    if (previous) assert.equal(observed.has(previous), false);
    return panel;
  }
  const first = await show();
  y += 0.5;
  events.scroll();
  assert.ok(first.open);
  const same = await show(first);
  assert.ok(same.open);
  assert.equal(focused, 1, 'resuming must not steal keyboard focus');
  tab = 'tools';
  const changed = await show(same);
  assert.equal(changed.open, false);
  assert.equal(expanded, 'false');
  let cancelled = false;
  events.beforetoggle({
    newState: 'open', target: { matches: () => true, closest: () => changed },
    preventDefault() { cancelled = true; }
  });
  assert.ok(cancelled, 'a listbox cannot reopen over a closed parent');
  const moved = await show();
  let menuOpen = true;
  moved.querySelectorAll = selector => {
    assert.equal(selector, 'fluent-listbox:popover-open');
    return [{ hidePopover() { menuOpen = false; } }];
  };
  y -= 300;
  events.scroll();
  assert.equal(moved.open, false);
  assert.equal(menuOpen, false);
  assert.ok(moved['data-anchor-lost']);
  assert.equal(observed.has(moved), false);
  assert.equal(expanded, 'false');
  y = 60;
  const list = {
    isConnected: true, open: true,
    matches: selector => selector === 'fluent-listbox' || list.open,
    closest: selector => selector === 'fluent-dropdown' ? button : null,
    setAttribute(name) { list[name] = true; }, removeAttribute() {},
    hidePopover() {
      list.open = false;
      events.beforetoggle({ target: list, newState: 'closed' });
    }
  };
  events.beforetoggle({ target: list, newState: 'open' });
  await Promise.resolve();
  events.scroll();
  assert.ok(list.open, 'scrolling options with a stationary trigger keeps the menu open');
  y -= 300;
  events.scroll();
  assert.equal(list.open, false);
  assert.ok(list['data-anchor-lost']);
});

test('split native dropdowns ignore cancelled opens and late replies to lost anchors', async t => {
  const { installMacPopups } = require('../../src/electron/renderer/platform/macos/macosPopups.js');
  const original = global.document;
  t.after(() => {
    if (original === undefined) delete global.document;
    else global.document = original;
  });
  let closed = false, y = 70, finish, beforeToggle;
  const attributes = new Map();
  const effects = [];
  const options = ['First', 'Second'].map((textContent, index) => ({ textContent, selected: !index, isConnected: true }));
  const trigger = {
    isConnected: true, enabledOptions: options,
    closest: selector => closed && selector.includes('#analysis-filter-panel') ? {} : null,
    getBoundingClientRect: () => ({ x: 50, left: 50, y, top: y, width: 120, height: 26 }),
    hasAttribute: name => attributes.has(name),
    getAttribute: name => attributes.get(name) ?? null,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: name => attributes.delete(name),
    focus: () => effects.push('focus'),
    selectOption: index => effects.push(index)
  };
  const target = {
    matches: selector => selector === 'fluent-listbox',
    closest: () => trigger, querySelectorAll: () => options,
    showPopover: () => effects.push('fallback')
  };
  global.document = {
    body: {},
    getElementById: () => trigger,
    addEventListener(type, listener) { if (type === 'beforetoggle') beforeToggle = listener; },
    dispatchEvent(event) { effects.push(event.type); }
  };
  t.after(installMacPopups({
    showWindowPopup: () => new Promise(resolve => { finish = resolve; })
  }));
  const open = (defaultPrevented = false) => beforeToggle({
    type: 'beforetoggle', newState: 'open', target, defaultPrevented, cancelable: true,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}
  });
  open(true);
  assert.equal(finish, undefined);
  closed = true;
  open();
  assert.equal(finish, undefined);
  async function reply(result, move = 0, close = false) {
    closed = false;
    finish = undefined;
    open();
    assert.ok(attributes.has('data-popup-open'));
    y += move;
    closed = close;
    finish(result);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(attributes.size, 0);
    return effects.splice(0);
  }
  assert.deepEqual(await reply(1, 0, true), ['toggle']);
  assert.deepEqual(await reply(null, 300), ['toggle']);
  assert.deepEqual(await reply(-1, -300), ['toggle']);
  assert.deepEqual(await reply(1, 0.5), [1, 'toggle']);
  assert.deepEqual(await reply(null), ['fallback', 'toggle']);
  assert.deepEqual(await reply(-1), ['focus', 'toggle']);
});

test('Mac contextual commands target the clicked model and reject a retired row', async t => {
  const { installMacPopups } = require('../../src/electron/renderer/platform/macos/macosPopups');
  const { configureViewContext } = require('../../src/shared-ui/core/viewContext');
  const { bindWorkspaceActions } = require('../../src/shared-ui/core/presentation');
  const previous = global.document;
  t.after(() => { global.document = previous; });
  const events = {};
  global.document = {
    addEventListener(type, callback) { events[type] = callback; },
    getElementById() { return null; }, dispatchEvent() {}
  };
  const calls = [];
  configureViewContext({ tr: key => key });
  bindWorkspaceActions({
    selectRecord: (...args) => calls.push(args),
    toggleComparison: model => calls.push(['compare', model]),
    selectListRow: row => calls.push(['device', row.selectDevice])
  });
  const node = {
    dataset: { selectModel: 'second' }, isConnected: true,
    closest: selector => selector.includes('.model-data-row') ? row : null,
    getBoundingClientRect: () => ({ x: 2, y: 4, width: 105, height: 30 }),
    getAttribute: () => null, setAttribute() {}, removeAttribute() {}
  };
  const compare = { isConnected: true, dataset: { compareModel: 'second' }, checked: false };
  const row = { querySelector: selector => selector.startsWith('input') ? compare : node, querySelectorAll: () => [] };
  let request, finish;
  t.after(installMacPopups({ showWindowPopup: data => {
    request = data;
    return new Promise(resolve => { finish = resolve; });
  } }));
  async function choose(index, retire = false) {
    events.contextmenu({ type: 'contextmenu', target: node, button: 2,
      clientX: 55, clientY: 24, cancelable: true, preventDefault() {} });
    if (retire) node.isConnected = false;
    finish(index);
    await new Promise(resolve => setImmediate(resolve));
  }
  await choose(0);
  assert.deepEqual([request.x, request.y, request.selected], [55, 24, -1]);
  assert.deepEqual(request.items.map(item => item.label), ['usage.details', 'analysis.addCompare']);
  await choose(1);
  compare.disabled = true;
  await choose(1);
  assert.equal(request.items[1].disabled, true);
  node.dataset = { selectDevice: 'pc' };
  await choose(0);
  assert.equal(request.items.length, 1);
  await choose(0, true);
  assert.deepEqual(calls, [['models', 'second'], ['compare', 'second'], ['device', 'pc']]);
});
