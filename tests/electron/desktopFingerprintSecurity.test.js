'use strict';

// Source-level desktop security guarantees for Model Fingerprints and the
// retired local active probes. The main process cannot be imported without
// Electron in the Node test matrix, so these assertions pin the exact guards
// that keep the credential out of redirects, local mode and unauthenticated GETs.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const MAIN = read('src/electron/main.js');
const PROJECTION = read('src/electron/hubCapabilityProjection.js');

test('main proxy requires the Hub credential for Model Fingerprint GETs too and blocks redirects', () => {
  const route = MAIN.slice(MAIN.indexOf('async function requestHubRoute('), MAIN.indexOf('async function validateHubSecret('));
  assert.match(route, /const fingerprintPath = normalizedPath === '\/api\/model-fingerprints' \|\| normalizedPath\.startsWith\('\/api\/model-fingerprints\/'\);/);
  assert.match(route, /if \(\(fingerprintPath \|\| accountPath\) && settings\?\.hubMode !== 'client'\)[\s\S]{0,120}not_supported/);
  assert.match(route, /const needsSecret = method !== 'GET' \|\|[\s\S]{0,240}\|\| fingerprintPath;/);
  assert.match(route, /if \(needsSecret && !config\.secret\)/);
  assert.match(route, /fingerprintPath \|\| accountPath \? \{ redirect: 'error' \}/);
  assert.match(route, /headers\['content-type'\] = 'application\/json'/);
  assert.match(route, /error\.retryAfterSeconds/);
});

function loadRequestHubRoute({ hubMode = 'client', secret = '', hubUrl = 'https://hub.example' } = {}) {
  const source = MAIN.slice(MAIN.indexOf('async function requestHubRoute('), MAIN.indexOf('// Validate a newly entered Hub secret'));
  const calls = [];
  let nextResponse = { ok: true, status: 200, body: { ok: true }, headers: {} };
  const context = {
    settings: { hubMode },
    HUB_REQUEST_TIMEOUT_MS: 15000,
    effectiveHubConfig: () => ({ url: hubUrl, secret }),
    fetchBufferedWithTimeout: async (_fetch, url, options, timeout) => {
      calls.push({ url, options, timeout });
      const body = nextResponse.body;
      return {
        ok: nextResponse.ok,
        status: nextResponse.status,
        headers: { get: (name) => nextResponse.headers?.[name.toLowerCase()] ?? null },
        json: async () => body
      };
    },
    fetch: () => {}
  };
  vm.createContext(context);
  vm.runInContext(`${source}\nthis.requestHubRoute = requestHubRoute;`, context);
  return {
    route: context.requestHubRoute,
    calls,
    setResponse(response) { nextResponse = response; }
  };
}

test('requestHubRoute requires the credential for GETs, sends JSON bodies and rejects redirects', async () => {
  const unauthenticated = loadRequestHubRoute({ secret: '' });
  await assert.rejects(
    () => unauthenticated.route('/api/model-fingerprints/options', { method: 'GET' }),
    (error) => error.code === 'hub_secret_not_configured'
  );
  assert.deepEqual(unauthenticated.calls, [], 'GET must not be forwarded without the Hub credential');

  const client = loadRequestHubRoute({ secret: 'bearer-token' });
  await client.route('/api/model-fingerprints/options', { method: 'GET' });
  await client.route('/api/model-fingerprints/profiles/p1/runs', {
    method: 'POST', body: { operationId: 'op-1', baseRevision: 1, acceptedPlanVersion: 'plan' }
  });
  assert.equal(client.calls[0].url, 'https://hub.example/api/model-fingerprints/options');
  assert.equal(client.calls[0].options.headers.authorization, 'Bearer bearer-token');
  assert.equal(client.calls[0].options.redirect, 'error');
  assert.equal(client.calls[0].options.body, undefined);
  assert.equal(client.calls[1].options.method, 'POST');
  assert.equal(client.calls[1].options.redirect, 'error');
  assert.equal(client.calls[1].options.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(client.calls[1].options.body), {
    operationId: 'op-1', baseRevision: 1, acceptedPlanVersion: 'plan'
  });

  // Retry-After is preserved on the thrown Hub error.
  client.setResponse({
    ok: false, status: 429, body: { error: 'route_cooldown', code: 'route_cooldown', retryAfterSeconds: 45 },
    headers: { 'retry-after': '45' }
  });
  await assert.rejects(
    () => client.route('/api/model-fingerprints/profiles/p1/runs', { method: 'POST', body: {} }),
    (error) => error.code === 'route_cooldown' && error.status === 429 && error.retryAfterSeconds === 45
  );

  // Non-fingerprint routes keep their existing redirect policy.
  client.setResponse({ ok: true, status: 200, body: { ok: true }, headers: {} });
  await client.route('/api/stats', { method: 'GET' });
  assert.equal(client.calls.at(-1).options.redirect, undefined);
});

test('requestHubRoute refuses the fingerprint namespace outside client mode before any Hub call', async () => {
  const local = loadRequestHubRoute({ hubMode: 'local', secret: 'unused' });
  await assert.rejects(
    () => local.route('/api/model-fingerprints/options', { method: 'GET' }),
    (error) => error.code === 'not_supported'
  );
  assert.deepEqual(local.calls, []);
  const http = loadRequestHubRoute({ hubUrl: 'http://hub.example', secret: 'unused' });
  await assert.rejects(() => http.route('/api/model-fingerprints/profiles', { method: 'POST', body: {} }),
    (error) => error.code === 'secure_hub_required');
  assert.deepEqual(http.calls, []);
});

test('direct IPC checks client mode and JSON bodies for the fingerprint namespace', () => {
  const handler = MAIN.slice(MAIN.indexOf("ipcMain.handle('transport:request'"), MAIN.indexOf("ipcMain.handle('hub:validate-secret'"));
  assert.match(handler, /\/\^\\\/api\\\/model-fingerprints\(\?:\\\/\|\\\?\|\$\)\//);
  assert.match(handler, /if \(settings\?\.hubMode !== 'client'\)/);
  assert.match(handler, /options\.body === null \|\| typeof options\.body !== 'object' \|\| Array\.isArray\(options\.body\)/);
  assert.match(handler, /desktopRouter\.route\(path/);
});

test('authorized capability projection is fresh, client-only, invalidated and fail-closed', () => {
  assert.match(MAIN, /const \{ createHubCapabilityProjection, mergeAuthorizedCapabilities \} = require\('\.\/hubCapabilityProjection'\);/);
  assert.match(MAIN, /mergeAuthorizedCapabilities\(baseCapabilities, \{\s*clientMode,\s*advertised: hubCapabilities\.advertised\(\),\s*\.\.\.hubCapabilities\.accountFeatures\(\),\s*disclaimerVersion: hubCapabilities\.disclaimerVersion\(\)\s*\}\)/);
  assert.doesNotMatch(MAIN, /localCapabilitiesForRenderer[\s\S]{0,1600}hubModelFingerprints/,
    'the renderer projection must not advertise fingerprint capability from local stats/cached fields');
  assert.match(MAIN, /getCapabilities: async \(\) => \{\s*await hubCapabilities\.ensureFresh\(\);/);
  assert.match(MAIN, /function storeHubCredential[\s\S]{0,500}invalidateHubCapabilities\(\)/);
  assert.match(MAIN, /if \(settings\.hubMode === 'client'\) \{\s*startSyncNetworkMonitor\(\);[\s\S]{0,600}invalidateHubCapabilities\(\)/);
  assert.match(MAIN, /normalizedPatch\.sessionToken !== undefined \|\| normalizedPatch\.secret !== undefined\)[\s\S]{0,400}invalidateHubCapabilities\(\)/);
  assert.match(PROJECTION, /redirect: 'error'/);
  assert.match(PROJECTION, /cache: 'no-store'/);
  assert.match(PROJECTION, /let status = 'failed';/);
  assert.match(PROJECTION, /return status\(\) === 'supported';/);
  assert.match(PROJECTION, /projection.key === key \? projection.status : 'loading'/);
  assert.match(PROJECTION, /caps\.hubModelFingerprints === true && caps\.modelFingerprintVersion === 1/);
  assert.match(PROJECTION, /delete merged\.hubModelFingerprints;/);
  assert.match(PROJECTION, /if \(clientMode && advertised\) \{/);
});

test('public health and renderer capabilities do not expose provider choices, keyring, spend or incidents', () => {
  const capabilitiesFn = MAIN.slice(MAIN.indexOf('function localCapabilitiesForRenderer()'), MAIN.indexOf('async function requestHubRoute('));
  assert.doesNotMatch(capabilitiesFn, /\b(providers|providerChoices|keyring|keyringReady|spend|incidents)\s*:/);
  assert.match(capabilitiesFn, /modelEvidence: !clientMode/);
});

test('local paid probes are retired from shared and native overlays', () => {
  const trace = read('src/shared-ui/views/trace.js');
  const monitorActions = read('src/shared-ui/core/monitorActions.js');
  const winuiTrace = read('src/electron/renderer/platform/winui/trace.js');
  const winuiController = read('src/electron/renderer/platform/winui/controller.js');
  const macControls = read('src/electron/renderer/themes/macos-liquid-glass/workspaceControls.js');
  const desktopSettings = read('src/shared-ui/views/settingsDesktop.js');
  for (const source of [trace, monitorActions, winuiTrace, winuiController]) {
    assert.doesNotMatch(source, /data-evidence-open|evidence\.auto|evidence\.start|evidence\.authorize|monitorDialog/);
  }
  assert.doesNotMatch(trace, /data-evidence-open|data-evidence-editor/);
  assert.doesNotMatch(monitorActions, /\/api\/model-evidence['"`]/);
  assert.doesNotMatch(winuiTrace, /evidence\.auto|evidence\.start|setup/);
  assert.doesNotMatch(winuiController, /monitorDialog/);
  assert.doesNotMatch(macControls, /data-model-evidence-form|data-evidence-run|data-evidence-cancel/);
  assert.match(desktopSettings, /evidence\.retired/);
  assert.match(trace, /label\('retired'\)|evidence\.retired/);
  assert.match(winuiTrace, /evidence\.retired/);
  const evidenceActions = read('src/shared-ui/core/modelEvidenceActions.js');
  assert.doesNotMatch(evidenceActions, /fetchJson|\/api\/model-evidence/);
  const evidenceView = read('src/shared-ui/views/modelEvidence.js');
  assert.doesNotMatch(evidenceView, /type="password"|data-evidence-open|data-evidence-run|data-evidence-key/);
});

test('WinUI Model Fingerprint projection keeps the API key in the native password field only', () => {
  const settings = read('src/electron/renderer/platform/winui/settings.js');
  assert.match(settings, /supportsFingerprints\(state\.authorization\?\.capabilities\)/);
  assert.match(settings, /id: 'fp-form-secret', kind: 'password'/);
  assert.match(settings, /bind\('fingerprints', \['submit-form-with-secret'\]/);
  // The key is passed once as a command value; the projection never carries a value field.
  assert.doesNotMatch(settings, /kind: 'password'[\s\S]{0,200}value:/);
  const sharedView = read('src/shared-ui/views/modelFingerprints.js');
  assert.doesNotMatch(sharedView, /data-fingerprint-secret[^>]*value=/);
  assert.match(sharedView, /data-fingerprint-secret/);
  const nativeWorkspace = read('native/windows/Jiran.Mica/Workspace.xaml.cs');
  assert.doesNotMatch(nativeWorkspace, /MonitorDialog|frame\["monitor"\]|probeCount/);
});
