// Run before Xcode indexes the synchronised groups. All inputs are tracked.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { CLIENT_LABELS } from '../src/shared-ui/core/data.js';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const version = readFileSync('VERSION', 'utf8').trim();
const m = /^(\d+)\.(\d+)\.(\d+)(?:-rev\.(\d+))?$/.exec(version);
if (!m) throw Error('Invalid VERSION');
writeFileSync('ios/Version.xcconfig', [
  'JIRAN_VERSION = ' + version,
  'MARKETING_VERSION = ' + version.split('-')[0],
  'CURRENT_PROJECT_VERSION = ' + (Number(m[4] || 0) + 1),
  ''
].join('\n'));
const icons = 'src/shared-ui/icons';
const { aliases, colorIcons, docsIcons } = JSON.parse(readFileSync(icons + '/manifest.json'));
const root = 'ios/Jiran/Assets.xcassets';
const info = { author: 'xcode', version: 1 };
function catalog(dir, contents = {}) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + '/Contents.json', JSON.stringify({ info, ...contents }));
}
catalog(root);
// Launch straight into the grouped workspace without an intermediate splash.
catalog(root + '/LaunchBackground.colorset', { colors: [
  { idiom: 'universal', color: { platform: 'ios', reference: 'systemGroupedBackgroundColor' } }
] });
catalog(root + '/AppIcon.appiconset', { images: [
  { filename: 'icon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }
] });
writeFileSync(root + '/AppIcon.appiconset/icon.png', readFileSync('assets/icon.png'));
const branding = {};
for (const [id, label] of Object.entries(CLIENT_LABELS)) {
  const slug = aliases[id] || docsIcons[id]?.slug || id;
  const dir = root + '/client-' + id + '.imageset';
  const color = colorIcons.includes(slug);
  catalog(dir, { images: [{ filename: 'icon.svg', idiom: 'universal' }],
    properties: { 'preserves-vector-representation': true, 'template-rendering-intent': color ? 'original' : 'template' } });
  let svg = readFileSync(icons + '/clients/' + slug + '.svg', 'utf8');
  // The Gemini path packs both arc flags against the x coordinate.
  // Apple's asset compiler needs separators to preserve these arcs.
  if (slug === 'gemini') svg = svg.replace(/ 0 ([01])([01])(?=[-.\d])/g, ' 0 $1 $2 ');
  writeFileSync(dir + '/icon.svg', svg.replaceAll('currentColor', '#000000').replaceAll('="1em"', '="24"'));
  branding[id] = { label, color: docsIcons[id]?.color || '' };
}
writeFileSync('ios/Jiran/Branding.json', JSON.stringify(branding));
