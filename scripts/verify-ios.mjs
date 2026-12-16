import { existsSync, readFileSync } from 'node:fs';

const required = ['ios/Jiran.xcodeproj/project.pbxproj', 'ios/Jiran/App.swift', 'ios/Jiran/Hub.swift', 'ios/Jiran/Workspace.swift', 'ios/JiranWidgets/Widget.swift', 'ios/Shared.entitlements'];
for (const file of required) if (!existsSync(file)) throw new Error(`Missing iOS source: ${file}`);
const project = readFileSync(required[0], 'utf8');
for (const target of ['Jiran', 'JiranWidgets', 'JiranTests', 'JiranUITests']) if (!project.includes(`name = ${target};`)) throw new Error(`Missing Xcode target: ${target}`);
if (!readFileSync('ios/Project.xcconfig', 'utf8').includes('IPHONEOS_DEPLOYMENT_TARGET = 17.0')) throw new Error('iOS deployment target must remain iOS 17');
const source = required.map((file) => readFileSync(file, 'utf8')).join('\n');
if (/JIRAN_SECRET|TOKEN_MONITOR_SECRET|Bearer\s+[A-Za-z0-9_]/.test(source)) throw new Error('iOS source contains a credential');
console.log(`iOS structure verified (${required.length} required files)`);
