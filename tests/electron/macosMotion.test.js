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
  const state = { tab: 'tools', selected: 'one', detail: false };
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
  vm.runInNewContext(source.replaceAll('export function', 'function') + '\ninstallMacMotion();', {
    performance: { now: () => state.now ?? (now += 200) },
    window: listeners,
    document: { ...listeners, body: { dataset: { windowSurface: 'liquid-glass' } }, getElementById: id => id === 'chartTip' ? tip : content, documentElement: { dataset, hasAttribute: name => name === 'data-theme-veil' && state.veil } },
    matchMedia(query) {
      if (query.includes('prefers-reduced-motion')) return system;
      assert.match(query, /prefers-contrast: more/);
      assert.match(query, /prefers-reduced-transparency: reduce/);
      return contrast;
    },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe(_, { attributeFilter }) {
        if (attributeFilter.includes('data-sidebar-collapsed')) events.sidebar = this.callback;
        if (attributeFilter.includes('data-motion')) events.preference = this.callback;
      }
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
    reading('switch', { contains: 'fluent-switch' }), reading('focused child', { contains: ':focus' }), reading('results')
  ];
  render('usage');
  render('usage', true);
  assert.deepEqual(effects.map(effect => effect.id), ['metrics', 'results']);
  system.matches = true;
  events.system();
  assert.ok(effects.every(effect => effect.cancelled));
});

test('rapid navigation keeps text legible and a theme transition stops an active fade', () => {
  const { effects, render, state, events } = workspace();
  render('overview');
  render('usage');
  render('settings');
  assert.ok(effects[1].frames[0].opacity > effects[0].frames[0].opacity);
  assert.ok(effects[1].options.duration < effects[0].options.duration);
  state.veil = true;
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

test('resizing, toggling the sidebar or deactivating cancels stale fades and skips the immediate replay', () => {
  for (const event of ['resize', 'sidebar', 'blur']) {
    const { effects, state, render, events } = workspace();
    state.now = 0;
    render('overview');
    render('usage');
    state.now += 100;
    events[event]();
    assert.equal(effects[0].cancelled, true);
    state.now += 65;
    render('devices');
    assert.equal(effects.length, 1);
    state.now += 200;
    render('trends');
    assert.equal(effects.length, 2);
  }
});

test('split chart tips retire with their hit target even without a pointer move', () => {
  const { tip, events, render } = workspace();
  const target = { closest: () => ({ contains: node => node === target }) };
  const hidden = () => tip.classList.contains('hidden');
  events.pointerout({ target, relatedTarget: target });
  events.keydown({ key: 'Tab' });
  assert.equal(hidden(), false);
  const dismissals = [
    () => events.pointerout({ target, relatedTarget: null }),
    () => events.keydown({ key: 'Escape' }), () => events.scroll({ target }), events.resize,
    events.beforetoggle, events.blur, events.sidebar, events.pointerdown, () => render('overview', true)
  ];
  for (const dismiss of dismissals) {
    tip.classList.clear();
    dismiss();
    assert.equal(hidden(), true);
  }
});

test('switching Usage tabs keeps the common summary steady and suppresses fast repeats after completion', () => {
  const { effects, state, render, reading } = workspace();
  state.now = 0;
  render('usage');
  state.regions = [reading('summary', { inside: '.usage-tabpanel > .usage-metric-strip' }), reading('rows')];
  state.tab = 'models';
  render('usage');
  assert.deepEqual(effects.map(effect => effect.id), ['rows']);
  effects[0].onfinish();
  state.now += 125;
  state.tab = 'sessions';
  render('usage');
  assert.equal(effects.length, 1);
});

test('split rapid switches and scrolling stop repeated reading flashes without delaying the destination', () => {
  const { effects, render, state, events, section } = workspace();
  state.now = 0;
  render('overview');
  render('usage');
  state.now += 40;
  state.tab = 'models';
  render('usage');
  assert.equal(effects.length, 1);
  for (let i = 0; i < 30; i++) {
    state.now += 45;
    render(i % 2 ? 'settings' : 'trends');
  }
  section('display');
  assert.equal(effects.length, 1);
  assert.ok(effects.every(effect => effect.cancelled));
  state.now += 200;
  render('devices');
  assert.equal(effects.length, 2);
  const scroll = matches => events.scroll({ target: { matches: () => matches } });
  scroll(false);
  assert.ok(!effects[1].cancelled);
  scroll(true);
  assert.ok(effects[1].cancelled);
  state.now += 60;
  render('overview');
  assert.equal(effects.length, 2);
  state.now += 200;
  render('usage');
  assert.equal(effects.length, 3);
});

test('split page changes never replay reading fades behind a surface or theme transition', () => {
  const { render, state, effects, dataset } = workspace();
  render('overview');
  state.veil = true;
  render('usage');
  state.veil = false;
  dataset.surfaceTransition = 'leaving';
  render('devices');
  assert.equal(effects.length, 0);
  delete dataset.surfaceTransition;
  render('overview');
  assert.equal(effects.length, 1);
});
