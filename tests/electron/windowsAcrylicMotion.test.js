'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function install() {
  const elements = {};
  const frames = new Map();
  const events = {};
  const motion = { matches: false, addEventListener(_, update) { this.update = update; } };
  const nav = elements.primaryNav = { querySelector: () => nav.selected };
  const periods = elements.periodTabs = { querySelector: () => null };
  const body = { hasAttribute: attribute => Boolean(body[attribute]) };
  const document = {
    body, documentElement: { dataset: {} },
    getElementById: id => elements[id],
    addEventListener(name, fn) { events[name] = fn; },
    removeEventListener(name) { delete events[name]; }
  };
  const source = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/windows/acrylic.js'), 'utf8');
  vm.runInNewContext(source.replace('export function', 'function') + '\ninstallAcrylicMotion();', {
    document,
    matchMedia: query => query.includes('motion') ? motion : { addEventListener() {} },
    MutationObserver: class {
      constructor(fn) { this.callback = fn; }
      observe(element) { element.update = this.callback; }
    },
    requestAnimationFrame(fn) { frames.set(fn, fn); return fn; },
    cancelAnimationFrame(fn) { frames.delete(fn); }
  });
  return { document, body, motion, events, frames, elements, nav, periods };
}

test('Reveal batches pointer input and drops pending work on hide, deactivation or reduced motion', () => {
  const { document, body, motion, events, frames } = install();
  const values = {};
  const control = {
    closest: () => control, matches: () => false, isConnected: true,
    getBoundingClientRect: () => ({ left: 10, top: 20 }),
    style: { setProperty(key, value) { values[key] = value; } },
    toggleAttribute(key, value) { values[key] = value; },
    removeAttribute(key) { delete values[key]; }
  };
  const move = x => events.pointermove({ target: control, clientX: x, clientY: 28 });
  move(18);
  move(24);
  assert.equal(frames.size, 1);
  [...frames.values()][0]();
  frames.clear();
  assert.equal(values['--reveal-x'], '14px');
  assert.equal(values['--reveal-y'], '8px');
  assert.equal(values['data-reveal'], true);
  move(32);
  document.hidden = true;
  events.visibilitychange();
  assert.equal(frames.size, 0);
  assert.equal(values['data-reveal'], undefined);
  assert.equal(events.pointermove, undefined);
  document.hidden = false;
  events.visibilitychange();
  for (const key of ['data-window-inactive', 'data-window-solid']) {
    body[key] = true;
    body.update();
    assert.equal(events.pointermove, undefined);
    body[key] = false;
    body.update();
    assert.equal(typeof events.pointermove, 'function');
  }
  motion.matches = true;
  motion.update();
  assert.equal(events.pointermove, undefined);
  document.documentElement.dataset.motion = 'full';
  document.documentElement.update();
  assert.equal(typeof events.pointermove, 'function');
});

test('selection motion follows the rebuilt nav once and ignores unchanged identity', () => {
  const { elements, nav } = install();
  const transitions = [];
  function select(id, top) {
    const link = {
      id, closest: () => link, getClientRects: () => [1],
      getBoundingClientRect: () => ({ left: 0, top }),
      animate(frames, options) { transitions.push([frames[0].transform, options.pseudoElement]); }
    };
    nav.selected = elements[id] = link;
    nav.update();
  }
  select('overview', 20);
  select('overview', 30);
  select('usage', 72);
  select('usage', 72);
  assert.deepEqual(transitions, [['translate(0px, -42px)', '::before']]);
});
