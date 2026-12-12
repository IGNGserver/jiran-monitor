'use strict';

// Window materials are drawn by the OS under the web contents, so a CSS
// backdrop-filter on a persistent surface usually blurs nothing visible but
// costs a render surface and a blur pass per element per frame. Transient
// overlays can sample the page beneath them.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const css = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'electron', 'renderer', 'desktop.css'), 'utf8');

const VISIBLE_PERSISTENT_BLURS = Object.freeze([
  'body[data-window-surface="transparent"] .sidebar',
  'body[data-window-surface="vibrancy"] .desktop-sync-status'
]);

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
      if (VISIBLE_PERSISTENT_BLURS.includes(selector)) continue;
      assert.match(selector, /\.(drawer-panel|popover-card)$/, `persistent surface must not blur: ${selector}`);
    }
  }
});

test('the blurs that are visible are still there', () => {
  const styles = rules(css);
  for (const selector of VISIBLE_PERSISTENT_BLURS) {
    assert.ok(styles.some((rule) => rule.selector === selector && /backdrop-filter:\s*blur\(/.test(rule.body)),
      `${selector} keeps its blur`);
  }
});

test('whole-window materials tint their persistent surfaces', () => {
  for (const surface of ['mica', 'acrylic', 'transparent', 'vibrancy']) {
    for (const part of ['.sidebar', '.panel', '.hero', '.scope-commandbar']) {
      const rule = rules(css).find((entry) => entry.selector === `body[data-window-surface="${surface}"] ${part}`);
      assert.ok(rule, `${surface} ${part} rule exists`);
      assert.match(rule.body, /background:\s*color-mix/, `${surface} ${part} keeps its translucent tint`);
    }
    const strippedBreakdownRule = rules(css).find((entry) => entry.selector === `body[data-window-surface="${surface}"] .overview-breakdowns .panel`);
    assert.equal(strippedBreakdownRule, undefined, `${surface} must not strip glass card containers from overview breakdown panels`);
  }
});

test('Liquid Glass keeps the reading surface opaque and scope controls outside its scrollport', () => {
  const liquid = rules(css).filter(({ selector }) => selector.includes('[data-window-surface="liquid-glass"]'));
  const readingSurface = liquid.find(({ selector }) => selector.endsWith(' .main'));
  assert.match(readingSurface.body, /background:\s*var\(--liquid-canvas\)/);
  assert.ok(liquid.every(({ selector }) => !/\.(hero|panel|desktop-sync-status)\b/.test(selector)));
  assert.ok(!liquid.some(rule => rule.selector.includes('[data-native-glass-sidebar]') && /transparent/.test(rule.body)));
  assert.ok(!liquid.some(rule => rule.selector.endsWith(' .scope-commandbar') && /position:\s*sticky/.test(rule.body)));
  const mac = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos.css'), 'utf8');
  assert.match(mac, /--mac-sidebar:\s*light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)/i);
  assert.match(mac, /\.app \.sidebar\s*\{[^}]*background:\s*var\(--mac-sidebar\)[^}]*backdrop-filter:\s*none/);
  assert.match(mac, /\.app\s*\{\s*background:\s*var\(--bg\)/);
  assert.match(mac, /\.mac-workspace > \.scope-commandbar\s*\{[^}]*grid-row:\s*2/);
  assert.match(mac, /\.mac-workspace \.main\s*\{[^}]*grid-row:\s*3[^}]*overflow-y:\s*auto/);
});

test('Mac chart and sync tracks follow the date track and the tool panel never opens the canvas', () => {
  const mac = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos.css'), 'utf8');
  assert.doesNotMatch(mac, /data-native-glass-tools|--tool-material-/);
  const tracks = mac.match(/\.mac-workspace :is\(([^)]*\.period-tabs[^)]*)\)\s*\{([^}]*)\}/);
  assert.ok(tracks);
  for (const group of ['.seg', '.mode-toggle-group', '.usage-header-bar .page-tabs']) {
    assert.ok(tracks[1].includes(group));
  }
  assert.match(tracks[2], /min-height:\s*var\(--mac-control\)/);
});
