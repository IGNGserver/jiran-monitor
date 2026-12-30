'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const workspace = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/platform/macos/workspace.js'), 'utf8');
const source = workspace + '\n' +
  fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/themes/macos-liquid-glass/toolbar.js'), 'utf8').replace(/^import .*$/gm, '');

test('compact reading adjustments follow the figures on every workspace render', async () => {
  const handlers = {};
  const value = { textContent: '1,234,567,890,123' };
  const strip = {
    querySelectorAll: () => [value],
    toggleAttribute(name, on) { this[name] = on; },
    removeAttribute(name) { delete this[name]; }
  };
  const label = {
    textContent: 'personal.workspace@example.test', childElementCount: 0,
    replaceChildren(before, gap, after) {
      assert.equal(before + after, this.textContent);
      assert.equal(after, '@example.test');
      assert.equal(gap.tag, 'wbr');
      this.childElementCount++;
      gap.remove = () => { this.childElementCount--; };
      this.gap = gap;
    }
  };
  const content = {
    addEventListener(type, fn) { handlers[type] = fn; },
    querySelectorAll(selector) {
      if (selector.startsWith('.usage-metric-strip')) return [strip];
      if (selector === 'wbr.mac-account-break') return [label.gap];
      return [label, { textContent: 'Local' }];
    }
  };
  const title = { toggleAttribute: strip.toggleAttribute };
  const main = { scrollTop: 8, querySelector: () => title, addEventListener: content.addEventListener };
  const document = {
    body: {},
    querySelector: () => main, getElementById: id => id === 'content' ? content : null,
    createElement: tag => ({ tag, toggleAttribute: strip.toggleAttribute }), addEventListener() {}
  };
  vm.runInNewContext(source.replaceAll('export function', 'function') + '\ninstallMacWorkspace()', {
    document, window: { addEventListener() {} }, queueMicrotask, matchMedia: () => ({ matches: false, addEventListener() {} }),
    MutationObserver: class { constructor(fn) { handlers.style = fn; } observe() {} }
  });
  handlers['workspace-rendered']();
  assert.equal(strip['data-long-figure'], true);
  assert.equal(title['data-scrolled'], true);
  value.textContent = '1,234';
  handlers['workspace-rendered']();
  assert.equal(strip['data-long-figure'], false);
  assert.equal(label.childElementCount, 1);
  handlers['workspace-rendered']({ detail: { quiet: false } });
  main.scrollTop = 0;
  await Promise.resolve();
  assert.equal(title['data-scrolled'], false, 'no stale divider after same-turn scroll restoration');

});

test('split Settings cancels pending scroll restoration and clears the divider before measuring controls', () => {
  const events = {};
  const content = { addEventListener(type, callback) { events[type] = callback; } };
  const title = { toggleAttribute(name, value) { this[name] = value; } };
  const main = { ...content, scrollTop: 400, querySelector: () => title };
  let retired = 0;
  const document = {
    body: {},
    addEventListener() {}, querySelector: () => main, createElement: () => ({ ...title }),
    getElementById: id => id === 'content' ? content : null
  };
  vm.runInNewContext(workspace.replaceAll('export function', 'function') + '\ninstallMacWorkspace(retire)', {
    document, window: { addEventListener() {} }, retire: () => { retired++; }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    MutationObserver: class { observe() {} }
  });
  events.scroll();
  assert.equal(title['data-scrolled'], true);
  events['settings-section-change']();
  assert.equal(retired, 1);
  assert.equal(main.scrollTop, 0);
  assert.equal(title['data-scrolled'], false);
});

test('split navigation hands off focus at the breakpoint and reveals links clipped by sync details', () => {
  const changes = [];
  const wide = { matches: true, addEventListener: (_, fn) => changes.push(fn) };
  const resize = matches => {
    wide.matches = matches;
    for (const change of changes) change(wide);
  };
  const stub = {
    moveBefore() {}, append() {}, addEventListener() {}, toggleAttribute() {},
    before(node) { node.isConnected = true; },
    remove() { this.isConnected = false; },
    focus() { document.activeElement = this; }
  };
  const main = { ...stub, querySelector: () => stub, scrollTop: 240 };
  let reveals = 0;
  const current = {
    ...stub,
    scrollIntoView(options) {
      assert.equal(options.container, 'nearest');
      assert.equal(options.behavior, 'instant');
      reveals++;
    }
  };
  const primaryNav = {
    ...stub, contains: node => node === current, scrollHeight: 211, clientHeight: 117,
    querySelector: selector => selector === '[aria-current="page"]' ? current : null
  };
  const menuToggle = { ...stub, id: 'menuToggle' };
  const status = { ...stub };
  const navigationPane = { ...stub, contains: node => node === status || node === current };
  const document = {
    activeElement: menuToggle,
    body: { dataset: {}, hasAttribute: () => false },
    documentElement: {}, addEventListener() {}, querySelector: () => main,
    getElementById: id => ({ menuToggle, navigationPane, primaryNav, content: stub })[id],
    createElement: () => ({ ...stub, parentNode: stub })
  };
  let resized, beforeMediaChange;
  const sidebar = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/themes/macos-liquid-glass/sidebar.js'), 'utf8');
  vm.runInNewContext((workspace + '\n' + sidebar.replace(/^import .*$/gm, '')).replaceAll('export function', 'function')
    + '\ninstallMacWorkspace(); observeLiquidGlassSidebar({}, () => {})', {
    document, matchMedia: () => wide, window: {
      matchMedia: () => stub, addEventListener(type, fn) { if (type === 'resize') beforeMediaChange ??= fn; }
    },
    installGlassToolbar: () => () => {},
    MutationObserver: class { observe() {} },
    ResizeObserver: class { constructor(fn) { resized = fn; } observe() {} }
  });
  assert.equal(document.activeElement, menuToggle, 'initial layout does not take focus');
  status.focus();
  wide.matches = false;
  beforeMediaChange();
  assert.equal(document.activeElement, menuToggle, 'resize transfers focus before the media query callback');
  resize(false);
  assert.equal(document.activeElement, menuToggle);
  navigationPane.inert = true;
  resize(true);
  assert.equal(navigationPane.inert, false);
  assert.equal(document.activeElement, current);
  resized([{ target: navigationPane }]);
  assert.equal(reveals, 0);
  resized([{ target: primaryNav }]);
  assert.equal(reveals, 1);
  main.focus();
  resize(false);
  resize(true);
  resized([{ target: primaryNav }]);
  assert.equal(document.activeElement, main);
  assert.equal(reveals, 1);

});

function mountToolbar(sidebar, { compact = false, attach = Object.keys, move, motion, reduce = false, menu, prefs, trends, timers } = {}) {
  const handlers = {};
  const frames = [];
  const covers = [];
  const observed = new Map();
  const actions = [];
  const sent = [];
  let pendingControls;
  const flags = new Set(sidebar ? ['data-native-glass-sidebar'] : []);
  const main = {
    scrollTop: 0,
    style: { getPropertyValue(key) { return this[key] || ''; }, setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } },
    closest: () => !compact,
    getBoundingClientRect: () => ({ top: 100, bottom: 720, left: 0, right: 1040 }),
    addEventListener(type, fn) { handlers[type] = fn; }
  };
  const control = {
    isConnected: true, setAttribute() {}, removeAttribute() {},
    matches: () => false, closest: () => null, checked: true, hasAttribute: () => false,
    getAttribute: () => 'label', clientWidth: 54, scrollWidth: 54,
    getBoundingClientRect() {
      const y = 250 - main.scrollTop;
      return { x: 340, y, top: y, bottom: y + 24, left: 340, right: 394, width: 54, height: 24 };
    }
  };
  const bar = {
    ...control, querySelectorAll: () => [], querySelector: () => ({ textContent: 'Compare' }),
    getBoundingClientRect: () => ({ x: 200, y: 650, left: 200, right: 610, top: 650, bottom: 700, width: 410, height: 50 })
  };
  const nodes = {
    '.trends-toolbar': trends,
    '.topbar': { getBoundingClientRect: () => ({ bottom: 158 }) },
    menuToggle: menu, customRangeBtn: { classList: { contains: () => true } },
    '.main': main, '.model-compare-bar': bar, 'fluent-switch[name="modelCompare"]': control,
    periodTabs: { classList: { contains: () => true } }, label: { textContent: 'Compare' }
  };
  const querySelector = selector => selector.startsWith('fluent-switch,') ? control : nodes[selector];
  nodes.content = { querySelector, addEventListener: main.addEventListener };
  const document = {
    body: {
      dataset: { windowSurface: 'liquid-glass' },
      hasAttribute: key => flags.has(key),
      setAttribute(key, value) {
        flags.add(key);
        if (key === 'data-mac-pending-controls') pendingControls = value;
      },
      removeAttribute(key) {
        flags.delete(key);
        if (key === 'data-mac-pending-controls') pendingControls = undefined;
      },
      toggleAttribute: (key, on) => on ? flags.add(key) : flags.delete(key)
    },
    documentElement: { dataset: { motion } }, querySelector, querySelectorAll: selector =>
      selector.includes('#analysis-filter-panel[popover]') ? covers : [],
    getElementById: querySelector, addEventListener(type, fn) { handlers[type] = fn; }
  };
  const bridge = {
    onDeviceMenuTracking() {}, onToolbarAction(fn) { handlers.action = fn; },
    moveGlassToolbar: move,
    async setGlassToolbar(next) { sent.push(structuredClone(next)); return attach(next); }
  };
  const install = vm.runInNewContext(source.replaceAll('export function', 'function') + '\ninstallGlassToolbar', {
    installWorkspaceControls: require('../../src/electron/renderer/themes/macos-liquid-glass/workspaceControls').installWorkspaceControls,
    dispatchAction: name => { actions.push(name); if (name === 'toggleNavigation') menu.click(); },
    document, queueMicrotask, window: { addEventListener() {} }, innerWidth: 1040, innerHeight: 720,
    matchMedia: query => ({ matches: reduce && query.includes('reduced-motion'), addEventListener() {} }),
    getComputedStyle: element => element,
    MutationObserver: class { observe() {} },
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; }
      observe(node) { observed.set(node, () => this.callback([{ target: node }])); }
      unobserve(node) { observed.delete(node); }
    },
    requestAnimationFrame: fn => frames.push(fn), cancelAnimationFrame: () => frames.pop(),
    clearTimeout() {}, setTimeout() {}, ...timers
  });
  const report = install(bridge, () => !main.inert, () => {}, () => {}, {}, prefs);
  const flush = async () => {
    assert.equal(frames.length, 1);
    frames.shift()();
    await new Promise(resolve => setImmediate(resolve));
    return Object.keys(sent.at(-1)).sort();
  };
  report();
  return {
    nodes, handlers, covers, observed, actions, flush, flags, sent, main, frames, report, action: handlers.action,
    pending: () => pendingControls?.split(' ') || [],
    scroll(y) { main.scrollTop = y; handlers.scroll(); },
    leaveModels() {
      delete nodes['fluent-switch[name="modelCompare"]'];
      delete nodes['.model-compare-bar'];
      handlers['workspace-rendered']({ detail: { quiet: false } });
    }
  };
}

test('reactivation retries rejected native controls but reuses a mounted toolbar', async () => {
  let available = false;
  const { report, flush, sent } = mountToolbar(true, {
    attach: next => available ? Object.keys(next) : []
  });
  await flush();
  assert.equal(report.needsRetry(), true);
  available = true;
  await report(report.needsRetry());
  assert.equal(report.needsRetry(), false);
  assert.equal(sent.length, 2);
  report(report.needsRetry());
  await flush();
  assert.equal(sent.length, 2, 'unchanged controls do not require another native attachment');
});

function mountThemePicker(sidebar) {
  const pending = new Set();
  const toolbar = mountToolbar(sidebar, { timers: {
    setTimeout(fn) { pending.add(fn); return fn; },
    clearTimeout(fn) { pending.delete(fn); }
  } });
  const options = ['system', 'dark', 'light'].map(value => ({ value, textContent: value, hasAttribute: () => false }));
  const field = {
    ...toolbar.nodes['fluent-switch[name="modelCompare"]'],
    dataset: {}, value: 'system', enabledOptions: options, querySelectorAll: () => options,
    getAttribute: key => key === 'name' ? 'theme' : 'Appearance'
  };
  toolbar.nodes['fluent-dropdown[name="theme"]'] = field;
  return { ...toolbar, field, pending };
}

test('a disabled picker keeps its native bezel without enabling unavailable options', async () => {
  const { flush, field, action, actions, report, sent } = mountThemePicker(true);
  const options = field.querySelectorAll('fluent-option');
  field.disabled = true;
  for (const option of options) option.disabled = true;
  await flush();
  assert.equal(sent.at(-1).theme.disabled, true);
  assert.equal(field.inert, true);
  action('theme', 'dark');
  assert.deepEqual(actions, []);

  field.disabled = false;
  options[0].disabled = false;
  report();
  await flush();
  assert.equal(sent.at(-1).theme, undefined);
  assert.ok(!field.inert);
  for (const option of options) option.disabled = false;
  report();
  await flush();
  assert.equal(sent.at(-1).theme.disabled, false);
  assert.equal(field.inert, true);
});

test('settings reconcile an unconfirmed native selection without waiting for another interaction', async () => {
  for (const sidebar of [false, true]) {
    const { flush, action, pending, sent, frames } = mountThemePicker(sidebar);
    await flush();
    assert.equal(sent.at(-1).theme.selected, 'system');
    action('theme', 'dark');
    await flush();
    assert.equal(sent.at(-1).theme.selected, 'dark');
    assert.equal(pending.size, 1);
    for (const expire of pending) expire();
    assert.equal(frames.length, 1);
    await flush();
    assert.equal(sent.at(-1).theme.selected, 'system');
  }
});

test('split settings keep the latest rapid selection and cancel its timeout on confirmation', async () => {
  const { flush, action, pending, sent, field, report } = mountThemePicker(true);
  await flush();
  action('theme', 'dark');
  action('theme', 'light');
  await flush();
  assert.equal(pending.size, 1);
  assert.equal(sent.at(-1).theme.selected, 'light');
  field.value = 'light';
  report();
  await flush();
  assert.equal(pending.size, 0);
  assert.equal(sent.length, 2);
});

test('AppKit fits overflowing segment labels with or without a native sidebar', async () => {
  for (const sidebar of [true, false]) {
    const toolbar = mountToolbar(sidebar);
    const group = {
      ...toolbar.nodes['fluent-switch[name="modelCompare"]'], value: 'year', scrollWidth: 200,
      querySelectorAll: () => ['all', 'year'].map(value => ({ value, closest: () => ({ textContent: value }) }))
    };
    toolbar.nodes['fluent-radio-group[name="activeDaysWindow"]'] = group;
    assert.equal((await toolbar.flush()).includes('activity'), true);
    assert.equal(Boolean(group.inert), true);
  }
});

test('stationary Trends menus skip scroll reports until the layout stops pinning the row', async () => {
  const trends = { offsetHeight: 131, position: 'sticky', isConnected: true };
  const toolbar = mountToolbar(true, { trends });
  await toolbar.flush();
  assert.equal(toolbar.main.style.getPropertyValue('--mac-tools-height'), '131px');
  assert.ok(toolbar.flags.has('data-mac-pinned-trends'));
  toolbar.scroll(47);
  toolbar.scroll(200);
  assert.equal(toolbar.frames.length, 0);
  trends.position = 'static';
  toolbar.report();
  await toolbar.flush();
  assert.equal(toolbar.main.style.getPropertyValue('--mac-tools-height'), '0px');
  assert.ok(!toolbar.flags.has('data-mac-pinned-trends'));
  toolbar.scroll(45);
  assert.equal(toolbar.frames.length, 1);
});

test('split navigation retires stale views before saving and ignores late mount replies', async () => {
  const order = [];
  let release;
  const prefs = { async save(patch) { order.push({ ...patch }); return 'saved'; } };
  const toolbar = mountToolbar(true, { prefs, attach(next) {
    order.push(Object.keys(next));
    if (next.compare) return new Promise(resolve => { release = () => resolve(Object.keys(next)); });
    return [];
  } });
  await toolbar.flush();
  toolbar.scroll(12);
  const result = prefs.save({ usageTab: 'tools', selectedModelId: '' });
  assert.equal(prefs.save({ view: 'usage', usageTab: 'tools' }), result);
  toolbar.leaveModels();
  assert.equal(await result, 'saved');
  assert.deepEqual(order, [['compare', 'comparebar'], [], { view: 'usage', usageTab: 'tools', selectedModelId: '' }]);
  release();
  await new Promise(resolve => setImmediate(resolve));
  for (const name of ['data-native-glass-compare', 'data-native-glass-comparebar', 'data-mac-pending-controls']) {
    assert.equal(toolbar.flags.has(name), false);
  }
});

test('compact split title clips scrolling controls and forwards the navigation action to the drawer', async () => {
  let clicks = 0;
  let focus = '';
  const menu = {
    isConnected: true, setAttribute() {}, removeAttribute() {},
    getAttribute: () => 'Menu', closest: () => null,
    matches: selector => selector === ':focus-visible' ? focus === 'keyboard' : selector === ':focus-within' && Boolean(focus),
    clientWidth: 32, scrollWidth: 32, click() { clicks++; },
    getBoundingClientRect: () => ({ x: 96, y: 112, width: 32, height: 32 })
  };
  const { flush, scroll, action } = mountToolbar(true, { compact: true, menu });
  assert.deepEqual(await flush(), ['compare', 'comparebar', 'navigation']);
  scroll(93); // Compare starts one point behind the sticky title.
  assert.deepEqual(await flush(), ['comparebar', 'navigation']);
  action('navigation');
  assert.equal(clicks, 1);
  focus = 'pointer';
  menu.inert = false;
  assert.deepEqual(await flush(), ['comparebar', 'navigation']);
  assert.equal(menu.inert, true, 'AppKit reclaims the pointer-focused trigger after a layout change');
  focus = 'keyboard';
  scroll(92);
  assert.deepEqual(await flush(), ['compare', 'comparebar']);
  action('navigation');
  assert.equal(clicks, 1);
  focus = '';
  assert.deepEqual(await mountToolbar(true, { menu }).flush(), ['compare', 'comparebar', 'navigation']);
});

test('split drawer releases native ownership before an immediate Escape or duplicate menu action', async () => {
  const menu = {
    isConnected: true, setAttribute() {}, removeAttribute() {},
    getAttribute: () => 'Menu', matches: () => false, closest: () => null,
    clientWidth: 32, scrollWidth: 32,
    click() { toolbar.main.inert = !toolbar.main.inert; },
    getBoundingClientRect: () => ({ x: 96, y: 112, width: 32, height: 32 })
  };
  const toolbar = mountToolbar(true, { compact: true, menu });
  await toolbar.flush();
  assert.equal(menu.inert, true);
  toolbar.action('navigation');
  assert.equal(menu.inert, false);
  assert.deepEqual(Object.keys(toolbar.sent.at(-1)), []);
  toolbar.action('navigation');
  assert.equal(toolbar.main.inert, true);
  assert.deepEqual(toolbar.actions, ['toggleNavigation']);
});

test('split Mac toolbar respects system Reduce Motion even when the app allows motion', async () => {
  for (const sidebar of [true, false]) {
    const { flush, sent } = mountToolbar(sidebar, { motion: 'full', reduce: true });
    await flush();
    assert.equal(sent[0].comparebar.interactive, false);
  }
});

test('split Mac toolbar follows a continuous scroll without handing off visible controls', async () => {
  const { flush, scroll, flags, sent } = mountToolbar(true);
  const both = ['compare', 'comparebar'];
  assert.deepEqual(await flush(), both);
  scroll(5);
  scroll(32);
  assert.deepEqual(await flush(), both);
  assert.equal(sent.at(-1).compare.y, 218);
  assert.ok(flags.has('data-native-glass-comparebar'));
  scroll(160);
  assert.deepEqual(await flush(), ['comparebar']);
  scroll(195);
  await flush();
  assert.equal(sent.length, 3, 'no duplicate IPC for a stationary comparison bar');
  scroll(20);
  assert.deepEqual(await flush(), both);
  assert.ok(!flags.has('data-mac-pending-controls'));
});

test('Overview scroll moves both native groups without re-reading labels or sending pinned controls', async () => {
  const moves = [];
  let reads = 0;
  const toolbar = mountToolbar(true, { move: async positions => { moves.push(positions); return true; } });
  const control = toolbar.nodes['fluent-switch[name="modelCompare"]'];
  delete toolbar.nodes['fluent-switch[name="modelCompare"]'];
  for (const [name, dy] of [['activeDaysWindow', 0], ['heatmapMetric', 60]]) {
    toolbar.nodes['fluent-radio-group[name="' + name + '"]'] = {
      ...control, value: 'one',
      querySelectorAll() {
        reads++;
        return ['one', 'two'].map(value => ({ value, closest: () => ({ textContent: value }) }));
      },
      getBoundingClientRect() {
        const r = control.getBoundingClientRect();
        return { ...r, y: r.y + dy, top: r.top + dy, bottom: r.bottom + dy };
      }
    };
  }
  await toolbar.flush();
  for (const y of [5, 30.5, 18, 0]) {
    toolbar.scroll(y + 4);
    toolbar.scroll(y);
    await toolbar.flush();
    assert.deepEqual(Object.keys(moves.at(-1)), ['activity', 'heatmap']);
    assert.equal(moves.at(-1).activity.y, 250 - y);
    assert.equal(moves.at(-1).heatmap.y, 310 - y);
    assert.equal(moves.at(-1).activity.items, undefined);
  }
  assert.equal(reads, 2);
  assert.equal(moves.length, 4);
  assert.equal(toolbar.sent.length, 1);
  toolbar.scroll(150.5);
  assert.deepEqual(await toolbar.flush(), ['comparebar', 'heatmap']);
  toolbar.scroll(150);
  assert.deepEqual(await toolbar.flush(), ['activity', 'comparebar', 'heatmap']);
  assert.equal(moves.length, 4, 'clipping and reattachment use the full ownership path');
});

test('a delayed move coalesces to the latest absolute position and cannot outlive its page', async () => {
  const moves = [];
  const toolbar = mountToolbar(true, { move: positions => new Promise(resolve => moves.push({ positions, resolve })) });
  await toolbar.flush();
  for (const y of [2, 19, 31, 4.5]) {
    toolbar.scroll(y);
    await toolbar.flush();
  }
  assert.equal(moves.length, 1);
  moves[0].resolve(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(moves.length, 2);
  assert.equal(moves[1].positions.compare.y, 245.5);
  toolbar.scroll(35);
  await toolbar.flush();
  toolbar.leaveModels();
  await new Promise(resolve => setImmediate(resolve));
  moves[1].resolve(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(toolbar.sent.at(-1), {});
  assert.equal(toolbar.sent.length, 2);
  assert.equal(moves.length, 2);
});

test('rejected moves, focused controls and content changes require a fresh attachment check', async () => {
  let calls = 0;
  const toolbar = mountToolbar(true, { move: async () => { calls++; return false; } });
  await toolbar.flush();
  toolbar.scroll(10);
  await toolbar.flush();
  assert.equal(toolbar.sent.at(-1).compare.y, 240);
  assert.equal(calls, 1);
  const control = toolbar.nodes['fluent-switch[name="modelCompare"]'];
  toolbar.scroll(15);
  control.checked = false;
  toolbar.report();
  await toolbar.flush();
  assert.equal(toolbar.sent.at(-1).compare.checked, false);
  control.matches = selector => selector === ':focus-within';
  toolbar.scroll(20);
  assert.deepEqual(await toolbar.flush(), ['comparebar']);
  assert.equal(calls, 1);
  assert.equal(control.inert, false);
});

test('compact split layout keeps the shared control visible after AppKit rejects its slot', async () => {
  const { flush, scroll, flags } = mountToolbar(true, { compact: true, attach: () => ['comparebar'] });
  assert.deepEqual(await flush(), ['compare', 'comparebar']);
  assert.equal(flags.has('data-native-glass-compare'), false);
  assert.equal(flags.has('data-native-glass-comparebar'), true);
  scroll(12);
  const second = flush();
  assert.equal(flags.has('data-mac-pending-controls'), false);
  await second;
});

test('split reading changes commit the next toolbar before persisting scope and detail changes', async () => {
  for (const key of ['period', 'selectedDeviceId', 'selectedToolId', 'analysisModel', 'trendsRange', 'modelSort']) {
    const saved = [];
    const prefs = { save: patch => saved.push(patch) };
    const toolbar = mountToolbar(true, { prefs });
    await toolbar.flush();
    const result = prefs.save({ [key]: 'next' });
    assert.equal(saved.length, 0, key);
    toolbar.leaveModels();
    await result;
    assert.deepEqual(Object.keys(toolbar.sent.at(-1)), []);
    assert.equal(saved[0][key], 'next');
    prefs.save({ theme: 'dark' });
    assert.equal(saved.length, 2, 'unrelated settings remain immediate');
  }
});

test('split clipping tracks fractional scroll across the last visible pixel in both directions', async () => {
  const toolbar = mountToolbar(true, { compact: true });
  await toolbar.flush();
  toolbar.scroll(92);
  assert.deepEqual(await toolbar.flush(), ['compare', 'comparebar']);
  toolbar.scroll(92.5);
  assert.deepEqual(await toolbar.flush(), ['comparebar']);
  toolbar.scroll(92);
  assert.deepEqual(await toolbar.flush(), ['compare', 'comparebar']);
});

test('a split comparison bar occludes only overlapping controls, even in renderer fallback', async () => {
  const toolbar = mountToolbar(true);
  const control = toolbar.nodes['fluent-switch[name="modelCompare"]'];
  const getBounds = control.getBoundingClientRect;
  control.getBoundingClientRect = () => ({ ...getBounds(), y: 640, top: 640, bottom: 664 });
  assert.deepEqual(await toolbar.flush(), ['comparebar']);
  control.getBoundingClientRect = getBounds;
  toolbar.report();
  assert.deepEqual(await toolbar.flush(), ['compare', 'comparebar']);
});

test('closing filters protect the covered area through display transition end or cancellation', async () => {
  for (const type of ['transitionend', 'transitioncancel']) {
    const toolbar = mountToolbar(true);
    toolbar.covers.push({ getBoundingClientRect: () => ({
      top: 200, bottom: 300, left: 200, right: 480, width: 280, height: 100
    }) });
    assert.deepEqual(await toolbar.flush(), ['comparebar']);
    const target = { matches: selector => selector.includes('#analysis-filter-panel') };
    toolbar.handlers[type]({ target, propertyName: 'opacity' });
    assert.equal(toolbar.frames.length, 0);
    toolbar.covers.length = 0;
    toolbar.handlers[type]({ target, propertyName: 'display' });
    assert.deepEqual(await toolbar.flush(), ['compare', 'comparebar']);
  }
});

test('a late split mount cannot make a newly focused switch inert', async () => {
  let release;
  const toolbar = mountToolbar(true, { attach(next) {
    if (!release) return new Promise(resolve => { release = () => resolve(Object.keys(next)); });
    return Object.keys(next);
  } });
  const control = toolbar.nodes['fluent-switch[name="modelCompare"]'];
  let focused = false;
  control.matches = selector => focused && selector === ':focus-within';
  await toolbar.flush();
  focused = true;
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!control.inert);
  assert.ok(!toolbar.pending().includes('compare'));
  assert.deepEqual(Object.keys(toolbar.sent.at(-1)), ['comparebar']);
  assert.ok(!toolbar.flags.has('data-native-glass-compare'));
  toolbar.action('compare', false);
  assert.deepEqual(toolbar.actions, []);
  focused = false;
  toolbar.handlers.focusout({ target: { closest: () => control } });
  await toolbar.flush();
  assert.equal(control.inert, true);
  assert.ok(toolbar.flags.has('data-native-glass-compare'));
});

test('a modal opened during split toolbar attachment retires the pending controls before the next frame', async () => {
  let release;
  const toolbar = mountToolbar(true, { attach(next) {
    if (!release) return new Promise(resolve => { release = () => resolve(Object.keys(next)); });
    return Object.keys(next);
  } });
  await toolbar.flush();
  toolbar.main.inert = true;
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(Object.keys(toolbar.sent.at(-1)), []);
  assert.deepEqual(toolbar.pending(), []);
  assert.ok(!toolbar.nodes['fluent-switch[name="modelCompare"]'].inert);
  assert.ok(!toolbar.flags.has('data-native-glass-comparebar'));
  toolbar.main.inert = false;
  toolbar.report();
  assert.deepEqual(await toolbar.flush(), ['compare', 'comparebar']);
  assert.equal(toolbar.nodes['fluent-switch[name="modelCompare"]'].inert, true);
});

test('a disabled settings switch stays native and rejects late toggle events', async () => {
  const toolbar = mountToolbar(true);
  const login = { ...toolbar.nodes['fluent-switch[name="modelCompare"]'], disabled: true };
  toolbar.nodes['fluent-switch[name="startAtLogin"]'] = login;
  await toolbar.flush();
  assert.equal(toolbar.sent.at(-1).login.disabled, true);
  assert.equal(login.inert, true);
  toolbar.action('login', false);
  assert.deepEqual(toolbar.actions, []);
  login.disabled = false;
  toolbar.report();
  await toolbar.flush();
  assert.equal(toolbar.sent.at(-1).login.disabled, false);
  assert.equal(login.inert, true);
  toolbar.action('login', false);
  assert.deepEqual(toolbar.actions, ['saveSetting']);
});

test('a hidden split section releases its switch on a late reply without dropping visible controls', async () => {
  let release;
  const toolbar = mountToolbar(true, { attach(next) {
    if (!release) return new Promise(resolve => { release = () => resolve(Object.keys(next)); });
    return Object.keys(next);
  } });
  const login = { ...toolbar.nodes['fluent-switch[name="modelCompare"]'] };
  toolbar.nodes['fluent-switch[name="startAtLogin"]'] = login;
  await toolbar.flush();
  assert.ok(toolbar.pending().includes('login'));
  login.closest = selector => selector.includes('[hidden]') ? {} : null;
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!login.inert);
  assert.deepEqual(toolbar.pending(), []);
  assert.deepEqual(Object.keys(toolbar.sent.at(-1)).sort(), ['compare', 'comparebar']);
});

test('toolbar ignores actions behind a modal or a newly hidden section', async () => {
  for (const sidebar of [true, false]) {
    const toolbar = mountToolbar(sidebar);
    const control = { ...toolbar.nodes['fluent-switch[name="modelCompare"]'] };
    toolbar.nodes['fluent-switch[name="startAtLogin"]'] = control;
    await toolbar.flush();
    toolbar.main.inert = true;
    toolbar.action('login', false);
    assert.deepEqual(toolbar.actions, []);
    toolbar.main.inert = false;
    control.closest = selector => selector.includes('[hidden]') ? {} : null;
    toolbar.action('login', false);
    assert.deepEqual(toolbar.actions, []);
    control.closest = () => null;
    toolbar.action('login', false);
    assert.deepEqual(toolbar.actions, ['saveSetting']);
  }
});

test('split slot replies and delayed actions never target detached DOM owners', async () => {
  let release;
  const toolbar = mountToolbar(true, { attach(next) {
    if (!release) return new Promise(resolve => { release = () => resolve(Object.keys(next)); });
    return Object.keys(next);
  } });
  await toolbar.flush();
  const selector = 'fluent-switch[name="modelCompare"]';
  const original = toolbar.nodes[selector];
  const replacement = { ...original };
  original.isConnected = false;
  toolbar.nodes[selector] = replacement;
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(replacement.inert, true);
  assert.equal(toolbar.flags.has('data-mac-pending-controls'), false);
  assert.equal(toolbar.flags.has('data-native-glass-compare'), true);
  toolbar.action('compare', false);
  assert.deepEqual(toolbar.actions, ['setCompareMode']);
  replacement.isConnected = false;
  toolbar.nodes[selector] = { ...replacement, isConnected: true, inert: false };
  toolbar.action('compare', false);
  assert.deepEqual(toolbar.actions, ['setCompareMode']);
});

test('a newly clipped period group gets its fallback without an extra native report', async () => {
  const toolbar = mountToolbar(true);
  await toolbar.flush();
  toolbar.nodes.periodTabs.classList.contains = () => false;
  toolbar.report();
  await toolbar.flush();
  assert.equal(toolbar.sent.length, 1);
  assert.ok(!toolbar.flags.has('data-native-glass-periods'));
  assert.ok(!toolbar.nodes.periodTabs.inert && !toolbar.pending().includes('periods'));
});

test('split scroll coalesces positions behind a slow bridge without delaying clipping or navigation', async () => {
  const replies = [];
  const bar = mountToolbar(true, { attach(layout) {
    return new Promise(resolve => replies.push(() => resolve(Object.keys(layout))));
  } });
  await bar.flush();
  for (let y = 2; y <= 90; y += 2) {
    bar.scroll(y);
    await bar.flush();
  }
  assert.equal(bar.sent.length, 1);
  replies.shift()();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(bar.sent.length, 2);
  assert.equal(bar.sent[1].compare.y, 160);
  bar.scroll(180);
  assert.deepEqual(await bar.flush(), ['comparebar']);
  bar.scroll(0);
  assert.deepEqual(await bar.flush(), ['compare', 'comparebar']);
  bar.scroll(25);
  await bar.flush();
  bar.leaveModels();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(Object.keys(bar.sent.at(-1)), []);
  const count = bar.sent.length;
  for (const reply of replies.reverse()) reply();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(bar.sent.length, count);
  for (const key of ['data-mac-pending-controls', 'data-native-glass-compare', 'data-native-glass-comparebar']) {
    assert.ok(!bar.flags.has(key));
  }
});

test('compact Usage tabs stay covered during native reattachment and recover on rejection', async () => {
  let reply;
  const toolbar = mountToolbar(true, { compact: true, attach: () => new Promise(resolve => { reply = resolve; }) });
  const tabs = {
    ...toolbar.nodes['fluent-switch[name="modelCompare"]'],
    querySelectorAll: () => [{ dataset: { usageTab: 'tools' }, textContent: 'Tools', classList: { contains: () => true } }]
  };
  toolbar.nodes['.usage-header-bar'] = {
    querySelector: selector => selector === '.page-tabs' ? tabs : null,
    getBoundingClientRect: () => ({ bottom: 150 })
  };
  await toolbar.flush();
  assert.ok(toolbar.pending().includes('usage'));
  toolbar.scroll(93);
  await toolbar.flush();
  assert.ok(!toolbar.pending().includes('usage'));
  toolbar.scroll(0);
  await toolbar.flush();
  assert.ok(toolbar.pending().includes('usage'));
  reply([]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(toolbar.pending(), []);
  assert.ok(!toolbar.flags.has('data-native-glass-usage'));
  assert.ok(!tabs.inert);
});

test('a second Usage click reaches the live tabs while the first selection is being acknowledged', async () => {
  let release;
  const toolbar = mountToolbar(true, { attach(layout) {
    if (layout.usage?.selected === 'tools') return new Promise(resolve => { release = () => resolve(Object.keys(layout)); });
    return Object.keys(layout);
  } });
  const group = selected => {
    const tabs = ['models', 'tools', 'sessions'].map(value => ({
      dataset: { usageTab: value }, textContent: value, classList: { contains: () => value === selected }
    }));
    const node = {
      ...toolbar.nodes['fluent-switch[name="modelCompare"]'], inert: false,
      querySelectorAll: () => tabs
    };
    toolbar.nodes['.usage-header-bar'] = {
      querySelector: selector => selector === '.page-tabs' ? node : null, querySelectorAll: () => tabs,
      getBoundingClientRect: () => ({ bottom: 150 })
    };
    return node;
  };
  const first = group('models');
  await toolbar.flush();
  toolbar.action('usage', 'tools');
  first.isConnected = false;
  const second = group('tools');
  toolbar.handlers['workspace-rendered']({ detail: { quiet: false } });
  await Promise.resolve();
  toolbar.action('usage', 'sessions');
  assert.deepEqual(toolbar.actions, ['selectUsageTab', 'selectUsageTab']);
  delete toolbar.nodes['.usage-header-bar'];
  second.isConnected = false;
  toolbar.leaveModels();
  await Promise.resolve();
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(toolbar.flags.has('data-native-glass-usage'), false);
});

test('split fallback menus cover their slots until the exit finishes or the menu is detached', async () => {
  for (const [kind, propertyName, targetKind] of [
    ['fluent-listbox', 'display', 'fluent-listbox'],
    ['.row-action-popover', 'content-visibility', '.row-action-menu']
  ]) {
    const toolbar = mountToolbar(true);
    let animating = true;
    const menu = {
      isConnected: true,
      matches: selector => selector.includes(kind),
      getAnimations: () => animating ? [{}] : [],
      getBoundingClientRect: () => ({ left: 305, right: 440, top: 200, bottom: 300, width: 135, height: 100 })
    };
    toolbar.covers.push(menu);
    assert.deepEqual(await toolbar.flush(), ['comparebar']);
    toolbar.covers.pop();
    toolbar.handlers.toggle();
    assert.deepEqual(await toolbar.flush(), ['comparebar']);
    const event = { target: { matches: selector => selector.includes(targetKind) }, propertyName };
    toolbar.covers.push(menu);
    toolbar.handlers.transitioncancel(event);
    assert.deepEqual(await toolbar.flush(), ['comparebar']);
    toolbar.covers.pop();
    animating = false;
    toolbar.handlers.transitionend(event);
    assert.deepEqual(await toolbar.flush(), ['compare', 'comparebar']);
    toolbar.covers.push(menu);
    toolbar.report();
    assert.deepEqual(await toolbar.flush(), ['comparebar']);
    toolbar.covers.pop();
    menu.isConnected = false;
    animating = true;
    toolbar.report();
    assert.deepEqual(await toolbar.flush(), ['compare', 'comparebar']);
  }
});

test('split menu resizes reconcile covered switches before paint and release detached menus', async () => {
  const toolbar = mountToolbar(true);
  let height = 100;
  const menu = {
    getBoundingClientRect: () => ({ left: 310, right: 422, top: 220, bottom: 220 + height, width: 112, height })
  };
  toolbar.covers.push(menu);
  assert.deepEqual(await toolbar.flush(), ['comparebar']);
  for (height of [12, 100, 0]) {
    toolbar.observed.get(menu)();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(Object.hasOwn(toolbar.sent.at(-1), 'compare'), height < 30);
    assert.equal(toolbar.frames.length, 0);
  }
  assert.equal(toolbar.observed.has(menu), false);

});

test('a split popover retires overlapping controls after placement without waiting for toggle', async () => {
  const toolbar = mountToolbar(true);
  await toolbar.flush();
  const menu = {
    matches: selector => selector.includes('fluent-listbox') || selector === ':popover-open',
    getBoundingClientRect: () => ({ left: 310, right: 422, top: 220, bottom: 300, width: 112, height: 80 })
  };
  const event = { target: menu, newState: 'open' };
  toolbar.handlers.beforetoggle({ ...event, defaultPrevented: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(toolbar.sent.length, 1);
  toolbar.handlers.beforetoggle(event);
  queueMicrotask(() => toolbar.covers.push(menu));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(Object.keys(toolbar.sent.at(-1)), ['comparebar']);
  assert.equal(toolbar.frames.length, 0);
});

test('split scroll retries respect navigation, background hydration and trackpad input', () => {
  const { presentation } = require('../../src/electron/renderer/themes/macos-liquid-glass/index.js');
  const app = fs.readFileSync(path.join(__dirname, '../../src/shared-ui/app.js'), 'utf8');
  let limit = 1200;
  let offset = 0;
  const main = { get scrollTop() { return offset; }, set scrollTop(top) { offset = Math.min(top, limit); } };
  const frames = [];
  const prefs = { view: 'usage', usageTab: 'models' };
  const context = {
    scrollRevision: 0, state: { prefs }, presentation: () => presentation, document: { querySelector: () => main },
    els: { content: { querySelector() {}, querySelectorAll: () => [] } },
    finishFluentRender() {}, restoreFormDrafts() {}, syncWebSettingsFormState() {},
    findActiveElement() {}, restoreScrollRegions() {}, requestAnimationFrame: fn => frames.push(fn)
  };
  vm.runInNewContext(app.slice(app.indexOf('function restoreScrollOffset'), app.indexOf('function syncWebSettingsFormState')), context);
  const restore = (top, quiet = false) => context.restoreRenderState({ mainScrollTop: top, quiet });
  restore(0);
  restore(900, true);
  assert.equal(offset, 900);
  prefs.usageTab = 'tools';
  restore(900);
  assert.equal(offset, 0, 'a different Usage tab starts at its heading');

  limit = 260;
  restore(900, true);
  prefs.view = 'trends';
  limit = 1200;
  restore(0);
  frames.shift()();
  assert.equal(offset, 0, 'a previous page cannot scroll the new one');

  limit = 260;
  restore(900, true);
  limit = 1200;
  restore(260, true);
  frames.shift()();
  assert.equal(offset, 900, 'a quiet update can finish loading the same page');

  limit = 260;
  restore(900, true);
  offset = 110;
  limit = 1200;
  frames.shift()();
  assert.equal(offset, 110, 'the user has already scrolled');


});
