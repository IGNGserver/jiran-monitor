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
const css = ['desktop', 'themes/macos-liquid-glass/theme']
  .map(sheet => fs.readFileSync(path.join(__dirname, '../../src/electron/renderer', sheet + '.css'), 'utf8'))
  .join('\n');
const compact = fs.readFileSync(path.join(__dirname, '../../src/electron/renderer/compact.css'), 'utf8');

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
  const transientPattern = /(\.(drawer-panel|popover-card|usage-detail-pane|row-action-popover|chart-tip|toast|model-compare-bar|inline-prompt|auth-card)|\.analysis-filter-panel:not\(\.hidden\)|#analysis-filter-panel\[popover\]|fluent-listbox\[popover\](:popover-open)?|\.app\.nav-open \.sidebar)$/;
  for (const rule of blurring) {
    const selectors = rule.selector.split(/,(?![^(]*\))/).map((part) => part.trim());
    for (const selector of selectors) {
      assert.match(selector, transientPattern, `persistent surface must not blur: ${selector}`);
    }
  }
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
  assert.doesNotMatch(mac, /fluent-switch::part\(checked-indicator\)\s*\{[^}]*radial-gradient/);
  assert.match(html, /id="streamStatusText"\s+data-i18n="status\.offline"/);

  // liquid-glass/theme.css owns complete macOS 26/27 Liquid Glass scale,
  // brightened system-accent sidebar icons, Apple Notes/Finder source-list
  // typography/spacing (18px icons, integer 13px Regular/Medium text matched
  // to CoreText smoothing, 1px intra-group / 18px inter-group rhythm, hidden
  // desktop brand header on macOS 26),
  // system accent selection with contrasting icon and text,
  // achromatic macOS 26 floating glass with 8px margin + 20px gutter mask,
  // regular-fallback neutral lift, scroll-edge nav mask, reduced-transparency
  // floating silhouette, edge-to-edge macOS 27 sidebar, capsule dropdowns, and
  // all 31 native slots.
  assert.match(liquid, /--mac-control:\s*32px/);
  assert.match(liquid, /--mac-control-form:\s*28px/);
  assert.match(liquid, /--mac-card:\s*14px/);
  assert.match(liquid, /--mac-seg-radius:\s*999px/);
  assert.match(liquid, /--mac-dropdown-radius:\s*999px/);
  assert.match(liquid, /--mac-navigation-tint:\s*var\(--mac-system-accent\)/);
  assert.match(liquid, /--mac-sidebar-selected:\s*var\(--mac-system-accent\)/);
  assert.match(liquid, /\.nav-btn\.active \.nav-ico\s*\{[^}]*color:\s*inherit/);
  assert.match(liquid, /& \.sidebar \.nav\s*\{[^}]*gap:\s*18px;/);
  assert.match(liquid, /& \.sidebar \.nav-group\s*\{[^}]*gap:\s*1px;/);
  assert.match(liquid, /& \.sidebar \.nav-btn\s*\{[^}]*gap:\s*6px;[^}]*font-size:\s*13px;[^}]*font-weight:\s*400;/);
  assert.match(liquid, /& \.sidebar \.nav-btn \.nav-ico \.ui-icon\s*\{[^}]*width:\s*18px;[^}]*height:\s*18px;/);
  assert.match(liquid, /& \.sidebar \.nav-btn\.active::before\s*\{\s*box-shadow:\s*none;\s*\}/);
  assert.match(liquid, /&\[data-window-inactive\]\s*\{[^}]*--mac-sidebar-selected:/);
  assert.match(liquid, /--mac-secondary-selected:/);
  assert.match(liquid, /& \.settings-section-nav\s*\{[^}]*border-radius:\s*var\(--mac-card\);[^}]*background:\s*var\(--bg-elevated\);/);
  assert.match(liquid, /& \.settings-section-link \.settings-section-ico \.ui-icon\s*\{[^}]*width:\s*16px;[^}]*height:\s*16px;/);
  assert.match(liquid, /& \.settings-section-link\[aria-current\]\s*\{[^}]*background:\s*var\(--mac-secondary-selected\);/);
  assert.doesNotMatch(mac, /\.settings-section-link\[aria-current\]\s*\{[^}]*background:\s*var\(--accent-soft\)/, 'macOS secondary menu must use neutral secondary selection, not pale accent tint');
  assert.doesNotMatch(mac, /\.settings-section-nav\s*\{[^}]*border-right/, 'rounded secondary menu card must not carry obsolete vertical rail borders');

  // Native macOS CoreText smoothing, unified 400/500/600 weight ramp (no
  // PingFang SC faux-bold 700 or Fluent fractional weights), and consistent
  // table/form/metric typography across all macOS Liquid Glass stylesheets.
  const allMac = `${mac}\n${liquid}`;
  assert.match(mac, /-webkit-font-smoothing:\s*auto;/);
  assert.match(mac, /--fontFamilyNumeric:\s*var\(--fontFamilyBase\);/);
  assert.match(mac, /& \.page-title\s*\{[^}]*font-size:\s*16px;[^}]*font-weight:\s*600;[^}]*letter-spacing:\s*0;/);
  assert.match(mac, /& \.stream-status\s*\{[^}]*font-weight:\s*400;/);
  assert.match(mac, /& :is\(\.hero-value,\s*\.usage-metric-card strong,\s*\.summary-chip strong\)\s*\{[^}]*font-weight:\s*600;/);
  assert.match(mac, /& \.trends-breakdown-table thead th\s*\{[^}]*font-size:\s*12px;[^}]*font-weight:\s*500;/);
  assert.match(mac, /& \.trends-breakdown-table tbody th\s*\{[^}]*font-size:\s*13px;[^}]*font-weight:\s*400;/);
  assert.match(mac, /& \.data-table \.table-sort\s*\{\s*font-weight:\s*500;\s*\}/);
  assert.match(mac, /& \.desktop-settings-body \.field > span,\s*& \.desktop-settings-body \.desktop-setting-switch-label,\s*& \.desktop-settings-body fluent-text-input::part\(label\)\s*\{[^}]*font-size:\s*13px;[^}]*font-weight:\s*400;/);
  assert.doesNotMatch(allMac.replace(/\/\*[\s\S]*?\*\//g, ''), /font-weight:\s*(550|650|700|750|800)\b/, 'macOS Liquid Glass must use real system weights 400/500/600 only');
  assert.match(liquid, /& \.sidebar \.nav\[data-scrolled-top\]/);
  assert.match(liquid, /& \.sidebar \.nav\[data-scrolled-bottom\]/);
  assert.match(liquid, /& fluent-dropdown\s*\{[^}]*border-radius:\s*var\(--mac-dropdown-radius\)/);
  assert.match(liquid, /& :is\(\.seg,\s*\.mode-toggle-group,\s*\.period-tabs,\s*tm-tablist\.page-tabs\)/);
  assert.match(liquid, /\[data-window-surface="liquid-glass"\][\s\S]*& \.main\s*\{\s*background:\s*var\(--bg\)/);
  assert.match(liquid, /\[data-macos-gen="26"\] \.app \.sidebar \.brand\s*\{\s*display:\s*none;\s*\}/);
  assert.match(liquid, /\[data-window-surface="liquid-glass"\]\[data-native-glass-sidebar\] \.app\s*\{[^}]*background:\s*transparent/);
  assert.match(liquid, /\[data-macos-gen="26"\] \.app \.mac-workspace\s*\{[^}]*z-index:\s*1/);
  assert.match(liquid, /\[data-macos-gen="26"\] \.app \.sidebar\s*\{[^}]*z-index:\s*2;[^}]*margin:\s*8px;[^}]*border-radius:\s*16px;[\s\S]*0 0 0 20px var\(--bg\)/);
  assert.match(liquid, /\[data-macos-gen="26"\]\[data-native-glass-sidebar\] \.app \.sidebar\s*\{[^}]*background:\s*transparent/);
  assert.doesNotMatch(liquid, /\[data-macos-gen="26"\][^}]*--mac-system-accent/, 'macOS 26 floating glass sidebar must stay achromatic without an artificial accent wash');
  assert.match(liquid, /\[data-macos-gen="26"\]\[data-native-glass-sidebar\]\[data-native-glass-sidebar-mode="regular-fallback"\] \.app \.sidebar\s*\{[^}]*background:\s*light-dark\(/);
  assert.match(liquid, /\[data-macos-gen="27"\] \.app \.sidebar\s*\{[^}]*margin:\s*0;[^}]*border-radius:\s*0;/);
  assert.match(liquid, /\[data-macos-gen="27"\]\[data-native-glass-sidebar\] \.app \.sidebar\s*\{[^}]*background:/);
  assert.match(liquid, /\[data-macos-gen="27"\]\[data-native-glass-sidebar\]:not\(\[data-window-inactive\]\) \.app \.sidebar/);
  assert.match(liquid, /prefers-reduced-transparency: reduce[\s\S]*\[data-macos-gen="26"\] \.app \.sidebar\s*\{[^}]*margin:\s*8px;[^}]*border-radius:\s*16px;/);
  assert.match(readLayer('themes/macos-liquid-glass/sidebar.js'), /nativeGlassSidebarMode/);
  assert.match(readLayer('themes/macos-liquid-glass/sidebar.js'), /data-scrolled-top/);
  assert.doesNotMatch(liquid.replace(/\/\*[\s\S]*?\*\//g, ''), /visibility:\s*hidden/, 'native slot placeholders must use opacity: 0 so -webkit-app-region: no-drag stays intact');
  assert.doesNotMatch(liquid, /data-native-glass-fallback-/, 'DOM controls remain usable until native attachment');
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

test('macOS toolbar mounts all Liquid Glass slots with scroll handoff and animates changed reading regions only', () => {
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
  assert.match(toolbar, /setGlassToolbarSync/);
  assert.match(toolbar, /scheduleReport\.syncImmediate/);
  assert.match(toolbar, /addEventListener\('scrollend'/);
  assert.match(toolbar, /export function installMacSidebarFooter\(/);
  assert.doesNotMatch(toolbar, /:focus-visible\)/, 'keyboard focus must not tear down native floating chrome');
  assert.match(motion, /prefers-reduced-motion: reduce/);
  assert.match(motion, /patchRegions/);
  assert.match(motion, /!quiet && motionEnabled/);
  assert.doesNotMatch(motion, /pseudoElement/);
  assert.doesNotMatch(motion, /windowSurface/);
  assert.match(panels, /nativeOverlays = true/);
  assert.doesNotMatch(motion, /primaryNav|installSidebarSpring|translateY/, 'macOS sidebar and page switches must not play non-native spring or slide animations');
  assert.doesNotMatch(motion, /translateY|translate3d|scale\(/, 'macOS settings switches must not animate vertically');
  assert.doesNotMatch(fluent, /windowSurface|dataset\?\.design/, 'shared Fluent view enter animation must stay disabled on macOS');
  assert.match(boot, /urlParams\.get\('macosGen'\)/);
  const glassEntry = require('../../src/electron/renderer/themes/macos-liquid-glass/index');
  assert.equal(glassEntry.presentation.enterView, false);
  assert.equal(typeof glassEntry.presentation.afterRender, 'function');
  assert.equal(typeof glassEntry.presentation.decorateSettingsNav, 'function');
  assert.match(readLayer('themes/macos-liquid-glass/sidebar.js'), /window\.addEventListener\('focus',\s*\(\) => reportLayout\(true\)\)/);
});

test('Classic loads only the shared UI and desktop shell and has no retired transparent/acrylic/vibrancy rules', () => {
  const renderer = path.join(__dirname, '../../src/electron/renderer');
  const html = fs.readFileSync(path.join(renderer, 'index.html'), 'utf8');
  assert.deepEqual([...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(match => match[1]),
    ['../../shared-ui/styles/app.css', 'desktop.css', 'compact.css']);
  assert.doesNotMatch(css, /data-window-surface="(transparent|acrylic|vibrancy)"/);
  assert.deepEqual(themes.find(t => t.id === 'regular').styles, []);
  for (const file of new Set(themes.flatMap(t => t.styles))) {
    assert.doesNotMatch(readLayer(file), /body\.is-(mac|win32|linux)/);
  }
});

test('desktop compact layout keeps desktop navigation and protects the reading surface', () => {
  assert.match(compact, /@media \(640px < width < 1008px\)/);
  assert.match(compact, /body\[data-design="fluent"\][\s\S]*grid-template-columns: 52px/);
  assert.match(compact, /body\[data-design="fluent"\][\s\S]*#menuToggle/);
  assert.match(compact, /overview-alert[\s\S]*display: flex/);
  assert.match(compact, /@media \(width <= 640px\)[\s\S]*data-detail-selected/);
  assert.doesNotMatch(compact, /mobile-bottom-nav/);
});

test('Windows Mica uses system controls and a single window backdrop without a renderer stylesheet', () => {
  const mica = themes.find(t => t.id === 'mica');
  assert.equal(mica.platform, 'win32');
  assert.equal(mica.nativeWorkspace, true);
  assert.deepEqual(mica.styles, []);
  const native = path.join(__dirname, '../../native/windows/Jiran.Mica');
  const code = fs.readdirSync(native).filter(f => f.endsWith('.cs'))
    .map(f => fs.readFileSync(path.join(native, f), 'utf8')).join('\n');
  assert.equal(code.match(/new MicaBackdrop\(/g)?.length, 1);
  for (const control of ['NavigationView', 'SelectorBar', 'ComboBox', 'ToggleSwitch', 'CalendarDatePicker',
    'TimePicker', 'ListView', 'MenuFlyout', 'ContentDialog', 'PasswordBox', 'CommandBar']) {
    assert.ok(code.includes(control), control);
  }
  assert.match(fs.readFileSync(path.join(native, 'App.xaml'), 'utf8'), /ThemeResource CardBackgroundFillColorDefaultBrush/);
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
  assert.doesNotMatch(renderer('themes/macos-liquid-glass/toolbar.js'), /!body\.hasAttribute\('data-native-glass-sidebar'\)/);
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
