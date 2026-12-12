'use strict';

const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('menu tracking preserves the native button title on cancellation and selection', {
  skip: process.platform !== 'darwin'
}, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-menu-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const executable = path.join(dir, 'check-title');
  execFileSync('/usr/bin/xcrun', ['clang', '-fobjc-arc', '-framework', 'AppKit',
    '-framework', 'QuartzCore', '-framework', 'CoreImage',
    path.resolve(__dirname, '../../native/macos/JiranMenu.m'),
    path.join(__dirname, 'macosMenuTitle.m'), '-o', executable]);
  execFileSync(executable, []);
});
