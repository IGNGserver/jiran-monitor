'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/platform/macos/macosMotion.js'), 'utf8');

function workspace() {
  const events = {};
  const effects = [];
  const state = { tab: 'tools', selected: 'one', detail: false, split: true };
  const element = id => ({
    id,
    querySelectorAll(selector) {
      assert.ok(selector.includes('.panel-title'));
      assert.ok(!selector.split(', ').includes('.panel'));
      return state.regions || [reading(id + '-title')];
    }
  });
  const reading = (id, { inside, contains } = {}) => ({
    id,
    closest: selector => inside && selector.includes(inside),
    querySelector: selector => contains && selector.includes(contains),
    animate(frames, options) {
      assert.ok(frames.every(frame => Object.keys(frame).join() === 'opacity'));
      assert.ok(options.duration > 0 && options.duration < 200);
      const animation = { id, frames, options, cancel() { this.cancelled = true; } };
      effects.push(animation);
      return animation;
    }
  });
  const panel = {
    ...element('usage'),
    getAttribute: () => state.tab,
    querySelector: selector => state.detail && selector.includes(state.tab === 'sessions' ? '.session-detail-view' : '.model-detail-view')
  };
  const content = {
    ...element('content'),
    contains: target => target === content,
    addEventListener(name, callback) { events[name] = callback; },
    querySelector(selector) {
      if (selector === '.usage-tabpanel') return panel;
      if (selector.includes('data-select-tool')) return { dataset: { selectTool: state.selected } };
      if (selector.includes('.devices-layout')) return element('detail');
      if (selector.includes('.settings-sections')) return element('general');
      return null;
    }
  };
  const system = { matches: false, addEventListener(_, callback) { events.system = callback; } };
  const contrast = { matches: false, addEventListener(_, callback) { events.contrast = callback; } };
  const dataset = {};
  const tip = { classList: new Set() };
  tip.classList.contains = key => tip.classList.has(key);
  const listeners = { addEventListener(name, callback) { events[name] = callback; } };
  let now = 0;
  vm.runInNewContext(source.replace('export function', 'function') + '\ninstallMacMotion();', {
    performance: { now: () => state.now ?? (now += 200) },
    window: listeners,
    document: { ...listeners, body: { dataset: { windowSurface: 'liquid-glass' }, hasAttribute: name => state.split && name === 'data-macos27-style' }, getElementById: id => id === 'chartTip' ? tip : content, documentElement: { dataset } },
    matchMedia(query) {
      if (query.includes('prefers-reduced-motion')) return system;
      assert.match(query, /prefers-contrast: more/);
      assert.match(query, /prefers-reduced-transparency: reduce/);
      return contrast;
    },
    MutationObserver: class {
      constructor(callback) { events.preference = callback; }
      observe() {}
    }
  });
  const render = (view, quiet = false) => events['workspace-rendered']({ detail: { view, quiet } });
  const section = id => events['settings-section-change']({ target: element(id) });
  return { tip, effects, events, state, system, contrast, dataset, render, section, reading };
}

test('increased contrast keeps reading text at full opacity across page changes', () => {
  const { effects, render, events, contrast } = workspace();
  render('overview');
  render('devices');
  contrast.matches = true;
  events.contrast();
  assert.equal(effects[0].cancelled, true);
  render('usage');
  assert.equal(effects.length, 1);
  contrast.matches = false;
  events.contrast();
  render('trends');
  assert.equal(effects.length, 2);
});

test('Mac reading transitions follow navigation without replaying on refresh or repeated selection', () => {
  const { effects, state, render, section } = workspace();
  render('overview');
  render('usage');
  state.selected = 'two';
  render('usage', true);
  render('usage');
  assert.deepEqual(effects.map(effect => effect.id), ['usage-title']);
  state.selected = 'one';
  render('usage');
  assert.equal(effects[0].cancelled, true);
  effects[0].onfinish();
  state.tab = 'models';
  render('usage');
  assert.equal(effects[1].cancelled, true);
  state.detail = true;
  render('usage');
  state.detail = false;
  render('usage');
  render('settings');
  section('general');
  section('display');
  section('display');
  assert.deepEqual(effects.map(effect => effect.id), [
    'usage-title', 'detail-title', 'usage-title', 'usage-title', 'usage-title', 'content-title', 'display-title'
  ]);
});

test('session detail uses the same reading transition as models only on entry and return', () => {
  const { effects, state, render } = workspace();
  state.tab = 'sessions';
  render('usage');
  state.detail = true;
  render('usage');
  render('usage', true);
  assert.equal(effects.length, 1);
  state.detail = false;
  render('usage');
  assert.equal(effects.length, 2);
});

test('split motion leaves pinned chrome opaque and cancels all reading fades together', () => {
  const { effects, state, render, events, system, reading } = workspace();
  render('usage');
  state.tab = 'models';
  state.regions = [
    reading('metrics'), reading('pinned', { inside: '.model-toolbar' }),
    reading('hidden', { inside: '[hidden]' }), reading('focus', { inside: ':focus' }),
    reading('switch', { contains: 'fluent-switch' }), reading('results')
  ];
  render('usage');
  render('usage', true);
  assert.deepEqual(effects.map(effect => effect.id), ['metrics', 'results']);
  system.matches = true;
  events.system();
  assert.ok(effects.every(effect => effect.cancelled));
});

test('rapid navigation keeps text legible and leaving split mode stops an active fade', () => {
  const { effects, render, state, events } = workspace();
  render('overview');
  render('usage');
  render('settings');
  assert.ok(effects[1].frames[0].opacity > effects[0].frames[0].opacity);
  assert.ok(effects[1].options.duration < effects[0].options.duration);
  state.split = false;
  events.preference();
  assert.equal(effects[1].cancelled, true);
  render('devices');
  assert.equal(effects.length, 2);
});

test('Mac transitions stop immediately when motion is reduced in macOS or the app', () => {
  const { effects, render, system, events, dataset } = workspace();
  render('overview');
  render('devices');
  dataset.motion = 'full';
  system.matches = true;
  events.system();
  assert.equal(effects[0].cancelled, true);
  render('usage');
  assert.equal(effects.length, 1);
  system.matches = false;
  events.system();
  render('devices');
  dataset.motion = 'reduce';
  events.preference();
  assert.equal(effects[1].cancelled, true);
  render('settings');
  assert.equal(effects.length, 2);
});

test('split chart tips retire with their hit target even without a pointer move', () => {
  const { tip, events, state, render } = workspace();
  const target = { closest: () => ({ contains: node => node === target }) };
  const hidden = () => tip.classList.contains('hidden');
  events.pointerout({ target, relatedTarget: target });
  events.keydown({ key: 'Tab' });
  assert.equal(hidden(), false);
  const dismissals = [
    () => events.pointerout({ target, relatedTarget: null }),
    () => events.keydown({ key: 'Escape' }), () => events.scroll({ target }), events.resize,
    events.beforetoggle, events.blur, events.pointerdown, () => render('overview', true)
  ];
  for (const split of [true, false]) {
    state.split = split;
    for (const dismiss of dismissals) {
      tip.classList.clear();
      dismiss();
      assert.equal(hidden(), split);
    }
  }
});

test('split rapid switches and scrolling stop repeated reading flashes without delaying the destination', () => {
  const { effects, render, state, events, section } = workspace();
  state.now = 0;
  render('overview');
  render('usage');
  state.now += 40;
  state.tab = 'models';
  render('usage');
  assert.equal(effects.length, 2);
  for (let i = 0; i < 30; i++) {
    state.now += 45;
    render(i % 2 ? 'settings' : 'trends');
  }
  section('display');
  assert.equal(effects.length, 2);
  assert.ok(effects.every(effect => effect.cancelled));
  state.now += 200;
  render('devices');
  assert.equal(effects.length, 3);
  const scroll = matches => events.scroll({ target: { matches: () => matches } });
  scroll(false);
  assert.ok(!effects[2].cancelled);
  scroll(true);
  assert.ok(effects[2].cancelled);
  state.now += 60;
  render('overview');
  assert.equal(effects.length, 3);
  state.now += 200;
  render('usage');
  assert.equal(effects.length, 4);
});

test('split fallback segments cancel previous motion and never animate a cancelled press', () => {
  const events = {};
  const animations = [];
  let enabled = true;
  let selected = 0;
  const options = [0, 1].map(i => ({
    closest: () => group, querySelector: () => ({ value: String(i) }),
    getBoundingClientRect: () => ({ left: 90 * i, width: 90 }), getClientRects: () => [{}],
    animate() {
      const animation = { cancel() { this.cancelled = true; } };
      animations.push(animation);
      return animation;
    }
  }));
  const group = { getAttribute: () => 'modelColumns', querySelector: () => options[selected] };
  const content = { querySelector: () => group, addEventListener(type, fn) { events[type] = fn; } };
  const stop = vm.runInNewContext(source.replace('export function', 'function') +
    '\ninstallSegmentedSpring(content, motionEnabled)', {
    content, motionEnabled: () => enabled,
    document: { body: { hasAttribute: key => key === 'data-macos27-style' } },
    CSS: { escape: value => value }, getComputedStyle: () => ({ opacity: '1' }),
    MutationObserver: class { constructor(fn) { events.change = fn; } observe() {} }
  });
  const select = (cancel = false) => {
    const next = 1 - selected;
    events.pointerdown({ target: { closest: () => options[next] } });
    if (cancel) events.pointercancel();
    selected = next;
    events.change();
  };
  select();
  select();
  assert.ok(animations[0].cancelled);
  animations[0].oncancel();
  stop();
  assert.ok(animations[1].cancelled, 'a late cancel event cannot release a newer animation');
  select(true);
  enabled = false;
  select();
  assert.equal(animations.length, 2);
});
