'use strict';

// Compile native/windows/JiranWinNative.cpp into JiranWinNative.dll on Windows.
// Supports MSVC (cl.exe via vswhere / VS2022 vcvars64.bat) and MinGW-w64 UCRT
// (g++), statically linking C/C++ runtime so the output DLL depends only on
// inbox Windows system DLLs. No-op on non-win32 hosts.

const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SOURCE_FILE = path.resolve(__dirname, '../native/windows/JiranWinNative.cpp');
const OUTPUT_NAME = 'JiranWinNative.dll';

const WIN_SYSTEM_LIBS = [
  'user32.lib',
  'gdi32.lib',
  'dwmapi.lib',
  'd3d11.lib',
  'dxgi.lib',
  'd2d1.lib',
  'dwrite.lib',
  'dcomp.lib',
  'advapi32.lib',
  'ole32.lib'
];

const MINGW_SYSTEM_LIBS = [
  '-luser32',
  '-lgdi32',
  '-ldwmapi',
  '-ld3d11',
  '-ldxgi',
  '-ld2d1',
  '-ldwrite',
  '-ldcomp',
  '-ladvapi32',
  '-lole32'
];

function commandExists(cmd) {
  const probe = spawnSync('where', [cmd], { stdio: 'ignore', windowsHide: true });
  return probe.status === 0;
}

function findVcvars64() {
  const candidates = [];
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const vswhere = path.join(pf86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (fs.existsSync(vswhere)) {
    try {
      const installPath = execFileSync(vswhere, [
        '-latest',
        '-products', '*',
        '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
        '-property', 'installationPath'
      ], { encoding: 'utf8', windowsHide: true }).trim();
      if (installPath) {
        candidates.push(path.join(installPath, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat'));
      }
    } catch (_) {
      // Fall through to common install locations.
    }
  }
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  for (const base of [
    'C:\\dev\\VS2022',
    path.join(pf, 'Microsoft Visual Studio', '2022', 'Enterprise'),
    path.join(pf, 'Microsoft Visual Studio', '2022', 'Professional'),
    path.join(pf, 'Microsoft Visual Studio', '2022', 'Community'),
    path.join(pf, 'Microsoft Visual Studio', '2022', 'BuildTools'),
    path.join(pf86, 'Microsoft Visual Studio', '2022', 'BuildTools')
  ]) {
    candidates.push(path.join(base, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat'));
  }
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

function buildWithMsvc(outFile, vcvars) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-win-native-'));
  try {
    const objFile = path.join(tmp, 'JiranWinNative.obj');
    const implibFile = path.join(tmp, 'JiranWinNative.lib');
    const batFile = path.join(tmp, 'build.cmd');
    const clArgs = [
      '/nologo', '/LD', '/O2', '/MT', '/EHsc', '/std:c++17', '/W3',
      '/utf-8', '/DUNICODE', '/D_UNICODE',
      `"${SOURCE_FILE}"`,
      `/Fo"${objFile}"`,
      `/Fe"${outFile}"`,
      '/link',
      `/IMPLIB:"${implibFile}"`,
      ...WIN_SYSTEM_LIBS
    ].join(' ');

    const lines = ['@echo off', 'chcp 65001 >nul'];
    if (vcvars) lines.push(`call "${vcvars}" >nul || exit /b 1`);
    lines.push(`cl ${clArgs} || exit /b 1`);
    fs.writeFileSync(batFile, lines.join('\r\n') + '\r\n', 'utf8');
    execFileSync('cmd.exe', ['/d', '/c', batFile], { stdio: 'inherit', windowsHide: true });
    return outFile;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function buildWithMingw(outFile) {
  execFileSync('g++', [
    '-shared',
    '-static',
    '-O2',
    '-s',
    '-std=c++17',
    '-Wall',
    '-Wno-unknown-pragmas',
    '-DUNICODE',
    '-D_UNICODE',
    SOURCE_FILE,
    '-o', outFile,
    ...MINGW_SYSTEM_LIBS
  ], { stdio: 'inherit', windowsHide: true });
  return outFile;
}

function isUpToDate(outFile) {
  if (!fs.existsSync(outFile)) return false;
  try {
    const srcMtime = fs.statSync(SOURCE_FILE).mtimeMs;
    const outMtime = fs.statSync(outFile).mtimeMs;
    return outMtime >= srcMtime && fs.statSync(outFile).size > 0;
  } catch (_) {
    return false;
  }
}

function buildWindowsNative(dir, { force = false, compiler = process.env.JIRAN_WIN_COMPILER || '' } = {}) {
  if (process.platform !== 'win32') return null;
  if (!fs.existsSync(SOURCE_FILE)) {
    throw new Error(`Windows native source missing: ${SOURCE_FILE}`);
  }
  fs.mkdirSync(dir, { recursive: true });
  const outFile = path.join(dir, OUTPUT_NAME);
  if (!force && isUpToDate(outFile)) return outFile;

  const prefer = String(compiler).trim().toLowerCase();
  if (prefer === 'mingw') {
    return buildWithMingw(outFile);
  }
  if (prefer === 'msvc' || prefer === '') {
    if (commandExists('cl')) {
      return buildWithMsvc(outFile, null);
    }
    const vcvars = findVcvars64();
    if (vcvars) {
      return buildWithMsvc(outFile, vcvars);
    }
    if (prefer === 'msvc') {
      throw new Error('MSVC cl.exe / vcvars64.bat not found');
    }
  }
  if (commandExists('g++')) {
    return buildWithMingw(outFile);
  }
  console.warn('[build-windows-native] No MSVC or MinGW-w64 compiler found; skipping JiranWinNative.dll (Web fallback will be used).');
  return null;
}

if (require.main === module) {
  buildWindowsNative(path.resolve(__dirname, '../build/native'));
}

module.exports = { buildWindowsNative, OUTPUT_NAME, SOURCE_FILE };
