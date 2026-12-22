'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const packageJson = require('../../package.json');

test('Windows installer stays one-click, current-user only', () => {
  assert.deepEqual(
    {
      oneClick: packageJson.build.nsis.oneClick,
      perMachine: packageJson.build.nsis.perMachine
    },
    {
      oneClick: true,
      perMachine: false
    }
  );
});

test('Windows release targets and artifact names cover x64 and ARM64', () => {
  assert.equal(packageJson.build.nsis.artifactName, 'Jiran-Setup-${version}-${arch}.${ext}');
  assert.equal(packageJson.build.portable.artifactName, 'Jiran-${version}-${arch}.${ext}');
  assert.deepEqual(packageJson.build.win.target, [
    { target: 'nsis', arch: ['x64', 'arm64'] },
    { target: 'portable', arch: ['x64', 'arm64'] }
  ]);
});

test('Windows dist scripts build x64 by default and ARM64 explicitly', () => {
  const scripts = packageJson.scripts;
  const electronBuilder = 'electron-builder --config scripts/electron-builder.config.js';
  assert.equal(scripts['dist:win'], `${electronBuilder} --win --x64 --publish never`);
  assert.equal(scripts['dist:win:arm64'], `${electronBuilder} --win --arm64 --publish never`);
  assert.equal(scripts['dist:win:dir'], `${electronBuilder} --win dir --x64 --publish never`);
  assert.equal(scripts['dist:win:arm64:dir'], `${electronBuilder} --win dir --arm64 --publish never`);
  assert.equal(
    scripts['dist:win:prepackaged'],
    `${electronBuilder} --prepackaged dist/win-unpacked --win nsis portable --x64 --publish never`
  );
  assert.equal(
    scripts['dist:win:arm64:prepackaged'],
    `${electronBuilder} --prepackaged dist/win-arm64-unpacked --win nsis portable --arm64 --publish never`
  );
});
