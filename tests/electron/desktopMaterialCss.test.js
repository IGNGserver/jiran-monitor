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
  const transientPattern = /(\.(drawer-panel|popover-card|usage-detail-pane|row-action-popover|chart-tip|mica-tooltip|acrylic-tooltip|toast|model-compare-bar|inline-prompt|auth-card)|\.analysis-filter-panel:not\(\.hidden\)|\.mica-sync-flyout\[popover\]|#analysis-filter-panel\[popover\]|fluent-listbox\[popover\](:popover-open)?|\.sidebar\.(mica|acrylic)-expanded|\.app\.nav-open \.sidebar)$/;
  for (const rule of blurring) {
    const selectors = rule.selector.split(/,(?![^(]*\))/).map((part) => part.trim());
    for (const selector of selectors) {
      assert.match(selector, transientPattern, `persistent surface must not blur: ${selector}`);
    }
  }
});

test('Acrylic uses full-height Win10 split shell, unified tokens, 2px controls and no Win11/Liquid leaks', () => {
  const acrylic = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/windows/acrylic.css'), 'utf8');
  const boot = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/boot.js'), 'utf8');
  assert.match(acrylic, /& \.app \{\s*background: color-mix/);
  assert.match(acrylic, /& \.sidebar \{[^}]*background: transparent/);
  assert.match(acrylic, /& \.main \{[^}]*height: 100%[^}]*background: var\(--bg\)/);
  assert.match(acrylic, /& \.desktop-window-strip \{[^}]*height: 32px/);
  assert.match(acrylic, /--win10-control-radius:\s*2px/);
  assert.match(acrylic, /--colorBrandBackground:\s*var\(--accent-fill\)/);
  assert.match(acrylic, /& \.nav-btn\.active::before \{[^}]*width:\s*4px;[^}]*height:\s*24px;[^}]*border-radius:\s*0/);
  assert.match(acrylic, /& fluent-dropdown \{[^}]*border:\s*2px solid var\(--win10-control-border\)[\s\S]*--strokeWidthThin:\s*0px[\s\S]*--colorCompoundBrandStroke:\s*transparent/);
  assert.match(acrylic, /& fluent-option \{[^}]*--colorNeutralBackground1:\s*transparent[\s\S]*background-color:\s*transparent/);
  assert.match(acrylic, /& fluent-option:is\(:state\(selected\)/);
  assert.match(acrylic, /& \.acrylic-sync-body \{[^}]*grid-template-rows:\s*0fr/);
  assert.match(acrylic, /& \.desktop-sync-status\.acrylic-sync-open \.acrylic-sync-body \{[^}]*grid-template-rows:\s*1fr/);
  assert.match(acrylic, /& \.range-calendar \{/);
  assert.match(acrylic, /data-window-inactive[\s\S]*?data-window-solid[^}]*background: var\(--acrylic-solid\)/);
  assert.match(acrylic, /forced-colors: active/);
  assert.doesNotMatch(acrylic, /font-weight:\s*500\b/, 'Win10 Segoe UI / YaHei UI have no 500 weight');
  assert.doesNotMatch(acrylic, /checked-indicator/, 'Win10 ToggleSwitch stays flat without specular glass gradients');
  assert.match(boot, /if \(design === 'windows' && surface === 'acrylic'\) \{[\s\S]*import\('\.\/windows\/acrylic\.js'\)[\s\S]*import\('\.\/rangeCalendar\.js'\)/);
  assert.ok(boot.indexOf('installAcrylicMotion({ installRangeCalendar });') < boot.indexOf("await import('../../shared-ui/app.js')"));
});

test('Mica follows official WinUI 3 two-layer material hierarchy and solid fallback', () => {
  const surface = 'mica';
  const mica = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/windows/mica.css'), 'utf8');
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

test('macOS separates classic Vibrancy (macOS 15) and Liquid Glass (macOS 26/27) cleanly across CSS layers', () => {
  const mac = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/base.css'), 'utf8');
  const vibrancy = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/vibrancy.css'), 'utf8');
  const liquid = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/liquid-glass.css'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/index.html'), 'utf8');

  // base.css stays surface-agnostic and never leaks Liquid Glass selectors.
  assert.doesNotMatch(mac, /data-window-surface="liquid-glass"/);
  assert.doesNotMatch(mac, /data-macos-gen/);
  assert.doesNotMatch(mac, /data-native-glass-/);
  assert.match(mac, /\.app \.sidebar\s*\{[^}]*background:\s*var\(--mac-sidebar\)[^}]*backdrop-filter:\s*none/);
  assert.match(mac, /\.sidebar \.nav-btn\.active\s*\{[^}]*background:\s*var\(--mac-sidebar-selected\)/);
  assert.match(mac, /\.nav-btn\s*\{[^}]*transition:\s*none/);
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

  // vibrancy.css owns complete macOS 15 Sequoia proportions, classic segmented
  // dividers, borderless toolbar icon buttons, frosted secondary Settings rail,
  // and Sequoia DOM overlay styling without Liquid Glass droplet morphs.
  assert.match(vibrancy, /--mac-control:\s*28px/);
  assert.match(vibrancy, /--mac-control-form:\s*24px/);
  assert.match(vibrancy, /--mac-card:\s*10px/);
  assert.match(vibrancy, /--mac-seg-radius:\s*7px/);
  assert.match(vibrancy, /--mac-glint:\s*none/);
  assert.match(vibrancy, /--classic-selection:\s*oklch\(from var\(--mac-system-accent\)/);
  assert.match(vibrancy, /:not\(:first-child\)::after\s*\{[^}]*width:\s*1px;[^}]*height:\s*12px/);
  assert.match(vibrancy, /:is\(#customRangeBtn, #refreshBtn\)\s*\{[^}]*border:\s*0;[\s\S]*background:\s*transparent/);
  assert.match(vibrancy, /\.mac-workspace:has\(\.settings-layout\)[\s\S]*\.settings-section-nav/);
  assert.match(vibrancy, /#rangePopover \.popover-card,[\s\S]*#analysis-filter-panel\[popover\]\s*\{[^}]*border-radius:\s*10px/);
  assert.match(vibrancy, /\[data-window-surface="vibrancy"\] \.app \.sidebar\s*\{[^}]*margin:\s*0;[\s\S]*background:\s*color-mix/);
  assert.doesNotMatch(vibrancy, /data-native-glass-|data-macos-gen/);

  // liquid-glass.css owns complete macOS 26/27 Liquid Glass scale, opaque-frame
  // floating cutout mask on macOS 26, edge-to-edge macOS 27 sidebar, and native slots.
  assert.match(liquid, /--mac-control:\s*32px/);
  assert.match(liquid, /--mac-control-form:\s*28px/);
  assert.match(liquid, /--mac-card:\s*14px/);
  assert.match(liquid, /--mac-seg-radius:\s*999px/);
  assert.match(liquid, /--mac-dropdown-radius:\s*999px/);
  assert.match(liquid, /--mac-selection-fill:\s*color-mix\(in srgb, var\(--mac-blue/);
  assert.match(liquid, /&\[data-window-inactive\]\s*\{[^}]*--mac-sidebar-selected:/);
  assert.match(liquid, /& fluent-dropdown\s*\{[^}]*border-radius:\s*var\(--mac-dropdown-radius\)/);
  assert.match(liquid, /& :is\(\.seg,\s*\.mode-toggle-group,\s*\.period-tabs,\s*tm-tablist\.page-tabs\)/);
  assert.match(liquid, /\[data-window-surface="liquid-glass"\][\s\S]*& \.main\s*\{\s*background:\s*var\(--bg\)/);
  assert.match(liquid, /\[data-window-surface="liquid-glass"\]\[data-native-glass-sidebar\] \.app\s*\{[^}]*background:\s*transparent/);
  assert.match(liquid, /\[data-macos-gen="26"\] \.app \.sidebar\s*\{[^}]*margin:\s*10px;[^}]*border-radius:\s*16px;[\s\S]*0 0 0 40px var\(--bg\)/);
  assert.match(liquid, /\[data-macos-gen="26"\]\[data-native-glass-sidebar\]:not\(\[data-window-inactive\]\) \.app \.sidebar/);
  assert.match(liquid, /\[data-macos-gen="27"\] \.app \.sidebar\s*\{[^}]*margin:\s*0;[^}]*border-radius:\s*0;/);
  assert.match(liquid, /\[data-macos-gen="27"\]\[data-native-glass-sidebar\] \.app \.sidebar\s*\{[^}]*background:/);
  assert.match(liquid, /\[data-macos-gen="27"\]\[data-native-glass-sidebar\]:not\(\[data-window-inactive\]\) \.app \.sidebar/);
  assert.doesNotMatch(liquid.replace(/\/\*[\s\S]*?\*\//g, ''), /visibility:\s*hidden/, 'native slot placeholders must use opacity: 0 so -webkit-app-region: no-drag stays intact');
  for (const slot of ['periods', 'calendar', 'refresh', 'device', 'usage', 'filter']) {
    assert.match(liquid, new RegExp(`data-native-glass-fallback-${slot}`));
  }
  for (const slot of [
    'comparebar', 'periods', 'usage', 'activity', 'heatmap', 'columns', 'sync',
    'calendar', 'refresh', 'filter', 'device', 'provider', 'usagesort', 'modelsort',
    'trenddevice', 'trendrange', 'trendmetric', 'trendstack', 'language', 'theme',
    'currency', 'surface', 'motion', 'channel', 'style27', 'compare', 'login', 'hidden', 'tray', 'insecure'
  ]) {
    assert.match(liquid, new RegExp(`data-native-glass-${slot}`));
  }
});

test('macOS 27 uses opaque navigation without losing native controls', () => {
  const renderer = file => fs.readFileSync(path.join(__dirname, '../../src/electron/renderer', file), 'utf8');
  const liquid = renderer('macos/liquid-glass.css');
  const style = liquid.split('body[data-window-surface="liquid-glass"][data-macos27-style] {')[1];
  assert.match(style, /\.mac-workspace:not\(:has\(\.usage-header-bar\)\)::after,[^{]+\.topbar::after\s*\{[^}]*background: none;[^}]*border-top: var\(--mac-hairline\)/);
  assert.match(style, /\.mac-workspace \.usage-header-bar\s*\{[^}]*background: var\(--bg\);/);
  assert.match(style, /--mac-sidebar: light-dark\(#[\da-f]{6}, #[\da-f]{6}\)/);
  assert.match(style, /\.app \.sidebar\s*\{[^}]*background: var\(--mac-sidebar\);[^}]*backdrop-filter: none/);
  assert.match(style, /\.mac-toolbar > \.scope-commandbar\s*\{[^}]*flex: 1 0 100%/);
  assert.match(renderer('boot.js'), /!opaque\.matches && !body\.hasAttribute\('data-macos27-style'\)/);
  assert.match(renderer('macosToolbar.js'), /!compact && !split && !body\.hasAttribute\('data-native-glass-sidebar'\)/);
  assert.match(style, /\.desktop-setting-switch-row > fluent-switch\s*\{[^}]*width: 54px;[^}]*height: 24px;/);
  assert.match(style, /\.mac-workspace \.model-toolbar\s*\{[^}]*position: sticky;/);
  assert.match(style, /\.main \.trends-toolbar\s*\{[^}]*position: sticky;[^}]*top: var\(--mac-compact-title, 0px\)/);
  assert.match(style, /\[data-mac-pinned-trends\][\s\S]*?scroll-padding-top: calc\([^;]+--mac-tools-height/);
  assert.match(style, /\.main fluent-dropdown\s*\{[^}]*background: var\(--mac-track\);[^}]*box-shadow: none/);
  assert.match(liquid, /data-native-glass-style27\] fluent-switch\[name="macos27Style"\]/);
});

test('compact Mac windows keep the overview totals and toolbar above long content', () => {
  const mac = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/base.css'), 'utf8');
  const fixed = rules(mac).filter(rule => rule.selector.includes('.main >') && /flex-shrink:\s*0\b/.test(rule.body));
  for (const region of ['.scope-commandbar', '.hero', '.content']) {
    assert.ok(fixed.some(rule => rule.selector.includes(region)), region + ' must retain its height');
  }
});

test('Mac tabs use measured tracks and sidebar links have a full-width text selection', () => {
  const mac = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/macos/base.css'), 'utf8');
  assert.doesNotMatch(mac, /data-native-glass-tools|--tool-material-/);
  const toolbarTracks = mac.match(/\.mac-workspace :is\(([^)]*\.period-tabs[^)]*)\)\s*\{([^}]*)\}/);
  assert.ok(toolbarTracks);
  assert.ok(toolbarTracks[1].includes('.usage-header-bar .page-tabs'));
  assert.match(toolbarTracks[2], /min-height:\s*var\(--mac-control\)/);
  const segmentedTracks = mac.match(/& :is\(([^)]*\.seg[^)]*\.mode-toggle-group[^)]*)\)\s*\{([^}]*)\}/);
  assert.ok(segmentedTracks, 'in-card segmented tracks share one capsule track definition');
  assert.match(mac, /\.sidebar \.nav-btn\.active::before\s*\{[^}]*content:\s*none/);
  assert.match(mac, /\.nav-group-label, & \.nav-btn \.nav-ico\s*\{[^}]*display:\s*none/);
});

test('macOS toolbar mounts all Liquid Glass slots with scroll handoff, isolates Vibrancy, and omits sidebar/page-switch animations', () => {
  const renderer = path.join(__dirname, '../../src/electron/renderer');
  const toolbar = fs.readFileSync(path.join(renderer, 'macosToolbar.js'), 'utf8');
  const panels = fs.readFileSync(path.join(renderer, 'macosPanels.js'), 'utf8');
  const motion = fs.readFileSync(path.join(renderer, 'macosMotion.js'), 'utf8');
  const boot = fs.readFileSync(path.join(renderer, 'boot.js'), 'utf8');
  assert.match(toolbar, /if \(!visible\(control, slot === 'compare'\)\) continue/);
  assert.match(toolbar, /bounds.top >= readingTop/);
  assert.match(toolbar, /if \(visible\(field\)\) addPopup/);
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
  assert.match(motion, /windowSurface === 'vibrancy'/);
  assert.match(panels, /\{ nativeOverlays = true \}/);
  assert.doesNotMatch(motion, /primaryNav|installSidebarSpring|translateY/, 'macOS sidebar and page switches must not play non-native spring or slide animations');
  assert.match(fluent, /dataset\?\.design === 'macos'/, 'shared Fluent view enter animation must stay disabled on macOS');
  assert.match(boot, /urlParams\.get\('macosGen'\)/);
  assert.match(boot, /const nativeOverlays = surface === 'liquid-glass' \|\| \(surface === 'vibrancy' && !macosGen\)/);
  assert.match(boot, /installMacPanels\(bridge, \{ nativeOverlays \}\)/);
  assert.match(boot, /if \(nativeOverlays\) installMacPopups\(bridge\)/);
  assert.match(boot, /installMacSidebarFooter\(\)/);
  assert.match(boot, /if \(surface === 'liquid-glass'\)\s*\{[\s\S]*observeLiquidGlassSidebar\(installGlassToolbar\)/);
  assert.match(boot, /installMacMotion\(\)/);
  assert.match(boot, /window\.addEventListener\('focus',\s*\(\) => reportLayout\(true\)\)/);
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
  assert.ok(boot.indexOf('installMicaWorkspace(bridge);') < boot.indexOf("await import('../../shared-ui/app.js')"));
  assert.match(boot, /--win-accent-palette-/);
  const mica = fs.readFileSync(path.join(renderer, 'windows/mica.css'), 'utf8');
  assert.match(mica, /@media \(860px < width < 1008px\)/);
  assert.match(mica, /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(mica, /@media \(forced-colors: active\)/);
  assert.match(mica, /@media \(prefers-reduced-transparency: reduce\)/);
});
