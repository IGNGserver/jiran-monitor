// Android-specific checks. The client is Mochi-only; other platforms keep their own contract.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '../android/app/src/main');
const files = fs.readdirSync(root, { recursive: true }).filter(file => /\.(kt|xml)$/.test(file));
const source = file => fs.readFileSync(path.join(root, 'java/com/igng/tokenmonitor/android', file), 'utf8');

for (const file of files) {
  assert.doesNotMatch(file, /fluent/i, file);
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  assert.doesNotMatch(text, /fluent|indication\s*=\s*null/i, file);
  assert.doesNotMatch(
    text,
    /import androidx\.compose\.material3\.(?!adaptive\.)|import androidx\.navigation\.|com\.itos\.coui|top\.yukonga\.miuix|KEY_COMPONENT_STYLE|"component_style"|FrontendCatalog|ThemePresentation|installedFrontends|StyleHandoff|MATERIAL_STYLE_ID|COUI_STYLE_ID/,
    file
  );
  if (file.split(path.sep).join('/').includes('/ui/mochi/')) {
    assert.doesNotMatch(text, /import androidx\.compose\.material3\./, file);
  }
}

for (const [file, patterns] of Object.entries({
  'MainActivity.kt': [/mochiEnableEdgeToEdge\(\)/, /MochiSurface\(/],
  'TokenMonitorApplication.kt': [/@HiltAndroidApp/],
  'ui/TokenMonitorApp.kt': [/MochiWorkspace\(/, /TabletopSummary\(/, /WIDGET_DESTINATIONS/],
  'ui/mochi/MochiSurface.kt': [/MochiTheme\(/, /ProvideMochiOverscroll/, /MochiThemeRevealHost/],
  'ui/mochi/MochiWorkspace.kt': [/MochiNavHost\(/, /MochiTabScaffold\(/],
  'ui/mochi/Trends.kt': [/setProgress\s*\{/, /onKeyEvent/],
  'widget/WidgetConfigActivity.kt': [/mochiEnableEdgeToEdge\(\)/, /MochiSurface\(/, /WidgetSetup\(/],
  'widget/WidgetPalette.kt': [/mochiPalette\(/, /WidgetStatusColors\.forMode\(/]
})) {
  const text = source(file);
  for (const pattern of patterns) assert.match(text, pattern, file);
}

const gradle = fs.readFileSync(path.join(__dirname, '../android/app/build.gradle.kts'), 'utf8');
assert.match(gradle, /isMinifyEnabled\s*=\s*true/);
assert.match(gradle, /isShrinkResources\s*=\s*true/);
assert.doesNotMatch(gradle, /project\(":coui"\)|miuix-ui-android|compose\.material3/);

function luminance(hex) {
  const values = hex.match(/../g).map(pair => Number.parseInt(pair, 16) / 255)
    .map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
}

function contrast(fgHex, bgHex) {
  const a = luminance(fgHex);
  const b = luminance(bgHex);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const tokens = source('ui/mochi/MochiThemeTokens.kt');
const seedColors = [...tokens.matchAll(/ThemeSeedId\.(\w+)\s*->\s*Color\(0xFF(\w{6})\)/g)];
assert.ok(seedColors.length >= 7, 'All theme seed primaries must be defined');
let checked = 0;
for (const [, name, hex] of seedColors) {
  const ratio = contrast(hex, 'FFFFFF');
  assert.ok(ratio >= 4.5, `Seed ${name} (#${hex}) contrast on white too low: ${ratio.toFixed(2)}`);
  checked++;
}

for (const mode of ['dark', 'light']) {
  const match = tokens.match(new RegExp(`private val ${mode} = StatusColorSet\\(([\\s\\S]*?)\\n  \\)`));
  assert.ok(match, `Missing ${mode} WidgetStatusColors`);
  const colors = Object.fromEntries([...match[1].matchAll(/(\w+)\s*=\s*Color\(0xFF(\w{6})\)/g)].map(([, k, h]) => [k, h]));
  const surface = mode === 'dark' ? '131318' : 'FFFFFF';
  for (const [fg, bg] of [
    ['success', surface],
    ['warning', surface],
    ['onSuccessContainer', 'successContainer'],
    ['onWarningContainer', 'warningContainer']
  ]) {
    assert.ok(colors[fg] && (colors[bg] || bg === surface), `Missing ${mode} ${fg}/${bg}`);
    const ratio = contrast(colors[fg], colors[bg] || bg);
    assert.ok(ratio >= 4.5, `${mode} ${fg}/${bg} contrast too low: ${ratio.toFixed(2)}`);
    checked++;
  }
}

console.log(`Android Mochi-only checks passed, contrast verified across ${checked} colour pairs.`);
