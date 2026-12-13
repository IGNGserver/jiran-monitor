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
    querySelector: selector => selector === '.model-detail-view' ? state.detail : state.toolbar,
    children: [
      { ...element('metrics'), matches: () => false, querySelector: () => null },
      { ...element('toolbar'), matches: selector => selector.includes('.model-toolbar') },
      { ...element('results'), matches: () => false, querySelector: () => null }
    ]
  };
  const content = {
    ...element('content'),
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
  vm.runInNewContext(source.replace('export function', 'function') + '\ninstallMacMotion();', {
    window: listeners,
    document: { ...listeners, body: { dataset: { windowSurface: 'liquid-glass' }, hasAttribute: name => state.split && name === 'data-macos27-style' }, getElementById: id => id === 'chartTip' ? tip : content, documentElement: { dataset } },
    matchMedia: query => query.includes('prefers-contrast') ? contrast : system,
    MutationObserver: class {
      constructor(callback) { events.preference = callback; }
      observe() {}
    }
  });
  const render = (view, quiet = false) => events['workspace-rendered']({ detail: { view, quiet } });
  const section = id => events['settings-section-change']({ target: element(id) });
  return { tip, effects, events, state, system, contrast, dataset, render, section };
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
  assert.deepEqual(effects.map(effect => effect.id), ['usage']);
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
  assert.deepEqual(effects.map(effect => effect.id), ['usage', 'detail', 'usage', 'usage', 'usage', 'content', 'display']);
});

test('split motion leaves pinned chrome opaque and cancels all reading fades together', () => {
  const { effects, state, render, events, system } = workspace();
  render('usage');
  state.tab = 'models';
  state.toolbar = true;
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
    () => events.keydown({ key: 'Escape' }), events.scroll, events.resize,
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
