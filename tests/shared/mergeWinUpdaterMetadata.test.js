'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const yaml = require('js-yaml');
const { findFile } = require('electron-updater/out/providers/Provider');

const {
  mergeWinUpdaterMetadata,
  mergeWinUpdaterMetadataFiles,
  parseWinUpdaterMetadata
} = require('../../scripts/merge-win-updater-metadata');
const {
  referencedArtifactNames,
  verifyWindowsUpdaterFeed
} = require('../../scripts/verify-updater-artifact-names');

const version = '1.13.0';
const X64_INSTALLER = `Jiran-Setup-${version}-x64.exe`;
const ARM64_INSTALLER = `Jiran-Setup-${version}-arm64.exe`;
const MERGE_SCRIPT = path.resolve(__dirname, '../../scripts/merge-win-updater-metadata.js');

function winUpdaterMetadata(arch, overrides = {}) {
  const metadataVersion = overrides.version || version;
  const installer = overrides.installer || `Jiran-Setup-${metadataVersion}-${arch}.exe`;
  const sha512 = overrides.sha512 || `${arch}-setup-hash`;
  const notes = overrides.notes || `${arch} release notes survive metadata processing.`;
  const releaseDate = overrides.releaseDate || '2026-07-21T00:00:00.000Z';
  return [
    `version: ${metadataVersion}`,
    'files:',
    `  - url: ${installer}`,
    `    sha512: ${sha512}`,
    '    size: 100',
    `path: ${installer}`,
    `sha512: ${sha512}`,
    `releaseDate: '${releaseDate}'`,
    'releaseNotes: |',
    '  <!-- app-update-notes:zh:start -->',
    '  ### 修复',
    `  - ${notes}`,
    '  <!-- app-update-notes:zh:end -->',
    ''
  ].join('\n');
}

test('parses per-architecture Windows updater metadata', () => {
  const parsed = parseWinUpdaterMetadata(winUpdaterMetadata('x64'));
  assert.equal(parsed.version, version);
  assert.deepEqual(parsed.fileNames, [X64_INSTALLER]);
  assert.equal(parsed.pathName, X64_INSTALLER);
  assert.equal(parsed.sha512, 'x64-setup-hash');
  assert.deepEqual(parsed.files, [{ url: X64_INSTALLER, sha512: 'x64-setup-hash' }]);
});

test('merges x64 and arm64 Windows feeds into one x64-primary architecture-aware feed', () => {
  const merged = mergeWinUpdaterMetadata(
    winUpdaterMetadata('x64'),
    winUpdaterMetadata('arm64', { releaseDate: '2026-07-22T00:00:00.000Z' })
  );

  assert.deepEqual(referencedArtifactNames(merged), [X64_INSTALLER, ARM64_INSTALLER]);
  assert.equal((merged.match(/^version:/gm) || []).length, 1);
  assert.equal((merged.match(/^path:/gm) || []).length, 1);
  assert.equal((merged.match(/^sha512:/gm) || []).length, 1);
  assert.match(merged, new RegExp(`^path: ${X64_INSTALLER.replaceAll('.', '\\.')}$`, 'm'));
  assert.match(merged, /^sha512: x64-setup-hash$/m);
  assert.match(merged, /^releaseDate: '2026-07-21T00:00:00\.000Z'$/m);
  assert.doesNotMatch(merged, /2026-07-22/);
  assert.match(merged, /x64 release notes survive metadata processing/);
  assert.doesNotMatch(merged, /arm64 release notes survive metadata processing/);

  const doc = yaml.load(merged);
  assert.equal(doc.version, version);
  assert.equal(doc.path, X64_INSTALLER);
  assert.equal(doc.sha512, 'x64-setup-hash');
  assert.deepEqual(doc.files, [
    { url: X64_INSTALLER, sha512: 'x64-setup-hash', size: 100 },
    { url: ARM64_INSTALLER, sha512: 'arm64-setup-hash', size: 100 }
  ]);
});

test('electron-updater picks the installer matching process.arch from the merged feed', (t) => {
  const merged = mergeWinUpdaterMetadata(winUpdaterMetadata('x64'), winUpdaterMetadata('arm64'));
  const doc = yaml.load(merged);
  const files = doc.files.map((fileInfo) => ({
    url: new URL(`https://release.invalid/${fileInfo.url}`),
    info: fileInfo
  }));
  const originalArch = process.arch;
  t.after(() => Object.defineProperty(process, 'arch', { value: originalArch, configurable: true }));

  for (const [arch, expected] of [['x64', X64_INSTALLER], ['arm64', ARM64_INSTALLER]]) {
    Object.defineProperty(process, 'arch', { value: arch, configurable: true });
    assert.equal(path.basename(findFile(files, 'exe').url.pathname), expected, `process.arch=${arch}`);
  }
});

test('merged feed passes the multi-architecture Windows updater verifier', (t) => {
  const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-win-merged-'));
  t.after(() => fs.rmSync(distDir, { recursive: true, force: true }));
  const merged = mergeWinUpdaterMetadata(winUpdaterMetadata('x64'), winUpdaterMetadata('arm64'));
  fs.writeFileSync(path.join(distDir, 'latest.yml'), merged);
  for (const installer of [X64_INSTALLER, ARM64_INSTALLER]) {
    fs.writeFileSync(path.join(distDir, installer), 'installer');
    fs.writeFileSync(path.join(distDir, `${installer}.blockmap`), 'blockmap');
  }

  const result = verifyWindowsUpdaterFeed(distDir, { requireArchitectures: ['x64', 'arm64'] });
  assert.equal(result.primary, X64_INSTALLER);
  assert.equal(result.primaryArch, 'x64');
  assert.deepEqual(result.architectures, ['x64', 'arm64']);
  assert.deepEqual(result.installers, [X64_INSTALLER, ARM64_INSTALLER]);
});

test('mergeWinUpdaterMetadataFiles and CLI write the merged feed', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-win-merge-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const x64Path = path.join(dir, 'x64.yml');
  const arm64Path = path.join(dir, 'arm64.yml');
  const outputPath = path.join(dir, 'latest.yml');
  fs.writeFileSync(x64Path, winUpdaterMetadata('x64'));
  fs.writeFileSync(arm64Path, winUpdaterMetadata('arm64'));

  assert.equal(mergeWinUpdaterMetadataFiles(outputPath, x64Path, arm64Path), outputPath);
  const direct = fs.readFileSync(outputPath, 'utf8');
  assert.deepEqual(referencedArtifactNames(direct), [X64_INSTALLER, ARM64_INSTALLER]);

  const cliOutput = path.join(dir, 'cli-latest.yml');
  const stdout = execFileSync(process.execPath, [MERGE_SCRIPT, cliOutput, x64Path, arm64Path], { encoding: 'utf8' });
  assert.match(stdout, /Merged Windows updater metadata into/);
  assert.equal(fs.readFileSync(cliOutput, 'utf8'), direct);
});

test('CLI fails closed with a clear error and exit status', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-win-merge-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const x64Path = path.join(dir, 'x64.yml');
  const arm64Path = path.join(dir, 'arm64.yml');
  const outputPath = path.join(dir, 'latest.yml');
  fs.writeFileSync(x64Path, winUpdaterMetadata('x64'));
  fs.writeFileSync(arm64Path, winUpdaterMetadata('arm64', { version: '1.14.0' }));

  const usage = spawnSync(process.execPath, [MERGE_SCRIPT, outputPath, x64Path], { encoding: 'utf8' });
  assert.equal(usage.status, 1);
  assert.match(usage.stderr, /Usage: node scripts\/merge-win-updater-metadata\.js <output> <x64-yml> <arm64-yml>/);

  const mismatch = spawnSync(process.execPath, [MERGE_SCRIPT, outputPath, x64Path, arm64Path], { encoding: 'utf8' });
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /windows updater versions differ: x64=1\.13\.0, arm64=1\.14\.0/);
  assert.equal(fs.existsSync(outputPath), false);
});

test('rejects mismatched windows updater versions', () => {
  assert.throws(
    () => mergeWinUpdaterMetadata(
      winUpdaterMetadata('x64'),
      winUpdaterMetadata('arm64', { version: '1.14.0' })
    ),
    /windows updater versions differ: x64=1\.13\.0, arm64=1\.14\.0/
  );
});

test('rejects wrong architecture labels in either feed', () => {
  assert.throws(
    () => mergeWinUpdaterMetadata(
      winUpdaterMetadata('x64', { installer: ARM64_INSTALLER }),
      winUpdaterMetadata('arm64')
    ),
    /x64 metadata references Jiran-Setup-1\.13\.0-arm64\.exe, expected only Jiran-Setup-<version>-x64\.exe NSIS installers/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      winUpdaterMetadata('x64'),
      winUpdaterMetadata('arm64', { installer: X64_INSTALLER })
    ),
    /arm64 metadata references Jiran-Setup-1\.13\.0-x64\.exe, expected only Jiran-Setup-<version>-arm64\.exe NSIS installers/
  );
  // The bare pre-1.13 name is only a legacy read rule for the verifier; the
  // multi-arch merge requires explicit architecture labels.
  assert.throws(
    () => mergeWinUpdaterMetadata(
      winUpdaterMetadata('x64', { installer: `Jiran-Setup-${version}.exe` }),
      winUpdaterMetadata('arm64')
    ),
    /x64 metadata references Jiran-Setup-1\.13\.0\.exe, expected only .*x64/
  );
  // Portable executables are download-only assets, never updater feed entries.
  assert.throws(
    () => mergeWinUpdaterMetadata(
      winUpdaterMetadata('x64', { installer: `Jiran-${version}-x64.exe` }),
      winUpdaterMetadata('arm64')
    ),
    /x64 metadata references Jiran-1\.13\.0-x64\.exe, expected only .*x64/
  );
});

test('rejects stale or missing top-level windows paths and sha512 values', () => {
  const x64 = winUpdaterMetadata('x64');
  const arm64 = winUpdaterMetadata('arm64');

  assert.throws(
    () => mergeWinUpdaterMetadata(
      x64.replace(`path: ${X64_INSTALLER}`, `path: ${ARM64_INSTALLER}`),
      arm64
    ),
    /x64 metadata path Jiran-Setup-1\.13\.0-arm64\.exe is not a Jiran-Setup-<version>-x64\.exe NSIS installer/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      x64.replace(`path: ${X64_INSTALLER}`, `path: Jiran-Setup-${version}-other-x64.exe`),
      arm64
    ),
    /x64 metadata path Jiran-Setup-1\.13\.0-other-x64\.exe is not present in its files list/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      x64.replace(`path: ${X64_INSTALLER}\n`, ''),
      arm64
    ),
    /x64 metadata must have exactly one top-level path/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      x64.replace(/^(path: .*)$/m, '$1\n$1'),
      arm64
    ),
    /x64 metadata must have exactly one top-level path/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      x64.replace(/^sha512: x64-setup-hash\n/m, ''),
      arm64
    ),
    /x64 metadata must have exactly one top-level sha512/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      x64.replace(/^(sha512: .*)$/m, '$1\n$1'),
      arm64
    ),
    /x64 metadata must have exactly one top-level sha512/
  );
});

test('rejects sha512 inconsistency and malformed files lists', () => {
  const x64 = winUpdaterMetadata('x64');
  const arm64 = winUpdaterMetadata('arm64');

  assert.throws(
    () => mergeWinUpdaterMetadata(x64.replace(/^sha512: x64-setup-hash$/m, 'sha512: stale-hash'), arm64),
    /x64 metadata top-level sha512 does not match Jiran-Setup-1\.13\.0-x64\.exe/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(x64.replace(/^ {4}sha512: x64-setup-hash\n/m, ''), arm64),
    /x64 metadata file Jiran-Setup-1\.13\.0-x64\.exe has no sha512/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(x64.replace(/files:\n(?: {2}.*\n)+/, ''), arm64),
    /x64 metadata has no top-level files list/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(x64.replace(/files:\n(?: {2}.*\n)+/, 'files:\n'), arm64),
    /x64 metadata has no updater file entries/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(x64.replace(`  - url: ${X64_INSTALLER}`, '  - url:'), arm64),
    /x64 metadata has an empty files url/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      x64.replace(
        `path: ${X64_INSTALLER}`,
        `  - url: ${X64_INSTALLER}\n    sha512: duplicate-hash\npath: ${X64_INSTALLER}`
      ),
      arm64
    ),
    /x64 metadata contains duplicate updater file entries/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      x64.replace(
        `files:\n  - url: ${X64_INSTALLER}`,
        `files:\n  - url: Jiran-Setup-${version}-extra-x64.exe\n    sha512: extra-hash\n  - url: ${X64_INSTALLER}`
      ),
      arm64
    ),
    /x64 metadata must have exactly one Jiran-Setup-<version>-x64\.exe installer entry, found 2/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      x64.replace(
        `  - url: ${X64_INSTALLER}\n    sha512: x64-setup-hash\n    size: 100\n`,
        `  - url: ${X64_INSTALLER}\n    sha512: x64-setup-hash\n    size: 100\n  - url: Jiran-Setup-${version}-extra-x64.exe\n    sha512: extra-hash\n`
      ),
      arm64
    ),
    /x64 metadata must have exactly one Jiran-Setup-<version>-x64\.exe installer entry, found 2/
  );
});

test('rejects duplicate or missing versions and unsupported installer labels', () => {
  const x64 = winUpdaterMetadata('x64');
  const arm64 = winUpdaterMetadata('arm64');

  assert.throws(
    () => mergeWinUpdaterMetadata(x64.replace(/^version: .*\n/m, ''), arm64),
    /x64 metadata has no top-level version/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(x64.replace(/^(version: .*)$/m, '$1\n$1'), arm64),
    /x64 metadata must have exactly one top-level version/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      winUpdaterMetadata('x64', { installer: `Jiran-Setup-${version}-ia32.exe` }),
      arm64
    ),
    /x64 metadata references Jiran-Setup-1\.13\.0-ia32\.exe, expected only .*x64/
  );
  assert.throws(
    () => mergeWinUpdaterMetadata(
      x64,
      winUpdaterMetadata('arm64', { installer: `Jiran-Setup-${version}.exe` })
    ),
    /arm64 metadata references Jiran-Setup-1\.13\.0\.exe, expected only .*arm64/
  );
});
