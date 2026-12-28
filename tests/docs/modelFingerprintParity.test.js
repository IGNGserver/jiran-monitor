'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..', '..');
const read = relative => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const exists = relative => fs.existsSync(path.join(ROOT, relative));

test('Model Fingerprint contract docs cover security, protocols, scheduling, alerts and migration coordination', () => {
  const agents = read('AGENTS.md');
  const evidence = read('docs/MODEL_EVIDENCE.md');
  const privacy = read('docs/privacy.md');
  const configuration = read('docs/configuration.md');
  const api = read('docs/API.md');
  for (const text of [agents, evidence]) {
    assert.match(text, /model fingerprints?/i);
    assert.match(text, /011_hub_model_fingerprints\.sql/);
    assert.match(text, /010_scoped_model_pricing\.sql/);
  }
  assert.match(agents, /Legacy desktop-local paid active\/auto probes are retired/);
  assert.match(agents, /hubModelFingerprints/);
  assert.match(agents, /api_key/);
  assert.match(agents, /openai_chat/);
  assert.match(agents, /openai_responses/);
  assert.match(agents, /anthropic_messages/);
  assert.match(agents, /JIRAN_FP_LAN_BASES/);
  assert.match(agents, /in-app-only alert inbox/);
  assert.match(agents, /AES-256-GCM/);
  assert.match(evidence, /Local model records/);
  assert.match(evidence, /Legacy desktop-local active probes are retired/);
  assert.match(evidence, /Purpose|purpose/);
  assert.match(evidence, /profile ID/);
  assert.match(evidence, /auth kind/);
  assert.match(evidence, /binding revision/);
  assert.match(evidence, /protocol/);
  assert.match(evidence, /canonical base URL/);
  assert.match(evidence, /private\/LAN/i);
  assert.match(evidence, /redirect/i);
  assert.match(evidence, /cloud metadata/i);
  assert.match(evidence, /rolling 24-hour ledger/);
  assert.match(evidence, /No\*\* Webhook|no\*\* Webhook|Webhook, Bark, Telegram/i);
  assert.match(evidence, /14 days/);
  assert.match(evidence, /90 days/);
  assert.match(evidence, /180 days/);
  assert.match(privacy, /legacy desktop-local active probes are retired/);
  assert.match(configuration, /JIRAN_FP_KEY/);
  assert.match(configuration, /JIRAN_FP_LAN_BASES/);
  assert.match(api, /hubModelFingerprints/);
});

test('desktop local active probes are retired across monitor, store, router, IPC and renderers', () => {
  const monitor = read('src/electron/modelMonitor.js');
  assert.doesNotMatch(monitor, /\bfetch\s*\(|require\(['"](?:node:)?https?['"]\)|\/chat\/completions/);
  assert.match(monitor, /invalid_monitor_action/);
  const store = read('src/electron/modelEvidenceStore.js');
  assert.doesNotMatch(store, /\bfetch\s*\(|runModelFingerprintAudit|\/chat\/completions/);
  assert.doesNotMatch(store, /\brun\s*\(/);
  const shared = read('src/shared/modelEvidence.js');
  assert.doesNotMatch(shared, /\bfetch\s*\(|runModelFingerprintAudit|AbortSignal\.timeout|\/chat\/completions/);
  const router = read('src/electron/desktopRequestRouter.js');
  assert.match(router, /isFingerprintOwned/);
  assert.match(router, /path === '\/model-fingerprints' \|\| path\.startsWith\('\/model-fingerprints\/'\)/);
  assert.match(router, /not_supported/);
  const main = read('src/electron/main.js');
  assert.match(main, /redirect: 'error'/);
  assert.match(main, /model-fingerprints/);
  assert.match(main, /ensureFresh/);
  assert.doesNotMatch(main, /runModelEvidence:/);
  const winui = read('src/electron/renderer/platform/winui/settings.js');
  assert.doesNotMatch(winui, /MonitorDialog|monitorAuthorize|data-evidence-run/);
  const native = read('native/windows/Jiran.Mica/Workspace.xaml.cs');
  assert.doesNotMatch(native, /class MonitorDialog|showMonitor|SubmitModelEvidence|evidence-run/i);
  const trace = read('src/shared-ui/views/trace.js');
  assert.doesNotMatch(trace, /data-evidence-open|data-evidence-run|data-evidence-form/);
  assert.match(trace, /data-evidence-retired/);
});

test('Web/PWA and connected desktop expose the shared Model Fingerprint page safely', () => {
  assert.ok(exists('src/shared-ui/views/modelFingerprints.js'));
  assert.ok(exists('src/shared-ui/core/modelFingerprintActions.js'));
  const view = read('src/shared-ui/views/modelFingerprints.js');
  const actions = read('src/shared-ui/core/modelFingerprintActions.js');
  const settings = read('src/shared-ui/views/settings.js');
  const app = read('src/shared-ui/app.js');
  const http = read('src/shared-ui/transport/httpTransport.js');
  const projection = read('src/electron/hubCapabilityProjection.js');
  assert.match(view, /data-model-fingerprint-form/);
  assert.match(view, /name="apiKey" type="password" autocomplete="new-password"/);
  assert.match(view, /data-fingerprint-secret/);
  assert.match(view, /Saving makes no requests|form\.noRequestsOnSave/);
  assert.match(actions, /hubModelFingerprints === true/);
  assert.match(actions, /modelFingerprintVersion === 1/);
  assert.match(actions, /lanAllowlistConfigured/);
  assert.match(actions, /randomUUID/);
  assert.match(actions, /visibilitychange/);
  assert.match(actions, /redirect_after_unknown|reconcile/i);
  assert.match(settings, /model-fingerprints/);
  assert.match(settings, /management\.section\.modelFingerprints/);
  assert.match(app, /section=model-fingerprints|model-fingerprints/);
  assert.match(app, /data-fingerprint-secret/);
  assert.match(http, /redirect: 'error'/);
  assert.match(projection, /hubModelFingerprints/);
  assert.match(projection, /client/i);
  // No external notification channel is introduced by the shared controller.
  assert.doesNotMatch(actions, /Notification\.requestPermission|new Notification|serviceWorker\.showNotification|webhook|telegram|bark/i);
});

test('Android exposes the feature under More with Material 3, non-saveable secret input and connection generation', () => {
  const api = read('android/app/src/main/java/com/igng/tokenmonitor/android/data/remote/HubApi.kt');
  const dtos = read('android/app/src/main/java/com/igng/tokenmonitor/android/data/model/HubDtos.kt');
  const repository = read('android/app/src/main/java/com/igng/tokenmonitor/android/data/repository/HubRepository.kt');
  const viewModel = read('android/app/src/main/java/com/igng/tokenmonitor/android/ui/HubViewModel.kt');
  const uiModel = read('android/app/src/main/java/com/igng/tokenmonitor/android/ui/fingerprints/FingerprintUiModel.kt');
  const screen = read('android/app/src/main/java/com/igng/tokenmonitor/android/ui/more/FingerprintsScreen.kt');
  const more = read('android/app/src/main/java/com/igng/tokenmonitor/android/ui/more/MoreScreens.kt');
  const app = read('android/app/src/main/java/com/igng/tokenmonitor/android/ui/TokenMonitorApp.kt');
  assert.match(dtos, /hubModelFingerprints: Boolean = false/);
  assert.match(dtos, /modelFingerprintVersion: Int\? = null/);
  assert.match(dtos, /override fun toString\(\)/);
  for (const endpoint of [
    'api/model-fingerprints/options', 'api/model-fingerprints/status',
    'api/model-fingerprints/profiles', 'api/model-fingerprints/runs',
    'api/model-fingerprints/alerts'
  ]) {
    assert.ok(api.includes(endpoint), endpoint);
  }
  assert.match(api, /fingerprintProfiles\([\s\S]*?@Query\("limit"\)/);
  assert.match(api, /fingerprintProfiles\([\s\S]*?@Query\("cursor"\)/);
  assert.match(repository, /fingerprintSafe|parseHubErrorDetails/);
  assert.match(repository, /retryAfterSeconds/);
  const management = read('android/app/src/main/java/com/igng/tokenmonitor/android/ui/core/ManagementCapabilities.kt');
  assert.match(viewModel, /fingerprintCapabilitySupported\(_state.value.authorization\)/);
  assert.match(uiModel, /capabilities.hubModelFingerprints && capabilities.modelFingerprintVersion == 1/);
  assert.match(management, /fingerprintCapabilitySupported\(authorization\)/);
  assert.match(viewModel, /onConnectionChanged/);
  assert.match(viewModel, /connectionGeneration/);
  assert.match(viewModel, /FingerprintRequestGuard/);
  assert.match(viewModel, /clearFingerprintSecretState/);
  assert.match(uiModel, /fun supportsFingerprints|hubModelFingerprints/);
  assert.match(uiModel, /class FingerprintRequestGuard/);
  assert.match(uiModel, /operationId|operationId/);
  assert.match(screen, /fun FingerprintSecretInput[\s\S]*?FormField\([\s\S]*?isPassword = true/);
  const controls = read('android/app/src/main/java/com/igng/tokenmonitor/android/ui/components/Controls.kt');
  for (const implementation of [
    controls,
    read('android/app/src/main/java/com/igng/tokenmonitor/android/ui/theme/coui/CouiComponents.kt'),
    read('android/app/src/main/java/com/igng/tokenmonitor/android/ui/theme/coui/CouiKitBridge.kt'),
    read('android/app/src/miuix/kotlin/com/igng/tokenmonitor/android/ui/theme/miuix/CommunityMiuix.kt')
  ]) {
    assert.match(implementation, /if \(isPassword\) PasswordVisualTransformation/);
    assert.match(implementation, /autoCorrectEnabled = if \(isPassword\) false/);
  }
  assert.match(screen, /var apiKey by remember\(/);
  assert.doesNotMatch(screen, /var apiKey by rememberSaveable/);
  assert.match(screen, /apiKey = ""/);
  assert.match(more, /if \(ready.fingerprints\)/);
  assert.match(more, /navigate\("fingerprints"\)/);
  assert.match(app, /composable\("fingerprints"\)/);
  assert.doesNotMatch(screen, /WorkManager|NotificationManager|showNotification|webhook|telegram|bark/i);
});

test('iOS/iPadOS exposes the feature under More with SecureField privacy, HTTPS capability gate and no persistence', () => {
  for (const relative of [
    'ios/Jiran/FingerprintModel.swift',
    'ios/Jiran/FingerprintFeed.swift',
    'ios/Jiran/FingerprintManager.swift',
    'ios/Jiran/FingerprintSheets.swift',
    'ios/Jiran/FingerprintEditor.swift',
    'ios/JiranTests/FingerprintTests.swift'
  ]) {
    assert.ok(exists(relative), relative);
  }
  const hub = read('ios/Jiran/Hub.swift');
  const feed = read('ios/Jiran/FingerprintFeed.swift');
  const editor = read('ios/Jiran/FingerprintEditor.swift');
  const manager = read('ios/Jiran/FingerprintManager.swift');
  const sheets = read('ios/Jiran/FingerprintSheets.swift');
  const navigation = read('ios/Jiran/Navigation.swift');
  assert.match(hub, /func fingerprint\(/);
  assert.match(hub, /canManageFingerprints/);
  assert.match(hub, /scheme\?\.lowercased\(\) == "https"/);
  assert.match(hub, /NoRedirect/);
  assert.match(hub, /fingerprintResponseLimit/);
  assert.match(feed, /hubModelFingerprints/);
  assert.match(feed, /modelFingerprintVersion/);
  assert.match(feed, /reviewHold/);
  assert.match(feed, /clearCredential/);
  assert.match(feed, /suspend\(\)/);
  assert.match(editor, /SecureField/);
  assert.match(editor, /privacySensitive\(\)/);
  assert.match(editor, /key = ""/);
  assert.match(editor, /scenePhase/);
  assert.match(editor, /onDisappear \{ key = "" \}/);
  assert.match(manager, /\.onDisappear \{ feed\.visible = false \}/);
  assert.match(sheets, /schedulePlans|acceptedPlanVersion/);
  assert.match(navigation, /more\.fingerprints/);
  assert.match(navigation, /case \.fingerprints: FingerprintManager\(\)/);
  for (const text of [editor, feed, manager, sheets]) {
    assert.doesNotMatch(text, /UserDefaults|kSecClassGenericPassword|Keychain|ServiceWorker|NotificationCenter|UNUserNotificationCenter/);
  }
});
