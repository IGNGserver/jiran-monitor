'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const test = require('node:test');
const { readLocalReports } = require('../../src/shared/tokscaleReports');
const { extractUsageBundleFromTokscale } = require('../../src/shared/usage');
const { parseGraphResult } = require('../../src/shared/history');
const { clientSourceChecks, clientSourceRoots, watchIgnoreMatcher } = require('../../src/shared/collector');

function sandbox(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-harness-test-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const file = (name) => {
    const filename = path.join(home, name);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    return filename;
  };
  const put = (name, ...rows) => fs.writeFileSync(file(name), rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
  const config = process.platform === 'win32' ? 'AppData/Roaming/tokscale' : '.config/tokscale';
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
    HOME: home, USERPROFILE: home, TZ: 'UTC', APPDATA: path.join(home, 'AppData/Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData/Local'), TOKSCALE_CONFIG_DIR: path.join(home, config)
  };
  const run = (args) => {
    assert.ok(args.includes('--offline'));
    return JSON.parse(execFileSync(process.execPath, [require.resolve('tokscale/bin.js'), ...args],
      { cwd: home, env, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] }));
  };
  return { home, config, file, put, env, run };
}

function createDatabases(file, ms) {
  const mimo = new DatabaseSync(file('.local/share/mimocode/mimocode.db'));
  try {
    mimo.exec('CREATE TABLE session(id TEXT PRIMARY KEY, directory TEXT, version TEXT); CREATE TABLE message(id TEXT PRIMARY KEY, session_id TEXT, data TEXT);');
    for (const [id, version, input] of [['cli', '1.0', 11], ['desktop', 'desktop-1', 23]]) {
      mimo.prepare('INSERT INTO session VALUES (?, ?, ?)').run(id, '/example', version);
      mimo.prepare('INSERT INTO message VALUES (?, ?, ?)').run(id, id, JSON.stringify({
        role: 'assistant', modelID: 'mimo-v2.5-pro', providerID: 'mimo', tokens: { input, output: 1 },
        time: { created: ms, completed: ms + 1000 }
      }));
    }
  } finally { mimo.close(); }
  const bb = new DatabaseSync(file('.bb/bb.db'));
  try {
    bb.exec([
      'CREATE TABLE threads(id TEXT PRIMARY KEY, project_id TEXT, provider_id TEXT, model_override TEXT, title TEXT, parent_thread_id TEXT, created_at INTEGER)',
      'CREATE TABLE projects(id TEXT PRIMARY KEY, name TEXT)',
      'CREATE TABLE project_execution_defaults(project_id TEXT, provider_id TEXT, model TEXT, service_tier TEXT)',
      'CREATE TABLE events(id TEXT PRIMARY KEY, thread_id TEXT, turn_id TEXT, sequence INTEGER, type TEXT, data TEXT, created_at INTEGER)'
    ].join(';'));
    bb.prepare("INSERT INTO threads VALUES ('t', NULL, 'codex', 'o3-mini', NULL, NULL, ?)").run(ms);
    bb.prepare("INSERT INTO events VALUES ('e', 't', 'turn', 1, 'thread/tokenUsage/updated', ?, ?)").run(
      JSON.stringify({ tokenUsage: { last: { totalTokens: 37, inputTokens: 30, cachedInputTokens: 5, outputTokens: 7 } } }), ms);
  } finally { bb.close(); }
}

test('bundled Tokscale reads distinct local harnesses and cached cloud rows in periods and history', async (t) => {
  const { home, config, put, file, run } = sandbox(t);
  const date = '2026-11-14';
  const ts = date + 'T12:00:00Z';
  const ms = Date.parse(ts);
  createDatabases(file, ms);
  const model = 'gpt-4o';
  const id = '01a0b7d1-b7af-7de2-8369-4f4815ae1d72';
  put('.local/share/muse/sessions/2026/11/14/' + id + '/session.jsonl', {
    schema_version: 1, stream: { kind: 'session', id }, sequence: 1, recorded_at: ms * 1000,
    record_type: 'event', payload_type: 'runtime.session', payload_schema_version: 1,
    payload: { kind: 'run', run_id: 'run', event: { kind: 'model_completed', model, usage: { input_tokens: 40, output_tokens: 2 } } }
  });
  put('.aside/u/test/sessions/one/messages.jsonl', {
    role: 'assistant', model, timestamp: ms, usage: { input: 50, output: 7, reasoning: 2 }
  });
  put('.vibe/logs/session/session_1/meta.json', {
    session_id: id, start_time: ts, config: { active_model: 'codestral-latest' },
    stats: { steps: 1, session_prompt_tokens: 60, session_completion_tokens: 4, session_cached_tokens: 10 }
  });
  const raven = { schema_version: 2, ts, model, session_key: 'one', input_tokens: 70, output_tokens: 5, reasoning_tokens: 2 };
  put('.raven/telemetry/usage-' + date + '.jsonl', raven, { ...raven, root_session_key: 'one', session_key: 'one:subagent:copy' });
  put((process.platform === 'win32' ? 'AppData/Local/Empryo' : '.empryo') + '/usage/usage-2026-11.jsonl',
    { ts: ms, modelId: 'openai/' + model, provider: 'openai', input: 80, output: 6, cacheRead: 17 });
  put(config + '/capy-cache/usage.json', { version: 1, items: [{
    start: ts, dimensions: { userId: 'user', threadId: 'thread', itemType: 'llm', itemId: model, model },
    tokens: { inputTokens: 90, outputTokens: 7, cacheReadTokens: 23 }
  }] });
  put(config + '/devin-cloud-cache/usage.json', { version: 1, items: [{
    timestamp: date, session_id: 'one', model_uid: model, tokens: { input_tokens: 100, output_tokens: 8 }
  }] });
  put(config + '/factory-cloud-cache/usage.json', { items: [
    { date, group_key: model, input_tokens: 110, output_tokens: 9 },
    { date, group_key: 'credits-only', credits: 100 }
  ] });
  const expected = { micode: 12, 'micode-desktop': 24, bb: 37, muse: 42, aside: 57, vibe: 64, raven: 75,
    empryo: 86, capy: 97, 'devin-cloud': 108, 'factory-cloud': 119 };
  const clients = Object.keys(expected).join(',');
  const flags = ['--home', home, '--since', '2026-11-13', '--until', '2026-11-15'];
  const report = await readLocalReports({ clients, flags }, run);
  const { period } = extractUsageBundleFromTokscale(report);
  assert.deepEqual({ ...period.clients }, expected);
  assert.equal(period.totalTokens, Object.values(expected).reduce((sum, n) => sum + n, 0));
  const graph = await readLocalReports({ clients, flags, graph: true }, run);
  const days = parseGraphResult(graph).contributions.filter((day) => day.tokens > 0);
  assert.equal(days.length, 1);
  assert.equal(days[0].tokens, period.totalTokens);
});

test('cache reads are offline, leave account metadata alone, and skip missing or backup-only caches', async (t) => {
  const { home, file, put, run } = sandbox(t);
  const config = path.join(home, 'custom-config');
  const previous = process.env.TOKSCALE_CONFIG_DIR;
  process.env.TOKSCALE_CONFIG_DIR = config;
  t.after(() => {
    if (previous === undefined) delete process.env.TOKSCALE_CONFIG_DIR;
    else process.env.TOKSCALE_CONFIG_DIR = previous;
  });
  put('custom-config/factory-cloud-cache/usage.backup.json', { items: [] });
  const clients = 'devin-cloud,factory-cloud,capy';
  const calls = [];
  const record = (args) => { calls.push(args); return run(args); };
  await readLocalReports({ clients }, record);
  assert.deepEqual(calls, []);
  const marker = file('custom-config/factory-cloud-cache/active-identity');
  fs.writeFileSync(marker, 'user:fixture');
  const before = fs.statSync(marker);
  put('custom-config/factory-cloud-cache/usage.json', {
    items: [{ date: '2026-11-14', group_key: 'gpt-4o', input_tokens: 87, output_tokens: 3 }],
    subscriptionIdentity: 'user:fixture',
    subscriptionItems: [{ date: '2026-11-14', billable_tokens: 633297 }]
  });
  for (const graph of [false, true]) {
    const data = await readLocalReports({ clients, graph }, record);
    const args = calls.at(-1);
    assert.equal(args[args.indexOf('--client') + 1], 'factory-cloud');
    assert.ok(args.includes('--home'));
    assert.equal(fs.existsSync(args[args.indexOf('--home') + 1]), false);
    assert.equal(graph ? data.summary.totalTokens : extractUsageBundleFromTokscale(data).period.totalTokens, 90);
  }
  await assert.rejects(readLocalReports({ clients }, (args) => {
    calls.push(args);
    throw new Error('cancelled');
  }), /cancelled/);
  assert.ok(!fs.existsSync(calls.at(-1).at(-1)));
  assert.equal(fs.readFileSync(marker, 'utf8'), 'user:fixture');
  assert.equal(fs.statSync(marker).mtimeMs, before.mtimeMs);
  assert.deepEqual(fs.readdirSync(path.dirname(marker)).sort(), ['active-identity', 'usage.backup.json', 'usage.json']);
});

test('client roots honor producer overrides and ignore unrelated state', (t) => {
  const { home, env } = sandbox(t);
  Object.assign(env, {
    VIBE_HOME: path.join(home, 'v'), BB_DATA_DIR: path.join(home, 'b'),
    RAVEN_HOME: path.join(home, 'r'), EMPRYO_HOME: path.join(home, 'e'),
    XDG_DATA_HOME: path.join(home, 'xdg'), COPILOT_HOME: path.join(home, 'cp'),
    UNSLOTH_STUDIO_HOME: path.join(home, 'u'), HINDSIGHT_HOME: path.join(home, 'h')
  });
  const clients = 'muse,aside,vibe,bb,capy,devin-cloud,factory-cloud,raven,empryo,unsloth,hindsight,copilot,grok,kimi,micode-desktop';
  const options = { homeDir: home, platform: 'linux', env };
  const roots = clientSourceRoots(clients, options);
  const ignored = watchIgnoreMatcher(clients, options);
  const source = (client, relative, keep, drop) => {
    const dir = path.join(home, relative);
    assert.ok(roots[client].some((root) => root.dir === dir), client + ' missing ' + dir);
    const check = (name) => ignored(path.join(dir, name), { isFile: () => true });
    for (const name of keep) assert.equal(check(name), false, 'missed ' + name);
    for (const name of drop) assert.equal(check(name), true, 'watched ' + name);
  };
  source('muse', 'xdg/muse/sessions', ['a/subagent/b/session.jsonl'], ['a/log.jsonl']);
  source('micode-desktop', 'xdg/mimocode', ['mimocode.db-wal'], ['log/events']);
  source('aside', '.aside/u', ['a/sessions/b/messages.jsonl', 'a/bayside.sqlite-wal'], ['a/memory/body', 'a/sessions/b/artifacts/f']);
  source('bb', 'b', ['bb.db', 'bb.db-wal'], ['bb.log', 'tmp/bb.db']);
  source('bb', '.bb-dev', ['dev/bb.db-shm'], ['dev/nested/bb.db']);
  source('raven', 'r/telemetry', ['usage-2026-11-01.jsonl'], ['usage-test.jsonl', 'logs/usage-2026-11-01.jsonl']);
  source('empryo', 'e/.empryo/usage', ['usage-2026-11.jsonl'], ['anon-id.json']);
  source('vibe', 'v/logs/session', ['legacy.json', 'a/meta.json', 'unified/b/journal/c.jsonl'], ['.session_index.json', 'a/attachments/image.json']);
  source('copilot', 'cp', ['session-store.db-wal', 'session-state/s/events.jsonl'], ['session-state/s/checkpoints/1', 'config.json']);
  source('grok', '.grok/agent-host/sessions', ['id/usage.json'], ['id/context.json']);
  source('unsloth', 'u', ['studio.db-wal'], ['logs/debug.log']);
  assert.equal(roots.hindsight[0].dir, path.join(home, 'h/usage'));
  for (const id of ['capy', 'devin-cloud', 'factory-cloud']) {
    source(id, path.relative(home, env.TOKSCALE_CONFIG_DIR) + '/' + id + '-cache',
      ['usage.json', 'usage.team.json'], ['usage.backup.json', 'credentials.json', 'active-identity', 'archive/usage.json']);
  }
  const mac = clientSourceRoots('kimi', { ...options, platform: 'darwin' });
  assert.ok(mac.kimi.some((root) => root.dir.endsWith(path.join('kimi-desktop', 'daimon-share', 'daimon/runtime/kimi-code/home/sessions'))));
  const win = clientSourceRoots('empryo', { ...options, platform: 'win32' });
  assert.equal(win.empryo[0].dir, path.join(env.LOCALAPPDATA, 'Empryo', 'usage'));
  assert.equal(clientSourceRoots('empryo', { ...options, env: { EMPRYO_HOME: 'relative' } }).empryo[0].dir, path.join(home, '.empryo/usage'));
});

test('targeted scans replace all sides of a shared record without widening ordinary scans', async (t) => {
  const { collectUsageOnce, localTodayKey } = require('../../src/shared/collector');
  const { home } = sandbox(t);
  const run = async (clients, target, previous, next) => {
    const calls = [];
    let snapshot;
    const options = {
      clients, deviceId: 'isolated', homeDir: home, allTimeSince: '2024-01-01', wslScanEnabled: false,
      commandTimeoutMs: 1000, historyEnabled: false,
      runTokscale: async ({ clients: scan }) => {
        calls.push(scan);
        return { entries: [{ client: snapshot ? next : previous, model: 'sample', sessionId: 'one', input: 18, output: 2 }] };
      },
      onAnchorComputed: (result) => { snapshot = result; }
    };
    const first = await collectUsageOnce(options);
    assert.equal(first.today.totalTokens, 20);
    calls.length = 0;
    const current = await collectUsageOnce({
      ...options, targetClients: [target], todayOnlyAnchor: {
        ...snapshot.windowsPeriods, dateKey: localTodayKey(), todayPartitions: snapshot.todayPartitions, sourceChecks: snapshot.sourceChecks
      }
    });
    assert.equal(calls.length, 1);
    for (const period of [current.today, current.month, current.allTime]) {
      assert.equal(period.totalTokens, 20);
      assert.equal(period.clients[next], 20);
    }
    return calls[0].split(',').sort();
  };
  assert.deepEqual(await run('devin-cli,devin-desktop,devin-cloud,raven', 'devin-cli', 'devin-cloud', 'devin-cli'),
    ['devin-cli', 'devin-cloud', 'devin-desktop']);
  assert.deepEqual(await run('bb,claude,codex,raven', 'claude', 'bb', 'claude'), ['bb', 'claude', 'codex']);
  assert.deepEqual(await run('bb,claude,codex,raven', 'codex', 'codex', 'codex'), ['codex']);
  assert.deepEqual(await run('micode,micode-desktop', 'micode', 'micode', 'micode-desktop'), ['micode', 'micode-desktop']);
  assert.deepEqual(await run('gjc', 'gjc', '9router', 'gjc'), ['gjc']);
});

test('public catalogue refresh coalesces, honors fresh caches and backs off on failure', async (t) => {
  const { createPricingRefresh } = require('../../src/shared/tokscalePricingCatalog');
  const { home, put } = sandbox(t);
  const nowMs = Date.now();
  const options = { nowMs, catalogDirs: [home] };
  let requests = 0;
  const refresh = createPricingRefresh(async () => { requests += 1; });
  await Promise.all([refresh(options), refresh(options), refresh(options)]);
  await refresh({ ...options, nowMs: nowMs + 59 * 60000 });
  assert.equal(requests, 1);
  await refresh({ ...options, nowMs: nowMs + 60 * 60000 });
  assert.equal(requests, 2);
  const retry = createPricingRefresh(async () => { requests += 1; throw new Error('offline'); });
  await retry(options);
  await retry({ ...options, nowMs: nowMs + 14 * 60000 });
  assert.equal(requests, 3);
  await retry({ ...options, nowMs: nowMs + 15 * 60000 });
  assert.equal(requests, 4);
  for (const source of ['litellm', 'openrouter', 'models-dev']) {
    put('pricing-' + source + '.json', { timestamp: Math.floor(nowMs / 1000), data: {} });
  }
  await createPricingRefresh(() => { requests += 1; })({ ...options, nowMs: nowMs + 2000 });
  assert.equal(requests, 4);
});

test('only opted-in caches join personal periods and daily history, with account-scoped files recognized', async (t) => {
  const { collectHistoryOnce } = require('../../src/shared/collector');
  const { trackedClientsForDevice } = require('../../src/shared/clientTracking');
  const { home, config, put, env, run } = sandbox(t);
  const previous = process.env.TOKSCALE_CONFIG_DIR;
  process.env.TOKSCALE_CONFIG_DIR = env.TOKSCALE_CONFIG_DIR;
  t.after(() => {
    if (previous === undefined) delete process.env.TOKSCALE_CONFIG_DIR;
    else process.env.TOKSCALE_CONFIG_DIR = previous;
  });
  const date = '2026-11-14';
  const ts = date + 'T12:00:00Z';
  const model = 'gpt-4o';
  put('.raven/telemetry/usage-' + date + '.jsonl', {
    schema_version: 2, ts, model, session_key: 'one', input_tokens: 11, output_tokens: 3
  });
  put(config + '/devin-cloud-cache/usage.team.json', { version: 1, items: [{
    timestamp: date, session_id: 'remote', model_uid: model, tokens: { input_tokens: 20, output_tokens: 2 }
  }] });
  put(config + '/factory-cloud-cache/usage.json', {
    items: [{ date, group_key: model, input_tokens: 30, output_tokens: 3 }]
  });
  const flags = ['--since', '2026-11-13', '--until', '2026-11-15'];
  for (const [enabled, expected] of [['', 14], ['devin-cloud', 36], ['factory-cloud', 47], ['devin-cloud,factory-cloud', 69]]) {
    const selected = trackedClientsForDevice({ JIRAN_TEAM_USAGE_CLIENTS: enabled }).split(',');
    const clients = ['raven', 'devin-cloud', 'factory-cloud'].filter((id) => selected.includes(id)).join(',');
    const checks = clientSourceChecks(clients, { homeDir: home, env });
    for (const id of ['devin-cloud', 'factory-cloud']) {
      assert.equal(checks[id]?.[0]?.exists, selected.includes(id) ? true : undefined);
    }
    const scan = (graph) => readLocalReports({ clients, flags, graph }, run);
    const { period } = extractUsageBundleFromTokscale(await scan(false));
    assert.equal(period.totalTokens, expected, clients);
    const history = await collectHistoryOnce({
      clients, runGraph: () => scan(true), wslScanEnabled: false,
      dailyHistoryArchiveEnabled: true, dailyHistoryArchiveOptions: { readJson: () => ({}), writeJsonAtomic() {} },
      todayKey: '2026-11-15'
    });
    assert.equal(history.summary.totalTokens, expected, clients);
  }
});

test('real Devin CLI rows take precedence over matching team sessions in period and graph reads', async (t) => {
  const { home, file, config, put, run } = sandbox(t);
  const timestamp = '2026-11-14T12:00:00Z';
  const db = new DatabaseSync(file('.local/share/devin/cli/sessions.db'));
  try {
    db.exec([
      'CREATE TABLE sessions(id TEXT PRIMARY KEY, working_directory TEXT, model TEXT, title TEXT)',
      'CREATE TABLE message_nodes(row_id INTEGER PRIMARY KEY, session_id TEXT, node_id INTEGER, chat_message TEXT, created_at INTEGER, metadata TEXT)'
    ].join(';'));
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run('local', '/example', 'gpt-4o', 'example');
    db.prepare('INSERT INTO message_nodes VALUES (1, ?, 1, ?, ?, NULL)').run('local', JSON.stringify({
      role: 'assistant', metadata: { request_id: 'local-1', metrics: { input_tokens: 20, output_tokens: 5 } }
    }), Date.parse(timestamp) / 1000);
  } finally { db.close(); }
  put(config + '/devin-cloud-cache/usage.json', { version: 1, items: ['local', 'remote'].map((id) => ({
    timestamp: '2026-11-14', session_id: id, model_uid: 'gpt-4o', tokens: { input_tokens: 27, output_tokens: 3 }
  })) });
  const clients = 'devin-cli,devin-desktop,devin-cloud';
  const flags = ['--home', home, '--since', '2026-11-13', '--until', '2026-11-15'];
  const { period } = extractUsageBundleFromTokscale(await readLocalReports({ clients, flags }, run));
  assert.deepEqual({ ...period.clients }, { 'devin-cli': 25, 'devin-cloud': 30 });
  const graph = await readLocalReports({ clients, flags, graph: true }, run);
  assert.equal(graph.summary.totalTokens, 55);
});
