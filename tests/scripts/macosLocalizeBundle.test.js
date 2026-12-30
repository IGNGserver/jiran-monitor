'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const rootDir = path.join(__dirname, '..', '..');
const packageJson = require(path.join(rootDir, 'package.json'));
const {
  MACOS_BUNDLE_DISPLAY_NAMES,
  formatInfoPlistStrings,
  localizeMacAppBundle
} = require('../../scripts/macos-localize-bundle');

test('package.json enables localized macOS bundle display names', () => {
  assert.equal(packageJson.build?.mac?.extendInfo?.LSHasLocalizedDisplayName, true);
});

test('formatInfoPlistStrings writes CFBundleDisplayName and CFBundleName with escaping', () => {
  assert.equal(
    formatInfoPlistStrings('计然'),
    'CFBundleDisplayName = "计然";\nCFBundleName = "计然";\n'
  );
  assert.equal(
    formatInfoPlistStrings('A "B" \\ C'),
    'CFBundleDisplayName = "A \\"B\\" \\\\ C";\nCFBundleName = "A \\"B\\" \\\\ C";\n'
  );
});

test('localizeMacAppBundle skips non-darwin targets', () => {
  assert.deepEqual(
    localizeMacAppBundle({ appOutDir: '/tmp/out', electronPlatformName: 'linux' }),
    { localized: false, reason: 'non-darwin-target' }
  );
  assert.deepEqual(
    localizeMacAppBundle({ appOutDir: '/tmp/out', electronPlatformName: 'win32' }),
    { localized: false, reason: 'non-darwin-target' }
  );
});

test('localizeMacAppBundle writes valid InfoPlist.strings for en, zh_CN, and zh_TW', (t) => {
  const appOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-localize-app-'));
  t.after(() => fs.rmSync(appOutDir, { recursive: true, force: true }));

  const appPath = path.join(appOutDir, 'Jiran.app');
  fs.mkdirSync(path.join(appPath, 'Contents', 'Resources'), { recursive: true });

  const logs = [];
  const result = localizeMacAppBundle(
    {
      appOutDir,
      electronPlatformName: 'darwin',
      packager: { appInfo: { productFilename: 'Jiran' } }
    },
    { log: (msg) => logs.push(msg) }
  );

  assert.equal(result.localized, true);
  assert.equal(result.appPath, appPath);
  assert.equal(result.writtenFiles.length, Object.keys(MACOS_BUNDLE_DISPLAY_NAMES).length);
  assert.deepEqual(logs, ['[electron-builder] localized Jiran.app InfoPlist.strings (en, zh_CN, zh_TW)']);

  for (const [locale, expectedName] of Object.entries(MACOS_BUNDLE_DISPLAY_NAMES)) {
    const file = path.join(appPath, 'Contents', 'Resources', `${locale}.lproj`, 'InfoPlist.strings');
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(content, formatInfoPlistStrings(expectedName));
    if (process.platform === 'darwin') {
      execFileSync('plutil', ['-lint', file], { stdio: 'pipe' });
    }
  }
});

test('electron-builder.config.js localizes macOS bundle before ad-hoc signing', () => {
  const configSource = fs.readFileSync(
    path.join(rootDir, 'scripts', 'electron-builder.config.js'),
    'utf8'
  );
  const localizeIndex = configSource.indexOf('localizeMacAppBundle(context');
  const signIndex = configSource.indexOf('adHocSignMacApp(context');
  assert.ok(localizeIndex >= 0, 'afterPack must call localizeMacAppBundle');
  assert.ok(signIndex >= 0, 'afterPack must call adHocSignMacApp');
  assert.ok(
    localizeIndex < signIndex,
    'localizeMacAppBundle must run before adHocSignMacApp so the signature seals InfoPlist.strings'
  );
});
