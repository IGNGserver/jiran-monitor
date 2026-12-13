'use strict';

const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('AppKit owns menu titles, segment tracking, release and popover rendering', {
  skip: process.platform !== 'darwin'
}, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-menu-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const executable = path.join(dir, 'check-title');
  execFileSync('/usr/bin/xcrun', ['clang', '-fobjc-arc', '-framework', 'AppKit',
    '-framework', 'QuartzCore',
    path.resolve(__dirname, '../../native/macos/JiranMenu.m'),
    path.join(__dirname, 'macosMenuTitle.m'), '-o', executable]);
  execFileSync(executable, []);
});
