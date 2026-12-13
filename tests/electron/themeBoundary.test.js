'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const renderer = path.resolve(__dirname, '../../src/electron/renderer');

test('every desktop module resolves its local dependencies, including lazy entries', () => {
  for (const file of fs.readdirSync(renderer, { recursive: true }).filter(f => f.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(renderer, file), 'utf8');
    for (const [, ref] of source.matchAll(/(?:from\s+|import\()['"](\.[^'"]+)['"]/g)) {
      const target = path.resolve(renderer, path.dirname(file), ref);
      assert.ok(fs.existsSync(target), file + ' -> ' + ref);
      const owner = file.split(path.sep);
      if (owner[0] !== 'themes' || owner.length < 3) continue;
      const dependency = path.relative(renderer, target).split(path.sep);
      if (dependency[0] === 'themes') assert.equal(dependency[1], owner[1], file + ' imports a sibling');
    }
  }
});

const { themes, themeFor } = require('../../src/electron/renderer/registry');
const { prepareTheme, windowLifetime } = require('../../src/electron/renderer/lifecycle');

test('each registered theme loads only its declared assets and disposes them once', async () => {
  assert.equal(new Set(themes.map(t => t.id)).size, themes.length);
  for (const theme of themes) {
    const loaded = [];
    const removed = [];
    const result = await prepareTheme(theme.platform || 'linux', theme.id, (file, track) => {
      assert.ok(fs.statSync(path.join(renderer, file)).isFile());
      loaded.push(file);
      track({ remove: () => removed.push(file) });
    });
    assert.equal(result.theme, theme.nativeWorkspace ? themeFor('win32', 'regular') : theme);
    assert.equal(typeof result.entry.mount, 'function');
    assert.deepEqual(loaded, theme.styles);
    result.dispose();
    result.dispose();
    assert.deepEqual(removed, theme.styles);
    if (theme.platform) assert.equal(themeFor('linux', theme.id).id, 'regular');
  }
});

test('partial stylesheet failure removes every link before mounting Classic', async t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const removed = [];
  const result = await prepareTheme('darwin', 'liquid-glass', (file, track) => {
    track({ remove: () => removed.push(file) });
    if (file.includes('themes/')) return Promise.reject(new Error('missing asset'));
  });
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(result.theme.id, 'regular');
  assert.deepEqual(removed, themeFor('darwin', 'liquid-glass').styles);
});

test('window teardown reverses installation order and immediately retires late subscriptions', () => {
  const retired = [];
  const { own, dispose } = windowLifetime();
  own(() => retired.push('styles'));
  own(() => retired.push('native'));
  dispose();
  own(() => retired.push('late'));
  dispose();
  assert.deepEqual(retired, ['native', 'styles', 'late']);
});

test('shared views do not select a desktop design or import a native adapter', () => {
  const shared = path.resolve(renderer, '../../shared-ui');
  for (const file of ['app.js', ...['core', 'views'].flatMap(dir =>
    fs.readdirSync(path.join(shared, dir)).filter(f => f.endsWith('.js')).map(f => path.join(dir, f)))]) {
    const source = fs.readFileSync(path.join(shared, file), 'utf8');
    assert.doesNotMatch(source, /dataset\??\.(?:design|windowSurface)|data-design=|micaWorkspace|anchoredFilters|workspace:view-enter|from ['"][^'"]*electron\/renderer/, file);
  }
  for (const file of ['themes/macos-liquid-glass/toolbar.js', 'platform/macos/macosFilter.js', 'platform/macos/macosPanels.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(renderer, file), 'utf8'), /\.(click|selectOption)\(/, file);
  }
});
