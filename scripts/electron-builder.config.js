'use strict';

const fs = require('node:fs');
const path = require('node:path');

const packageJson = require('../package.json');
const { resolveElectronVersionOverride } = require('./electron-builder-version');
const { prepareLinuxPackageMetadata } = require('./prepare-linux-package-metadata');
const { releaseNotesPath } = require('./generate-release-notes');
const { adHocSignMacApp } = require('./macos-adhoc-sign');

// electron-builder downloads the framework selected by this top-level option.
// The release workflow sets the override only for the Linux artifact, so macOS
// and Windows continue to use the package.json Electron version.
const electronVersion = resolveElectronVersionOverride();

// The macOS Widget extension used to wrap this config through createBuilderConfig
// in scripts/macos-packaging.js. The desktop client is a normal app now, so the
// package.json build block is used directly.
const config = {
  ...packageJson.build,
  ...(electronVersion ? { electronVersion } : {})
};

// The embedded updater notes resolve to the *current version's* file, never to a shared
// template: reading one accumulated template is what made every latest*.yml ship the
// whole note history. A build for a version without notes fails with the fix, not later
// with stale bytes inside the installer.
const notesFile = releaseNotesPath(packageJson.version);
if (!fs.existsSync(path.join(__dirname, '..', notesFile))) {
  throw new Error(`${notesFile} is missing: write this release's 本次更新 there before building (see .github/RELEASE_NOTES_FORMAT.md)`);
}
config.releaseInfo = { ...config.releaseInfo, releaseNotesFile: notesFile };

const metainfoPath = prepareLinuxPackageMetadata({ version: packageJson.version });

// electron-builder's getSanitizedVersion() rewrites hyphens to tildes for the
// deb target (0.45.0-rev.24 -> 0.45.0~rev.24).  Debian's comparator sorts "~"
// before nothing, so that tilde version ranks *below* the bare base 0.45.0 and
// dpkg treats the upgrade as "already installed".  Feeding the raw version back
// through fpm keeps the hyphen so Debian parses upstream 0.45.0 / revision
// rev.24, which ranks above both the base and the previous rev.N.  FpmTarget
// appends options.fpm after its sanitized --version and fpm takes the last one.
config.deb = config.deb || {};
config.deb.fpm = [
  '--version',
  packageJson.version,
  `${metainfoPath}=/usr/share/metainfo/jiran.metainfo.xml`
];

// Keep only the Chromium locale packs the UI can actually select (renderer
// i18n.js exposes auto/en/zh-TW/zh-CN/ko/ja). electron-builder ships all 55,
// which is ~42 MB of a 139 MB AppImage for languages the app does not offer;
// Chromium falls back to en-US.pak for anything removed. Needs the en-US/en-GB
// pair plus the three CJK packs (zh-CN and zh-TW are distinct builds).
const KEPT_LOCALE_PACKS = new Set(['en-US', 'en-GB', 'zh-CN', 'zh-TW', 'ko', 'ja']);

function pruneChromiumLocales(context) {
  const fs = require('node:fs');
  const path = require('node:path');
  const resources = path.join(context.appOutDir, 'resources');
  const candidates = [
    path.join(context.appOutDir, 'locales'),
    path.join(resources, 'locales')
  ];
  let removed = 0;
  for (const dir of candidates) {
    let entries;
    try { entries = fs.readdirSync(dir); } catch (_) { continue; }
    for (const entry of entries) {
      if (!entry.endsWith('.pak')) continue;
      if (KEPT_LOCALE_PACKS.has(entry.slice(0, -'.pak'.length))) continue;
      try { fs.rmSync(path.join(dir, entry)); removed += 1; } catch (_) { /* keep going */ }
    }
  }
  if (removed > 0) {
    console.log(`[electron-builder] pruned ${removed} unused Chromium locale packs`);
  }
}

// electron-builder's afterPack context.arch is builder-util's Arch enum. Only the
// two Windows target architectures with a WinUI helper mapping are accepted; an
// unsupported or missing arch must fail instead of shipping a mismatched helper.
const BUILDER_ARCH_NAMES = Object.freeze({
  0: 'ia32',
  1: 'x64',
  2: 'armv7l',
  3: 'arm64',
  4: 'universal'
});
const WINUI_ARCH_BY_BUILDER_ARCH = Object.freeze({
  1: 'x64', // builder-util Arch.x64
  3: 'arm64' // builder-util Arch.arm64
});

function resolveWinUIArch(arch) {
  const normalized = typeof arch === 'string' ? arch.trim().toLowerCase() : arch;
  if (normalized === 'x64' || normalized === 'arm64') return normalized;
  if (Object.hasOwn(WINUI_ARCH_BY_BUILDER_ARCH, arch)) {
    return WINUI_ARCH_BY_BUILDER_ARCH[arch];
  }
  const label = Object.hasOwn(BUILDER_ARCH_NAMES, arch)
    ? `${BUILDER_ARCH_NAMES[arch]} (context.arch=${arch})`
    : String(arch);
  throw new Error(
    `Unsupported Windows architecture for the WinUI helper: ${label}. ` +
    'Expected builder-util Arch.x64 (1) or Arch.arm64 (3).'
  );
}

config.afterPack = async (context) => {
  pruneChromiumLocales(context);
  if (context.electronPlatformName === 'darwin') {
    const app = context.packager.appInfo.productFilename + '.app';
    require('./build-macos-menu').buildMacMenu(path.join(context.appOutDir, app, 'Contents/Frameworks'));
    const { Arch } = require('electron-builder');
    require('./build-macos-overview').buildOverview(path.join(context.appOutDir, app, 'Contents/Frameworks'), Arch[context.arch]);
    // AppKit owns the first menu title and About panel. Localize the short
    // bundle name before signing, without changing the path or app identity.
    const { t } = require('../src/shared-ui/core/i18n.js');
    for (const locale of ['zh-CN', 'zh-TW']) {
      const dir = path.join(context.appOutDir, app, 'Contents/Resources', locale.replace('-', '_') + '.lproj');
      fs.mkdirSync(dir, { recursive: true });
      const name = JSON.stringify(t(locale, 'brand.name'));
      fs.writeFileSync(path.join(dir, 'InfoPlist.strings'), '"CFBundleName" = ' + name + ';\n');
    }
    const icon = path.join(context.appOutDir, app, 'Contents/Resources/icon.icns');
    if (process.platform === 'darwin' && fs.existsSync(icon)) {
      require('./build-macos-icon').buildMacIcon(path.resolve(__dirname, '..', config.mac.icon), icon);
    }
  }
  if (context.electronPlatformName === 'win32') {
    const arch = resolveWinUIArch(context.arch);
    await require('./build-winui').publishWinUI(
      path.join(context.appOutDir, 'resources', 'native'),
      arch
    );
  }
  // Ensure unsigned macOS builds still carry an embedded ad-hoc signature and
  // bundle identifier before .dmg/.zip packaging; macOS Local Network Privacy
  // and Apple Silicon Gatekeeper reject completely unsigned binaries.
  adHocSignMacApp(context, {
    defaultProductName: packageJson.build?.productName || packageJson.productName || 'Jiran'
  });
};

module.exports = config;
