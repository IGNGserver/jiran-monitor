'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { histories } = require('../../src/electron/memberChecks');
const { fixture } = require('../helpers/winuiFixture');
const { t } = require('../../src/shared-ui/core/i18n');
const { memberCards, memberIndex, compareChecks } = require('../../src/shared-ui/core/memberChecks');
const { memberActions } = require('../../src/shared-ui/core/memberActions');
const { renderMemberChecks } = require('../../src/shared-ui/views/memberChecks');
const { renderFingerprintSources, renderFingerprintWorkspace } = require('../../src/shared-ui/views/modelFingerprints');
const { monitorActions } = require('../../src/shared-ui/core/monitorActions');
const { localEvidence } = require('../../src/shared-ui/core/modelTrace');
const { configureTransport } = require('../../src/shared-ui/transport/index');
const { configureViewContext } = require('../../src/shared-ui/core/viewContext');
const { bindWorkspaceActions, configurePresentation } = require('../../src/shared-ui/core/presentation');

const at = Date.now();
function local(locale = 'zh-CN') {
  const setup = fixture(locale);
  const { state } = setup;
  state.modelEvidenceAvailable = true;
  state.desktopSettings.hubMode = 'local';
  const call = (model, effort, exchange, sessionId = 'secret-session') => ({ clientModel: model, sessionId, effort, exchange, at });
  state.monitor = {
    enabled: true, days: 30, aliases: [], runs: [], records: [], memberChecks: histories({}, 0, at),
    antigravity: { scanned: true, rows: [
      call('gemini-X', 'high', 2), call('gemini-Y', 'low', 2), call('', '', 1),
      call('gemini-X', '', 2, 'other'), call('gemini-X', 'medium', null), call('gemini-Y', 'high', null)
    ] }
  };
  Object.assign(state.monitor.memberChecks.antigravity, { model: 'gemini-X', effort: 'high', route: 'plan' });
  return setup;
}

test('label review keeps missing evidence unknown and isolates mixed-model questions by session', () => {
  const { state } = local();
  const index = memberIndex(state.monitor, 'antigravity');
  assert.equal(index.differences.length, 3);
  assert.equal(index.multi.size, 1);
  assert.equal(index.multiple.length, 2);
  assert.equal(index.rows[2].differ, false);
  assert.equal(index.rows[3].effortDiffers, false);
  state.memberFilter = 'breakdown';
  assert.equal(index.breakdown.reduce((count, row) => count + row.count, 0), 6);
  assert.ok(memberCards(state)[3].rows.some(row => row.title.includes('gemini-X · High')));
  state.memberFilter = 'mixed';
  const cards = memberCards(state);
  assert.equal(cards[3].rows.length, 2);
  assert.match(cards[3].rows[1].sub, /推理档位有差异/);
  assert.doesNotMatch(JSON.stringify(cards), /secret-session/);
  state.memberClient = 'codex';
  const row = { client: 'codex', declaredModel: 'gpt-small', observedModel: 'gpt-release', provider: 'test',
    metadataMatch: false, sessionId: 'secret-session', at };
  state.monitor.records.push(row);
  state.monitor.aliases.push(['codex', 'test', 'gpt-small', 'gpt-release']);
  state.monitor.memberChecks.codex.model = row.declaredModel;
  assert.equal(memberIndex(state.monitor, 'codex').differences.length, 0);
  state.memberFilter = 'all';
  assert.match(memberCards(state)[3].rows[0].value, /gpt-small → gpt-release/);
  state.desktopSettings.hubMode = 'client';
  assert.deepEqual(memberCards(state), []);
});

test('comparison picks the earliest compatible baseline and reports changed task numbers even on equal totals', () => {
  const run = { version: 1, marks: [1, 1, 0, 1, 1, 1], recorded: 'm', recordedEffort: 'high',
    source: 'returned', manual: false, route: 'plan', at };
  const first = { ...run, marks: [0, 1, 1, 1, 1, 1], at: at - 5000 };
  const candidates = [run, { ...run, at: at - 1000 }, first];
  assert.deepEqual(compareChecks(candidates, 0), { at: first.at, delta: 0, changed: [1, 3] });
  for (const extra of [{ version: 2 }, { manual: true }, { source: 'requested' }, { mixed: true },
    { recorded: 'other' }, { recordedEffort: '' }, { recordedEffort: 'low' }, { route: 'credits' }, { marks: null }]) {
    assert.equal(compareChecks([run, { ...first, ...extra }], 0), null);
  }
});

test('Mac workspace localizes both sources in five languages and isolates membership from the API pane', () => {
  for (const locale of ['zh-CN', 'zh-TW', 'en', 'ko', 'ja']) {
    const { state } = local(locale);
    configureViewContext({ state, tr: (key, params) => t(locale, key, params),
      escapeHtml: value => String(value).replaceAll('<', '&lt;') });
    configurePresentation({ fingerprintsInUsage: true, renderMemberChecks });
    state.presentation = { fingerprintsInUsage: true };
    state.prefs = { view: 'usage', usageTab: 'fingerprints' };
    const html = renderFingerprintWorkspace();
    assert.ok(html.includes(t(locale, 'member.title')));
    assert.match(html, /data-member-action="withQuota"/);
    assert.doesNotMatch(html, /member\.[a-z]|secret-session|undefined/);
    state.desktopSettings.hubMode = 'client';
    assert.doesNotMatch(renderFingerprintWorkspace(), /member-checks|gemini-X/);
    const sources = renderFingerprintSources();
    assert.ok(sources.includes(t(locale, 'member.device')) && sources.includes(t(locale, 'member.channels')));
    assert.match(sources, /aria-pressed="true" data-fp-source="api"/);
    state.fingerprintSource = 'membership';
    state.managementStatus = 'failed';
    assert.match(renderFingerprintSources(), /aria-pressed="true" data-fp-source="membership"/);
    assert.doesNotMatch(renderFingerprintWorkspace(), /gemini-X|data-retry-management/);
    state.membershipMonitor = { ...state.monitor, limits: { providers: [] } };
    assert.match(renderFingerprintWorkspace(), /gemini-X/);
    assert.equal(localEvidence(state), null);
    state.memberClient = 'codex';
    assert.deepEqual(memberCards(state)[2].rows, [], 'must not show the 32% fleet reading');
    state.membershipMonitor.limits = { providers: [{ provider: 'codex', status: 'ok',
      windows: [{ label: 'Weekly', remainingPercent: 25 }] }] };
    assert.equal(memberCards(state)[2].rows[0].value, '25%');
    state.membershipMonitor = { enabled: false, memberChecks: null };
    assert.match(renderFingerprintWorkspace(), /data-member-action="enable"/);
    state.desktopSettings.collectionPaused = true;
    assert.doesNotMatch(renderFingerprintWorkspace(), /data-member-action/);
    state.modelEvidenceAvailable = false;
    assert.equal(renderFingerprintSources(), '');
    assert.doesNotMatch(renderFingerprintWorkspace(), /member-checks/);
  }
  configurePresentation();
});

test('membership polling stops on source change and ignores stale results while preserving local mode isolation', async () => {
  const { state } = local();
  state.presentation = { fingerprintsInUsage: true };
  state.prefs = { view: 'usage', usageTab: 'fingerprints' };
  state.desktopSettings.hubMode = 'client';
  const snapshot = state.monitor;
  const requests = [];
  const renders = [];
  configureTransport({ request(path, options) {
    return new Promise(resolve => requests.push({ path, options, resolve }));
  } });
  const monitor = monitorActions(state, { render: options => renders.push(options) });
  monitor.sync();
  assert.equal(state.monitor, null);
  assert.equal(requests.length, 0);
  state.fingerprintSource = 'membership';
  monitor.sync();
  assert.equal(requests.length, 1);
  state.fingerprintSource = 'api';
  monitor.sync();
  requests[0].resolve(snapshot);
  await monitor.poll();
  assert.equal(state.membershipMonitor, null);
  assert.equal(renders.length, 0);
  state.fingerprintSource = 'membership';
  monitor.sync();
  requests[1].resolve(snapshot);
  await Promise.resolve();
  assert.equal(state.membershipMonitor, snapshot);
  assert.equal(localEvidence(state), null);
  await assert.rejects(monitor.change('clear'), { code: 'invalid_monitor_action' });
  const save = monitor.change('member', { client: 'codex', op: 'effort', value: 'low' });
  requests[2].resolve(snapshot);
  await save;
  assert.equal(requests[2].options.method, 'POST');
  assert.ok(requests.every(r => r.path === '/api/model-evidence/membership'));
  assert.deepEqual(renders, [{ quiet: true }, { quiet: true }]);
  state.prefs.usageTab = 'sessions';
  monitor.sync();
  await monitor.poll(true);
  assert.equal(requests.length, 3);
  assert.equal(state.membershipMonitor, null);
});

test('WinUI can select local checks when the Hub has no fingerprint grant', () => {
  const { state, registry, page } = local();
  state.desktopSettings.hubMode = 'client';
  state.managementStatus = 'failed';
  state.membershipMonitor = state.monitor;
  state.monitor = null;
  const events = [];
  bindWorkspaceActions({ selectFingerprintSource: value => events.push(value) });
  const settings = page('settings', { managementSection: 'model-fingerprints' });
  const choice = settings.cards.flatMap(card => card.settings || []).find(field => field.id === 'fp-source');
  assert.equal(choice.selected, 'api');
  registry.invoke(choice.key, 'invalid');
  registry.invoke(choice.key, 'membership');
  assert.deepEqual(events, ['membership']);
  state.fingerprintSource = 'membership';
  const html = JSON.stringify(page('settings'));
  assert.match(html, /gemini-X/);
  assert.doesNotMatch(html, /secret-session|retry-management/);
  configurePresentation();
});

test('WinUI uses the same choices, rejects stale commands and never projects session identifiers or prompts', () => {
  const { state, page, registry } = local();
  const events = [];
  bindWorkspaceActions({ member: (...args) => events.push(args) });
  const model = page('settings');
  const fields = model.cards.flatMap(card => card.settings || []);
  const effort = fields.find(field => field.id === 'member-effort');
  assert.equal(effort.selected, 'high');
  registry.invoke(effort.key, 'invalid');
  registry.invoke(effort.key, 'medium');
  const begin = model.cards.flatMap(card => card.buttons || []).find(b => b.title === '复制测试题');
  registry.invoke(begin.key, 'unexpected-value');
  registry.invoke(begin.key);
  assert.deepEqual(events, [['effort', 'medium'], ['begin']]);
  state.monitor.memberChecks.antigravity.pending = {
    id: '1234567890', at, readings: [], before: null, prompt: 'secret-prompt'
  };
  const check = page('settings');
  registry.invoke(effort.key, 'high');
  assert.equal(events.length, 2);
  assert.doesNotMatch(JSON.stringify(check), /secret-session|secret-prompt/);
  assert.match(JSON.stringify(check), /JIRAN-V1-1234567890/);
  configurePresentation();
});

test('copy and paste stay local, validate the exact code before IPC and handle a canceled quota dialog', async () => {
  const { state } = local();
  const commands = [];
  const copied = [];
  const replies = ['private text', 'JIRAN-V1-ABCDEF1234 ABCABC', 'JIRAN-V1-1234567890 ABCABC', null];
  const errors = [];
  configureTransport({ request() { assert.fail('unexpected network'); }, copyText(text) { copied.push(text); } });
  const { command } = memberActions(state, { render() {}, showToast(text) { errors.push(text); },
    promptForValue: () => replies.shift(), change(action, value) { commands.push({ action, value }); } });
  state.monitor.memberChecks.antigravity.pending = { id: '1234567890', before: null, prompt: 'six tasks' };
  await command('copy');
  assert.deepEqual(copied, ['six tasks']);
  await command('paste');
  await command('paste');
  assert.equal(commands.length, 0);
  assert.equal(errors.at(-1), t('zh-CN', 'member.badAnswer'));
  await command('paste');
  assert.equal(commands[0].value.value.reply, 'JIRAN-V1-1234567890 ABCABC');
  await command('quota');
  assert.equal(commands.length, 1);
});

test('a native menu selection during refresh is applied immediately', async () => {
  const { state } = local();
  state.prefs = { view: 'usage', usageTab: 'fingerprints' };
  state.presentation = { fingerprintsInUsage: true };
  const changes = [];
  let finish;
  const { command } = memberActions(state, {
    render() {}, showToast() {}, refresh: () => new Promise(resolve => { finish = resolve; }),
    change: (_, { op, value }) => changes.push([op, value])
  });
  const pending = command('refresh');
  await command('effort', 'medium');
  assert.deepEqual(changes, [['effort', 'medium']]);
  finish();
  await pending;
});
