'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { projectDays, resolvedRGB } = require('../../src/electron/renderer/themes/macos-liquid-glass/overview');
const { presentation } = require('../../src/electron/renderer/themes/macos-liquid-glass');
const { configureViewContext } = require('../../src/shared-ui/core/viewContext');
const { syncMacosOverview } = require('../../src/electron/macosOverview');

test('Overview uses resolved sRGB roles, clamping out-of-gamut text without changing meter fills', () => {
  assert.deepEqual(resolvedRGB('color(srgb 0.136627 0.522863 0.233843)'), { red: 0.136627, green: 0.522863, blue: 0.233843 });
  assert.deepEqual(resolvedRGB('color(srgb -0.0133618 0.394531 0.136057)'), { red: 0, green: 0.394531, blue: 0.136057 });
  assert.deepEqual(resolvedRGB('color(srgb 0.5 0 1.02)'), { red: 0.5, green: 0, blue: 1 });
  assert.deepEqual(resolvedRGB('rgb(6, 71, 37)'), { red: 6 / 255, green: 71 / 255, blue: 37 / 255 });
  assert.deepEqual(resolvedRGB('color(srgb 0.1 none 0.1)'), null);
  assert.deepEqual(resolvedRGB('var(--mac-ok)'), null);
});

test('native readings preserve missing metrics and genuine zeros independently', () => {
  const [first, second, third] = projectDays([
    { date: '2026-12-10', tokens: 0, cost: null },
    { date: '2026-12-11', tokens: null, cost: 0 },
    { date: '2026-12-12', tokens: 120, cost: 1, analysisUnknown: true }
  ], 'USD');
  assert.deepEqual(first, { date: '2026-12-10', tokens: 0, cost: null, tokenText: '0', costText: '—' });
  assert.equal(second.tokenText, '—');
  assert.equal(second.cost, 0);
  assert.notEqual(second.costText, '—');
  assert.equal(third.tokens, null);
  assert.equal(third.cost, null);
});

test('compact overview keeps the same daily columns when calendar coloring changes', () => {
  const prefs = { view: 'overview', currency: 'USD' };
  configureViewContext({ state: { prefs }, tr: key => key, escapeHtml: String });
  const days = [
    { date: '2026-12-19', tokens: 32, cost: 7 },
    { date: '2026-12-20', tokens: null, cost: 0 }
  ];
  const table = presentation.chartDetails('heatmap', days, 'cost');
  assert.equal(table, presentation.chartDetails('heatmap', days, 'tokens'));
  assert.match(table, /stats.tokens<\/th><th scope="col">stats.cost/);
  assert.match(table, /2026-12-20<\/th><td>—<\/td><td>\$0\.0000/);
  assert.match(table, /2026-12-19<\/th><td>32<\/td><td>\$7\.00/);
});

test('unsafe frames and malformed calendar indices stay in the renderer', () => {
  const win = { isDestroyed: () => false, getNativeWindowHandle: () => assert.fail('unexpected native call') };
  const model = { weekdays: Array(7).fill('day'), start: 0, days: [], heat: [] };
  const request = { width: 1000, height: 700, x: 0, y: 0, gutter: 24, revision: 1, model };
  for (const patch of [{ x: NaN }, { height: -1 }, { width: Infinity }, { model: { ...model, start: 7 } },
    { model: { ...model, weekdays: [] } }, { model: { ...model, heat: Array(91).fill({}) } }]) {
    assert.equal(syncMacosOverview(win, { ...request, ...patch }, 1), false);
  }
});
