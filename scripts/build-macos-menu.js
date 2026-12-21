'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ARCHS = ['arm64', 'x86_64'];
const MIN_MACOS = '12.0';

function buildMacMenu(dir) {
  if (process.platform !== 'darwin') return;
  const objcSource = path.resolve(__dirname, '../native/macos/JiranMenu.m');
  const out = path.join(dir, 'JiranMenu.dylib');
  fs.mkdirSync(dir, { recursive: true });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-mac-native-'));
  try {
    const slices = [];
    for (const arch of ARCHS) {
      const sliceDylib = path.join(tmp, `JiranMenu.${arch}.dylib`);

      execFileSync('/usr/bin/xcrun', [
        'clang', '-dynamiclib', '-fobjc-arc', '-O2',
        '-arch', arch, `-mmacosx-version-min=${MIN_MACOS}`,
        '-install_name', '@rpath/JiranMenu.dylib',
        '-framework', 'AppKit', '-framework', 'QuartzCore', '-weak_framework', 'Accessibility',
        objcSource, '-o', sliceDylib
      ], { stdio: 'inherit' });

      slices.push(sliceDylib);
    }

    execFileSync('/usr/bin/xcrun', [
      'lipo', '-create', ...slices, '-output', out
    ], { stdio: 'inherit' });
    return out;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (require.main === module) {
  const dir = path.resolve(__dirname, '../build/native');
  buildMacMenu(dir);
  require('./build-macos-overview').buildOverview(dir);
}
module.exports = { buildMacMenu };
