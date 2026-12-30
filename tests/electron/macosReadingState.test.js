'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { presentation } = require('../../src/electron/renderer/themes/macos-liquid-glass/index.js');
const { configureViewContext } = require('../../src/shared-ui/core/viewContext.js');

function workspace(t, kind) {
  const prefs = { view: 'usage', usageTab: kind + 's', period: 'today' };
  const state = { prefs };
  configureViewContext({ state, tr: key => key });
  const selected = kind === 'model' ? 'selectedModelId' : 'selectedSessionId';
  const back = {};
  let reveals = 0;
  const opener = { scrollIntoView() { reveals++; } };
  const root = {
    querySelector(selector) {
      if (selector === '.usage-tabpanel') return {};
      if (selector === '[data-close-' + kind + ']') return back;
      if (selector === '[data-select-' + kind + '="selected"]') return opener;
      return null;
    }
  };
  const previous = { document: global.document, CSS: global.CSS };
  global.document = {
    activeElement: opener,
  };
  global.CSS = { escape: value => value };
  const render = (id, snapshot = {}) => {
    prefs[selected] = id;
    return presentation.readingSnapshot(root, prefs, snapshot);
  };
  t.after(() => {
    prefs.view = 'overview';
    render('');
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete global[key];
      else global[key] = value;
    }
  });
  render('');
  return { render, prefs, state, back, reveals: () => reveals };
}

test('Accounts profiles reset reading position for the editor and preserve it during quiet refreshes', t => {
  const { prefs } = workspace(t, 'tool');
  Object.assign(prefs, { view: 'accounts', limitTab: 'profiles' });
  let editing = false;
  const profile = { dataset: { fpTabActive: 'profiles' } };
  const root = { querySelector: selector => selector === '[data-model-fingerprints]' ? profile : editing };
  const update = quiet => presentation.readingSnapshot(root, prefs, { mainScrollTop: 500, quiet });
  assert.equal(update(false).mainScrollTop, 0);
  assert.equal(update(true), undefined);
  editing = true;
  assert.equal(update(false).mainScrollTop, 0);
  assert.equal(update(true), undefined);
  editing = false;
  assert.equal(update(false).mainScrollTop, 0);
});

test('changing a split picker reveals the heading without resetting a quiet refresh or a tall list', t => {
  const { prefs } = workspace(t, 'tool');
  const main = { clientHeight: 600, scrollTop: 500, getBoundingClientRect: () => ({ top: 100 }) };
  const list = {
    firstElementChild: { offsetHeight: 300 }, closest: () => main,
    getBoundingClientRect: () => ({ top: -220 })
  };
  const root = { querySelector: selector => selector === '.usage-header-bar' ? { offsetHeight: 54 } : list };
  const select = (key, quiet = false) => {
    prefs.selectedToolId = key;
    return presentation.readingSnapshot(root, prefs, { mainScrollTop: 500, quiet });
  };
  assert.equal(select('a').mainScrollTop, 116);
  assert.equal(select('a'), undefined);
  assert.equal(select('b', true), undefined);
  list.firstElementChild.offsetHeight = 560;
  assert.equal(select('c'), undefined);
  list.firstElementChild.offsetHeight = 300;
  assert.equal(select('a').mainScrollTop, 116);
  assert.deepEqual(presentation.views.overview({}, options => options), { groupActivity: true });
  assert.deepEqual(presentation.views.accounts({}, options => options), { filterFirst: true });
});

for (const kind of ['model', 'session']) {
  test('split ' + kind + ' return stays within the selected calendar window', async t => {
    const { render, state, reveals } = workspace(t, kind);
    const range = { kind: 'custom', from: '2026-12-10T00:00:00Z', to: '2026-12-11T00:00:00Z' };
    state.customRange = range;
    render('');
    const list = { mainScrollTop: 820, openDetails: ['old row'], scrollRegions: [{ scrollLeft: 90 }] };
    render('selected', list);
    state.customRange = { ...range, to: '2026-12-11T01:00:00Z' };
    render('selected', { quiet: true });
    const returned = render('');
    assert.equal(returned.mainScrollTop, 0);
    assert.deepEqual(returned.openDetails, []);
    assert.deepEqual(returned.scrollRegions, []);
    assert.equal(returned.active.id, kind === 'model' ? 'modelSearch' : 'sessionsSearch');
    await Promise.resolve();
    assert.equal(reveals(), 0);

    render('selected', list);
    state.customRange = { ...state.customRange };
    render('selected', { quiet: true });
    assert.equal(render('').mainScrollTop, 820);
    await Promise.resolve();
    assert.equal(reveals(), 1);
  });

  test('split ' + kind + ' detail starts at its back button and returns to the list after quiet updates', async t => {
    const { render, back, reveals } = workspace(t, kind);
    const list = {
      mainScrollTop: 2198.5,
      openDetails: [{ type: 'rowKey', value: 'selected' }],
      scrollRegions: [{ selector: '.table-scroll', scrollLeft: 73 }]
    };
    const entry = render('selected', { ...list, openDropdowns: ['old menu'] });
    assert.equal(entry.mainScrollTop, 0);
    assert.equal(entry.active.id, back.id);
    assert.deepEqual(entry.openDetails, []);
    assert.deepEqual(entry.scrollRegions, []);
    assert.equal(render('selected', { quiet: true, mainScrollTop: 333 }), undefined);
    const returned = render('', { mainScrollTop: 333 });
    assert.deepEqual(returned, {
      ...list, active: { kind: 'data', attribute: 'data-select-' + kind, value: 'selected' }
    });
    await Promise.resolve();
    assert.equal(reveals(), 1);
    assert.equal(render('', { quiet: true }), undefined);
  });
}

test('split return follows a preset rollover and ignores answers for inactive presets', t => {
  const { render, state, prefs } = workspace(t, 'model');
  const yesterday = { kind: 'yesterday', from: '2026-12-10T00:00:00Z', to: '2026-12-11T00:00:00Z' };
  prefs.period = 'yesterday';
  state.customRange = yesterday;
  render('');
  render('selected', { mainScrollTop: 560 });
  state.customRange = { ...yesterday, from: yesterday.to, to: '2026-12-12T00:00:00Z' };
  assert.equal(render('').mainScrollTop, 0);

  prefs.period = 'today';
  render('');
  render('selected', { mainScrollTop: 340 });
  state.customRange = null;
  assert.equal(render('').mainScrollTop, 340);
});

test('split Settings restores only the active heading, not another field in the draft', t => {
  workspace(t, 'model');
  const source = fs.readFileSync(path.join(__dirname, '../../src/shared-ui/app.js'), 'utf8');
  const section = { id: 'settings-section-display', querySelector: () => title };
  const title = {
    tagName: 'H2', closest: selector => selector.includes('.settings-sections') ? section : null,
    matches: () => false
  };
  const replacement = { ...section, querySelector: () => nextTitle };
  const nextTitle = { tagName: 'H2' };
  const document = {
    activeElement: title, querySelector: () => ({ scrollTop: 110 }),
    getElementById: id => id === replacement.id ? replacement : null
  };
  const context = {
    document, window: {}, state: { presentation }, els: { content: { querySelectorAll: () => [], querySelector: () => null } },
    draftScopes: () => [], draftScopeFor: () => null, draftKeyForForm: () => ''
  };
  vm.runInNewContext(source.slice(source.indexOf('const IDENTITY_ATTRIBUTES'), source.indexOf('function restoreRenderState')), context);
  const saved = context.captureRenderState();
  assert.equal(saved.mainScrollTop, 110);
  assert.equal(context.findActiveElement(saved.active), nextTitle);
  replacement.hidden = true;
  assert.equal(context.findActiveElement(saved.active), null);
  context.state.presentation = {};
  assert.equal(context.captureRenderState().active, null);
});

test('split return cannot revive missing rows, a changed scope or a previous page', async t => {
  const { render, prefs, reveals } = workspace(t, 'model');
  render('missing', { mainScrollTop: 500 });
  const missing = render('');
  assert.equal(missing.mainScrollTop, 0);
  assert.equal(missing.active.id, 'modelSearch');
  render('selected', { mainScrollTop: 500 });
  prefs.deviceFilter = 'other';
  assert.equal(render('').mainScrollTop, 0);
  render('selected', { mainScrollTop: 500 });
  render('');
  prefs.view = 'overview';
  render('');
  await Promise.resolve();
  assert.equal(reveals(), 0, 'late reveal must not scroll a replacement page');
  prefs.view = 'usage';
  render('');
  render('selected', { mainScrollTop: 500 });
  prefs.view = 'settings';
  assert.equal(render(''), undefined);
  assert.equal(render('selected'), undefined);
});
