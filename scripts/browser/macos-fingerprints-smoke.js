'use strict';

// Hub requests use route and method only. Exercise membership IPC against
// an isolated device and synthetic transcripts, never the user's profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createModelMonitor } = require('../../src/electron/modelMonitor');
const { createRequestRouter } = require('../../src/electron/desktopRequestRouter');
const profile = {
  id: '11111111-1111-4111-8111-111111111111', name: '示例渠道',
  baseUrl: 'https://gateway.example/v1', protocol: 'openai_chat',
  requestedModel: 'atlas', expectedModel: 'atlas', acceptedAliases: [],
  recipe: { id: 'identity_v1', preset: 'standard', outputCap: 128 },
  authKind: 'api_key', credentialConfigured: true, configRevision: 2,
  evidenceRevision: 1, bindingRevision: 1, planVersion: 'plan-1',
  schedule: { enabled: false }, manualCheckReady: true
};
const runId = '22222222-2222-4222-8222-222222222222';
const responses = {
  capabilities: { authenticated: true, role: 'client',
    capabilities: { hubModelFingerprints: true, modelFingerprintVersion: 1 } },
  options: { version: 1, insightsVersion: 1, ready: true,
    execution: { state: 'ready', dispatchEnabled: true, workerReady: true, keyringReady: true } },
  profiles: { items: [profile] },
  runs: { items: [{ id: runId, profileId: profile.id, queuedAt: '2026-12-22T00:00:00Z',
    source: 'manual', state: 'completed', outcome: 'ok', valid: 1, planned: 1 }] },
  [runId]: { run: { id: runId, profileId: profile.id, state: 'completed', outcome: 'ok' }, samples: [] },
  status: {}, alerts: { items: [] }, insights: { items: [] }
};

module.exports = function fingerprintSmoke(win, waitFor, checkUsageTabPosition) {
  const read = expression => win.webContents.executeJavaScript(expression);
  const element = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const wait = selector => waitFor(win, '!!' + element(selector));
  const click = selector => read(element(selector) + '.click()');
  const writes = [];
  let supported = false;
  let fingerprintReads = 0;
  let capabilityReads = 0;
  let membershipReads = 0;
  const home = require('electron').app.getPath('userData');
  const logs = path.join(home, '.gemini/antigravity/brain', profile.id, '.system_generated/logs');
  fs.mkdirSync(logs, { recursive: true });
  function append(prompt, reply) {
    const rows = [{ type: 'USER_INPUT', source: 'USER_EXPLICIT', content: prompt },
      { source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', model: 'gemini-demo-high',
        created_at: new Date().toISOString(), content: reply }];
    fs.appendFileSync(path.join(logs, 'transcript.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  }
  append('synthetic question', 'synthetic reply');
  const sessions = path.join(home, '.codex/sessions');
  fs.mkdirSync(sessions, { recursive: true });
  const codex = [
    { type: 'turn_context', payload: { model: 'gpt-demo', reasoning_effort: 'max' } },
    { type: 'event_msg', payload: { type: 'user_message', message: 'synthetic question' } },
    ...Array.from({ length: 12 }, (_, i) => ({
      type: 'event_msg', timestamp: new Date(Date.now() - (12 - i) * 1000).toISOString(),
      payload: { type: 'token_count', info: { last_token_usage: { output_tokens: 10 } } }
    }))
  ];
  fs.writeFileSync(path.join(sessions, runId + '.jsonl'), codex.map(row => JSON.stringify(row)).join('\n') + '\n');
  const device = {
    limits: { providers: [{ provider: 'antigravity', status: 'ok', updatedAt: new Date().toISOString(),
      windows: [{ label: 'Gemini', kind: 'weekly', remainingPercent: 83 }] }] },
    today: { sessions: [{ client: 'codex', sessionId: runId }] }
  };
  const modelMonitor = createModelMonitor({ home, file: () => path.join(home, 'checks.json'), device: () => device });
  modelMonitor.start(true, { membershipOnly: true });
  const router = createRequestRouter({ modelMonitor, getSettings: () => ({ hubMode: 'client' }) });
  const scroll = selector => read(element(selector) + '.scrollIntoView({block:"center", behavior:"instant"})');
  let controls = [];
  let reader;
  let reports = 0;
  const lib = path.join(home, 'fingerprint-probe.dylib');
  require('node:child_process').execFileSync('xcrun', ['clang', '-fobjc-arc', '-dynamiclib', '-framework', 'AppKit',
    path.join(__dirname, 'OverviewProbe.m'), '-o', lib]);
  const probes = require('koffi').load(lib);
  const probeMembership = probes.func('double membershipProbe(uintptr_t, const char *, double, int)');
  const handle = win.getNativeWindowHandle().readBigUInt64LE();
  const member = (title = null, offset = -1, action = -1) => probeMembership(handle, title, offset, action);
  function observeReader(request) {
    reports++;
    reader = request?.membership ? request : null;
  }
  async function capture(name) {
    const dir = process.env.JIRAN_GLASS_SCREENSHOTS;
    if (!dir) return;
    // Capture just the synthetic window, including its native AppKit controls.
    const id = win.getMediaSourceId().split(':')[1];
    assert.match(id, /^[1-9]\d*$/);
    require('node:fs').mkdirSync(dir, { recursive: true });
    await require('node:timers/promises').setTimeout(400);
    require('node:child_process').execFileSync('/usr/sbin/screencapture',
      ['-x', '-o', '-l', id, require('node:path').join(dir, name + '.png')]);
  }
  async function request(_, url, method, body) {
    if (url === '/api/model-evidence/membership') {
      if (method === 'GET') membershipReads++;
      return { ok: true, data: await router.route(url, { method, body }) };
    }
    if (url === '/api/capabilities') capabilityReads++;
    if (url === '/api/capabilities' && !supported) {
      return { ok: true, data: { authenticated: true, role: 'client', capabilities: {} } };
    }
    if (url.startsWith('/api/model-fingerprints/') && method === 'GET') fingerprintReads++;
    if (method !== 'GET') writes.push([method, url]);
    if (method === 'POST' && url === '/api/model-fingerprints/profiles') {
      return { ok: true, data: { profile } };
    }
    return { ok: method === 'GET', data: responses[url.split('?')[0].split('/').pop()] };
  }
  function observe(layout) {
    if (layout?.items) controls = layout.items;
    if (!layout) controls = [];
    for (const control of controls) {
      if (control.kind === 'secure') assert.equal(Object.hasOwn(control, 'value'), false);
    }
  }
  function send(control, type, value = '') {
    assert.ok(control, 'Expected native control for ' + type);
    win.webContents.send('smoke:control', control.id, type, value);
  }
  async function button(selector) {
    if (selector.startsWith('[data-member-action')) {
      await wait('.main[data-native-membership] ' + selector);
      const label = await read(element(selector) + '.textContent.trim()');
      const result = member(label, -1, 0);
      assert.ok(result >= 0, 'Expected membership button ' + label + ', probe ' + result);
      return;
    }
    selector += '[data-workspace-native="button"]';
    await wait(selector);
    const label = await read(element(selector) + '.textContent.trim()');
    send(controls.find(item => item.kind === 'button' && item.label === label && !item.disabled), 'click');
  }
  const press = action => button('[data-fp-action="' + action + '"]');
  async function tab(value) {
    await wait('.fp-tabs[data-native-owner="fingerprints"]');
    win.webContents.send('smoke:action', 'fingerprints', value);
    await wait('[data-fp-tab-active="' + value + '"]');
  }
  async function usageTab(value) {
    await wait('.usage-header-bar .page-tabs[data-native-owner="usage"]');
    win.webContents.send('smoke:action', 'usage', value);
    await wait('[data-usage-tab="' + value + '"][aria-selected="true"]');
  }
  async function source(value) {
    await wait('.fp-sources[data-native-owner="fpsource"]');
    win.webContents.send('smoke:action', 'fpsource', value);
    await wait('[data-fp-source="' + value + '"][aria-pressed="true"]');
    await wait('.fp-sources[data-native-owner="fpsource"]');
  }
  async function expectMembership() {
    await wait('.fp-sources[data-native-owner="fpsource"]');
    await wait('[data-fp-source="membership"][aria-pressed="true"]');
    await wait('.main[data-native-membership] #member-client');
    assert.equal(await read('!!document.querySelector("[data-model-fingerprints], [data-fp-unavailable]")'), false);
  }
  const positions = () => read(`['.usage-header-bar .page-tabs', '.fp-sources'].map(selector => {
    const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
    return [x, y, width, height];
  })`);
  async function checkMemberScroll() {
    await wait('.main[data-native-membership]');
    await read('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const header = await positions();
    const range = member(null, -2);
    assert.ok(range > 140, 'Expected scrollable membership document, got ' + range);
    const [summary, exercise, , calls] = reader.membership;
    const controls = [...summary.buttons, ...exercise.buttons, ...summary.fields, ...calls.fields];
    const count = reports;
    for (const { title: label } of controls) {
      for (const fraction of [0, 0.1, 0.4, 0.9, 1, 0.63, 0.2, 0.58, 0.15, 0.4]) {
        await read('new Promise(requestAnimationFrame)');
        const offset = Math.floor(range * fraction) + (fraction > 0 && fraction < 1 ? 0.5 : 0);
        const actual = member(label, offset);
        assert.ok(Math.abs(actual - offset) <= 0.5, label + ' should track ' + offset + ', probe ' + actual);
      }
    }
    assert.equal(await read('document.querySelector(".main").scrollTop'), 0);
    assert.deepEqual(await positions(), header);
    assert.equal(reports, count, 'a scroll must not reproject the native document');
    assert.equal(member(summary.buttons[0].title, 0), 0);
    console.log('PASS membership scroll reversals, native hit testing and stationary header',
      summary.fields[0].options[summary.fields[0].selected], win.getContentSize(), controls.length);
  }
  async function checkMembership() {
    const before = await positions();
    const initialReads = fingerprintReads;
    const initialCapabilities = capabilityReads;
    await waitFor(win, element('.member-metrics') + '.textContent.includes("gemini-demo")');
    assert.equal(await read(element('.member-checks') + '.textContent.includes("83%")'), true);
    assert.equal(await read('!!document.querySelector("[data-model-fingerprints]")'), false);
    assert.deepEqual(await positions(), before);
    await capture('desktop-membership-checks');
    await checkMemberScroll();
    const client = reader.membership[0].fields[0];
    for (const [index, id] of [[1, 'codex'], [0, 'antigravity']]) {
      assert.equal(member(client.title, 0, index), 0);
      await waitFor(win, element('#member-client') + '.value === "' + id + '"');
      if (id === 'codex') {
        await wait('[data-member-action="more"]');
        const { revision } = reader;
        const [width, height] = win.getContentSize();
        win.setContentSize(1470, 844);
        await waitFor(win, 'innerWidth === ' + win.getContentSize()[0]);
        await checkMemberScroll();
        assert.equal(reader.revision, revision, 'resize keeps the current membership callbacks');
        await button('[data-member-action="begin"]');
        await wait('[data-member-action="paste"]');
        await wait('body[data-test-copied="true"]');
        await read('delete document.body.dataset.testCopied');
        const { id: code } = modelMonitor.snapshot().memberChecks.codex.pending;
        const paste = await read(element('[data-member-action="paste"]') + '.textContent.trim()');
        assert.equal(member(paste, 80), 80);
        await button('[data-member-action="paste"]');
        await wait('.inline-prompt-input');
        await waitFor(win, '!document.querySelector(".main[data-native-membership]")');
        await read(`(() => {
          const input = document.querySelector('.inline-prompt-input');
          input.value = 'JIRAN-V1-${code} CBACBA';
          input.form.requestSubmit();
        })()`);
        await wait('.main[data-native-membership] .member-section:first-child .member-result');
        await read('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
        const result = reader.membership[0].result;
        assert.equal(result.score, '6/6');
        assert.match(result.context, /Codex.*手动粘贴答案/);
        assert.match(result.title, /全对/);
        assert.equal(member(), 0, 'pasting brings the result into view');
        await capture('macos-membership-score-codex');
        assert.equal(member(client.title, 80), 80);
        await button('[data-member-action="refresh"]');
        await waitFor(win, element('#toast') + '.textContent.includes("已刷新本机记录")');
        assert.equal(member(), 80, 'later refreshes keep the reading position');
        assert.equal(member(client.title, 0), 0);
        // Immediately switch back during the resize. A late layout report
        // must not drop the queued menu action.
        win.setContentSize(width, height);
        await waitFor(win, 'innerWidth === ' + width + ' && innerHeight === ' + height);
      }
    }
    async function cancelPrompt() {
      await wait('.inline-prompt-input');
      await waitFor(win, '!document.querySelector(".main[data-native-membership]")');
      assert.equal(member(), -1, 'the native document must not obscure the prompt');
      await click('.inline-prompt .ghost-btn');
      await wait('.main[data-native-membership]');
    }
    const model = reader.membership[0].fields[1];
    assert.equal(reader.membership[0].result, undefined, 'scores belong to one client');
    assert.equal(member(model.title, 0, model.options.length - 1), 0);
    await cancelPrompt();
    assert.equal(member(model.title, -3), model.selected, 'cancel restores the model choice');
    const refresh = reader.membership[0].buttons[0].title;
    const offset = member(refresh, 123.5);
    assert.ok(Math.abs(offset - 123.5) <= 0.5);
    await capture('macos-membership-scrolled');
    win.setContentSize(1180, 360);
    await waitFor(win, 'innerHeight === 360 && !document.querySelector(".main[data-native-membership]")');
    assert.equal(member(), -1);
    assert.ok(await read(`[...document.querySelectorAll('[data-member-action], [data-member-choice]')]
      .every(el => !el.closest('[inert]') && el.checkVisibility({visibilityProperty:true}))`));
    assert.ok(Math.abs(await read('document.querySelector(".main").scrollTop') - offset) <= 1);
    win.setContentSize(1180, 780);
    await wait('.main[data-native-membership]');
    assert.ok(Math.abs(member() - offset) <= 1, 'native reader reclaims the reading position');
    const beforeRefresh = membershipReads;
    win.webContents.send('smoke:action', 'refresh');
    await waitFor(win, element('#toast') + '.textContent.includes("已刷新本机记录")');
    assert.ok(membershipReads > beforeRefresh);
    assert.ok(Math.abs(member() - offset) <= 1, 'refresh preserves native scroll');
    for (const action of ['withQuota', 'quota']) {
      await button('[data-member-action="' + action + '"]');
      await cancelPrompt();
      assert.ok(Math.abs(member() - offset) <= 1, 'cancel preserves native scroll');
      assert.ok(!modelMonitor.snapshot().memberChecks.antigravity.pending);
    }
    await button('[data-member-action="begin"]');
    await wait('body[data-test-copied="true"]');
    const { pending } = modelMonitor.snapshot().memberChecks.antigravity;
    append(pending.prompt, 'JIRAN-V1-' + pending.id + ' CBACBA');
    await button('[data-member-action="refresh"]');
    await wait('[data-member-action="save"]');
    await wait('.member-section[data-member-section="1"] .member-result');
    assert.equal(reader.membership[1].result.score, '6/6');
    assert.match(reader.membership[1].result.context, /待保存/);
    await button('[data-member-action="save"]');
    await wait('.member-section:first-child .member-result');
    assert.equal(reader.membership[0].result.score, '6/6');
    assert.deepEqual(reader.membership[0].result.subjects.map(item => item.value), ['2/2', '2/2', '2/2']);
    assert.equal(member(), 0, 'save brings the result into view');
    await capture('macos-membership-score-gemini');
    // Repeat on the same client and effort. A lower score is a reason to
    // repeat the exercise, and the actual missed tasks should be visible.
    assert.equal(member(refresh, 160), 160);
    await button('[data-member-action="begin"]');
    await wait('[data-member-action="paste"]');
    assert.equal(reader.membership[0].result, undefined, 'pending check hides the previous score');
    const again = modelMonitor.snapshot().memberChecks.antigravity.pending;
    append(again.prompt, 'JIRAN-V1-' + again.id + ' ABAABA');
    await button('[data-member-action="refresh"]');
    await wait('[data-member-action="save"]');
    await button('[data-member-action="save"]');
    await wait('.member-section:first-child .member-result');
    const lower = reader.membership[0].result;
    assert.equal(lower.score, '4/6');
    assert.match(lower.title, /少答对 2 题/);
    assert.match(lower.detail, /第 1、4 题.*6\/6/);
    assert.equal(member(), 0);
    await capture('macos-membership-score-lower');
    if (process.env.JIRAN_GLASS_SCREENSHOTS) {
      const end = member(null, -2);
      assert.ok(Math.abs(member(refresh, end) - end) < 1);
      await capture('macos-membership-score-history');
    }
    assert.equal(fingerprintReads, initialReads);
    assert.equal(capabilityReads, initialCapabilities);
    assert.deepEqual(writes, []);
    assert.ok(membershipReads > 0);
    await source('api');
    assert.equal(member(), -1, 'the API pane retires the membership document');
    assert.equal(await read(element('#toast') + '.classList.contains("hidden")'), true);
    await wait('.fp-sources[data-native-owner="fpsource"]');
    assert.deepEqual(await positions(), before);
    assert.equal(await read('!!document.querySelector(".member-checks")'), false);
    console.log('PASS connected membership scan, quota, prompt cancellation, exercise, save and stationary AppKit segments');
  }
  async function checkDeviceMenus() {
    const probe = probes.func('int deviceMenuProbe(uintptr_t, int)');
    const selector = '.device-list-row summary[data-workspace-native="deviceMenu"]';
    await click('#nav-devices');
    await wait(selector);
    await waitFor(win, 'document.querySelectorAll(' + JSON.stringify(selector) + ').length === 2');
    const menus = controls.filter(control => control.kind === 'deviceMenu');
    assert.equal(menus.length, 2);
    for (const item of menus) {
      assert.deepEqual(Object.keys(item).sort(), ['id', 'kind', 'label', 'options']);
      assert.equal(item.options.length, 2);
    }
    assert.equal(await read(element(selector) + '.inert'), true);
    assert.equal(probe(handle, 0), 1);
    await capture('macos-device-actions');
    assert.equal(probe(handle, 1), 1);
    await wait('body[data-rename-prompt]');
    const first = await read('document.body.dataset.renamePrompt');
    assert.ok(['sample-mac', 'sample-other'].includes(first));
    await read('delete document.body.dataset.renamePrompt');
    send(menus.find(item => item.label.includes(first === 'sample-mac' ? 'Another Mac' : 'Sample Mac')), 'select', '0');
    await wait('body[data-rename-prompt]');
    assert.equal(await read('document.body.dataset.renamePrompt'), first === 'sample-mac' ? 'sample-other' : 'sample-mac');
    assert.equal(probe(handle, 2), 1);
    await wait('body[data-delete-prompt="cancelled"]');
    await read('delete document.body.dataset.deletePrompt');
    // Invalidating a command hands keyboard control back to the original
    // summary. Reattaching must wait until the user moves focus away.
    const summary = 'document.querySelector(".device-list-row summary")';
    const rename = 'document.querySelector(".device-list-row [data-rename-device]")';
    await read(rename + '.hidden = true');
    await waitFor(win, '!' + summary + '.inert');
    await read(summary + '.focus(); ' + rename + '.hidden = false');
    await read('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    assert.equal(await read('document.activeElement === ' + summary), true);
    // A showInactive test window gets no OS focus notifications.
    await read(summary + '.blur(); window.dispatchEvent(new Event("focus"))');
    await waitFor(win, summary + '.inert');
    await read('document.querySelector(".device-list").scrollIntoView({block: "center", behavior: "instant"})');
    await waitFor(win, summary + '.inert');
    await click('#nav-usage');
    await expectMembership();
    await source('api');
    await wait('.fp-profile');
    assert.equal(probe(handle, 0), 0);
    send(menus[0], 'select', '1');
    await read('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    assert.equal(await read('document.body.hasAttribute("data-delete-prompt")'), false);
    assert.deepEqual(writes, []);
    console.log('PASS device AppKit menus, distinct targets, dismissal and stale callbacks');
  }

  async function run() {
    win.showInactive();
    await click('#nav-usage');
    await wait('#usage-tab-fingerprints');
    assert.deepEqual(await read('[...document.querySelectorAll("[data-usage-tab]")].map(el => el.textContent.trim())'),
      ['工具', '模型', '项目', '会话', '模型指纹']);
    assert.equal(membershipReads, 0, 'no device reads before opening Model Fingerprints');
    await usageTab('fingerprints');
    await expectMembership();
    assert.equal(await read('location.hash'), '#/usage?tab=fingerprints');
    assert.equal(fingerprintReads, 0);
    await checkMembership();
    await wait('[data-fp-unavailable] [data-retry-management]');
    assert.equal(await read('!!document.querySelector(".usage-metric-strip, .usage-header-bar [data-analysis-toggle], .scope-commandbar [data-native-owner], .scope-fields:not([inert])")'), false);
    supported = true;
    await button('[data-retry-management]');
    await wait('.fp-profile');
    await wait('.fp-tabs[data-native-owner="fingerprints"]');
    const readsBeforeRefresh = fingerprintReads;
    const localReadsBeforeRefresh = membershipReads;
    win.webContents.send('smoke:action', 'refresh');
    await waitFor(win, '!document.getElementById("refreshBtn").disabled');
    await wait('[data-fp-source="api"][aria-pressed="true"]');
    assert.ok(fingerprintReads > readsBeforeRefresh, 'refresh stays on the selected API pane');
    assert.equal(membershipReads, localReadsBeforeRefresh);
    await source('membership');
    await expectMembership();
    await source('api');
    await wait('.fp-profile');
    if (process.env.JIRAN_GLASS_SCREENSHOTS) {
      await usageTab('sessions');
      await capture('macos-usage-sessions');
    }
    await checkUsageTabPosition(win, usageTab);
    await expectMembership();
    await waitFor(win, element('.member-score') + '?.textContent === "4/6"');
    const [width, height] = win.getContentSize();
    win.setContentSize(width, 360);
    await waitFor(win, 'innerHeight === 360 && !document.querySelector(".main[data-native-membership]")');
    assert.ok(await read(`(() => {
      const score = document.querySelector('.member-score');
      const history = document.querySelector('.member-grade strong');
      return score.checkVisibility({ visibilityProperty: true }) && parseFloat(getComputedStyle(score).fontSize) >= 36
        && parseFloat(getComputedStyle(history).fontSize) >= 24;
    })()`), 'the shared fallback also enlarges the latest and previous scores');
    win.setContentSize(width, height);
    await wait('.main[data-native-membership]');
    await source('api');
    await wait('.fp-profile');
    await capture('macos-model-fingerprints');
    await checkDeviceMenus();
    await click('#nav-settings');
    await wait('[data-settings-nav="display"]');
    assert.equal(await read('!!document.querySelector(\'[data-settings-nav="model-fingerprints"], [data-model-fingerprints]\')'), false);
    await click('#nav-usage');
    await expectMembership();
    await read(`location.hash = '#/usage?tab=fingerprints&run=${runId}'`);
    await wait('[data-fp-source="api"][aria-pressed="true"]');
    await wait('[data-fp-run-detail]');
    await press('close-run');
    console.log('PASS local membership on entry and return, API refresh and run links');
    await tab('history');
    await wait('.fp-table[data-workspace-native="table"]');
    await wait('[data-fp-run-filter="profileId"][data-workspace-native="popup"]');
    const filter = controls.find(item => item.options?.includes(profile.name));
    assert.equal(filter.options[0], '全部');
    send(filter, 'select', '1');
    await waitFor(win, element('[data-fp-run-filter="profileId"]') + '.value === "' + profile.id + '"');
    await wait('.fp-table[data-workspace-native="table"]');
    const table = controls.find(item => item.kind === 'table');
    assert.equal(table.table.rows[0][1].action, 'open');
    send(table, 'cell', '0,1');
    await wait('[data-fp-run-detail]');
    await waitFor(win, 'location.hash.includes("tab=fingerprints") && location.hash.includes("run=' + runId + '")');
    await press('close-run');
    await tab('alerts');
    await wait('.fp-segmented[data-native-owner="fpalerts"]');
    win.webContents.send('smoke:action', 'fpalerts', 'acknowledged');
    await wait('[data-state="acknowledged"][aria-pressed="true"]');
    await tab('insights');
    await wait('.fp-insights[aria-busy="false"]');
    await tab('profiles');
    await press('run-now');
    await wait('[data-fp-confirm-charge][data-workspace-native="check"]');
    assert.equal(controls.filter(item => item.label === '取消').length, 1);
    assert.equal(await read(element('[data-fp-run-submit]') + '.disabled'), true);
    send(controls.find(item => item.kind === 'check'), 'check', '1');
    await waitFor(win, '!' + element('[data-fp-run-submit]') + '.disabled');
    await press('close-sheet');
    await press('open-schedule');
    await wait('[data-fp-schedule-enable][data-workspace-native="check"]');
    const toggle = controls.find(item => item.kind === 'check');
    assert.equal(toggle.checked, false);
    send(toggle, 'check', '1');
    await wait('[data-fp-schedule-interval][data-workspace-native="popup"]');
    send(controls.find(item => item.kind === 'popup'), 'select', '0');
    await waitFor(win, element('[data-fp-schedule-interval]') + '.value === "360"');
    await press('close-sheet');
    await press('new-profile');
    await wait('[name="name"][data-workspace-native="text"]');
    await wait('[name="protocol"][data-workspace-native="popup"]');
    const popup = controls.find(item => item.kind === 'popup');
    send(popup, 'select', '1');
    await waitFor(win, element('[name="protocol"]') + '.value === "openai_responses"');
    await wait('[name="baseUrl"][data-workspace-native="text"]');
    const base = controls.find(item => item.placeholder === 'https://gateway.example/v1');
    send(base, 'input', profile.baseUrl);
    await waitFor(win, element('[data-fp-preview] code') + '.textContent === "' + profile.baseUrl + '/responses"');
    await scroll('[data-fingerprint-secret]');
    await wait('[data-fingerprint-secret][data-workspace-native="secure"]');
    const secure = controls.find(item => item.kind === 'secure');
    send(secure, 'input', 'fixture-only');
    await waitFor(win, element('[data-fingerprint-secret]') + '.value.length > 0');
    send(secure, 'cancel');
    await wait('.fp-profile');
    assert.equal(await read('!!' + element('[data-fingerprint-secret]')), false);
    await press('new-profile');
    await wait('[data-model-fingerprint-form]');
    await read('document.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}))');
    await wait('.fp-profile');
    await press('new-profile');
    await wait('[data-fingerprint-secret]');
    await scroll('[data-fingerprint-secret]');
    await wait('[data-fingerprint-secret][data-workspace-native="secure"]');
    const stale = controls.find(item => item.kind === 'secure');
    send(stale, 'input', 'will-discard');
    await waitFor(win, element('[data-fingerprint-secret]') + '.value.length > 0');
    await usageTab('tools');
    await waitFor(win, '!' + element('[data-fingerprint-secret]') + '?.value');
    await wait('.usage-metric-strip');
    await usageTab('fingerprints');
    await expectMembership();
    await source('api');
    await wait('.fp-profile');
    send(stale, 'input', 'obsolete');
    assert.deepEqual(writes, []);
    await checkSave();
    await checkAccess();
    assert.deepEqual(writes, [['POST', '/api/model-fingerprints/profiles']]);
    console.log('Mac model fingerprints: Usage tab, access, native tabs, history, filters, consent, editor, mock save and accessibility passed');
  }
  async function checkSave() {
    await press('new-profile');
    for (const [name, value] of [['name', profile.name], ['baseUrl', profile.baseUrl], ['requestedModel', 'atlas']]) {
      const selector = 'input[name="' + name + '"]';
      await wait(selector);
      await scroll(selector);
      await wait(selector + '[data-workspace-native="text"]');
      const label = await read(element(selector) + '.closest("label").querySelector("span").textContent.trim()');
      send(controls.find(item => item.kind === 'text' && item.label === label), 'input', value);
      await waitFor(win, element(selector) + '.value === ' + JSON.stringify(value));
    }
    assert.equal(await read(element('[name="expectedModel"]') + '.value'), 'atlas');
    await scroll('[data-fp-form-submit]');
    await wait('[data-fingerprint-secret][data-workspace-native="secure"]');
    send(controls.find(item => item.kind === 'secure'), 'input', 'fixture-only');
    await waitFor(win, element('[data-fingerprint-secret]') + '.value.length > 0');
    await button('[data-fp-form-submit]');
    await wait('.fp-profile');
    await wait('.fp-tabs[data-native-owner="fingerprints"]');
    assert.equal(await read('!!' + element('[data-fingerprint-secret]')), false);
  }
  async function checkAccess() {
    const inspector = win.webContents.debugger;
    inspector.attach('1.3');
    try {
      await inspector.sendCommand('Emulation.setEmulatedMedia', { features: [
        { name: 'prefers-color-scheme', value: 'dark' },
        { name: 'prefers-reduced-motion', value: 'reduce' },
        { name: 'prefers-reduced-transparency', value: 'reduce' },
        { name: 'prefers-contrast', value: 'more' }
      ] });
      await waitFor(win, 'document.documentElement.dataset.theme === "dark"');
      for (const width of [900, 820, 760]) {
        win.setContentSize(width, 680);
        await waitFor(win, 'innerWidth === ' + width);
        await checkUsageTabPosition(win, usageTab);
        await expectMembership();
        const before = await positions();
        await wait('.member-metrics');
        await checkMemberScroll();
        if (width === 760) await capture('macos-membership-compact-dark');
        assert.deepEqual(await positions(), before);
        assert.ok(await read(`[...document.querySelectorAll('.fp-sources, .member-fields, .member-metrics, .member-checks')]
          .every(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1)`), 'No clipped membership controls at ' + width);
        await source('api');
        await wait('.fp-profile');
        assert.deepEqual(await positions(), before);
        assert.ok(await read(`[...document.querySelectorAll('.usage-header-bar, .page-tabs, .fp-root, .fp-profile')].every(el =>
          el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1)`), 'No clipped profile at ' + width);
        await click('#nav-devices');
        await wait('.device-list-row summary[data-workspace-native="deviceMenu"]');
        await click('#nav-usage');
        await expectMembership();
      }
    } finally {
      inspector.detach();
    }
  }
  return { request, observe, observeReader, run };
};
