'use strict';

// Window materials are drawn by the OS under the web contents, so a CSS
// backdrop-filter on a persistent surface usually blurs nothing visible but
// costs a render surface and a blur pass per element per frame. Transient
// overlays can sample the page beneath them.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const css = ['desktop', 'windows/base', 'windows/mica', 'windows/acrylic', 'macos/vibrancy', 'macos/liquid-glass']
  .map(sheet => fs.readFileSync(path.join(__dirname, '../../src/electron/renderer', sheet + '.css'), 'utf8'))
  .join('\n');

function rules(text) {
  const out = [];
  const stripped = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = re.exec(stripped)) !== null) out.push({ selector: match[1].trim(), body: match[2] });
  return out;
}

test('material modes blur only transient overlays', () => {
  const blurring = rules(css).filter((rule) => /backdrop-filter\s*:(?!\s*none)/.test(rule.body));
  assert.ok(blurring.length > 0, 'the overlay blur is still present');
  for (const rule of blurring) {
    const selectors = rule.selector.split(/,(?![^(]*\))/).map((part) => part.trim());
    for (const selector of selectors) {
      assert.match(selector, /\.(drawer-panel|popover-card)$/, `persistent surface must not blur: ${selector}`);
    }
  }
});

test('Acrylic uses one continuous tint and an opaque reading surface', () => {
  const acrylic = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/windows/acrylic.css'), 'utf8');
  assert.match(acrylic, /& \.app \{\s*background: color-mix/);
  assert.match(acrylic, /& \.sidebar \{\s*background: transparent/);
  assert.match(acrylic, /& \.main \{[^}]*background: var\(--bg\)/);
  assert.match(acrylic, /data-window-inactive.*data-window-solid.*background: var\(--acrylic-solid\)/);
  assert.match(acrylic, /forced-colors: active/);
});

test('Mica keeps its tinted persistent surfaces', () => {
  const surface = 'mica';
  for (const part of ['.sidebar', '.panel', '.hero', '.scope-commandbar']) {
    const rule = rules(css).find((entry) => entry.selector === `body[data-window-surface="${surface}"] ${part}`);
    assert.ok(rule, `${surface} ${part} rule exists`);
    assert.match(rule.body, /background:\s*color-mix/, `${surface} ${part} keeps its translucent tint`);
  }
  const strippedBreakdownRule = rules(css).find((entry) => entry.selector === `body[data-window-surface="${surface}"] .overview-breakdowns .panel`);
  assert.equal(strippedBreakdownRule, undefined, `${surface} must not strip glass card containers from overview breakdown panels`);
});

test('macOS keeps a solid canvas and limits vibrancy to the navigation pane', () => {
  const mac = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/base.css'), 'utf8');
  assert.match(mac, /--mac-sidebar:\s*light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)/i);
  assert.match(mac, /\.app \.sidebar\s*\{[^}]*background:\s*var\(--mac-sidebar\)[^}]*backdrop-filter:\s*none/);
  assert.match(mac, /\.app \.sidebar\s*\{[^}]*margin:\s*0;[^}]*border-radius:\s*0;/);
  assert.match(mac, /\.app\s*\{\s*background:\s*var\(--bg\)/);
  assert.match(css, /\[data-window-surface="vibrancy"\] \.app \.sidebar\s*\{[^}]*background:\s*color-mix/);
  assert.match(css, /\[data-window-surface="liquid-glass"\] \.main\s*\{[^}]*background:\s*var\(--bg\)/);
  assert.doesNotMatch(css, /\[data-native-glass-sidebar\][^{]*\{[^}]*transparent/);
  assert.match(mac, /\.mac-workspace > \.scope-commandbar\s*\{[^}]*grid-row:\s*2/);
  assert.match(mac, /\.mac-workspace \.main\s*\{[^}]*grid-row:\s*3[^}]*overflow-y:\s*auto/);
});

test('compact Mac windows keep the overview totals and toolbar above long content', () => {
  const mac = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/base.css'), 'utf8');
  const fixed = rules(mac).filter(rule => rule.selector.includes('.main >') && /flex-shrink:\s*0\b/.test(rule.body));
  for (const region of ['.scope-commandbar', '.hero', '.content']) {
    assert.ok(fixed.some(rule => rule.selector.includes(region)), region + ' must retain its height');
  }
});

test('Mac chart and sync tracks follow the date track and the tool panel never opens the canvas', () => {
  const mac = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/base.css'), 'utf8');
  assert.doesNotMatch(mac, /data-native-glass-tools|--tool-material-/);
  const tracks = mac.match(/\.mac-workspace :is\(([^)]*\.period-tabs[^)]*)\)\s*\{([^}]*)\}/);
  assert.ok(tracks);
  for (const group of ['.seg', '.mode-toggle-group', '.usage-header-bar .page-tabs']) {
    assert.ok(tracks[1].includes(group));
  }
  assert.match(tracks[2], /min-height:\s*var\(--mac-control\)/);
});

test('Original loads only the shared UI and desktop shell and has no transparent theme', () => {
  const renderer = path.join(__dirname, '../../src/electron/renderer');
  const html = fs.readFileSync(path.join(renderer, 'index.html'), 'utf8');
  assert.deepEqual([...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => match[1]),
    ['../../shared-ui/styles/app.css', 'desktop.css']);
  assert.doesNotMatch(css, /data-window-surface="transparent"/);
  for (const design of ['windows', 'macos']) {
    const rules = fs.readFileSync(path.join(renderer, design, 'base.css'), 'utf8');
    assert.ok(rules.includes('body[data-design="' + design + '"]'));
    assert.doesNotMatch(rules, /body\.is-(mac|win32|linux)/);
  }
});

test('Mica behavior and motion only load for the resolved Windows Mica surface', () => {
  const renderer = path.join(__dirname, '../../src/electron/renderer');
  const boot = fs.readFileSync(path.join(renderer, 'boot.js'), 'utf8');
  assert.match(boot, /if \(design === 'windows' && surface === 'mica'\) \{[^;]+import\('\.\/windows\/mica\.js'\)/);
  assert.ok(boot.indexOf('installMicaWorkspace();') < boot.indexOf("await import('../../shared-ui/app.js')"));
  const mica = fs.readFileSync(path.join(renderer, 'windows/mica.css'), 'utf8');
  assert.match(mica, /@media \(860px < width < 1008px\)/);
  assert.match(mica, /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(mica, /@media \(forced-colors: active\)/);
  assert.match(mica, /@media \(prefers-reduced-transparency: reduce\)/);
});
