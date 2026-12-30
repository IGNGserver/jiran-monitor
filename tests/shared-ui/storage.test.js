'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { t, SUPPORTED_LOCALES } = require('../../src/shared-ui/core/i18n.js');
const { STORAGE_MESSAGES } = require('../../src/shared-ui/core/i18nStorage.js');
const { configureViewContext } = require('../../src/shared-ui/core/viewContext.js');
const { createStorageController, storageActions } = require('../../src/shared-ui/core/storageActions.js');
const { renderStoragePanel } = require('../../src/shared-ui/views/storage.js');

function context(options = {}) {
  let policy = { enabled: false, includeDeleted: true, rawDays: 30, hourlyDays: 180, ...options.policy };
  const state = {
    secret: 'current', locale: 'en', formDrafts: new Map(), stats: { devices: [{ deviceId: 'd1', hostname: 'Workstation' }] },
    authorization: { authenticated: true, capabilities: { hubStorage: true } },
    prefs: { view: 'settings', managementSection: 'storage' }
  };
  const calls = [];
  const confirmations = [];
  const tr = (key, params) => t(state.locale, key, params);
  configureViewContext({ state, tr, escapeHtml: String });
  const controller = createStorageController({
    state, render() {}, toast() {}, tr, visible: () => !options.hidden,
    confirmAction(message) {
      confirmations.push(message);
      return options.confirm?.() ?? true;
    },
    async request(path, init) {
      calls.push([path, init]);
      assert.equal(init.secret, state.secret);
      if (options.request) return options.request(path, init);
      if (path.endsWith('/preview')) return { rawRows: 1234, hourlyRows: 8, estimatedBytes: 2048, token: 'private-preview-token' };
      if (path.endsWith('/run')) return { ok: true };
      if (init.method === 'PUT') policy = init.body;
      return {
        policy, bytes: { total: 2 ** 31, raw: 2 ** 30, rollups: 2 ** 20 },
        job: { running: false, processed: 0 }, diagnostics: { byDevice: { d1: 200, d2: 4 }, written: 204, filteredZero: 20, precisionNoise: 12, costOnly: 2 }
      };
    }
  });
  return { state, calls, confirmations, ...controller };
}

test('storage loads only for an authorized owner on a visible Web storage page', async () => {
  const options = { hidden: true };
  const ctx = context(options);
  await ctx.sync();
  options.hidden = false;
  ctx.state.authorization.authenticated = false;
  await ctx.sync();
  ctx.state.authorization.authenticated = true;
  ctx.state.authorization.capabilities.hubStorage = false;
  await ctx.sync();
  ctx.state.authorization.capabilities.hubStorage = true;
  ctx.state.prefs.managementSection = 'preferences';
  await ctx.sync();
  assert.equal(ctx.calls.length, 0);
  ctx.state.prefs.managementSection = 'storage';
  await ctx.sync();
  const html = renderStoragePanel();
  assert.match(html, /2 GiB/);
  assert.match(html, /1 MiB/);
  assert.match(html, /204/);
  assert.match(html, /Workstation/);
  assert.match(html, /d2/);
  assert.doesNotMatch(html, /data-storage-action="run"|data-storage-action="preview"/);
});

test('manual pruning requires a saved enabled policy, fresh preview and explicit confirmation', async () => {
  const options = {};
  const ctx = context(options);
  await ctx.sync();
  ctx.edit('mode', 'compact');
  ctx.edit('includeDeleted', false);
  await ctx.act('preview');
  assert.deepEqual(ctx.calls.at(-1)[1].body, { enabled: true, rawDays: 7, hourlyDays: 30, includeDeleted: false });
  assert.match(renderStoragePanel(), /1,234/);
  assert.doesNotMatch(renderStoragePanel(), /private-preview-token|data-storage-action="run"/);
  await ctx.act('run');
  options.confirm = () => false;
  await ctx.act('save');
  assert.equal(ctx.calls.length, 2);
  options.confirm = () => true;
  await ctx.act('save');
  assert.equal(ctx.calls.at(-1)[1].method, 'PUT');
  assert.match(ctx.confirmations.at(-1), /daily pruning/);
  assert.equal(storageActions(ctx.state.storage).run, false);
  await ctx.act('preview');
  assert.match(renderStoragePanel(), /data-storage-action="run"/);
  assert.doesNotMatch(renderStoragePanel(), /private-preview-token/);
  options.confirm = () => false;
  await ctx.act('run');
  assert.equal(ctx.calls.length, 4);
  options.confirm = () => true;
  await ctx.act('run');
  try {
    assert.equal(ctx.calls.at(-1)[0], '/api/storage/run');
    assert.deepEqual(ctx.calls.at(-1)[1].body, { token: 'private-preview-token' });
    assert.equal(ctx.state.storage.preview, null);
    assert.equal(ctx.state.storage.data.job.running, true);
    await ctx.act('run');
    assert.equal(ctx.calls.length, 5);
  } finally {
    ctx.reset();
  }
});

test('custom policy validates both windows, keeps a dirty draft on refresh and allows unlimited hourly history', async () => {
  const ctx = context({ policy: { enabled: true } });
  await ctx.sync();
  await ctx.act('preview');
  ctx.edit('mode', 'custom');
  assert.equal(ctx.state.storage.preview, null);
  for (const [raw, hourly] of [['0', '1'], ['100', '30'], ['1', '3651'], ['2', '-1'], ['4', ''], ['1.5', '30']]) {
    ctx.edit('rawDays', raw);
    ctx.edit('hourlyDays', hourly);
    await ctx.act('save');
    await ctx.act('preview');
    assert.equal(storageActions(ctx.state.storage).policy, null);
  }
  assert.equal(ctx.calls.length, 2);
  ctx.edit('rawDays', '90');
  ctx.edit('hourlyDays', '0');
  await ctx.sync();
  assert.equal(ctx.state.storage.draft.rawDays, '90');
  await ctx.act('save');
  assert.equal(ctx.calls.at(-1)[1].body.hourlyDays, 0);
  assert.equal(ctx.state.formDrafts.size, 0);
  ctx.edit('mode', 'full');
  await ctx.act('save');
  assert.equal(ctx.calls.at(-1)[1].body.enabled, false);
});

test('late confirmation or HTTP replies cannot authorize work for the next connection', async () => {
  const options = { policy: { enabled: true } };
  const ctx = context(options);
  await ctx.sync();
  await ctx.act('preview');
  let answer;
  options.confirm = () => new Promise(resolve => { answer = resolve; });
  const run = ctx.act('run');
  ctx.reset();
  answer(true);
  await run;
  assert.equal(ctx.calls.length, 2);
  let respond;
  options.request = () => new Promise(resolve => { respond = resolve; });
  const load = ctx.sync();
  ctx.reset();
  respond({ policy: options.policy, bytes: {}, job: {} });
  await load;
  assert.equal(ctx.state.storage, null);
});

test('expired previews must be repeated and never expose internal error details', async () => {
  const options = { policy: { enabled: true } };
  const ctx = context(options);
  await ctx.sync();
  await ctx.act('preview');
  options.request = () => { throw Object.assign(new Error('internal details'), { status: 409 }); };
  await ctx.act('run');
  assert.equal(ctx.state.storage.preview, null);
  for (const locale of SUPPORTED_LOCALES) {
    ctx.state.locale = locale;
    assert.doesNotMatch(renderStoragePanel(), /internal details|storage\.[a-z]+/);
    for (const key of Object.keys(STORAGE_MESSAGES.en)) {
      assert.ok(STORAGE_MESSAGES[locale][key]);
      assert.equal(t(locale, key), STORAGE_MESSAGES[locale][key]);
    }
  }
});
