'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const yaml = require('js-yaml');

const root = path.join(__dirname, '..', '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const load = (name) => yaml.load(read(name));

const HEAVY_JOBS = ['test', 'test-macos', 'hub-integration', 'compose-smoke', 'android', 'ios'];

function needsOf(job) {
  return Array.isArray(job.needs) ? job.needs : [job.needs];
}

test('documentation-only CI keeps the required verify gate and the full fallback', () => {
  const { jobs } = load('.github/workflows/ci.yml');
  assert.deepEqual(jobs.verify.needs, ['linux-route', 'changes', ...HEAVY_JOBS, 'docs-check']);
  assert.equal(jobs.verify.name, 'verify');
  assert.equal(jobs.changes.outputs.docs_only, '${{ steps.scope.outputs.docs_only }}');
  assert.match(JSON.stringify(jobs.changes), /scripts\/classify-docs-change\.js/);

  for (const name of HEAVY_JOBS) {
    assert.ok(needsOf(jobs[name]).includes('changes'), name);
    assert.match(String(jobs[name].if), /!cancelled\(\)/, name);
    assert.match(String(jobs[name].if), /docs_only != 'true'/, name);
  }

  assert.deepEqual(needsOf(jobs['docs-check']), ['linux-route', 'changes']);
  assert.equal(jobs['docs-check'].if, "needs.changes.result == 'success' && needs.changes.outputs.docs_only == 'true'");
  assert.match(JSON.stringify(jobs['docs-check']), /npm run verify/);

  const gate = jobs.verify.steps.find((step) => step.name === 'Require every gating job to pass');
  assert.match(gate.run, /\$CHANGES_RESULT" != "success"/);
  assert.match(gate.run, /"docs-check:\$DOCS_CHECK_RESULT"/);
  assert.match(gate.run, /success\|skipped/);
});

test('iOS and macOS jobs prefer pve1-macos26 with official macos-26 fallback', () => {
  const { jobs } = load('.github/workflows/ci.yml');
  assert.equal(jobs.macos_runner, undefined);
  assert.equal(jobs.ios_self_hosted, undefined);
  assert.equal(jobs['test-macos-self-hosted'], undefined);
  assert.equal(jobs.ios_official['runs-on'], '${{ fromJSON((vars.FORCE_OFFICIAL_MACOS == \'true\' || vars.PVE1_MACOS_OFFLINE == \'true\' || (github.event_name == \'pull_request\' && github.event.pull_request.head.repo.fork)) && \'"macos-26"\' || \'["self-hosted","macOS","X64","pve1-macos26","ios27-sdk"]\') }}');
  assert.equal(jobs['test-macos-official']['runs-on'], '${{ fromJSON((vars.FORCE_OFFICIAL_MACOS == \'true\' || vars.PVE1_MACOS_OFFLINE == \'true\' || (github.event_name == \'pull_request\' && github.event.pull_request.head.repo.fork)) && \'"macos-26"\' || \'["self-hosted","macOS","X64","pve1-macos26","ios27-sdk"]\') }}');
});

test('the verify gate accepts only the intended skipped jobs and fails closed', {
  skip: process.platform === 'win32' ? 'POSIX shell behavior is exercised on Linux/macOS' : false
}, () => {
  const { jobs } = load('.github/workflows/ci.yml');
  const run = jobs.verify.steps.find((step) => step.name === 'Require every gating job to pass').run;
  const results = {
    CHANGES_RESULT: 'success',
    TEST_RESULT: 'success',
    TEST_MACOS_RESULT: 'success',
    HUB_RESULT: 'success',
    COMPOSE_RESULT: 'success',
    ANDROID_RESULT: 'success',
    IOS_RESULT: 'success',
    DOCS_CHECK_RESULT: 'skipped'
  };
  const gate = (overrides) => spawnSync('bash', ['-c', run], {
    encoding: 'utf8',
    env: { ...process.env, ...results, ...overrides }
  }).status;

  assert.equal(gate({}), 0, 'normal code PR');
  assert.equal(gate({
    TEST_RESULT: 'skipped', TEST_MACOS_RESULT: 'skipped', HUB_RESULT: 'skipped', COMPOSE_RESULT: 'skipped',
    ANDROID_RESULT: 'skipped', IOS_RESULT: 'skipped', DOCS_CHECK_RESULT: 'success'
  }), 0, 'docs-only PR');
  assert.equal(gate({ TEST_RESULT: 'failure' }), 1, 'failed heavy job');
  assert.equal(gate({ DOCS_CHECK_RESULT: 'failure' }), 1, 'failed docs check');
  assert.equal(gate({ CHANGES_RESULT: 'failure' }), 1, 'classifier failure must not pass');
  assert.equal(gate({ CHANGES_RESULT: 'skipped' }), 1, 'classifier must always run');
  assert.equal(gate({ IOS_RESULT: 'cancelled' }), 1, 'cancelled platform gate must fail');
});

test('website deployment follows a successful manual Release and is not a Release gate', () => {
  const release = read('.github/workflows/release.yml');
  assert.doesNotMatch(release, /release-published|gh api[^\n]*\/dispatches/);

  const { on, jobs } = load('.github/workflows/website.yml');
  assert.deepEqual(on.workflow_run.workflows, ['Release']);
  assert.deepEqual(on.workflow_run.types, ['completed']);
  assert.ok(Object.prototype.hasOwnProperty.call(on, 'workflow_dispatch'));
  assert.match(String(jobs.website.if), /workflow_run\.conclusion == 'success'/);
  assert.match(String(jobs.website.if), /workflow_run\.event == 'workflow_dispatch'/);
  assert.match(String(jobs.website.if), /head_repository\.full_name == github\.repository/);
});
