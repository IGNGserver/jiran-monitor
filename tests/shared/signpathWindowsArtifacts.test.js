'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const zlib = require('node:zlib');

const {
  normalizeWindowsArch,
  renderArtifactName,
  parseCliArguments,
  windowsApplicationProductVersion,
  expectedWindowsApplication,
  expectedWindowsArtifacts,
  windowsAppUpdateConfig,
  writeWindowsAppUpdateConfig,
  prepareUnsignedWindowsApplication,
  prepareUnsignedWindowsArtifacts,
  patchLatestYamlForSignedFile,
  applySignedWindowsApplication,
  applySignedWindowsArtifacts
} = require('../../scripts/signpath-windows-artifacts');

const VERSION = '0.30.0-rev.1';
const APPLICATION = 'Jiran.exe';
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT_PATH = path.join(PROJECT_ROOT, 'scripts', 'signpath-windows-artifacts.js');

function artifactsFor(arch) {
  return {
    installer: `Jiran-Setup-${VERSION}-${arch}.exe`,
    portable: `Jiran-${VERSION}-${arch}.exe`
  };
}

const X64 = artifactsFor('x64');
const ARM64 = artifactsFor('arm64');
const INSTALLER = X64.installer;
const PORTABLE = X64.portable;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sortedArtifactList(names) {
  return [names.installer, names.portable].sort().join(', ');
}

function sortedSigningPaths(names) {
  return [
    path.posix.join('installer', names.installer),
    path.posix.join('portable', names.portable)
  ]
    .sort()
    .join(', ');
}

function sampleYaml(installer) {
  return [
    `version: ${VERSION}`,
    'files:',
    `  - url: ${installer}`,
    '    sha512: unsigned-hash==',
    '    size: 111111',
    '    blockMapSize: 2222',
    `path: ${installer}`,
    'sha512: unsigned-hash==',
    "releaseDate: '2026-07-18T00:00:00.000Z'",
    ''
  ].join('\n');
}

const SAMPLE_YAML = sampleYaml(INSTALLER);
const SAMPLE_YAML_ARM64 = sampleYaml(ARM64.installer);

function openingTagAttributes(xml, tagName) {
  const tags = [];
  const tagPattern = new RegExp(`<${tagName}\\b([^>]*)>`, 'g');
  for (const tagMatch of xml.matchAll(tagPattern)) {
    const attributes = {};
    for (const attributeMatch of tagMatch[1].matchAll(/([\w-]+)="([^"]*)"/g)) {
      attributes[attributeMatch[1]] = attributeMatch[2];
    }
    tags.push(attributes);
  }
  return tags;
}

function flattenLineContinuations(workflow) {
  return workflow.replace(/[ \t]*\\\r?\n[ \t]*/g, ' ');
}

function signpathSubmitParameters(workflow, slug) {
  const slugIndex = workflow.indexOf(`artifact-configuration-slug: ${slug}`);
  assert.ok(slugIndex >= 0, `release workflow is missing the SignPath ${slug} submit step`);
  const block = workflow
    .slice(slugIndex)
    .match(/([ \t]*)parameters: \|\r?\n((?:\1[ \t]+[^\r\n]*\r?\n)+)/);
  assert.ok(block, `release workflow is missing the SignPath ${slug} parameters block`);
  return block[2]
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

test('normalizes supported Windows release architectures and aliases', () => {
  for (const arch of ['x64', 'X64', 'win-x64', 'WIN-X64', 'Win-x64']) {
    assert.equal(normalizeWindowsArch(arch), 'x64');
  }
  for (const arch of ['arm64', 'ARM64', 'win-arm64', 'WIN-ARM64', 'Win-Arm64']) {
    assert.equal(normalizeWindowsArch(arch), 'arm64');
  }
  assert.equal(normalizeWindowsArch(), 'x64');
  for (const arch of ['ia32', 'win32', 'linux-x64', 'arm', '', '   ', null, 64, {}]) {
    assert.throws(
      () => normalizeWindowsArch(arch),
      /Unsupported Windows architecture for signing: .*; expected x64, arm64, win-x64, or win-arm64/
    );
  }
});

test('renders the public artifact template with the canonical architecture', () => {
  assert.equal(
    renderArtifactName('Jiran-Setup-${version}-${arch}.${ext}', VERSION),
    `Jiran-Setup-${VERSION}-x64.exe`
  );
  assert.equal(
    renderArtifactName('Jiran-Setup-${version}-${arch}.${ext}', VERSION, 'win-arm64'),
    `Jiran-Setup-${VERSION}-arm64.exe`
  );
  assert.equal(
    renderArtifactName('Jiran-${version}-${arch}.${ext}', VERSION, 'ARM64'),
    `Jiran-${VERSION}-arm64.exe`
  );
  // Templates that do not use ${arch} keep rendering their previous names.
  assert.equal(
    renderArtifactName('Jiran-Setup-${version}.${ext}', VERSION, 'arm64'),
    `Jiran-Setup-${VERSION}.exe`
  );
  assert.throws(
    () => renderArtifactName('Jiran-${version}-${platform}.${ext}', VERSION),
    /Unsupported Windows artifactName template/
  );
  assert.throws(
    () => renderArtifactName('Jiran-${version}-${arch}.${ext}', VERSION, 'ia32'),
    /Unsupported Windows architecture for signing/
  );
});

test('SignPath configurations restrict every signed PE to the release product metadata', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
  const artifactXml = fs.readFileSync(
    path.join(PROJECT_ROOT, '.github', 'signpath', 'artifact-configuration.xml'),
    'utf8'
  );
  const applicationXml = fs.readFileSync(
    path.join(PROJECT_ROOT, '.github', 'signpath', 'application-artifact-configuration.xml'),
    'utf8'
  );

  assert.deepEqual(openingTagAttributes(artifactXml, 'parameter'), [
    { name: 'version', required: 'true' },
    { name: 'arch', required: 'true' }
  ]);
  assert.deepEqual(openingTagAttributes(artifactXml, 'pe-file'), [
    {
      path: 'installer/Jiran-Setup-${version}-${arch}.exe',
      'product-name': pkg.productName,
      'product-version': '${version}'
    },
    {
      path: 'portable/Jiran-${version}-${arch}.exe',
      'product-name': pkg.productName,
      'product-version': '${version}'
    }
  ]);
  // The branded application executable is arch-independent: both unpacked app
  // directories carry application/Jiran.exe with the same product metadata.
  assert.deepEqual(openingTagAttributes(applicationXml, 'parameter'), [
    { name: 'version', required: 'true' }
  ]);
  assert.deepEqual(openingTagAttributes(applicationXml, 'pe-file'), [
    {
      path: `application/${pkg.productName}.exe`,
      'product-name': pkg.productName,
      'product-version': '${version}'
    }
  ]);
  assert.equal(pkg.build.win.verifyUpdateCodeSignature, true);
  assert.equal(pkg.build.win.signtoolOptions.publisherName, 'SignPath Foundation');
});

test('release workflow signs the application before packaging and signs public artifacts last', () => {
  const workflow = fs.readFileSync(
    path.join(PROJECT_ROOT, '.github', 'workflows', 'release.yml'),
    'utf8'
  );
  const flattened = flattenLineContinuations(workflow);

  for (const snippet of [
    'node scripts/signpath-windows-artifacts.js write-update-config ${{ matrix.unpacked_dir }}',
    'node scripts/signpath-windows-artifacts.js prepare-application ${{ matrix.unpacked_dir }} "$RUNNER_TEMP/signpath-application-input" >> "$GITHUB_OUTPUT"',
    'node scripts/signpath-windows-artifacts.js apply-application ${{ matrix.unpacked_dir }} dist/signpath-application-output',
    'node scripts/signpath-windows-artifacts.js prepare-artifacts dist "$RUNNER_TEMP/signpath-artifact-input" --arch "${{ matrix.arch }}" >> "$GITHUB_OUTPUT"',
    'node scripts/signpath-windows-artifacts.js apply-artifacts dist dist/signpath-artifact-output --arch "${{ matrix.arch }}"'
  ]) {
    assert.ok(flattened.includes(snippet), `release workflow must run: ${snippet}`);
  }

  assert.deepEqual(signpathSubmitParameters(workflow, 'application'), [
    'version: ${{ toJSON(steps.prepare-unsigned-win-app.outputs.product_version) }}'
  ]);
  assert.deepEqual(signpathSubmitParameters(workflow, 'initial'), [
    'version: ${{ toJSON(steps.prepare-unsigned-win.outputs.version) }}',
    'arch: ${{ toJSON(matrix.arch) }}'
  ]);

  const unpacked = workflow.indexOf('npm run ${{ matrix.dir_script }}');
  const writeConfig = workflow.indexOf(
    'node scripts/signpath-windows-artifacts.js write-update-config ${{ matrix.unpacked_dir }}'
  );
  const prepareApplication = workflow.indexOf(
    'node scripts/signpath-windows-artifacts.js prepare-application'
  );
  const signApplication = workflow.indexOf('artifact-configuration-slug: application');
  const applyApplication = workflow.indexOf(
    'node scripts/signpath-windows-artifacts.js apply-application'
  );
  const prepackaged = workflow.indexOf('npm run ${{ matrix.prepackaged_script }}');
  const prepareArtifacts = workflow.indexOf(
    'node scripts/signpath-windows-artifacts.js prepare-artifacts'
  );
  const signArtifacts = workflow.indexOf('artifact-configuration-slug: initial');
  const applyArtifacts = workflow.indexOf('node scripts/signpath-windows-artifacts.js apply-artifacts');

  for (const [label, index] of Object.entries({
    unpacked,
    writeConfig,
    prepareApplication,
    signApplication,
    applyApplication,
    prepackaged,
    prepareArtifacts,
    signArtifacts,
    applyArtifacts
  })) {
    assert.ok(index >= 0, `release workflow is missing the ${label} step`);
  }
  assert.ok(unpacked < writeConfig, 'unpacked build must precede the updater config');
  assert.ok(writeConfig < prepareApplication, 'updater config must precede application signing input');
  assert.ok(prepareApplication < signApplication, 'application signing input must precede SignPath submit');
  assert.ok(signApplication < applyApplication, 'application SignPath submit must precede applying signed exe');
  assert.ok(applyApplication < prepackaged, 'signed application must be applied before packaging');
  assert.ok(prepackaged < prepareArtifacts, 'packaged artifacts must precede artifact signing input');
  assert.ok(prepareArtifacts < signArtifacts, 'artifact signing input must precede SignPath submit');
  assert.ok(signArtifacts < applyArtifacts, 'artifact SignPath submit must precede applying signed installers');
  assert.match(workflow, /path: \$\{\{ runner\.temp \}\}\/signpath-application-input\s/);
});

function makeFixture(t, { arch = 'x64' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-signpath-'));
  const distDir = path.join(root, 'dist');
  const inputDir = path.join(root, 'input');
  const signedDir = path.join(root, 'signed');
  const appDirName = arch === 'x64' ? 'win-unpacked' : 'win-arm64-unpacked';
  const appDir = path.join(distDir, appDirName);
  const packageJsonPath = path.join(root, 'package.json');
  fs.mkdirSync(appDir, { recursive: true });
  fs.writeFileSync(
    packageJsonPath,
    JSON.stringify({
      name: 'jiran',
      version: VERSION,
      productName: 'Jiran',
      build: {
        win: {
          verifyUpdateCodeSignature: true,
          signtoolOptions: { publisherName: 'SignPath Foundation' }
        },
        nsis: { artifactName: 'Jiran-Setup-${version}-${arch}.${ext}' },
        portable: { artifactName: 'Jiran-${version}-${arch}.${ext}' },
        publish: [{ provider: 'github', owner: 'Javis603', repo: 'jiran' }]
      }
    })
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, arch, distDir, inputDir, signedDir, appDir, packageJsonPath };
}

function writeUnsignedApplication(fixture) {
  fs.writeFileSync(path.join(fixture.appDir, APPLICATION), 'unsigned-application');
}

function writeSignedApplication(fixture) {
  fs.mkdirSync(path.join(fixture.signedDir, 'application'), { recursive: true });
  fs.writeFileSync(
    path.join(fixture.signedDir, 'application', APPLICATION),
    'signed-application-bytes'
  );
}

function writeUnsignedArtifacts(fixture) {
  const { installer, portable } = artifactsFor(fixture.arch);
  fs.writeFileSync(path.join(fixture.distDir, installer), 'unsigned-installer');
  fs.writeFileSync(path.join(fixture.distDir, portable), 'unsigned-portable');
  fs.writeFileSync(path.join(fixture.distDir, `${installer}.blockmap`), 'stale-blockmap');
  fs.writeFileSync(path.join(fixture.distDir, 'latest.yml'), sampleYaml(installer));
}

function writeSignedArtifacts(fixture, arch = fixture.arch) {
  const { installer, portable } = artifactsFor(arch);
  fs.mkdirSync(path.join(fixture.signedDir, 'installer'), { recursive: true });
  fs.mkdirSync(path.join(fixture.signedDir, 'portable'), { recursive: true });
  fs.writeFileSync(path.join(fixture.signedDir, 'installer', installer), 'signed-installer-bytes');
  fs.writeFileSync(path.join(fixture.signedDir, 'portable', portable), 'signed-portable-bytes');
}

function runCli(fixture, args) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    cwd: fixture.root,
    encoding: 'utf8'
  });
}

test('expectedWindowsArtifacts resolves arch-parameterized installer and portable names', (t) => {
  const fixture = makeFixture(t);
  for (const arch of ['x64', 'X64', 'win-x64', 'WIN-X64']) {
    assert.deepEqual(expectedWindowsArtifacts(fixture.packageJsonPath, arch), {
      version: VERSION,
      installer: X64.installer,
      portable: X64.portable
    });
  }
  for (const arch of ['arm64', 'ARM64', 'win-arm64', 'WIN-ARM64']) {
    assert.deepEqual(expectedWindowsArtifacts(fixture.packageJsonPath, arch), {
      version: VERSION,
      installer: ARM64.installer,
      portable: ARM64.portable
    });
  }
});

test('expectedWindowsArtifacts defaults to x64 and rejects unsupported architectures', (t) => {
  const fixture = makeFixture(t);
  assert.deepEqual(expectedWindowsArtifacts(fixture.packageJsonPath), {
    version: VERSION,
    installer: X64.installer,
    portable: X64.portable
  });
  for (const arch of ['ia32', 'win32', 'linux-x64', '', {}, null]) {
    assert.throws(
      () => expectedWindowsArtifacts(fixture.packageJsonPath, arch),
      /Unsupported Windows architecture for signing/
    );
  }
});

test('expectedWindowsApplication resolves the branded executable from package.json', (t) => {
  const fixture = makeFixture(t);
  assert.deepEqual(expectedWindowsApplication(fixture.packageJsonPath, {}), {
    version: VERSION,
    productVersion: '0.30.0.1',
    productName: 'Jiran',
    application: APPLICATION
  });
});

test('windows application ProductVersion mirrors electron-builder four-part metadata', () => {
  const pkg = { version: VERSION, build: {} };
  assert.equal(windowsApplicationProductVersion(pkg, {}), '0.30.0.1');
  assert.equal(windowsApplicationProductVersion(pkg, { BUILD_NUMBER: '42' }), '0.30.0.42');
  assert.equal(
    windowsApplicationProductVersion({ ...pkg, build: { buildNumber: '7' } }, { BUILD_NUMBER: '42' }),
    '0.30.0.7'
  );
  assert.equal(
    windowsApplicationProductVersion({ ...pkg, shortVersionWindows: '3.2.1.9' }, {}),
    '3.2.1.9'
  );
});

test('a plain SemVer release still yields a four-part Windows version', () => {
  // AGENTS.md documents the -rev.N suffix as optional, and npm run
  // verify:release-version accepts a bare version, so 0.46.0 is a legal release.
  // The fourth field used to be the revision, which is null for a bare version,
  // and that null tripped the safe-integer guard — failing the Windows build for
  // the 0.46.0 release while every other platform succeeded.
  assert.equal(windowsApplicationProductVersion({ version: '0.46.0' }, {}), '0.46.0.0');
  // An explicit build number still wins, and shortVersionWindows still overrides.
  assert.equal(windowsApplicationProductVersion({ version: '0.46.0', build: { buildNumber: 5 } }, {}), '0.46.0.5');
  assert.equal(
    windowsApplicationProductVersion({ version: '0.46.0', shortVersionWindows: '0.46.0.9' }, {}),
    '0.46.0.9'
  );
  assert.throws(() => windowsApplicationProductVersion({ version: 'nonsense' }, {}), /Unsupported package version/);
});

test('writes the updater config skipped by electron-builder prepackaged mode', (t) => {
  const fixture = makeFixture(t);
  writeUnsignedApplication(fixture);
  const expected = [
    'owner: "Javis603"',
    'repo: "jiran"',
    'provider: "github"',
    'updaterCacheDirName: "jiran-updater"',
    'publisherName:',
    '  - "SignPath Foundation"',
    ''
  ].join('\n');

  assert.equal(windowsAppUpdateConfig(fixture.packageJsonPath), expected);
  const result = writeWindowsAppUpdateConfig(fixture);
  assert.equal(fs.readFileSync(result.updateConfigPath, 'utf8'), expected);
});

test('refuses to write an updater config without publisher verification', (t) => {
  const fixture = makeFixture(t);
  const pkg = JSON.parse(fs.readFileSync(fixture.packageJsonPath, 'utf8'));
  pkg.build.win.verifyUpdateCodeSignature = false;
  fs.writeFileSync(fixture.packageJsonPath, JSON.stringify(pkg));

  assert.throws(
    () => windowsAppUpdateConfig(fixture.packageJsonPath),
    /must explicitly verify the expected code-signing publisher/
  );
});

test('refuses updater publish configurations with multiple providers', (t) => {
  const fixture = makeFixture(t);
  const pkg = JSON.parse(fs.readFileSync(fixture.packageJsonPath, 'utf8'));
  pkg.build.publish.push({ provider: 'generic', url: 'https://example.test/updates' });
  fs.writeFileSync(fixture.packageJsonPath, JSON.stringify(pkg));

  assert.throws(
    () => windowsAppUpdateConfig(fixture.packageJsonPath),
    /require exactly one publish provider/
  );
});

test('refuses updater publish fields the prepackaged writer does not preserve', (t) => {
  const fixture = makeFixture(t);
  const pkg = JSON.parse(fs.readFileSync(fixture.packageJsonPath, 'utf8'));
  pkg.build.publish[0].channel = 'beta';
  fs.writeFileSync(fixture.packageJsonPath, JSON.stringify(pkg));

  assert.throws(
    () => windowsAppUpdateConfig(fixture.packageJsonPath),
    /support exactly the GitHub publish fields owner, provider, repo/
  );
});

test('refuses a platform publish override the prepackaged writer would ignore', (t) => {
  const fixture = makeFixture(t);
  const pkg = JSON.parse(fs.readFileSync(fixture.packageJsonPath, 'utf8'));
  pkg.build.win.publish = [{ provider: 'generic', url: 'https://example.test/updates' }];
  fs.writeFileSync(fixture.packageJsonPath, JSON.stringify(pkg));

  assert.throws(
    () => windowsAppUpdateConfig(fixture.packageJsonPath),
    /do not support a build\.win\.publish override/
  );
});

test('accepts project revision versions for the prepackaged updater config', (t) => {
  const fixture = makeFixture(t);
  const pkg = JSON.parse(fs.readFileSync(fixture.packageJsonPath, 'utf8'));
  pkg.version = '0.31.0-rev.2';
  fs.writeFileSync(fixture.packageJsonPath, JSON.stringify(pkg));

  assert.match(windowsAppUpdateConfig(fixture.packageJsonPath), /provider: "github"/);
});

test('expectedWindowsArtifacts rejects unsafe output names and output-parameter versions', (t) => {
  const fixture = makeFixture(t);
  const pkg = JSON.parse(fs.readFileSync(fixture.packageJsonPath, 'utf8'));
  pkg.version = '0.30.0\nportable=malicious.exe';
  fs.writeFileSync(fixture.packageJsonPath, JSON.stringify(pkg));
  assert.throws(() => expectedWindowsArtifacts(fixture.packageJsonPath), /Unsupported package version/);

  pkg.version = VERSION;
  pkg.build.portable.artifactName = '..\\Jiran-${version}.${ext}';
  fs.writeFileSync(fixture.packageJsonPath, JSON.stringify(pkg));
  assert.throws(() => expectedWindowsArtifacts(fixture.packageJsonPath), /Unsupported Windows artifactName/);
});

test('expectedWindowsApplication rejects an unsafe product name', (t) => {
  const fixture = makeFixture(t);
  const pkg = JSON.parse(fs.readFileSync(fixture.packageJsonPath, 'utf8'));
  pkg.productName = '..\\Jiran';
  fs.writeFileSync(fixture.packageJsonPath, JSON.stringify(pkg));
  assert.throws(() => expectedWindowsApplication(fixture.packageJsonPath), /Unsupported productName/);
});

test('prepareUnsignedWindowsApplication creates an exact application signing input', (t) => {
  const fixture = makeFixture(t);
  writeUnsignedApplication(fixture);
  fs.mkdirSync(fixture.inputDir);
  fs.writeFileSync(path.join(fixture.inputDir, 'stale.exe'), 'stale');

  const result = prepareUnsignedWindowsApplication(fixture);

  assert.equal(result.relativePath, `application/${APPLICATION}`);
  assert.deepEqual(fs.readdirSync(fixture.inputDir), ['application']);
  assert.equal(
    fs.readFileSync(path.join(fixture.inputDir, 'application', APPLICATION), 'utf8'),
    'unsigned-application'
  );
});

test('prepareUnsignedWindowsApplication fails when the branded executable is absent', (t) => {
  const fixture = makeFixture(t);
  assert.throws(
    () => prepareUnsignedWindowsApplication(fixture),
    /Expected unpacked application executable is missing/
  );
});

test('applySignedWindowsApplication replaces only the branded executable', (t) => {
  const fixture = makeFixture(t);
  writeUnsignedApplication(fixture);
  writeSignedApplication(fixture);

  applySignedWindowsApplication(fixture);

  assert.equal(
    fs.readFileSync(path.join(fixture.appDir, APPLICATION), 'utf8'),
    'signed-application-bytes'
  );
});

test('applySignedWindowsApplication rejects missing or extra signed executables', (t) => {
  const fixture = makeFixture(t);
  writeUnsignedApplication(fixture);
  writeSignedApplication(fixture);
  fs.writeFileSync(path.join(fixture.signedDir, 'unexpected.exe'), 'unexpected');

  assert.throws(() => applySignedWindowsApplication(fixture), /must contain exactly/);
  assert.equal(
    fs.readFileSync(path.join(fixture.appDir, APPLICATION), 'utf8'),
    'unsigned-application'
  );
});

test('prepareUnsignedWindowsArtifacts defaults to x64 and creates a strict two-directory signing input', (t) => {
  const fixture = makeFixture(t);
  writeUnsignedArtifacts(fixture);
  fs.mkdirSync(fixture.inputDir);
  fs.writeFileSync(path.join(fixture.inputDir, 'stale.exe'), 'stale');

  const { arch: _arch, ...options } = fixture;
  const result = prepareUnsignedWindowsArtifacts(options);

  assert.equal(result.installer, X64.installer);
  assert.equal(result.portable, X64.portable);
  assert.equal(result.relativePaths.installer, `installer/${X64.installer}`);
  assert.equal(result.relativePaths.portable, `portable/${X64.portable}`);
  assert.deepEqual(fs.readdirSync(fixture.inputDir).sort(), ['installer', 'portable']);
  assert.equal(
    fs.readFileSync(path.join(fixture.inputDir, 'installer', X64.installer), 'utf8'),
    'unsigned-installer'
  );
  assert.equal(
    fs.readFileSync(path.join(fixture.inputDir, 'portable', X64.portable), 'utf8'),
    'unsigned-portable'
  );
});

test('prepareUnsignedWindowsArtifacts creates an arm64 signing input from arm64 dist artifacts', (t) => {
  const fixture = makeFixture(t, { arch: 'arm64' });
  writeUnsignedArtifacts(fixture);

  const result = prepareUnsignedWindowsArtifacts(fixture);

  assert.equal(result.installer, ARM64.installer);
  assert.equal(result.portable, ARM64.portable);
  assert.equal(result.relativePaths.installer, `installer/${ARM64.installer}`);
  assert.equal(result.relativePaths.portable, `portable/${ARM64.portable}`);
  assert.deepEqual(fs.readdirSync(fixture.inputDir).sort(), ['installer', 'portable']);
  assert.equal(
    fs.readFileSync(path.join(fixture.inputDir, 'installer', ARM64.installer), 'utf8'),
    'unsigned-installer'
  );
  assert.equal(
    fs.readFileSync(path.join(fixture.inputDir, 'portable', ARM64.portable), 'utf8'),
    'unsigned-portable'
  );
});

test('prepareUnsignedWindowsArtifacts rejects dist artifacts for the wrong architecture', (t) => {
  const fixture = makeFixture(t);
  writeUnsignedArtifacts(fixture);

  assert.throws(
    () => prepareUnsignedWindowsArtifacts({ ...fixture, arch: 'arm64' }),
    new RegExp(
      `Top-level Windows artifacts must be exactly ${escapeRegExp(sortedArtifactList(ARM64))}; ` +
        `found ${escapeRegExp(sortedArtifactList(X64))}`
    )
  );

  // Once both architectures sit in dist, neither arch-specific invocation can
  // pass the exact top-level executable check.
  fs.writeFileSync(path.join(fixture.distDir, ARM64.installer), 'unsigned-arm64-installer');
  fs.writeFileSync(path.join(fixture.distDir, ARM64.portable), 'unsigned-arm64-portable');
  assert.throws(
    () => prepareUnsignedWindowsArtifacts(fixture),
    /Top-level Windows artifacts must be exactly/
  );
  assert.throws(
    () => prepareUnsignedWindowsArtifacts({ ...fixture, arch: 'arm64' }),
    /Top-level Windows artifacts must be exactly/
  );
});

test('prepareUnsignedWindowsArtifacts fails when an expected build is absent', (t) => {
  const fixture = makeFixture(t);
  fs.writeFileSync(path.join(fixture.distDir, INSTALLER), 'unsigned-installer');

  assert.throws(() => prepareUnsignedWindowsArtifacts(fixture), /Top-level Windows artifacts must be exactly/);
});

test('prepareUnsignedWindowsArtifacts rejects an extra top-level executable that final upload would publish', (t) => {
  const fixture = makeFixture(t);
  writeUnsignedArtifacts(fixture);
  fs.writeFileSync(path.join(fixture.distDir, 'unexpected-helper.exe'), 'unsigned-extra');

  assert.throws(() => prepareUnsignedWindowsArtifacts(fixture), /unexpected-helper\.exe/);
});

test('patchLatestYamlForSignedFile updates sha512/size and removes stale blockMapSize', () => {
  const { text, matched, complete } = patchLatestYamlForSignedFile(SAMPLE_YAML, {
    fileName: INSTALLER,
    sha512: 'signed-hash==',
    size: 222222
  });

  assert.equal(matched, true);
  assert.equal(complete, true);
  assert.match(text, new RegExp(`- url: ${escapeRegExp(INSTALLER)}`));
  assert.match(text, new RegExp(`path: ${escapeRegExp(INSTALLER)}`));
  assert.match(text, /sha512: signed-hash==/);
  assert.match(text, /size: 222222/);
  assert.doesNotMatch(text, /blockMapSize/);
  assert.equal((text.match(/signed-hash==/g) || []).length, 2);
});

test('patchLatestYamlForSignedFile patches the arm64 installer entry of an arm64 feed', () => {
  const { text, matched, complete } = patchLatestYamlForSignedFile(SAMPLE_YAML_ARM64, {
    fileName: ARM64.installer,
    sha512: 'signed-arm64-hash==',
    size: 333333
  });

  assert.equal(matched, true);
  assert.equal(complete, true);
  assert.match(text, new RegExp(`- url: ${escapeRegExp(ARM64.installer)}`));
  assert.match(text, new RegExp(`path: ${escapeRegExp(ARM64.installer)}`));
  assert.match(text, /sha512: signed-arm64-hash==/);
  assert.match(text, /size: 333333/);
  assert.doesNotMatch(text, /blockMapSize/);
  assert.equal((text.match(/signed-arm64-hash==/g) || []).length, 2);
  assert.doesNotMatch(text, /-x64\.exe/);
});

test('patchLatestYamlForSignedFile leaves unrelated updater metadata unchanged', () => {
  const { text, matched, complete } = patchLatestYamlForSignedFile(SAMPLE_YAML, {
    fileName: PORTABLE,
    sha512: 'signed-hash==',
    size: 222222
  });
  assert.equal(matched, false);
  assert.equal(complete, false);
  assert.equal(text, SAMPLE_YAML);

  const arm64Mismatch = patchLatestYamlForSignedFile(SAMPLE_YAML_ARM64, {
    fileName: INSTALLER,
    sha512: 'signed-hash==',
    size: 222222
  });
  assert.equal(arm64Mismatch.matched, false);
  assert.equal(arm64Mismatch.complete, false);
  assert.equal(arm64Mismatch.text, SAMPLE_YAML_ARM64);
});

test('patchLatestYamlForSignedFile reports an incomplete matching entry instead of silently shipping it', () => {
  const malformed = SAMPLE_YAML.replace('    size: 111111\n', '');
  const { matched, complete } = patchLatestYamlForSignedFile(malformed, {
    fileName: INSTALLER,
    sha512: 'signed-hash==',
    size: 222222
  });
  assert.equal(matched, true);
  assert.equal(complete, false);
});

test('applySignedWindowsArtifacts replaces both x64 exes and repairs installer update metadata', async (t) => {
  const fixture = makeFixture(t);
  writeUnsignedArtifacts(fixture);
  writeSignedArtifacts(fixture);

  const result = await applySignedWindowsArtifacts(fixture);

  assert.equal(result.installer, X64.installer);
  assert.equal(result.portable, X64.portable);
  assert.equal(fs.readFileSync(path.join(fixture.distDir, X64.installer), 'utf8'), 'signed-installer-bytes');
  assert.equal(fs.readFileSync(path.join(fixture.distDir, X64.portable), 'utf8'), 'signed-portable-bytes');
  assert.equal(result.size, Buffer.byteLength('signed-installer-bytes'));
  assert.deepEqual(result.patchedYmlFiles, ['latest.yml']);

  const blockmap = JSON.parse(
    zlib.gunzipSync(fs.readFileSync(path.join(fixture.distDir, `${X64.installer}.blockmap`))).toString()
  );
  assert.equal(blockmap.version, '2');
  assert.equal(blockmap.files[0].name, 'file');

  const patchedYaml = fs.readFileSync(path.join(fixture.distDir, 'latest.yml'), 'utf8');
  assert.match(patchedYaml, new RegExp(`sha512: ${escapeRegExp(result.sha512)}`));
  assert.match(patchedYaml, new RegExp(`size: ${result.size}`));
  assert.doesNotMatch(patchedYaml, /blockMapSize/);
  assert.doesNotMatch(patchedYaml, new RegExp(escapeRegExp(X64.portable)));
});

test('applySignedWindowsArtifacts replaces both arm64 exes and repairs arm64 installer update metadata', async (t) => {
  const fixture = makeFixture(t, { arch: 'arm64' });
  writeUnsignedArtifacts(fixture);
  writeSignedArtifacts(fixture);

  const result = await applySignedWindowsArtifacts(fixture);

  assert.equal(result.installer, ARM64.installer);
  assert.equal(result.portable, ARM64.portable);
  assert.equal(fs.readFileSync(path.join(fixture.distDir, ARM64.installer), 'utf8'), 'signed-installer-bytes');
  assert.equal(fs.readFileSync(path.join(fixture.distDir, ARM64.portable), 'utf8'), 'signed-portable-bytes');
  assert.equal(result.size, Buffer.byteLength('signed-installer-bytes'));
  assert.deepEqual(result.patchedYmlFiles, ['latest.yml']);

  const blockmapPath = path.join(fixture.distDir, `${ARM64.installer}.blockmap`);
  assert.ok(fs.existsSync(blockmapPath));
  const blockmap = JSON.parse(zlib.gunzipSync(fs.readFileSync(blockmapPath)).toString());
  assert.equal(blockmap.version, '2');
  assert.equal(blockmap.files[0].name, 'file');

  const patchedYaml = fs.readFileSync(path.join(fixture.distDir, 'latest.yml'), 'utf8');
  assert.match(patchedYaml, new RegExp(`- url: ${escapeRegExp(ARM64.installer)}`));
  assert.match(patchedYaml, new RegExp(`path: ${escapeRegExp(ARM64.installer)}`));
  assert.match(patchedYaml, new RegExp(`sha512: ${escapeRegExp(result.sha512)}`));
  assert.match(patchedYaml, new RegExp(`size: ${result.size}`));
  assert.equal((patchedYaml.match(new RegExp(escapeRegExp(result.sha512), 'g')) || []).length, 2);
  assert.doesNotMatch(patchedYaml, /blockMapSize/);
  assert.doesNotMatch(patchedYaml, new RegExp(escapeRegExp(ARM64.portable)));
  assert.doesNotMatch(patchedYaml, /-x64\.exe/);
});

test('applySignedWindowsArtifacts rejects signed artifacts for the wrong architecture', async (t) => {
  const fixture = makeFixture(t, { arch: 'arm64' });
  writeUnsignedArtifacts(fixture);
  writeSignedArtifacts(fixture, 'x64');

  await assert.rejects(
    () => applySignedWindowsArtifacts(fixture),
    new RegExp(`Signed artifact must contain exactly ${escapeRegExp(sortedSigningPaths(ARM64))}`)
  );
  assert.equal(fs.readFileSync(path.join(fixture.distDir, ARM64.installer), 'utf8'), 'unsigned-installer');
  assert.equal(fs.readFileSync(path.join(fixture.distDir, ARM64.portable), 'utf8'), 'unsigned-portable');
});

test('applySignedWindowsArtifacts rejects an arm64 dist directory containing x64 executables', async (t) => {
  const fixture = makeFixture(t);
  writeUnsignedArtifacts(fixture);
  writeSignedArtifacts(fixture, 'arm64');

  await assert.rejects(
    () => applySignedWindowsArtifacts({ ...fixture, arch: 'arm64' }),
    new RegExp(
      `Top-level Windows artifacts must be exactly ${escapeRegExp(sortedArtifactList(ARM64))}; ` +
        `found ${escapeRegExp(sortedArtifactList(X64))}`
    )
  );
  assert.equal(fs.readFileSync(path.join(fixture.distDir, X64.installer), 'utf8'), 'unsigned-installer');
  assert.equal(fs.readFileSync(path.join(fixture.distDir, X64.portable), 'utf8'), 'unsigned-portable');
});

test('applySignedWindowsArtifacts requires latest.yml to reference the matching architecture installer', async (t) => {
  const fixture = makeFixture(t, { arch: 'arm64' });
  writeUnsignedArtifacts(fixture);
  writeSignedArtifacts(fixture);
  // The x64 feed lists an x64 installer that does not match this arm64 build.
  fs.writeFileSync(path.join(fixture.distDir, 'latest.yml'), SAMPLE_YAML);

  await assert.rejects(
    () => applySignedWindowsArtifacts(fixture),
    /Jiran-Setup-.*-arm64\.exe was signed but is not referenced by any updater metadata/
  );
  assert.equal(fs.readFileSync(path.join(fixture.distDir, 'latest.yml'), 'utf8'), SAMPLE_YAML);
});

test('applySignedWindowsArtifacts rejects missing or extra signed executables before replacing output', async (t) => {
  const fixture = makeFixture(t);
  writeUnsignedArtifacts(fixture);
  writeSignedArtifacts(fixture);
  fs.writeFileSync(path.join(fixture.signedDir, 'unexpected.exe'), 'unexpected');

  await assert.rejects(() => applySignedWindowsArtifacts(fixture), /must contain exactly/);
  assert.equal(fs.readFileSync(path.join(fixture.distDir, INSTALLER), 'utf8'), 'unsigned-installer');
  assert.equal(fs.readFileSync(path.join(fixture.distDir, PORTABLE), 'utf8'), 'unsigned-portable');
});

test('applySignedWindowsArtifacts rejects a missing or extra top-level release executable', async (t) => {
  const fixture = makeFixture(t);
  writeUnsignedArtifacts(fixture);
  writeSignedArtifacts(fixture);
  fs.rmSync(path.join(fixture.distDir, PORTABLE));

  await assert.rejects(() => applySignedWindowsArtifacts(fixture), /Top-level Windows artifacts must be exactly/);
  assert.equal(fs.readFileSync(path.join(fixture.distDir, INSTALLER), 'utf8'), 'unsigned-installer');

  fs.writeFileSync(path.join(fixture.distDir, PORTABLE), 'unsigned-portable');
  fs.writeFileSync(path.join(fixture.distDir, 'unexpected-helper.exe'), 'unsigned-extra');
  await assert.rejects(() => applySignedWindowsArtifacts(fixture), /unexpected-helper\.exe/);
  assert.equal(fs.readFileSync(path.join(fixture.distDir, INSTALLER), 'utf8'), 'unsigned-installer');
});

test('applySignedWindowsArtifacts refuses stale updater metadata', async (t) => {
  const fixture = makeFixture(t);
  writeUnsignedArtifacts(fixture);
  writeSignedArtifacts(fixture);
  fs.writeFileSync(path.join(fixture.distDir, 'latest.yml'), 'version: 0.30.0\n');

  await assert.rejects(() => applySignedWindowsArtifacts(fixture), /not referenced by any updater metadata/);
});

test('applySignedWindowsArtifacts refuses incomplete updater metadata', async (t) => {
  const fixture = makeFixture(t);
  writeUnsignedArtifacts(fixture);
  writeSignedArtifacts(fixture);
  fs.writeFileSync(path.join(fixture.distDir, 'latest.yml'), SAMPLE_YAML.replace('    size: 111111\n', ''));

  await assert.rejects(() => applySignedWindowsArtifacts(fixture), /incomplete updater entry/);
});

test('parseCliArguments preserves positional arguments and accepts --arch anywhere', () => {
  assert.deepEqual(
    parseCliArguments(['apply-artifacts', 'dist', 'dist/signpath-artifact-output', '--arch', 'arm64']),
    {
      positionals: ['apply-artifacts', 'dist', 'dist/signpath-artifact-output'],
      arch: 'arm64'
    }
  );
  assert.deepEqual(
    parseCliArguments(['--arch', 'win-arm64', 'prepare-artifacts', 'dist', 'input']),
    {
      positionals: ['prepare-artifacts', 'dist', 'input'],
      arch: 'arm64'
    }
  );
  assert.deepEqual(
    parseCliArguments(['prepare-artifacts', 'dist', '--arch=ARM64', 'input', 'package.json']),
    {
      positionals: ['prepare-artifacts', 'dist', 'input', 'package.json'],
      arch: 'arm64'
    }
  );
  assert.deepEqual(parseCliArguments(['write-update-config', 'dist/win-unpacked']), {
    positionals: ['write-update-config', 'dist/win-unpacked'],
    arch: 'x64'
  });
  assert.throws(() => parseCliArguments(['apply-artifacts', 'dist', 'out', '--arch']), /--arch requires a value/);
  assert.throws(() => parseCliArguments(['--arch=', 'apply-artifacts', 'dist', 'out']), /--arch requires a value/);
  assert.throws(
    () => parseCliArguments(['apply-artifacts', 'dist', 'out', '--arch', 'ia32']),
    /Unsupported Windows architecture for signing: ia32/
  );
  assert.throws(
    () => parseCliArguments(['apply-artifacts', '--arch', 'x64', 'dist', 'out', '--arch', 'arm64']),
    /--arch may only be specified once/
  );
});

test('CLI prepare-artifacts and apply-artifacts sign arm64 artifacts with --arch', async (t) => {
  const fixture = makeFixture(t, { arch: 'arm64' });
  writeUnsignedArtifacts(fixture);
  writeSignedArtifacts(fixture);

  const prepared = runCli(fixture, [
    'prepare-artifacts',
    fixture.distDir,
    fixture.inputDir,
    '--arch',
    'arm64'
  ]);
  assert.equal(prepared.status, 0, prepared.stderr);
  assert.match(prepared.stdout, new RegExp(`^version=${escapeRegExp(VERSION)}$`, 'm'));
  assert.match(prepared.stdout, new RegExp(`^installer=${escapeRegExp(ARM64.installer)}$`, 'm'));
  assert.match(prepared.stdout, new RegExp(`^portable=${escapeRegExp(ARM64.portable)}$`, 'm'));
  assert.equal(
    fs.readFileSync(path.join(fixture.inputDir, 'installer', ARM64.installer), 'utf8'),
    'unsigned-installer'
  );
  assert.equal(
    fs.readFileSync(path.join(fixture.inputDir, 'portable', ARM64.portable), 'utf8'),
    'unsigned-portable'
  );

  // --arch before the command still resolves the command's positional args.
  const applied = runCli(fixture, [
    '--arch',
    'arm64',
    'apply-artifacts',
    fixture.distDir,
    fixture.signedDir
  ]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(
    applied.stdout,
    new RegExp(
      `Applied signed ${escapeRegExp(ARM64.installer)} and ${escapeRegExp(ARM64.portable)}; updated latest\\.yml`
    )
  );
  assert.equal(fs.readFileSync(path.join(fixture.distDir, ARM64.installer), 'utf8'), 'signed-installer-bytes');
  assert.equal(fs.readFileSync(path.join(fixture.distDir, ARM64.portable), 'utf8'), 'signed-portable-bytes');
  const patchedYaml = fs.readFileSync(path.join(fixture.distDir, 'latest.yml'), 'utf8');
  assert.match(patchedYaml, new RegExp(`path: ${escapeRegExp(ARM64.installer)}`));
  assert.doesNotMatch(patchedYaml, /unsigned-hash/);
});

test('CLI application commands tolerate --arch while keeping the Jiran.exe name arch-independent', (t) => {
  const fixture = makeFixture(t, { arch: 'arm64' });
  writeUnsignedApplication(fixture);
  writeSignedApplication(fixture);

  const updateConfig = runCli(fixture, [
    '--arch',
    'arm64',
    'write-update-config',
    fixture.appDir
  ]);
  assert.equal(updateConfig.status, 0, updateConfig.stderr);
  assert.match(updateConfig.stdout, /Wrote /);
  assert.equal(
    fs.readFileSync(path.join(fixture.appDir, 'resources', 'app-update.yml'), 'utf8'),
    windowsAppUpdateConfig(fixture.packageJsonPath)
  );

  const prepared = runCli(fixture, [
    'prepare-application',
    fixture.appDir,
    fixture.inputDir,
    '--arch=win-arm64'
  ]);
  assert.equal(prepared.status, 0, prepared.stderr);
  assert.match(prepared.stdout, new RegExp(`^application=${escapeRegExp(APPLICATION)}$`, 'm'));
  assert.equal(
    fs.readFileSync(path.join(fixture.inputDir, 'application', APPLICATION), 'utf8'),
    'unsigned-application'
  );

  const applied = runCli(fixture, [
    '--arch',
    'ARM64',
    'apply-application',
    fixture.appDir,
    fixture.signedDir
  ]);
  assert.equal(applied.status, 0, applied.stderr);
  assert.match(applied.stdout, new RegExp(`Applied signed ${escapeRegExp(APPLICATION)}`));
  assert.equal(
    fs.readFileSync(path.join(fixture.appDir, APPLICATION), 'utf8'),
    'signed-application-bytes'
  );
});

test('CLI rejects unsupported or missing --arch values before touching artifacts', (t) => {
  const fixture = makeFixture(t);
  writeUnsignedArtifacts(fixture);

  const unsupported = runCli(fixture, [
    'prepare-artifacts',
    fixture.distDir,
    fixture.inputDir,
    '--arch',
    'ia32'
  ]);
  assert.notEqual(unsupported.status, 0);
  assert.match(unsupported.stderr, /Unsupported Windows architecture for signing: ia32/);
  assert.match(unsupported.stderr, /\[--arch x64\|arm64\]/);
  assert.equal(fs.existsSync(fixture.inputDir), false);

  const missing = spawnSync(
    process.execPath,
    [SCRIPT_PATH, 'prepare-artifacts', fixture.distDir, fixture.inputDir, '--arch'],
    { cwd: fixture.root, encoding: 'utf8' }
  );
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /--arch requires a value: x64 or arm64/);
  assert.equal(fs.existsSync(fixture.inputDir), false);
});
