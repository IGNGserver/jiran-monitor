'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fixture } = require('../helpers/winuiFixture');
const { configureViewContext } = require('../../src/shared-ui/core/viewContext');
const { t } = require('../../src/shared-ui/core/i18n');
const { renderDevices } = require('../../src/shared-ui/views/devices');
const { bindWorkspaceActions } = require('../../src/shared-ui/core/presentation');
const { presentation: classic } = require('../../src/electron/renderer/themes/classic');
const { presentation: glass } = require('../../src/electron/renderer/themes/macos-liquid-glass');

function sample() {
  const { page, state } = fixture('zh-CN');
  const device = state.stats.devices[0];
  const period = device.periods.today = {
    totalTokens: 1000, costUsd: 5, clients: { antigravity: 700, codex: 300 },
    clientCosts: { antigravity: 4, codex: 1 },
    clientModels: { antigravity: { shared: 350, 'small<m>': 210 }, codex: { shared: 300 } },
    clientModelCosts: { antigravity: { 'small<m>': 0 }, codex: { shared: 1 } },
    models: { shared: 650, 'small<m>': 210, unknown: 140 }, modelCosts: { shared: 1, 'small<m>': 0 }
  };
  device.clientStatus = { codex: 'active' };
  const mica = () => page('devices', { selectedDeviceId: device.deviceId }).detail;
  function html(presentation) {
    state.prefs.selectedDeviceId = device.deviceId;
    state.presentation = presentation;
    configureViewContext({
      state, tr: (key, params) => t('zh-CN', key, params), viewStats: () => state.stats,
      escapeHtml: value => String(value).replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
      uiIcon: () => '', renderTokenMix: () => '', emptyHtml: key => key
    });
    return presentation.views.devices({}, renderDevices);
  }
  return { device, period, state, mica, html };
}

test('Classic keeps two share denominators and separate model prices without changing the default or Glass', () => {
  const { html, period } = sample();
  const result = html(classic);
  assert.match(result, /Antigravity.*shared.*50%.*350.*—.*<\/summary>.*small&lt;m&gt;.*30%.*\$0\.0000.*<\/details>.*Codex.*shared.*100%.*\$1\.00.*设备模型.*shared.*65%.*650/s);
  assert.equal(result.match(/<details class="classic-tool"/g).length, 1);
  assert.doesNotMatch(result, /small<m>/);
  assert.match(renderDevices(), /device-tool-models/);
  assert.doesNotMatch(html(glass), /classic-tool|设备模型/);
  period.clientModels = {};
  assert.doesNotMatch(html(classic), /<details class="classic-tool"/);
  assert.match(html(classic), /设备模型.*unknown/s);
});

test('Device totals and tools keep unreported costs distinct from explicitly free usage', () => {
  const { period, mica, html } = sample();
  delete period.costUsd;
  period.clientCosts = { codex: 0 };
  const result = html(classic);
  assert.match(result, /summary-chip[^]*费用<\/span><strong>—<\/strong>/);
  assert.match(renderDevices(), /费用<\/span><strong>\$0\.0000<\/strong>/);
  assert.match(result, /Antigravity[^]*?700<\/div>\s*<div class="row-cost">—<\/div>/);
  assert.match(result, /Codex[^]*?300<\/div>\s*<div class="row-cost">\$0\.0000<\/div>/);
  const rows = mica().rows;
  assert.equal(rows[1].value, '—');
  assert.match(rows.find(row => row.title === 'Antigravity').note, /70% · —/);
  assert.match(rows.find(row => row.title === 'Codex').note, /30% · \$0\.0000/);
  const liquid = html(glass);
  assert.match(liquid, /device-row-usage">[^<]+ · —</);
  assert.match(liquid, /费用<\/span><strong>—<\/strong>/);
  assert.match(liquid, /mac-tool-amount">700<small>—<\/small>/);
  assert.match(liquid, /mac-tool-amount">300<small>\$0\.0000<\/small>/);
  period.costUsd = 0;
  assert.match(html(glass), /费用<\/span><strong>\$0\.0000<\/strong>/);
  assert.equal(mica().rows[1].value, '$0.0000');
  assert.match(html(classic), /费用<\/span><strong>\$0\.0000<\/strong>/);
});

test('Classic and Mica retain long tails, leading models and stable device/period/tool identities', () => {
  const { device, period, state, mica, html } = sample();
  const models = Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['m' + i, 10 + i]));
  period.clientModels.antigravity = models;
  for (let i = 0; i < 11; i++) {
    period.clients['tool' + i] = 1;
    period.clientModels['tool' + i] = { ['other' + i]: 1 };
    period.models['other' + i] = 1;
  }
  const key = () => html(classic).match(/<details class="classic-tool" data-row-key="([^"]+)"/)[1];
  const original = key();
  const before = mica().rows.find(row => row.title === 'Antigravity');
  assert.equal(before.meters.length, 10);
  assert.equal(before.meters[0].title, 'm9');
  assert.equal(mica().rows.filter(row => row.percent != null).length, 13);
  assert.equal(html(classic).match(/class="classic-tool"/g).length, 13);
  assert.equal(html(classic).match(/>other\d+</g).length, 22);
  assert.match(html(classic), /m9.*<\/summary>.*m0/s);
  models.m0 = 110;
  period.clients.codex = 800;
  assert.equal(key(), original);
  assert.match(html(classic), /<summary [^>]+>.*m0.*<\/summary>/s);
  assert.equal(mica().rows.find(row => row.title === 'Antigravity').disclosure, before.disclosure);
  device.periods.month = period;
  state.prefs.period = 'month';
  assert.notEqual(key(), original);
  assert.notEqual(mica().rows.find(row => row.title === 'Antigravity').disclosure, before.disclosure);
  state.prefs.period = 'today';
  device.deviceId = 'another';
  assert.notEqual(key(), original);
});

test('Classic status belongs to the device and usage disclosure belongs to the reporting scope', () => {
  const { html, state } = sample();
  html(classic);
  const key = kind => classic.disclosureKey(kind, 'same');
  const status = key('device-status');
  const session = key('session');
  assert.notEqual(session, key('model'));
  state.prefs.deviceFilter = 'other';
  assert.equal(status, key('device-status'));
  assert.notEqual(session, key('session'));
  state.prefs.deviceFilter = '';
  state.customRange = { kind: 'custom', from: 'a', to: 'b' };
  const range = key('session');
  state.customRange.to = 'c';
  assert.notEqual(range, key('session'));
});

test('Mica device detail keeps totals, status and zero separate from missing and null model costs', () => {
  const { mica, period } = sample();
  const rows = mica().rows;
  assert.deepEqual(rows.slice(0, 2).map(row => row.value), ['1,000', '$5.00']);
  assert.equal(rows.at(-1).meters[0].value, '活跃');
  const tool = rows.find(row => row.title === 'Antigravity');
  assert.deepEqual(tool.meters.map(row => row.note), ['50% · —', '30% · $0.0000']);
  assert.equal(rows.find(row => row.title === 'Codex').disclosure, undefined);
  period.clientModelCosts.antigravity.shared = null;
  assert.equal(mica().rows.find(row => row.title === 'Antigravity').meters[0].note, '50% · —');
  period.metricAvailability = { components: false };
  assert.equal(mica().rows[2].note, t('zh-CN', 'data.unavailable'));
});

test('Mica does not manufacture token components when details are unavailable', () => {
  const { period, page } = fixture();
  period.metricAvailability = { clientComponents: false };
  period.clientModels = {};
  const tool = page('usage', { usageTab: 'tools', selectedToolId: 'codex' });
  assert.deepEqual(tool.detail.rows.map(row => row.note), [t('en', 'data.unavailable'), t('en', 'tools.modelsUnavailable')]);
  const session = page('usage', { usageTab: 'sessions', selectedSessionId: 'example' });
  assert.ok(session.detail.rows.some(row => row.note === t('en', 'data.unavailable')));
  assert.ok(!session.detail.rows.some(row => row.title === t('en', 'usage.uncached')));
});

test('Mica history loading, failure, empty and stale refresh respect the selected device', () => {
  const { page, state, registry } = fixture();
  const deviceFilter = 'demo1';
  Object.assign(state, { historyLoading: true, historyLoadingDeviceId: deviceFilter });
  const pending = page('trends', { deviceFilter });
  assert.equal(pending.loading, t('en', 'loading'));
  assert.equal(pending.metrics, undefined);
  assert.equal(page('overview').cards[0].empty, t('en', 'loading'));
  Object.assign(state, { historyLoading: false, historyError: Error('failed'), historyErrorDeviceId: deviceFilter });
  let attempts = 0;
  bindWorkspaceActions({ retryHistory: () => attempts++ });
  for (const view of ['trends', 'overview']) {
    const failed = page(view);
    assert.ok(JSON.stringify(failed).includes(t('en', 'error.generic')));
    registry.invoke(failed.buttons[0].key);
    assert.equal(failed.cards[0]?.points.length || 0, 0);
  }
  assert.equal(attempts, 2);
  assert.ok(page('trends', { deviceFilter: '' }).cards[0].points.length);
  state.history = { daily: [] };
  assert.equal(page('trends').notice, t('en', 'empty.history'));
  assert.equal(page('overview').cards[0].note, '');
  state.history.daily = [{ date: '2026-12-01', tokens: 0 }];
  state.historyStale = true;
  state.historyLoading = true;
  assert.equal(page('trends').metrics[0].value, '0');
});

test('Mica keeps a total-only activity series and suppresses stale isolation until attribution exists', () => {
  const { page, state } = fixture();
  state.trendsIsolatedSeries = 'codex';
  state.history.daily = [{ date: '2026-12-01', tokens: 50, activeTimeMs: 3600000, perClient: { codex: { tokens: 50 } } }];
  const card = page('trends', { trendsMetric: 'activeTime' }).cards[0];
  assert.deepEqual(card.rows, []);
  assert.equal(card.points[0].value, 3600000);
  assert.equal(card.points[0].parts, undefined);
  assert.equal(page('trends', { trendsMetric: 'tokens' }).cards[0].rows[0].selected, true);
});

test('Mica keeps account pools, limiting windows and critical health together', () => {
  const { state, page } = fixture();
  state.stats.limits.providers = [{ provider: 'antigravity', status: 'ok', windows: [
    { kind: 'session', label: 'Pro 5-hour', remainingPercent: 0 },
    { kind: 'weekly', label: 'Pro weekly', remainingPercent: 25 },
    { kind: 'session', label: 'Flash 5-hour', remainingPercent: 60 },
    { kind: 'weekly', label: 'Flash weekly', remainingPercent: 95 }
  ] }];
  const row = page('limits').cards[0].rows[0];
  assert.equal(row.warning, true);
  assert.ok(!row.note.includes(t('en', 'accounts.statusOk')));
  assert.deepEqual(row.meters.map(m => m.title.split(' · ')[0]), ['Pro', 'Pro', 'Flash', 'Flash']);
  assert.deepEqual(page('overview').cards[1].rows[0].meters.map(m => m.percent), [0, 60]);
});

test('Mica overview actions target stable records and model lookup is independent of list search', () => {
  const { page, registry } = fixture();
  const calls = [];
  bindWorkspaceActions({ openListRow: row => calls.push(row) });
  const overview = page('overview');
  registry.invoke(overview.cards[2].rows[0].key);
  registry.invoke(overview.cards[3].rows.find(row => row.title === 'Laptop').key);
  assert.deepEqual(calls, [{ selectTool: 'codex' }, { selectDevice: 'demo1' }]);
  const result = page('usage', { usageTab: 'models', selectedModelId: 'gpt-5.4', modelQuery: 'claude' });
  assert.equal(result.detail.title, 'gpt-5.4');
  assert.equal(result.fields[0].selected, 'claude');
  assert.deepEqual(result.cards[0].rows.map(row => row.title), ['claude-sonnet']);
});
