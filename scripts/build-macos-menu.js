'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function buildMacMenu(dir) {
  if (process.platform !== 'darwin') return;
  const source = path.resolve(__dirname, '../native/macos/JiranMenu.m');
  const out = path.join(dir, 'JiranMenu.dylib');
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('/usr/bin/xcrun', ['clang', '-dynamiclib', '-fobjc-arc', '-O2',
    '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=12.0',
    '-framework', 'AppKit', '-framework', 'QuartzCore', '-framework', 'CoreImage',
    '-install_name', '@rpath/JiranMenu.dylib', source, '-o', out], { stdio: 'inherit' });
}

if (require.main === module) buildMacMenu(path.resolve(__dirname, '../build/native'));
module.exports = { buildMacMenu };
