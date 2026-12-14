'use strict';

// Window materials are drawn by the OS under the web contents, so a CSS
// backdrop-filter on a persistent surface usually blurs nothing visible but
// costs a render surface and a blur pass per element per frame. Transient
// overlays can sample the page beneath them.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { themes } = require('../../src/electron/renderer/registry');
const readLayer = file => fs.readFileSync(path.join(__dirname, '../../src/electron/renderer', file), 'utf8');
const macLayers = id => themes.find(t => t.id === id).styles.slice(0, -1).map(readLayer).join('\n');
const css = ['desktop', 'platform/windows/base', 'themes/windows-mica/theme', 'themes/macos-liquid-glass/theme']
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
  const transientPattern = /(\.(drawer-panel|popover-card|usage-detail-pane|row-action-popover|chart-tip|mica-tooltip|toast|model-compare-bar|inline-prompt|auth-card)|\.analysis-filter-panel:not\(\.hidden\)|\.mica-sync-flyout\[popover\]|#analysis-filter-panel\[popover\]|fluent-listbox\[popover\](:popover-open)?|\.sidebar\.mica-expanded|\.app\.nav-open \.sidebar)$/;
  for (const rule of blurring) {
    const selectors = rule.selector.split(/,(?![^(]*\))/).map((part) => part.trim());
    for (const selector of selectors) {
      assert.match(selector, transientPattern, `persistent surface must not blur: ${selector}`);
    }
  }
});

test('Mica follows official WinUI 3 two-layer material hierarchy and solid fallback', () => {
  const surface = 'mica';
  const mica = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/themes/windows-mica/theme.css'), 'utf8');
  assert.match(mica, /--win-layer-default:\s*light-dark\(rgba\(255,\s*255,\s*255,\s*0\.50\),\s*rgba\(58,\s*58,\s*58,\s*0\.30\)\)/);
  assert.match(mica, /--win-card-bg:\s*light-dark\(rgba\(255,\s*255,\s*255,\s*0\.70\),\s*rgba\(255,\s*255,\s*255,\s*0\.0512\)\)/);
  assert.match(mica, /--win-control-border-top:/);
  assert.match(mica, /--win-control-border-bottom:/);
  assert.match(mica, /--win-titlebar-height:\s*32px/);
  assert.match(mica, /--win-accent-palette-dark1/);
  assert.match(mica, /--win-accent-palette-light2/);
  assert.match(mica, /--win-curve-enter:\s*cubic-bezier\(0\.05,\s*0\.95,\s*0\.15,\s*1\)/);
  assert.match(mica, /--win-curve-exit:\s*cubic-bezier\(0\.7,\s*0,\s*1,\s*0\.5\)/);
  assert.match(mica, /\.mica-sync-flyout\[popover\]/);
  assert.match(mica, /#analysis-filter-panel\[popover\]/);
  assert.match(mica, /tm-tablist fluent-tab\.active::after/);
  assert.match(mica, /scrollbar-gutter:\s*stable/);
  assert.doesNotMatch(mica, /scrollbar-width:\s*thin/);
  assert.doesNotMatch(mica, /font-weight:\s*500\b/, 'Windows Segoe UI Variable / YaHei UI avoid synthetic 500 weight');
  assert.doesNotMatch(mica, /cubic-bezier\(0,\s*0,\s*0,\s*1\)/, 'Mica uses organic Win11 exponential curves instead of abrupt 0,0,0,1');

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

test('macOS Liquid Glass (macOS 26/27) owns its shell, controls, and native slot layers cleanly', () => {
  const mac = macLayers('liquid-glass');
  const liquid = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/themes/macos-liquid-glass/theme.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/index.html'), 'utf8');

  assert.match(mac, /\.app \.sidebar\s*\{[^}]*background:\s*var\(--mac-sidebar\)[^}]*backdrop-filter:\s*none/);
  assert.match(mac, /\.nav-btn\s*\{[^}]*transition:\s*none/);
  assert.match(mac, /\.nav-btn \.nav-ico\s*\{[^}]*transition:\s*none/);
  assert.match(mac, /\.sidebar \.nav-btn\.active::before\s*\{[^}]*inset:\s*0;[^}]*width:\s*auto;[^}]*height:\s*auto;/);
  assert.match(mac, /& fluent-dropdown\s*\{[^}]*display:\s*inline-flex;[^}]*align-items:\s*center;[\s\S]*--spacingVerticalSNudge:\s*0px;[\s\S]*--spacingHorizontalMNudge:\s*0px;/);
  assert.match(mac, /\.trends-toolbar :is\(\.trends-device-filter,\s*\.trends-filter-group\)\s*\{[^}]*display:\s*grid;[^}]*gap:\s*5px/);
  assert.match(mac, /fluent-radio\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;/);
  assert.match(mac, /\.mac-workspace > \.mac-toolbar\s*\{[^}]*grid-row:\s*1;[\s\S]*min-height:\s*52px/);
  assert.match(mac, /\.scope-commandbar\[data-single-device\] \.device-filter\s*\{\s*display:\s*none;\s*\}/);
  assert.match(mac, /\.mac-workspace \.main\s*\{[^}]*grid-row:\s*2[^}]*overflow-y:\s*auto/);
  assert.match(mac, /@container mac-content \(width >= 820px\)/);
  assert.match(mac, /& \.panel-head-action\s*\{[^}]*height:\s*28px/);
  assert.match(mac, /fluent-switch::part\(checked-indicator\)\s*\{[^}]*radial-gradient/);
  assert.match(html, /id="streamStatusText"\s+data-i18n="status\.offline"/);

  // liquid-glass/theme.css owns complete macOS 26/27 Liquid Glass scale,
  // Finder/Notes-style neutral active sidebar selection (no glass-on-glass),
  // achromatic macOS 26 floating glass with elevated shadow + 22px gutter mask,
  // regular-fallback neutral lift, scroll-edge nav mask, reduced-transparency
  // floating silhouette, edge-to-edge macOS 27 sidebar, capsule dropdowns, and
  // all 31 native slots.
  assert.match(liquid, /--mac-control:\s*32px/);
  assert.match(liquid, /--mac-control-form:\s*28px/);
  assert.match(liquid, /--mac-card:\s*14px/);
  assert.match(liquid, /--mac-seg-radius:\s*999px/);
  assert.match(liquid, /--mac-dropdown-radius:\s*999px/);
  assert.match(liquid, /--mac-sidebar-selected:\s*light-dark\(rgb\(0 0 0 \/ 0\.085\),\s*rgb\(255 255 255 \/ 0\.14\)\)/);
  assert.doesNotMatch(liquid, /--mac-sidebar-selected:[^;]*--mac-system-accent/, 'macOS 26/27 sidebar selection stays neutral (no accent wash)');
  assert.match(liquid, /& \.sidebar \.nav-btn\.active::before\s*\{\s*box-shadow:\s*none;\s*\}/);
  assert.match(liquid, /&\[data-window-inactive\]\s*\{[^}]*--mac-sidebar-selected:/);
  assert.match(liquid, /& \.sidebar \.nav\[data-scrolled-top\]/);
  assert.match(liquid, /& \.sidebar \.nav\[data-scrolled-bottom\]/);
  assert.match(liquid, /& fluent-dropdown\s*\{[^}]*border-radius:\s*var\(--mac-dropdown-radius\)/);
  assert.match(liquid, /& :is\(\.seg,\s*\.mode-toggle-group,\s*\.period-tabs,\s*tm-tablist\.page-tabs\)/);
  assert.match(liquid, /\[data-window-surface="liquid-glass"\][\s\S]*& \.main\s*\{\s*background:\s*var\(--bg\)/);
  assert.match(liquid, /\[data-window-surface="liquid-glass"\]\[data-native-glass-sidebar\] \.app\s*\{[^}]*background:\s*transparent/);
  assert.match(liquid, /\[data-macos-gen="26"\] \.app \.mac-workspace\s*\{[^}]*z-index:\s*1/);
  assert.match(liquid, /\[data-macos-gen="26"\] \.app \.sidebar\s*\{[^}]*z-index:\s*2;[^}]*margin:\s*10px;[^}]*border-radius:\s*16px;[\s\S]*0 0 0 22px var\(--bg\)/);
  assert.match(liquid, /\[data-macos-gen="26"\]\[data-native-glass-sidebar\] \.app \.sidebar\s*\{[^}]*background:\s*transparent/);
  assert.doesNotMatch(liquid, /\[data-macos-gen="26"\][^}]*--mac-system-accent/, 'macOS 26 floating glass sidebar must stay achromatic without an artificial accent wash');
  assert.match(liquid, /\[data-macos-gen="26"\]\[data-native-glass-sidebar\]\[data-native-glass-sidebar-mode="regular-fallback"\] \.app \.sidebar\s*\{[^}]*background:\s*light-dark\(/);
  assert.match(liquid, /\[data-macos-gen="27"\] \.app \.sidebar\s*\{[^}]*margin:\s*0;[^}]*border-radius:\s*0;/);
  assert.match(liquid, /\[data-macos-gen="27"\]\[data-native-glass-sidebar\] \.app \.sidebar\s*\{[^}]*background:/);
  assert.match(liquid, /\[data-macos-gen="27"\]\[data-native-glass-sidebar\]:not\(\[data-window-inactive\]\) \.app \.sidebar/);
  assert.match(liquid, /prefers-reduced-transparency: reduce[\s\S]*\[data-macos-gen="26"\] \.app \.sidebar\s*\{[^}]*margin:\s*10px;[^}]*border-radius:\s*16px;/);
  assert.match(readLayer('themes/macos-liquid-glass/sidebar.js'), /nativeGlassSidebarMode/);
  assert.match(readLayer('themes/macos-liquid-glass/sidebar.js'), /data-scrolled-top/);
  assert.doesNotMatch(liquid.replace(/\/\*[\s\S]*?\*\//g, ''), /visibility:\s*hidden/, 'native slot placeholders must use opacity: 0 so -webkit-app-region: no-drag stays intact');
  for (const slot of ['periods', 'calendar', 'refresh', 'device', 'usage', 'filter']) {
    assert.match(liquid, new RegExp(`data-native-glass-fallback-${slot}`));
  }
  for (const slot of [
    'comparebar', 'periods', 'usage', 'activity', 'heatmap', 'columns', 'sync',
    'calendar', 'refresh', 'navigation', 'filter', 'device', 'provider', 'usagesort', 'modelsort',
    'trenddevice', 'trendrange', 'trendmetric', 'trendstack', 'language', 'theme',
    'currency', 'surface', 'motion', 'channel', 'style27', 'compare', 'login', 'hidden', 'tray', 'insecure'
  ]) {
    assert.match(liquid, new RegExp(`data-native-glass-${slot}`));
  }
});

test('compact Mac windows keep the overview totals and toolbar above long content', () => {
  const mac = macLayers('liquid-glass');
  const fixed = rules(mac).filter(rule => rule.selector.includes('.main >') && /flex-shrink:\s*0\b/.test(rule.body));
  for (const region of ['.scope-commandbar', '.hero', '.content']) {
    assert.ok(fixed.some(rule => rule.selector.includes(region)), region + ' must retain its height');
  }
});

test('Mac toolbar tabs use Large control height while in-card tracks stay in DOM and never open tool canvas', () => {
  const mac = macLayers('liquid-glass');
  assert.doesNotMatch(mac, /data-native-glass-tools|--tool-material-/);
  const toolbarTracks = mac.match(/\.mac-workspace :is\(([^)]*\.period-tabs[^)]*)\)\s*\{([^}]*)\}/);
  assert.ok(toolbarTracks);
  assert.ok(toolbarTracks[1].includes('.usage-header-bar .page-tabs'));
  assert.match(toolbarTracks[2], /min-height:\s*var\(--mac-control\)/);
  const segmentedTracks = mac.match(/& :is\(([^)]*\.seg[^)]*\.mode-toggle-group[^)]*)\)\s*\{([^}]*)\}/);
  assert.ok(segmentedTracks, 'in-card segmented tracks share one capsule track definition');
  assert.match(mac, /\.sidebar \.nav-btn\.active::before\s*\{/);
  assert.match(mac, /\.nav-btn \.nav-ico\s*\{[^}]*width:\s*16px/);
  assert.match(mac, /\.nav-group-label\s*\{[^}]*display:\s*block/);
});

test('macOS toolbar mounts all Liquid Glass slots with scroll handoff and omits sidebar/page-switch animations', () => {
  const renderer = path.join(__dirname, '../../src/electron/renderer');
  const toolbar = readLayer('platform/macos/workspace.js') + readLayer('themes/macos-liquid-glass/toolbar.js');
  const panels = fs.readFileSync(path.join(renderer, 'platform/macos/macosPanels.js'), 'utf8');
  const motion = fs.readFileSync(path.join(renderer, 'platform/macos/macosMotion.js'), 'utf8');
  const boot = fs.readFileSync(path.join(renderer, 'boot.js'), 'utf8');
  const fluent = fs.readFileSync(path.join(__dirname, '../../src/shared-ui/core/fluent.js'), 'utf8');
  for (const group of ['switches', 'choices', 'popups']) {
    assert.match(toolbar, new RegExp(`\\.\\.\\.Object\\.keys\\(${group}\\)`));
  }
  assert.match(toolbar, /\.trends-toolbar \[data-analysis-toggle\]/);
  assert.match(toolbar, /toolbar\.className = 'mac-toolbar'/);
  assert.match(toolbar, /data-single-device/);
  assert.match(toolbar, /function scheduleReport\(/);
  assert.match(toolbar, /requestAnimationFrame\(\(\) => flushReport\(false\)\)/);
  assert.match(toolbar, /addEventListener\('scrollend'/);
  assert.match(toolbar, /export function installMacSidebarFooter\(/);
  assert.doesNotMatch(toolbar, /:focus-visible\)/, 'keyboard focus must not tear down native floating chrome');
  assert.match(motion, /prefers-reduced-motion: reduce/);
  assert.match(motion, /pseudoElement:\s*'::before'/);
  assert.doesNotMatch(motion, /windowSurface/);
  assert.match(panels, /nativeOverlays = true/);
  assert.doesNotMatch(motion, /primaryNav|installSidebarSpring|translateY/, 'macOS sidebar and page switches must not play non-native spring or slide animations');
  assert.doesNotMatch(motion, /translateY|translate3d|scale\(/, 'macOS settings switches must not animate vertically');
  assert.doesNotMatch(fluent, /windowSurface|dataset\?\.design/, 'shared Fluent view enter animation must stay disabled on macOS');
  assert.match(boot, /urlParams\.get\('macosGen'\)/);
  assert.equal(require('../../src/electron/renderer/themes/macos-liquid-glass/index').presentation.enterView, false);
  assert.match(readLayer('themes/macos-liquid-glass/sidebar.js'), /window\.addEventListener\('focus',\s*\(\) => reportLayout\(true\)\)/);
});

test('Classic loads only the shared UI and desktop shell and has no retired transparent/acrylic/vibrancy rules', () => {
  const renderer = path.join(__dirname, '../../src/electron/renderer');
  const html = fs.readFileSync(path.join(renderer, 'index.html'), 'utf8');
  assert.deepEqual([...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => match[1]),
    ['../../shared-ui/styles/app.css', 'desktop.css']);
  assert.doesNotMatch(css, /data-window-surface="(transparent|acrylic|vibrancy)"/);
  assert.deepEqual(themes.find(t => t.id === 'regular').styles, []);
  for (const file of new Set(themes.flatMap(t => t.styles))) {
    assert.doesNotMatch(readLayer(file), /body\.is-(mac|win32|linux)/);
  }
});

test('Mica behavior and motion only load for the resolved Windows Mica surface', () => {
  const renderer = path.join(__dirname, '../../src/electron/renderer');
  const boot = fs.readFileSync(path.join(renderer, 'boot.js'), 'utf8');
  assert.equal(themes.find(t => t.id === 'mica').platform, 'win32');
  assert.ok(boot.indexOf('entry.mount(') < boot.indexOf("await import('../../shared-ui/app.js')"));
  assert.match(boot, /--win-accent-palette-/);
  const mica = fs.readFileSync(path.join(renderer, 'themes/windows-mica/theme.css'), 'utf8');
  assert.match(mica, /@media \(860px < width < 1008px\)/);
  assert.match(mica, /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(mica, /@media \(forced-colors: active\)/);
  assert.match(mica, /@media \(prefers-reduced-transparency: reduce\)/);
});

test('macOS 27 uses opaque navigation without losing native controls', () => {
  const renderer = file => fs.readFileSync(path.join(__dirname, '../../src/electron/renderer', file), 'utf8');
  const liquid = renderer('themes/macos-liquid-glass/theme.css');
  const style = liquid.split('body[data-window-surface="liquid-glass"][data-macos27-style] {')[1];
  assert.match(style, /\.main > \.topbar #menuToggle:focus-within\s*\{\s*display: inline-flex/);
  assert.match(style, /\.sidebar:focus-within:has\(\+ \.mac-workspace\)\s*\{\s*visibility: visible/);
  assert.match(style, /@media \(width > 860px\)\s*\{[^{]*& \.app > \.main\s*\{\s*overflow-anchor: none/);
  assert.match(style, /\.mac-workspace:not\(:has\(\.usage-header-bar\)\)::after,[^{]+\.topbar::after\s*\{[^}]*background: none;[^}]*border-top: var\(--mac-hairline\)/);
  assert.match(style, /\.mac-workspace \.usage-header-bar\s*\{[^}]*background: var\(--bg\);/);
  assert.match(style, /--mac-sidebar: light-dark\(#[\da-f]{6}, #[\da-f]{6}\)/);
  assert.match(style, /\.app \.sidebar\s*\{[^}]*background: var\(--mac-sidebar\);[^}]*backdrop-filter: none/);
  assert.match(style, /\.mac-toolbar > \.scope-commandbar\s*\{[^}]*flex: 1 0 100%/);
  assert.match(renderer('themes/macos-liquid-glass/sidebar.js'), /!opaque\.matches && !body\.hasAttribute\('data-macos27-style'\)/);
  assert.match(renderer('themes/macos-liquid-glass/toolbar.js'), /!compact && !split && !body\.hasAttribute\('data-native-glass-sidebar'\)/);
  assert.match(style, /\.desktop-setting-switch-row > fluent-switch\s*\{[^}]*width: 54px;[^}]*height: 24px;/);
  assert.match(style, /\.mac-workspace \.model-toolbar\s*\{[^}]*position: sticky;/);
  assert.match(style, /@container model-tools scroll-state\(stuck: top\)[^{]*\{\s*&::after\s*\{[^}]*border-bottom: var\(--mac-hairline\) solid var\(--mac-scroll-divider\)/);
  assert.match(style, /\.main \.trends-toolbar\s*\{[^}]*position: sticky;[^}]*top: var\(--mac-compact-title, 0px\)/);
  assert.match(style, /\[data-mac-pinned-trends\][\s\S]*?scroll-padding-top: calc\([^;]+--mac-tools-height/);
  assert.match(style, /\.mac-workspace\[data-scrolled\] \.trends-toolbar::after,[^{]+\.topbar\[data-scrolled\]\) \.trends-toolbar::after\s*\{[^}]*border-bottom-color: var\(--mac-scroll-divider\)/);
  assert.match(style, /\.main fluent-dropdown\s*\{[^}]*background: var\(--mac-track\);[^}]*box-shadow: none/);
  assert.match(liquid, /data-native-glass-style27\] fluent-switch\[name="macos27Style"\]/);
});

test('split disclosures restore their full height and indicator before scroll restoration', () => {
  const [other, split] = readLayer('themes/macos-liquid-glass/theme.css')
    .split('body[data-window-surface="liquid-glass"][data-macos27-style] {');
  assert.doesNotMatch(other, /data-restored-open/);
  const restore = rules(split).find(rule => rule.selector.includes('[data-restored-open]::details-content'));
  assert.ok(restore);
  assert.match(restore.selector, /summary::before/);
  assert.match(restore.selector, /\.usage-row-chevron/);
  assert.match(restore.selector, /\.ui-icon/);
  assert.match(restore.body, /transition:\s*none\b/);
  assert.match(split, /::details-content\s*\{[^}]*transition:\s*height\b/, 'manual disclosure retains motion');
});

test('split macOS reading surfaces stay opaque and fallback controls do not resample the page', () => {
  const style = readLayer('themes/macos-liquid-glass/theme.css')
    .split('body[data-window-surface="liquid-glass"][data-macos27-style] {')[1];
  assert.match(style, /:is\(\.hero, [^)]*\.panel,[^)]*\)\s*\{[^}]*background: var\(--bg-elevated\);[^}]*box-shadow: none/);
  for (const selector of ['.settings-form .drawer-actions', '.chart-tip', '.row-action-popover', '#analysis-filter-panel[popover]']) {
    const rule = style.slice(style.indexOf(selector)).split('}')[0];
    assert.match(rule, /background: var\(--bg-elevated\);/);
    assert.match(rule, /backdrop-filter: none;/);
  }
  assert.match(style, /\.model-workspace-table input\[data-compare-model\]\s*\{[^}]*accent-color: var\(--mac-system-accent\)/);
  assert.match(readLayer('platform/macos/content.css'), /&:where\(:not\(\[data-macos27-style\]\)\)\s*\{\s*& \.model-compare-bar\s*\{[^}]+\}\s*& \.model-workspace-table input\[data-compare-model\]\s*\{\s*appearance: none/);
});
