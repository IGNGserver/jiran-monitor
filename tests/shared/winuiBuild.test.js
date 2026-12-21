'use strict';

// The WinUI helper is built only on Windows, but its x64 defaults, ARM64
// parameterization, and electron-builder arch handoff are configuration: these
// tests pin them without requiring a .NET SDK or a Windows host.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const CSPROJ_PATH = path.join(ROOT, 'native', 'windows', 'Jiran.Mica', 'Jiran.Mica.csproj');
const BUILD_WINUI_PATH = path.join(ROOT, 'scripts', 'build-winui.js');

const buildWinUI = require(BUILD_WINUI_PATH);
const builderConfig = require('../../scripts/electron-builder.config');

function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function parsePropertyAssignments(xml) {
  const assignments = [];
  for (const group of xml.matchAll(/<PropertyGroup(?:\s[^>]*)?>([\s\S]*?)<\/PropertyGroup>/g)) {
    for (const match of group[1].matchAll(/<([A-Za-z_][\w.]*)([^>]*)>([^<]*)<\/\1>/g)) {
      const condition = match[2].match(/\bCondition="([^"]*)"/);
      assignments.push({
        name: match[1],
        condition: condition ? condition[1] : '',
        value: match[3].trim()
      });
    }
  }
  return assignments;
}

// Evaluate the simple equality/conjunction conditions used by the csproj, with
// MSBuild's rule that command-line global properties cannot be overridden by
// project-level assignments.
function evaluateCondition(condition, properties) {
  if (!condition.trim()) return true;
  const expanded = condition.replace(/\$\(([^)]+)\)/g, (_, name) => properties[name] ?? '');
  return expanded.split(/\s+and\s+/i).every((atom) => {
    const match = atom.trim().match(/^'([^']*)'\s*(==|!=)\s*'([^']*)'$/);
    assert.ok(match, `unsupported MSBuild condition in Jiran.Mica.csproj: ${condition}`);
    const equal = match[1].toLowerCase() === match[3].toLowerCase();
    return match[2] === '==' ? equal : !equal;
  });
}

function evaluateCsproj(xml, globalProperties = {}) {
  const properties = { ...globalProperties };
  const globalNames = new Set(Object.keys(globalProperties));
  for (const assignment of parsePropertyAssignments(xml)) {
    if (globalNames.has(assignment.name)) continue;
    if (evaluateCondition(assignment.condition, properties)) {
      properties[assignment.name] = assignment.value;
    }
  }
  return properties;
}

test('Jiran.Mica.csproj keeps x64 defaults, leaves Platform at AnyCPU, and maps ARM64 inputs', () => {
  const xml = fs.readFileSync(CSPROJ_PATH, 'utf8');
  const assignments = parsePropertyAssignments(xml);

  assert.equal(
    assignments.some((assignment) => assignment.name === 'Platform'),
    false,
    'Platform must stay untouched (AnyCPU default) so WindowsAppSDK derives NativePlatform from the RID'
  );
  for (const name of ['RuntimeIdentifier', 'PlatformTarget']) {
    const defaults = assignments.filter((assignment) => assignment.name === name);
    assert.ok(defaults.length > 0, `${name} must be defined`);
    assert.ok(
      defaults.every((assignment) => assignment.condition),
      `${name} defaults must be conditional so -r/-p global properties are respected`
    );
  }

  const defaults = evaluateCsproj(xml);
  assert.equal(defaults.RuntimeIdentifier, 'win-x64');
  assert.equal(defaults.PlatformTarget, 'x64');
  assert.equal(defaults.UseWinUI, 'true');
  assert.equal(defaults.SelfContained, 'true');
  assert.equal(defaults.WindowsAppSDKSelfContained, 'true');

  // dotnet publish -r win-arm64 sets only the RuntimeIdentifier; WinUI targets
  // prioritize PlatformTarget, so ARM64 must be inferred from the RID.
  const ridOnly = evaluateCsproj(xml, { RuntimeIdentifier: 'win-arm64' });
  assert.equal(ridOnly.RuntimeIdentifier, 'win-arm64');
  assert.equal(ridOnly.PlatformTarget, 'ARM64');

  // -p:RuntimeIdentifier=win-arm64 -p:PlatformTarget=ARM64 keeps both globals.
  const explicit = evaluateCsproj(xml, { RuntimeIdentifier: 'win-arm64', PlatformTarget: 'ARM64' });
  assert.equal(explicit.RuntimeIdentifier, 'win-arm64');
  assert.equal(explicit.PlatformTarget, 'ARM64');

  // PlatformTarget=ARM64 alone must not keep the default win-x64 RID: the
  // self-contained WindowsAppSDK payload would otherwise stay x64.
  const platformOnly = evaluateCsproj(xml, { PlatformTarget: 'ARM64' });
  assert.equal(platformOnly.RuntimeIdentifier, 'win-arm64');
  assert.equal(platformOnly.PlatformTarget, 'ARM64');

  const explicitX64 = evaluateCsproj(xml, { RuntimeIdentifier: 'win-x64', PlatformTarget: 'x64' });
  assert.equal(explicitX64.RuntimeIdentifier, 'win-x64');
  assert.equal(explicitX64.PlatformTarget, 'x64');
});

test('buildPublishArgs preserves the legacy x64 dotnet publish arguments and paths', () => {
  const output = path.join(ROOT, 'build', 'native', 'winui');
  const legacyArgs = [
    'publish',
    path.join(ROOT, 'native', 'windows', 'Jiran.Mica', 'Jiran.Mica.csproj'),
    '-c',
    'Release',
    '-o',
    output,
    '-p:BaseIntermediateOutputPath=' + path.resolve(ROOT, 'build', 'winui', 'obj') + path.sep,
    '-p:BaseOutputPath=' + path.resolve(ROOT, 'build', 'winui', 'bin') + path.sep
  ];

  assert.deepEqual(buildWinUI.buildPublishArgs({ output }), legacyArgs);
  assert.deepEqual(buildWinUI.buildPublishArgs({ arch: 'x64', output }), legacyArgs);
  assert.equal(legacyArgs.includes('-r'), false);
  assert.equal(legacyArgs.includes('-p:PlatformTarget=ARM64'), false);
});

test('buildPublishArgs maps arm64 to win-arm64/ARM64 with isolated obj/bin directories', () => {
  const nativeDir = path.join(ROOT, 'build', 'native');
  const output = path.join(nativeDir, 'winui');
  const x64Args = buildWinUI.buildPublishArgs({ arch: 'x64', output });
  const arm64Args = buildWinUI.buildPublishArgs({ arch: 'arm64', output });
  const arm64Obj = '-p:BaseIntermediateOutputPath=' + path.resolve(ROOT, 'build', 'winui-arm64', 'obj') + path.sep;
  const arm64Bin = '-p:BaseOutputPath=' + path.resolve(ROOT, 'build', 'winui-arm64', 'bin') + path.sep;

  assert.deepEqual(arm64Args, [
    'publish',
    path.join(ROOT, 'native', 'windows', 'Jiran.Mica', 'Jiran.Mica.csproj'),
    '-c',
    'Release',
    '-o',
    output,
    '-r',
    'win-arm64',
    '-p:PlatformTarget=ARM64',
    arm64Obj,
    arm64Bin
  ]);

  const objArg = (args) => args.find((arg) => arg.startsWith('-p:BaseIntermediateOutputPath='));
  const binArg = (args) => args.find((arg) => arg.startsWith('-p:BaseOutputPath='));
  assert.equal(objArg(arm64Args), arm64Obj);
  assert.equal(binArg(arm64Args), arm64Bin);
  assert.notEqual(objArg(arm64Args), objArg(x64Args));
  assert.notEqual(binArg(arm64Args), binArg(x64Args));
  assert.equal(path.basename(arm64Args[arm64Args.indexOf('-o') + 1]), 'winui');
  assert.equal(path.basename(x64Args[x64Args.indexOf('-o') + 1]), 'winui');
});

test('arm64 and x64 publish output paths stay distinct per electron-builder appOutDir', () => {
  const x64Output = path.join(ROOT, 'dist', 'win-unpacked', 'resources', 'native', 'winui');
  const arm64Output = path.join(ROOT, 'dist', 'win-arm64-unpacked', 'resources', 'native', 'winui');
  const x64Args = buildWinUI.buildPublishArgs({ arch: 'x64', output: x64Output });
  const arm64Args = buildWinUI.buildPublishArgs({ arch: 'arm64', output: arm64Output });
  const outputOf = (args) => args[args.indexOf('-o') + 1];

  assert.notEqual(outputOf(x64Args), outputOf(arm64Args));
  assert.equal(outputOf(x64Args), x64Output);
  assert.equal(outputOf(arm64Args), arm64Output);
  assert.equal(path.basename(outputOf(x64Args)), 'winui');
  assert.equal(path.basename(outputOf(arm64Args)), 'winui');
});

test('publishWinUI builds arm64 on Windows and preserves Jiran.ico/Jiran.png generation', async (t) => {
  const nativeDir = tempDir(t, 'jiran-winui-arm64-');
  const calls = [];
  const execFileSync = (command, args, options) => calls.push({ command, args, options });
  const exePath = await buildWinUI.publishWinUI(nativeDir, 'arm64', { platform: 'win32', execFileSync });
  const output = path.join(nativeDir, 'winui');

  assert.equal(exePath, path.join(output, 'Jiran.Mica.exe'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'dotnet');
  assert.deepEqual(calls[0].args, buildWinUI.buildPublishArgs({ arch: 'arm64', output }));
  assert.deepEqual(calls[0].options, { stdio: 'inherit' });

  const ico = fs.readFileSync(path.join(output, 'Jiran.ico'));
  const png = fs.readFileSync(path.join(output, 'Jiran.png'));
  assert.ok(ico.length > 22, 'Jiran.ico must contain the embedded PNG frame');
  assert.equal(ico.readUInt16LE(2), 1, 'ICO type must be icon');
  assert.equal(ico.readUInt16LE(4), 1, 'ICO must carry one frame');
  assert.ok(png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'Jiran.png must be a PNG');
  assert.ok(ico.subarray(22).equals(png), 'Jiran.ico must embed Jiran.png unchanged');
});

test('publishWinUI defaults to x64 and keeps the legacy dotnet publish command', async (t) => {
  const nativeDir = tempDir(t, 'jiran-winui-x64-');
  const calls = [];
  const execFileSync = (command, args, options) => calls.push({ command, args, options });
  const exePath = await buildWinUI.publishWinUI(nativeDir, undefined, { platform: 'win32', execFileSync });
  const output = path.join(nativeDir, 'winui');

  assert.equal(exePath, path.join(output, 'Jiran.Mica.exe'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'dotnet');
  assert.deepEqual(calls[0].args, buildWinUI.buildPublishArgs({ arch: 'x64', output }));
  assert.deepEqual(calls[0].options, { stdio: 'inherit' });
});

test('publishWinUI skips non-Windows hosts but validates the arch first', async (t) => {
  const nativeDir = tempDir(t, 'jiran-winui-skip-');
  let invoked = false;
  const execFileSync = () => { invoked = true; };

  const result = await buildWinUI.publishWinUI(nativeDir, 'arm64', { platform: 'linux', execFileSync });
  assert.equal(result, undefined);
  assert.equal(invoked, false);
  assert.equal(fs.existsSync(path.join(nativeDir, 'winui')), false);

  await assert.rejects(
    () => buildWinUI.publishWinUI(nativeDir, 'ia32', { platform: 'linux', execFileSync }),
    /Unsupported WinUI architecture "ia32"/
  );
  await assert.rejects(
    () => buildWinUI.publishWinUI(nativeDir, 'arm64', {
      platform: 'win32',
      execFileSync: () => { throw new Error('dotnet publish failed'); }
    }),
    /dotnet publish failed/
  );
});

test('build-winui CLI parses --arch forms and rejects bad arguments before touching dotnet', () => {
  assert.equal(buildWinUI.parseCliArch([]), 'x64');
  assert.equal(buildWinUI.parseCliArch(['--arch', 'arm64']), 'arm64');
  assert.equal(buildWinUI.parseCliArch(['--arch=arm64']), 'arm64');
  assert.equal(buildWinUI.parseCliArch(['--arch', 'x64']), 'x64');
  assert.equal(buildWinUI.parseCliArch(['--arch=x64']), 'x64');
  assert.equal(buildWinUI.parseCliArch(['--arch', 'ARM64']), 'arm64');
  assert.throws(() => buildWinUI.parseCliArch(['--arch', 'ia32']), /Unsupported WinUI architecture "ia32"/);
  assert.throws(() => buildWinUI.parseCliArch(['--arch']), /--arch requires a value/);
  assert.throws(() => buildWinUI.parseCliArch(['--arch=']), /--arch requires a value/);
  assert.throws(() => buildWinUI.parseCliArch(['--arch', 'arm64', '--arch=x64']), /only be specified once/);
  assert.throws(() => buildWinUI.parseCliArch(['--bogus']), /Unknown argument/);

  const failed = spawnSync(process.execPath, [BUILD_WINUI_PATH, '--arch', 'ia32'], {
    cwd: ROOT,
    encoding: 'utf8'
  });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /\[build-winui\] Unsupported WinUI architecture "ia32"/);
});

test('runCli forwards the parsed arm64 target and propagates async publish errors', async (t) => {
  const nativeDir = tempDir(t, 'jiran-winui-runcli-');
  const calls = [];
  await buildWinUI.runCli(['--arch', 'arm64'], {
    nativeDir,
    platform: 'win32',
    execFileSync: (command, args) => calls.push({ command, args })
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'dotnet');
  assert.deepEqual(
    calls[0].args,
    buildWinUI.buildPublishArgs({ arch: 'arm64', output: path.join(nativeDir, 'winui') })
  );

  await assert.rejects(
    () => buildWinUI.runCli(['--arch=arm64'], {
      nativeDir,
      platform: 'win32',
      execFileSync: () => { throw new Error('dotnet exploded'); }
    }),
    /dotnet exploded/
  );
});

test('publishWinUI resolves the host platform and execFileSync at call time', async (t) => {
  const nativeDir = tempDir(t, 'jiran-winui-mock-');
  const calls = [];
  const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...platformDescriptor, value: 'win32' });
  t.after(() => Object.defineProperty(process, 'platform', platformDescriptor));
  t.mock.method(require('node:child_process'), 'execFileSync', (command, args) => {
    calls.push({ command, args });
  });

  const exePath = await buildWinUI.publishWinUI(nativeDir, 'arm64');
  assert.equal(exePath, path.join(nativeDir, 'winui', 'Jiran.Mica.exe'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'dotnet');
  assert.deepEqual(
    calls[0].args,
    buildWinUI.buildPublishArgs({ arch: 'arm64', output: path.join(nativeDir, 'winui') })
  );
});

test('electron-builder afterPack passes the target Windows arch to publishWinUI', async (t) => {
  const appOutDir = tempDir(t, 'jiran-builder-win-');
  const calls = [];
  t.mock.method(buildWinUI, 'publishWinUI', async (...args) => { calls.push(args); });

  // builder-util Arch enum: x64 = 1, arm64 = 3. Canonical arch names are also
  // accepted for callers that already normalized the target.
  await builderConfig.afterPack({ appOutDir, electronPlatformName: 'win32', arch: 1 });
  await builderConfig.afterPack({ appOutDir, electronPlatformName: 'win32', arch: 3 });
  await builderConfig.afterPack({ appOutDir, electronPlatformName: 'win32', arch: 'x64' });
  await builderConfig.afterPack({ appOutDir, electronPlatformName: 'win32', arch: 'arm64' });

  const nativeDir = path.join(appOutDir, 'resources', 'native');
  assert.deepEqual(calls, [
    [nativeDir, 'x64'],
    [nativeDir, 'arm64'],
    [nativeDir, 'x64'],
    [nativeDir, 'arm64']
  ]);
});

test('electron-builder afterPack rejects unsupported Windows architectures without building', async (t) => {
  const appOutDir = tempDir(t, 'jiran-builder-bad-arch-');
  let invoked = false;
  t.mock.method(buildWinUI, 'publishWinUI', async () => { invoked = true; });

  await assert.rejects(
    () => builderConfig.afterPack({ appOutDir, electronPlatformName: 'win32', arch: 0 }),
    /Unsupported Windows architecture for the WinUI helper: ia32 \(context\.arch=0\)\. Expected builder-util Arch\.x64 \(1\) or Arch\.arm64 \(3\)\./
  );
  for (const arch of [2, 4, 'ia32', 'universal', undefined]) {
    await assert.rejects(
      () => builderConfig.afterPack({ appOutDir, electronPlatformName: 'win32', arch }),
      /Unsupported Windows architecture for the WinUI helper/
    );
  }
  await assert.rejects(
    () => builderConfig.afterPack({ appOutDir, electronPlatformName: 'win32' }),
    /Unsupported Windows architecture for the WinUI helper/
  );
  assert.equal(invoked, false);
});

test('electron-builder afterPack does not build the WinUI helper for Linux', async (t) => {
  const appOutDir = tempDir(t, 'jiran-builder-linux-');
  let invoked = false;
  t.mock.method(buildWinUI, 'publishWinUI', async () => { invoked = true; });

  await builderConfig.afterPack({ appOutDir, electronPlatformName: 'linux', arch: 1 });
  await builderConfig.afterPack({ appOutDir, electronPlatformName: 'linux', arch: 3 });
  assert.equal(invoked, false);
});
