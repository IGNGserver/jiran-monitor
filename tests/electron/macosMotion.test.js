'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macosMotion.js'), 'utf8');

function workspace() {
  const events = {};
  const effects = [];
  const state = { tab: 'tools', selected: 'one', detail: false };
  const element = id => ({
    id,
    animate(frames, options) {
      assert.ok(frames.every(frame => Object.keys(frame).join() === 'opacity'));
      assert.ok(options.duration > 0 && options.duration < 200);
      const animation = { id, cancel() { this.cancelled = true; } };
      effects.push(animation);
      return animation;
    }
  });
  const panel = {
    ...element('usage'),
    getAttribute: () => state.tab,
    querySelector: () => state.detail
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
  const dataset = {};
  vm.runInNewContext(source.replace('export function', 'function') + '\ninstallMacMotion();', {
    document: { body: { dataset: { windowSurface: 'liquid-glass' }, hasAttribute: name => name === 'data-macos27-style' }, getElementById: () => content, documentElement: { dataset } },
    matchMedia: () => system,
    MutationObserver: class {
      constructor(callback) { events.preference = callback; }
      observe() {}
    }
  });
  const render = (view, quiet = false) => events['workspace-rendered']({ detail: { view, quiet } });
  const section = id => events['settings-section-change']({ target: element(id) });
  return { effects, events, state, system, dataset, render, section };
}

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

test('Mac transitions stop immediately when motion is reduced in macOS or the app', () => {
  const { effects, render, system, events, dataset } = workspace();
  render('overview');
  render('devices');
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
