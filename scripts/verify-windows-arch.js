#!/usr/bin/env node
'use strict';

// Windows artifacts are native per-architecture builds: an x64 Electron app
// cannot load the arm64 WinUI helper or the arm64 Koffi/Tokscale prebuilts.
// Parse the PE headers directly so CI can prove every binary in the unpacked
// app matches the job's target architecture without depending on dumpbin.

const fs = require('node:fs');
const path = require('node:path');

const EXPECTED_MACHINES = Object.freeze({
  x64: 0x8664,
  arm64: 0xaa64
});
const MACHINE_NAMES = new Map([
  [0x014c, 'x86'],
  [0x01c4, 'arm'],
  [0x8664, 'x64'],
  [0xaa64, 'arm64']
]);
const PE_SIGNATURE = 0x00004550; // "PE\0\0"

function normalizeWindowsArch(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (normalized === 'x64' || normalized === 'win-x64') return 'x64';
  if (normalized === 'arm64' || normalized === 'win-arm64') return 'arm64';
  throw new Error(`Unsupported Windows architecture: ${value === undefined ? '' : value}`);
}

function machineName(machine) {
  return MACHINE_NAMES.get(machine) || `unknown (0x${machine.toString(16)})`;
}

function readPeMachine(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
  } catch (error) {
    throw new Error(`Cannot read PE file ${filePath}: ${error.message}`, { cause: error });
  }
  try {
    const dos = Buffer.alloc(64);
    if (fs.readSync(fd, dos, 0, dos.length, 0) !== dos.length || dos.readUInt16LE(0) !== 0x5a4d) {
      throw new Error(`Not a PE executable (missing MZ header): ${filePath}`);
    }
    const peOffset = dos.readUInt32LE(0x3c);
    if (peOffset < 64 || peOffset > 0x10000000) {
      throw new Error(`Invalid PE header offset ${peOffset}: ${filePath}`);
    }
    const header = Buffer.alloc(6);
    if (fs.readSync(fd, header, 0, header.length, peOffset) !== header.length
      || header.readUInt32LE(0) !== PE_SIGNATURE) {
      throw new Error(`Not a PE executable (missing PE signature): ${filePath}`);
    }
    return header.readUInt16LE(4);
  } finally {
    fs.closeSync(fd);
  }
}

function assertPeArchitecture(filePath, arch, label = path.basename(filePath)) {
  const expected = EXPECTED_MACHINES[normalizeWindowsArch(arch)];
  let stat;
  try {
    stat = fs.lstatSync(filePath, { throwIfNoEntry: false });
  } catch (error) {
    throw new Error(`Cannot inspect ${label} at ${filePath}: ${error.message}`, { cause: error });
  }
  if (!stat?.isFile()) {
    throw new Error(`Expected ${label} is missing: ${filePath}`);
  }
  const actual = readPeMachine(filePath);
  if (actual !== expected) {
    throw new Error(
      `${label} is ${machineName(actual)}, expected ${arch} (${machineName(expected)}): ${filePath}`
    );
  }
  return { label, path: filePath, arch: normalizeWindowsArch(arch), machine: actual };
}

function verifyWinUIHelper(helperPath, arch) {
  return assertPeArchitecture(path.resolve(helperPath), arch, 'WinUI helper');
}

function verifyWindowsApp(unpackedDir, arch, { packageJsonPath = path.resolve(__dirname, '../package.json') } = {}) {
  const normalizedArch = normalizeWindowsArch(arch);
  const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  const productName = String(pkg.productName || '');
  if (!productName || path.win32.basename(productName) !== productName || path.posix.basename(productName) !== productName) {
    throw new Error(`Unsupported productName for Windows architecture verification: ${JSON.stringify(productName)}`);
  }
  const appDir = path.resolve(unpackedDir);
  const koffiArch = `win32_${normalizedArch}`;
  const koffiPackage = `koffi-win32-${normalizedArch}`;
  const tokscaleArch = normalizedArch === 'x64' ? 'win32-x64-msvc' : 'win32-arm64-msvc';
  const files = {
    application: path.join(appDir, `${productName}.exe`),
    winui: path.join(appDir, 'resources', 'native', 'winui', 'Jiran.Mica.exe'),
    koffi: path.join(
      appDir, 'resources', 'app.asar.unpacked', 'node_modules',
      '@koromix', koffiPackage, koffiArch, 'koffi.node'
    ),
    tokscale: path.join(
      appDir, 'resources', 'app.asar.unpacked', 'node_modules',
      '@tokscale', `cli-${tokscaleArch}`, 'bin', 'tokscale.exe'
    )
  };
  const results = Object.fromEntries(
    Object.entries(files).map(([kind, filePath]) => [
      kind,
      assertPeArchitecture(filePath, normalizedArch, kind)
    ])
  );
  return { arch: normalizedArch, appDir, ...results };
}

function parseCliArgs(argv) {
  const positional = [];
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--winui' || arg === '--arch') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`);
      options[arg.slice(2)] = value;
      index += 1;
    } else if (arg.startsWith('--winui=') || arg.startsWith('--arch=')) {
      const [key, ...rest] = arg.slice(2).split('=');
      options[key] = rest.join('=');
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  return { positional, options };
}

function main(argv = process.argv.slice(2)) {
  const { positional, options } = parseCliArgs(argv);
  if (options.winui) {
    if (!options.arch || positional.length > 0) {
      throw new Error('Usage: node scripts/verify-windows-arch.js --winui <Jiran.Mica.exe> --arch <x64|arm64>');
    }
    const result = verifyWinUIHelper(options.winui, options.arch);
    console.log(`Verified ${result.label} (${result.arch}) at ${result.path}`);
    return;
  }
  if (positional.length !== 1 || !options.arch) {
    throw new Error('Usage: node scripts/verify-windows-arch.js <unpackedDir> --arch <x64|arm64>');
  }
  const result = verifyWindowsApp(positional[0], options.arch);
  console.log(
    `Verified Windows ${result.arch} application and native payloads in ${result.appDir}: `
      + Object.keys(result)
        .filter((key) => !['arch', 'appDir'].includes(key))
        .join(', ')
  );
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message || String(error));
    process.exitCode = 1;
  }
}

module.exports = {
  EXPECTED_MACHINES,
  normalizeWindowsArch,
  readPeMachine,
  assertPeArchitecture,
  verifyWinUIHelper,
  verifyWindowsApp,
  parseCliArgs,
  main
};
