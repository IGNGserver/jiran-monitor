'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const micaJsPath = path.join(__dirname, '../../src/electron/renderer/themes/windows-mica/workspace.js');
const micaJsSource = [micaJsPath, path.join(path.dirname(micaJsPath), 'motion.js'), path.join(path.dirname(micaJsPath), 'fluentAdapter.js'),
  path.join(__dirname, '../../src/electron/renderer/platform/nativeMenus.js')]
  .map(file => fs.readFileSync(file, 'utf8')).join('\n');
const fluentJsSource = fs.readFileSync(path.join(__dirname, '../../src/shared-ui/core/fluent.js'), 'utf8');

test('mica.js implements native popup routing, Shadow DOM WinUI 3 styling, Sync Flyout, and Win11 motion', () => {
  assert.match(micaJsSource, /export function installMicaPopups\(bridge\)/);
  assert.match(micaJsSource, /bridge\.showWindowPopup\(/);
  assert.match(micaJsSource, /data-popup-open/);
  assert.match(micaJsSource, /data-menu-open/);
  assert.match(micaJsSource, /export function applyMicaShadowStyles/);
  assert.match(micaJsSource, /adoptedStyleSheets/);
  assert.match(micaJsSource, /customElements\.whenDefined/);
  for (const tag of ['fluent-dropdown', 'fluent-listbox', 'fluent-option', 'tm-tablist', 'fluent-tab', 'fluent-switch', 'fluent-text-input']) {
    assert.ok(micaJsSource.includes(`'${tag}':`), `missing Shadow DOM stylesheet for ${tag}`);
  }
  for (const field of ['hubMode', 'hubUrl', 'hubSecret', 'deviceId', 'language', 'theme', 'currency', 'windowSurface', 'reduceMotion']) {
    assert.ok(micaJsSource.includes(`${field}:`), `missing SettingsCard icon mapping for ${field}`);
  }
  assert.match(micaJsSource, /popover', 'auto'/);
  assert.match(micaJsSource, /mica-sync-flyout/);
  assert.match(micaJsSource, /workspace:view-enter/);
  assert.match(micaJsSource, /WIN11_EASE_ENTER = 'cubic-bezier\(0\.05, 0\.95, 0\.15, 1\)'/);
  assert.match(micaJsSource, /WIN11_EASE_EXIT = 'cubic-bezier\(0\.7, 0, 1, 0\.5\)'/);
  assert.match(micaJsSource, /installContentSelectorPipes/);
  assert.match(micaJsSource, /closeWithExit/);

  // fluent.js delegates Mica view entrance and details reveal so Mica never double-animates.
  assert.match(fluentJsSource, /enterView\(\{ root, view, initial/);
});

test('applyMicaShadowStyles attaches each constructable sheet once per shadowRoot', async () => {
  const OriginalSheet = globalThis.CSSStyleSheet;
  const createdSheets = [];
  globalThis.CSSStyleSheet = class FakeCSSStyleSheet {
    replaceSync(text) {
      this.cssText = text;
      createdSheets.push(text);
    }
  };
  try {
    const mod = await import(`${pathToFileURL(micaJsPath).href}?t=${Date.now()}`);
    const dropdownRoot = { adoptedStyleSheets: [] };
    const switchRoot = { adoptedStyleSheets: [] };
    const dropdown = { tagName: 'FLUENT-DROPDOWN', shadowRoot: dropdownRoot, matches: () => true };
    const toggle = { tagName: 'FLUENT-SWITCH', shadowRoot: switchRoot, matches: () => true };
    const fakeRoot = {
      matches: () => false,
      querySelectorAll: () => [dropdown, toggle]
    };

    mod.applyMicaShadowStyles(fakeRoot);
    assert.equal(dropdownRoot.adoptedStyleSheets.length, 1);
    assert.equal(switchRoot.adoptedStyleSheets.length, 1);
    assert.match(dropdownRoot.adoptedStyleSheets[0].cssText, /\.control::before/);
    assert.match(switchRoot.adoptedStyleSheets[0].cssText, /width: 17px/);

    // Re-running sweep on the same roots must not append duplicate sheets.
    mod.applyMicaShadowStyles(fakeRoot);
    assert.equal(dropdownRoot.adoptedStyleSheets.length, 1);
    assert.equal(switchRoot.adoptedStyleSheets.length, 1);
    assert.equal(createdSheets.length, 2);
  } finally {
    if (OriginalSheet === undefined) delete globalThis.CSSStyleSheet;
    else globalThis.CSSStyleSheet = OriginalSheet;
  }
});

test('installMicaPopups intercepts single-select dropdowns, forwards payload, and falls back when native returns null', async () => {
  const listeners = new Map();
  const dispatched = [];
  const appAttrs = new Map();

  const origDoc = globalThis.document;
  const origEvent = globalThis.Event;
  globalThis.Event = class FakeEvent {
    constructor(type) { this.type = type; }
  };
  globalThis.document = {
    getElementById: (id) => (id === 'app' ? {
      hasAttribute: (k) => appAttrs.has(k),
      setAttribute: (k, v) => appAttrs.set(k, v),
      removeAttribute: (k) => appAttrs.delete(k)
    } : null),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent: (ev) => { dispatched.push(ev.type); }
  };

  try {
    const mod = await import(`${pathToFileURL(micaJsPath).href}?p=${Date.now()}`);
    const calls = [];
    let nextReturn = 1;
    mod.installMicaPopups({
      showWindowPopup: async (req) => {
        calls.push(req);
        return nextReturn;
      }
    });

    const opt0 = { textContent: '全部设备', disabled: false, hidden: false, selected: true, isConnected: true };
    const opt1 = { textContent: 'Studio', disabled: false, hidden: false, selected: false, isConnected: true };
    let selectedIndex = -1;
    let fallbackShown = false;
    const attrs = new Map();
    const controlAttrs = new Map([['aria-expanded', 'false']]);
    const dropdown = {
      multiple: false,
      isCombobox: false,
      disabled: false,
      isConnected: true,
      enabledOptions: [opt0, opt1],
      control: {
        getAttribute: (k) => controlAttrs.get(k) ?? null,
        setAttribute: (k, v) => controlAttrs.set(k, v),
        removeAttribute: (k) => controlAttrs.delete(k),
        focus: () => {}
      },
      closest: () => null,
      getBoundingClientRect: () => ({ left: 40, top: 80, width: 180, height: 32 }),
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k),
      selectOption: (idx) => { selectedIndex = idx; }
    };
    const listbox = {
      matches: (sel) => sel === 'fluent-listbox',
      closest: (sel) => (sel === 'fluent-dropdown' ? dropdown : null),
      querySelectorAll: () => [opt0, opt1],
      showPopover: () => { fallbackShown = true; }
    };

    const beforeToggleHandlers = listeners.get('beforetoggle') || [];
    let prevented = false;
    let stopped = false;
    beforeToggleHandlers.forEach((fn) => fn({
      type: 'beforetoggle',
      newState: 'open',
      cancelable: true,
      target: listbox,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; }
    }));

    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(prevented, true);
    assert.equal(stopped, true);
    assert.equal(selectedIndex, 1);
    assert.equal(fallbackShown, false);
    assert.equal(appAttrs.has('data-popup-open'), false);
    assert.equal(attrs.has('data-menu-open'), false);
    assert.equal(dispatched.includes('toggle'), true);
    assert.deepEqual(calls[0], {
      items: [
        { label: '全部设备', disabled: false },
        { label: 'Studio', disabled: false }
      ],
      selected: 0,
      x: 40,
      y: 80,
      width: 180,
      height: 32,
      minWidth: 180
    });

    // When bridge returns null, seamlessly fall back to showPopover().
    nextReturn = null;
    beforeToggleHandlers.forEach((fn) => fn({
      type: 'beforetoggle',
      newState: 'open',
      cancelable: true,
      target: listbox,
      preventDefault: () => {},
      stopPropagation: () => {}
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(fallbackShown, true);
  } finally {
    globalThis.document = origDoc;
    globalThis.Event = origEvent;
  }
});
