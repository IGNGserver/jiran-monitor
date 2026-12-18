'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  isPureDocumentation,
  classifyChangedFiles,
  classifyGitDiff
} = require('../../scripts/classify-docs-change');

const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'classify-docs-change.js');

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-docs-scope-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  git(cwd, 'init', '-q');
  git(cwd, 'config', 'user.email', 'ci@example.invalid');
  git(cwd, 'config', 'user.name', 'CI');
  fs.writeFileSync(path.join(cwd, 'README.md'), 'base\n');
  git(cwd, 'add', 'README.md');
  git(cwd, 'commit', '-q', '-m', 'base');
  const base = git(cwd, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(cwd, 'README.md'), 'docs\n');
  git(cwd, 'add', 'README.md');
  git(cwd, 'commit', '-q', '-m', 'docs');
  const docs = git(cwd, 'rev-parse', 'HEAD');
  fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'src', 'app.js'), 'code\n');
  git(cwd, 'add', 'src/app.js');
  git(cwd, 'commit', '-q', '-m', 'code');
  const code = git(cwd, 'rev-parse', 'HEAD');
  return { cwd, base, docs, code };
}

test('only explicitly recognized documentation and repository metadata are docs-only', () => {
  for (const file of [
    'AGENTS.md',
    'CLAUDE.md',
    'LICENSE',
    'README.md',
    'README.zh-CN.md',
    'website/README.md',
    'docs/RELEASING.md',
    'docs/design/macos-overview.png',
    'docs/performance/2026-09-19-benchmark.json',
    'website/docs/HOSTING.md',
    '.github/release-notes/1.12.1.md',
    '.github/RELEASE_TEMPLATE.md',
    '.github/ISSUE_TEMPLATE/bug_report.md',
    '.github/FUNDING.yml'
  ]) {
    assert.equal(isPureDocumentation(file), true, file);
  }

  for (const file of [
    '',
    'package.json',
    'VERSION',
    'src/app.js',
    'scripts/classify-docs-change.js',
    '.github/workflows/ci.yml',
    '.github/assets/tools-icon/amp.png',
    'website/src/data/release.ts',
    'docs/../src/app.js',
    '/docs/RELEASING.md',
    'docs\\RELEASING.md'
  ]) {
    assert.equal(isPureDocumentation(file), false, file);
  }
});

test('unknown, empty and mixed diffs stay on the full platform matrix', () => {
  assert.equal(classifyChangedFiles([]), false);
  assert.equal(classifyChangedFiles(['docs/RELEASING.md', 'README.md']), true);
  assert.equal(classifyChangedFiles(['docs/RELEASING.md', 'src/app.js']), false);
  assert.equal(classifyChangedFiles(['unknown/file']), false);
});

test('git diffs classify documentation and code changes deterministically', t => {
  const { cwd, base, docs, code } = fixture(t);

  assert.deepEqual(classifyGitDiff(base, docs, cwd), { docsOnly: true, files: ['README.md'] });
  assert.deepEqual(classifyGitDiff(base, docs, cwd), { docsOnly: true, files: ['README.md'] });
  assert.deepEqual(classifyGitDiff(docs, code, cwd), { docsOnly: false, files: ['src/app.js'] });

  const invalid = classifyGitDiff('not-a-sha', code, cwd);
  assert.equal(invalid.docsOnly, false);
  assert.match(invalid.error, /full commit SHAs/);

  const stdout = spawnSync(process.execPath, [SCRIPT, 'bad', 'refs'], { cwd, encoding: 'utf8' });
  assert.equal(stdout.status, 0);
  assert.equal(stdout.stdout.trim(), 'docs_only=false');
  assert.match(stdout.stderr, /running full CI/);
});
