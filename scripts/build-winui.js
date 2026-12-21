'use strict';

const path = require('node:path');
const fs = require('node:fs');
const childProcess = require('node:child_process');

const PROJECT_PATH = path.resolve(__dirname, '../native/windows/Jiran.Mica/Jiran.Mica.csproj');
const DEFAULT_NATIVE_DIR = path.resolve(__dirname, '../build/native');
const WINUI_BUILD_ROOT = path.resolve(__dirname, '../build');

// Keep the legacy x64 build paths and dotnet arguments untouched. ARM64 writes
// the same publish layout with win-arm64/ARM64 plus isolated obj/bin directories
// so x64 and arm64 restores cannot overwrite each other's NuGet assets.
const WINUI_TARGETS = Object.freeze({
  x64: Object.freeze({
    buildDir: path.join(WINUI_BUILD_ROOT, 'winui'),
    dotnetArgs: Object.freeze([])
  }),
  arm64: Object.freeze({
    buildDir: path.join(WINUI_BUILD_ROOT, 'winui-arm64'),
    dotnetArgs: Object.freeze(['-r', 'win-arm64', '-p:PlatformTarget=ARM64'])
  })
});

const SUPPORTED_ARCHS = Object.freeze(Object.keys(WINUI_TARGETS));
const CLI_USAGE = 'Usage: node scripts/build-winui.js [--arch x64|arm64]';

function normalizeWinUIArch(arch = 'x64') {
  const normalized = String(arch).trim().toLowerCase();
  if (!Object.hasOwn(WINUI_TARGETS, normalized)) {
    throw new Error(
      `Unsupported WinUI architecture "${arch}". Expected one of: ${SUPPORTED_ARCHS.join(', ')}`
    );
  }
  return normalized;
}

function winuiBuildDirs(arch = 'x64') {
  const buildDir = WINUI_TARGETS[normalizeWinUIArch(arch)].buildDir;
  return {
    // BaseIntermediateOutputPath/BaseOutputPath must end with a directory separator.
    obj: path.join(buildDir, 'obj') + path.sep,
    bin: path.join(buildDir, 'bin') + path.sep
  };
}

function buildPublishArgs({ arch = 'x64', output, projectPath = PROJECT_PATH } = {}) {
  const normalizedArch = normalizeWinUIArch(arch);
  if (!output) throw new Error('A WinUI publish output directory is required');
  const dirs = winuiBuildDirs(normalizedArch);
  return [
    'publish',
    projectPath,
    '-c',
    'Release',
    '-o',
    output,
    ...WINUI_TARGETS[normalizedArch].dotnetArgs,
    '-p:BaseIntermediateOutputPath=' + dirs.obj,
    '-p:BaseOutputPath=' + dirs.bin
  ];
}

function parseCliArch(argv = process.argv.slice(2)) {
  let arch = 'x64';
  let archSpecified = false;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    let archValue;
    if (token === '--arch') {
      archValue = argv[index + 1];
      if (archValue === undefined || archValue.startsWith('--')) {
        throw new Error(`--arch requires a value: ${SUPPORTED_ARCHS.join(' or ')}`);
      }
      index += 1;
    } else if (token.startsWith('--arch=')) {
      archValue = token.slice('--arch='.length);
      if (!archValue) {
        throw new Error(`--arch requires a value: ${SUPPORTED_ARCHS.join(' or ')}`);
      }
    } else {
      throw new Error(`Unknown argument "${token}". ${CLI_USAGE}`);
    }

    if (archSpecified) throw new Error('--arch may only be specified once');
    arch = normalizeWinUIArch(archValue);
    archSpecified = true;
  }

  return arch;
}

async function publishWinUI(
  nativeDir = DEFAULT_NATIVE_DIR,
  arch = 'x64',
  { platform = process.platform, execFileSync = childProcess.execFileSync } = {}
) {
  // Validate before the host check so a bad --arch fails clearly everywhere.
  const normalizedArch = normalizeWinUIArch(arch);
  if (platform !== 'win32') return undefined;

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
  const args = buildPublishArgs({ arch: normalizedArch, output, projectPath: PROJECT_PATH });
  execFileSync('dotnet', args, { stdio: 'inherit' });
  return path.join(output, 'Jiran.Mica.exe');
}

async function runCli(argv = process.argv.slice(2), options = {}) {
  const arch = parseCliArch(argv);
  const { nativeDir, ...publishOptions } = options;
  return publishWinUI(nativeDir, arch, publishOptions);
}

if (require.main === module) {
  runCli().catch((error) => {
    console.error(`[build-winui] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}

module.exports = {
  WINUI_TARGETS,
  buildPublishArgs,
  normalizeWinUIArch,
  parseCliArch,
  publishWinUI,
  runCli,
  winuiBuildDirs
};
