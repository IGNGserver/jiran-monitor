'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

async function publishWinUI(nativeDir = path.resolve(__dirname, '../build/native')) {
  if (process.platform !== 'win32') return;
  const output = path.join(nativeDir, 'winui');
  const icon = await require('sharp')(path.resolve(__dirname, '../assets/icon-win.png')).resize(256).png().toBuffer();
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2); // ICO, one PNG frame, 256 px (encoded as zero)
  header.writeUInt16LE(1, 4);
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(icon.length, 14);
  header.writeUInt32LE(header.length, 18);
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, 'Jiran.ico'), Buffer.concat([header, icon]));
  fs.writeFileSync(path.join(output, 'Jiran.png'), icon);
  const project = path.resolve(__dirname, '../native/windows/Jiran.Mica/Jiran.Mica.csproj');
  execFileSync('dotnet', ['publish', project, '-c', 'Release', '-o', output,
    '-p:BaseIntermediateOutputPath=' + path.resolve(__dirname, '../build/winui/obj') + path.sep,
    '-p:BaseOutputPath=' + path.resolve(__dirname, '../build/winui/bin') + path.sep
  ], { stdio: 'inherit' });
  return path.join(output, 'Jiran.Mica.exe');
}

if (require.main === module) publishWinUI();
module.exports = { publishWinUI };
