'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '../../src/shared-ui/app.js'), 'utf8');
function section(start, end) {
  return app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
}

function fixture() {
  let compact = true;
  const pending = [];
  const document = {};
  function node() {
    const attributes = new Map();
    return {
      attributes, isConnected: true, classList: { toggle() {}, contains: key => key === 'hidden' },
      setAttribute: (key, value) => attributes.set(key, value),
      removeAttribute: key => attributes.delete(key),
      toggleAttribute: (key, flag) => flag ? attributes.set(key, '') : attributes.delete(key),
      querySelector: () => null, closest: () => null, getClientRects: () => [{}],
      focus() { document.activeElement = this; }
    };
  }
  const pane = node(), bottom = node(), main = node(), more = node();
  const first = node(), current = node(), status = node(), hidden = node();
  hidden.getClientRects = () => [];
  pane.querySelectorAll = () => [first, current, status, hidden];
  pane.contains = element => pane.querySelectorAll().includes(element);
  bottom.querySelector = () => more;
  document.body = node();
  document.querySelector = () => main;
  document.getElementById = id => ({ navigationPane: pane, mobileBottomNav: bottom })[id];
  const els = { menuToggle: node(), app: node(), navScrim: node(), authGate: node(),
    rangePopover: node(), settingsDrawer: node(), content: node(), primaryNav: node() };
  els.primaryNav.querySelector = selector => selector.includes('aria-current') ? current : first;
  const api = vm.runInNewContext(
    section('const OVERLAY_FOCUSABLE', 'function openSettings') +
    section('function isMobileNav', 'function isStandaloneDisplay') +
    '({openNav, trapOverlayFocus})',
    { document, els, state: { overlayFocus: {} }, window: { matchMedia: () => ({ matches: compact }) },
      requestAnimationFrame: fn => pending.push(fn) }
  );
  return { ...api, pane, bottom, main, more, first, current, status, document, menu: els.menuToggle,
    widen() { compact = false; }, paint() { pending.splice(0).forEach(fn => fn()); } };
}

test('More isolates compact navigation, includes the sync disclosure and restores its opener', () => {
  const f = fixture();
  f.openNav(true, f.more);
  f.paint();
  assert.equal(f.pane.attributes.get('aria-modal'), 'true');
  assert.equal(f.more.attributes.get('aria-expanded'), 'true');
  assert.ok(f.bottom.attributes.has('inert') && f.main.attributes.has('inert'));
  assert.equal(f.document.activeElement, f.current);
  f.first.focus();
  let wrapped = 0;
  const tab = { key: 'Tab', preventDefault() { wrapped++; } };
  f.trapOverlayFocus({ ...tab, shiftKey: true });
  assert.equal(f.document.activeElement, f.status);
  f.trapOverlayFocus(tab);
  assert.equal(f.document.activeElement, f.first);
  assert.equal(wrapped, 2);
  f.openNav(false);
  assert.equal(f.document.activeElement, f.more);
  assert.equal(f.more.attributes.get('aria-expanded'), 'false');
  assert.ok(f.pane.attributes.has('inert'));
  assert.ok(!f.bottom.attributes.has('inert') && !f.main.attributes.has('inert'));
});

test('closing before paint and widening a compact drawer never focus a hidden control', () => {
  const f = fixture();
  f.openNav(true);
  f.openNav(false);
  f.paint();
  assert.equal(f.document.activeElement, f.menu);
  f.openNav(true, f.more);
  f.widen();
  f.openNav(false);
  f.paint();
  assert.equal(f.document.activeElement, f.current);
  assert.ok(!f.pane.attributes.has('inert'));
  assert.ok(!f.pane.attributes.has('aria-modal'));
});
