'use strict';

const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { buildMacMenu } = require('../../scripts/build-macos-menu');

test('AppKit native dylib owns menus, fitted segments and popover helpers', {
  skip: process.platform !== 'darwin'
}, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-menu-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dylib = buildMacMenu(dir);
  const executable = path.join(dir, 'check-title');
  execFileSync('/usr/bin/xcrun', ['clang', '-fobjc-arc', '-framework', 'AppKit',
    '-framework', 'QuartzCore',
    path.join(__dirname, 'macosMenuTitle.m'), '-o', executable]);
  execFileSync(executable, [dylib]);
});
