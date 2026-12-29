'use strict';

// A data refresh must not interrupt an action in progress.
//
// A stats frame arrives every few seconds (SSE on the Hub, the local collector's
// tick on the desktop) and used to rebuild `#content` wholesale. That closes an
// open Fluent dropdown, snaps a half-typed value back, moves an expanded row and
// drops focus — the user's own action, undone by a background update. These tests
// pin the five mechanisms that stop it:
//
//   1. a quiet (data-driven) render is deferred while a transient control is open;
//   2. a quiet render that produces identical HTML does not touch the DOM at all;
//   3. the render snapshot restores open menus, focus, the page scroller and
//      nested scroll regions;
//   4. a document revision bump keeps the previous document painted instead of
//      replacing the page with a skeleton;
//   5. the chrome subtrees and the animation layer are only rewritten on a change.
//
// The behaviour that depends on a real DOM is asserted by reading the source; the
// skip-write / deferral logic is exercised in a `vm` with a stub element.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const appPath = path.join(__dirname, '..', '..', 'src', 'shared-ui', 'app.js');
const appSource = fs.readFileSync(appPath, 'utf8');

/** The render/deferral slice of app.js, evaluated against a stub host. */
function loadRender({
  popoverOpen = false,
  block = false,
  hidden = false,
  view = 'overview',
  statsDetails = undefined,
  detailRequest = undefined,
  renderDevices = () => 'devices',
  loadingHtml = () => '<loading>'
} = {}) {
  const source = appSource.slice(
    appSource.indexOf('const DEFERRED_RENDER_EVENTS'),
    appSource.indexOf('async function ensureHistory')
  );
  let onVisibility;
  let writes = 0;
  let html = '';
  // `popoverOpen` is read through a mutable ref so a test can close the popover
  // mid-scenario, which is what makes the deferred frame replay.
  const ui = { popoverOpen, block };
  const content = {
    set innerHTML(value) { writes++; html = value; },
    get innerHTML() { return html; },
    querySelector(selector) {
      if (selector === '[data-account-config]' && view === 'accounts') return {};
      if (selector === 'fluent-dropdown fluent-listbox:popover-open') return ui.popoverOpen ? {} : null;
      if (selector === '.management-drawer:not(.hidden)') return ui.block ? {} : null;
      return null;
    }
  };
  const context = {
    document: {
      hidden,
      activeElement: null,
      addEventListener: (_, callback) => { onVisibility = callback; }
    },
    els: { content },
    state: { prefs: { view }, stats: { value: 0 }, formDrafts: new Map() },
    captureRenderState: () => ({}),
    restoreRenderState() {},
    isCapable: () => false,
    renderChrome() {},
    renderHero() {},
    renderDesktopSyncStatus() {},
    escapeHtml: (value) => String(value ?? ''),
    tr: (key) => key,
    renderPage: require('../../src/shared-ui/core/presentation').renderPage, activePeriod() {}, viewStats() {},
    renderHome: () => String(context.state.stats.value),
    renderDevices,
    loadingHtml,
    managementError: () => '<error>',
    statsDetails,
    detailRequest
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return {
    context,
    stats: (value) => { context.state.stats.value = value; },
    closePopover: () => { ui.popoverOpen = false; },
    // `let` bindings are not properties of a `vm` context global, so read them by
    // evaluating an expression in the same context.
    renderPending: () => vm.runInContext('renderPending', context),
    writes: () => writes,
    html: () => html,
    fireVisibility: () => onVisibility()
  };
}

test('a quiet render is deferred while a dropdown popover is open, then replayed', () => {
  const handle = loadRender({ popoverOpen: true });
  handle.stats(1);
  handle.context.render({ quiet: true });
  assert.equal(handle.writes(), 0, 'an open dropdown must not be torn down by a data frame');
  assert.equal(handle.renderPending(), true, 'the frame is held, not dropped');

  // The user picks an option; the popover closes and the pending frame paints.
  handle.closePopover();
  handle.context.renderDeferred();
  assert.equal(handle.writes(), 1);
  assert.equal(handle.html(), '1');
  assert.equal(handle.renderPending(), false);
});

test('a quota source selection survives quiet updates while its picker is open', () => {
  const handle = loadRender({ popoverOpen: true, view: 'accounts' });
  handle.context.state.limitSource = 'source-a';
  handle.context.renderAccounts = () => handle.context.state.limitSource + '-' + handle.context.state.stats.value;
  for (const value of [1, 2]) {
    handle.stats(value);
    handle.context.render({ quiet: true });
  }
  assert.equal(handle.writes(), 0);
  handle.closePopover();
  handle.context.renderDeferred();
  assert.equal(handle.html(), 'source-a-2');
  assert.equal(handle.writes(), 1);
});

for (const marker of ['data-popup-open', 'data-toolbar-menu-open', 'data-filter-open']) {
  test(marker + ' holds background refresh until dismissal', () => {
    const handle = loadRender();
    let tracking = true;
    handle.context.els.app = { hasAttribute: name => name === marker && tracking };
    handle.stats(7);
    handle.context.render({ quiet: true });
    assert.equal(handle.writes(), 0);
    tracking = false;
    handle.context.renderDeferred();
    assert.equal(handle.html(), '7');
  });
}

test('a user-driven render is never deferred by an open control', () => {
  // The click that opened the popover also triggers a render; deferring it would
  // leave the just-opened control unrendered. Only data frames may defer.
  const handle = loadRender({ popoverOpen: true });
  handle.stats(2);
  handle.context.render();
  assert.equal(handle.writes(), 1, 'an explicit render commits even with a control open');
});

test('a decision to defer survives until the interaction actually ends', () => {
  const handle = loadRender({ popoverOpen: true });
  handle.stats(3);
  handle.context.render({ quiet: true });
  assert.equal(handle.writes(), 0);

  // The retry still sees the popover open, so it must not force the write.
  handle.context.renderDeferred();
  assert.equal(handle.writes(), 0, 'the replay is itself quiet');

  // A user action (here: an explicit render) commits.
  handle.context.render();
  assert.equal(handle.writes(), 1);
  assert.equal(handle.renderPending(), false);
});

test('a quiet render that changes nothing leaves the DOM untouched', () => {
  const handle = loadRender();
  handle.stats(7);
  handle.context.render({ quiet: true });
  assert.equal(handle.writes(), 1, 'the first paint writes');
  handle.context.render({ quiet: true });
  handle.context.render({ quiet: true });
  assert.equal(handle.writes(), 1, 'identical bytes cost no DOM write');
  assert.equal(handle.html(), '7');

  handle.stats(8);
  handle.context.render({ quiet: true });
  assert.equal(handle.writes(), 2, 'a real change still paints');
});

test('a hidden tab coalesces frames and paints once on return', () => {
  const handle = loadRender({ hidden: true });
  for (let index = 1; index <= 50; index += 1) {
    handle.stats(index);
    handle.context.render({ quiet: true });
  }
  assert.equal(handle.writes(), 0, 'a hidden tab does no DOM work');
  handle.context.document.hidden = false;
  handle.fireVisibility();
  assert.equal(handle.writes(), 1);
  assert.equal(handle.html(), '50', 'only the newest state is painted');
});

// ─── Source-level contracts ─────────────────────────────────────────────────
//
// These are properties of a DOM interaction that a vm cannot exercise: they
// assert the mechanism exists, next to the code that owns it.

test('the render snapshot restores open dropdowns, stable identities and nested scroll', () => {
  assert.match(appSource, /function describeFormControl\(/, 'form controls are described by value, not index alone');
  assert.match(appSource, /const IDENTITY_ATTRIBUTES = \[/, 'a stable identity attribute list exists');
  assert.match(appSource, /'data-management-focus'/, 'the menu identity attribute is included');
  assert.match(appSource, /data-select-tool/, 'tool selections are restored by identity');
  assert.match(appSource, /openDropdowns: openDropdowns\.map/, 'open dropdowns are captured');
  assert.match(appSource, /listbox\.showPopover\(\)/, 'an open dropdown is reopened after the rebuild');
  assert.match(appSource, /function captureScrollRegions\(/, 'nested scroll regions are captured');
  assert.match(appSource, /function restoreScrollRegions\(/, 'nested scroll regions are restored');
  assert.match(appSource, /scrollRegions: captureScrollRegions\(\)/);
  // A class-only menu (the device action menu) is one per row, so restore must use
  // the recorded index instead of always reopening the first match.
  assert.match(appSource, /openDetails\.push\(\{ type: 'class', value: className, index: sameClass\.indexOf\(detail\) \}\)/);
  assert.match(appSource, /const sameClass = \[\.\.\.els\.content\.querySelectorAll\(`details\.\$\{entry\.value\.trim\(\)\.split\(\/\\s\+\/\)\.join\('\.'\)\}`\)\]/);
});

test('comparison focus follows model identity and stays in the removal surface while it exists', () => {
  const control = (tag, model, scope = '') => ({
    nodeType: 1,
    dataset: { compareModel: model },
    matches: selector => selector === tag + '[data-compare-model]',
    closest(selector) {
      return selector === '[data-compare-model]' || selector === scope ? this : null;
    },
    getAttribute: name => name === 'data-compare-model' ? model : null
  });
  const rows = ['a', 'b', 'c'].map(model => control('input', model));
  const lists = { '[data-compare-model]': rows };
  const context = {
    document: {}, draftScopeFor: () => null, draftKeyForForm: () => '',
    els: { content: { querySelectorAll: selector => lists[selector] || [] } }
  };
  vm.runInNewContext(appSource.slice(appSource.indexOf('const IDENTITY_ATTRIBUTES'),
    appSource.indexOf('function restoreRenderState')), context);
  const { describeActiveElement, findActiveElement } = context;
  const checkbox = describeActiveElement(rows[1]);
  const moved = control('input', 'b');
  lists['[data-compare-model]'] = [moved, rows[2], rows[0]];
  assert.equal(findActiveElement(checkbox), moved);

  for (const scope of ['.model-compare-bar-items', '.model-compare-table']) {
    const selector = scope + ' button[data-compare-model]';
    const buttons = ['a', 'b', 'c'].map(model => control('button', model, scope));
    lists[selector] = buttons;
    const removal = describeActiveElement(buttons[1]);
    lists[selector] = [buttons[1], buttons[0]];
    assert.equal(findActiveElement(removal), buttons[1], 'the row checkbox has the same model key');
    lists[selector] = [buttons[0], buttons[2]];
    assert.equal(findActiveElement(removal), buttons[2], 'next model');
    lists[selector] = [buttons[0]];
    assert.equal(findActiveElement(removal), buttons[0], 'last remaining button');
    lists[selector] = [];
    assert.equal(findActiveElement(removal), moved, 'the drawer closes below two models');
  }
});

test('reopening a detail does not replay its entrance animation', () => {
  assert.match(appSource, /match\.dataset\.restoredOpen = '1'/, 'the restore marks the open as programmatic');
  assert.match(appSource, /if \(match && !match\.open\)/, 'an already-open detail is not reassigned');
  const fluent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'shared-ui', 'core', 'fluent.js'), 'utf8');
  assert.match(fluent, /if \(event\.target\.dataset\.restoredOpen\)/, 'the toggle listener ignores a snapshot restore');
});

/** `writeHtmlIfChanged` from app.js, evaluated on its own. */
function loadWriteHtmlIfChanged() {
  const source = appSource.slice(
    appSource.indexOf('const writtenHtml = new WeakMap();'),
    appSource.indexOf('function renderStaticUiIcons()')
  );
  return vm.runInNewContext(`${source}; writeHtmlIfChanged;`, { WeakMap });
}

/** A container whose innerHTML reads back the way a browser serializes it. */
function serializingElement() {
  let html = '';
  let nodes = 0;
  const element = {
    writes: 0,
    get childNodes() { return { length: nodes }; },
    // An inline SVG `<path/>` serializes as `<path></path>` and `" >` as `">`:
    // the read-back never equals the template that produced it.
    get innerHTML() { return html.replace(/<path([^>]*?)\/>/g, '<path$1></path>').replace(/" >/g, '">'); },
    set innerHTML(value) { element.writes += 1; html = value; nodes = value ? 1 : 0; }
  };
  return element;
}

test('chrome subtrees are only rewritten when they actually change', () => {
  const writeHtmlIfChanged = loadWriteHtmlIfChanged();
  const nav = serializingElement();
  const template = '<a class="nav-btn " data-view="usage" ><span><svg><path d="M4 19V5"/></svg></span></a>';
  assert.notEqual(nav.innerHTML, template, 'the stub reproduces the serialization mismatch');
  assert.equal(writeHtmlIfChanged(nav, template), true);
  // The same frame again, many times: the subtree is left alone even though
  // reading innerHTML back would never match the template.
  for (let frame = 0; frame < 5; frame += 1) assert.equal(writeHtmlIfChanged(nav, template), false);
  assert.equal(nav.writes, 1);
  assert.equal(writeHtmlIfChanged(nav, template.replace('usage', 'devices')), true);
  assert.equal(nav.writes, 2);

  // Every chrome subtree goes through the helper rather than an innerHTML compare.
  assert.doesNotMatch(appSource, /\.innerHTML !== /, 'no guard compares against serialized innerHTML');
  assert.match(appSource, /writeHtmlIfChanged\(els\.primaryNav, navHtml\)/);
  assert.match(appSource, /writeHtmlIfChanged\(els\.periodTabs, periodTabsHtml\)/);
  assert.match(appSource, /writeHtmlIfChanged\(nav, navHtml\)/);
  assert.match(appSource, /optionsChanged = writeHtmlIfChanged\(deviceListbox, deviceOptionsHtml\)/);
});

test('a data update does not replay the entrance or chart sweep', () => {
  const fluent = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'shared-ui', 'core', 'fluent.js'), 'utf8');
  // `pendingDataUpdate` must no longer drive the entrance/panel sweep...
  assert.doesNotMatch(fluent, /else if \(pendingDataUpdate\) \{/);
  assert.match(fluent, /if \(changedView && !lastView\) \{/);
  // ...nor re-sweep a chart that was already animated for this view.
  assert.match(fluent, /const shouldAnimateChart = Boolean\(chartTargets\)\s*\n\s*&& \(changedView \|\| !animatedChartViews\.has\(view\)\);/);
});

test('the Android syncing indicator cannot change the header height', () => {
  // The Material indicator is a Box overlay. Its translated position cannot move list items.
  const overview = fs.readFileSync(path.join(
    __dirname, '..', '..', 'android', 'app', 'src', 'main', 'java', 'com', 'igng', 'tokenmonitor', 'android', 'ui', 'overview', 'OverviewScreen.kt'
  ), 'utf8');
  assert.match(overview, /PullToRefreshDefaults\.Indicator\(\s*state = refreshState,\s*isRefreshing = state\.isRefreshing,\s*modifier = Modifier\s*\.align\(Alignment\.TopCenter\)/);
  assert.doesNotMatch(overview, /if \(state\.isRefreshing\) \{\s*\n\s*Row\(/, 'the row is not conditionally composed');
});

test('the device action menu carries a stable key so it reopens on the same row', () => {
  const devices = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'shared-ui', 'views', 'devices.js'), 'utf8');
  assert.match(devices, /data-management-focus="device-\$\{escapeHtml\(row\.key\)\}"/);
});

test('non-form settings groups participate in the draft mechanism', () => {
  const settings = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'shared-ui', 'views', 'settings.js'), 'utf8');
  const transfer = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'shared-ui', 'views', 'transfer.js'), 'utf8');
  assert.match(settings, /data-desktop-settings data-draft-key="desktop-settings"/);
  assert.match(transfer, /data-transfer-form data-draft-key="transfer-device"/);
  // The snapshot/restore helpers operate on any `[data-draft-key]` scope, not just
  // a `<form>`, and understand Fluent's switch/radio-group controls.
  assert.match(appSource, /function draftScopes\(root = els\.content\) \{/);
  assert.match(appSource, /control\.matches\('fluent-switch, fluent-checkbox'\)/);
  assert.match(appSource, /control\.matches\('fluent-radio-group'\)/);
});

test('an Escape key does not close a page overlay under an open dropdown', () => {
  assert.match(appSource, /const openPopover = els\.content\.querySelector\('fluent-dropdown fluent-listbox:popover-open'\);\s*\n\s*if \(openPopover\) return;/);
});

test('a detail revision bump keeps the painted page instead of a skeleton', () => {
  const previous = { device: { deviceId: 'dev', periods: { today: { totalTokens: 10 } } } };
  const handle = loadRender({
    view: 'devices',
    statsDetails: { get: () => ({ error: null }), load: () => Promise.resolve(), last: () => previous },
    detailRequest: () => ({ key: 'rev-2:device:dev', deviceId: 'dev', path: '/api/devices/dev' }),
    renderDevices: () => 'devices-body'
  });
  handle.context.state.stats = { detail: 'summary', devices: [{ deviceId: 'dev' }] };
  handle.context.render({ quiet: true });
  assert.equal(handle.writes(), 1, 'the view is rebuilt from the previous document');
  assert.equal(handle.html(), 'devices-body');
});

test('a quiet frame never downgrades a page whose detail is not loaded yet', () => {
  const handle = loadRender({
    view: 'devices',
    statsDetails: { get: () => ({ error: null }), load: () => Promise.resolve(), last: () => null },
    detailRequest: () => ({ key: 'rev-1:sessions:today', period: 'today', path: '/api/sessions?period=today' })
  });
  handle.context.state.stats = { detail: 'summary', devices: [] };
  handle.context.render({ quiet: true });
  assert.equal(handle.writes(), 0, 'a background frame must not replace the page with a skeleton');

  // A user-driven first open still gets the skeleton (and the error card) because
  // there is nothing else to paint.
  handle.context.render();
  assert.equal(handle.writes(), 1);
  assert.equal(handle.html(), '<loading>');
});

test('the page scroll is captured regardless of focus and restored after a rebuild', () => {
  assert.match(appSource, /function restoreScrollOffset\(/);
  assert.match(appSource, /scrollY: pageScrollTop/);
  assert.doesNotMatch(appSource, /scrollY: active &&/, 'reading with the wheel leaves focus on <body>');
  assert.match(appSource, /restoreScrollOffset\(read, write, snapshot\.scrollY\)/);
  assert.match(appSource, /restoreScrollOffset\(\(\) => mainEl\.scrollTop/);
});

test('a scroll offset the rebuilt document cannot reach yet is retried', () => {
  const source = appSource.slice(
    appSource.indexOf('function restoreScrollOffset'),
    appSource.indexOf('function restoreRenderState')
  );
  const frames = [];
  let position = 0;
  let limit = 300;
  const context = { Math, scrollRevision: 0, requestAnimationFrame: (callback) => { frames.push(callback); } };
  vm.createContext(context);
  vm.runInContext(`${source}; restoreScrollOffset;`, context);
  context.restoreScrollOffset(() => position, (top) => { position = Math.min(top, limit); }, 900);
  assert.equal(position, 300, 'the short document clamps the first attempt');
  limit = 1200;
  frames.shift()();
  assert.equal(position, 900, 'the retry lands once the content is tall enough');
  limit = 100;
  context.restoreScrollOffset(() => position, top => { position = Math.min(top, limit); }, 800);
  context.scrollRevision++;
  limit = 900;
  frames.shift()();
  assert.equal(position, 100, 'an earlier page cannot restore scroll after navigation');
});

test('a history revision change keeps the painted document', () => {
  assert.match(appSource, /state\.historyStale = true/);
  assert.match(appSource, /if \(!force && !state\.historyStale && state\.history && state\.historyDeviceId === scopedDeviceId\) return;/);
  assert.doesNotMatch(appSource, /if \(historyChanged\) \{\s*state\.history = null;/, 'a refresh must not blank the charts');
});

test('setFluentRadioGroupValue waits for slotted radios instead of clearing checkedIndex', async () => {
  const fluentSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'shared-ui', 'core', 'fluent.js'), 'utf8');
  const slice = fluentSource.slice(
    fluentSource.indexOf('const pendingRadioSync'),
    fluentSource.indexOf('export function setFluentDropdownValue')
  ).replace(/^export /gm, '');
  const context = { WeakMap, Array, String, queueMicrotask };
  vm.createContext(context);
  const setFluentRadioGroupValue = vm.runInContext(`${slice}; setFluentRadioGroupValue;`, context);

  const valueWrites = [];
  const makeRadio = (value) => ({
    value,
    checked: value === 'today',
    classMap: new Set(value === 'today' ? ['selected'] : []),
    parentOption: null,
    toggleAttribute(attr, on) { if (on) this[attr] = true; else delete this[attr]; },
    closest() { return this.parentOption; }
  });
  const optToday = { classList: { toggle: (name, on) => { optToday.selected = on; } }, selected: true };
  const optWeek = { classList: { toggle: (name, on) => { optWeek.selected = on; } }, selected: false };
  const radioToday = makeRadio('today'); radioToday.parentOption = optToday;
  const radioWeek = makeRadio('week'); radioWeek.parentOption = optWeek;
  const group = {
    isConnected: true,
    radios: undefined,
    enabledRadios: [],
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    querySelectorAll: () => [radioToday, radioWeek],
    set value(v) { valueWrites.push(v); this._value = v; },
    get value() { return this._value ?? null; }
  };

  setFluentRadioGroupValue(group, 'week');
  assert.deepEqual(valueWrites, [], 'value is deferred until Fluent populates group.radios');
  assert.equal(optWeek.selected, true);
  assert.equal(optToday.selected, false);
  assert.equal(radioWeek.checked, true);
  assert.equal(group.initialValue, 'week');

  group.radios = [radioToday, radioWeek];
  group.enabledRadios = group.radios;
  await new Promise((resolve) => queueMicrotask(resolve));
  assert.deepEqual(valueWrites, ['week']);
});

test('desktop settings sections retain draft keys, secret drafts, period-tab focus, and error reconciliation', () => {
  const fluentSource = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'shared-ui', 'core', 'fluent.js'), 'utf8');
  assert.match(fluentSource, /section\.setAttribute\('data-draft-key', `desktop-settings-\$\{section\.dataset\.desktopGroup\}`\)/);
  assert.match(appSource, /els\.periodTabs\.dataset\.optionsKey !== periodOptionsKey/);
  assert.match(appSource, /setFluentRadioGroupValue\(els\.periodTabs, selectedPeriod\)/);
  assert.match(appSource, /active\.closest\('\[data-hub-secret-input\]'\) && state\.hubSecretDraft/);
  assert.match(appSource, /if \(typeof syncDesktopSettingsControls === 'function'\) syncDesktopSettingsControls\(\);/);
  assert.match(appSource, /desktop\?\.onSettingsPush\?\.\(\(next\) => \{[\s\S]*?adoptDesktopPrefs\(next\)/);
});

test('an open usage detail pane defers snapshots until the back action', () => {
  const handle = loadRender();
  handle.context.els.content.querySelector = selector => selector === 'dialog.usage-detail-pane[open]' ? {} : null;
  handle.stats(8);
  handle.context.render({ quiet: true });
  assert.equal(handle.writes(), 0);
  assert.equal(handle.renderPending(), true);
  handle.stats(9);
  handle.context.render();
  assert.equal(handle.html(), '9');
  assert.equal(handle.renderPending(), false);
});

test('account confirmations and blurred probe drafts defer data frames', () => {
  for (const key of ['accountProbeDraft', 'accountModal']) {
    const handle = loadRender({ view: 'accounts' });
    handle.context.renderAccounts = () => 'accounts';
    handle.context.state[key] = true;
    handle.context.render({ quiet: true });
    assert.equal(handle.writes(), 0);
    handle.context.state[key] = null;
    handle.context.renderDeferred();
    assert.equal(handle.html(), 'accounts');
  }
});
