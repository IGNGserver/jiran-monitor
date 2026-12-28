'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

// Keep SwiftUI's deployment target separate from the legacy menu library.
function buildOverview(dir, arch = process.arch) {
  if (process.platform !== 'darwin') return;
  const out = path.join(dir, 'JiranOverview.dylib');
  fs.rmSync(out, { force: true });
  const run = args => execFileSync('/usr/bin/xcrun', args, { encoding: 'utf8' });
  if (parseInt(run(['--show-sdk-version']), 10) < 26) return;
  const native = path.resolve(__dirname, '../native/macos');
  const icons = path.resolve(__dirname, '../src/shared-ui/icons/clients');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-overview-'));
  try {
    const assets = fs.readdirSync(icons).filter(name => /^[\w.-]+\.svg$/.test(name)).map(name => {
      const svg = fs.readFileSync(path.join(icons, name), 'utf8').replaceAll('"1em"', '"32"');
      return JSON.stringify(name) + ':' + JSON.stringify(Buffer.from(svg).toString('base64'));
    });
    const generated = path.join(tmp, 'Icons.swift');
    fs.writeFileSync(generated, 'let overviewIcons: [String:String] = [' + assets.join(',\n') + ']');
    fs.mkdirSync(dir, { recursive: true });
    const cpu = arch === 'x64' ? 'x86_64' : 'arm64';
    execFileSync('/usr/bin/xcrun', ['swiftc', '-emit-library', '-swift-version', '5', '-O',
      '-target', cpu + '-apple-macosx26.0', '-module-name', 'JiranOverview',
      '-Xlinker', '-install_name', '-Xlinker', '@rpath/JiranOverview.dylib',
      '-import-objc-header', path.join(native, 'Overview.h'), generated,
      ...['Overview.swift', 'OverviewCards.swift', 'Membership.swift', 'WorkspaceControls.swift', 'WorkspaceTable.swift'].map(file => path.join(native, file)), '-o', out
    ], { stdio: 'inherit' });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
module.exports = { buildOverview };
