import { existsSync, readFileSync, readdirSync } from 'node:fs';

const required = [
  'ios/Jiran.xcodeproj/project.pbxproj', 'ios/Jiran/App.swift', 'ios/Jiran/Hub.swift',
  'ios/Jiran/Workspace.swift', 'ios/Jiran/FingerprintEditor.swift', 'ios/Jiran/FingerprintFeed.swift',
  'ios/Jiran/FingerprintManager.swift', 'ios/Jiran/FingerprintModel.swift', 'ios/Jiran/FingerprintInsights.swift',
  'ios/Jiran/FingerprintSheets.swift', 'ios/JiranWidgets/Widget.swift', 'ios/Shared.entitlements'
];
for (const file of required) if (!existsSync(file)) throw new Error(`Missing iOS source: ${file}`);
const project = readFileSync(required[0], 'utf8');
for (const target of ['Jiran', 'JiranWidgets', 'JiranTests', 'JiranUITests']) if (!project.includes(`name = ${target};`)) throw new Error(`Missing Xcode target: ${target}`);
if (!readFileSync('ios/Project.xcconfig', 'utf8').includes('IPHONEOS_DEPLOYMENT_TARGET = 17.0')) throw new Error('iOS deployment target must remain iOS 17');

function swiftFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? swiftFiles(path) : (entry.name.endsWith('.swift') ? [path] : []);
  });
}
const allSwift = [...swiftFiles('ios/Jiran'), ...swiftFiles('ios/JiranShared')];
const checkedFiles = new Set([...required, ...allSwift, ...swiftFiles('ios/JiranWidgets')]);
const source = [...checkedFiles].map((file) => readFileSync(file, 'utf8')).join('\n');
if (/JIRAN_SECRET|TOKEN_MONITOR_SECRET|Bearer\s+[A-Za-z0-9_]/.test(source)) throw new Error('iOS source contains a credential');

const fingerprintSource = ['FingerprintEditor.swift', 'FingerprintFeed.swift', 'FingerprintManager.swift',
  'FingerprintModel.swift', 'FingerprintInsights.swift', 'FingerprintSheets.swift']
  .map((file) => readFileSync(`ios/Jiran/${file}`, 'utf8')).join('\n');
if (/UserDefaults|AppStorage|SceneStorage/.test(fingerprintSource)) {
  throw new Error('Fingerprint UI must not persist secrets or drafts in preferences');
}
if (!/SecureField\(/.test(fingerprintSource) || !/\.privacySensitive\(\)/.test(fingerprintSource)) {
  throw new Error('Fingerprint credential input must remain a privacy-sensitive SecureField');
}
if (!/onChange\(of: phase\)/.test(fingerprintSource) || !/onDisappear \{ key = "" \}/.test(fingerprintSource)) {
  throw new Error('Fingerprint credential input must clear on scene background and disappear');
}
if (!/fingerprintResponseLimit = 2 \* 1024 \* 1024/.test(source) || !/maxBodyBytes = 2048/.test(source)) {
  throw new Error('Fingerprint transport limits must be capped at 2 MiB and 2 KiB error bodies');
}

function stringsKeys(file) {
  const text = readFileSync(file, 'utf8');
  return new Set([...text.matchAll(/^"((?:[^"\\]|\\.)*)"\s*=/gm)].map((match) => match[1]));
}
const english = stringsKeys('ios/JiranShared/en.lproj/Localizable.strings');
const chinese = stringsKeys('ios/JiranShared/zh-Hans.lproj/Localizable.strings');
const literalKeys = new Set();
for (const file of allSwift) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/\btr\("((?:[^"\\]|\\.)*)"\)/g)) literalKeys.add(match[1]);
}
for (const key of literalKeys) {
  if (!english.has(key)) throw new Error(`Missing English localization key: ${JSON.stringify(key)}`);
  if (!chinese.has(key)) throw new Error(`Missing zh-Hans localization key: ${JSON.stringify(key)}`);
}
const feed = readFileSync('ios/Jiran/FingerprintFeed.swift', 'utf8');
const codeBlock = feed.slice(feed.indexOf('enum Code:'), feed.indexOf('let code: Code'));
for (const match of codeBlock.matchAll(/case\s+\w+\s*=\s*"([a-z0-9_]+)"/g)) {
  const key = `fp.${match[1]}`;
  if (!english.has(key)) throw new Error(`Missing English error localization: ${key}`);
  if (!chinese.has(key)) throw new Error(`Missing zh-Hans error localization: ${key}`);
}
const dynamicKeys = ['API key', 'New API key', 'Replace API key (optional)', 'No API key configured',
  'API key configured', 'No samples yet.', 'No sample details.', 'Edit profile', 'Run progress',
  'Create a profile to check the model reported by a service. Saving makes no requests.',
  'No runs match these filters.', 'No alerts need attention.', 'No acknowledged alerts.',
  'No resolved alerts.'];
for (const key of dynamicKeys) {
  if (!english.has(key)) throw new Error(`Missing English localization key: ${JSON.stringify(key)}`);
  if (!chinese.has(key)) throw new Error(`Missing zh-Hans localization key: ${JSON.stringify(key)}`);
}
console.log(`iOS structure verified (${required.length} required files, ${allSwift.length} Swift files, ${literalKeys.size} localized literals)`);
