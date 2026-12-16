'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { presentation } = require('../../src/electron/renderer/themes/macos-liquid-glass/index.js');
const { configureViewContext } = require('../../src/shared-ui/core/viewContext.js');
const { renderDevices } = require('../../src/shared-ui/views/devices.js');
const { renderUsageMetricRows } = require('../../src/shared-ui/views/usage.js');
const { t } = require('../../src/shared-ui/core/i18n.js');

function setup(tcase) {
  let split = true;
  const oldDocument = global.document;
  global.document = { body: { hasAttribute: key => split && key === 'data-macos27-style' } };
  tcase.after(() => {
    if (oldDocument === undefined) delete global.document;
    else global.document = oldDocument;
  });
  const period = {
    totalTokens: 120, clients: { codex: 80, claude: 30, cursor: 10 },
    clientModels: { codex: { expensive: 20, 'top<model>': 60 }, claude: { single: 30 } },
    clientModelCosts: { codex: { expensive: 8, 'top<model>': 2 } }
  };
  const device = { deviceId: 'mac', periods: { today: period, month: period } };
  const state = { prefs: { period: 'today', currency: 'USD' }, locale: 'en', presentation };
  configureViewContext({
    tr: (key, params) => t('en', key, params),
    escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    state, viewStats: () => ({ devices: [device] }),
    emptyHtml: () => '', renderTokenMix: () => '', uiIcon: name => '<svg>' + name + '</svg>'
  });
  return { period, device, state, disable: () => { split = false; },
    render: () => presentation.views.devices({}, renderDevices) };
}

test('only split Liquid Glass puts the highest-token model under each device tool', tcase => {
  const { render, disable } = setup(tcase);
  const html = render();
  const summary = html.match(/<summary class="mac-tool-heading"[^>]*>(.*?)<\/summary>/s)[1];
  assert.match(summary, /Codex.*top&lt;model&gt;.*75%.*60 Tokens.*\$2\.00/s);
  assert.doesNotMatch(summary, /expensive/);
  assert.match(html, /<\/summary>.*expensive.*<\/details>.*Claude.*single.*mac-model-cost">—.*Cursor/s);
  assert.equal(html.match(/top&lt;model&gt;/g).length, 1);
  assert.equal(html.match(/<details class="mac-tool-group"/g).length, 1);
  assert.equal(html.match(/class="mac-tool-model"/g).length, 3);
  assert.doesNotMatch(html, /device-tool-models/);
  disable();
  assert.equal(render(), renderDevices());
  assert.match(render(), /device-tool-models/);
  assert.doesNotMatch(render(), /mac-device-tools/);
});

test('disclosure tracks device, period and tool, independent of new rankings', tcase => {
  const { render, period, state, device } = setup(tcase);
  const key = () => render().match(/data-row-key="([^"]+)"/)[1];
  const original = key();
  period.clientModels.codex = { expensive: 70, next: 10 };
  period.clients.claude = 100;
  assert.equal(key(), original);
  assert.match(render(), /<summary [^>]+>.*expensive.*<\/summary>.*next/s);
  state.prefs.period = 'month';
  assert.notEqual(key(), original);
  state.prefs.period = 'today';
  device.deviceId = 'other';
  assert.notEqual(key(), original);
});

test('device details have no silent six-model cutoff or empty disclosure', tcase => {
  const { render, period } = setup(tcase);
  period.clientModels.codex = Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['m-' + i, i + 1]));
  assert.equal(render().match(/class="mac-tool-model"/g).length, 11);
  period.clientModels = {};
  assert.doesNotMatch(render(), /class="mac-tool-model"|<summary class="mac-tool-heading"/);
});

test('split status expansion, focus and nested scroll belong to the selected device', tcase => {
  const { render, device, state, disable } = setup(tcase);
  device.clientStatus = { codex: 'active' };
  const status = () => render().match(/<details class="device-status-details".*?<\/details>/s)[0];
  const key = status().match(/data-row-key="([^"]+)"/)[1];
  assert.ok(status().includes(`<summary id="${key}">`));
  assert.ok(status().includes(`class="status-tags" id="${key}-tags"`));
  device.clientStatus.cursor = 'waiting';
  assert.ok(status().includes(key));
  device.deviceId = 'other';
  assert.ok(!status().includes(key));
  disable();
  const unified = status();
  assert.doesNotMatch(unified, /data-row-key| id=/);
  state.presentation = {};
  assert.equal(status(), unified);
});

test('split Usage restores the exact disclosure or session button after reordering', tcase => {
  const { state, disable } = setup(tcase);
  const rows = ['shared / 中文', 'second'].map(key => ({
    key, name: key, value: 9, metrics: { totalTokens: 9, inputTokens: 9 }
  }));
  const render = kind => renderUsageMetricRows(rows, { kind });
  const ids = kind => [...render(kind).matchAll(/data-row-key="([^"]+)"/g)].map(match => match[1]);
  const [first, second] = ids('session');
  assert.notEqual(first, second);
  assert.notEqual(first, ids('project')[0]);
  assert.ok(render('session').includes(`<summary id="${first}">`));
  assert.ok(render('session').includes(`data-select-session="${rows[0].key}" id="${first}-open"`));
  rows[0].value++;
  rows.reverse();
  assert.deepEqual(ids('session'), [second, first]);
  disable();
  assert.deepEqual(ids('session'), rows.map(row => row.key));
  const unified = render('session');
  state.presentation = {};
  assert.equal(render('session'), unified);
});

test('split Usage disclosure and focus stay within the same device, filter and reporting window', tcase => {
  const { state, disable } = setup(tcase);
  const row = { key: 'same', name: 'Same', value: 5, metrics: { totalTokens: 5 } };
  const render = kind => renderUsageMetricRows([row], { kind });
  const key = kind => render(kind).match(/data-row-key="([^"]+)"/)[1];
  const session = key('session');
  const project = key('project');
  state.prefs.deviceFilter = 'another';
  assert.notEqual(key('project'), project);
  assert.ok(!render('session').includes(`id="${session}-open"`));
  state.prefs.deviceFilter = '';
  state.prefs.analysisClient = 'codex';
  assert.notEqual(key('session'), session);
  state.prefs.analysisClient = '';
  assert.equal(key('session'), session, 'empty filters are equivalent to absent ones');
  state.customRange = { kind: 'custom', from: '2026-12-11T00:00:00Z', to: '2026-12-12T00:00:00Z' };
  const custom = key('session');
  assert.notEqual(custom, session);
  state.customRange = { ...state.customRange };
  assert.equal(key('session'), custom);
  state.customRange.to = '2026-12-12T01:00:00Z';
  assert.notEqual(key('session'), custom);
  disable();
  assert.equal(key('session'), row.key);
});

test('split Devices omits the device-wide ranking but keeps per-tool model details', tcase => {
  const { render, period, disable } = setup(tcase);
  period.models = { 'fleet-model': 120 };
  const split = render();
  assert.ok(!split.includes(t('en', 'devices.models')));
  assert.doesNotMatch(split, /fleet-model/);
  assert.equal(split.match(/class="device-detail-section"/g).length, 1);
  assert.match(split, /top&lt;model&gt;.*expensive/s);
  disable();
  const standard = render();
  assert.ok(standard.includes(t('en', 'devices.models')));
  assert.match(standard, /fleet-model/);
});
