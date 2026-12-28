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
  assert.deepEqual(jobs.verify.needs, ['changes', ...HEAVY_JOBS, 'docs-check']);
  assert.equal(jobs.verify.name, 'verify');
  assert.equal(jobs.changes.outputs.docs_only, '${{ steps.scope.outputs.docs_only }}');
  assert.match(JSON.stringify(jobs.changes), /scripts\/classify-docs-change\.js/);

  for (const name of HEAVY_JOBS) {
    assert.ok(needsOf(jobs[name]).includes('changes'), name);
    assert.match(String(jobs[name].if), /!cancelled\(\)/, name);
    assert.match(String(jobs[name].if), /docs_only != 'true'/, name);
  }

  assert.deepEqual(needsOf(jobs['docs-check']), ['changes']);
  assert.equal(jobs['docs-check'].if, "needs.changes.result == 'success' && needs.changes.outputs.docs_only == 'true'");
  assert.match(JSON.stringify(jobs['docs-check']), /npm run verify/);

  const gate = jobs.verify.steps.find((step) => step.name === 'Require every gating job to pass');
  assert.match(gate.run, /\$CHANGES_RESULT" != "success"/);
  assert.match(gate.run, /"docs-check:\$DOCS_CHECK_RESULT"/);
  assert.match(gate.run, /success\|skipped/);
});

test('Electron needs a desktop session while iOS can use a background runner', {
  skip: process.platform === 'win32'
}, () => {
  const { jobs } = load('.github/workflows/ci.yml');
  const probe = jobs.macos_runner.steps.find(step => step.id === 'probe');
  const mocks = `
    GITHUB_OUTPUT=$(mktemp) || exit 1
    trap 'cat "$GITHUB_OUTPUT"; rm -f "$GITHUB_OUTPUT"' EXIT
    sysctl() { if [[ "$2" == hw.ncpu ]]; then echo 4; else echo "{ $LOAD 1 1 }"; fi; }
    stat() { echo "$CONSOLE_UID"; }
    id() { echo 501; }
    launchctl() { [[ "$2" == gui/501 && "$GUI" == true ]]; }
  `;
  function route(load, owner, gui) {
    const result = spawnSync('bash', ['-c', mocks + probe.run], {
      encoding: 'utf8',
      env: {
        ...process.env, SELF_HOSTED_MAX_LOAD_PER_CPU: '1',
        LOAD: String(load), CONSOLE_UID: String(owner), GUI: String(gui)
      }
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.match(/^use_self_hosted(?:_macos)?=.*$/gm);
  }
  const background = ['use_self_hosted=true', 'use_self_hosted_macos=false'];
  assert.deepEqual(route(1, 0, false), background);
  assert.deepEqual(route(1, 502, true), background);
  assert.deepEqual(route(1, 501, false), background);
  assert.deepEqual(route(1, 501, true), ['use_self_hosted=true', 'use_self_hosted_macos=true']);
  assert.deepEqual(route(5, 501, true), ['use_self_hosted=false', 'use_self_hosted_macos=false']);
  assert.match(jobs['test-macos-self-hosted'].if, /use_self_hosted_macos == 'true'/);
  assert.match(jobs['test-macos-official'].if, /use_self_hosted_macos != 'true'/);
  assert.match(jobs.ios_self_hosted.if, /use_self_hosted == 'true'/);
  assert.match(jobs.ios_official.if, /use_self_hosted != 'true'/);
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
