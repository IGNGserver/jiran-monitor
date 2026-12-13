'use strict';

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ARCHS = ['arm64', 'x86_64'];
const MIN_MACOS = '12.0';

function buildMacMenu(dir) {
  if (process.platform !== 'darwin') return;
  const objcSource = path.resolve(__dirname, '../native/macos/JiranMenu.m');
  const swiftSource = path.resolve(__dirname, '../native/macos/JiranGlassTabs.swift');
  const out = path.join(dir, 'JiranMenu.dylib');
  fs.mkdirSync(dir, { recursive: true });

  // Some Apple Silicon Command Line Tools ship an ARM-only Swift back
  // deployment runtime. Keep the AppKit implementation on unsupported
  // slices without raising the deployment target for older Intel Macs.
  const { paths } = JSON.parse(execFileSync('/usr/bin/xcrun', ['swiftc', '-print-target-info'], { encoding: 'utf8' }));
  const support = path.join(paths.runtimeResourcePath, 'macosx', 'libswiftCompatibility56.a');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-mac-native-'));
  try {
    const slices = [];
    for (const arch of ARCHS) {
      const target = `${arch}-apple-macos${MIN_MACOS}`;
      const objcObj = path.join(tmp, `JiranMenu.${arch}.o`);
      const sliceDylib = path.join(tmp, `JiranMenu.${arch}.dylib`);

      execFileSync('/usr/bin/xcrun', [
        'clang', '-c', '-fobjc-arc', '-O2',
        '-arch', arch, `-mmacosx-version-min=${MIN_MACOS}`,
        objcSource, '-o', objcObj
      ], { stdio: 'inherit' });

      if (fs.existsSync(support) && spawnSync('/usr/bin/xcrun', ['lipo', support, '-verify_arch', arch]).status === 1) {
        execFileSync('/usr/bin/xcrun', [
          'clang', '-dynamiclib', '-target', target, '-framework', 'AppKit', '-framework', 'QuartzCore',
          '-install_name', '@rpath/JiranMenu.dylib', objcObj, '-o', sliceDylib
        ], { stdio: 'inherit' });
        slices.push(sliceDylib);
        continue;
      }

      execFileSync('/usr/bin/xcrun', [
        'swiftc', '-emit-library', '-parse-as-library', '-O',
        '-target', target,
        '-module-name', 'JiranMenu',
        '-Xlinker', '-install_name', '-Xlinker', '@rpath/JiranMenu.dylib',
        '-framework', 'AppKit', '-framework', 'QuartzCore', '-framework', 'SwiftUI',
        swiftSource, objcObj, '-o', sliceDylib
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

if (require.main === module) buildMacMenu(path.resolve(__dirname, '../build/native'));
module.exports = { buildMacMenu };
