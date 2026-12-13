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
  const transientPattern = /(\.(drawer-panel|popover-card|usage-detail-pane|row-action-popover|chart-tip|mica-tooltip)|fluent-listbox\[popover\](:popover-open)?|\.sidebar\.(mica|acrylic)-expanded|\.app\.nav-open \.sidebar)$/;
  for (const rule of blurring) {
    const selectors = rule.selector.split(/,(?![^(]*\))/).map((part) => part.trim());
    for (const selector of selectors) {
      assert.match(selector, transientPattern, `persistent surface must not blur: ${selector}`);
    }
  }
});

test('Acrylic uses full-height Win10 split shell, unified tokens, 2px controls and no Win11/Liquid leaks', () => {
  const acrylic = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/windows/acrylic.css'), 'utf8');
  assert.match(acrylic, /& \.app \{\s*background: color-mix/);
  assert.match(acrylic, /& \.sidebar \{[^}]*background: transparent/);
  assert.match(acrylic, /& \.main \{[^}]*height: 100%[^}]*background: var\(--bg\)/);
  assert.match(acrylic, /& \.desktop-window-strip \{[^}]*height: 32px/);
  assert.match(acrylic, /--win10-control-radius:\s*2px/);
  assert.match(acrylic, /--colorBrandBackground:\s*var\(--accent-fill\)/);
  assert.match(acrylic, /data-window-inactive[\s\S]*?data-window-solid[^}]*background: var\(--acrylic-solid\)/);
  assert.match(acrylic, /forced-colors: active/);
  assert.doesNotMatch(acrylic, /font-weight:\s*500\b/, 'Win10 Segoe UI / YaHei UI have no 500 weight');
  assert.doesNotMatch(acrylic, /checked-indicator/, 'Win10 ToggleSwitch stays flat without specular glass gradients');
});

test('Mica follows official WinUI 3 two-layer material hierarchy and solid fallback', () => {
  const surface = 'mica';
  const mica = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/windows/mica.css'), 'utf8');
  assert.match(mica, /--win-layer-default:\s*light-dark\(rgba\(255,\s*255,\s*255,\s*0\.50\),\s*rgba\(58,\s*58,\s*58,\s*0\.30\)\)/);
  assert.match(mica, /--win-card-bg:\s*light-dark\(rgba\(255,\s*255,\s*255,\s*0\.70\),\s*rgba\(255,\s*255,\s*255,\s*0\.0512\)\)/);
  assert.match(mica, /--win-control-border-top:/);
  assert.match(mica, /--win-control-border-bottom:/);
  assert.match(mica, /--win-titlebar-height:\s*32px/);
  assert.doesNotMatch(mica, /scrollbar-width:\s*thin/);

  const sidebarRule = rules(mica).find((entry) => entry.selector === `body[data-window-surface="${surface}"] .sidebar`);
  assert.ok(sidebarRule, 'mica .sidebar rule exists');
  assert.match(sidebarRule.body, /background:\s*transparent/);

  const mainRule = rules(mica).find((entry) => entry.selector === `body[data-window-surface="${surface}"] .main`);
  assert.ok(mainRule, 'mica .main rule exists');
  assert.match(mainRule.body, /background:\s*var\(--win-layer-default\)/);

  for (const part of ['.panel', '.hero']) {
    const rule = rules(mica).find((entry) => entry.selector === `body[data-window-surface="${surface}"] ${part}`);
    assert.ok(rule, `${surface} ${part} rule exists`);
    assert.match(rule.body, /background:\s*var\(--win-card-bg\)/, `${surface} ${part} uses CardBackgroundFillColorDefault`);
  }

  const commandBarRule = rules(mica).find((entry) => entry.selector === `body[data-window-surface="${surface}"] .scope-commandbar`);
  assert.ok(commandBarRule, 'mica .scope-commandbar rule exists');
  assert.match(commandBarRule.body, /background:\s*transparent/);

  assert.match(mica, /body\[data-window-surface="mica"\]\[data-window-solid\]/);
  const strippedBreakdownRule = rules(css).find((entry) => entry.selector === `body[data-window-surface="${surface}"] .overview-breakdowns .panel`);
  assert.equal(strippedBreakdownRule, undefined, `${surface} must not strip glass card containers from overview breakdown panels`);
});

test('macOS keeps a solid canvas, vibrancy sidebar, and dual-gen Liquid Glass sidebar', () => {
  const mac = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/base.css'), 'utf8');
  const liquid = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/liquid-glass.css'), 'utf8');
  assert.match(mac, /--mac-sidebar:\s*light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)/i);
  assert.match(mac, /\.app \.sidebar\s*\{[^}]*background:\s*var\(--mac-sidebar\)[^}]*backdrop-filter:\s*none/);
  assert.match(mac, /\.app \.sidebar\s*\{[^}]*margin:\s*0;[\s\S]*border-radius:\s*0;/);
  assert.match(mac, /\.app\s*\{\s*background:\s*var\(--bg\)/);
  assert.match(css, /\[data-window-surface="vibrancy"\] \.app \.sidebar\s*\{[^}]*background:\s*color-mix/);
  assert.match(liquid, /\[data-window-surface="liquid-glass"\] \.main\s*\{[^}]*background:\s*var\(--bg\)/);
  assert.match(liquid, /\[data-window-surface="liquid-glass"\]\[data-native-glass-sidebar\] \.app\s*\{[^}]*background:\s*transparent/);
  assert.match(liquid, /\[data-macos-gen="26"\] \.app \.sidebar\s*\{[^}]*margin:\s*10px 0 10px 10px;[^}]*border-radius:\s*16px;[^}]*corner-shape:\s*squircle/);
  assert.match(liquid, /\[data-macos-gen="27"\] \.app \.sidebar\s*\{[^}]*margin:\s*0;[^}]*border-radius:\s*0;/);
  assert.match(liquid, /\[data-macos-gen="27"\]\[data-native-glass-sidebar\] \.app \.sidebar\s*\{[^}]*background:\s*var\(--mac-sidebar\)/);
  assert.match(liquid, /data-native-glass-fallback-periods/);
  assert.match(liquid, /data-native-glass-fallback-usage/);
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

test('Mac tabs share a measured slot and sidebar links have a full-width text selection', () => {
  const mac = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/base.css'), 'utf8');
  assert.doesNotMatch(mac, /data-native-glass-tools|--tool-material-/);
  const toolbarTracks = mac.match(/\.mac-workspace :is\(([^)]*\.period-tabs[^)]*)\)\s*\{([^}]*)\}/);
  assert.ok(toolbarTracks);
  assert.ok(toolbarTracks[1].includes('.usage-header-bar .page-tabs'));
  assert.match(toolbarTracks[2], /min-height:\s*var\(--mac-control\)/);
  const segmentedTracks = mac.match(/& :is\(([^)]*\.seg[^)]*\.mode-toggle-group[^)]*)\)\s*\{([^}]*)\}/);
  assert.ok(segmentedTracks, 'in-card segmented tracks share one capsule track definition');
  assert.match(mac, /\.sidebar \.nav-btn\.active\s*\{[^}]*background:\s*var\(--mac-sidebar-selected\)/);
  assert.match(mac, /\.sidebar \.nav-btn\.active::before\s*\{[^}]*content:\s*none/);
  assert.match(mac, /\.nav-group-label, & \.nav-btn \.nav-ico\s*\{[^}]*display:\s*none/);
  assert.match(mac, /--mac-control:\s*38px/);
  assert.match(segmentedTracks[2], /min-height:\s*var\(--mac-control\)/);
});

test('macOS coalesces native control updates, excludes clipped slots and leaves tracking to the system', () => {
  const renderer = path.join(__dirname, '../../src/electron/renderer');
  const toolbar = fs.readFileSync(path.join(renderer, 'macosToolbar.js'), 'utf8');
  const motion = fs.readFileSync(path.join(renderer, 'macosMotion.js'), 'utf8');
  const boot = fs.readFileSync(path.join(renderer, 'boot.js'), 'utf8');
  assert.match(toolbar, /if \(!visible\(control, slot === 'compare'\)\) continue/);
  assert.match(toolbar, /bounds.top >= readingTop/);
  assert.match(toolbar, /if \(visible\(field\)\) addPopup/);
  assert.doesNotMatch(motion, /installSegmentedSpring/);
  assert.match(toolbar, /function scheduleReport\(/);
  assert.match(toolbar, /requestAnimationFrame\(\(\) => flushReport\(false\)\)/);
  assert.match(toolbar, /export function installMacSidebarFooter\(/);
  assert.doesNotMatch(toolbar, /:focus-visible\)/, 'keyboard focus must not tear down native floating chrome');
  assert.match(motion, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(motion, /translateY|pseudoElement/);
  assert.match(motion, /settings-section-change/);
  assert.match(boot, /urlParams\.get\('macosGen'\)/);
  assert.match(boot, /installMacSidebarFooter\(\)/);
  assert.match(boot, /installMacMotion\(\)/);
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
