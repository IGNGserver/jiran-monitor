'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...names) => names.forEach(n => set.add(n)),
    remove: (...names) => names.forEach(n => set.delete(n)),
    contains: name => set.has(name),
    toggle(name, force) {
      const next = force === undefined ? !set.has(name) : Boolean(force);
      if (next) set.add(name);
      else set.delete(name);
      return next;
    }
  };
}

function makeElement(tagName = 'div', classes = []) {
  const attrs = {};
  const listeners = {};
  const children = [];
  const el = {
    tagName: tagName.toUpperCase(),
    classList: makeClassList(classes),
    children,
    childNodes: children,
    style: {},
    dataset: {},
    set className(v) { el.classList = makeClassList(String(v).split(/\s+/).filter(Boolean)); },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] ?? null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    dispatch(type, event = {}) { (listeners[type] || []).forEach(fn => fn(event)); },
    append(...nodes) { children.push(...nodes); },
    prepend(...nodes) { children.unshift(...nodes); },
    replaceChildren(...nodes) { children.splice(0, children.length, ...nodes); },
    querySelector: () => null,
    querySelectorAll: () => [],
    cloneNode() { return makeElement(tagName, [...classes]); },
    focus() {},
    attrs,
    listeners
  };
  return el;
}

function install(extraElements = {}, options = {}) {
  const elements = { ...extraElements };
  const frames = new Map();
  const events = {};
  const motion = { matches: false, addEventListener(_, update) { this.update = update; } };
  const nav = elements.primaryNav ||= { querySelector: () => nav.selected };
  const periods = elements.periodTabs ||= { querySelector: () => null };
  const body = { hasAttribute: attribute => Boolean(body[attribute]) };
  const document = {
    body, documentElement: { dataset: {} },
    getElementById: id => elements[id],
    createElement: tag => makeElement(tag),
    addEventListener(name, fn) { events[name] = fn; },
    removeEventListener(name) { delete events[name]; }
  };
  const source = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/themes/windows-acrylic/workspace.js'), 'utf8');
  const ctx = {
    document,
    __options: options,
    matchMedia: query => query.includes('motion') ? motion : { matches: false, addEventListener() {} },
    MutationObserver: class {
      constructor(fn) { this.callback = fn; }
      observe(element) { element.update = this.callback; }
    },
    requestAnimationFrame(fn) { frames.set(fn, fn); return fn; },
    cancelAnimationFrame(fn) { frames.delete(fn); },
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(source.replace('export function', 'function') + '\ninstallAcrylicMotion(__options);', ctx);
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

test('selection motion follows the rebuilt nav cleanly in Win10 style without Win11 elastic scale stretch', () => {
  const { elements, nav } = install();
  const transitions = [];
  function select(id, top) {
    const link = {
      id, closest: () => link, getClientRects: () => [1],
      getBoundingClientRect: () => ({ left: 0, top }),
      animate(frames, options) { transitions.push({ frames, pseudoElement: options.pseudoElement }); }
    };
    nav.selected = elements[id] = link;
    nav.update();
  }
  select('overview', 20);
  select('overview', 30);
  select('usage', 72);
  select('usage', 72);
  assert.equal(transitions.length, 1);
  assert.equal(transitions[0].frames[0].transform, 'translate(0px, -42px)');
  assert.equal(transitions[0].pseudoElement, '::before');
  assert.equal(transitions[0].frames.length, 2, 'Win10 indicator glides directly without a mid-flight Win11 stretch frame');
  assert.ok(transitions[0].frames.every(f => !String(f.transform).includes('scaleY')));
});

test('Reveal 2.0 illuminates adjacent controls within proximity and handles Reveal Press', () => {
  const { events, frames } = install();
  function makeControl(left, top, width = 100, height = 40) {
    const attrs = {};
    const vars = {};
    const node = {
      isConnected: true,
      matches: () => false,
      closest: (sel) => (sel.includes('#navigationPane') ? group : node),
      getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height, width, height }),
      style: { setProperty(k, v) { vars[k] = v; } },
      toggleAttribute(k, v) { if (v) attrs[k] = true; else delete attrs[k]; },
      removeAttribute(k) { delete attrs[k]; },
      attrs,
      vars
    };
    return node;
  }
  const nearA = makeControl(0, 0);
  const nearB = makeControl(0, 44);
  const farC = makeControl(0, 400);
  const group = {
    isConnected: true,
    querySelectorAll: () => [nearA, nearB, farC]
  };

  events.pointermove({ target: nearA, clientX: 50, clientY: 20 });
  assert.equal(frames.size, 1);
  [...frames.values()][0]();
  frames.clear();

  assert.equal(nearA.attrs['data-reveal'], true);
  assert.equal(nearA.attrs['data-reveal-near'], true);
  assert.equal(nearB.attrs['data-reveal'], undefined);
  assert.equal(nearB.attrs['data-reveal-near'], true, 'adjacent item within 128px gets spillover border');
  assert.equal(nearB.vars['--reveal-x'], '50px');
  assert.equal(nearB.vars['--reveal-y'], '-24px');
  assert.equal(farC.attrs['data-reveal-near'], undefined, 'distant item stays unlit');

  events.pointerdown({ target: nearA, clientX: 60, clientY: 18 });
  assert.equal(nearA.attrs['data-reveal-press'], true);
  events.pointerup({});
  assert.equal(nearA.attrs['data-reveal-press'], undefined);
});

test('Settings section switches animate both the revealed section and rail indicator while silent renders stay still', () => {
  const content = makeElement('main');
  const sectionAnimations = [];
  const linkAnimations = [];
  const linkA = {
    getClientRects: () => [1],
    getBoundingClientRect: () => ({ left: 0, top: 100 }),
    closest: (sel) => (sel === '.settings-section-link' ? linkA : sel === '.settings-section-nav' ? rail : null)
  };
  const linkB = {
    getClientRects: () => [1],
    getBoundingClientRect: () => ({ left: 0, top: 142 }),
    closest: (sel) => (sel === '.settings-section-link' ? linkB : sel === '.settings-section-nav' ? rail : null),
    animate(frames, options) {
      linkAnimations.push({ frames, pseudoElement: options.pseudoElement });
      return { cancel() {} };
    }
  };
  let activeLink = linkA;
  const rail = { querySelector: (sel) => (sel === '.settings-section-link[aria-current]' ? activeLink : null) };
  content.querySelector = (sel) => (sel === '.settings-section-link[aria-current]' ? activeLink : null);

  install({ content });

  // Silent DOM refresh without user action must not animate anything.
  content.update();
  assert.equal(sectionAnimations.length, 0);
  assert.equal(linkAnimations.length, 0);

  // User switches settings section from linkA -> linkB.
  content.dispatch('pointerdown', { target: linkB });
  activeLink = linkB;
  const targetSection = {
    animate(frames, options) {
      sectionAnimations.push({ frames, duration: options.duration });
      return { cancel() {} };
    }
  };
  content.dispatch('settings-section-change', { target: targetSection });

  assert.equal(sectionAnimations.length, 1);
  assert.equal(sectionAnimations[0].frames[0].transform, 'translateY(14px)');
  assert.equal(linkAnimations.length, 1);
  assert.equal(linkAnimations[0].frames[0].transform, 'translate(0px, -42px)');
  assert.equal(linkAnimations[0].pseudoElement, '::before');
});

test('bottom-left desktop sync status upgrades to an accessible animated expander and range calendar refreshes on open', () => {
  const app = makeElement('div', ['app']);
  const sidebar = makeElement('aside', ['sidebar']);
  const menuToggle = makeElement('button', ['mobile-only']);
  menuToggle.setAttribute('aria-label', 'Menu');

  const titleNode = makeElement('span');
  const head = makeElement('div', ['desktop-sync-head']);
  head.append(titleNode);
  head.querySelector = (sel) => (sel.includes('desktop.sync.title') ? titleNode : null);
  const grid = makeElement('div', ['desktop-sync-grid']);
  const status = makeElement('div', ['desktop-sync-status']);
  status.querySelector = (sel) => {
    if (sel === '.desktop-sync-head') return head;
    if (sel === '.desktop-sync-grid') return grid;
    return null;
  };

  const rangePopover = makeElement('div', ['popover', 'hidden']);
  let calendarRefreshes = 0;

  install(
    { app, navigationPane: sidebar, menuToggle, desktopSyncStatus: status, rangePopover },
    { installRangeCalendar: () => () => { calendarRefreshes += 1; } }
  );

  assert.equal(status.children.length, 2, 'status holds toggle button and animated body wrapper');
  const toggle = status.children[0];
  assert.equal(toggle.tagName, 'BUTTON');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(status.classList.contains('acrylic-sync-open'), false);

  toggle.dispatch('click', {});
  assert.equal(status.classList.contains('acrylic-sync-open'), true);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');

  toggle.dispatch('click', {});
  assert.equal(status.classList.contains('acrylic-sync-open'), false);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');

  // Opening #rangePopover refreshes the embedded Win10 calendar.
  rangePopover.classList.remove('hidden');
  rangePopover.update();
  assert.equal(calendarRefreshes, 1);
});
