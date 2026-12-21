'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const yaml = require('js-yaml');
const { MacUpdater } = require('electron-updater');

const rootPackage = require('../../package.json');
const {
  referencedArtifactNames,
  verifyUpdaterArtifactNames,
  verifyWindowsUpdaterFeed,
  windowsInstallerArchitecture
} = require('../../scripts/verify-updater-artifact-names');
const { mergeMacUpdaterMetadata } = require('../../scripts/merge-mac-updater-metadata');
const { mergeWinUpdaterMetadata } = require('../../scripts/merge-win-updater-metadata');
const { resolveElectronVersionOverride } = require('../../scripts/electron-builder-version');
const { extractReleaseNotes } = require('../../src/shared/appUpdater');
const { RELEASE_ARTIFACTS, readReleaseNotes, renderReleaseBody, releaseNotesPath } = require('../../scripts/generate-release-notes');
const { MAC_APP_MIN_DARWIN_VERSION } = require('../../src/shared/macSystemRequirements');

const VERIFY_SCRIPT = path.resolve(__dirname, '../../scripts/verify-updater-artifact-names.js');

function winUpdaterMetadata(version, arch, installer = `Jiran-Setup-${version}-${arch}.exe`) {
  return [
    `version: ${version}`,
    'files:',
    `  - url: ${installer}`,
    `    sha512: ${arch}-setup-hash`,
    '    size: 100',
    `path: ${installer}`,
    `sha512: ${arch}-setup-hash`,
    "releaseDate: '2026-07-21T00:00:00.000Z'",
    ''
  ].join('\n');
}

function windowsDist(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-win-feed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, contents] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), contents);
  }
  return dir;
}

function windowsInstallerFiles(version, installers) {
  return Object.fromEntries(installers.flatMap((name) => [[name, 'installer'], [`${name}.blockmap`, 'blockmap']]));
}

function macUpdaterMetadata(version, arch) {
  return [
    `version: ${version}`,
    'files:',
    `  - url: Jiran-${version}-${arch}.zip`,
    `    sha512: ${arch}-zip-hash`,
    '    size: 100',
    `  - url: Jiran-${version}-${arch}.dmg`,
    `    sha512: ${arch}-dmg-hash`,
    '    size: 200',
    `path: Jiran-${version}-${arch}.zip`,
    `sha512: ${arch}-zip-hash`,
    "releaseDate: '2026-07-21T00:00:00.000Z'",
    'releaseNotes: |',
    '  <!-- app-update-notes:en:start -->',
    '  ### Fixed',
    `  - ${arch} release notes survive metadata processing.`,
    '  <!-- app-update-notes:en:end -->',
    ''
  ].join('\n');
}

test('release artifact templates use GitHub-safe names', () => {
  const patterns = [
    rootPackage.build.mac.artifactName,
    rootPackage.build.linux.artifactName,
    rootPackage.build.nsis.artifactName,
    rootPackage.build.portable.artifactName
  ];
  assert.deepEqual(patterns, [
    'Jiran-${version}-${arch}.${ext}',
    'Jiran-${version}.${ext}',
    'Jiran-Setup-${version}-${arch}.${ext}',
    'Jiran-${version}-${arch}.${ext}'
  ]);
  assert.deepEqual(rootPackage.build.win.target, [
    { target: 'nsis', arch: ['x64', 'arm64'] },
    { target: 'portable', arch: ['x64', 'arm64'] }
  ]);
  for (const pattern of patterns) assert.doesNotMatch(pattern, /\s/);
});

test('updater metadata embeds the current version Chinese release-note section', () => {
  // One file per version is what keeps `latest*.yml` from shipping an accumulated
  // 本次更新 block; package.json must not pin a shared notes template again.
  assert.equal(rootPackage.build.releaseInfo, undefined, 'package.json must not hard-code a shared releaseNotesFile');
  const projectRoot = path.join(__dirname, '..', '..');
  const configNotesFile = execFileSync(
    process.execPath,
    ['-e', "process.stdout.write(require('./scripts/electron-builder.config.js').releaseInfo.releaseNotesFile)"],
    { cwd: projectRoot }
  ).toString();
  assert.equal(configNotesFile, releaseNotesPath(rootPackage.version));
  const notesFile = fs.readFileSync(path.join(projectRoot, configNotesFile), 'utf8');
  const notes = extractReleaseNotes(notesFile);
  // The release body is Chinese-only by project decision; `.github/RELEASE_NOTES_FORMAT.md`
  // is the shape, and a second language here would silently become a stale one.
  assert.deepEqual(Object.keys(notes), ['zh']);
  assert.ok(notes.zh.length > 0, 'zh has no release-note groups');
  assert.ok(notes.zh.every((group) => group.items.length > 0), 'zh has an empty release-note group');
  assert.doesNotMatch(notesFile, /releases\/download\//, 'download links are rendered from RELEASE_ARTIFACTS; the notes must not hand-write them');
});

test('download list names match the artifacts the build actually produces', () => {
  const version = rootPackage.version;
  const expand = (pattern, ext, arch) => pattern
    .replaceAll('${version}', version)
    .replaceAll('${arch}', arch || '')
    .replaceAll('${ext}', ext);
  const builtNames = new Set([
    expand(rootPackage.build.mac.artifactName, 'dmg', 'arm64'),
    expand(rootPackage.build.mac.artifactName, 'dmg', 'x64'),
    expand(rootPackage.build.linux.artifactName, 'AppImage'),
    expand(rootPackage.build.linux.artifactName, 'deb'),
    expand(rootPackage.build.nsis.artifactName, 'exe', 'x64'),
    expand(rootPackage.build.nsis.artifactName, 'exe', 'arm64'),
    expand(rootPackage.build.portable.artifactName, 'exe', 'x64'),
    expand(rootPackage.build.portable.artifactName, 'exe', 'arm64'),
    `Jiran-Android-${version}.apk`,
    `Jiran-iOS-${version}.ipa`,
    `Jiran-Headless-${version}.tar.gz`,
    `Jiran-Hub-Compose-${version}.zip`
  ]);

  const listed = RELEASE_ARTIFACTS.map((artifact) => artifact.file.replaceAll('{version}', version));
  assert.equal(RELEASE_ARTIFACTS.length, 12);
  assert.equal(listed.length, builtNames.size, 'every built artifact should be downloadable from the release body');
  for (const name of listed) {
    assert.ok(builtNames.has(name), `${name} is offered for download but no build target produces it`);
  }
  const windowsRows = RELEASE_ARTIFACTS.filter((artifact) => artifact.platform.startsWith('windows'));
  assert.deepEqual(
    windowsRows.map((artifact) => [artifact.platform, artifact.file]),
    [
      ['windows', 'Jiran-Setup-{version}-x64.exe'],
      ['windows', 'Jiran-{version}-x64.exe'],
      ['windows-arm64', 'Jiran-Setup-{version}-arm64.exe'],
      ['windows-arm64', 'Jiran-{version}-arm64.exe']
    ]
  );

  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  assert.match(workflow, /Jiran-Android-\$\{version\}\.apk/);
  assert.ok(workflow.includes('bash scripts/build-ios.sh'));
  const ios = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'build-ios.sh'), 'utf8');
  assert.match(ios, /Jiran-iOS-\$\{version\}\.ipa/);
});

test('mac release scripts build native Apple Silicon and Intel artifacts', () => {
  assert.deepEqual(rootPackage.build.mac.target, ['dmg', 'zip']);
  assert.match(rootPackage.scripts['dist:mac'], /--arm64/);
  assert.match(rootPackage.scripts['dist:mac:x64'], /--x64/);

  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  assert.match(workflow, /os: macos-latest\s+target: mac\s+arch: arm64/);
  assert.match(workflow, /os: macos-26\s+target: mac\s+arch: x64/);
  assert.match(workflow, /artifacts\/jiran-mac-arm64\/latest-mac\.yml \\\s+artifacts\/jiran-mac-x64\/latest-mac\.yml/);
  assert.doesNotMatch(workflow, /latest-mac-(?:arm64|x64)\.yml/);

  const releaseTemplate = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'RELEASE_TEMPLATE.md'), 'utf8');
  const body = renderReleaseBody(releaseTemplate, {
    version: rootPackage.version,
    notes: readReleaseNotes(rootPackage.version, { cwd: path.join(__dirname, '..', '..') })
  });
  const intelBullets = body.split('\n').filter((line) => line.startsWith('- **macOS Intel**'));
  const intelDmg = `Jiran-${rootPackage.version}-x64.dmg`;
  assert.equal(intelBullets.length, 1);
  assert.equal(intelBullets[0].split(intelDmg).length, 3);
  assert.ok(intelBullets[0].includes(`/download/v${rootPackage.version}/`));
  // GitHub's generated changelog was English PR prose, and no workflow step ever filled it
  // in, so the block shipped empty; the version diff already lives on the tag page.
  assert.doesNotMatch(body, /Full Changelog|github-generated-release-notes/);
  assert.doesNotMatch(body, /繁體中文|한국어|日本語/);
});

test('release workflow pins Electron only for the Linux artifact', () => {
  assert.equal(rootPackage.devDependencies.electron, '43.8.7');
  assert.match(
    rootPackage.scripts['dist:linux'],
    /^electron-builder --config scripts\/electron-builder\.config\.js --linux --x64 --publish never$/
  );
  assert.equal(resolveElectronVersionOverride({}), undefined);
  assert.equal(
    resolveElectronVersionOverride({
      TOKEN_MONITOR_ELECTRON_TARGET: 'linux',
      TOKEN_MONITOR_LINUX_ELECTRON_VERSION: '43.2.0'
    }),
    '43.2.0'
  );
  assert.throws(
    () => resolveElectronVersionOverride({ TOKEN_MONITOR_LINUX_ELECTRON_VERSION: '43.2.0' }),
    /only valid for a Linux build/
  );
  const defaultConfig = execFileSync(
    process.execPath,
    ['-e', "process.stdout.write(String(require('./scripts/electron-builder.config.js').electronVersion || ''))"],
    {
      cwd: path.join(__dirname, '..', '..'),
      env: {
        ...process.env,
        TOKEN_MONITOR_ELECTRON_TARGET: '',
        TOKEN_MONITOR_LINUX_ELECTRON_VERSION: ''
      }
    }
  ).toString();
  assert.equal(defaultConfig, '');
  const configWithLinuxOverride = execFileSync(
    process.execPath,
    ['-e', "process.stdout.write(String(require('./scripts/electron-builder.config.js').electronVersion || ''))"],
    {
      cwd: path.join(__dirname, '..', '..'),
      env: {
        ...process.env,
        TOKEN_MONITOR_ELECTRON_TARGET: 'linux',
        TOKEN_MONITOR_LINUX_ELECTRON_VERSION: '43.2.0'
      }
    }
  ).toString();
  assert.equal(configWithLinuxOverride, '43.2.0');
  assert.throws(
    () => resolveElectronVersionOverride({
      TOKEN_MONITOR_ELECTRON_TARGET: 'linux',
      TOKEN_MONITOR_LINUX_ELECTRON_VERSION: '43.2'
    }),
    /must be an exact semver version/
  );

  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  assert.match(workflow, /if: matrix\.target == 'linux'\s+run: \|\s+echo "TOKEN_MONITOR_ELECTRON_TARGET=linux" >> "\$GITHUB_ENV"/);
  assert.match(workflow, /echo "TOKEN_MONITOR_LINUX_ELECTRON_VERSION=43\.2\.0" >> "\$GITHUB_ENV"/);
  assert.match(workflow, /- name: Verify Electron packaging version\s+run: \|\s+node -e /);
  assert.match(workflow, /require\('\.\/scripts\/electron-builder\.config\.js'\)/);
  assert.match(workflow, /npm run \$\{\{ matrix\.dist_script \}\}/);
});

test('release icons use source assets without the legacy generator', () => {
  const projectRoot = path.join(__dirname, '..', '..');
  const iconSources = new Set([
    rootPackage.build.mac.icon,
    rootPackage.build.win.icon,
    rootPackage.build.linux.icon
  ]);

  for (const iconSource of iconSources) {
    assert.ok(fs.existsSync(path.join(projectRoot, iconSource)), `missing release icon source: ${iconSource}`);
  }
  assert.equal(rootPackage.scripts.icons, undefined);
  assert.equal(rootPackage.devDependencies['electron-icon-builder'], undefined);
});

test('extracts updater artifact names from url and path fields', () => {
  const names = referencedArtifactNames([
    'files:',
    '  - url: Jiran-0.25.0-arm64.zip',
    'path: "Jiran-0.25.0-arm64.zip"',
    "  - url: 'https://example.com/Jiran-0.25.0-arm64.dmg'"
  ].join('\n'));
  assert.deepEqual(names, [
    'Jiran-0.25.0-arm64.zip',
    'Jiran-0.25.0-arm64.dmg'
  ]);
});

test('fails when updater metadata references an asset that will not be uploaded', (t) => {
  const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-release-'));
  t.after(() => fs.rmSync(distDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(distDir, 'latest-mac.yml'), [
    'version: 0.25.0',
    'files:',
    '  - url: Jiran-0.25.0-arm64.zip',
    'path: Jiran-0.25.0-arm64.zip'
  ].join('\n'));

  assert.throws(
    () => verifyUpdaterArtifactNames(distDir),
    /latest-mac\.yml -> Jiran-0\.25\.0-arm64\.zip/
  );

  fs.writeFileSync(path.join(distDir, 'Jiran-0.25.0-arm64.zip'), 'artifact');
  assert.deepEqual(verifyUpdaterArtifactNames(distDir), {
    metadataFiles: ['latest-mac.yml']
  });
});

test('merges arm64 and x64 mac updater files into one architecture-aware feed', (t) => {
  const version = '0.33.0';
  const merged = mergeMacUpdaterMetadata(
    macUpdaterMetadata(version, 'arm64'),
    macUpdaterMetadata(version, 'x64')
  );
  assert.deepEqual(referencedArtifactNames(merged), [
    `Jiran-${version}-arm64.zip`,
    `Jiran-${version}-arm64.dmg`,
    `Jiran-${version}-x64.zip`,
    `Jiran-${version}-x64.dmg`
  ]);
  assert.match(merged, new RegExp(`^path: Jiran-${version}-arm64\\.zip$`, 'm'));
  assert.match(merged, new RegExp(`^minimumSystemVersion: ${MAC_APP_MIN_DARWIN_VERSION.replaceAll('.', '\\.')}$`, 'm'));
  assert.equal((merged.match(/^minimumSystemVersion:/gm) || []).length, 1);
  assert.match(merged, /arm64 release notes survive metadata processing/);
  assert.doesNotMatch(merged, /x64 release notes survive metadata processing/);

  const files = referencedArtifactNames(merged).map((fileName) => ({
    url: new URL(`https://release.invalid/${fileName}`),
    info: { url: fileName }
  }));
  assert.deepEqual(
    MacUpdater.filterFilesForArch(files, true).map((file) => path.basename(file.url.pathname)),
    [`Jiran-${version}-arm64.zip`, `Jiran-${version}-arm64.dmg`]
  );
  assert.deepEqual(
    MacUpdater.filterFilesForArch(files, false).map((file) => path.basename(file.url.pathname)),
    [`Jiran-${version}-x64.zip`, `Jiran-${version}-x64.dmg`]
  );

  const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-mac-release-'));
  t.after(() => fs.rmSync(distDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(distDir, 'latest-mac.yml'), merged);
  for (const fileName of referencedArtifactNames(merged)) {
    fs.writeFileSync(path.join(distDir, fileName), 'artifact');
  }
  assert.deepEqual(verifyUpdaterArtifactNames(distDir), {
    metadataFiles: ['latest-mac.yml']
  });
});

test('rejects mismatched or mislabelled mac updater metadata', () => {
  assert.throws(
    () => mergeMacUpdaterMetadata(
      macUpdaterMetadata('0.33.0', 'arm64'),
      macUpdaterMetadata('0.33.1', 'x64')
    ),
    /versions differ/
  );
  assert.throws(
    () => mergeMacUpdaterMetadata(
      macUpdaterMetadata('0.33.0', 'x64'),
      macUpdaterMetadata('0.33.0', 'arm64')
    ),
    /expected only arm64 artifacts/
  );
  assert.throws(
    () => mergeMacUpdaterMetadata(
      macUpdaterMetadata('0.33.0', 'arm64').replace(
        'files:',
        'minimumSystemVersion: 23.0.0\nfiles:'
      ),
      macUpdaterMetadata('0.33.0', 'x64')
    ),
    /does not match release policy/
  );
  assert.throws(
    () => mergeMacUpdaterMetadata(
      macUpdaterMetadata('0.33.0', 'arm64').replace(
        'files:',
        'minimumSystemVersion:\nfiles:'
      ),
      macUpdaterMetadata('0.33.0', 'x64')
    ),
    /empty top-level minimumSystemVersion/
  );
});

test('rejects stale or missing top-level mac updater paths', () => {
  const version = '0.33.0';
  const arm64Metadata = macUpdaterMetadata(version, 'arm64');
  const x64Metadata = macUpdaterMetadata(version, 'x64');

  assert.throws(
    () => mergeMacUpdaterMetadata(
      arm64Metadata.replace(
        `path: Jiran-${version}-arm64.zip`,
        `path: Jiran-${version}-x64.zip`
      ),
      x64Metadata
    ),
    /arm64 metadata path Jiran-0\.33\.0-x64\.zip does not reference an arm64 artifact/
  );
  assert.throws(
    () => mergeMacUpdaterMetadata(
      arm64Metadata.replace(
        `path: Jiran-${version}-arm64.zip`,
        `path: Other-Monitor-${version}-arm64.zip`
      ),
      x64Metadata
    ),
    /arm64 metadata path Other-Monitor-0\.33\.0-arm64\.zip is not present in its files list/
  );
  assert.throws(
    () => mergeMacUpdaterMetadata(
      arm64Metadata.replace(
        `path: Jiran-${version}-arm64.zip`,
        `path: Jiran-${version}-arm64.dmg`
      ),
      x64Metadata
    ),
    /arm64 metadata path Jiran-0\.33\.0-arm64\.dmg is not a zip artifact/
  );
  assert.throws(
    () => mergeMacUpdaterMetadata(
      arm64Metadata.replace(`path: Jiran-${version}-arm64.zip\n`, ''),
      x64Metadata
    ),
    /arm64 metadata must have exactly one top-level path/
  );
});

test('Windows release builds x64 and ARM64 installers and merges the updater feed', () => {
  assert.match(rootPackage.scripts['dist:win'], /--win --x64 --publish never$/);
  assert.match(rootPackage.scripts['dist:win:arm64'], /--win --arm64 --publish never$/);
  assert.match(rootPackage.scripts['dist:win:arm64:dir'], /--win dir --arm64 --publish never$/);
  assert.match(
    rootPackage.scripts['dist:win:arm64:prepackaged'],
    /--prepackaged dist\/win-arm64-unpacked --win nsis portable --arm64 --publish never$/
  );

  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'release.yml'), 'utf8');
  const { jobs } = yaml.load(workflow);
  const expectedMatrix = {
    windows: {
      os: 'windows-latest',
      target: 'win',
      arch: 'x64',
      dist_script: 'dist:win',
      dir_script: 'dist:win:dir',
      prepackaged_script: 'dist:win:prepackaged',
      unpacked_dir: 'dist/win-unpacked',
      artifact_name: 'jiran-windows'
    },
    'windows-arm64': {
      os: 'windows-11-arm',
      target: 'win',
      arch: 'arm64',
      dist_script: 'dist:win:arm64',
      dir_script: 'dist:win:arm64:dir',
      prepackaged_script: 'dist:win:arm64:prepackaged',
      unpacked_dir: 'dist/win-arm64-unpacked',
      artifact_name: 'jiran-windows-arm64'
    }
  };
  for (const [jobName, values] of Object.entries(expectedMatrix)) {
    const job = jobs[jobName];
    assert.ok(job, `missing ${jobName} job`);
    assert.deepEqual(job.needs, ['version']);
    assert.equal(job['runs-on'], '${{ matrix.os }}');
    assert.equal(job.strategy.matrix.include.length, 1);
    const matrix = job.strategy.matrix.include[0];
    for (const [key, value] of Object.entries(values)) {
      assert.equal(matrix[key], value, `${jobName}.${key}`);
    }
    assert.match(matrix.artifact_path, /dist\/\*\.exe/);
    assert.match(matrix.artifact_path, /dist\/latest\.yml/);
    assert.match(matrix.artifact_path, /dist\/\*\.blockmap/);
    assert.deepEqual(job.steps, jobs.windows.steps, 'both Windows jobs share *desktop_steps');
    assert.notEqual(job.permissions?.contents, 'write');
  }

  assert.equal(jobs['publish-windows'].env.PLATFORM, 'windows');
  assert.deepEqual(jobs['publish-windows'].needs, ['version', 'verify', 'windows']);
  assert.equal(jobs['publish-windows-arm64'].env.PLATFORM, 'windows-arm64');
  assert.deepEqual(jobs['publish-windows-arm64'].needs, ['version', 'verify', 'windows-arm64']);
  assert.equal(jobs['publish-windows'].permissions.contents, 'write');
  assert.equal(jobs['publish-windows-arm64'].permissions.contents, 'write');
  assert.ok(jobs.release.needs.includes('publish-windows'));
  assert.ok(jobs.release.needs.includes('publish-windows-arm64'));

  const releaseSteps = jobs.release.steps;
  const downloads = releaseSteps.filter((step) => step.uses?.startsWith('actions/download-artifact@'));
  assert.ok(downloads.some((step) => step.with?.name === 'jiran-windows' && step.with?.path === 'artifacts/jiran-windows'));
  assert.ok(downloads.some((step) => step.with?.name === 'jiran-windows-arm64' && step.with?.path === 'artifacts/jiran-windows-arm64'));

  const mergeWindows = releaseSteps.find((step) => step.name === 'Merge Windows updater metadata');
  assert.ok(mergeWindows, 'missing Merge Windows updater metadata step');
  assert.ok(mergeWindows.run.includes('find artifacts/jiran-windows artifacts/jiran-windows-arm64 -type f'));
  assert.ok(mergeWindows.run.includes("-name '*.exe' -o -name '*.blockmap'"));
  assert.ok(mergeWindows.run.includes('-exec cp {} artifacts/ \\;'));
  assert.match(
    mergeWindows.run,
    /node scripts\/merge-win-updater-metadata\.js \\\s+artifacts\/latest\.yml \\\s+artifacts\/jiran-windows\/latest\.yml \\\s+artifacts\/jiran-windows-arm64\/latest\.yml/
  );
  assert.match(mergeWindows.run, /node scripts\/verify-updater-artifact-names\.js artifacts --windows-multiarch/);

  const mergeMac = releaseSteps.find((step) => step.name === 'Merge macOS updater metadata');
  assert.ok(mergeMac, 'missing Merge macOS updater metadata step');
  assert.match(
    mergeMac.run,
    /node scripts\/merge-mac-updater-metadata\.js \\\s+artifacts\/latest-mac\.yml \\\s+artifacts\/jiran-mac-arm64\/latest-mac\.yml \\\s+artifacts\/jiran-mac-x64\/latest-mac\.yml/
  );
  assert.match(mergeMac.run, /node scripts\/verify-updater-artifact-names\.js artifacts(?! --windows-multiarch)/);

  assert.match(
    workflow,
    /name: Install Windows dependencies for the target CPU\s+if: matrix\.target == 'win'\s+run: npm ci --cpu="\$\{\{ matrix\.arch \}\}" --ignore-scripts/
  );
  assert.match(
    workflow,
    /name: Install macOS dependencies for the target CPU\s+if: matrix\.target == 'mac'\s+run: npm ci --cpu="\$\{\{ matrix\.arch \}\}" --ignore-scripts/
  );
});

test('classifies Windows NSIS installer names by architecture with legacy x64 fallback', () => {
  assert.equal(windowsInstallerArchitecture('Jiran-Setup-1.13.0-x64.exe'), 'x64');
  assert.equal(windowsInstallerArchitecture('Jiran-Setup-1.13.0-arm64.exe'), 'arm64');
  assert.equal(windowsInstallerArchitecture('Jiran-Setup-1.13.0-rc.1-arm64.exe'), 'arm64');
  assert.equal(windowsInstallerArchitecture('Jiran-Setup-1.12.0.exe'), 'x64');
  assert.equal(windowsInstallerArchitecture('Jiran-Setup-0.47.0-rev.40.exe'), 'x64');
  assert.equal(windowsInstallerArchitecture('Jiran-Setup-preview.exe'), null);
  assert.equal(windowsInstallerArchitecture('Jiran-Setup-1.13.0-ia32.exe'), null);
  assert.equal(windowsInstallerArchitecture('Jiran-Setup-1.13.0-arm.exe'), null);
  assert.equal(windowsInstallerArchitecture('Jiran-1.13.0-x64.exe'), null);
  assert.equal(windowsInstallerArchitecture('Jiran-Setup-1.13.0-x64.exe.blockmap'), null);
});

test('verifyWindowsUpdaterFeed accepts the merged feed and requires both architectures on demand', (t) => {
  const version = '1.13.0';
  const x64 = `Jiran-Setup-${version}-x64.exe`;
  const arm64 = `Jiran-Setup-${version}-arm64.exe`;
  const merged = mergeWinUpdaterMetadata(winUpdaterMetadata(version, 'x64'), winUpdaterMetadata(version, 'arm64'));
  const dir = windowsDist(t, {
    'latest.yml': merged,
    ...windowsInstallerFiles(version, [x64, arm64])
  });

  assert.deepEqual(verifyWindowsUpdaterFeed(dir), {
    primary: x64,
    primaryArch: 'x64',
    architectures: ['x64', 'arm64'],
    installers: [x64, arm64]
  });
  assert.deepEqual(verifyUpdaterArtifactNames(dir), { metadataFiles: ['latest.yml'] });
  assert.equal(verifyWindowsUpdaterFeed(dir, { requireArchitectures: ['x64', 'arm64'] }).primary, x64);

  const stdout = execFileSync(process.execPath, [VERIFY_SCRIPT, dir, '--windows-multiarch'], { encoding: 'utf8' });
  assert.match(stdout, /Verified updater artifact names in latest\.yml/);
  assert.match(stdout, /Verified latest\.yml Windows feed \(path: Jiran-Setup-1\.13\.0-x64\.exe, architectures: x64, arm64\)/);

  // The flag works before the positional dist argument too.
  const flagFirst = execFileSync(process.execPath, [VERIFY_SCRIPT, '--windows-multiarch', dir], { encoding: 'utf8' });
  assert.match(
    flagFirst,
    /Verified latest\.yml Windows feed \(path: Jiran-Setup-1\.13\.0-x64\.exe, architectures: x64, arm64\)/
  );
});

test('single-architecture Windows feeds stay valid for pre-merge build verification', (t) => {
  const version = '1.13.0';
  for (const arch of ['x64', 'arm64']) {
    const installer = `Jiran-Setup-${version}-${arch}.exe`;
    const dir = windowsDist(t, {
      'latest.yml': winUpdaterMetadata(version, arch),
      ...windowsInstallerFiles(version, [installer])
    });
    const result = verifyWindowsUpdaterFeed(dir);
    assert.equal(result.primary, installer);
    assert.equal(result.primaryArch, arch);
    assert.deepEqual(result.architectures, [arch]);
    const stdout = execFileSync(process.execPath, [VERIFY_SCRIPT, dir], { encoding: 'utf8' });
    assert.match(
      stdout,
      new RegExp(`Verified latest\\.yml Windows feed \\(path: Jiran-Setup-1\\.13\\.0-${arch}\\.exe, architectures: ${arch}\\)`)
    );
  }
});

test('legacy bare x64 Windows feeds pass single-arch checks but fail multi-arch verification', (t) => {
  const version = '1.12.0';
  const legacy = `Jiran-Setup-${version}.exe`;
  const legacyFeed = [
    `version: ${version}`,
    'files:',
    `  - url: ${legacy}`,
    '    sha512: legacy-hash',
    `path: ${legacy}`,
    'sha512: legacy-hash',
    ''
  ].join('\n');
  const dir = windowsDist(t, {
    'latest.yml': legacyFeed,
    ...windowsInstallerFiles(version, [legacy])
  });
  const result = verifyWindowsUpdaterFeed(dir);
  assert.equal(result.primaryArch, 'x64');
  assert.deepEqual(result.architectures, ['x64']);
  // Requiring only x64 still accepts the legacy bare name for old releases.
  assert.equal(verifyWindowsUpdaterFeed(dir, { requireArchitectures: ['x64'] }).primary, legacy);
  const ok = execFileSync(process.execPath, [VERIFY_SCRIPT, dir], { encoding: 'utf8' });
  assert.match(ok, /Verified latest\.yml Windows feed \(path: Jiran-Setup-1\.12\.0\.exe, architectures: x64\)/);

  const rejected = spawnSync(process.execPath, [VERIFY_SCRIPT, dir, '--windows-multiarch'], { encoding: 'utf8' });
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /missing the required Windows x64 installer \(Jiran-Setup-<version>-x64\.exe\)/);

  // A legacy x64 primary beside a real arm64 installer is still not a valid merged feed.
  const arm64 = `Jiran-Setup-${version}-arm64.exe`;
  const legacyPrimaryFeed = [
    `version: ${version}`,
    'files:',
    `  - url: ${legacy}`,
    '    sha512: legacy-hash',
    `  - url: ${arm64}`,
    '    sha512: arm64-setup-hash',
    `path: ${legacy}`,
    'sha512: legacy-hash',
    ''
  ].join('\n');
  const legacyPrimary = windowsDist(t, {
    'latest.yml': legacyPrimaryFeed,
    ...windowsInstallerFiles(version, [legacy, arm64])
  });
  assert.equal(verifyWindowsUpdaterFeed(legacyPrimary).primaryArch, 'x64');
  assert.throws(
    () => verifyWindowsUpdaterFeed(legacyPrimary, { requireArchitectures: ['x64', 'arm64'] }),
    /missing the required Windows x64 installer/
  );
  const legacyRejected = spawnSync(process.execPath, [VERIFY_SCRIPT, legacyPrimary, '--windows-multiarch'], { encoding: 'utf8' });
  assert.equal(legacyRejected.status, 1);
  assert.match(legacyRejected.stderr, /missing the required Windows x64 installer/);
});

test('--windows-multiarch rejects arm64-only and non-x64-primary Windows feeds', (t) => {
  const version = '1.13.0';
  const x64 = `Jiran-Setup-${version}-x64.exe`;
  const arm64 = `Jiran-Setup-${version}-arm64.exe`;

  const arm64Only = windowsDist(t, {
    'latest.yml': winUpdaterMetadata(version, 'arm64'),
    ...windowsInstallerFiles(version, [arm64])
  });
  assert.throws(
    () => verifyWindowsUpdaterFeed(arm64Only, { requireArchitectures: ['x64', 'arm64'] }),
    /missing the required Windows x64 installer/
  );
  const rejected = spawnSync(process.execPath, [VERIFY_SCRIPT, arm64Only, '--windows-multiarch'], { encoding: 'utf8' });
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /missing the required Windows x64 installer/);

  const x64Only = windowsDist(t, {
    'latest.yml': winUpdaterMetadata(version, 'x64'),
    ...windowsInstallerFiles(version, [x64])
  });
  assert.throws(
    () => verifyWindowsUpdaterFeed(x64Only, { requireArchitectures: ['x64', 'arm64'] }),
    /missing the required Windows arm64 installer/
  );

  const merged = mergeWinUpdaterMetadata(winUpdaterMetadata(version, 'x64'), winUpdaterMetadata(version, 'arm64'));
  const arm64PrimaryFeed = merged
    .replace(`path: ${x64}`, `path: ${arm64}`)
    .replace(/^sha512: x64-setup-hash$/m, 'sha512: arm64-setup-hash');
  const arm64Primary = windowsDist(t, {
    'latest.yml': arm64PrimaryFeed,
    ...windowsInstallerFiles(version, [x64, arm64])
  });
  assert.equal(verifyWindowsUpdaterFeed(arm64Primary).primaryArch, 'arm64');
  assert.throws(
    () => verifyWindowsUpdaterFeed(arm64Primary, { requireArchitectures: ['x64', 'arm64'] }),
    /is not the x64 installer; x64 must remain the primary fallback/
  );
  const armPrimaryRejected = spawnSync(process.execPath, [VERIFY_SCRIPT, arm64Primary, '--windows-multiarch'], { encoding: 'utf8' });
  assert.equal(armPrimaryRejected.status, 1);
  assert.match(armPrimaryRejected.stderr, /is not the x64 installer; x64 must remain the primary fallback/);
});

test('verifyWindowsUpdaterFeed rejects missing blockmaps, duplicate arch entries, and bad paths', (t) => {
  const version = '1.13.0';
  const x64 = `Jiran-Setup-${version}-x64.exe`;
  const arm64 = `Jiran-Setup-${version}-arm64.exe`;
  const merged = mergeWinUpdaterMetadata(winUpdaterMetadata(version, 'x64'), winUpdaterMetadata(version, 'arm64'));

  const missingBlockmap = windowsDist(t, {
    'latest.yml': merged,
    [x64]: 'installer',
    [`${x64}.blockmap`]: 'blockmap',
    [arm64]: 'installer'
  });
  assert.throws(
    () => verifyWindowsUpdaterFeed(missingBlockmap, { requireArchitectures: ['x64', 'arm64'] }),
    /latest\.yml references a missing blockmap: Jiran-Setup-1\.13\.0-arm64\.exe\.blockmap/
  );

  const otherX64 = `Jiran-Setup-${version}-other-x64.exe`;
  const missingFromFiles = windowsDist(t, {
    'latest.yml': winUpdaterMetadata(version, 'x64', otherX64).replace(`path: ${otherX64}`, `path: ${x64}`),
    ...windowsInstallerFiles(version, [x64, otherX64])
  });
  assert.throws(
    () => verifyWindowsUpdaterFeed(missingFromFiles),
    new RegExp(`latest\\.yml path ${x64.replaceAll('.', '\\.')} is not listed in its files list`)
  );

  const legacy = `Jiran-Setup-${version}.exe`;
  const duplicateFeed = [
    `version: ${version}`,
    'files:',
    `  - url: ${legacy}`,
    '    sha512: legacy-hash',
    `  - url: ${x64}`,
    '    sha512: x64-setup-hash',
    `path: ${x64}`,
    'sha512: x64-setup-hash',
    ''
  ].join('\n');
  const duplicateArch = windowsDist(t, {
    'latest.yml': duplicateFeed,
    ...windowsInstallerFiles(version, [legacy, x64])
  });
  assert.throws(() => verifyWindowsUpdaterFeed(duplicateArch), /latest\.yml lists duplicate x64 installers/);

  const portable = `Jiran-${version}-x64.exe`;
  const portableFeed = [
    `version: ${version}`,
    'files:',
    `  - url: ${x64}`,
    '    sha512: x64-setup-hash',
    `path: ${portable}`,
    'sha512: x64-setup-hash',
    ''
  ].join('\n');
  const portablePrimary = windowsDist(t, {
    'latest.yml': portableFeed,
    ...windowsInstallerFiles(version, [x64, portable])
  });
  assert.throws(
    () => verifyWindowsUpdaterFeed(portablePrimary),
    /Windows installs need path to be a Jiran-Setup NSIS installer/
  );

  const ia32 = `Jiran-Setup-${version}-ia32.exe`;
  const unsupportedFeed = [
    `version: ${version}`,
    'files:',
    `  - url: ${x64}`,
    '    sha512: x64-setup-hash',
    `  - url: ${ia32}`,
    '    sha512: ia32-hash',
    `path: ${x64}`,
    'sha512: x64-setup-hash',
    ''
  ].join('\n');
  const unsupportedLabel = windowsDist(t, {
    'latest.yml': unsupportedFeed,
    ...windowsInstallerFiles(version, [x64, ia32])
  });
  assert.throws(
    () => verifyWindowsUpdaterFeed(unsupportedLabel),
    /latest\.yml lists an unsupported Windows NSIS installer: Jiran-Setup-1\.13\.0-ia32\.exe/
  );

  const noFeed = windowsDist(t, { 'latest-mac.yml': 'version: 1.0.0\nfiles:\n  - url: Jiran-1.0.0-arm64.zip\npath: Jiran-1.0.0-arm64.zip\n' });
  assert.deepEqual(verifyWindowsUpdaterFeed(noFeed), { skipped: true });
});

test('macOS release uses the matrix CPU for installation and checks the packaged app', () => {
  const workflow = fs.readFileSync(path.resolve(__dirname, '../../.github/workflows/release.yml'), 'utf8');
  assert.ok(workflow.includes('npm ci --cpu="${{ matrix.arch }}" --ignore-scripts'));
  assert.ok(workflow.includes('bash scripts/verify-macos-arch.sh "$app_path" "${{ matrix.arch }}"'));
});

test('Intel package check rejects missing and mislabeled ARM binaries', {
  skip: process.platform !== 'darwin'
}, t => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-arch-'));
  t.after(() => fs.rmSync(app, { recursive: true, force: true }));
  const check = () => execFileSync('bash', [
    path.resolve(__dirname, '../../scripts/verify-macos-arch.sh'), app, 'x64'
  ], { stdio: 'pipe' });
  const binary = arch => {
    const file = path.join(app, arch);
    execFileSync('xcrun', ['clang', '-arch', arch, '-x', 'c', '-c', '-', '-o', file], { input: 'int example;' });
    return file;
  };
  const intel = binary('x86_64');
  const arm = binary('arm64');
  const modules = 'Resources/app.asar.unpacked/node_modules';
  const paths = [
    'MacOS/Jiran', 'Frameworks/JiranMenu.dylib', 'Frameworks/JiranOverview.dylib',
    modules + '/@koromix/koffi-darwin-x64/darwin_x64/koffi.node',
    modules + '/@tokscale/cli-darwin-x64/bin/tokscale'
  ].map(file => path.join(app, 'Contents', file));
  for (const file of paths) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(intel, file);
  }
  check();
  for (const file of paths) {
    fs.copyFileSync(arm, file);
    assert.throws(check, file);
    fs.unlinkSync(file);
    assert.throws(check, file);
    fs.copyFileSync(intel, file);
  }
});
