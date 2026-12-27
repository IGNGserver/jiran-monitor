'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { challenge, grade, testCode } = require('../../src/shared/memberChallenge');
const { parseCodexTranscript, parseClaudeTranscript } = require('../../src/shared/sessionDetail');
const { parseAntigravity, scanAntigravity } = require('../../src/electron/antigravityEvidence');
const { createModelMonitor } = require('../../src/electron/modelMonitor');
const { reading, meters } = require('../../src/electron/memberChecks');
const { createRequestRouter } = require('../../src/electron/desktopRequestRouter');

const code = '05AACDFE22';
const answer = (id, choices = 'CBACBA') => 'JIRAN-V1-' + id + ' ' + choices;
const lines = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';
const uuid = '7a72bac1-fff5-4090-8850-b0897817ef55';
const at = Date.now() - 30000;
const timestamp = new Date(at).toISOString();
const prompt = (content = 'private question') => ({ type: 'USER_INPUT', source: 'USER_EXPLICIT', content });
const step = (model, extras = {}) => ({ source: 'MODEL', status: 'DONE', type: 'PLANNER_RESPONSE',
  model, content: 'private response', thinking: 'private reasoning', created_at: timestamp, ...extras });

function setup(t, options = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-local-check-'));
  const dir = path.join(home, '.gemini/antigravity/brain', uuid, '.system_generated/logs');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(home, 'prefs.json');
  const ctx = { home, file, dir, at, device: { limits: { providers: [] } },
    append(...rows) { fs.appendFileSync(path.join(dir, 'transcript.jsonl'), lines(rows)); } };
  const monitor = createModelMonitor({
    home, file: () => file, device: () => ctx.device, now: () => ctx.at,
    store: { prune() {}, list: () => [] }, ...options
  });
  monitor.start(true);
  t.after(() => { monitor.start(false); fs.rmSync(home, { recursive: true, force: true }); });
  return Object.assign(ctx, { monitor, change: (op, value = null, id, client = 'antigravity') =>
    monitor.change({ action: 'member', value: { client, op, value, id } }).memberChecks[client] });
}

test('the six tasks have independently checked answers and a single-use reply format', () => {
  let n = 1;
  for (let i = 0; i < 5; i++) n = (2 * n + i) % 9;
  assert.equal(n, 4);
  const possible = ['PRTQS', 'PSTRQ', 'RSTPQ', 'RPTSQ', 'SPTRQ', 'SRTPQ']
    .filter(v => v[2] === 'T' && v[4] === 'Q' && v.includes('PS') && v.indexOf('S') < v.indexOf('R'));
  assert.deepEqual(possible, ['PSTRQ']);
  assert.deepEqual([...'ABC'].filter(v => [v === 'B', v !== 'B', v !== 'C'].filter(Boolean).length === 1), ['C']);
  assert.equal(150 * 1.25 * 0.8 * 0.92, 138);
  assert.equal(2 * 3 * 2 / (5 * 4), 3 / 5);
  assert.equal(testCode(challenge(code)), code);
  assert.equal(testCode('An unrelated quotation: ' + challenge(code)), '');
  assert.equal(testCode(challenge(code).replace('Five', 'Four')), '');
  assert.deepEqual(grade(answer(code), code), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(grade(answer(code, 'ABACBC'), code), [0, 1, 1, 1, 1, 0]);
  for (const bad of [answer('123456789A'), 'CBACBA', answer(code) + ' text', {}, answer(code, 'abcdef')]) {
    assert.equal(grade(bad, code), null);
  }
});

test('Antigravity only projects completed metadata and keeps effort separate from provider identity', () => {
  const rows = parseAntigravity(lines([prompt(), step('gemini-4-hydrogen-xhigh', { step_index: 1 }),
    step('other', { step_index: 1 }), step('gemini-3.8-flash-high', { status: 'CANCELED' }),
    step('claude-opus-5-5-medium'), step('gemini-bad', { type: 'GENERIC' }), prompt(),
    step(null), step('private credential'), step('gemini-2', { created_at: 'invalid' })]), 'antigravity');
  assert.equal(rows.length, 4);
  assert.equal(rows[0].clientModel, 'gemini-4-hydrogen');
  assert.equal(rows[0].effort, 'xhigh');
  assert.equal(rows[0].observedModel, undefined);
  assert.equal(rows[1].exchange, 1);
  assert.equal(rows[2].exchange, 2);
  assert.equal(rows[2].clientModel, '');
  assert.doesNotMatch(JSON.stringify(rows), /private|CANCELED|bad|credential/);
});

test('Codex and Claude match only the full test prompt and its exact answer across whitespace normalization', () => {
  const codexText = lines([
    { type: 'turn_context', payload: { model: 'gpt-6', effort: 'high' } },
    { type: 'event_msg', payload: { type: 'user_message', message: challenge(code) } },
    { type: 'event_msg', timestamp, payload: { type: 'agent_message', message: answer(code) } },
    { type: 'event_msg', timestamp, payload: { type: 'token_count', response_model: 'gpt-6',
      info: { last_token_usage: { output_tokens: 15 } } } }
  ]);
  const claudeText = lines([
    { type: 'user', message: { content: [{ type: 'text', text: challenge(code) }] } },
    { type: 'assistant', timestamp, effort: 'high', message: { id: 'm', model: 'claude-opus', usage: {},
      content: [{ type: 'text', text: answer(code) }] } },
    { type: 'user', message: { content: 'normal' } },
    { type: 'assistant', timestamp, message: { usage: {}, content: answer(code) } }
  ]);
  const codex = parseCodexTranscript(codexText, true);
  const claude = parseClaudeTranscript(claudeText, true);
  for (const events of [parseCodexTranscript(codexText), parseClaudeTranscript(claudeText)]) {
    assert.equal(events.find(row => row.kind === 'turn').evidence.trial, undefined);
  }
  for (const events of [claude, codex]) {
    const { evidence } = events.find(row => row.kind === 'turn');
    assert.equal(evidence.trial, code);
    assert.equal(evidence.effort, 'high');
    assert.deepEqual(evidence.marks, [1, 1, 1, 1, 1, 1]);
    assert.doesNotMatch(JSON.stringify(evidence), /CBACBA|JIRAN|Python/);
  }
  assert.equal(claude.at(-1).evidence.trial, undefined);
});

test('real worker correlates a local Antigravity test, persists no raw text, and clears history and cutoffs', async t => {
  const ctx = setup(t);
  ctx.change('route', 'plan');
  ctx.change('model', 'gemini-4-hydrogen');
  ctx.change('effort', 'high');
  const { pending } = ctx.change('begin');
  ctx.append(prompt(pending.prompt), step('gemini-4-hydrogen-high', { content: answer(pending.id) }));
  const first = await ctx.monitor.inspect(undefined, true);
  assert.equal(first.antigravity.rows[0].label, 'gemini-4-hydrogen-high');
  assert.deepEqual(first.memberChecks.antigravity.pending.marks, [1, 1, 1, 1, 1, 1]);
  const { history } = ctx.change('save', {}, pending.id);
  assert.equal(history[0].recorded, 'gemini-4-hydrogen');
  assert.equal(history[0].manual, false);
  assert.throws(() => ctx.change('save', {}, pending.id), { code: 'expired_member_check' });
  assert.doesNotMatch(fs.readFileSync(ctx.file, 'utf8'), /CBACBA|private|JIRAN|Python|7a72ba|prompt|transcript/);
  ctx.monitor.start(false);
  assert.equal(ctx.monitor.snapshot().memberChecks, null);
  ctx.monitor.start(true);
  assert.equal(ctx.monitor.snapshot().memberChecks.antigravity.history.length, 1);
  ctx.monitor.change({ action: 'clear' });
  const cleared = await ctx.monitor.inspect(undefined, true);
  assert.equal(cleared.antigravity.rows.length, 0);
  assert.equal(cleared.memberChecks.antigravity.history.length, 0);
  assert.equal(fs.existsSync(path.join(ctx.dir, 'transcript.jsonl')), true);
});

test('local user input is bounded, pending tests stay separate and invalid answers never create history', t => {
  const { change, monitor } = setup(t);
  for (const invalid of ['sk-secret', 'https://app', 'u@x', 'line\nbreak', 'x'.repeat(500)]) {
    assert.throws(() => change('model', invalid), { code: 'invalid_member_check' });
  }
  const { pending } = change('begin', 64.5);
  assert.throws(() => change('effort', 'low'), { code: 'pending_member_check' });
  const other = change('begin', null, null, 'claude').pending;
  assert.throws(() => change('save', { reply: answer(other.id), after: 61 }, pending.id), { code: 'invalid_member_answer' });
  assert.throws(() => change('save', { reply: answer(pending.id), after: 72 }, pending.id), { code: 'invalid_member_quota' });
  const saved = change('save', { reply: answer(pending.id), after: 0 }, pending.id);
  assert.equal(saved.history[0].quota[0].after, 0);
  assert.equal(saved.history[0].manual, true);
  assert.equal(change('forget').history.length, 0);
  assert.equal(monitor.snapshot().memberChecks.claude.pending.id, other.id);
  monitor.change({ action: 'enabled', value: false });
  assert.throws(() => change('begin'), { code: 'invalid_monitor_action' });
  assert.equal(monitor.snapshot().memberChecks, null);
});

test('quota changes use fresh readings for one account, group and reset time only', () => {
  const provider = { provider: 'codex', status: 'ok', accountKey: 'private-account', updatedAt: timestamp };
  const win = { kind: 'session', remainingPercent: 90, resetsAt: new Date(at + 3600000).toISOString() };
  function get(mods = {}, window = {}) {
    return meters({ limits: { providers: [{ ...provider, ...mods, windows: [{ ...win, ...window }] }] } }, 'codex', at + 2000);
  }
  const before = get();
  const latest = { updatedAt: new Date(at + 1000).toISOString() };
  const delta = reading(before, get(latest, { remainingPercent: 0 }), at);
  assert.deepEqual(delta, [{ before: 90, after: 0, kind: 'session' }]);
  for (const after of [get(), get({ ...latest, stale: true }), get({ ...latest, accountKey: 'other' }),
    get(latest, { remainingPercent: 100 }), get(latest, { label: 'other' }),
    get(latest, { resetsAt: timestamp }), get(latest, { remainingPercent: null })]) {
    assert.deepEqual(reading(before, after, at), []);
  }
});

test('a repeated code in two different questions is ambiguous, and input expiry limits what can be saved', async t => {
  const ctx = setup(t);
  const { pending } = ctx.change('begin');
  ctx.append(prompt(pending.prompt), step('gemini-test', { content: answer(pending.id) }),
    prompt(pending.prompt), step('gemini-test', { content: answer(pending.id) }));
  await ctx.monitor.inspect();
  assert.throws(() => ctx.change('save', {}, pending.id), { code: 'ambiguous_member_check' });
  ctx.change('cancel', null, pending.id);
  const quota = ctx.change('quota', 25).pending;
  ctx.at += 3600000;
  assert.throws(() => ctx.change('save', { after: 24 }, quota.id), { code: 'expired_member_check' });
  assert.equal(ctx.monitor.snapshot().memberChecks.antigravity.pending, undefined);
});

test('scanning ignores symlinks, limits huge lines, and does not resurrect a stopped monitor', async t => {
  const ctx = setup(t);
  ctx.append(prompt(), step('gemini-3.8-flash-low'));
  const first = scanAntigravity({ home: ctx.home, since: 0 });
  assert.equal(first.entries[0].rows.length, 1);
  const known = { [uuid]: first.entries[0].stamp };
  assert.equal(scanAntigravity({ home: ctx.home, since: 0, known }).entries[0].rows, undefined);
  if (process.platform !== 'win32') {
    fs.renameSync(path.join(ctx.dir, 'transcript.jsonl'), path.join(ctx.home, 'external'));
    fs.symlinkSync(path.join(ctx.home, 'external'), path.join(ctx.dir, 'transcript.jsonl'));
    assert.equal(scanAntigravity({ home: ctx.home, since: 0 }).entries.length, 0);
  }
  let resume;
  const { monitor } = setup(t, { scan: () => new Promise(resolve => { resume = resolve; }) });
  const scan = monitor.inspect();
  monitor.start(false);
  resume(first);
  await assert.rejects(scan);
  assert.equal(monitor.snapshot().antigravity.rows.length, 0);
});

test('the full local monitor remains inaccessible in client mode, even for membership payloads', async () => {
  let contacts = 0;
  const router = createRequestRouter({
    getCapabilities: () => ({ capabilities: { modelEvidence: false } }),
    hubRequest: () => { contacts++; }, modelMonitor: { inspect: () => { contacts++; }, change: () => { contacts++; } }
  });
  for (const method of ['GET', 'POST']) {
    await assert.rejects(() => router.route('/api/model-evidence/monitor',
      { method, body: { membership: true, action: 'member', value: { op: 'begin' } } }), { code: 'not_supported' });
  }
  assert.equal(contacts, 0);
});

test('connected membership uses only device IPC and preserves local scores without exposing traces', async t => {
  const unexpected = () => assert.fail('no Hub, legacy store, or full evidence read');
  const ctx = setup(t, { store: { prune: unexpected, list: unexpected } });
  const { monitor } = ctx;
  const router = createRequestRouter({ modelMonitor: monitor, getCapabilities: unexpected, hubRequest: unexpected });
  const path = '/api/model-evidence/membership';
  const get = (body = {}) => router.route(path, { body });
  const change = (op, value = null, id) => router.route(path, { method: 'POST',
    body: { action: 'member', value: { client: 'antigravity', op, value, id } } });
  await assert.rejects(get(), { code: 'not_supported' });
  monitor.start(true, { membershipOnly: true });
  ctx.device.limits.providers = [{ provider: 'antigravity', accountKey: 'private-key', accountEmail: 'private-email',
    windows: [{ label: 'Gemini', kind: 'weekly', remainingPercent: 95, detail: 'private-details' }] },
  { provider: 'other', plan: 'private-plan', windows: [] }];
  ctx.append(prompt(), step('gemini-a-high'));
  const first = await get();
  assert.equal(first.antigravity.rows[0].clientModel, 'gemini-a');
  assert.equal(first.limits.providers[0].windows[0].remainingPercent, 95);
  assert.deepEqual(await get({ revision: first.revision }), { revision: first.revision });
  ctx.device.limits.providers[0].windows[0].remainingPercent = 90;
  assert.equal((await get({ revision: first.revision })).limits.providers[0].windows[0].remainingPercent, 90);
  const { pending } = (await change('begin')).memberChecks.antigravity;
  ctx.append(prompt(pending.prompt), step('gemini-a-high', { content: answer(pending.id) }));
  const matched = await get({ refresh: true });
  assert.deepEqual(matched.memberChecks.antigravity.pending.marks, [1, 1, 1, 1, 1, 1]);
  const saved = await change('save', {}, pending.id);
  assert.equal(saved.memberChecks.antigravity.history[0].recorded, 'gemini-a');
  for (const data of [first, matched, saved]) {
    assert.doesNotMatch(JSON.stringify(data), /private|sessionId|accountKey|aliases|"runs"|"jobs"|"trial"/);
    assert.ok(!JSON.stringify(data).includes(uuid));
  }
  assert.doesNotMatch(fs.readFileSync(ctx.file, 'utf8'), /private|JIRAN|CBACBA/);
  for (const action of ['authorize', 'stop', 'clear', 'alias', 'days', undefined]) {
    await assert.rejects(router.route(path, { method: 'POST', body: { action } }), { code: 'not_supported' });
  }
  await assert.rejects(router.route(path, { method: 'DELETE' }), { code: 'not_supported' });
  monitor.start(false, { membershipOnly: true });
  assert.equal((await get()).memberChecks, null);
  await assert.rejects(change('begin'), { code: 'invalid_monitor_action' });
  monitor.start(true, { membershipOnly: true });
  assert.equal((await get()).memberChecks.antigravity.history.length, 1);
});

test('scoped checks respect disabled analysis and discard in-flight reads across a mode change', async t => {
  let resume;
  let scans = 0;
  const ctx = setup(t, { scan: () => { scans++; return new Promise(resolve => { resume = resolve; }); } });
  const { monitor } = ctx;
  monitor.change({ action: 'enabled', value: false });
  monitor.start(true, { membershipOnly: true });
  assert.equal((await monitor.membership({})).memberChecks, null);
  assert.equal(scans, 0);
  monitor.membership({ action: 'enabled', value: true });
  const response = monitor.membership({});
  assert.equal(scans, 1);
  monitor.start(true);
  resume({ entries: [] });
  await assert.rejects(response);
  assert.equal(monitor.snapshot().antigravity.scanned, false);
  assert.throws(() => monitor.membership({}), { code: 'not_supported' });
});

test('connected scans use the collector’s Codex and Claude sessions only and retain alias and group semantics', async t => {
  const ctx = setup(t, {
    scan: () => ({ entries: [] }),
    read: ({ batch }) => {
      assert.deepEqual(batch.map(r => r.client).sort(), ['claude', 'codex']);
      return batch.map(() => [{ timestamp, exchange: 1, declaredModel: 'a', observedModel: 'b',
        metadataMatch: false, provider: 'example', requestId: 'private-id' },
      { timestamp, exchange: 1, observedModel: 'c' }, { timestamp, exchange: 2, observedModel: 'd' }]);
    }
  });
  ctx.device.today = { sessions: ['claude', 'codex', 'opencode'].map(client => ({ client, sessionId: 'private-' + client })) };
  ctx.monitor.change({ action: 'alias', value: ['claude', 'example', 'a', 'b'] });
  ctx.monitor.start(true, { membershipOnly: true });
  const { records } = await ctx.monitor.membership({});
  assert.equal(records.length, 6);
  assert.equal(records.filter(r => r.alias).length, 1);
  assert.equal(records[0].group, records[1].group);
  assert.notEqual(records[1].group, records[2].group);
  assert.doesNotMatch(JSON.stringify(records), /private|example|opencode/);
});

test('invalid stored summaries are ignored and cannot surface unexpected fields or more than 60 results', t => {
  const ctx = setup(t);
  const run = { at, version: 1, marks: [1, 1, 1, 0, 0, 0], source: 'returned', prompt: 'private',
    model: 'gemini-3', quota: [{ before: 100, after: 90, kind: 'manual', account: 'private' }] };
  const history = [{ ...run, marks: 'broken' }, { ...run, at: at + 10 }, { ...run, marks: [7] }, ...Array(60).fill(run)];
  fs.writeFileSync(ctx.file, JSON.stringify({ members: { antigravity: { history } } }));
  const { memberChecks } = ctx.monitor.snapshot();
  assert.doesNotMatch(JSON.stringify(memberChecks), /broken|private/);
  assert.ok(memberChecks.antigravity.history.length <= 60);
  assert.deepEqual(memberChecks.antigravity.history[0].marks, run.marks);
});

test('account ambiguity disables automatic quota matching and manual quota checks record zero exactly', t => {
  const window = { kind: 'session', remainingPercent: 90, resetsAt: new Date(at + 3600000).toISOString() };
  const p = { provider: 'antigravity', status: 'ok', accountKey: 'a', updatedAt: timestamp, windows: [window] };
  assert.deepEqual(meters({ limits: { providers: [p, { ...p, accountKey: 'b' }] } }, 'antigravity', at), []);
  const ctx = setup(t);
  const { pending } = ctx.change('quota', 0);
  const { history } = ctx.change('save', { after: 0 }, pending.id);
  assert.deepEqual(history[0].quota, [{ kind: 'manual', before: 0, after: 0 }]);
  assert.equal(history[0].marks, null);
});

test('one worker batch correlates Codex and Claude checks independently without changing session detail', async t => {
  const ctx = setup(t);
  const codex = ctx.change('begin', null, null, 'codex').pending;
  const claude = ctx.change('begin', null, null, 'claude').pending;
  ctx.device.allTime = { sessions: {} };
  function transcript(client, folder, rows) {
    const dir = path.join(ctx.home, folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, uuid + '.jsonl'), lines(rows));
    ctx.device.allTime.sessions[client] = { client, sessionId: uuid, lastUsedAt: timestamp, totalTokens: 12 };
  }
  transcript('codex', '.codex/sessions', [
    { type: 'turn_context', payload: { model: 'gpt-6', reasoning_effort: 'high' } },
    { type: 'event_msg', payload: { type: 'user_message', message: codex.prompt } },
    { type: 'event_msg', timestamp, payload: { type: 'token_count', info: { last_token_usage: { output_tokens: 12 } } } },
    { type: 'event_msg', timestamp, payload: { type: 'agent_message', message: answer(codex.id) } }
  ]);
  transcript('claude', '.claude/projects/demo', [
    { type: 'user', message: { content: claude.prompt } },
    { type: 'assistant', timestamp, effort: 'medium', message: { id: 'msg', usage: { output_tokens: 12 },
      content: [{ type: 'text', text: answer(claude.id, 'ABACBA') }], model: 'claude-opus' } }
  ]);
  await ctx.monitor.tick();
  const view = ctx.monitor.snapshot();
  assert.deepEqual(view.memberChecks.codex.pending.marks, [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(view.memberChecks.claude.pending.marks, [0, 1, 1, 1, 1, 1]);
  const a = ctx.change('save', {}, codex.id, 'codex').history[0];
  const b = ctx.change('save', {}, claude.id, 'claude').history[0];
  assert.deepEqual([a.source, a.recordedEffort, b.source, b.recordedEffort], ['requested', 'high', 'returned', 'medium']);
  const detail = require('../../src/shared/sessionDetail');
  const common = { home: ctx.home, client: 'codex', sessionId: uuid };
  assert.equal(detail.readSessionDetail(common).exchanges[0].turns[0].evidence.trial, undefined);
  assert.equal(detail.readCallEvidence(common)[0].trial, undefined);
  assert.doesNotMatch(fs.readFileSync(ctx.file, 'utf8'), /JIRAN-V1-|CBACBA|ABACBA|Python/);
});

test('simultaneous inspection respects each window revision while sharing one scan', async t => {
  let done;
  let scans = 0;
  const ctx = setup(t, { scan: () => { scans++; return new Promise(resolve => { done = resolve; }); } });
  const revision = ctx.monitor.snapshot().revision;
  const first = ctx.monitor.inspect(revision);
  const second = ctx.monitor.inspect();
  done({ entries: [], partial: false, more: false });
  const [a, b] = await Promise.all([first, second]);
  assert.equal(scans, 1);
  assert.equal(a.revision, b.revision);
  assert.ok(b.memberChecks);
});
