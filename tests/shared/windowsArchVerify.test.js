'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  EXPECTED_MACHINES,
  normalizeWindowsArch,
  readPeMachine,
  assertPeArchitecture,
  verifyWinUIHelper,
  verifyWindowsApp,
  parseCliArgs
} = require('../../scripts/verify-windows-arch');

const MACHINE_X64 = 0x8664;
const MACHINE_ARM64 = 0xaa64;
const MACHINE_X86 = 0x014c;

function peBytes(machine, { peOffset = 0x80 } = {}) {
  const buffer = Buffer.alloc(peOffset + 0x40);
  buffer.writeUInt16LE(0x5a4d, 0); // MZ
  buffer.writeUInt32LE(peOffset, 0x3c);
  buffer.writeUInt32LE(0x00004550, peOffset); // PE\0\0
  buffer.writeUInt16LE(machine, peOffset + 4);
  return buffer;
}

function makeAppFixture(t, { packageName = 'Jiran', arch = 'x64', machines = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-win-arch-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const appDir = path.join(root, 'app');
  const koffiArch = `win32_${arch}`;
  const tokscaleArch = arch === 'x64' ? 'win32-x64-msvc' : 'win32-arm64-msvc';
  const files = {
    application: path.join(appDir, `${packageName}.exe`),
    winui: path.join(appDir, 'resources', 'native', 'winui', 'Jiran.Mica.exe'),
    koffi: path.join(
      appDir, 'resources', 'app.asar.unpacked', 'node_modules',
      '@koromix', `koffi-win32-${arch}`, koffiArch, 'koffi.node'
    ),
    tokscale: path.join(
      appDir, 'resources', 'app.asar.unpacked', 'node_modules',
      '@tokscale', `cli-${tokscaleArch}`, 'bin', 'tokscale.exe'
    )
  };
  for (const [kind, filePath] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, peBytes(machines[kind] ?? (arch === 'arm64' ? MACHINE_ARM64 : MACHINE_X64)));
  }
  const packageJsonPath = path.join(root, 'package.json');
  fs.writeFileSync(packageJsonPath, JSON.stringify({ productName: packageName }));
  return { root, appDir, files, packageJsonPath };
}

test('readPeMachine parses x64, ARM64 and x86 PE headers', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-pe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [machine, expected] of [[MACHINE_X64, EXPECTED_MACHINES.x64], [MACHINE_ARM64, EXPECTED_MACHINES.arm64], [MACHINE_X86, MACHINE_X86]]) {
    const file = path.join(dir, `sample-${machine}.exe`);
    fs.writeFileSync(file, peBytes(machine));
    assert.equal(readPeMachine(file), expected);
  }
});

test('readPeMachine rejects non-PE and truncated files', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-pe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const text = path.join(dir, 'text.exe');
  fs.writeFileSync(text, 'not a PE file');
  assert.throws(() => readPeMachine(text), /Invalid PE header offset|missing MZ header|Not a PE/);

  const truncated = path.join(dir, 'short.exe');
  fs.writeFileSync(truncated, Buffer.from('MZ'));
  assert.throws(() => readPeMachine(truncated), /missing MZ header|Not a PE/);

  const badSig = path.join(dir, 'bad.exe');
  const bytes = peBytes(MACHINE_X64);
  bytes.writeUInt32LE(0x12345678, 0x80);
  fs.writeFileSync(badSig, bytes);
  assert.throws(() => readPeMachine(badSig), /missing PE signature/);
});

test('assertPeArchitecture fails closed on missing or mislabeled binaries', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-pe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const arm = path.join(dir, 'arm64.exe');
  fs.writeFileSync(arm, peBytes(MACHINE_ARM64));
  assert.equal(assertPeArchitecture(arm, 'arm64', 'application').arch, 'arm64');
  assert.throws(
    () => assertPeArchitecture(arm, 'x64', 'application'),
    /application is arm64, expected x64 \(x64\)/
  );
  assert.throws(
    () => assertPeArchitecture(path.join(dir, 'missing.exe'), 'x64', 'helper'),
    /Expected helper is missing/
  );
});

test('normalizeWindowsArch accepts canonical names and rejects unknown architectures', () => {
  assert.equal(normalizeWindowsArch('x64'), 'x64');
  assert.equal(normalizeWindowsArch('win-x64'), 'x64');
  assert.equal(normalizeWindowsArch('ARM64'), 'arm64');
  assert.equal(normalizeWindowsArch('win-arm64'), 'arm64');
  assert.throws(() => normalizeWindowsArch('ia32'), /Unsupported Windows architecture/);
  assert.throws(() => normalizeWindowsArch(''), /Unsupported Windows architecture/);
});

test('verifyWinUIHelper checks the helper PE machine', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-helper-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const helper = path.join(dir, 'Jiran.Mica.exe');
  fs.writeFileSync(helper, peBytes(MACHINE_ARM64));
  assert.equal(verifyWinUIHelper(helper, 'arm64').arch, 'arm64');
  assert.throws(() => verifyWinUIHelper(helper, 'x64'), /WinUI helper is arm64, expected x64/);
});

test('verifyWindowsApp checks the app, WinUI helper, Koffi and Tokscale payloads', (t) => {
  for (const arch of ['x64', 'arm64']) {
    const fixture = makeAppFixture(t, { arch });
    const result = verifyWindowsApp(fixture.appDir, arch, { packageJsonPath: fixture.packageJsonPath });
    assert.equal(result.arch, arch);
    assert.equal(result.application.arch, arch);
    assert.equal(result.winui.arch, arch);
    assert.equal(result.koffi.arch, arch);
    assert.equal(result.tokscale.arch, arch);

    const wrongArch = arch === 'x64' ? 'arm64' : 'x64';
    assert.throws(
      () => verifyWindowsApp(fixture.appDir, wrongArch, { packageJsonPath: fixture.packageJsonPath }),
      /is (?:x64|arm64), expected/
    );
  }
});

test('verifyWindowsApp reports the mislabeled payload instead of only the first mismatch', (t) => {
  const fixture = makeAppFixture(t, { arch: 'arm64', machines: { koffi: MACHINE_X64 } });
  assert.throws(
    () => verifyWindowsApp(fixture.appDir, 'arm64', { packageJsonPath: fixture.packageJsonPath }),
    /koffi is x64, expected arm64/
  );
});

test('verifyWindowsApp fails when a native prebuilt is absent from the packaged app', (t) => {
  const fixture = makeAppFixture(t, { arch: 'arm64' });
  fs.rmSync(fixture.files.tokscale);
  assert.throws(
    () => verifyWindowsApp(fixture.appDir, 'arm64', { packageJsonPath: fixture.packageJsonPath }),
    /Expected tokscale is missing/
  );
});

test('parseCliArgs parses unpacked app and helper verification modes', () => {
  assert.deepEqual(
    parseCliArgs(['dist/win-arm64-unpacked', '--arch', 'arm64']),
    { positional: ['dist/win-arm64-unpacked'], options: { arch: 'arm64' } }
  );
  assert.deepEqual(
    parseCliArgs(['--winui', 'build/native/winui/Jiran.Mica.exe', '--arch=arm64']),
    { positional: [], options: { winui: 'build/native/winui/Jiran.Mica.exe', arch: 'arm64' } }
  );
  assert.throws(() => parseCliArgs(['--unknown']), /Unknown option/);
});
