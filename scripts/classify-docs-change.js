'use strict';

const { execFileSync } = require('node:child_process');

const FULL_SHA = /^[0-9a-f]{40}$/i;
const ZERO_SHA = /^0+$/;
const DOCUMENT_EXTENSION = /\.(?:md|markdown|txt|json|png|jpe?g|webp|gif|svg|pdf)$/i;

const ROOT_DOCUMENTS = new Set([
  'AGENTS.md',
  'CLAUDE.md',
  'LICENSE',
  'README.md',
  'README.zh-CN.md',
  'website/README.md'
]);
const GITHUB_METADATA = new Set([
  '.github/FUNDING.yml',
  '.github/RELEASE_TEMPLATE.md',
  '.github/RELEASE_NOTES_FORMAT.md',
  '.github/pull_request_template.md'
]);

/**
 * Documentation and repository metadata do not change any shipped runtime.
 * Keep this list deliberately small; every unrecognised path must go through
 * the full platform matrix. The documentation-only job still runs the complete
 * Node verification so docs contract tests remain active.
 */
function isPureDocumentation(file) {
  if (typeof file !== 'string' || !file || file.includes('\\') || file.startsWith('/')) return false;
  const parts = file.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) return false;

  if (ROOT_DOCUMENTS.has(file) || GITHUB_METADATA.has(file)) return true;
  if (/^README(?:\.[A-Za-z0-9_-]+)?\.md$/.test(file)) return true;
  if (/^\.github\/release-notes\/[^/]+\.md$/.test(file)) return true;
  if (/^\.github\/ISSUE_TEMPLATE\/[^/]+\.(?:md|ya?ml)$/.test(file)) return true;
  if ((file.startsWith('docs/') || file.startsWith('website/docs/'))
      && DOCUMENT_EXTENSION.test(file)) return true;
  return false;
}

function classifyChangedFiles(files) {
  if (!Array.isArray(files) || files.length === 0) return false;
  return files.every(isPureDocumentation);
}

function isUsableRevision(value) {
  return typeof value === 'string' && FULL_SHA.test(value) && !ZERO_SHA.test(value);
}

function changedFilesBetween(base, head, cwd = process.cwd()) {
  if (!isUsableRevision(base) || !isUsableRevision(head)) {
    throw new Error('base and head must be non-zero full commit SHAs');
  }
  const output = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', '-z', `${base}...${head}`],
    { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  return output.split('\0').filter(Boolean);
}

function classifyGitDiff(base, head, cwd = process.cwd()) {
  try {
    const files = changedFilesBetween(base, head, cwd);
    return { docsOnly: classifyChangedFiles(files), files };
  } catch (error) {
    const message = String(error?.message || error).replace(/\s+/g, ' ').trim();
    return { docsOnly: false, files: [], error: message };
  }
}

function main(argv = process.argv.slice(2)) {
  const [base, head] = argv;
  const result = classifyGitDiff(base, head);
  if (result.error) {
    console.error(`::warning::Documentation-only check could not prove a docs-only diff; running full CI: ${result.error}`);
  }
  console.log(`docs_only=${result.docsOnly}`);
}

if (require.main === module) main();

module.exports = {
  isPureDocumentation,
  classifyChangedFiles,
  changedFilesBetween,
  classifyGitDiff
};
