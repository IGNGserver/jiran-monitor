'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/platform/macos/workspace.js'), 'utf8') + '\n' +
  fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/themes/macos-liquid-glass/toolbar.js'), 'utf8').replace(/^import .*$/m, '');

test('compact reading adjustments follow the macOS 27 switch even without a new render', () => {
  let split = false;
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
    body: { hasAttribute: name => split && name === 'data-macos27-style' },
    querySelector: () => main, getElementById: id => id === 'content' ? content : null,
    createElement: tag => ({ tag, toggleAttribute: strip.toggleAttribute }), addEventListener() {}
  };
  vm.runInNewContext(source.replaceAll('export function', 'function') + '\ninstallMacWorkspace()', {
    document, matchMedia: () => ({ matches: false, addEventListener() {} }),
    MutationObserver: class { constructor(fn) { handlers.style = fn; } observe() {} }
  });
  handlers['workspace-rendered']();
  assert.equal(strip['data-long-figure'], undefined);
  assert.equal(label.childElementCount, 0);
  assert.equal(title['data-scrolled'], false);
  split = true;
  handlers.style();
  assert.equal(strip['data-long-figure'], true);
  assert.equal(title['data-scrolled'], true);
  value.textContent = '1,234';
  handlers['workspace-rendered']();
  assert.equal(strip['data-long-figure'], false);
  assert.equal(label.childElementCount, 1);
  split = false;
  handlers.style();
  assert.equal(strip['data-long-figure'], undefined);
  assert.equal(label.childElementCount, 0);
  assert.equal(title['data-scrolled'], false);
});

function mountToolbar(split, { compact = false, attach = Object.keys, motion, reduce = false, menu, prefs, trends } = {}) {
  const handlers = {};
  const frames = [];
  const sent = [];
  const flags = new Set(split ? ['data-macos27-style'] : ['data-native-glass-sidebar']);
  const main = {
    scrollTop: 0,
    style: { getPropertyValue(key) { return this[key] || ''; }, setProperty(key, value) { this[key] = value; } },
    closest: () => !compact,
    getBoundingClientRect: () => ({ top: 100, bottom: 720, left: 0, right: 1040 }),
    addEventListener(type, fn) { handlers[type] = fn; }
  };
  const control = {
    isConnected: true, setAttribute() {}, removeAttribute() {},
    matches: () => false, closest: () => null, checked: true,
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
    menuToggle: menu,
    '.main': main, '.model-compare-bar': bar, 'fluent-switch[name="modelCompare"]': control,
    periodTabs: { classList: { contains: () => true } }, label: { textContent: 'Compare' }
  };
  const querySelector = selector => selector.startsWith('fluent-switch,') ? control : nodes[selector];
  nodes.content = { querySelector, addEventListener: main.addEventListener };
  const document = {
    body: {
      dataset: { windowSurface: 'liquid-glass' },
      hasAttribute: key => flags.has(key), setAttribute: key => flags.add(key),
      removeAttribute: key => flags.delete(key),
      toggleAttribute: (key, on) => on ? flags.add(key) : flags.delete(key)
    },
    documentElement: { dataset: { motion } }, querySelector, querySelectorAll: () => [],
    getElementById: querySelector, addEventListener() {}
  };
  const bridge = {
    onDeviceMenuTracking() {}, onToolbarAction(fn) { handlers.action = fn; },
    async setGlassToolbar(next) { sent.push(next); return attach(next); }
  };
  const install = vm.runInNewContext(source.replaceAll('export function', 'function') + '\ninstallGlassToolbar', {
    dispatchAction: name => { if (name === 'toggleNavigation') menu.click(); },
    document, window: { addEventListener() {} }, innerWidth: 1040, innerHeight: 720,
    matchMedia: query => ({ matches: reduce && query.includes('reduced-motion'), addEventListener() {} }),
    getComputedStyle: element => element,
    MutationObserver: class { observe() {} }, ResizeObserver: class { observe() {} unobserve() {} },
    requestAnimationFrame: fn => frames.push(fn), cancelAnimationFrame: () => frames.pop(),
    clearTimeout() {}, setTimeout() {}
  });
  const report = install(bridge, () => true, () => {}, () => {}, {}, prefs);
  const flush = async () => {
    assert.equal(frames.length, 1);
    frames.shift()();
    await new Promise(resolve => setImmediate(resolve));
    return Object.keys(sent.at(-1)).sort();
  };
  report();
  return {
    flush, flags, sent, main, frames, report, action: handlers.action, end: handlers.scrollend,
    scroll(y) { main.scrollTop = y; handlers.scroll(); },
    leaveModels() {
      delete nodes['fluent-switch[name="modelCompare"]'];
      delete nodes['.model-compare-bar'];
      handlers['workspace-rendered']({ detail: { quiet: false } });
    }
  };
}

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

test('unified navigation keeps immediate preference writes and frame-based toolbar updates', async () => {
  const saved = [];
  const prefs = { save: patch => saved.push(patch) };
  const toolbar = mountToolbar(false, { prefs });
  await toolbar.flush();
  prefs.save({ usageTab: 'tools' });
  prefs.save({ view: 'usage' });
  toolbar.leaveModels();
  assert.equal(saved.length, 2);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(toolbar.sent.length, 1);
});

test('compact split title clips scrolling controls and forwards the navigation action to the drawer', async () => {
  let clicks = 0;
  let focused = false;
  const menu = {
    isConnected: true, setAttribute() {}, removeAttribute() {},
    getAttribute: () => 'Menu', matches: () => focused, closest: () => null,
    clientWidth: 32, scrollWidth: 32, click() { clicks++; },
    getBoundingClientRect: () => ({ x: 96, y: 112, width: 32, height: 32 })
  };
  const { flush, scroll, action } = mountToolbar(true, { compact: true, menu });
  assert.deepEqual(await flush(), ['compare', 'comparebar', 'navigation']);
  scroll(93); // Compare starts one point behind the sticky title.
  assert.deepEqual(await flush(), ['comparebar', 'navigation']);
  action('navigation');
  assert.equal(clicks, 1);
  focused = true;
  scroll(92);
  assert.deepEqual(await flush(), ['compare', 'comparebar']);
  action('navigation');
  assert.equal(clicks, 1);
  focused = false;
  assert.deepEqual(await mountToolbar(false, { compact: true, menu }).flush(), ['compare']);
  assert.deepEqual(await mountToolbar(true, { menu }).flush(), ['compare', 'comparebar']);
});

test('split Mac toolbar respects system Reduce Motion even when the app allows motion', async () => {
  for (const split of [true, false]) {
    const { flush, sent } = mountToolbar(split, { motion: 'full', reduce: true });
    await flush();
    assert.equal(sent[0].comparebar.interactive, !split);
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

test('unified Mac toolbar still hands scrolling controls back until scrollend', async () => {
  const { flush, scroll, end } = mountToolbar(false);
  assert.deepEqual(await flush(), ['compare', 'comparebar']);
  scroll(10);
  assert.deepEqual(await flush(), []);
  end();
  assert.deepEqual(await flush(), ['compare', 'comparebar']);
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
