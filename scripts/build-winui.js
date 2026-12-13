'use strict';

const path = require('node:path');
const { execFileSync } = require('node:child_process');

function publishWinUI(nativeDir = path.resolve(__dirname, '../build/native')) {
  if (process.platform !== 'win32') return;
  const output = path.join(nativeDir, 'winui');
  const project = path.resolve(__dirname, '../native/windows/Jiran.Mica/Jiran.Mica.csproj');
  execFileSync('dotnet', ['publish', project, '-c', 'Release', '-o', output,
    '-p:BaseIntermediateOutputPath=' + path.resolve(__dirname, '../build/winui/obj') + path.sep,
    '-p:BaseOutputPath=' + path.resolve(__dirname, '../build/winui/bin') + path.sep
  ], { stdio: 'inherit' });
  return path.join(output, 'Jiran.Mica.exe');
}

if (require.main === module) publishWinUI();
module.exports = { publishWinUI };
