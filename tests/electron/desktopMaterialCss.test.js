'use strict';

// Window materials are drawn by the OS under the web contents, so a CSS
// backdrop-filter on a persistent surface usually blurs nothing visible but
// costs a render surface and a blur pass per element per frame. Transient
// overlays and the Liquid Glass filter bar can sample the page under them.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const css = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'electron', 'renderer', 'desktop.css'), 'utf8');

const VISIBLE_PERSISTENT_BLURS = Object.freeze([
  'body[data-window-surface="transparent"] .sidebar',
  'body[data-window-surface="vibrancy"] .desktop-sync-status',
  'body[data-window-surface="liquid-glass"] .scope-commandbar'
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

test('Liquid Glass limits translucency to the native sidebar and sticky filter bar', () => {
  const liquid = rules(css).filter(({ selector }) => selector.includes('[data-window-surface="liquid-glass"]'));
  const readingSurface = liquid.find(({ selector }) => selector.endsWith(' .main'));
  assert.match(readingSurface.body, /background:\s*var\(--liquid-canvas\)/);
  assert.ok(liquid.every(({ selector }) => !/\.(hero|panel|desktop-sync-status)\b/.test(selector)));
  const translucentSidebar = liquid.find(({ selector }) => selector.endsWith(' .sidebar') && selector.includes('[data-native-glass-sidebar]'));
  assert.match(translucentSidebar.body, /background:\s*color-mix/);
  const toolbars = liquid.filter(({ selector }) => selector.endsWith(' .scope-commandbar'));
  assert.ok(toolbars.some(({ body }) => /position:\s*sticky/.test(body) && /backdrop-filter:\s*blur/.test(body)));
  assert.ok(toolbars.some(({ body }) => /background:\s*var\(--bg-elevated\)/.test(body) && /backdrop-filter:\s*none/.test(body)));
});
