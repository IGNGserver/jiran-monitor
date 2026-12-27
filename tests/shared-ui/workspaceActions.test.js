'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createWorkspaceActions } = require('../../src/shared-ui/core/workspaceActions');
const { quotaSummary } = require('../../src/shared-ui/core/overviewModel');
const {
  configurePresentation, bindWorkspaceActions, publishControl, dispatchAction, renderPage
} = require('../../src/shared-ui/core/presentation');

test('a presentation can replace a page and consume control state without owning business actions', () => {
  const events = [];
  const fallback = () => 'shared';
  configurePresentation({
    controls: { periods: model => events.push(model.selected) },
    views: { usage: (model, renderDefault) => model.title + ' ' + renderDefault() }
  });
  assert.equal(renderPage('usage', fallback, { title: 'custom' }), 'custom shared');
  assert.equal(renderPage('settings', fallback), 'shared');
  publishControl('periods', { selected: 'day' });
  assert.equal(dispatchAction('selectPeriod', 'month'), false);
  bindWorkspaceActions({ selectPeriod: period => events.push(period) });
  assert.equal(dispatchAction('selectPeriod', 'month'), true);
  assert.equal(dispatchAction('constructor'), false);
  configurePresentation();
  assert.equal(dispatchAction('selectPeriod', 'total'), false);
  assert.deepEqual(events, ['day', 'month']);
});

test('period actions ignore stale choices, clear custom results and finish preset loads quietly', async () => {
  const { promise, resolve } = Promise.withResolvers();
  const renders = [];
  const saved = [];
  const state = { prefs: { period: 'custom' }, customPeriod: {}, customRange: {} };
  const actions = createWorkspaceActions({
    state, savePrefs: patch => saved.push(patch), render: options => renders.push(options),
    animateDataUpdate() {}, periodTabs: () => ['day', 'week'], fleetTimeZone: () => 'UTC',
    presetRangeWindow: period => period === 'week' && { start: 1 }, loadPresetRange: () => promise
  });
  actions.selectPeriod('removed');
  assert.equal(state.prefs.period, 'custom');
  actions.selectPeriod('week');
  assert.equal(state.customPeriod, null);
  assert.equal(state.customRange, null);
  assert.deepEqual(saved, [{ period: 'week' }]);
  assert.deepEqual(renders, [undefined]);
  resolve();
  await promise;
  assert.deepEqual(renders, [undefined, { quiet: true }]);
});

test('quota details refer to the visible meter and omit stale reset times', () => {
  const card = { name: 'A', plan: 'Pro', lowestRemaining: 3, windows: [
    { remaining: 3, showMeter: false, resetsAt: 1 }, { remaining: 3, resetsAt: 2 }
  ] };
  assert.deepEqual(quotaSummary(card, 'A'), { provider: 'A', duplicate: true, reset: 2, detail: 'Pro' });
  assert.equal(quotaSummary({ ...card, stale: true }, 'A').reset, null);
  assert.equal(quotaSummary(card, 'A', 'Offline').reset, null);
});

test('row commands capture stable values and return focus to the visible menu trigger', () => {
  const { rowCommand } = require('../../src/shared-ui/core/workspaceActions');
  const focus = { attribute: 'data-management-focus', value: 'row-1' };
  const button = {
    closest: selector => selector === '.row-action-menu'
      ? { querySelector: () => ({ dataset: { managementFocus: 'row-1' } }) }
      : selector.includes('[' + button.attribute + ']') ? button : null,
    hasAttribute: attribute => attribute === button.attribute,
    getAttribute: () => 'id'
  };
  for (const name of ['account-refresh', 'account-toggle', 'account-edit', 'account-delete',
    'rename-device', 'delete-device', 'pricing-edit', 'pricing-delete']) {
    button.attribute = 'data-' + name;
    assert.deepEqual(rowCommand(button), { name, value: 'id', focus });
  }
  button.disabled = true;
  assert.equal(rowCommand(button), null);
  button.disabled = false;
  for (const removed of ['pricing-upstream', 'subscription-edit', 'subscription-delete']) {
    button.attribute = 'data-' + removed;
    assert.equal(rowCommand(button), null);
  }
  button.attribute = 'data-unknown';
  assert.equal(rowCommand(button), null);
});

test('only opted-in presentations route the fifth Usage segment to fingerprints', () => {
  const events = [];
  const state = { presentation: {} };
  const commands = createWorkspaceActions({ state, switchView: (...args) => events.push(args) });
  commands.selectUsageTab('fingerprints');
  assert.deepEqual(events, []);
  state.presentation.fingerprintsInUsage = true;
  commands.selectUsageTab('fingerprints');
  assert.deepEqual(events, [['usage', { tab: 'fingerprints', clearDetail: true }]]);
});

test('usage navigation compares the previous tab before clearing detail in the route commit', () => {
  const state = { prefs: { view: 'usage', usageTab: 'models', selectedModelId: 'old' } };
  const events = [];
  const handlers = createWorkspaceActions({
    state, savePrefs: () => assert.fail('only switchView persists navigation'),
    render: () => assert.fail('only switchView renders the new page'),
    switchView(view, options) { events.push([view, state.prefs.usageTab, options]); }
  });
  handlers.selectUsageTab('sessions');
  handlers.selectUsageTab('unknown');
  assert.deepEqual(events, [['usage', 'models', { tab: 'sessions', clearDetail: true }]]);
});
