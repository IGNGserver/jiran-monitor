'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// The generic converter writes 512/1024 pixels into the 128/256 pt
// Retina slots. Let macOS encode the point-size and scale pairs itself.
function buildMacIcon(source, destination) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-icon-'));
  try {
    const set = path.join(tmp, 'icon.iconset');
    fs.mkdirSync(set);
    for (const size of [16, 32, 128, 256, 512]) {
      for (const scale of [1, 2]) {
        const pixels = String(size * scale);
        const target = path.join(set, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`);
        execFileSync('/usr/bin/sips', ['-z', pixels, pixels, source, '--out', target]);
      }
    }
    execFileSync('/usr/bin/iconutil', ['-c', 'icns', '-o', destination, set]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { buildMacIcon };
