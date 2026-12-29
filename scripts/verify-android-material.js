// Android-specific checks. The browser and Electron keep their own platform contract.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '../android/app/src/main');
const files = fs.readdirSync(root, { recursive: true }).filter(file => /\.(kt|xml)$/.test(file));
// Theme packages can have identically named screens. Check each contract at its owning path.
const source = file => fs.readFileSync(path.join(root, 'java/com/igng/tokenmonitor/android', file), 'utf8');
for (const file of files) {
  assert.doesNotMatch(file, /fluent/i);
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  assert.doesNotMatch(text, /fluent|indication\s*=\s*null/i, file);
  if (file.split(path.sep).join('/').includes('/ui/mochi/')) {
    assert.doesNotMatch(text, /import (androidx\.(compose\.material3|navigation\.compose)|.*\.theme\.(m3e|coui|miuix)\.)/, file);
  }
  const owner = file.split(path.sep).join('/').match(/\/ui\/theme\/(m3e|coui|miuix)\//)?.[1];
  if (owner) {
    for (const [, target] of text.matchAll(/\bcom\.igng\.tokenmonitor\.android\.ui\.theme\.(m3e|coui|miuix)\./g)) {
      assert.equal(target, owner, file + ' must use shared contracts instead of a sibling theme');
    }
  }
}

for (const [file, patterns] of Object.entries({
  'data/local/UserPreferencesStore.kt': [/KEY_COMPONENT_STYLE\s*=\s*"component_style"/,
    /MATERIAL_STYLE_ID\s*=\s*"m3e"/, /COUI_STYLE_ID\s*=\s*"coui17"/],
  'ui/mochi/MochiSurface.kt': [/MochiTheme\(/, /ProvideMochiOverscroll/, /MochiThemeRevealHost/],
  'ui/mochi/MochiWorkspace.kt': [/MochiNavHost\(/, /MochiTabScaffold\(/, /WIDGET_DESTINATIONS/],
  'ui/mochi/Trends.kt': [/setProgress\s*\{/, /onKeyEvent/],
  'MainActivity.kt': [/mochiEnableEdgeToEdge\(\)/, /MochiSurface\(/, /JiranTheme\([^)]*prefs\.componentStyleId/],
  'widget/WidgetConfigActivity.kt': [/JiranTheme\([^)]*prefs\.componentStyleId/],
  'ui/more/MoreScreens.kt': [/ComponentStylePicker\s*\{[^}]*preferencesViewModel\.setComponentStyle\(/],
  'ui/more/ComponentStylePicker.kt': [/componentStyles\.available/, /onSelect\(style\.id\)/],
  'ui/theme/Theme.kt': [/dynamicDarkColorScheme/, /dynamicLightColorScheme/, /componentStyles\.resolve\(componentStyleId\)/],
  'ui/theme/m3e/MaterialStyle.kt': [/MaterialExpressiveTheme\(/, /MotionScheme\.expressive\(/, /appScheme\(/],
  'ui/components/Scaffold.kt': [/TouchMin\s*=\s*48\.dp/],
  'ui/components/Controls.kt': [/LoadingIndicator\(/, /ButtonGroupDefaults/, /Switch\(/, /maxOf\(targetSize, TouchMin\)/],
  'ui/AdaptiveWorkspace.kt': [/currentWindowAdaptiveInfo\(/, /NavigationSuiteScaffold\(/, /ListDetailPaneScaffold\(/,
    /SupportingPaneScaffold\(/, /excludedBounds\s*=/, /isSeparating/, /isOccluding/],
  'widget/WidgetPalette.kt': [/componentStyles\.resolve\(preferences\.componentStyleId\)/, /\.presentation\.environment\(/],
  'ui/components/TrendCharts.kt': [/setProgress\s*\{/, /onKeyEvent/]
})) {
  const text = source(file);
  for (const pattern of patterns) assert.match(text, pattern, file);
}

function luminance(hex) {
  const values = hex.match(/../g).map(pair => Number.parseInt(pair, 16) / 255)
    .map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}

const statuses = [...source('ui/theme/Theme.kt').matchAll(/val ColorScheme\.(\w+): Color .*?Color\(0xFF(\w{6})\) else Color\(0xFF(\w{6})\)/g)];
const palettes = [...source('ui/theme/Color.kt').matchAll(/(light|dark)ColorScheme\(([\s\S]*?)\n {2}\)/g)];
assert.equal(palettes.length, 14, 'Seven custom seeds in both modes');
let checked = 0;
for (const [index, [, mode, body]] of palettes.entries()) {
  const colors = Object.fromEntries([...body.matchAll(/(\w+) = Color\(0xFF(\w{6})\)/g)]
    .map(([, key, hex]) => [key, hex]));
  for (const [, name, dark, light] of statuses) colors[name] = mode === 'dark' ? dark : light;
  const check = (fg, bg, minimum = 4.5) => {
    assert.ok(colors[fg] && colors[bg], 'Missing roles ' + fg + '/' + bg);
    const a = luminance(colors[fg]);
    const b = luminance(colors[bg]);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    assert.ok(ratio >= minimum, [index, mode, fg, bg, ratio].join(' '));
    checked++;
  };
  for (const surface of ['surface', 'surfaceContainerLow', 'surfaceContainer', 'surfaceContainerHigh', 'surfaceContainerHighest']) {
    check('onSurface', surface);
    check('onSurfaceVariant', surface);
  }
  for (const role of ['Primary', 'Secondary', 'Tertiary', 'Error', 'Warning', 'Success']) {
    const key = role[0].toLowerCase() + role.slice(1);
    check(key, 'surface');
    if (!['Warning', 'Success'].includes(role)) check('on' + role, key);
    check('on' + role + 'Container', key + 'Container');
  }
  check('inverseOnSurface', 'inverseSurface');
  check('outline', 'surface', 3);
}
console.log('Android frontend checks passed, Material contrast checked across ' + checked + ' colour pairs.');
