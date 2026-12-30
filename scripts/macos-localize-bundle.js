'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { resolveMacAppBundlePath } = require('./macos-adhoc-sign');

// Localized macOS bundle display names matching `brand.name` in
// src/shared-ui/core/i18n.js. Electron ships `en.lproj`, `zh_CN.lproj`, and
// `zh_TW.lproj` directories inside Contents/Resources.
const MACOS_BUNDLE_DISPLAY_NAMES = Object.freeze({
  en: 'Jiran',
  zh_CN: '计然',
  zh_TW: '计然'
});

function formatInfoPlistStrings(displayName) {
  const escaped = String(displayName).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return [
    `CFBundleDisplayName = "${escaped}";`,
    `CFBundleName = "${escaped}";`,
    ''
  ].join('\n');
}

function localizeMacAppBundle(context, {
  existsSync = fs.existsSync,
  readdirSync = fs.readdirSync,
  mkdirSync = fs.mkdirSync,
  writeFileSync = fs.writeFileSync,
  log = console.log,
  defaultProductName = 'Jiran',
  displayNames = MACOS_BUNDLE_DISPLAY_NAMES
} = {}) {
  if (context?.electronPlatformName !== 'darwin') {
    return { localized: false, reason: 'non-darwin-target' };
  }

  const appPath = resolveMacAppBundlePath(context, { defaultProductName, existsSync, readdirSync });
  if (!appPath || !existsSync(appPath)) {
    throw new Error(`macOS app bundle not found for localization: ${appPath || '(missing appOutDir)'}`);
  }

  const resourcesDir = path.join(appPath, 'Contents', 'Resources');
  const writtenFiles = [];
  for (const [locale, displayName] of Object.entries(displayNames)) {
    const lprojDir = path.join(resourcesDir, `${locale}.lproj`);
    mkdirSync(lprojDir, { recursive: true });
    const stringsPath = path.join(lprojDir, 'InfoPlist.strings');
    writeFileSync(stringsPath, formatInfoPlistStrings(displayName), 'utf8');
    writtenFiles.push(stringsPath);
  }

  log(`[electron-builder] localized ${path.basename(appPath)} InfoPlist.strings (${Object.keys(displayNames).join(', ')})`);
  return { localized: true, appPath, writtenFiles };
}

module.exports = {
  MACOS_BUNDLE_DISPLAY_NAMES,
  formatInfoPlistStrings,
  localizeMacAppBundle
};
