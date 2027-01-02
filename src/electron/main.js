'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, net, Notification, powerMonitor, screen, session, shell, systemPreferences, utilityProcess } = require('electron');
// The native downloader is needed only after the user requests an update.
let autoUpdater;
const { defaultDeviceId, loadDotEnv, parseBoolean, pidFileCandidates, sharedDataDir, normalizeHubUrl } = require('../shared/config');
const {
  CredentialStore,
  credentialSettingsForRenderer,
  hasCredentialSettings,
  persistSettingsAndCredentials,
  stripCredentialSettings,
  writePrivateJsonAtomic
} = require('../shared/credentialStore');
const { installSafeStdout } = require('../shared/safeStdio');
// Only the staging-dir cleanup is still wired: the manual npm check / download / reset
// actions left with the settings surface that had no buttons for them.
const { cleanupStaleStaging } = require('../shared/tokscaleUpdater');
const { appVersion } = require('../shared/appVersion');
const motionPreferenceApi = require('./motionPreference');

// Install EPIPE suppression before anything that might log. Without this,
// a closed parent pipe turns the next log call into an unhandled 'error'
// event and Electron pops a "JavaScript error in the main process" dialog.
installSafeStdout();
const {
  trackedClientsForDevice
} = require('../shared/clientTracking');
const { collectCustomRangeOnce, localTodayKey, lookupModelPricing } = require('../shared/collector');
const { createDeviceRuntime } = require('../shared/deviceRuntime');
const { externalAgentActive } = require('../shared/agentPidFile');
const { canFlushDesktopArchive, collectorScope, observeCollectorOwner } = require('../shared/collectorOwnership');
const { hubRangePeriod } = require('./hubRangePeriod');
const { createAccountNotifier } = require('./accountNotifier');
const { createRequestRouter } = require('./desktopRequestRouter');
const { createRequestRegistry } = require('./requestRegistry');
const {
  normalizeInitialRendererViewState,
  initialRendererViewStateQuery
} = require('./viewState');
const { createAppMenu } = require('./appMenu');
const { menuState } = require('./macMenu');
const { showCommandMenu } = require('./commandMenu');
const { createApplicationTray, TRAY_ICON_PATH } = require('./tray');
const { requireSafeHubTransport } = require('../shared/hubTransport');
const { isAllowedCodexLoginUrl } = require('../shared/codexLogin');
const { isAllowedVerificationUrl } = require('../shared/copilotDeviceFlow');
// The native menu, tray and dialogs localize from the same catalog the shared UI
// renders. The main process used to keep its own copy, which silently lost every
// `menu.*`/`nav.*` string the redesign added. The catalog is an ES module; Node
// 22.12+ (and therefore Electron's bundled Node) requires it directly.
const { SUPPORTED_LOCALES, resolveLocale, t: translate } = require('../shared-ui/core/i18n.js');
// Same formatter the dashboard uses, so the tray tooltip never disagrees with it.
const { formatCompact: formatCompactTokens } = require('../shared-ui/core/format.js');

const {
  appUpdateInstallSupport,
  checkLatestRelease,
  needsLegacyRevisionCompatibility,
  deriveAppUpdateAvailability,
  downloadedAppUpdateMatchesLatest,
  installFailureErrorKind,
  isPrereleaseVersion,
  mergeLatestReleaseMetadata,
  normalizeUpdateChannel,
  RELEASES_HTML_URL,
  shouldSkipAppUpdateCheck,
  UPDATE_CHANNEL_PRERELEASE,
  UPDATE_CHANNEL_STABLE,
  updateInstallQuitPolicy
} = require('../shared/appUpdater');
const semver = require('semver');
const { compareProjectVersions } = require('../shared/versioning');
const { normalizeCurrency, resolveEffectiveRates, configureRates } = require('../shared/currency');
const { fetchRates, isCacheStale } = require('../shared/exchangeRates');
const { aggregateDevices, aggregateHistory } = require('../shared/usage');
const { fetchBufferedWithTimeout, fetchWithTimeout } = require('../shared/http');
const { createSessionUploadTracker, createSyncHistoryTracker, postSyncPayload } = require('../shared/syncPayload');
const { renameDeviceOnHub, readDeviceIdentity, writeDeviceIdentity } = require('../shared/deviceIdentity');
// Collection cadence is no longer configurable — see src/shared/collectorConfig.js.
const { createSyncRecovery } = require('./syncRecovery');
const { createSyncUploadSink } = require('../shared/syncUploadSink');
const { createSyncSummaryTransformer } = require('../shared/syncSummary');
const { learnFleetTimeZone, normalizeTimeZone, resolveFleetTimeZone } = require('../shared/fleetTimeZone');
const { mergedLocalAllTimeSessions } = require('../shared/localSessions');
const { historyPreview, historyRevision } = require('../shared/history');
const { createModelMonitor } = require('./modelMonitor');
const { loadCallEvidence } = require('./callEvidence');
const { readSessionDetail } = require('../shared/sessionDetail');
const { createModelEvidenceStore } = require('./modelEvidenceStore');
const { createHubCapabilityProjection, mergeAuthorizedCapabilities } = require('./hubCapabilityProjection');
const linuxAutostart = require('./linuxAutostart');
const macosAutostart = require('./macosAutostart');
const { classifyStreamFailure, stableSyncFailureCode } = require('./syncConnection');
const { createLocalProjection } = require('./collectorProjection');
const localProjection = createLocalProjection();
const { composeLocalSyncStats, reattachLocalNativeView } = require('./syncDisplayStats');
const {
  emptyDesktopSnapshotCache,
  readDesktopSnapshotCache,
  writeDesktopSnapshotCache,
  writeDesktopSnapshotCacheAsync
} = require('./desktopSnapshotCache');
const { normalizeSyncUploadIntervalMs, uploadResponseError } = require('../shared/syncUploadScheduler');
const { createUpdateInstallQuitGuard, observeUpdateInstallHandoff } = require('./updateInstallQuit');
const {
  classifySettingsChange,
  envelopeFromSettings,
  usageConfigFromSettings
} = require('./runtimeConfig');
const { runManualDeviceRefresh } = require('./deviceRuntimeCoordinator');
const { applyWindowsChrome } = require('./windowsChrome');
const { observeWindowsSurface } = require('./windowsBackdrop');
const { applyMacosNativeWindowButtons } = require('./macosWindowChrome');
const { windowAppearance } = require('./windowAppearance');
const {
  MACOS_GLASS_LIQUID,
  macosLiquidGlassAvailable,
  macosLiquidGlassGeneration,
  macosNativeOverlaysEnabled
} = require('./macosGlassMode');
const {
  applyMacosGlass,
  refreshMacosGlass,
  macosGlassBackdropMode,
  syncMacosToolbar,
  loadMacosGlassApi,
  clearMacosGlass,
  syncMacosMinimizeBacking,
  restoreMacosMinimizeBacking,
  macosLiquidGlassSupported
} = require('./macosGlassNative');
const { clearWorkspaceControls, syncWorkspaceControls } = require('./macosWorkspaceControls');
const { clearMacosOverview, syncMacosOverview } = require('./macosOverview');
const { configureLinuxDisplayBackend } = require('./linuxDisplay');
const { migrateLegacyUserData } = require('./userDataMigration');
const { migrateLegacySharedData } = require('../shared/sharedDataMigration');
const { startPerfProbe } = require('./perfProbe');
const { createSseFrameSplitter } = require('./sseFrames');
const { createSseRecovery } = require('../shared-ui/core/sseRecovery.js');
const { createCollectorProcess } = require('./collectorProcess');

if (!app.isPackaged) loadDotEnv();
configureLinuxDisplayBackend({ app, platform: process.platform, env: process.env, argv: process.argv });

const APP_NAME = 'Jiran';
// Install/directory identity (userData anchor); the user-visible name is
// localized through the `brand.name` i18n key — zh shows 计然.
// Release pages for the current repo plus the pre-rename `token-monitor-suite`,
// so cached updater metadata and in-app links keep working across the 计然 migration.
const RELEASE_URL_PREFIXES = [
  'https://github.com/IGNGserver/jiran-monitor/releases/',
  'https://github.com/IGNGserver/jiran/releases/',
  'https://github.com/IGNGserver/token-monitor-suite/releases/'
];
const WIN_ICON_PATH = path.join(__dirname, '..', '..', 'build', 'icons', 'icon.ico');
const PNG_ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'icon.png');
// The macOS Dock tile must sit inside Apple's 824/1024 icon grid or it reads
// ~24% larger than every neighbouring app; Windows/Linux have no such grid and
// keep the full-bleed render, so the Dock icon is a separate asset.
const MAC_ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'icon-mac.png');
const APP_ICON_PATH = process.platform === 'win32' && fs.existsSync(WIN_ICON_PATH)
  ? WIN_ICON_PATH
  : PNG_ICON_PATH;
const DOCK_ICON_PATH = process.platform === 'darwin' && fs.existsSync(MAC_ICON_PATH)
  ? MAC_ICON_PATH
  : APP_ICON_PATH;

// Keep the initial workspace roomy. Compact desktop navigation supports side-by-side windows.
const DEFAULT_WINDOW = { width: 1180, height: 780 };
const WINDOW_LIMITS = { minWidth: 520, minHeight: 480, maxWidth: 2560, maxHeight: 1600 };
const ZOOM_LIMITS = { min: 0.7, max: 1.6, step: 0.1 };
// The shared UI is also served to browsers by the Hub, where its CSP allows
// inline styles because the view templates carry per-row colours and bar widths
// as `style` attributes. The desktop renderer loads the same code, so
// `style-src` must match or every bar, swatch and share meter renders unstyled.
// `script-src` deliberately stays strict: no inline script is used anywhere.
// `img-src` gains `file:` because the packaged client icons resolve from the
// app's asset tree rather than an HTTP route.
const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: file:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ');
const HUB_MODE_VALUES = new Set(['local', 'client']);
const LANGUAGE_VALUES = new Set(['auto', ...SUPPORTED_LOCALES]);
const HUB_REQUEST_TIMEOUT_MS = 15 * 1000;
const COLLECTOR_SCAN_TIMEOUT_MS = 180 * 1000;
// Deliberate: the desktop app reaches the Hub and the rate source with the plain
// runtime fetch, i.e. it does NOT follow HTTP(S)_PROXY. The operator decision was
// that a workstation's proxy must not silently become the sync path; only the
// per-provider quota collectors (shared/outboundFetch) honour proxy env today.
// The Docker Hub emits a heartbeat every 30 seconds by default. Allow two
// missed beats before treating a half-open stream as disconnected.
const SSE_IDLE_TIMEOUT_MS = 90 * 1000;
const SYNC_RECOVERY_TIMEOUT_MS = 20 * 1000;
const DEFAULT_WATCH_UPLOAD_INTERVAL_MS = 5000;
const DEFAULT_HIDDEN_WINDOW_IDLE_MS = 5 * 60 * 1000;
const MAX_CUSTOM_RANGE_CACHE = 16;
// Keep legacy menu identifiers routable across upgrades.
const SHARED_UI_VIEW_IDS = new Set(['overview', 'usage', 'devices', 'limits', 'trends', 'accounts', 'management', 'settings']);

let mainWindow = null;
let winUIFailed = false;
const { workspacePath, startWinUI } = require('./winuiHost');
let applicationTray = null;
let refreshApplicationTrayMenu = () => {};
let settingsPath = null;
let settings = null;
let persistedSettingsSnapshot = null;
let credentialStore = null;
let credentialStorageErrorShown = false;
let deviceIdentity = null;
let rendererViewState = normalizeInitialRendererViewState();
let initialWindowCreated = false;
let idleWindowParkedInTray = false;
let hiddenWindowIdleTimer = null;
const customRangeCache = new Map();
const desktopSyncHistoryTracker = createSyncHistoryTracker();
const desktopSessionTracker = createSessionUploadTracker();

function resolveDesktopWatchUploadIntervalMs() {
  const raw = process.env.TOKEN_MONITOR_SYNC_UPLOAD_INTERVAL_MS ?? process.env.JIRAN_SYNC_UPLOAD_INTERVAL_MS;
  if (raw === undefined || String(raw).trim() === '') return DEFAULT_WATCH_UPLOAD_INTERVAL_MS;
  return normalizeSyncUploadIntervalMs(raw);
}

function resolveHiddenWindowIdleMs() {
  const raw = process.env.TOKEN_MONITOR_HIDDEN_WINDOW_IDLE_MS ?? process.env.JIRAN_HIDDEN_WINDOW_IDLE_MS;
  if (raw === undefined || String(raw).trim() === '') return DEFAULT_HIDDEN_WINDOW_IDLE_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_HIDDEN_WINDOW_IDLE_MS;
  return Math.trunc(parsed);
}

app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.igng.tokenmonitor');
// 计然 / Jiran rename: Electron derives userData from app.getName(), so the profile must be
// carried over from the legacy `Token Monitor` folder before anything reads it.
const userDataMigration = migrateLegacyUserData({ appDataDir: app.getPath('appData'), appName: APP_NAME });
if (userDataMigration.migrated && userDataMigration.skipped?.length) {
  // Chromium caches and stale singleton locks are intentionally not carried over;
  // say so once so a large legacy profile does not look half-migrated.
  console.log(`[userdata] migrated profile from ${userDataMigration.source}; skipped ${userDataMigration.skipped.length} disposable entries`);
}
// Same directory-name change applies to the shared runtime state (device identity,
// archives, tokscale cache): merge the legacy folder forward before any read/write.
migrateLegacySharedData();

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.exit(0);

const HOME_LIMIT_ACCOUNT_COUNT_DEFAULT = 3;
const HOME_LIMIT_ACCOUNT_COUNT_MAX = 12;
// Runtime state the main process owns. The renderer neither reads them nor may
// write them: a stray write would silently discard a restored window or an
// update decision. tests/electron/settingsMigration.test.js pins both halves.
const INTERNAL_ONLY_SETTING_KEYS = Object.freeze([
  'windowBounds', 'lastViewState', 'lastPostedDeviceId', 'appUpdate'
]);

const LEGACY_LOCAL_LIMIT_SETTING_KEYS = Object.freeze([
  'claudeWebCookie',
  'opencodeCookie',
  'opencodeProfiles',
  'openrouterProfiles',
  'deepseekApiKey',
  'minimaxApiKey',
  'copilotApiToken',
  'copilotEnterpriseHost',
  'zaiApiKey',
  'zaiTeamApiKey',
  'zaiTeamOrganizationId',
  'zaiTeamProjectId',
  'volcengineAccessKeyId',
  'volcengineSecretAccessKey',
  'volcengineRegion',
  'qoderCookie',
  'qoderSite',
  'qoderCookieMode',
  'cursorManualAccountConfigured',
  'kimiApiKey',
  'kimiWebAccessToken',
  'ollamaCookie',
  'codexManagedAccounts',
  'mimoManagedAccounts'
]);

// Keys that no longer have any surface to write them. A retired key must be
// dropped on the way IN (settings.json) and on the way BACK (an IPC patch from an
// old renderer or preload), or it silently keeps shaping runtime behaviour.
const RETIRED_SETTING_KEYS = Object.freeze([
  'systemGlass', 'macosGlassStyle', 'macos27Style', 'windowsBackdrop',
  // Window/widget era.
  'windowBehavior', 'alwaysOnTop', 'floatingBubbleEnabled', 'floatingBubbleTrigger',
  'floatingBubbleContent', 'floatingBubbleCustomLayout', 'floatingBubbleBounds', 'showTrayIcon',
  'trayMode', 'startInTray', 'trayContent', 'trayCustomLayout',
  'showTrayProviderBadge', 'windowToggleShortcut', 'edgeDrawerEnabled',
  // Device-side quota probing: the Hub owns accounts and publishes the limits.
  'limitsEnabled', 'limitProviders',
  // The retired service-status panel.
  'serviceProviderDisplayOrder', 'hiddenServiceProviders', 'serviceStatusRefreshMs',
  // Borderless-widget geometry and the pre-SSE local poll cadence.
  'refreshMs', 'glassOpacity', 'glassBlur',
  // Client selection: every wired harness is tracked, so a persisted subset (and
  // its migration marker) must not linger, and neither may the tool-list display
  // preferences or the untracked-client usage archive that fed them.
  'clients', 'migratedDefaultClients',
  'clientDisplayOrder', 'hiddenClients', 'pinnedClients', 'archivedClientUsage',
  // Collection cadence: fixed by src/shared/collectorConfig.js now, so no
  // settings.json value or IPC patch may narrow what is collected.
  'projectsEnabled', 'historyEnabled', 'historyIntervalMs',
  'sessionUsageArchiveEnabled', 'wslScanEnabled', 'allTimeSince',
  'collectionMode', 'collectionIntervalMs', 'watchEnabled', 'watchDebounceMs',
  'syncUploadIntervalMs',
  // Features retired together with the settings surface that reached them.
  'discordRpcEnabled', 'exportAutoEnabled', 'exportDir', 'exportIntervalMs',
  'customModelPricing', 'automaticAppUpdates',
  // Display / ordering preferences no view reads any more.
  'viewDisplayOrder', 'hiddenViews', 'homeModuleOrder', 'hiddenHomeModules',
  'themeColors', 'vendorColors', 'showLiveDot', 'showToolIcons', 'titleIconOnly',
  'showCompactTotalTokens', 'showHomeLimitBars', 'showHomeLimitProviderNames',
  'showLimitSource', 'showLimitUsed', 'maskLimitAccountEmails',
  'limitProviderOrder', 'homeLimitProviderOrder', 'hiddenHomeLimitProviders'
]);

const UI_FLAG_PREFIX = 'token-monitor.';
function isUiFlagKey(key) {
  return String(key || '').startsWith(UI_FLAG_PREFIX);
}

function withoutInternalOnlyKeys(value) {
  const clean = { ...(value || {}) };
  for (const key of INTERNAL_ONLY_SETTING_KEYS) delete clean[key];
  return clean;
}

function withoutRetiredKeys(value) {
  const clean = { ...(value || {}) };
  for (const key of RETIRED_SETTING_KEYS) delete clean[key];
  return clean;
}

function stripLegacyLocalLimitSettings(value) {
  const clean = { ...(value || {}) };
  for (const key of LEGACY_LOCAL_LIMIT_SETTING_KEYS) delete clean[key];
  return clean;
}

function hasLegacyLocalLimitSettings(value) {
  return LEGACY_LOCAL_LIMIT_SETTING_KEYS.some((key) => Object.hasOwn(value || {}, key));
}

function normalizeHomeLimitAccountCount(value) {
  const count = Math.trunc(Number(value));
  if (!Number.isFinite(count)) return HOME_LIMIT_ACCOUNT_COUNT_DEFAULT;
  return Math.max(1, Math.min(HOME_LIMIT_ACCOUNT_COUNT_MAX, count));
}

function defaultSettings() {
  const envHubUrl = normalizeHubUrl(process.env.TOKEN_MONITOR_HUB_URL || '');
  return {
    // Connection (the settings page's 连接 group).
    hubMode: envHubUrl ? 'client' : 'local',
    hubUrl: envHubUrl,
    secret: process.env.TOKEN_MONITOR_SECRET || '',
    allowInsecureHubHttp: parseBoolean(process.env.TOKEN_MONITOR_ALLOW_INSECURE_HTTP, false),
    // Keep the configured value empty when no explicit ID was supplied. The
    // hostname remains the runtime fallback when the usage envelope is built,
    // which lets the settings UI show its placeholder instead of persisting a
    // value the user never chose.
    deviceId: normalizeDeviceIdValue(process.env.TOKEN_MONITOR_DEVICE_ID, ''),
    // Display (the settings page's 显示 group) plus the browser preferences the
    // shared UI persists through its prefs channel.
    theme: 'system',
    windowSurface: appearance().read(),
    reduceMotion: 'system',
    language: 'auto',
    currency: normalizeCurrency(process.env.TOKEN_MONITOR_CURRENCY || 'USD'),
    currencyRates: {},
    heatmapMetric: 'cost',
    homeActiveDaysWindow: 'all',
    homeLimitAccountCount: HOME_LIMIT_ACCOUNT_COUNT_DEFAULT,
    // Behaviour (the settings page's 行为 group) and the tray's pause switch.
    startAtLogin: false,
    closeToTray: parseBoolean(process.env.TOKEN_MONITOR_CLOSE_TO_TRAY, true),
    startHidden: parseBoolean(process.env.TOKEN_MONITOR_START_HIDDEN, true),
    collectionPaused: parseBoolean(process.env.TOKEN_MONITOR_COLLECTION_PAUSED, false),
    updateChannel: UPDATE_CHANNEL_STABLE,
    // Main-process-owned runtime state, never offered to the renderer.
    windowBounds: null,
    lastViewState: { period: 'today', breakdown: 'tool' },
    lastPostedDeviceId: '',
    zoomFactor: 1,
    appUpdate: {
      lastCheckedAt: null,
      lastKnownLatest: null,
      dismissedVersion: null,
      installedVersion: null,
      installedChannel: null,
      noChannelRelease: false
    }
  };
}



function normalizeHeatmapMetric(value, fallback = 'cost') {  const next = String(value || '').trim();
  if (next === 'tokens' || next === 'cost') return next;
  return fallback === 'tokens' ? 'tokens' : 'cost';
}

function normalizeHomeActiveDaysWindow(value, fallback = 'all') {
  const next = String(value || '').trim();
  if (next === 'year') return 'year';
  if (next === 'all') return 'all';
  return fallback === 'year' ? 'year' : 'all';
}

const THEME_VALUES = new Set(['system', 'light', 'dark']);
function normalizeThemeChoice(value, fallback = 'system') {
  const raw = String(value || '').trim().toLowerCase();
  if (THEME_VALUES.has(raw)) return raw;
  return THEME_VALUES.has(fallback) ? fallback : 'system';
}


// The device id is the Hub's row key and part of local file names, so only
// path/URL-unsafe characters are replaced. Case is preserved deliberately:
// rewriting "Work-PC" to "work-pc" would register a second device upstream.
function normalizeDeviceIdValue(value, fallback = '') {
  const cleaned = String(value || '').trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  return cleaned || fallback;
}





function electronUsageConfig(errorPrefix) {
  const base = usageConfigFromSettings(settings, {
    agentVersion: appVersion(),
    agentRuntime: 'electron-widget',
    commandTimeoutMs: 120 * 1000,
    defaultDeviceId: defaultDeviceId(),
    dailyHistoryArchiveWriteEnabled: () => !isExternalAgentActive(),
    onError: (error, reason) => console.log(`[${errorPrefix}] ${reason}: ${error.message}`),
    logger: (message) => console.log(`[${errorPrefix}] ${message}`)
  });
  return {
    ...base,
    readOnlyArchives,
    hostSyncTransform: Boolean(collectorRuntimeDeps().createUsageRuntime)
  };
}


function electronDeviceEnvelope() {
  return envelopeFromSettings(settings, {
    defaultDeviceId: defaultDeviceId(),
    agentVersion: appVersion(),
    agentRuntime: 'electron-widget'
  });
}








function normalizeHubMode(value, fallback = 'local') {
  const next = String(value || '').trim();
  const safeFallback = HUB_MODE_VALUES.has(fallback) ? fallback : 'local';
  return HUB_MODE_VALUES.has(next) ? next : safeFallback;
}

function normalizeLanguageSetting(value, fallback = 'auto') {
  const raw = String(value || '').replace(/_/g, '-').trim();
  const lower = raw.toLowerCase();
  if (lower === 'auto') return 'auto';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  if (lower === 'zh-tw' || lower.startsWith('zh-hant') || /-(tw|hk|mo)\b/i.test(raw)) return 'zh-TW';
  if (lower === 'zh-cn' || lower.startsWith('zh-hans') || /-(cn|sg|my)\b/i.test(raw)) return 'zh-CN';
  return LANGUAGE_VALUES.has(raw) ? raw : fallback;
}

function clampZoom(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(ZOOM_LIMITS.max, Math.max(ZOOM_LIMITS.min, Number(n.toFixed(2))));
}

function isBoundsOnScreen(bounds) {
  if (!bounds || typeof bounds.x !== 'number' || typeof bounds.y !== 'number') return false;
  try {
    const display = screen.getDisplayMatching({
      x: bounds.x, y: bounds.y, width: bounds.width || 1, height: bounds.height || 1
    });
    const wa = display.workArea;
    return bounds.x + bounds.width > wa.x &&
      bounds.x < wa.x + wa.width &&
      bounds.y + bounds.height > wa.y &&
      bounds.y < wa.y + wa.height;
  } catch (_) { return false; }
}

function restoredBounds() {
  const saved = settings?.windowBounds;
  if (!saved || typeof saved.width !== 'number' || typeof saved.height !== 'number') return null;
  const width = Math.min(WINDOW_LIMITS.maxWidth, Math.max(WINDOW_LIMITS.minWidth, saved.width));
  const height = Math.min(WINDOW_LIMITS.maxHeight, Math.max(WINDOW_LIMITS.minHeight, saved.height));
  if (!isBoundsOnScreen({ ...saved, width, height })) return { width, height };
  return { x: saved.x, y: saved.y, width, height };
}

let persistBoundsTimer = null;

function stopPersistBoundsTimer() {
  if (persistBoundsTimer) clearTimeout(persistBoundsTimer);
  persistBoundsTimer = null;
}


// Load settings once and, on that first load, seed the in-memory view state
// from the persisted snapshot so a cold start reopens the last-used view.
function ensureSettingsLoaded() {
  if (settings) return settings;
  settings = readSettings();
  ensureDesktopSnapshotCacheLoaded();
  ensureDeviceIdentityLoaded();
  // Bare hub host/IP defaults to http://
  {
    const normalizedHubUrl = normalizeHubUrl(settings.hubUrl);
    if (normalizedHubUrl !== (settings.hubUrl || '')) {
      settings.hubUrl = normalizedHubUrl;
      saveSettings();
    }
  }
  // Discard cached release metadata from older builds that queried upstream.
  // The pre-rename repo stays valid: GitHub 301-redirects it, and cached records
  // were written with the old htmlUrl before IGNGserver/jiran existed.
  if (settings.appUpdate?.lastKnownLatest?.htmlUrl && !RELEASE_URL_PREFIXES.some((prefix) => settings.appUpdate.lastKnownLatest.htmlUrl.startsWith(prefix))) {
    settings.appUpdate = { ...settings.appUpdate, lastKnownLatest: null, lastCheckedAt: null, dismissedVersion: null };
    saveSettings();
  }
  persistedSettingsSnapshot = cloneSettingsSnapshot(settings);
  rendererViewState = normalizeInitialRendererViewState(settings.lastViewState, rendererViewState);
  return settings;
}

function updateRendererViewState(patch) {
  const previous = rendererViewState;
  rendererViewState = normalizeInitialRendererViewState({
    ...rendererViewState,
    ...(patch || {})
  }, rendererViewState);
  const changed = previous.period !== rendererViewState.period
    || previous.breakdown !== rendererViewState.breakdown;
  if (changed && settings) {
    settings.lastViewState = { ...rendererViewState };
    saveSettings();
  }
  return rendererViewState;
}














const normalWindowBounds = new WeakMap();

function readWindowClientBounds(win) {
  if (!win || win.isDestroyed()) return null;
  const rect = process.platform === 'win32' && typeof win.getContentBounds === 'function'
    ? win.getContentBounds()
    : win.getBounds();
  if (!rect || !Number.isFinite(rect.width) || !Number.isFinite(rect.height)) return null;
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height)
  };
}

function readNormalBounds(win) {
  if (!win || win.isDestroyed()) return null;
  const isNormal = !win.isMaximized?.() && !win.isMinimized?.() && !win.isFullScreen?.();
  if (isNormal && !win.winUI) {
    const live = readWindowClientBounds(win);
    if (live) {
      normalWindowBounds.set(win, live);
      return live;
    }
  }
  const cached = normalWindowBounds.get(win);
  if (cached) return { ...cached };
  const fallback = typeof win.getNormalBounds === 'function' ? win.getNormalBounds() : win.getBounds();
  return fallback
    ? {
      x: Math.round(fallback.x),
      y: Math.round(fallback.y),
      width: Math.round(fallback.width),
      height: Math.round(fallback.height)
    }
    : null;
}

function schedulePersistBounds(rect) {
  if (!rect || !Number.isFinite(rect.width) || !Number.isFinite(rect.height)) return;
  const next = {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height)
  };
  stopPersistBoundsTimer();
  persistBoundsTimer = setTimeout(() => {
    persistBoundsTimer = null;
    if (!settings) return;
    const prev = settings.windowBounds || {};
    // A normal window keeps its position and size across restarts.
    if (prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height) return;
    settings.windowBounds = next;
    try {
      saveSettings();
    } catch (error) {
      console.log(`[window] could not persist bounds: ${error.message}`);
    }
  }, 300);
}

function persistBoundsSoon() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.winUI) return;
  if (mainWindow.isMinimized() || mainWindow.isMaximized() || mainWindow.isFullScreen()) return;
  const next = readWindowClientBounds(mainWindow);
  if (!next) return;
  normalWindowBounds.set(mainWindow, next);
  schedulePersistBounds(next);
}

// Hash navigation can reset Electron's reported zoom to 1 while Chromium
// still paints at the applied scale. Keep the exact per-window factor for
// Liquid Glass, including appearance previews and keyboard shortcuts.
const appliedMacZoom = new WeakMap();
function applyZoomFactor(target = mainWindow, value = settings.zoomFactor) {
  if (!target || target.isDestroyed()) return;
  const zoom = clampZoom(value);
  target.webContents.setZoomFactor(zoom);
  if (process.platform === 'darwin') {
    const changed = appliedMacZoom.get(target) !== zoom;
    appliedMacZoom.set(target, zoom);
    if (changed && effectiveWindowSurface() === MACOS_GLASS_LIQUID) {
      target.webContents.send('window:systemAppearance', systemAppearance(target));
    }
  }
}

function macosControlZoom(win) {
  return appliedMacZoom.get(win) ?? win.webContents.getZoomFactor();
}

function macosEditorRequest(win, request) {
  if (!request) return request;
  if (request.anchorLost === true) return { anchorLost: true, id: request.id };
  return { ...request, liquidGlass: effectiveWindowSurface() === MACOS_GLASS_LIQUID, nativeZoom: macosControlZoom(win) };
}

function setZoomFactor(value) {
  const next = clampZoom(value);
  if (next === clampZoom(settings.zoomFactor)) return;
  settings.zoomFactor = next;
  saveSettings();
  applyZoomFactor();
}

function adjustZoom(delta) {
  setZoomFactor(clampZoom(settings.zoomFactor) + delta);
}

function normalizeCurrencyOverrides(value) {
  const out = {};
  if (value && typeof value === 'object') {
    for (const [code, raw] of Object.entries(value)) {
      const key = normalizeCurrency(code, '');
      const num = Number(raw);
      // normalizeCurrency falls back to 'USD' for unknown codes; excluding 'USD'
      // drops both unknown codes and any attempt to override the USD base (always 1).
      if (key !== 'USD' && Number.isFinite(num) && num > 0) out[key] = num;
    }
  }
  return out;
}

function ensureCredentialStore() {
  if (!credentialStore) credentialStore = new CredentialStore(app.getPath('userData'));
  return credentialStore;
}

function reportCredentialStorageError(context, error) {
  const detail = error?.message || String(error || 'Unknown error');
  console.error(`[credentials] ${context}: ${detail}`);
  if (credentialStorageErrorShown || !app.isReady()) return;
  credentialStorageErrorShown = true;
  try {
    dialog.showErrorBox(
      'Credential storage error',
      `${nativeShellText('brand.name')} could not safely access credentials.json (${context}). The save was stopped and previous data was restored where possible. Check the file's JSON and permissions, then restart the app.\n\n${detail}`
    );
  } catch (_) {}
}

function loadCredentialSettings(saved) {
  try {
    const store = ensureCredentialStore();
    store.migrateLegacySettings(saved);
    store.clearRemovedHubCredentials();
    store.clearLegacyLocalLimitCredentials();
    const stored = store.settingsCredentials();
    // Cleanup is intentionally independent from the migration marker. If the
    // first cleanup write fails after credentials.json was committed, retry on
    // every startup until no credential keys remain in settings.json.
    if (hasCredentialSettings(saved)) {
      try {
        writePrivateJsonAtomic(settingsPath, stripCredentialSettings(saved));
      } catch (error) {
        reportCredentialStorageError('could not remove migrated credentials from settings.json', error);
      }
    }
    return stored;
  } catch (error) {
    reportCredentialStorageError('could not load credentials.json', error);
    return {};
  }
}

function invalidateLegacyLocalLimitCredentialFiles() {
  const legacyPaths = [
    path.join(app.getPath('userData'), 'mimo-credentials'),
    path.join(app.getPath('userData'), 'managed-codex-homes')
  ];
  for (const legacyPath of legacyPaths) {
    try {
      fs.rmSync(legacyPath, { recursive: true, force: true });
    } catch (error) {
      console.warn(`[credentials] Could not remove legacy local credential path ${legacyPath}: ${error.message}`);
    }
  }
}

function sanitizeSavedSettings(saved) {
  const sanitized = stripLegacyLocalLimitSettings(saved);
  if (hasLegacyLocalLimitSettings(saved)) {
    try {
      writePrivateJsonAtomic(settingsPath, stripCredentialSettings(sanitized));
    } catch (error) {
      reportCredentialStorageError('could not remove legacy local account settings', error);
    }
  }
  return sanitized;
}

function invalidateLegacyLocalLimitData() {
  try {
    ensureCredentialStore().clearLegacyLocalLimitCredentials();
  } catch (error) {
    reportCredentialStorageError('could not invalidate legacy local credentials', error);
  }
  invalidateLegacyLocalLimitCredentialFiles();
}

function readSettings() {
  settingsPath = path.join(app.getPath('userData'), 'settings.json');
  try {
    const defaults = defaultSettings();
    let saved = {};
    try {
      const loaded = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      saved = !loaded || typeof loaded !== 'object' || Array.isArray(loaded) ? {} : loaded;
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn(`[settings] Could not load settings.json: ${error.message}`);
    }
    if (process.platform !== 'win32') {
      try {
        const stat = fs.lstatSync(settingsPath);
        if (stat.isFile() && !stat.isSymbolicLink()) fs.chmodSync(settingsPath, 0o600);
      } catch (_) {}
    }
    const rawSaved = saved;
    saved = sanitizeSavedSettings(rawSaved);
    const storedCredentials = loadCredentialSettings(saved);
    if (!saved.secret && defaults.secret) delete saved.secret;
    const merged = { ...defaults, ...saved, ...storedCredentials };
    // Migrate older configs that predate hubMode: infer from hubUrl. Legacy
    // Host mode is intentionally mapped to local because the app no longer
    // embeds or exposes a Hub server.
    if (saved.hubMode === undefined) {
      merged.hubMode = (saved.hubUrl && String(saved.hubUrl).trim()) ? 'client' : 'local';
    }
    if (String(merged.hubMode || '').trim() === 'host') merged.hubMode = 'local';
    delete merged.hubHostPort;
    delete merged.hubHostSecret;
    delete merged.hubHostAdminSecret;
    delete merged.hubAccountCredentialKey;
    merged.homeLimitAccountCount = normalizeHomeLimitAccountCount(merged.homeLimitAccountCount);
    merged.heatmapMetric = normalizeHeatmapMetric(merged.heatmapMetric);
    merged.homeActiveDaysWindow = normalizeHomeActiveDaysWindow(merged.homeActiveDaysWindow);
    merged.reduceMotion = motionPreferenceApi.normalize(merged.reduceMotion);
    merged.windowSurface = appearance().read(saved);
    merged.theme = normalizeThemeChoice(merged.theme);
    merged.deviceId = normalizeDeviceIdValue(merged.deviceId, '');
    merged.collectionPaused = parseBoolean(merged.collectionPaused, false);
    merged.closeToTray = parseBoolean(merged.closeToTray, true);
    merged.startHidden = parseBoolean(merged.startHidden, true);
    merged.updateChannel = normalizeUpdateChannel(merged.updateChannel);
    if (saved.lastViewState !== undefined) {
      merged.lastViewState = normalizeInitialRendererViewState(saved.lastViewState);
    }
    merged.hubMode = normalizeHubMode(merged.hubMode);
    merged.language = normalizeLanguageSetting(merged.language);
    merged.currency = normalizeCurrency(merged.currency);
    merged.currencyRates = normalizeCurrencyOverrides(merged.currencyRates);
    delete merged.hubAdminSecret;
    merged.allowInsecureHubHttp = parseBoolean(merged.allowInsecureHubHttp, false);
    // Retired keys are dropped rather than migrated: nothing reads them now, and
    // leaving them in settings.json would imply they still do something — most
    // importantly a stale collector-cadence or client-selection value that would
    // otherwise keep narrowing collection behind a UI that cannot show it.
    invalidateLegacyLocalLimitData();
    // Retired keys are dropped rather than migrated: nothing reads them now, and
    // leaving them in settings.json would imply they still do something — most
    // importantly a stale collector-cadence or client-selection value that would
    // otherwise keep narrowing collection behind a UI that cannot show it.
    return withoutRetiredKeys(merged);
  }
  catch (_error) {
    return defaultSettings();
  }
}

function cloneSettingsSnapshot(value) {
  return JSON.parse(JSON.stringify(value || {}));
}

function saveSettings(options = {}) {
  const previousSettings = cloneSettingsSnapshot(persistedSettingsSnapshot || settings);
  try {
    persistSettingsAndCredentials({
      store: ensureCredentialStore(),
      settingsPath,
      settings,
      previousSettings
    });
    persistedSettingsSnapshot = cloneSettingsSnapshot(settings);
    return true;
  } catch (error) {
    settings = previousSettings;
    reportCredentialStorageError('could not persist settings', error);
    if (options.throwOnError) throw error;
    return false;
  }
}

function linuxAutostartOptions() {
  // AppImage exposes a stable image path through APPIMAGE. Native packages
  // such as .deb do not, so use Electron's installed executable path instead
  // of process.execPath when available (the latter can be a transient AppImage
  // mount path during startup).
  if (process.platform !== 'linux') return {};
  const appImagePath = String(process.env.APPIMAGE || '').trim();
  if (appImagePath) return { appPath: appImagePath };
  try {
    const executablePath = String(app.getPath('exe') || '').trim();
    if (executablePath) return { appPath: executablePath };
  } catch (_) { /* app.getPath('exe') may be unavailable before ready */ }
  return { appPath: process.execPath };
}

function macosAutostartOptions() {
  if (process.platform !== 'darwin') return {};
  return { appPath: electronLoginItemPath() };
}

function clearLegacyMacosLoginItem() {
  if (process.platform !== 'darwin') return;
  try {
    if (app.getLoginItemSettings().openAtLogin) {
      app.setLoginItemSettings({ openAtLogin: false });
    }
  } catch (_) { /* best-effort cleanup of legacy SMAppService login item */ }
}

// A login-item launch carries this argument so the window stays in the tray; it is
// deliberately separate from the retired `--started-at-login` marker, which is only
// recognised on read for entries older builds left behind.
const HIDDEN_LAUNCH_ARG = '--hidden';

function hiddenLaunchRequested() {
  return process.argv.includes(HIDDEN_LAUNCH_ARG);
}

function loginItemEnabledHere() {
  if (!app.isPackaged) return false;
  // Electron login items only cover Windows; on Linux and macOS we manage our
  // own autostart entries (XDG desktop file / LaunchAgent plist) so sign-in
  // launches receive `--hidden`.
  if (process.platform === 'linux') return linuxAutostart.autostartSupported(linuxAutostartOptions());
  if (process.platform === 'darwin') return macosAutostart.autostartSupported(macosAutostartOptions());
  return true;
}

function currentLoginItemState() {
  if (!loginItemEnabledHere()) return false;
  if (process.platform === 'linux') return linuxAutostart.isAutostartEnabled(linuxAutostartOptions());
  if (process.platform === 'darwin') return macosAutostart.isAutostartEnabled(macosAutostartOptions());
  try { return Boolean(app.getLoginItemSettings().openAtLogin); }
  catch (_) { return false; }
}

function electronLoginItemPath() {
  try {
    const executablePath = String(app.getPath('exe') || '').trim();
    if (executablePath) return executablePath;
  } catch (_) { /* app.getPath('exe') may be unavailable before ready */ }
  return String(process.execPath || '').trim();
}

function applyLoginItem(startAtLogin) {
  if (!loginItemEnabledHere()) return false;
  if (process.platform === 'linux') {
    return linuxAutostart.setAutostartEnabled(Boolean(startAtLogin), {
      ...linuxAutostartOptions(),
      hidden: Boolean(startAtLogin && settings.startHidden !== false)
    });
  }
  if (process.platform === 'darwin') {
    clearLegacyMacosLoginItem();
    return macosAutostart.setAutostartEnabled(Boolean(startAtLogin), {
      ...macosAutostartOptions(),
      hidden: Boolean(startAtLogin && settings.startHidden !== false)
    });
  }
  // Windows takes the launch argument directly so a sign-in launch stays in the
  // tray while a double-click from the icon still shows the window.
  const executablePath = electronLoginItemPath();
  app.setLoginItemSettings({
    openAtLogin: Boolean(startAtLogin),
    ...(executablePath ? { path: executablePath } : {}),
    args: startAtLogin && settings.startHidden !== false ? [HIDDEN_LAUNCH_ARG] : []
  });
  return currentLoginItemState();
}

function syncLoginItemSettingFromOs() {
  if (!settings) return;
  const actual = currentLoginItemState();
  if (settings.startAtLogin === actual) {
    if (process.platform === 'darwin' && settings.startAtLogin === true) {
      const entry = macosAutostart.readAutostartEntry(macosAutostartOptions());
      const expectedHidden = settings.startHidden !== false;
      if (entry.hidden !== expectedHidden) {
        applyLoginItem(true);
      } else {
        clearLegacyMacosLoginItem();
      }
    }
    return;
  }
  if (settings.startAtLogin === true && actual === false) {
    // A stale registration is common after a portable/installed executable is
    // moved or upgraded. Repair it against the current executable path, but do
    // not erase the user's requested state merely because the OS read-back was
    // temporarily false.
    const repaired = applyLoginItem(true);
    if (repaired === true) return;
    console.warn('[settings] login-item registration could not be confirmed; keeping the requested state');
    return;
  }
  settings.startAtLogin = actual;
  saveSettings();
}

function ensureDeviceIdentityLoaded() {
  if (deviceIdentity) return deviceIdentity;
  const shared = readDeviceIdentity();
  const legacyDeviceId = String(settings?.lastPostedDeviceId || '').trim();
  const lastPostedDeviceId = shared.lastPostedDeviceId || legacyDeviceId;
  deviceIdentity = { version: 1, lastPostedDeviceId };
  if (lastPostedDeviceId && shared.lastPostedDeviceId !== lastPostedDeviceId) {
    try { writeDeviceIdentity(lastPostedDeviceId); }
    catch (error) { console.log(`[identity] migration write failed: ${error.message}`); }
  }
  if (settings && settings.lastPostedDeviceId !== lastPostedDeviceId) {
    settings.lastPostedDeviceId = lastPostedDeviceId;
  }
  return deviceIdentity;
}

const syncSummaryTransformer = createSyncSummaryTransformer({
  canWriteSessionUsageArchive: () => !readOnlyArchives && canFlushDesktopArchive(AGENT_PID_PATHS),
  writeThrottleMs: 30 * 1000,
  // The archive is keyed by the active fleet calendar; the transformer resolves
  // it per transform so a zone learned from the Hub takes effect without a
  // restart (a change also drops its in-memory copy).
  timeZone: () => resolveFleetTimeZone(),
  onArchiveError: (error, operation) => console.log(`[session-archive] ${operation} failed: ${error.message}`)
});

function summaryForSync(summary, reason, meta) {
  if (summary && typeof summary === 'object' && summary.__hostTransformed === true) {
    const { __hostTransformed: _ignored, ...rest } = summary;
    return rest;
  }
  return syncSummaryTransformer.transform(summary, reason, meta);
}



function applyWindowSettings() {
  if (!mainWindow) return;
  // A normal window has no per-setting chrome to apply: it is never always-on-top,
  // never click-through, and always focusable. Zoom is applied separately by
  // applyZoomFactor(). Kept as a named function because several settings paths
  // call it and one of them may grow a real window preference again.
  if (typeof mainWindow.setResizable === 'function') mainWindow.setResizable(true);
}

// The window surface and its caption glyphs have to equal the surface the
// stylesheet paints, not a remembered grey: these are the live token pairs
// (`--bg` light #f5f5f5 / dark #141414, `--text` #242424 / #ffffff).
const NATIVE_SURFACE = Object.freeze({
  light: { background: '#f5f5f5', glyph: '#242424' },
  dark: { background: '#141414', glyph: '#ffffff' }
});

let lastAppliedNativeThemeKey = '';
let lastPublishedResolvedTheme = '';
const macosGlassRefreshTimers = new WeakMap();

function nativeThemeStateKey() {
  return `${nativeTheme.themeSource}:${nativeTheme.shouldUseDarkColors ? 'dark' : 'light'}`;
}

function clearScheduledMacosGlassRefresh(win) {
  const handles = macosGlassRefreshTimers.get(win);
  if (!handles) return;
  if (handles.immediate) clearImmediate(handles.immediate);
  if (handles.timer) clearTimeout(handles.timer);
  macosGlassRefreshTimers.delete(win);
}

// AppKit and SwiftUI NSHostingView propagate NSApp.effectiveAppearance on the
// next Cocoa run-loop turn after nativeTheme.themeSource changes. Refresh once
// immediately and follow up after propagation so no subview stays on the old
// appearance during rapid light/dark toggles.
function scheduleMacosGlassAppearanceRefresh(win) {
  if (process.platform !== 'darwin' || !win || win.isDestroyed?.()) return;
  clearScheduledMacosGlassRefresh(win);
  const run = () => {
    if (!win || win.isDestroyed?.()) return;
    if (!appearance().profile(effectiveWindowSurface(settings)).nativeToolbar) return;
    refreshMacosGlass(win);
    if (!win.webContents.isDestroyed()) {
      try { win.webContents.send('window:systemAppearance', systemAppearance(win)); } catch (_) {}
    }
  };
  const handles = {
    immediate: setImmediate(() => {
      handles.immediate = null;
      run();
    }),
    timer: setTimeout(() => {
      handles.timer = null;
      macosGlassRefreshTimers.delete(win);
      run();
    }, 36)
  };
  macosGlassRefreshTimers.set(win, handles);
  if (typeof win.once === 'function') {
    win.once('closed', () => clearScheduledMacosGlassRefresh(win));
  }
}

// Setting `themeSource` first is what lets the system-drawn parts — scrollbars,
// context menus, the macOS menu bar — agree with a forced in-app theme, and it is
// also how the resolved surface below reads the user's choice back.
function resolveNativeSurface(source = settings) {
  const theme = source?.theme === 'light' || source?.theme === 'dark' ? source.theme : 'system';
  if (nativeTheme.themeSource !== theme) {
    nativeTheme.themeSource = theme;
  }
  const resolved = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  lastAppliedNativeThemeKey = `${theme}:${resolved}`;
  return NATIVE_SURFACE[resolved];
}

// The Windows material follows the operator's choice, but only on builds where
// Electron can apply a background material; every caller needs the same platform
// and OS-release pair, so it is resolved here once.
let windowProfile;
function appearance() {
  if (!windowProfile) {
    const context = { platform: process.platform, osRelease: os.release() };
    windowProfile = windowAppearance({
      ...context,
      liquidSupported: macosLiquidGlassAvailable(context) && macosLiquidGlassSupported()
    });
  }
  return windowProfile;
}

function effectiveWindowSurface(source = settings) {
  const surface = appearance().resolve(source?.windowSurface);
  return winUIFailed && surface === 'mica' ? 'regular' : surface;
}

function nativeBlurEnabled(source = settings) {
  return effectiveWindowSurface(source) !== 'regular';
}

function macosNativeOverlaysAllowed(source = settings) {
  return macosNativeOverlaysEnabled({
    platform: process.platform,
    osRelease: os.release(),
    surface: effectiveWindowSurface(source)
  });
}

function windowsTitleBarOverlayOptions(source = settings, { active = true } = {}) {
  const surface = resolveNativeSurface(source);
  const profile = appearance().profile(effectiveWindowSurface(source));
  const tone = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  const materialColors = profile.caption?.[tone];
  return {
    // In native-backdrop (Mica) mode, keeping the overlay background
    // transparent lets the window material flow behind the caption controls,
    // using the standard 32px Windows 11 title-bar height.
    color: materialColors ? '#00000000' : surface.background,
    symbolColor: materialColors
      ? (active ? materialColors.glyph : materialColors.inactiveGlyph)
      : surface.glyph,
    height: profile.captionHeight ?? 36
  };
}

function applyWindowsTitleBarOverlay(target = mainWindow, source = settings) {
  if (process.platform !== 'win32' || !target || target.isDestroyed?.()) return;
  if (typeof target.setTitleBarOverlay !== 'function') return;
  const active = typeof target.isFocused === 'function' ? target.isFocused() : true;
  try { target.setTitleBarOverlay(windowsTitleBarOverlayOptions(source, { active })); } catch (_) {}
}

// The old and replacement windows can overlap during a material change.
const windowsSurfaceObservers = new WeakMap();

function applyNativeTheme(target = mainWindow, source = settings) {
  const surface = resolveNativeSurface(source);
  const material = appearance().material(effectiveWindowSurface(source));
  const observer = windowsSurfaceObservers.get(target);
  const opaque = !material.enabled || Boolean(observer?.requiresSolid());
  if (observer) observer.solid = opaque;
  if (target && !target.isDestroyed?.()) {
    const tone = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    const profile = appearance().profile(material.surface);
    const fallbackBg = profile.caption?.[tone]?.background ?? surface.background;
    try { target.setBackgroundColor(opaque ? fallbackBg : '#00000000'); } catch (_) {}
    applyWindowsChrome(target, { surface: material.surface, dark: nativeTheme.shouldUseDarkColors });
    if (process.platform === 'darwin' && profile.nativeToolbar) {
      refreshMacosGlass(target);
      scheduleMacosGlassAppearanceRefresh(target);
    }
  }
  applyWindowsTitleBarOverlay(target, source);
}

function macosMinimizeBackingOptions(win, source = settings) {
  const overrideSource = source === settings ? null : source;
  const macosGen = macosLiquidGlassGeneration({ platform: process.platform, osRelease: os.release() });
  // Match the OS window mask corner radius on macOS 26/27 so minimize/restore
  // backing never flashes mismatched corners.
  const cornerRadius = macosGen === '26'
    ? 26
    : macosGen === '27'
      ? 20
      : 12;
  return {
    fullScreen: Boolean(win.isFullScreen?.()),
    cornerRadius,
    getBackgroundHex: () => resolveNativeSurface(overrideSource || settings).background,
    onRestore: () => {
      if (win.isDestroyed?.()) return;
      applyNativeTheme(win, settings);
      applyNativeMaterialToWindow(win, settings);
    }
  };
}

// A split-view removal resets the traffic lights on the next AppKit layout
// pass. Applying the inset synchronously is overwritten by that pass.
const pendingWindowButtonRestores = new WeakMap();
function restoreGlassWindowButtons(win) {
  clearTimeout(pendingWindowButtonRestores.get(win));
  pendingWindowButtonRestores.set(win, setTimeout(() => {
    pendingWindowButtonRestores.delete(win);
    if (win !== mainWindow || win.isDestroyed() || win.isFullScreen()
      || effectiveWindowSurface() !== MACOS_GLASS_LIQUID) return;
    applyMacosNativeWindowButtons(win, { surface: MACOS_GLASS_LIQUID, osRelease: os.release() });
  }, 36));
}

function applyNativeMaterialToWindow(win, source = settings) {
  if (!win || win.isDestroyed?.()) return;
  if (process.platform === 'darwin') {
    const profile = appearance().profile(effectiveWindowSurface(source));
    if (profile.nativeToolbar) {
      // The renderer reports the sidebar once its layout is available; if glass
      // views are already attached, refresh them so light/dark changes repaint cleanly.
      refreshMacosGlass(win);
      syncMacosMinimizeBacking(win, macosMinimizeBackingOptions(win, source));
      return;
    }
    // Keep Classic strictly isolated from NSGlassEffectView chrome.
    attachedLiquidGlassWindows.delete(win);
    clearMacosGlass(win);
  }
  // Windows: backgroundMaterial is locked in at window creation. setBackgroundMaterial('none')
  // does not restore layered-window transparency once DWM SystemBackdrop has been engaged,
  // so toggling is handled by rebuildWindow() instead.
}

function applyNativeMaterial(source = settings) {
  applyNativeMaterialToWindow(mainWindow, source);
}

const singleDeviceHistoryPreviewCache = new WeakMap();

function withHistoryPreview(stats, devices) {
  if (Array.isArray(devices) && devices.length === 1 && devices[0]?.history && typeof devices[0].history === 'object') {
    const historyObj = devices[0].history;
    const zoneKey = String(normalizeTimeZone(devices[0]?.periodWindows?.timeZone) || '');
    let byZone = singleDeviceHistoryPreviewCache.get(historyObj);
    let cached = byZone?.get(zoneKey);
    if (!cached) {
      const aggregated = aggregateHistory(devices);
      cached = {
        preview: historyPreview(aggregated),
        revision: historyRevision(aggregated)
      };
      if (!byZone) {
        byZone = new Map();
        singleDeviceHistoryPreviewCache.set(historyObj, byZone);
      }
      byZone.set(zoneKey, cached);
    }
    stats.historyPreview = cached.preview;
    stats.historyRevision = cached.revision;
    return stats;
  }
  const history = aggregateHistory(devices);
  stats.historyPreview = historyPreview(history);
  stats.historyRevision = historyRevision(history);
  return stats;
}

function desktopSnapshotCachePath() {
  return path.join(app.getPath('userData'), 'desktop-stats-cache.json');
}

function ensureDesktopSnapshotCacheLoaded() {
  if (desktopSnapshotCacheLoaded) return desktopSnapshotCache;
  desktopSnapshotCacheLoaded = true;
  desktopSnapshotCache = readDesktopSnapshotCache(desktopSnapshotCachePath()) || emptyDesktopSnapshotCache();

  // Restore only the read model. The collector still starts normally and will
  // replace these values after its first successful tick; cached records never
  // become upload credentials or a second collection lifecycle.
  if (desktopSnapshotCache.local) {
    localDevice = desktopSnapshotCache.local.device || null;
    lastCollectedDevice = localDevice;
    localStats = desktopSnapshotCache.local.stats || null;
    localStatsLive = false;
  }
  if (desktopSnapshotCache.hub) {
    latestHubStats = desktopSnapshotCache.hub.stats || null;
    latestHubStatsLive = false;
  }
  return desktopSnapshotCache;
}

// The cache only has to survive a restart, so it is written at most once per
// interval (trailing), off the main thread, and finally on quit. Writing it on
// every collector tick and every Hub frame used to serialize, fsync and rename a
// multi-megabyte file on the thread that pumps the window's messages.
const DESKTOP_SNAPSHOT_CACHE_WRITE_INTERVAL_MS = 30 * 1000;
let desktopSnapshotCacheWriteInFlight = false;
let desktopSnapshotCacheWriteDirty = false;
let desktopSnapshotCacheLastWriteAt = 0;

function materializeLocalSnapshotCacheStats() {
  if (desktopSnapshotCache?.local && !desktopSnapshotCache.local.stats && desktopSnapshotCache.local.device) {
    desktopSnapshotCache.local.stats = buildLocalStatsForDevice(desktopSnapshotCache.local.device);
  }
}

function queueDesktopSnapshotCacheWrite() {
  desktopSnapshotCacheWriteDirty = true;
  if (desktopSnapshotCacheWriteTimer !== null || desktopSnapshotCacheWriteInFlight) return;
  const wait = Math.max(0, desktopSnapshotCacheLastWriteAt + DESKTOP_SNAPSHOT_CACHE_WRITE_INTERVAL_MS - Date.now());
  desktopSnapshotCacheWriteTimer = setTimeout(runDesktopSnapshotCacheWrite, wait);
  desktopSnapshotCacheWriteTimer.unref?.();
}

async function runDesktopSnapshotCacheWrite() {
  desktopSnapshotCacheWriteTimer = null;
  if (!desktopSnapshotCacheWriteDirty) return;
  desktopSnapshotCacheWriteDirty = false;
  desktopSnapshotCacheWriteInFlight = true;
  desktopSnapshotCacheLastWriteAt = Date.now();
  try {
    ensureDesktopSnapshotCacheLoaded();
    materializeLocalSnapshotCacheStats();
    await writeDesktopSnapshotCacheAsync(desktopSnapshotCachePath(), desktopSnapshotCache);
  } catch (error) {
    // Cache persistence is best effort. A permission failure must not stop
    // collection, Hub reconnect, or settings access.
    console.warn(`[snapshot-cache] write failed: ${error.message}`);
  } finally {
    desktopSnapshotCacheWriteInFlight = false;
    if (desktopSnapshotCacheWriteDirty) queueDesktopSnapshotCacheWrite();
  }
}

function flushDesktopSnapshotCache() {
  if (desktopSnapshotCacheWriteTimer !== null) {
    clearTimeout(desktopSnapshotCacheWriteTimer);
    desktopSnapshotCacheWriteTimer = null;
  }
  desktopSnapshotCacheWriteDirty = false;
  if (!desktopSnapshotCacheLoaded || !desktopSnapshotCache) return;
  try {
    materializeLocalSnapshotCacheStats();
    desktopSnapshotCache = writeDesktopSnapshotCache(desktopSnapshotCachePath(), desktopSnapshotCache);
  } catch (error) {
    console.warn(`[snapshot-cache] final write failed: ${error.message}`);
  }
}

function cacheLocalSnapshot({ history = null } = {}) {
  ensureDesktopSnapshotCacheLoaded();
  if (!localStats && !lastCollectedDevice && !localDevice) return;
  const capturedAt = new Date().toISOString();
  // References, not copies: the entry is serialized when it is written, and
  // while the window is hidden `stats` stays null until the 30s write or reveal.
  desktopSnapshotCache.local = {
    capturedAt,
    stats: localStats || null,
    device: lastCollectedDevice || localDevice || null,
    history: history || null
  };
  queueDesktopSnapshotCacheWrite();
}

function cacheHubSnapshot({ history = null } = {}) {
  ensureDesktopSnapshotCacheLoaded();
  if (!latestHubStats) return;
  const previous = desktopSnapshotCache.hub || {};
  desktopSnapshotCache.hub = {
    capturedAt: new Date().toISOString(),
    stats: latestHubStats,
    device: null,
    history: history || previous.history || null
  };
  queueDesktopSnapshotCacheWrite();
}

function isMainWindowHidden() {
  return !mainWindow || mainWindow.isDestroyed() || pausedMacWindows.has(mainWindow)
    || !(mainWindow.winUI?.visible ?? mainWindow.isVisible()) || mainWindow.isMinimized();
}

// Local-mode stats for one device (or none). The device's own periodWindows
// names the calendar its today/month are keyed in — the fleet zone once this
// device has aligned — so the renderer computes preset windows in the same one.
function localDeviceStats(device) {
  const stats = withHistoryPreview(
    aggregateDevices(device ? [device] : [], 0),
    device ? [device] : []
  );
  const zone = normalizeTimeZone(device?.periodWindows?.timeZone);
  if (zone) stats.fleetTimeZone = zone;
  return stats;
}

function buildLocalStatsForDevice(device) {
  if (!device) return emptyDesktopStats();
  return reattachLocalNativeView(localDeviceStats(device), device);
}

function emptyDesktopStats() {
  return localDeviceStats(null);
}

function localFallbackStats() {
  if (localStats) return localStats;
  const sourceDevice = localDevice || lastCollectedDevice;
  if (sourceDevice) {
    localStats = buildLocalStatsForDevice(sourceDevice);
    return localStats;
  }
  return emptyDesktopStats();
}

function desktopStatsFallback() {
  ensureDesktopSnapshotCacheLoaded();
  if (settings?.hubMode === 'client' && latestHubStats) {
    return injectLocalDeviceStatus(composeLocalSyncStats(latestHubStats, lastCollectedDevice));
  }
  return localFallbackStats();
}

function desktopSnapshotMeta() {
  ensureDesktopSnapshotCacheLoaded();
  const local = desktopSnapshotCache.local;
  const hub = desktopSnapshotCache.hub;
  const clientMode = settings?.hubMode === 'client';
  const localAvailable = Boolean(localStats || lastCollectedDevice || local);
  const hubAvailable = Boolean(latestHubStats || hub);
  let source = 'empty';
  if (!clientMode) source = localStatsLive ? 'local-live' : (localAvailable ? 'local-cache' : 'empty');
  else if (latestHubStatsLive) source = localStatsLive ? 'hub-live+local-live' : 'hub-live';
  else if (hubAvailable) source = localStatsLive ? 'hub-cache+local-live' : 'hub-cache';
  else if (localStatsLive) source = 'local-live';
  else if (localAvailable) source = 'local-cache';
  return {
    source,
    mode: clientMode ? 'client' : 'local',
    localAvailable,
    hubAvailable,
    localLive: localStatsLive,
    hubLive: latestHubStatsLive,
    localCapturedAt: local?.capturedAt || null,
    hubCapturedAt: hub?.capturedAt || null,
    cacheUpdatedAt: desktopSnapshotCache.updatedAt || null
  };
}

let mode = 'idle';
let deviceRuntimeHandle = null;
// The scan runs in a utility process so its synchronous work cannot block the
// thread that pumps the window (collectorHost.js explains why). The in-process
// path stays available as an escape hatch for debugging.
let collectorProcess = null;
function collectorRuntimeDeps() {
  if (parseBoolean(process.env.TOKEN_MONITOR_COLLECTOR_IN_PROCESS, false)) return {};
  if (typeof utilityProcess?.fork !== 'function') return {};
  try {
    collectorProcess ||= createCollectorProcess({
      fork: (modulePath, args, options) => utilityProcess.fork(modulePath, args, options)
    });
    return { createUsageRuntime: collectorProcess.createUsageRuntime };
  } catch (error) {
    console.log(`[collector] utility process unavailable, collecting in-process: ${error.message}`);
    return {};
  }
}
let localDevice = null;
let localStats = null;
let sseAbortController = null;
let sseRetryTimer = null;
let sseIdleTimer = null;
let sseIdleController = null;
let streamConnected = false;
let streamFailure = null;
let sseGeneration = 0;
const streamRecovery = createSseRecovery({ poll: pollWhileDisconnected });
let sseLastConnectAttemptAt = null;
let sseLastEventAt = null;
let sseLastHeartbeatAt = null;
let sseNextRetryAt = null;
let syncUploadSchedulerHandle = null;
let restBootstrapAbortController = null;
const syncHealth = {
  local: { state: 'idle', lastSuccessAt: null, lastFailureAt: null, failureCode: null },
  upload: { state: 'idle', lastAttemptAt: null, lastSuccessAt: null, failureCode: null, status: null, consecutiveFailures: 0, nextRetryAt: null, pendingRevision: null, inFlightAgeMs: 0 },
  rest: { state: 'idle', lastSuccessAt: null, lastFailureAt: null, failureCode: null, status: null },
  stream: { state: 'offline', attempt: 0, lastEventAt: null, lastHeartbeatAt: null, nextRetryAt: null, failureCode: null, status: null }
};
let lastCollectedDevice = null;
let latestHubStats = null;
let latestHubStatsLive = false;
let latestStats = null;
let localStatsLive = false;
let desktopSnapshotCache = null;
let desktopSnapshotCacheLoaded = false;
let desktopSnapshotCacheWriteTimer = null;
const AGENT_PID_PATHS = pidFileCandidates();
let collectorObserver = null;
let readOnlyArchives = false;
let collectorConflict = false;
let pendingDesktopUpload = null;
let modeQueue = Promise.resolve();
let modeGeneration = 0;

function syncHealthSnapshot() {
  const upload = syncUploadSchedulerHandle?.getDiagnostics?.() || syncHealth.upload;
  const stream = {
    ...syncHealth.stream,
    attempt: streamRecovery.attempt,
    lastConnectAttemptAt: sseLastConnectAttemptAt,
    lastEventAt: sseLastEventAt,
    lastHeartbeatAt: sseLastHeartbeatAt,
    nextRetryAt: sseNextRetryAt
  };
  return {
    mode,
    snapshot: desktopSnapshotMeta(),
    local: { ...syncHealth.local },
    upload: { ...upload },
    rest: { ...syncHealth.rest },
    stream,
    // These aliases make the two high-value timestamps easy to consume while
    // keeping the channel-specific objects extensible for diagnostics UIs.
    lastUploadSuccessAt: upload.lastSuccessAt || null,
    lastStreamEventAt: sseLastEventAt,
    nextUploadRetryAt: upload.nextRetryAt || null,
    nextStreamRetryAt: sseNextRetryAt
  };
}

function publishSyncHealth() {
  sendPush({ event: 'sync-health', data: { health: syncHealthSnapshot() } });
}

function updateSyncHealth(channel, patch = {}) {
  if (!syncHealth[channel]) return;
  syncHealth[channel] = { ...syncHealth[channel], ...patch };
  publishSyncHealth();
}

function effectiveHubConfig() {
  if (settings?.hubMode !== 'client') {
    return { url: null, secret: '', sessionToken: '', masterSecret: '' };
  }
  const url = normalizeHubUrl(settings.hubUrl);
  return {
    url: url ? requireSafeHubTransport(url, { allowInsecureHttp: settings.allowInsecureHubHttp === true }) : null,
    // `secret` is the credential this process presents to the Hub: the revocable
    // device token when one exists, otherwise the owner secret during migration
    // or against an older Hub. Callers can stay unchanged.
    secret: String(settings.sessionToken || settings.secret || ''),
    sessionToken: String(settings.sessionToken || ''),
    masterSecret: String(settings.secret || '')
  };
}

async function requestHubAccount(pathname, options = {}) {
  const config = effectiveHubConfig();
  if (!config.url) throw Object.assign(new Error('Hub is not configured'), { code: 'hub_not_configured' });
  if (!config.secret) throw Object.assign(new Error('Hub secret is not configured'), { code: 'hub_secret_not_configured' });
  const headers = {
    authorization: `Bearer ${config.secret}`,
    ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
    ...(options.headers || {})
  };
  const response = await fetchBufferedWithTimeout(fetch, `${config.url.replace(/\/$/, '')}${pathname}`, {
    ...options,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  }, HUB_REQUEST_TIMEOUT_MS);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || body.message || `Hub request failed (${response.status})`);
    Object.assign(error, {
      code: body.code || 'hub_request_failed',
      status: response.status,
      responseBody: body
    });
    throw error;
  }
  return body;
}

function parseHubAccountCredential(request = {}) {
  if (request.credential !== undefined) return request.credential;
  const raw = String(request.credentialText || '').trim();
  if (!raw) throw Object.assign(new Error('A credential is required'), { code: 'credential_required' });
  try {
    return JSON.parse(raw);
  } catch (_) {
    return { value: raw };
  }
}

function safeEffectiveHubConfig() {
  try {
    return { ok: true, ...effectiveHubConfig() };
  } catch (error) {
    return {
      ok: false,
      url: null,
      secret: '',
      error
    };
  }
}

function isExternalAgentActive() {
  return readOnlyArchives || externalAgentActive(AGENT_PID_PATHS);
}

function superviseCollection(start) {
  if (settings.collectionPaused) return start();
  const hubUrl = safeEffectiveHubConfig().url;
  collectorObserver = observeCollectorOwner({
    pidPaths: AGENT_PID_PATHS,
    scope: hubUrl ? collectorScope(electronDeviceEnvelope().deviceId, hubUrl) : undefined,
    start({ owner, conflict }) {
      readOnlyArchives = Boolean(owner);
      collectorConflict = conflict;
      deviceIdentity = null;
      start();
    },
    stop() {
      // Stop producing first. The agent may start only after the utility
      // process and the last in-flight upload have both relinquished state.
      stopSyncCollector();
      desktopSyncHistoryTracker.reset();
      syncSummaryTransformer.flush();
      syncSummaryTransformer.reloadSessionUsageArchive();
      customRangeCache.clear();
      const drain = collectorProcess
        ? collectorProcess.releaseArchives()
        : require('../shared/serialScanQueue').collectorScanQueue.run(() => true);
      return Promise.all([pendingDesktopUpload, drain]);
    },
    onError(error) {
      console.warn(`[collector] handoff failed (${error?.code || 'unknown'})`);
      updateSyncHealth('local', { state: 'blocked', failureCode: 'mode_reconcile_failed' });
      publishSyncHealth();
    }
  });
}

async function postToHub(summary, context = {}) {
  const config = safeEffectiveHubConfig();
  if (!config.ok) {
    const error = new Error('Hub transport configuration is unavailable');
    error.code = config.error?.code || 'hub_transport_unavailable';
    throw error;
  }
  const { url: hubUrl, secret } = config;
  if (!hubUrl) {
    const error = new Error('Hub is not configured');
    error.code = 'hub_not_configured';
    throw error;
  }
  const stale = ensureDeviceIdentityLoaded().lastPostedDeviceId;
  if (stale && stale !== summary.deviceId) {
    // Move the ingest baseline and immutable ledger identity before posting the
    // new snapshot. Falling through after a conflict would merge two unrelated
    // installations or replay the full cumulative counter, so non-404 failures
    // deliberately block this upload.
    await renameDeviceOnHub(fetch, hubUrl, secret, stale, summary.deviceId, {
      signal: context.signal,
      timeoutMs: HUB_REQUEST_TIMEOUT_MS
    });
  }
  context.signal?.throwIfAborted();
  const url = `${hubUrl.replace(/\/$/, '')}/api/ingest`;
  const { response } = await postSyncPayload(fetch, url, {
    headers: { 'content-type': 'application/json', ...(secret ? { authorization: `Bearer ${secret}` } : {}) },
    summary,
    historyTracker: desktopSyncHistoryTracker,
    sessionTracker: desktopSessionTracker,
    gzip: latestHubStats?.capabilities?.gzipIngest === true ? true : undefined,
    signal: context.signal,
    timeoutMs: HUB_REQUEST_TIMEOUT_MS,
    logger: (message) => console.log(`[sync] ${message}`)
  });
  if (!response.ok) {
    const error = uploadResponseError(response, `Hub ingest failed (${response.status})`);
    error.code = stableSyncFailureCode(error, 'hub_ingest_failed');
    throw error;
  }
  context.signal?.throwIfAborted();
  if (settings.lastPostedDeviceId !== summary.deviceId || deviceIdentity?.lastPostedDeviceId !== summary.deviceId) {
    settings.lastPostedDeviceId = summary.deviceId;
    deviceIdentity = { version: 1, lastPostedDeviceId: summary.deviceId };
    try { writeDeviceIdentity(summary.deviceId); }
    catch (error) { console.log(`[identity] state write failed: ${error.message}`); }
    saveSettings();
  }
  try {
    const payload = await response.json();
    // The Hub is the one place the fleet calendar is configured; remember what
    // it advertised so the next collector tick buckets in it. A local state-write
    // failure must not turn an accepted upload into a reported sync failure.
    try {
      if (payload && typeof payload === 'object') learnFleetTimeZone(payload.fleetTimeZone);
    } catch (error) {
      console.log(`[fleet-timezone] could not record the Hub calendar: ${error.message}`);
    }
    return payload;
  } catch (error) {
    const invalid = new Error('Hub returned an invalid ingest response');
    invalid.code = 'hub_invalid_response';
    invalid.cause = error;
    throw invalid;
  }
}

function stopSyncCollector(options = {}) {
  desktopSessionTracker.reset();
  if (deviceRuntimeHandle) { try { deviceRuntimeHandle.stop(options); } catch (_) {} }
  deviceRuntimeHandle = null;
  if (syncUploadSchedulerHandle) {
    try { syncUploadSchedulerHandle.stop(); } catch (_) {}
    syncUploadSchedulerHandle = null;
  }
  updateSyncHealth('upload', {
    state: 'idle',
    nextRetryAt: null,
    pendingRevision: null,
    inFlightAgeMs: 0
  });
}

function startSyncCollector(options) {
  options = options || {};
  stopSyncCollector();
  if (settings.collectionPaused) {
    updateSyncHealth('local', { state: 'paused', failureCode: null });
    return;
  }
  mode = 'sync';
  updateSyncHealth('local', { state: 'collecting', failureCode: null });
  // A headless agent on this machine already collects and posts this device's
  // usage, and beforeEnqueue() below refuses every upload in that state. Starting
  // the runtime anyway spawns a second full scan set (tokscale + a chokidar watch
  // over the same trees) whose records are all discarded — measured at roughly
  // doubling this machine's collector CPU. The owner observer re-enters this
  // branch when an agent starts or exits without disturbing the live stream.
  if (isExternalAgentActive()) {
    updateSyncHealth('local', collectorConflict
      ? { state: 'blocked', failureCode: 'collector_scope_mismatch' }
      : { state: 'relay', failureCode: null });
    lastCollectedDevice = null;
    localStatsLive = false;
    publishSyncHealth();
    return;
  }
  // The first upload in client mode is held behind the authenticated startup
  // probe. This keeps the order deterministic (connectivity check -> collect ->
  // upload) without delaying local collection or the cached dashboard.
  const startupProbe = Promise.resolve(options.startupProbe || { ok: true, code: 'not_required' })
    .catch((error) => ({ ok: false, code: stableSyncFailureCode(error, 'hub_connectivity_failed') }));
  const syncUploadSink = createSyncUploadSink({
    intervalMs: normalizeSyncUploadIntervalMs(),
    watchIntervalMs: resolveDesktopWatchUploadIntervalMs(),
    dedupeWatchUnchanged: true,
    flushTimeoutMs: HUB_REQUEST_TIMEOUT_MS,
    upload: async (summary, context) => {
      await startupProbe;
      context.signal?.throwIfAborted();
      if (isExternalAgentActive()) throw Object.assign(new Error('External agent active'), { code: 'aborted' });
      updateSyncHealth('upload', { state: 'uploading', failureCode: null, status: null });
      try {
        const request = postToHub(summary, context);
        pendingDesktopUpload = request.then(() => {}, () => {});
        const result = await request;
        context.signal?.throwIfAborted();
        updateSyncHealth('upload', {
          state: 'ok',
          lastSuccessAt: new Date().toISOString(),
          failureCode: null,
          status: null,
          consecutiveFailures: 0
        });
        return result;
      } catch (error) {
        if (context.signal?.aborted) throw error;
        updateSyncHealth('upload', {
          state: stableSyncFailureCode(error) === 'aborted' ? 'aborted' : 'error',
          lastFailureAt: new Date().toISOString(),
          failureCode: stableSyncFailureCode(error),
          status: Number.isInteger(Number(error?.status)) ? Number(error.status) : null
        });
        throw error;
      }
    },
    onError: (error) => console.log(`[sync-collector] post failed (${stableSyncFailureCode(error)}): ${error.message}`),
    beforeEnqueue: (visibleSummary) => {
      // The ownership handoff drains the last pending archive before reload.
      if (isExternalAgentActive()) return false;
      lastCollectedDevice = { ...visibleSummary, receivedAt: new Date().toISOString() };
      localStats = isMainWindowHidden() ? null : buildLocalStatsForDevice(lastCollectedDevice);
      localStatsLive = true;
      cacheLocalSnapshot();
      if (latestHubStats || lastCollectedDevice) {
        sendPush({
          event: 'stats',
          data: { type: 'stats', reason: 'local', at: new Date().toISOString() },
          composeStats: () => composeLocalSyncStats(latestHubStats, lastCollectedDevice)
        });
      }
      updateSyncHealth('local', { state: 'ok', lastSuccessAt: new Date().toISOString(), failureCode: null });
      return true;
    }
  });
  syncUploadSchedulerHandle = syncUploadSink;
  deviceRuntimeHandle = createDeviceRuntime({
    envelope: electronDeviceEnvelope(),
    transformUsage: summaryForSync,
    usageOptions: electronUsageConfig('sync-collector'),
    sink: syncUploadSink,
    onError: (error, reason) => console.log(`[sync-collector] ${reason}: ${error.message}`)
  }, collectorRuntimeDeps());
  publishSyncHealth();
}

// Detection status is about this machine's local files, so stamp the freshly
// collected local clientStatus AND wslStatus onto the local device in whatever
// stats we hand the renderer. This keeps the 采集 tags + WSL panel correct in
// sync mode without depending on the Hub being redeployed to preserve these fields.
function injectLocalDeviceStatus(stats) {
  if (!stats || !Array.isArray(stats.devices)) return stats;
  if (lastCollectedDevice) {
    const device = stats.devices.find((entry) => entry.deviceId === lastCollectedDevice.deviceId);
    if (device) {
      if (lastCollectedDevice.clientStatus) device.clientStatus = lastCollectedDevice.clientStatus;
      if (lastCollectedDevice.wslStatus) device.wslStatus = lastCollectedDevice.wslStatus;
    }
  }
  // Legacy full snapshots keep their display-only session overlay. A Hub
  // summary must stay small even after the first desktop scan. Its consumer
  // uses the session list endpoint and never reads this legacy sibling.
  if (stats.detail === 'summary') {
    delete stats.allTimeSessionsView;
  } else if (mode !== 'local' && stats.periods?.allTime) {
    stats.allTimeSessionsView = mergedLocalAllTimeSessions(stats.periods, lastCollectedDevice);
  }
  return stats;
}






// Coalesce stats pushes.
//
// Each push cloned the record three times and serialized a ~1.3 MB
// structured-clone IPC message,
// and the producer runs on every collector tick (watch ticks re-arm every 1.5s).
// Nothing here needs sub-frame latency, so keep the newest stats and lightweight
// event separately and flush on a short trailing timer. The history revision is
// captured across the whole coalesced window.
const PUSH_COALESCE_MS = 200;
const pausedMacWindows = new WeakSet();
let pendingPush = null;
let pendingStatsPush = null;
let pendingPushTimer = null;
let pendingPushHistoryRevision = null;
let statsPushDeferred = false;
let healthPushDeferred = false;

let deferredStatsCompose = null;

// A stats payload either carries its stats or, for a Hub frame, a composeStats
// thunk that builds them on delivery (see the SSE reader).
function resolvePushStats(payload) {
  if (typeof payload?.composeStats !== 'function') return payload;
  const { composeStats, ...rest } = payload;
  return { ...rest, data: { ...rest.data, stats: composeStats() } };
}

// The newest stats the renderer would have been sent, composing a Hub frame
// that arrived while the window was hidden.
function settleDeferredStats() {
  if (!deferredStatsCompose) return latestStats;
  const compose = deferredStatsCompose;
  deferredStatsCompose = null;
  const stats = compose();
  if (stats) latestStats = injectLocalDeviceStatus(stats);
  return latestStats;
}

function sendPush(payload) {
  if (payload?.data?.stats || typeof payload?.composeStats === 'function') {
    pendingPushHistoryRevision ??= statsHistoryRevision(latestStats);
    pendingStatsPush = payload;
  } else {
    pendingPush = payload;
  }
  if (pendingPushTimer !== null) return;
  pendingPushTimer = setTimeout(flushPush, PUSH_COALESCE_MS);
  pendingPushTimer.unref?.();
}

function flushPush() {
  pendingPushTimer = null;
  const statsPayload = pendingStatsPush;
  pendingStatsPush = null;
  const otherPayload = pendingPush;
  pendingPush = null;
  if (!statsPayload && !otherPayload) return;
  const previousHistoryRevision = pendingPushHistoryRevision;
  pendingPushHistoryRevision = null;
  const windowHidden = isMainWindowHidden();
  for (let payload of [statsPayload, otherPayload]) {
    if (!payload) continue;
    if (typeof payload.composeStats === 'function') {
      if (windowHidden) {
        // Keep only the newest frame's thunk; replayDeferredStatsPush (or the
        // next visible frame) composes it once.
        deferredStatsCompose = payload.composeStats;
        statsPushDeferred = true;
        continue;
      }
      deferredStatsCompose = null;
      payload = resolvePushStats(payload);
      if (!payload.data.stats) continue;
    } else if (payload?.data?.stats) {
      deferredStatsCompose = null;
    }
    if (payload?.data?.stats) {
      injectLocalDeviceStatus(payload.data.stats);
      latestStats = payload.data.stats;
      payload = {
        ...payload,
        data: {
          ...payload.data,
          stats: settings?.hubMode === 'local' ? localProjection.project(latestStats) : latestStats,
          snapshot: desktopSnapshotMeta()
        }
      };
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      // A health-only update must not cause an unchanged, potentially large
      // snapshot to be cloned again when the window comes back.
      if (windowHidden) {
        if (payload.event === 'stats') statsPushDeferred = true;
        else healthPushDeferred = true;
      } else {
        if (payload.event === 'stats') statsPushDeferred = false;
        if (payload.event === 'sync-health') healthPushDeferred = false;
        try { mainWindow.webContents.send('stats:push', payload); } catch (_) {}
      }
    }
  }
  // `previousHistoryRevision` is still consumed by the caller's diffing; a change
  // no longer has a second window to notify, since the trends view now renders
  // inside the main window from the same stats push.
  void previousHistoryRevision;
}

// Deliver anything still queued, e.g. before quitting or before a synchronous
// reader asks for latestStats.
function flushPendingPush() {
  if (pendingPushTimer !== null) {
    clearTimeout(pendingPushTimer);
    pendingPushTimer = null;
  }
  if (pendingStatsPush || pendingPush) flushPush();
}

function replayDeferredStatsPush() {
  if ((!statsPushDeferred && !healthPushDeferred) || isMainWindowHidden()) return;
  // A tick queued just before reveal may contain a newer snapshot than
  // latestStats. Flushing first also avoids sending the same stats twice.
  // Each stats message carries only partial health information. Replace any
  // queued health event with the current complete status after the snapshot.
  if (pendingPush?.event === 'sync-health') pendingPush = null;
  flushPendingPush();
  settleDeferredStats();
  try {
    if (statsPushDeferred && latestStats) {
      mainWindow.webContents.send('stats:push', {
        event: 'stats',
        data: { type: 'stats', stats: settings?.hubMode === 'local' ? localProjection.project(latestStats) : latestStats, at: new Date().toISOString(), snapshot: desktopSnapshotMeta() }
      });
    }
    mainWindow.webContents.send('stats:push', { event: 'sync-health', data: { health: syncHealthSnapshot() } });
    healthPushDeferred = false;
    statsPushDeferred = false;
  } catch (_) {}
}

function observeWindowVisibility(win) {
  win.on('show', clearHiddenWindowIdleTeardown);
  win.on('restore', clearHiddenWindowIdleTeardown);
  if (process.platform !== 'darwin') {
    win.on('hide', () => armHiddenWindowIdleTeardown(win));
    win.on('show', replayDeferredStatsPush);
    win.on('restore', replayDeferredStatsPush);
    return;
  }

  // macOS emits hide when another window covers this one, even though
  // isVisible() stays true. Keep the document and its native views alive.
  // Only an explicit close to the tray should arm window destruction.
  let resumeTimer = null;
  const cancelResume = () => {
    clearTimeout(resumeTimer);
    resumeTimer = null;
  };
  const resume = () => {
    if (win !== mainWindow || resumeTimer !== null) return;
    if (!pausedMacWindows.has(win)) return replayDeferredStatsPush();
    // Give the existing page a chance to paint first. Keep coalescing new
    // frames until the next delivery, including a tick racing with show.
    resumeTimer = setTimeout(() => {
      resumeTimer = null;
      pausedMacWindows.delete(win);
      if (win === mainWindow) replayDeferredStatsPush();
    }, PUSH_COALESCE_MS);
    resumeTimer.unref?.();
  };
  win.on('hide', () => {
    cancelResume();
    pausedMacWindows.add(win);
  });
  win.on('show', resume);
  win.on('restore', resume);
  win.once('closed', cancelResume);
}

function statsHistoryRevision(stats) {
  const revision = String(stats?.historyRevision || '').trim();
  if (revision) return revision;
  // Compatibility with an older remote hub that has not shipped revisions yet.
  return JSON.stringify(stats?.historyPreview || null);
}

let rateCache = null;            // { rates, date, source, fetchedAt }
let effectiveRates = null;       // { CODE: number }
let rateRefreshTimer = null;

function exchangeRateCachePath() {
  return path.join(app.getPath('userData'), 'exchange-rates.json');
}

function readRateCache() {
  try { return JSON.parse(fs.readFileSync(exchangeRateCachePath(), 'utf8')); }
  catch (_) { return null; }
}

function writeRateCache(data) {
  try { fs.writeFileSync(exchangeRateCachePath(), JSON.stringify(data)); }
  catch (_) {}
}

function applyEffectiveRates() {
  effectiveRates = resolveEffectiveRates(rateCache?.rates || {}, settings?.currencyRates || {});
  configureRates(effectiveRates);          // main process's own currency module
  return effectiveRates;
}

async function refreshExchangeRates({ force = false } = {}) {
  if (rateCache === null) rateCache = readRateCache();
  if (force || isCacheStale(rateCache)) {
    try {
      const result = await fetchRates();
      rateCache = { rates: result.rates, date: result.date, source: result.source, fetchedAt: Date.now() };
      writeRateCache(rateCache);
    } catch (_) { /* silent: keep last cache / built-in defaults */ }
  }
  applyEffectiveRates();
  pushSettingsToRenderer();
}


function sendStatus(connected, extra) {
  streamConnected = Boolean(connected);
  if (!streamConnected && settings?.hubMode === 'client') latestHubStatsLive = false;
  streamFailure = streamConnected ? null : ((extra && extra.reason) ? { reason: extra.reason, detail: extra.detail ?? null } : streamFailure);
  const streamApplicable = mode === 'sync' && settings?.hubMode === 'client';
  syncHealth.stream = {
    ...syncHealth.stream,
    state: !streamApplicable ? 'not_applicable' : (streamConnected ? 'live' : (extra?.state || 'offline')),
    failureCode: !streamApplicable || streamConnected ? null : (extra?.reason || syncHealth.stream.failureCode),
    status: extra?.status ?? syncHealth.stream.status
  };
  const statusPayload = { connected: streamConnected, mode, health: syncHealthSnapshot(), ...(extra || {}) };
  sendPush({ event: 'status', data: statusPayload });
  // A dedicated channel so the shared UI can subscribe to connection state
  // without parsing the coalesced stats push stream.
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send('stream:status', statusPayload); } catch (_) {}
  }
}

function stopLocalCollector(options = {}) {
  localProjection.clear();
  if (deviceRuntimeHandle) { try { deviceRuntimeHandle.stop(options); } catch (_) {} }
  deviceRuntimeHandle = null;
  // Keep the last persisted local snapshot available while a new collector is
  // starting. This makes a cold client-mode launch render before the first
  // tokscale scan or Hub request completes.
  const cached = ensureDesktopSnapshotCacheLoaded()?.local;
  localDevice = cached?.device || null;
  lastCollectedDevice = localDevice || lastCollectedDevice;
  localStats = cached?.stats || null;
  localStatsLive = false;
}

function startLocalCollector() {
  stopLocalCollector();
  // Pausing keeps the window, cache and stream alive; only the collectors stop, so
  // a paused device still shows its last good numbers instead of an empty app.
  if (settings.collectionPaused) {
    mode = 'local';
    updateSyncHealth('local', { state: 'paused', failureCode: null });
    sendStatus(false, { reason: 'paused' });
    return;
  }
  mode = 'local';
  const state = readOnlyArchives ? 'relay' : 'collecting';
  updateSyncHealth('local', { state, failureCode: null });
  sendStatus(false, { reason: state });
  deviceRuntimeHandle = createDeviceRuntime({
    envelope: electronDeviceEnvelope(),
    transformUsage: summaryForSync,
    usageOptions: electronUsageConfig('collector'),
    progressive: true,
    onRecord: (summary, meta) => {
      const reason = meta.reason;
      const visibleSummary = summary;
      localDevice = { ...visibleSummary, receivedAt: new Date().toISOString() };
      lastCollectedDevice = localDevice;
      // Defer aggregateDevices() + native-view reattachment while hidden in the
      // tray; the thunk builds localStats once when the window returns.
      localStats = isMainWindowHidden() ? null : reattachLocalNativeView(localDeviceStats(localDevice), localDevice);
      localStatsLive = true;
      cacheLocalSnapshot();
      sendPush({
        event: 'stats',
        data: { type: 'stats', reason, at: new Date().toISOString() },
        composeStats: () => localFallbackStats()
      });
      updateSyncHealth('local', { state: 'ok', lastSuccessAt: new Date().toISOString(), failureCode: null });
      sendStatus(true, { reason });
    },
    onError: (error, reason) => {
      updateSyncHealth('local', {
        state: 'error',
        lastFailureAt: new Date().toISOString(),
        failureCode: stableSyncFailureCode(error, reason || 'collection_failed')
      });
      sendStatus(false, { reason: 'network', detail: stableSyncFailureCode(error, reason || 'collection_failed'), state: 'collecting' });
    }
  }, collectorRuntimeDeps());
}

function scheduleStreamRetry(options = {}) {
  if (sseRetryTimer || mode !== 'sync' || settings?.hubMode !== 'client') return;
  const currentGeneration = options.generation ?? sseGeneration;
  if (currentGeneration !== sseGeneration) return;
  const delayMs = streamRecovery.disconnected(options);
  sseNextRetryAt = new Date(Date.now() + delayMs).toISOString();
  syncHealth.stream = {
    ...syncHealth.stream,
    state: 'backoff',
    attempt: streamRecovery.attempt,
    nextRetryAt: sseNextRetryAt
  };
  sseRetryTimer = setTimeout(() => {
    sseRetryTimer = null;
    sseNextRetryAt = null;
    if (currentGeneration !== sseGeneration || mode !== 'sync' || settings?.hubMode !== 'client') return;
    void startStatsStream({ generation: currentGeneration }).catch(() => {});
  }, delayMs);
  sseRetryTimer.unref?.();
  publishSyncHealth();
}

function clearSseIdleWatchdog(controller = null) {
  if (controller && sseIdleController !== controller) return;
  if (sseIdleTimer) clearTimeout(sseIdleTimer);
  sseIdleTimer = null;
  sseIdleController = null;
}

function armSseIdleWatchdog(controller, onTimeout) {
  clearSseIdleWatchdog();
  sseIdleController = controller;
  sseIdleTimer = setTimeout(() => {
    sseIdleTimer = null;
    sseIdleController = null;
    onTimeout();
  }, SSE_IDLE_TIMEOUT_MS);
  sseIdleTimer.unref?.();
}

function stopStatsStream({ retry = false } = {}) {
  sseGeneration += 1;
  if (sseAbortController) { try { sseAbortController.abort(); } catch (_) {} }
  sseAbortController = null;
  clearSseIdleWatchdog();
  if (sseRetryTimer) { clearTimeout(sseRetryTimer); sseRetryTimer = null; }
  if (!retry) streamRecovery.reset();
  sseNextRetryAt = null;
  streamConnected = false;
  syncHealth.stream = { ...syncHealth.stream, state: 'offline', nextRetryAt: null };
}

function parseSseChunk(chunk) {
  let event = 'message';
  const dataLines = [];
  let comment = false;
  for (const line of chunk.split(/\r?\n/)) {
    if (!line) continue;
    if (line.startsWith(':')) {
      comment = true;
      continue;
    }
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
  }
  if (dataLines.length === 0) return comment ? { event: 'heartbeat', data: null } : null;
  try { return { event, data: JSON.parse(dataLines.join('\n')) }; } catch (_) { return null; }
}

async function fetchHubStatsSnapshot(options = {}) {
  const isCurrent = typeof options.isCurrent === 'function' ? options.isCurrent : () => true;
  const config = safeEffectiveHubConfig();
  if (!config.ok) {
    const error = new Error('Hub transport configuration is unavailable');
    error.code = config.error?.code || 'hub_transport_unavailable';
    if (isCurrent()) {
      updateSyncHealth('rest', { state: 'error', lastFailureAt: new Date().toISOString(), failureCode: error.code });
    }
    throw error;
  }
  const { url: hubUrl, secret } = config;
  if (!hubUrl) {
    const error = new Error('Hub is not configured');
    error.code = 'hub_not_configured';
    if (isCurrent()) {
      updateSyncHealth('rest', { state: 'blocked', lastFailureAt: new Date().toISOString(), failureCode: error.code });
    }
    throw error;
  }
  const base = hubUrl.replace(/\/$/, '');
  const staged = latestHubStats?.capabilities?.statsSummary !== false;
  const url = `${base}/api/stats${staged ? '/summary' : ''}`;
  try {
    const requestOptions = {
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
      ...(options.signal ? { signal: options.signal } : {})
    };
    let response = await fetchBufferedWithTimeout(fetch, url, requestOptions, HUB_REQUEST_TIMEOUT_MS);
    let receivedSummary = staged;
    if (staged && [404, 405].includes(response.status)) {
      receivedSummary = false;
      response = await fetchBufferedWithTimeout(fetch, `${base}/api/stats`, requestOptions, HUB_REQUEST_TIMEOUT_MS);
    }
    if (!response.ok) {
      const error = new Error(`Hub stats request failed (${response.status})`);
      error.status = response.status;
      error.code = stableSyncFailureCode(error, 'hub_read_failed');
      throw error;
    }
    const stats = await response.json();
    if (receivedSummary) stats.detail = 'summary';
    else if (staged) stats.capabilities = { ...stats.capabilities, statsSummary: false };
    if (!isCurrent()) return null;
    latestHubStats = stats;
    latestHubStatsLive = true;
    cacheHubSnapshot();
    updateSyncHealth('rest', { state: 'ok', lastSuccessAt: new Date().toISOString(), failureCode: null, status: null });
    return injectLocalDeviceStatus(composeLocalSyncStats(stats, lastCollectedDevice));
  } catch (error) {
    if (isCurrent()) {
      updateSyncHealth('rest', {
        state: 'error',
        lastFailureAt: new Date().toISOString(),
        failureCode: stableSyncFailureCode(error, 'hub_read_failed'),
        status: Number.isInteger(Number(error?.status)) ? Number(error.status) : null
      });
    }
    throw error;
  }
}

function stopRestBootstrap() {
  if (restBootstrapAbortController) {
    try { restBootstrapAbortController.abort(); } catch (_) {}
  }
  restBootstrapAbortController = null;
}

function startClientRestBootstrap(generation) {
  stopRestBootstrap();
  const controller = new AbortController();
  restBootstrapAbortController = controller;
  const isCurrent = () => generation === modeGeneration
    && settings?.hubMode === 'client'
    && restBootstrapAbortController === controller;
  if (isCurrent()) {
    updateSyncHealth('rest', { state: 'connecting', failureCode: null, status: null });
  }
  return fetchHubStatsSnapshot({ signal: controller.signal, isCurrent }).then((stats) => {
    if (!stats || !isCurrent()) return { ok: false, superseded: true, code: 'startup_probe_superseded' };
    sendPush({ event: 'stats', data: { type: 'stats', reason: 'rest-bootstrap', transport: 'rest', mode, stats, at: new Date().toISOString() } });
    return { ok: true, stats };
  }).catch((error) => {
    if (!isCurrent() || stableSyncFailureCode(error) === 'aborted') {
      return { ok: false, superseded: true, code: 'startup_probe_aborted' };
    }
    const code = stableSyncFailureCode(error, 'hub_connectivity_failed');
    console.log(`[rest] startup bootstrap failed (${code})`);
    return {
      ok: false,
      code,
      status: Number.isInteger(Number(error?.status)) ? Number(error.status) : null
    };
  }).finally(() => {
    if (restBootstrapAbortController === controller) restBootstrapAbortController = null;
  });
}

async function pollWhileDisconnected({ signal, isCurrent }) {
  if (!isCurrent() || streamConnected || mode !== 'sync' || settings?.hubMode !== 'client') return;
  const stats = await fetchHubStatsSnapshot({ signal, isCurrent });
  if (stats && isCurrent() && !streamConnected) {
    sendPush({ event: 'stats', data: { type: 'stats', reason: 'rest-fallback', transport: 'rest', mode, stats, at: new Date().toISOString() } });
  }
}

async function startStatsStream(options = {}) {
  const retry = options.generation !== undefined;
  if (retry && options.generation !== sseGeneration) return { ok: false, superseded: true };
  stopStatsStream({ retry });
  const currentGeneration = sseGeneration;
  if (options.resetSnapshot) {
    // Reset the live marker while retaining the last Hub snapshot as an
    // offline read model. A reconnect must not blank the dashboard.
    ensureDesktopSnapshotCacheLoaded();
    latestHubStats = desktopSnapshotCache?.hub?.stats || null;
    latestHubStatsLive = false;
  }
  const config = safeEffectiveHubConfig();
  if (!config.ok) {
    mode = 'sync';
    sendStatus(false, { reason: 'network', detail: config.error?.code || 'hub_transport_unavailable', state: 'blocked' });
    streamRecovery.schedulePoll();
    return { ok: false, code: config.error?.code || 'hub_transport_unavailable' };
  }
  const { url: hubUrl, secret } = config;
  if (!hubUrl) {
    mode = 'sync';
    sendStatus(false, { reason: 'network', detail: 'hub_not_configured', state: 'blocked' });
    return { ok: false, code: 'hub_not_configured' };
  }
  mode = 'sync';
  const url = `${hubUrl.replace(/\/$/, '')}/api/stats/stream?detail=slim&accountEvents=1`;
  const controller = new AbortController();
  let idleTimedOut = false;
  sseAbortController = controller;
  sseLastConnectAttemptAt = new Date().toISOString();
  syncHealth.stream = {
    ...syncHealth.stream,
    state: 'connecting',
    attempt: streamRecovery.attempt,
    nextRetryAt: null
  };
  publishSyncHealth();
  const isCurrent = () => currentGeneration === sseGeneration && sseAbortController === controller;
  const timeoutStream = () => {
    if (!isCurrent()) return;
    idleTimedOut = true;
    try { controller.abort(new Error('SSE idle timeout')); } catch (_) { controller.abort(); }
  };
  try {
    const response = await fetchWithTimeout(fetch, url, {
      headers: { accept: 'text/event-stream', ...(secret ? { authorization: `Bearer ${secret}` } : {}) },
      signal: controller.signal
    }, HUB_REQUEST_TIMEOUT_MS);
    if (!isCurrent()) return { ok: false, superseded: true };
    if (!response.ok || !response.body) {
      const failure = classifyStreamFailure({ status: response.status });
      sendStatus(false, { ...failure, status: response.status });
      scheduleStreamRetry({ generation: currentGeneration, status: response.status, retryAfter: response.headers?.get?.('retry-after') });
      return { ok: false, status: response.status };
    }
    // Headers and proxy keepalives alone cannot prove the fleet is available.
    streamRecovery.schedulePoll();
    armSseIdleWatchdog(controller, timeoutStream);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const splitFrames = createSseFrameSplitter();
    let hasStatsFrame = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (!isCurrent()) return { ok: false, superseded: true };
      if (done) break;
      if (value && hasStatsFrame) armSseIdleWatchdog(controller, timeoutStream);
      for (const chunk of splitFrames(decoder.decode(value, { stream: true }))) {
        let parsed = parseSseChunk(chunk);
        if (!parsed) continue;
        const eventAt = new Date().toISOString();
        sseLastEventAt = eventAt;
        if (parsed.event === 'heartbeat' || parsed.event === 'ping' || parsed.event === 'keepalive') {
          sseLastHeartbeatAt = eventAt;
        }
        syncHealth.stream = {
          ...syncHealth.stream,
          state: hasStatsFrame ? 'live' : 'connecting',
          lastEventAt: eventAt,
          lastHeartbeatAt: sseLastHeartbeatAt,
          failureCode: null,
          status: null
        };
        if (parsed.event === 'heartbeat' || parsed.event === 'ping' || parsed.event === 'keepalive') {
          publishSyncHealth();
          continue;
        }
        if (parsed.event === 'account-alert' || parsed.event === 'account-change') {
          if (mainWindow && !mainWindow.isDestroyed()) sendMainWindowEvent('stats:push', parsed);
          else if (parsed.event === 'account-alert') void notifyParkedAccount();
          continue;
        }
        if ((parsed.event === 'stats' || parsed.event === 'snapshot')
          && parsed.data?.stats && typeof parsed.data.stats === 'object' && !Array.isArray(parsed.data.stats)) {
          if (!hasStatsFrame) {
            hasStatsFrame = true;
            streamRecovery.received();
            armSseIdleWatchdog(controller, timeoutStream);
            syncHealth.stream = { ...syncHealth.stream, attempt: 0, nextRetryAt: null };
            sendStatus(true, { state: 'live' });
          }
          if (parsed.data.stats.capabilities?.statsSummary === true) parsed.data.stats.detail = 'summary';
          latestHubStats = parsed.data.stats;
          latestHubStatsLive = true;
          cacheHubSnapshot();
          // Composed when it is delivered, not per frame: re-aggregating the
          // whole fleet is the main cost of a frame, and while the window is
          // hidden (the tray default) nothing reads the result until it returns.
          const hubStats = latestHubStats;
          parsed = { ...parsed, composeStats: () => composeLocalSyncStats(hubStats, lastCollectedDevice) };
        }
        sendPush(parsed);
      }
    }
    if (!isCurrent()) return { ok: false, superseded: true };
    sendStatus(false, classifyStreamFailure({ eof: true }));
    scheduleStreamRetry({ generation: currentGeneration });
    return { ok: false, code: 'disconnected' };
  } catch (error) {
    if (!isCurrent()) return { ok: false, superseded: true };
    if (controller.signal.aborted && !idleTimedOut) return { ok: false, superseded: true };
    const failure = idleTimedOut
      ? { reason: 'idle_timeout', detail: null }
      : classifyStreamFailure({ errorCode: error?.cause?.code || error?.code, message: error?.message });
    sendStatus(false, { ...failure, state: idleTimedOut ? 'idle-timeout' : 'offline' });
    scheduleStreamRetry({ generation: currentGeneration });
    return { ok: false, code: failure.reason };
  } finally {
    clearSseIdleWatchdog(controller);
    // An error response or a rejected frame can leave an unread body.
    // Close only this attempt, including when a newer mode has taken over.
    controller.abort();
    if (sseAbortController === controller) sseAbortController = null;
  }
}





function clearHiddenWindowIdleTeardown() {
  if (hiddenWindowIdleTimer !== null) {
    clearTimeout(hiddenWindowIdleTimer);
    hiddenWindowIdleTimer = null;
  }
}

function armHiddenWindowIdleTeardown(win = mainWindow) {
  clearHiddenWindowIdleTeardown();
  const idleMs = resolveHiddenWindowIdleMs();
  if (idleMs <= 0) return;
  if (!win || win.isDestroyed?.() || win.isVisible?.()) return;
  if (quitRequested || settings?.closeToTray === false) return;
  if (!applicationTray || applicationTray.isDestroyed?.()) return;
  hiddenWindowIdleTimer = setTimeout(() => {
    hiddenWindowIdleTimer = null;
    if (quitRequested || !win || win.isDestroyed?.() || win !== mainWindow) return;
    if (win.winUI?.visible || win.isVisible?.() || settings?.closeToTray === false) return;
    if (!applicationTray || applicationTray.isDestroyed?.()) return;
    if (deriveAppUpdateState().installBusy) {
      armHiddenWindowIdleTeardown(win);
      return;
    }
    idleWindowParkedInTray = true;
    statsPushDeferred = false;
    healthPushDeferred = false;
    deferredStatsCompose = null;
    mainWindow = null;
    clearMacosGlass(win);
    try { win.destroy(); } catch (_) {}
  }, idleMs);
  hiddenWindowIdleTimer.unref?.();
}

function focusExistingWindow() {
  idleWindowParkedInTray = false;
  clearHiddenWindowIdleTeardown();
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow(undefined, { waitForContent: true });
    return;
  }
  if (mainWindow.winUI) return mainWindow.winUI.show();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus?.();
}


function settingsForRenderer() {
  const safeSettings = withoutInternalOnlyKeys(stripLegacyLocalLimitSettings(settings));
  const redactedCredentials = credentialSettingsForRenderer(settings, {
    // The renderer only needs the configured boolean. A Hub secret is accepted
    // through the one-shot validation/save IPC path and is never part of the
    // settings snapshot or cache sent to the renderer.
    expose: []
  });
  const resolvedTheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  lastPublishedResolvedTheme = resolvedTheme;
  return {
    ...safeSettings,
    effectiveWindowSurface: effectiveWindowSurface(settings),
    resolvedTheme,
    ...redactedCredentials,
    hubSecretConfigured: Boolean(settings?.sessionToken || settings?.secret),
    hubConnectionGeneration,
    limitsAuthority: 'hub',
    centralQuotaSync: true,
    currencyRatesEffective: effectiveRates || resolveEffectiveRates(rateCache?.rates || {}, settings?.currencyRates || {}),
    currencyRateInfo: rateCache ? { source: rateCache.source, date: rateCache.date, fetchedAt: rateCache.fetchedAt } : null,
  };
}

function pushSettingsToRenderer() {
  const payload = settingsForRenderer();
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send('settings:push', payload); } catch (_) {}
  }
}




function sendMainWindowEvent(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const send = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try { mainWindow.webContents.send(channel, payload); } catch (_) {}
  };
  if (mainWindow.webContents.isLoading()) mainWindow.webContents.once('did-finish-load', send);
  else send();
}






// Navigation entry point for the application menu. The shared UI owns its own
// route list, so this only validates against that set and hands the id over.
function openSharedUiView(viewId) {
  const normalized = String(viewId || '').trim().toLowerCase();
  if (!SHARED_UI_VIEW_IDS.has(normalized)) return;
  focusExistingWindow();
  sendMainWindowEvent('view:open', normalized);
}







function startMode() {
  modelMonitor.start(settings.hubMode === 'local' && !settings.collectionPaused);
  // Tear down collectors synchronously so they can't double-run while the
  // async reconciliation below is queued.
  customRangeCache.clear();
  const released = collectorObserver?.stop();
  collectorObserver = null;
  stopLocalCollector();
  stopStatsStream();
  stopRestBootstrap();
  stopSyncCollector();
  const requestedGeneration = ++modeGeneration;
  // Serialize the Hub-side work so rapid UI events reconcile in order rather
  // than allowing an in-flight startup to finish against stale settings.
  modeQueue = modeQueue.then(async () => {
    await released;
    if (quitRequested || requestedGeneration !== modeGeneration) {
      return { ok: false, superseded: true, generation: requestedGeneration };
    }
    if (settings.hubMode === 'client') {
      startSyncNetworkMonitor();
      // The authorized Model Fingerprint capability projection is fetched fresh
      // from the authenticated Hub on every client-mode start; a stale cache is
      // never trusted and failure stays closed.
      invalidateHubCapabilities();
      void refreshHubCapabilities().then(() => {
        if (requestedGeneration === modeGeneration && settings?.hubMode === 'client'
          && mainWindow && !mainWindow.isDestroyed()) pushSettingsToRenderer();
      });
      // Existing installs still hold the owner secret. Exchange it for a
      // revocable device session in the background; requests can keep using the
      // secret on the old Hub or until the exchange completes.
      void ensureHubSession();
      // `/api/stats` is an authenticated connectivity check, not merely a
      // socket probe: it verifies the address, transport policy, and saved
      // secret before the first POST /api/ingest is allowed to run.
      const startupProbe = startClientRestBootstrap(requestedGeneration);
      superviseCollection(() => { startSyncCollector({ startupProbe }); });
      // Start the long-lived stream only after the probe settles. A failed probe
      // still gets a stream retry path, but no read/write channel races the
      // initial connectivity result.
      void startupProbe.then(() => {
        if (requestedGeneration !== modeGeneration || settings?.hubMode !== 'client') return;
        return startStatsStream({ resetSnapshot: true, resetBackoff: true });
      }).catch((error) => {
        console.log(`[stream] start failed (${stableSyncFailureCode(error)}): ${error.message}`);
      });
      const config = safeEffectiveHubConfig();
      return {
        ok: config.ok && Boolean(config.url),
        mode: 'client',
        code: config.ok ? (config.url ? null : 'hub_not_configured') : (config.error?.code || 'hub_transport_unavailable'),
        state: 'connecting',
        generation: requestedGeneration
      };
    } else {
      stopSyncNetworkMonitor();
      invalidateHubCapabilities();
      superviseCollection(startLocalCollector);
      return { ok: true, mode: 'local', generation: requestedGeneration };
    }
  }).catch((err) => {
    console.log(`[mode] reconciliation failed (${stableSyncFailureCode(err)}): ${err?.message || err}`);
    return { ok: false, code: stableSyncFailureCode(err, 'mode_reconcile_failed'), generation: requestedGeneration };
  });
  return modeQueue;
}


function stopAll() {
  stopPersistBoundsTimer();
  // Quit does not need to await chokidar's O(N) close pass. The runtime marks
  // itself inactive synchronously, so leaving descriptors for process teardown
  // cannot deliver another collection tick while Electron exits.
  stopLocalCollector({ skipCloseWatchers: true });
  stopStatsStream();
  stopRestBootstrap();
  stopSyncCollector({ skipCloseWatchers: true });
  collectorObserver?.stop().catch(() => {});
  collectorObserver = null;
}

let quitRequested = false;
let quitInProgress = false;
let skipForcedQuit = false;
let updateHandoffObserved = false;

const updateInstallQuit = createUpdateInstallQuitGuard({
  ...updateInstallQuitPolicy(),
  watchdogEnabled: () => updateHandoffObserved,
  claim: () => { quitRequested = true; skipForcedQuit = true; },
  release: () => { quitRequested = false; skipForcedQuit = false; },
  onStalled: () => {
    setNativeAppUpdateState({
      phase: 'error',
      progress: null,
      error: 'Update installer did not start',
      errorKind: installFailureErrorKind({ spent: updateInstallQuit.isSpent(), stalled: true })
    });
  },
  onHandoff: (afterStalledReport) => {
    if (!afterStalledReport) return;
    setNativeAppUpdateState({ phase: 'downloaded', progress: 100, error: null });
  }
});

function performQuit() {
  if (quitInProgress) return;
  quitInProgress = true;
  clearHiddenWindowIdleTeardown();
  try { stopAll(); }
  catch (error) { console.log(`[quit] stopAll failed: ${error?.message || error}`); }
  try { syncSummaryTransformer.stop(); } catch (_) {}
  try { collectorProcess?.flushTransform?.(); } catch (_) {}
  try { collectorProcess?.dispose(); } catch (_) {}
  app.exit(0);
}

function requestAppQuit() {
  if (quitRequested) return;
  quitRequested = true;
  performQuit();
}


async function fetchStats(options = {}) {
  // Apply anything still inside the push coalescing window so callers never see a
  // snapshot older than one this process already produced.
  flushPendingPush();
  const force = Boolean(options?.force);
  // forceHistory stays independent of `force` on purpose: tool settings, account
  // sign-ins and limits actions all refresh with { force: true }, so folding the
  // history rescan into it would spawn the expensive `tokscale graph` on each one.
  // Only the manual refresh button opts in.
  const canRefreshRuntime = mode === 'local' || !isExternalAgentActive();
  if (force && deviceRuntimeHandle && canRefreshRuntime) {
    await runManualDeviceRefresh(deviceRuntimeHandle, {
      forceHistory: Boolean(options?.forceHistory),
    });
  }
  if (mode === 'local') {
    return localFallbackStats();
  }
  try {
    return await fetchHubStatsSnapshot();
  } catch (error) {
    // The local collector and the last successful Hub response remain useful
    // while a client-mode Hub is blocked or offline. Keep the read-side failure
    // in syncHealth, but never replace a usable snapshot with a blank/error
    // page. The caller can still inspect sync health to explain the source.
    void error;
    return desktopStatsFallback();
  }
}

const { recoverNow, startSyncNetworkMonitor, stopSyncNetworkMonitor } = createSyncRecovery({
  state: {
    get mode() { return mode; },
    get modeGeneration() { return modeGeneration; },
    get settings() { return settings; },
    get streamConnected() { return streamConnected; },
    get deviceRuntimeHandle() { return deviceRuntimeHandle; },
    get syncUploadSchedulerHandle() { return syncUploadSchedulerHandle; }
  },
  net,
  syncHealth,
  recoveryTimeoutMs: SYNC_RECOVERY_TIMEOUT_MS,
  requestTimeoutMs: HUB_REQUEST_TIMEOUT_MS,
  isExternalAgentActive,
  runManualDeviceRefresh,
  startStatsStream,
  fetchHubStatsSnapshot,
  sendPush,
  publishSyncHealth
});

const repositoryFeedClient = require('../shared/repositoryUpdateFeed').createRepositoryFeedClient({
  readState: () => settings?.appUpdate?.feedCache || {},
  writeState: (feedCache) => {
    settings.appUpdate = { ...(settings.appUpdate || {}), feedCache };
    saveSettings();
  }
});
let appUpdateCheckInFlight = false;
let appUpdateCheckPromise = null;
let appUpdateLastError = null;
let appUpdateLastErrorKind = null;
let appUpdateBackgroundTimer = null;
let appUpdateNativeBusy = false;
let appUpdateNativeConfigured = false;
let appUpdateNativeState = {
  phase: 'idle',
  version: null,
  progress: null,
  error: null,
  errorKind: null
};

function rememberLatestAppUpdate(latest, checkedAt = new Date().toISOString(), {
  currentVersion = app.getVersion(),
  installedChannel = null,
  noChannelRelease = false
} = {}) {
  const merged = latest
    ? mergeLatestReleaseMetadata(settings?.appUpdate?.lastKnownLatest, latest)
    : null;
  settings.appUpdate = {
    ...(settings.appUpdate || {}),
    lastCheckedAt: checkedAt,
    lastKnownLatest: merged,
    installedVersion: currentVersion,
    installedChannel: installedChannel || null,
    noChannelRelease: Boolean(noChannelRelease && !merged)
  };
  saveSettings();
  return merged;
}

function resetAppUpdateChannelCache() {
  settings.appUpdate = {
    ...(settings.appUpdate || {}),
    lastCheckedAt: null,
    lastKnownLatest: null,
    dismissedVersion: null,
    noChannelRelease: false
  };
  appUpdateLastError = null;
  appUpdateLastErrorKind = null;
  appUpdateNativeState = { phase: 'idle', version: null, progress: null, error: null, errorKind: null };
}

function linuxPackageType() {
  if (process.platform !== 'linux' || !app.isPackaged) return '';
  try {
    return fs.readFileSync(path.join(process.resourcesPath, 'package-type'), 'utf8').trim().toLowerCase();
  } catch (_) { return ''; }
}

function nativeAppUpdateInstallSupport() {
  return appUpdateInstallSupport({
    isPackaged: app.isPackaged,
    platform: process.platform,
    env: process.env,
    packageType: linuxPackageType()
  });
}

function setNativeAppUpdateState(patch = {}) {
  const next = { ...appUpdateNativeState, ...patch };
  if ('error' in patch && !('errorKind' in patch)) next.errorKind = null;
  appUpdateNativeState = next;
  sendAppUpdatePush();
}

function applyAppUpdateChannel() {
  if (!appUpdateNativeConfigured) return;
  const channel = normalizeUpdateChannel(settings?.updateChannel);
  autoUpdater.allowPrerelease = channel === UPDATE_CHANNEL_PRERELEASE;
  // The channel setter also flips allowDowngrade on. Downgrades stay disabled:
  // switching back to stable waits for the next formal release.
  autoUpdater.channel = null;
  autoUpdater.allowDowngrade = false;
  if (channel === UPDATE_CHANNEL_PRERELEASE && isPrereleaseVersion(app.getVersion())) {
    // Legacy -rev.N builds otherwise make the GitHub provider follow only the
    // `rev` channel and stop at the last rev tag. `beta` is electron-updater's
    // "newest non-custom release" path, which lets those installs reach 1.x.
    autoUpdater.channel = 'beta';
    autoUpdater.allowDowngrade = false;
  }
}

function configureNativeAppUpdater() {
  if (appUpdateNativeConfigured) return;
  autoUpdater = require('electron-updater').autoUpdater;
  appUpdateNativeConfigured = true;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = console;
  applyAppUpdateChannel();
  autoUpdater.on('checking-for-update', () => {
    setNativeAppUpdateState({ phase: 'checking', progress: null, error: null });
  });
  autoUpdater.on('update-available', (info) => {
    setNativeAppUpdateState({ phase: 'available', version: semver.valid(info?.version) || null, progress: null, error: null });
  });
  autoUpdater.on('update-not-available', () => {
    appUpdateNativeBusy = false;
    setNativeAppUpdateState({ phase: 'idle', version: null, progress: null, error: null });
  });
  autoUpdater.on('download-progress', (progress) => {
    setNativeAppUpdateState({
      phase: 'downloading',
      progress: Number.isFinite(progress?.percent) ? Math.max(0, Math.min(100, progress.percent)) : null,
      error: null
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    appUpdateNativeBusy = false;
    setNativeAppUpdateState({
      phase: 'downloaded',
      version: semver.valid(info?.version) || appUpdateNativeState.version || null,
      progress: 100,
      error: null
    });
  });
  // The install hand-off is emitted by Electron's native autoUpdater emitter,
  // not necessarily by electron-updater's wrapper. Arm the watchdog only after
  // this registration has actually succeeded.
  try {
    updateHandoffObserved = observeUpdateInstallHandoff(
      require('electron').autoUpdater,
      () => updateInstallQuit.noteHandoff()
    );
  } catch (error) {
    updateHandoffObserved = false;
    console.log(`[update] cannot observe the install hand-off: ${error?.message || error}`);
  }
  if (!updateHandoffObserved) console.log('[update] no install hand-off signal; quit recovery disabled');
  autoUpdater.on('error', (error) => {
    const wasInstalling = updateInstallQuit.abort();
    // A late updater error after the watchdog already reported a spent attempt
    // must not erase that recovery state. Conversely, a check/download error
    // without an outstanding install remains an ordinary updater error.
    if (!appUpdateNativeBusy && !wasInstalling) return;
    appUpdateNativeBusy = false;
    setNativeAppUpdateState({
      phase: 'error',
      progress: null,
      error: error?.message || String(error || 'Update failed'),
      errorKind: wasInstalling
        ? installFailureErrorKind({ spent: updateInstallQuit.isSpent() })
        : null
    });
  });
}

function deriveAppUpdateState() {
  const block = settings?.appUpdate || {};
  const currentVersion = app.getVersion();
  const channel = normalizeUpdateChannel(settings?.updateChannel);
  const latest = block.lastKnownLatest || null;
  const dismissedVersion = block.dismissedVersion || null;
  const installSupport = nativeAppUpdateInstallSupport();
  const availability = deriveAppUpdateAvailability({
    currentVersion,
    latest,
    dismissedVersion,
    phase: appUpdateNativeState.phase,
    downloadedVersion: appUpdateNativeState.version
  });
  const storedInstalledChannel = block.installedVersion === currentVersion
    && (block.installedChannel === UPDATE_CHANNEL_STABLE || block.installedChannel === UPDATE_CHANNEL_PRERELEASE)
    ? block.installedChannel
    : null;
  const installedChannel = storedInstalledChannel
    || (isPrereleaseVersion(currentVersion) ? UPDATE_CHANNEL_PRERELEASE : null);
  const current = semver.valid(currentVersion);
  const latestVersion = semver.valid(latest?.version);
  return {
    currentVersion,
    channel,
    installedChannel,
    latest,
    hasUpdate: availability.hasUpdate,
    currentAhead: Boolean(current && latestVersion && compareProjectVersions(current, latestVersion) === 1),
    noChannelRelease: Boolean(block.noChannelRelease === true && !latest),
    showUpdateNotice: availability.showUpdateNotice,
    dismissedVersion,
    lastCheckedAt: block.lastCheckedAt || null,
    checking: appUpdateCheckInFlight,
    lastError: appUpdateLastError,
    lastErrorKind: appUpdateLastErrorKind,
    releaseListUrl: RELEASES_HTML_URL,
    installSupported: installSupport.supported,
    installSupportReason: installSupport.reason,
    installPhase: appUpdateNativeState.phase,
    installProgress: appUpdateNativeState.progress,
    installVersion: appUpdateNativeState.version,
    installError: appUpdateNativeState.error,
    installErrorKind: appUpdateNativeState.errorKind || null,
    downloaded: availability.downloaded,
    installStarting: updateInstallQuit.isInstalling(),
    installRetryBlocked: updateInstallQuit.isSpent(),
    installBusy: appUpdateNativeBusy
      || updateInstallQuit.isInstalling()
      || appUpdateNativeState.phase === 'checking'
      || appUpdateNativeState.phase === 'downloading'
  };
}

function restoreDismissedAppUpdate(version) {
  const block = settings?.appUpdate || {};
  if (!version || block.dismissedVersion !== version) return false;
  settings.appUpdate = {
    ...block,
    dismissedVersion: null
  };
  saveSettings();
  return true;
}

function sendAppUpdatePush() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('appUpdate:push', deriveAppUpdateState());
}

async function runAppUpdateCheck({ force = false, bypassCooldown = false } = {}) {
  // An install owns electron-updater until its hand-off resolves. Its error is
  // reported on the same emitter as check failures, so allowing a check here
  // could release the install's quit claim or make a second update lifecycle run.
  if (updateInstallQuit.isOutstanding()) return deriveAppUpdateState();
  if (appUpdateCheckPromise) {
    if (force) sendAppUpdatePush();
    const activeResult = await appUpdateCheckPromise;
    if (force) {
      if (activeResult?.ok) {
        if (activeResult.newer) restoreDismissedAppUpdate(activeResult.latest?.version);
        appUpdateLastError = null;
        appUpdateLastErrorKind = null;
      } else {
        appUpdateLastError = activeResult?.error || 'Update check failed';
        appUpdateLastErrorKind = activeResult?.errorKind || 'unknown';
      }
      sendAppUpdatePush();
    }
    return deriveAppUpdateState();
  }
  const block = settings?.appUpdate || {};
  if (!bypassCooldown && shouldSkipAppUpdateCheck({
    force,
    lastCheckedAt: block.lastCheckedAt,
    latest: block.lastKnownLatest,
    dismissedVersion: block.dismissedVersion,
    currentVersion: app.getVersion()
  })) {
    return deriveAppUpdateState();
  }
  const checkTask = (async () => {
    appUpdateCheckInFlight = true;
    appUpdateLastError = null;
    appUpdateLastErrorKind = null;
    if (force) sendAppUpdatePush();
    let result;
    try {
      result = await checkLatestRelease(app.getVersion(), normalizeUpdateChannel(settings?.updateChannel), { feedClient: repositoryFeedClient, manual: force, platformOptions: { platform: process.platform, arch: process.arch, env: process.env, packageType: linuxPackageType() } });
      if (result.channel !== normalizeUpdateChannel(settings?.updateChannel)) return result;
      if (result.ok) {
        rememberLatestAppUpdate(result.latest, result.checkedAt, {
          currentVersion: app.getVersion(),
          installedChannel: result.installedChannel,
          noChannelRelease: result.noChannelRelease
        });
        if (force && result.newer) restoreDismissedAppUpdate(result.latest?.version);
        appUpdateLastError = null;
        appUpdateLastErrorKind = null;
      } else {
        appUpdateLastError = result.error || 'Update check failed';
        appUpdateLastErrorKind = result.errorKind || 'unknown';
        if (!force) console.warn('App update check failed:', result.error);
      }
    } catch (error) {
      const message = error.message || String(error);
      appUpdateLastError = message;
      appUpdateLastErrorKind = 'unknown';
      if (!force) console.warn('App update check threw:', error);
      return { ok: false, newer: false, latest: null, error: message, errorKind: 'unknown' };
    } finally {
      appUpdateCheckInFlight = false;
      sendAppUpdatePush();
    }
    return result;
  })();
  appUpdateCheckPromise = checkTask;
  try {
    await checkTask;
  } finally {
    if (appUpdateCheckPromise === checkTask) appUpdateCheckPromise = null;
  }
  return deriveAppUpdateState();
}

function maybeRunBackgroundUpdateCheck() {
  runAppUpdateCheck({ force: false }).catch(() => {});
}

function startAppUpdateBackgroundChecks() {
  if (appUpdateBackgroundTimer) return;
  appUpdateBackgroundTimer = setInterval(maybeRunBackgroundUpdateCheck, 60 * 60 * 1000);
  appUpdateBackgroundTimer.unref?.();
}

// A channel switch during an in-flight check must not reuse that check's
// result: wait for it to settle, then ask again with the new channel.
function rerunAppUpdateCheck() {
  setImmediate(() => {
    void (async () => {
      if (appUpdateCheckPromise) {
        try { await appUpdateCheckPromise; } catch (_) {}
      }
      await runAppUpdateCheck({ force: true, bypassCooldown: true });
    })().catch(() => {});
  });
}

function dismissAppUpdateVersion(version) {
  if (typeof version !== 'string' || !version) return deriveAppUpdateState();
  settings.appUpdate = {
    ...(settings.appUpdate || {}),
    dismissedVersion: version
  };
  saveSettings();
  sendAppUpdatePush();
  return deriveAppUpdateState();
}

async function downloadAndPrepareAppUpdate() {
  const support = nativeAppUpdateInstallSupport();
  if (!support.supported) {
    setNativeAppUpdateState({ phase: 'error', error: support.reason || 'unsupported-platform', progress: null });
    return deriveAppUpdateState();
  }
  if (updateInstallQuit.isOutstanding()) return deriveAppUpdateState();
  if (appUpdateCheckPromise) await appUpdateCheckPromise;
  if (appUpdateNativeBusy) return deriveAppUpdateState();
  const latest = settings?.appUpdate?.lastKnownLatest || null;
  if (downloadedAppUpdateMatchesLatest({
    phase: appUpdateNativeState.phase,
    downloadedVersion: appUpdateNativeState.version,
    latest
  })) return deriveAppUpdateState();
  restoreDismissedAppUpdate(latest?.version);
  configureNativeAppUpdater();
  applyAppUpdateChannel();
  appUpdateNativeBusy = true;
  setNativeAppUpdateState({ phase: 'checking', progress: null, error: null });
  try {
    if (!latest?.tag) throw new Error('Update release metadata missing');
    autoUpdater.setFeedURL({
      provider: 'generic',
      url: `https://github.com/IGNGserver/jiran-monitor/releases/download/${encodeURIComponent(latest.tag)}/`,
      channel: 'latest'
    });
    autoUpdater.channel = 'latest';
    // Scoped compatibility for historical revisions. The fixed tag, selected
    // version equality and product comparator below still prohibit downgrades.
    autoUpdater.allowDowngrade = needsLegacyRevisionCompatibility(latest.version, app.getVersion());
    const result = await autoUpdater.checkForUpdates();
    if (result?.isUpdateAvailable !== true) {
      appUpdateNativeBusy = false;
      return deriveAppUpdateState();
    }
    const info = result?.updateInfo || null;
    const version = semver.valid(info?.version) || null;
    if (!version || compareProjectVersions(version, app.getVersion()) !== 1) {
      appUpdateNativeBusy = false;
      setNativeAppUpdateState({ phase: 'idle', version, progress: null, error: null });
      return deriveAppUpdateState();
    }
    if (!latest || version !== latest.version) {
      // Install exactly the release the channel check showed the user. A
      // different version can mean the stale/Latest marker or a provider
      // channel mismatch, and installing it silently would cross channels.
      appUpdateNativeBusy = false;
      setNativeAppUpdateState({
        phase: 'error',
        progress: null,
        error: `Update feed resolved ${version}, expected ${latest?.version || 'none'}`,
        errorKind: 'channel-mismatch'
      });
      return deriveAppUpdateState();
    }
    setNativeAppUpdateState({ phase: 'downloading', version, progress: 0, error: null });
    await autoUpdater.downloadUpdate();
  } catch (error) {
    appUpdateNativeBusy = false;
    setNativeAppUpdateState({ phase: 'error', progress: null, error: error?.message || String(error) });
  } finally {
    autoUpdater.allowDowngrade = false;
  }
  return deriveAppUpdateState();
}

async function installDownloadedAppUpdate() {
  if (appUpdateCheckPromise) await appUpdateCheckPromise;
  const latest = settings?.appUpdate?.lastKnownLatest || null;
  if (compareProjectVersions(latest?.version, app.getVersion()) !== 1) return deriveAppUpdateState();
  if (!downloadedAppUpdateMatchesLatest({
    phase: appUpdateNativeState.phase,
    downloadedVersion: appUpdateNativeState.version,
    latest
  })) return deriveAppUpdateState();
  if (!updateInstallQuit.request()) {
    if (updateInstallQuit.phase() === 'spent') {
      setNativeAppUpdateState({
        phase: 'error',
        progress: null,
        error: 'Update install was already attempted',
        errorKind: 'attempt-spent'
      });
    }
    return deriveAppUpdateState();
  }
  try {
    // isSilent: skip the NSIS installer UI on Windows so the update feels seamless
    // (per-user install needs no elevation); isForceRunAfter relaunches the app.
    autoUpdater.quitAndInstall(true, true);
  } catch (error) {
    updateInstallQuit.abort();
    setNativeAppUpdateState({
      phase: 'error',
      progress: null,
      error: error?.message || String(error || 'Update failed'),
      errorKind: installFailureErrorKind({ spent: updateInstallQuit.isSpent() })
    });
  }
  return deriveAppUpdateState();
}

function isAllowedExternalUrl(value) {
  let parsed;
  try { parsed = new URL(String(value || '')); }
  catch (_) { return false; }
  if (parsed.protocol !== 'https:') return false;
  const enterpriseHost = settings?.copilotEnterpriseHost || process.env.COPILOT_ENTERPRISE_HOST || process.env.GITHUB_ENTERPRISE_HOST || '';
  if (isAllowedVerificationUrl(value, enterpriseHost)) return true;
  if (isAllowedCodexLoginUrl(value)) return true;
  if (parsed.origin === 'https://accounts.google.com' && parsed.pathname === '/o/oauth2/auth'
    && !parsed.username && !parsed.password) return true;
  if (parsed.hostname === 'github.com' && parsed.pathname.startsWith('/junhoyeo/tokscale')) return true;
  if (parsed.hostname === 'www.npmjs.com' && parsed.pathname.startsWith('/package/@tokscale/')) return true;
  if (parsed.hostname === 'github.com' && (parsed.pathname.startsWith('/IGNGserver/jiran') || parsed.pathname.startsWith('/IGNGserver/token-monitor-suite'))) return true;
  if ((parsed.hostname === 'cursor.com' || parsed.hostname === 'www.cursor.com') && parsed.pathname.startsWith('/settings')) return true;
  if (parsed.hostname === 'opencode.ai' || parsed.hostname === 'www.opencode.ai') return true;
  if (parsed.hostname === 'openrouter.ai' && parsed.pathname.startsWith('/settings/keys')) return true;
  if (parsed.hostname === 'platform.deepseek.com' && parsed.pathname.startsWith('/api_keys')) return true;
  if (parsed.hostname === 'platform.minimaxi.com') return true;
  if (parsed.hostname === 'platform.minimax.io') return true;
  if (parsed.hostname === 'z.ai' || parsed.hostname === 'www.z.ai') return true;
  if (parsed.hostname === 'bigmodel.cn' || parsed.hostname === 'www.bigmodel.cn') return true;
  if (parsed.hostname === 'www.volcengine.com' || parsed.hostname === 'console.volcengine.com') return true;
  if (parsed.hostname === 'qoder.com' || parsed.hostname === 'www.qoder.com' || parsed.hostname === 'qoder.com.cn' || parsed.hostname === 'www.qoder.com.cn') return true;
  if ((parsed.hostname === 'ollama.com' || parsed.hostname === 'www.ollama.com') && (parsed.pathname === '/settings' || parsed.pathname === '/signin')) return true;
  if ((parsed.hostname === 'kimi.com' || parsed.hostname === 'www.kimi.com') && parsed.pathname.startsWith('/code')) return true;
  return false;
}

function revealWindow(target = mainWindow, options = {}) {
  if (!target || target.isDestroyed() || target.isVisible()) return;
  if (target.winUI) return target.winUI.show();
  const inactive = options.inactive === true;
  if (options.maximized === true && typeof target.maximize === 'function') {
    if (inactive) {
      pendingActiveReveal.delete(target);
      target.maximize();
      if (!target.isVisible() && typeof target.showInactive === 'function') target.showInactive();
    } else {
      target.maximize();
      if (!target.isVisible()) target.show();
      if (typeof target.focus === 'function') target.focus();
    }
    return;
  }
  if (inactive && typeof target.showInactive === 'function') {
    pendingActiveReveal.delete(target);
    target.showInactive();
    return;
  }
  target.show();
  if (process.platform === 'darwin' && typeof target.focus === 'function') {
    target.focus();
  }
}

function loadWindowFile(target, options = {}) {
  let revealed = false;
  const reveal = () => {
    if (revealed) return;
    revealed = true;
    // A sign-in launch stays in the tray. The tray, the Dock and the second-instance
    // path can all still bring the window up, so nothing is lost by not showing it.
    if (options.startHidden === true && settings.startHidden !== false) {
      cleanup();
      armHiddenWindowIdleTeardown(target);
      return;
    }
    revealWindow(target, { inactive: options.inactive === true, maximized: options.maximized === true });
  };
  const waitForContent = options.waitForContent === true;
  const waitForChrome = !waitForContent && options.waitForChrome === true;
  const onContentReady = (event) => {
    if (event.sender === target.webContents) reveal();
  };
  const onChromeReady = (event) => {
    if (event.sender === target.webContents) reveal();
  };
  const fallbackTimer = setTimeout(reveal, waitForChrome ? 1500 : 2500);
  const cleanup = () => {
    clearTimeout(fallbackTimer);
    ipcMain.removeListener('window:contentReady', onContentReady);
    ipcMain.removeListener('window:chromeReady', onChromeReady);
  };
  target.once('show', cleanup);
  target.once('closed', cleanup);
  if (waitForContent) {
    // A recreated window paints its static "0" defaults before the renderer's
    // async stats fetch resolves; revealing on load would flash empty content.
    // Wait until the renderer reports it has rendered real data instead.
    ipcMain.on('window:contentReady', onContentReady);
    target.webContents.once('did-finish-load', () => applyZoomFactor(target));
  } else if (waitForChrome) {
    // On cold start with macOS Liquid Glass, keep the window hidden until the
    // theme styles, light/dark color-scheme and NSGlassEffectView sidebar have
    // attached so the first on-screen frame never composites gray fallback chrome.
    ipcMain.on('window:chromeReady', onChromeReady);
    target.webContents.once('did-finish-load', () => applyZoomFactor(target));
  } else {
    target.once('ready-to-show', reveal);
    target.webContents.once('did-finish-load', () => {
      applyZoomFactor(target);
      reveal();
    });
  }
  target.webContents.once('did-fail-load', (_event, code, description) => {
    console.log(`[window] renderer load failed: ${code} ${description}`);
    reveal();
  });
  const filePath = path.join(__dirname, 'renderer', 'index.html');
  const loadOptions = {};
  if (options.query) loadOptions.query = options.query;
  if (options.hash) loadOptions.hash = String(options.hash).replace(/^#/, '');
  const load = Object.keys(loadOptions).length > 0 ? target.loadFile(filePath, loadOptions) : target.loadFile(filePath);
  load.catch((error) => {
    console.log(`[window] renderer load failed: ${error.message}`);
    reveal();
  });
}

function macWindowColors() {
  if (process.platform !== 'darwin' || effectiveWindowSurface() !== MACOS_GLASS_LIQUID) return {};
  return { macColors: loadMacosGlassApi()?.readColors?.() };
}
const pendingActiveReveal = new WeakSet();
let pendingSurfaceTransition = null;
const attachedLiquidGlassWindows = new WeakSet();
const sidebarExpanded = new WeakMap();
const dataMenus = new WeakMap();

function systemAppearance(win) {
  let accent;
  try { accent = systemPreferences.getAccentColor(); } catch {}
  return {
    active: pendingActiveReveal.has(win) || win.isFocused(),
    ...(process.platform === 'darwin' ? { nativeZoom: appliedMacZoom.get(win) ?? clampZoom(settings.zoomFactor) } : {}),
    ...macWindowColors(),
    maximized: Boolean(win.isMaximized?.()),
    accent,
    solid: windowsSurfaceObservers.get(win)?.solid
  };
}

function createWindow(boundsOverride, options = {}) {
  ensureSettingsLoaded();
  if (effectiveWindowSurface() === 'mica' && !fs.existsSync(workspacePath(app))) winUIFailed = true;
  const { surface, enabled: glass, backgroundMaterial } = appearance().material(effectiveWindowSurface());
  const profile = appearance().profile(surface);
  const macosGlass = process.platform === 'darwin' && glass;
  // Only the very first window of a sign-in launch starts hidden: a later rebuild
  // (material change, activation, restore) happens while the user is looking for it.
  const startHidden = !initialWindowCreated && hiddenLaunchRequested();
  initialWindowCreated = true;
  // Resolving the surface also pins nativeTheme.themeSource, so the native
  // controls and the web content start on the same theme.
  const nativeSurface = resolveNativeSurface(settings);
  const bounds = boundsOverride || restoredBounds() || DEFAULT_WINDOW;
  // A normal application window: framed, resizable, minimizable, and present in
  // the taskbar/Dock. The widget-era build's borderless always-on-top chrome is gone, so
  // `frame: false`, `skipTaskbar` and the fixed collapsed size have no remaining caller.
  // On macOS, Liquid Glass mode (`liquid-glass`) must enable window transparency
  // at construction time so Chromium clears transparent WebContents pixels between frames and
  // AppKit lets NSGlassEffectView sample behind the clear NSWindow.
  const surfaceTransition = options.waitForContent === true ? pendingSurfaceTransition : null;
  if (options.waitForContent === true) pendingSurfaceTransition = null;
  const resolvedTheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  const winUI = profile.nativeWorkspace === true;
  const win = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    ...(typeof bounds.x === 'number' ? { x: bounds.x, y: bounds.y } : {}),
    minWidth: WINDOW_LIMITS.minWidth,
    minHeight: WINDOW_LIMITS.minHeight,
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : {}),
    ...(process.platform === 'win32'
      ? { titleBarStyle: 'hidden', titleBarOverlay: windowsTitleBarOverlayOptions(settings) }
      : {}),
    show: false,
    backgroundColor: glass ? '#00000000' : nativeSurface.background,
    icon: APP_ICON_PATH,
    autoHideMenuBar: process.platform !== 'darwin',
    ...(macosGlass ? { transparent: true, visualEffectState: 'followWindow' } : {}),
    ...(backgroundMaterial ? { backgroundMaterial } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      ...(winUI ? { backgroundThrottling: false } : {}),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  mainWindow = win;
  if (process.platform === 'darwin') {
    const updateMenu = () => {
      if (win === mainWindow && profile.nativeToolbar) buildApplicationMenu();
    };
    for (const event of ['show', 'hide', 'enter-full-screen', 'leave-full-screen']) win.on(event, updateMenu);
    const clearNativeContent = () => {
      if (dataMenus.delete(win)) updateMenu();
      clearWorkspaceControls(win);
      clearMacosOverview(win);
    };
    win.once('closed', clearNativeContent);
    win.webContents.on('render-process-gone', clearNativeContent);
    win.webContents.on('did-start-navigation', details => {
      if (details.isMainFrame && !details.isSameDocument) clearNativeContent();
    });
  }
  const targetBounds = typeof bounds.x === 'number'
    ? {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.round(bounds.width),
      height: Math.round(bounds.height)
    }
    : null;
  if (targetBounds) {
    normalWindowBounds.set(win, targetBounds);
    if (process.platform === 'win32' && typeof win.setContentBounds === 'function') {
      win.setContentBounds(targetBounds);
    }
  }
  if (winUI) {
    const initialWinUIBounds = options.physicalBounds
      || screen.dipToScreenRect(win, targetBounds || readWindowClientBounds(win) || win.getBounds());
    win.winUI = startWinUI(win, {
      executable: workspacePath(app),
      bounds: initialWinUIBounds,
      maximized: options.maximized === true,
      entering: Boolean(surfaceTransition),
      resolvedTheme,
      scrollTop: surfaceTransition?.scrollTop || 0,
      focusSurface: surfaceTransition?.focusSurface === true,
      toDips: rect => screen.screenToDipRect(null, rect),
      onBounds(dips) {
        normalWindowBounds.set(win, dips);
        schedulePersistBounds(dips);
      },
      fallback() {
        if (win !== mainWindow || quitRequested) return;
        winUIFailed = true;
        console.warn('[window] WinUI unavailable, restoring the shared workspace');
        win.emit('show'); // release any pending transition from a previous window
        rebuildWindow();
      }
    });
  }
  if (!startHidden && options.inactive !== true) {
    pendingActiveReveal.add(win);
  }
  if (glass) {
    let revealSyncTimer = null;
    const clearRevealSyncTimer = () => {
      if (revealSyncTimer) {
        clearTimeout(revealSyncTimer);
        revealSyncTimer = null;
      }
    };
    const publishAppearance = () => {
      if (!win.webContents.isDestroyed()) win.webContents.send('window:systemAppearance', systemAppearance(win));
    };
    // AppKit can send focus, show and restore for the same activation.
    // Update the selection immediately, but lay out the glass hierarchy once
    // after the window comes forward instead of blocking each notification.
    const scheduleRevealSync = () => {
      clearRevealSyncTimer();
      revealSyncTimer = setTimeout(() => {
        revealSyncTimer = null;
        const pending = pendingActiveReveal.delete(win);
        if (win.isDestroyed()) return;
        if (profile.nativeToolbar) refreshMacosGlass(win);
        if (pending || !profile.nativeToolbar) publishAppearance();
      }, 80);
    };
    const handleFocusChange = () => {
      pendingActiveReveal.delete(win);
      clearRevealSyncTimer();
      if (profile.design === 'windows') {
        applyWindowsTitleBarOverlay(win, settings);
      }
      publishAppearance();
      if (profile.nativeToolbar) scheduleRevealSync();
    };
    const handleRevealAppearance = () => {
      if (!profile.nativeToolbar || !revealSyncTimer) publishAppearance();
      scheduleRevealSync();
    };
    win.on('focus', handleFocusChange);
    win.on('blur', handleFocusChange);
    win.on('show', handleRevealAppearance);
    win.on('restore', handleRevealAppearance);
    win.on('maximize', publishAppearance);
    win.on('unmaximize', publishAppearance);
    win.webContents.on('did-finish-load', publishAppearance);
    win.once('closed', () => {
      pendingActiveReveal.delete(win);
      clearRevealSyncTimer();
    });
    if (process.platform === 'win32') {
      systemPreferences.on('accent-color-changed', publishAppearance);
      win.once('closed', () => systemPreferences.off('accent-color-changed', publishAppearance));
      if (profile.design === 'windows') {
        windowsSurfaceObservers.set(win, observeWindowsSurface(win, nativeTheme, (reason) => {
          if (win !== mainWindow) return;
          if (reason === 'theme' && nativeThemeStateKey() === lastAppliedNativeThemeKey) return;
          applyNativeTheme(win);
          publishAppearance();
        }));
      }
    }
    if (process.platform === 'darwin' && typeof systemPreferences.subscribeNotification === 'function') {
      nativeTheme.on('updated', publishAppearance);
      win.once('closed', () => nativeTheme.removeListener('updated', publishAppearance));
      const accentSub = systemPreferences.subscribeNotification('AppleColorPreferencesChangedNotification', publishAppearance);
      const borderNotification = macWindowColors().macColors?.borderNotification;
      if (borderNotification && systemPreferences.subscribeLocalNotification) {
        const borderSub = systemPreferences.subscribeLocalNotification(borderNotification, publishAppearance);
        win.once('closed', () => systemPreferences.unsubscribeLocalNotification(borderSub));
      }
      win.once('closed', () => {
        try { systemPreferences.unsubscribeNotification(accentSub); } catch (_) {}
      });
    }
  }
  idleWindowParkedInTray = false;
  applyNativeTheme(win);
  applyMacosNativeWindowButtons(win, { surface, osRelease: os.release() });
  applyWindowsChrome(win, { surface, dark: nativeTheme.shouldUseDarkColors });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
    if (isAllowedExternalUrl(url)) shell.openExternal(url);
  });
  applyWindowSettings();
  applyNativeMaterial();
  const restoreAfterReveal = () => {
    if (!win.isDestroyed() && !win.isMinimized()) restoreMacosMinimizeBacking(win);
  };
  const restoreMinimizeBackingOnReveal = () => {
    if (process.platform === 'darwin') restoreAfterReveal();
  };
  observeWindowVisibility(win);
  win.on('show', restoreMinimizeBackingOnReveal);
  win.on('restore', restoreMinimizeBackingOnReveal);
  win.on('enter-full-screen', () => {
    if (process.platform === 'darwin' && nativeBlurEnabled()) applyNativeMaterial();
  });
  win.on('leave-full-screen', () => {
    if (process.platform === 'darwin' && nativeBlurEnabled()) applyNativeMaterial();
    if (process.platform === 'darwin' && profile.nativeToolbar) restoreGlassWindowButtons(win);
  });
  win.once('closed', () => {
    clearMacosGlass(win);
    if (win === mainWindow) clearHiddenWindowIdleTeardown();
  });
  win.on('show', () => {
    if (!win.winUI && !win.isDestroyed() && !win.isMaximized() && !win.isMinimized() && !win.isFullScreen()) {
      const live = readWindowClientBounds(win);
      if (live) normalWindowBounds.set(win, live);
    }
  });
  win.on('resized', persistBoundsSoon);
  win.on('moved', persistBoundsSoon);
  win.on('unmaximize', persistBoundsSoon);
  // Keep the collector alive when the user closes the window. The explicit Quit
  // action (tray menu, app menu, update hand-off or signal) sets quitRequested
  // first and is therefore still allowed to destroy the window and process.
  win.on('close', (event) => {
    if (quitRequested) return;
    // Closing to the tray is the default, but it is a choice: with it off, or with
    // no tray to fall back to, the window really closes and the app follows.
    if (settings.closeToTray === false) return;
    if (!applicationTray || applicationTray.isDestroyed?.()) return;
    event.preventDefault();
    if (win.winUI) win.winUI.hide();
    else win.hide();
    if (process.platform === 'darwin') armHiddenWindowIdleTeardown(win);
  });
  win.webContents.on('before-input-event', handleZoomShortcut);
  const macosGen = macosLiquidGlassGeneration({ platform: process.platform, osRelease: os.release() });
  const reduceMotion = motionPreferenceApi.normalize(settings.reduceMotion);
  loadWindowFile(win, {
    waitForContent: options.waitForContent === true,
    waitForChrome: options.waitForContent !== true && Boolean(profile.nativeToolbar),
    inactive: options.inactive === true,
    maximized: options.maximized === true,
    startHidden,
    ...(surfaceTransition?.hash ? { hash: surfaceTransition.hash } : {}),
    query: {
      ...initialRendererViewStateQuery(rendererViewState),
      platform: process.platform,
      windowSurface: surface,
      ...(winUI ? { winUI: '1' } : {}),
      resolvedTheme,
      reduceMotion,
      ...(surfaceTransition ? { surfaceTransition: '1' } : {}),
      ...(surfaceTransition?.scrollTop > 0 ? { scrollTop: String(surfaceTransition.scrollTop) } : {}),
      ...(surfaceTransition?.focusSurface ? { focusSurface: '1' } : {}),
      ...(macosGen ? { macosGen } : {})
    }
  });
}

function handleZoomShortcut(event, input) {
  if (input.type !== 'keyDown') return;
  const key = input.key;
  if (!(input.control || input.meta)) return;
  if (key === '=' || key === '+') { event.preventDefault(); adjustZoom(ZOOM_LIMITS.step); }
  else if (key === '-' || key === '_') { event.preventDefault(); adjustZoom(-ZOOM_LIMITS.step); }
  else if (key === '0') { event.preventDefault(); setZoomFactor(1); }
}





async function fetchHubHistory(hubUrl, secret, signal, deviceId = '') {
  const historyUrl = new URL(`${hubUrl.replace(/\/$/, '')}/api/history`);
  if (deviceId) historyUrl.searchParams.set('deviceId', deviceId);
  const response = await fetchBufferedWithTimeout(fetch, historyUrl, {
    headers: secret ? { authorization: `Bearer ${secret}` } : {},
    signal
  }, HUB_REQUEST_TIMEOUT_MS);
  if (!response.ok) {
    const error = new Error('Hub history request failed');
    error.status = response.status;
    error.code = stableSyncFailureCode(error, 'hub_history_failed');
    throw error;
  }
  return response.json();
}

async function getDashboardHistory(options = {}) {
  const deviceId = String(options?.query?.get?.('deviceId') || '').trim();
  const localDeviceHistory = () => deviceId && String(localDevice?.deviceId || '') === deviceId
    ? aggregateHistory([localDevice])
    : null;
  if (mode === 'local') {
    // The local collector keeps localDevice.history current (watch + interval
    // ticks, with carry-forward), so read it directly — exactly as the hub
    // branch reads /api/history. Forcing a full collection tick here made the
    // fetch take seconds; on a quick close/reopen the response outlived the
    // renderer and was dropped, stranding the dashboard on its empty state.
    const history = deviceId && !localDeviceHistory()
      ? aggregateHistory([])
      : aggregateHistory(localDevice ? [localDevice] : []);
    if (localDevice) cacheLocalSnapshot({ history });
    return history;
  }
  ensureDesktopSnapshotCacheLoaded();
  const config = safeEffectiveHubConfig();
  if (!config.ok) {
    const error = new Error('Hub history transport is unavailable');
    error.code = config.error?.code || 'hub_history_transport_unavailable';
    updateSyncHealth('rest', { state: 'error', lastFailureAt: new Date().toISOString(), failureCode: error.code });
    if (deviceId) {
      const localHistory = localDeviceHistory();
      if (localHistory) return localHistory;
      throw error;
    }
    return desktopSnapshotCache?.hub?.history
      || desktopSnapshotCache?.local?.history
      || aggregateHistory(lastCollectedDevice ? [lastCollectedDevice] : []);
  }
  const { url: hubUrl, secret } = config;
  if (!hubUrl) {
    const error = new Error('Hub history is not configured');
    error.code = 'hub_not_configured';
    updateSyncHealth('rest', { state: 'blocked', lastFailureAt: new Date().toISOString(), failureCode: error.code });
    if (deviceId) {
      const localHistory = localDeviceHistory();
      if (localHistory) return localHistory;
      throw error;
    }
    return desktopSnapshotCache?.hub?.history
      || desktopSnapshotCache?.local?.history
      || aggregateHistory(lastCollectedDevice ? [lastCollectedDevice] : []);
  }
  try {
    const history = await fetchHubHistory(hubUrl, secret, options.signal, deviceId);
    if (!deviceId) cacheHubSnapshot({ history });
    updateSyncHealth('rest', { state: 'ok', lastSuccessAt: new Date().toISOString(), failureCode: null, status: null });
    return history;
  } catch (error) {
    updateSyncHealth('rest', {
      state: 'error',
      lastFailureAt: new Date().toISOString(),
      failureCode: stableSyncFailureCode(error, 'hub_history_failed'),
      status: Number.isInteger(Number(error?.status)) ? Number(error.status) : null
    });
    if (deviceId) {
      const localHistory = localDeviceHistory();
      if (localHistory) return localHistory;
      throw error;
    }
    // History is an enhancement to the cached stats snapshot. Preserve the
    // last full trend data when the Hub is unavailable, then fall back to the
    // current local record if this is a first-ever connection.
    return desktopSnapshotCache?.hub?.history
      || desktopSnapshotCache?.local?.history
      || aggregateHistory(lastCollectedDevice ? [lastCollectedDevice] : []);
  }
}

function fetchSessionDetail(args) {
  const { client, sessionId, period, sessionCost } = args || {};
  return readSessionDetail({ client, sessionId, period, sessionCost, home: os.homedir() });
}

const modelEvidenceStore = createModelEvidenceStore(() => path.join(app.getPath('userData'), 'model-evidence-runs.json'));

const modelMonitor = createModelMonitor({
  file: () => path.join(app.getPath('userData'), 'model-monitor.json'),
  home: os.homedir(), store: modelEvidenceStore, device: () => localDevice
});

// Authorized upstream capability projection for Model Fingerprints. The desktop
// router serves `/api/capabilities` locally, so the boolean feature gate must be
// fetched fresh from the authenticated Hub — never inferred from cached stats.
// Invalidated on every connection/credential change and failed closed.
const hubCapabilities = createHubCapabilityProjection({
  getConnection: () => {
    if (settings?.hubMode !== 'client') return null;
    const config = effectiveHubConfig();
    return config.url && config.secret ? { url: config.url, secret: config.secret } : null;
  },
  fetchImpl: (...args) => fetch(...args),
  fetchBuffered: fetchBufferedWithTimeout,
  timeoutMs: HUB_REQUEST_TIMEOUT_MS
});
// Renderers can distinguish same-URL credential replacements without learning the credential.
let hubConnectionGeneration = 0;
function invalidateHubCapabilities() {
  hubConnectionGeneration += 1;
  accountNotifier.clear();
  hubCapabilities.invalidate();
}
const accountNotifier = createAccountNotifier({
  Notification, translate: nativeShellText,
  open(target) {
    focusExistingWindow();
    sendMainWindowEvent('account-alert:open', target);
  }
});
let parkedAlertRead;
let parkedAlertPending = false;
async function notifyParkedAccount() {
  if (settings?.hubMode !== 'client') return;
  if (parkedAlertRead) {
    parkedAlertPending = true;
    return;
  }
  const generation = hubConnectionGeneration;
  parkedAlertRead = (async () => {
    await hubCapabilities.ensureFresh();
    if (!hubCapabilities.disclaimerVersion() || generation !== hubConnectionGeneration) return;
    const { alerts } = await requestHubRoute('/api/accounts/alerts?state=open');
    if (generation === hubConnectionGeneration) for (const alert of alerts) accountNotifier.show(alert);
  })();
  try { await parkedAlertRead; } catch { /* Reconcile on the next authorized refresh. */ }
  finally {
    parkedAlertRead = null;
    if (parkedAlertPending) {
      parkedAlertPending = false;
      void notifyParkedAccount();
    }
  }
}
const refreshHubCapabilities = () => hubCapabilities.refresh();

// What this device can serve. The shared UI reads these the same way it reads a
// Hub's /api/capabilities, so a view can hide a surface it cannot populate
// instead of rendering an empty state that looks like real data.
function localCapabilitiesForRenderer() {
  const hubCaps = latestHubStats?.capabilities || {};
  const clientMode = settings?.hubMode === 'client';
  const baseCapabilities = {
    stats: true,
    statsSummary: !clientMode || latestHubStats?.detail === 'summary',
    deviceDetail: true,
    sessionList: true,
    history: true,
    statsStream: clientMode,
    usageRange: !clientMode || hubCaps.usageRange !== false,
    pricing: clientMode && hubCaps.pricing !== false,
    deviceDelete: clientMode && hubCaps.deviceDelete !== false,
    deviceRename: clientMode && hubCaps.deviceRename !== false,
    hubAccounts: clientMode && hubCaps.hubAccounts !== false,
    centralLimits: true,
    limitsAuthority: 'hub',
    // Desktop-only surfaces, gated so the shared UI can render them
    // consistently without branching on platform.
    themeEditor: true,
    desktopSettings: true,
    modelEvidence: !clientMode
  };
  return {
    authenticated: true,
    role: clientMode ? 'client' : 'local',
    managementStatus: hubCapabilities.status(),
    // Authorized projection for client mode only; provider choices, keyring,
    // spend and incidents never cross this public capability surface.
    capabilities: mergeAuthorizedCapabilities(baseCapabilities, {
      clientMode,
      advertised: hubCapabilities.advertised(),
      ...hubCapabilities.accountFeatures(),
      disclaimerVersion: hubCapabilities.disclaimerVersion()
    })
  };
}

// Proxies a Hub-owned route through this process, which owns the secret. Used
// for accounts/pricing and the device rename/delete actions; the shared UI
// reaches them by the same path it uses in the browser.
async function requestHubRoute(path, options = {}) {
  const config = effectiveHubConfig();
  const method = String(options.method || 'GET').toUpperCase();
  const normalizedPath = path.startsWith('/api') ? path : `/api${path.startsWith('/') ? '' : '/'}${path}`;
  const fingerprintPath = normalizedPath === '/api/model-fingerprints' || normalizedPath.startsWith('/api/model-fingerprints/');
  const accountPath = /^\/api\/(?:accounts|account-directory|quota-sources)(?:[/?]|$)/.test(normalizedPath);
  const runProbe = accountPath && /\/fingerprint\/run(?:\?|$)/.test(normalizedPath);
  if ((fingerprintPath || accountPath) && settings?.hubMode !== 'client') {
    throw Object.assign(new Error('Hub client mode required'), { code: 'not_supported' });
  }
  if (!config.url) throw Object.assign(new Error('Hub is not configured'), { code: 'hub_not_configured' });
  if (fingerprintPath && !/^https:\/\//i.test(config.url)) {
    throw Object.assign(new Error('HTTPS required for Model Fingerprints'), { code: 'secure_hub_required' });
  }
  const needsSecret = method !== 'GET' || accountPath || normalizedPath.startsWith('/api/pricing') || fingerprintPath;
  if (needsSecret && !config.secret) {
    throw Object.assign(new Error('Hub secret is not configured'), { code: 'hub_secret_not_configured' });
  }
  const headers = {};
  if (config.secret) headers.authorization = `Bearer ${config.secret}`;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const hasBody = options.body !== undefined;
  const response = await fetchBufferedWithTimeout(fetch, `${config.url.replace(/\/$/, '')}${normalizedPath}`, {
    method,
    headers,
    // Model Fingerprint requests carry the Hub credential and must never follow
    // a cross-origin redirect. Mutation bodies are always JSON.
    ...(fingerprintPath || accountPath ? { redirect: 'error' } : {}),
    body: hasBody ? (typeof options.body === 'string' ? options.body : JSON.stringify(options.body)) : undefined,
    ...(options.signal ? { signal: options.signal } : {})
  }, runProbe ? 10 * 30_000 + HUB_REQUEST_TIMEOUT_MS : HUB_REQUEST_TIMEOUT_MS);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || body.message || `Hub request failed (${response.status})`);
    Object.assign(error, {
      code: body.code || 'hub_request_failed',
      status: response.status,
      payload: body
    });
    const retryAfter = Number(body.retryAfterSeconds) || Number(response.headers?.get?.('retry-after')) || 0;
    if (retryAfter > 0) error.retryAfterSeconds = retryAfter;
    throw error;
  }
  return body;
}

// Validate a newly entered Hub secret before replacing the process-owned
// credential. Normal renderer requests deliberately cannot override that
// credential, so secret rotation needs this separate, one-shot path.
async function validateHubSecret(secret) {
  const config = effectiveHubConfig();
  if (!config.url) throw Object.assign(new Error('Hub is not configured'), { code: 'hub_not_configured' });
  const candidate = String(secret || '').trim();
  if (!candidate) throw Object.assign(new Error('Hub secret is not configured'), { code: 'hub_secret_not_configured' });
  const response = await fetchBufferedWithTimeout(fetch, `${config.url.replace(/\/$/, '')}/api/capabilities`, {
    headers: { authorization: `Bearer ${candidate}` }
  }, HUB_REQUEST_TIMEOUT_MS);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || body.message || `Hub request failed (${response.status})`);
    Object.assign(error, {
      code: body.code || (response.status === 401 ? 'unauthorized' : 'hub_request_failed'),
      status: response.status,
      payload: body
    });
    throw error;
  }
  return body;
}

let hubSessionPromise = null;

/** Exchange the owner secret for a revocable desktop device session. */
async function loginHubSession(secret) {
  const config = effectiveHubConfig();
  if (!config.url) throw Object.assign(new Error('Hub is not configured'), { code: 'hub_not_configured' });
  const candidate = String(secret || '').trim();
  if (!candidate) throw Object.assign(new Error('Hub secret is not configured'), { code: 'hub_secret_not_configured' });
  const response = await fetchBufferedWithTimeout(fetch, `${config.url.replace(/\/$/, '')}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      secret: candidate,
      mode: 'token',
      platform: 'desktop',
      deviceName: os.hostname()
    })
  }, HUB_REQUEST_TIMEOUT_MS);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const unsupported = response.status === 404 || response.status === 405 || response.status === 501 || body.error === 'session_auth_unavailable';
    const error = new Error(body.error || body.message || `Hub request failed (${response.status})`);
    Object.assign(error, {
      code: unsupported ? 'session_auth_unsupported' : (body.error || (response.status === 401 ? 'unauthorized' : 'hub_request_failed')),
      status: response.status,
      payload: body
    });
    throw error;
  }
  if (!body.token) {
    const error = new Error('Hub did not return a session token');
    error.code = 'session_token_missing';
    throw error;
  }
  return body;
}

function storeHubCredential({ sessionToken = '', secret = '' } = {}) {
  settings.sessionToken = String(sessionToken || '');
  settings.secret = String(secret || '');
  saveSettings({ throwOnError: true });
  invalidateHubCapabilities();
  if (settings.hubMode === 'client' && (settings.sessionToken || settings.secret)) {
    void refreshHubCapabilities();
  }
  pushSettingsToRenderer();
}

async function revokeHubToken(token) {
  const value = String(token || '').trim();
  const config = effectiveHubConfig();
  if (!value || !config.url) return;
  try {
    await fetchBufferedWithTimeout(fetch, `${config.url.replace(/\/$/, '')}/api/auth/session`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${value}` }
    }, HUB_REQUEST_TIMEOUT_MS);
  } catch (error) {
    console.warn(`[hub-session] could not revoke the replaced session: ${error?.message || error}`);
  }
}

async function connectHub(secret) {
  const candidate = String(secret || '').trim();
  if (!candidate) throw Object.assign(new Error('Hub secret is not configured'), { code: 'hub_secret_not_configured' });
  try {
    const previousToken = settings.sessionToken;
    const session = await loginHubSession(candidate);
    storeHubCredential({ sessionToken: session.token });
    if (previousToken) await revokeHubToken(previousToken);
    return { legacy: false, session: session.session || null };
  } catch (error) {
    if (error.code !== 'session_auth_unsupported') throw error;
    // Mixed-version deployment: the Hub predates device sessions. Keep the
    // owner secret working exactly as it did before the upgrade.
    const capabilities = await validateHubSecret(candidate);
    storeHubCredential({ secret: candidate });
    return { legacy: true, capabilities };
  }
}

async function ensureHubSession() {
  if (settings?.hubMode !== 'client' || settings.sessionToken || !settings.secret) return null;
  if (hubSessionPromise) return hubSessionPromise;
  hubSessionPromise = (async () => {
    try {
      const result = await connectHub(settings.secret);
      return result;
    } catch (error) {
      // A network outage or a revoked credential must not make startup fail:
      // the existing secret path stays available and the sync health surface
      // reports the actual 401 when requests run.
      console.warn(`[hub-session] could not exchange the owner secret: ${error.code || error.message || error}`);
      return null;
    } finally {
      hubSessionPromise = null;
    }
  })();
  return hubSessionPromise;
}

async function logoutHub() {
  const config = effectiveHubConfig();
  if (config.url && config.sessionToken) {
    try {
      await fetchBufferedWithTimeout(fetch, `${config.url.replace(/\/$/, '')}/api/auth/session`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${config.sessionToken}` }
      }, HUB_REQUEST_TIMEOUT_MS);
    } catch (error) {
      console.warn(`[hub-session] logout request failed: ${error?.message || error}`);
    }
  }
  storeHubCredential({});
  return { ok: true };
}

// Serves the shared UI's `/api/*` calls from this device. Local data comes from
// the running collector/runtime; Hub-owned resources are proxied with the
// process-held secret so the renderer never sees a credential.
const transportRequests = createRequestRegistry();
const desktopRouter = createRequestRouter({
  getSettings: () => settingsForRenderer(),
  getStats: async (options) => {
    const stats = await fetchStats(options);
    return options.summary && settings?.hubMode === 'local' ? localProjection.project(stats) : stats;
  },
  getDevice: async (deviceId, requestOptions = {}) => {
    if (settings?.hubMode === 'client') return requestHubRoute(`/api/devices/${encodeURIComponent(deviceId)}`, { signal: requestOptions.signal });
    const revision = requestOptions.query?.get('localRevision');
    const stats = revision ? localProjection.detail(revision) : await fetchStats(requestOptions);
    return { device: stats.devices?.find((device) => device.deviceId === deviceId) };
  },
  getSessions: async (period, requestOptions = {}) => {
    if (settings?.hubMode === 'client') return requestHubRoute(`/api/sessions?period=${encodeURIComponent(period)}`, { signal: requestOptions.signal });
    const revision = requestOptions.query?.get('localRevision');
    const stats = revision ? localProjection.detail(revision) : await fetchStats(requestOptions);
    const sessions = Object.entries(stats.periods?.[period]?.sessions || {}).map(([key, row]) => ({ ...row, key }));
    return { total: sessions.length, shown: sessions.length, sessions };
  },
  getHistory: (options) => getDashboardHistory(options),
  getCustomRange: (rangeInput, requestOptions = {}) => fetchCustomRangeStats(rangeInput, requestOptions),
  getSessionDetail: (args) => fetchSessionDetail(args),
  modelMonitor,
  getModelEvidenceHistory: () => ({ runs: modelEvidenceStore.list() }),
  getCallEvidence: ({ client, sessionId }, signal) => loadCallEvidence({ client, sessionId, home: os.homedir() }, signal),
  getCapabilities: async () => {
    await hubCapabilities.ensureFresh();
    return localCapabilitiesForRenderer();
  },
  getHealth: () => {
    const caps = localCapabilitiesForRenderer();
    return {
      ok: true,
      role: 'desktop',
      secretRequired: false,
      capabilities: caps?.capabilities || {}
    };
  },
  getRates: () => ({
    rates: effectiveRates || resolveEffectiveRates(rateCache?.rates || {}, settings?.currencyRates || {}),
    source: rateCache?.source || null,
    date: rateCache?.date || null,
    fetchedAt: rateCache?.fetchedAt || null
  }),
  hubRequest: (path, options) => requestHubRoute(path, options)
});

function captureWindowGeometry(win) {
  if (!win || win.isDestroyed()) return { bounds: null, physicalBounds: null, maximized: false };
  if (win.winUI) {
    const state = win.winUI.windowState();
    return {
      bounds: state.bounds || readNormalBounds(win),
      physicalBounds: state.physicalBounds || null,
      maximized: Boolean(state.maximized)
    };
  }
  const maximized = Boolean(win.isMaximized?.());
  const bounds = readNormalBounds(win);
  const physicalBounds = process.platform === 'win32' && bounds && typeof bounds.x === 'number'
    ? screen.dipToScreenRect(win, bounds)
    : null;
  return { bounds, physicalBounds, maximized };
}

function rebuildWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  clearHiddenWindowIdleTeardown();
  const geometry = captureWindowGeometry(mainWindow);
  const bounds = geometry.bounds || mainWindow.getBounds();
  const wasFocused = mainWindow.winUI?.visible ?? mainWindow.isFocused();
  const old = mainWindow;
  old.removeAllListeners('close');
  pendingSurfaceTransition ||= { hash: '', scrollTop: 0, startedAt: Date.now() };
  // Build the new window first so total window count never drops to 0
  // (otherwise window-all-closed fires and quits the app on Windows).
  createWindow(bounds, {
    waitForContent: true,
    inactive: !wasFocused,
    maximized: geometry.maximized,
    physicalBounds: geometry.physicalBounds
  });
  const nextWin = mainWindow;
  nextWin.once('show', () => {
    const finishHandoff = () => {
      clearMacosGlass(old);
      if (!old.isDestroyed()) old.destroy();
      if (wasFocused && !nextWin.winUI && !nextWin.isDestroyed()) nextWin.focus();
      const sendReveal = () => {
        if (!nextWin.isDestroyed() && !nextWin.webContents.isDestroyed()) {
          try { nextWin.webContents.send('window:surfaceReveal'); } catch (_) {}
        }
        if (!nextWin.isDestroyed() && nextWin.winUI) {
          nextWin.winUI.setTransition('reveal');
        }
      };
      sendReveal();
    };
    // Let the OS compositor commit the revealed curtain window before tearing
    // down the retiring curtain window underneath, eliminating any swap flash.
    setTimeout(finishHandoff, 32);
  });
}

async function fetchCustomRangeStats(rangeInput, requestOptions = {}) {
    if (settings.hubMode === 'client' && latestHubStats?.capabilities?.usageRange === false) {
      return {
        ok: false,
        error: 'hub-capability-unsupported',
        message: 'The connected Hub does not support custom usage ranges.'
      };
    }
    const { normalizeCustomRange } = require('../shared/customRange');
    const range = normalizeCustomRange(rangeInput || {});
    if (!range.ok) {
      return { ok: false, error: range.error || 'invalid-range', message: range.error || 'invalid-range' };
    }

    const rangeMeta = {
      startDate: range.startDate,
      endDate: range.endDate,
      startHour: range.startHour,
      endHour: range.endHour,
      startMs: range.startMs,
      endMs: range.endMs,
      since: range.since,
      until: range.until,
      isSameDay: range.isSameDay,
      coversFullDays: range.coversFullDays
    };

    const isEmptyCustomRangePeriod = (period) => {
      if (!period || typeof period !== 'object') return true;
      if (Math.round(Number(period.totalTokens) || 0) > 0) return false;
      if (Object.keys(period.clients || {}).some((key) => Number(period.clients[key]) > 0)) return false;
      if (Object.keys(period.models || {}).some((key) => Number(period.models[key]) > 0)) return false;
      return true;
    };

    const activeTodayKey = localTodayKey(new Date(), resolveFleetTimeZone());
    const isCompletedHistoricalWindow = Boolean(
      range.coversFullDays
      && range.endDate
      && range.endDate < activeTodayKey
    );
    const revision = mode === 'local' ? latestStats?.historyRevision : latestHubStats?.historyRevision;
    const cacheKey = isCompletedHistoricalWindow && (mode === 'local' || revision)
      ? JSON.stringify([mode, modeGeneration, settings?.hubUrl, settings?.deviceId, revision,
        range.startDate, range.endDate, rangeInput.from, rangeInput.to])
      : '';
    if (cacheKey && customRangeCache.has(cacheKey)) {
      return customRangeCache.get(cacheKey);
    }
    const rememberCompletedRange = (result) => {
      if (cacheKey && result?.ok && result.period?.coverage?.head !== 'missing' && !isEmptyCustomRangePeriod(result.period)) {
        if (!customRangeCache.has(cacheKey) && customRangeCache.size >= MAX_CUSTOM_RANGE_CACHE) {
          const oldest = customRangeCache.keys().next().value;
          if (oldest !== undefined) customRangeCache.delete(oldest);
        }
        customRangeCache.set(cacheKey, result);
      }
      return result;
    };

    const collectLocalCustomRange = async () => {
      const clients = trackedClientsForDevice();
      const commandTimeoutMs = Number(process.env.TOKEN_MONITOR_COMMAND_TIMEOUT_MS) || 120000;
      const rangeArgs = { clients, range, commandTimeoutMs, homeDir: os.homedir() };
      // Same process as the collector when it is out of process: a range pass
      // is a full tokscale load plus parsing, which must not run on this thread.
      const rangeRunner = collectorRuntimeDeps().createUsageRuntime ? collectorProcess : null;
      const result = rangeRunner
        ? await rangeRunner.run('collectCustomRangeOnce', [rangeArgs], {
          signal: requestOptions.signal,
          timeoutMs: COLLECTOR_SCAN_TIMEOUT_MS
        })
        : await collectCustomRangeOnce({
          ...rangeArgs,
          signal: requestOptions.signal,
          scanTimeoutMs: COLLECTOR_SCAN_TIMEOUT_MS,
          coalesceKey: `collectCustomRangeOnce:${JSON.stringify(rangeArgs)}`
        });
      return { ok: true, ...result };
    };

    // Hub modes prefer /api/usage/range so multi-device totals match mobile/web
    // without spawning a redundant local tokscale scan on every Yesterday/Week click.
    // A successful Hub zero is authoritative. Never cache a local estimate as a fleet total.
    if (mode !== 'local') {
      let hubError;
      try {
        const config = safeEffectiveHubConfig();
        if (!config.ok) {
          const error = new Error('Hub usage-range transport is unavailable');
          error.code = config.error?.code || 'hub_range_transport_unavailable';
          throw error;
        }
        const { url: hubUrl, secret } = config;
        if (!hubUrl) {
          const error = new Error('Hub usage-range is not configured');
          error.code = 'hub_not_configured';
          throw error;
        }
        const params = new URLSearchParams({
          startDate: range.startDate,
          endDate: range.endDate,
          startHour: String(range.startHour),
          endHour: String(range.endHour)
        });
        if (rangeInput.from && rangeInput.to) {
          params.set('from', rangeInput.from);
          params.set('to', rangeInput.to);
        }
        const url = `${hubUrl.replace(/\/$/, '')}/api/usage/range?${params}`;
        const response = await fetchBufferedWithTimeout(fetch, url, {
          headers: secret ? { authorization: `Bearer ${secret}` } : {},
          signal: requestOptions.signal
        }, HUB_REQUEST_TIMEOUT_MS);
        if (!response.ok) {
          const error = new Error('Hub usage-range request failed');
          error.status = response.status;
          error.code = stableSyncFailureCode(error, 'hub_range_failed');
          throw error;
        }
        const body = await response.json();
        updateSyncHealth('rest', { state: 'ok', lastSuccessAt: new Date().toISOString(), failureCode: null, status: null });
        const hubPeriod = await hubRangePeriod(body, rangeMeta,
          () => fetchHubHistory(hubUrl, secret, requestOptions.signal), requestOptions.signal);
        if (!Number.isFinite(body.totalTokens)) throw new Error('Invalid Hub range');
        return rememberCompletedRange({
          ok: true, range: rangeMeta, period: hubPeriod, devices: [],
          source: body.source || 'history_daily', updatedAt: new Date().toISOString()
        });
      } catch (error) {
        if (requestOptions.signal?.aborted) throw requestOptions.signal.reason || error;
        hubError = error;
        updateSyncHealth('rest', {
          state: 'error',
          lastFailureAt: new Date().toISOString(),
          failureCode: stableSyncFailureCode(error, 'hub_range_failed'),
          status: Number.isInteger(Number(error?.status)) ? Number(error.status) : null
        });
      }

      // Only a transport failure can use a provisional device result.
      if (!hubError.status || hubError.status >= 500) {
        try {
          const local = await collectLocalCustomRange();
          if (!isEmptyCustomRangePeriod(local.period)) {
            return { ...local, period: { ...local.period, source: 'local_fallback_after_hub_error' } };
          }
        } catch (error) {
          if (requestOptions.signal?.aborted) throw requestOptions.signal.reason || error;
        }
      }
      return { ok: false, error: hubError.code || 'hub-range-failed', message: hubError.message };
    }

    try {
      return rememberCompletedRange(await collectLocalCustomRange());
    } catch (error) {
      if (requestOptions.signal?.aborted) throw requestOptions.signal.reason || error;
      return {
        ok: false,
        error: error?.code || 'collect-failed',
        message: error?.message || String(error)
      };
    }
}

// Sleep leaves the collection timer late and the Hub stream half-open. The stream
// has an idle watchdog, but resume is the moment to stop waiting for it; a short
// delay gives the network stack back before the mode is re-established.
const RESUME_RECONNECT_DELAY_MS = 2000;
let resumeReconnectTimer = null;
function handleSystemResume() {
  clearTimeout(resumeReconnectTimer);
  resumeReconnectTimer = setTimeout(() => { startMode(); }, RESUME_RECONNECT_DELAY_MS);
}

// Shared by the renderer's app-info request and the diagnostics bundle, so the two
// can never disagree about what this machine is.
function appDiagnosticsInfo() {
  return {
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    isPackaged: app.isPackaged,
    userData: app.getPath('userData'),
    sharedDataDir: sharedDataDir(),
    loginItemSupported: loginItemEnabledHere(),
    loginItemOpenAtLogin: currentLoginItemState(),
    effectiveWindowSurface: effectiveWindowSurface(settings),
    windowSurfaces: appearance().options,
    windowSurfaceLabels: appearance().labels,
    nativeOverlays: macosNativeOverlaysAllowed(),
    resolvedTheme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light',
    macosGen: macosLiquidGlassGeneration({ platform: process.platform, osRelease: os.release() })
  };
}

// The tooltip is the only always-visible tray surface, so it carries the two facts
// that matter without a window: that collection is paused, and what today cost.
// The prefix is the localized display name (zh users see 计然, not the romanization).
function trayTooltipText() {
  const brand = nativeShellText('brand.name');
  if (settings?.collectionPaused === true) return `${brand} · ${nativeShellText('trayMenu.paused')}`;
  const tokens = Number((localDevice || lastCollectedDevice)?.today?.totalTokens || 0);
  return tokens > 0
    ? `${brand} · ${nativeShellText('trayMenu.tooltipToday', { tokens: formatCompactTokens(tokens) })}`
    : brand;
}

// One function so the tray, the settings switch and any later menu entry all take
// the same path: persist, rebuild the runtime, tell the renderer, refresh the tray.
function setCollectionPaused(paused) {
  const next = paused === true;
  if (!settings || settings.collectionPaused === next) return;
  settings.collectionPaused = next;
  saveSettings();
  void startMode();
  pushSettingsToRenderer();
  refreshApplicationTrayMenu();
}

// The native shell (menu bar, tray, dialogs) resolves `auto` from the OS locale,
// which a renderer reads off `navigator` but this process has to ask Electron for.
function nativeShellText(key, params) {
  return translate(resolveLocale(settings?.language || 'auto', [app.getLocale()]), key, params);
}

// A normal application has a menu bar. It also gives the shared UI a
// keyboard-reachable entry point to Settings and each view. Rebuilt when the
// language changes: the menu is native, so a renderer re-render cannot relabel it.
function buildApplicationMenu() {
  // The About panel is native on Windows/Linux and reads app.name by default;
  // show the localized display name there, same as the menu/tray. macOS builds
  // its panel from the localized CFBundleName in InfoPlist.strings.
  if (process.platform !== 'darwin') {
    try {
      app.setAboutPanelOptions({ applicationName: nativeShellText('brand.name'), applicationVersion: appVersion() });
    } catch (_) { /* older Electron without the API keeps app.name */ }
  }
  createAppMenu({
    liquidGlass: effectiveWindowSurface() === MACOS_GLASS_LIQUID,
    sidebarExpanded: sidebarExpanded.get(mainWindow),
    chinese: resolveLocale(settings?.language || 'auto', [app.getLocale()]).startsWith('zh'),
    fullScreen: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()),
    menuState: mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() ? dataMenus.get(mainWindow) : null,
    getWindow: () => mainWindow,
    openView: openSharedUiView,
    checkForUpdates: () => {
      openSharedUiView('settings');
      void runAppUpdateCheck({ force: true });
    },
    openUserData: () => { void shell.openPath(app.getPath('userData')); },
    translate: nativeShellText,
    appVersion: appVersion()
  });
}

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) app.dock.setIcon(DOCK_ICON_PATH);
  ensureSettingsLoaded();
  startPerfProbe({
    app,
    filePath: path.join(app.getPath('userData'), 'perf.log'),
    extra: () => {
      const usage = deviceRuntimeHandle?.getDiagnostics?.()?.usage || null;
      return usage ? { mode, lastTickDurationMs: usage.lastTickDurationMs, lastTickScope: usage.lastTickScope } : { mode };
    }
  });
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [CSP_HEADER]
      }
    });
  });
  try {
    const trayHandle = createApplicationTray({
      iconPath: APP_ICON_PATH,
      templateIconPath: TRAY_ICON_PATH,
      getWindow: () => mainWindow,
      onShowWindow: focusExistingWindow,
      onOpenSettings: () => openSharedUiView('settings'),
      onOpenView: openSharedUiView,
      onQuit: () => app.quit(),
      isCollectionPaused: () => settings?.collectionPaused === true,
      onToggleCollectionPaused: () => setCollectionPaused(!(settings?.collectionPaused === true)),
      tooltip: trayTooltipText,
      translate: nativeShellText
    });
    applicationTray = trayHandle.tray;
    refreshApplicationTrayMenu = trayHandle.refreshMenu;
  } catch (error) {
    // A missing desktop shell (for example, a Linux session without a tray
    // host) must not prevent the collector window from starting. In that rare
    // case close behaves like a normal quit because there is no safe recovery
    // surface to leave the user with.
    console.log(`[tray] unavailable: ${error?.message || error}`);
  }
  const startParkedInTray = hiddenLaunchRequested()
    && settings.startHidden !== false
    && Boolean(applicationTray && !applicationTray.isDestroyed?.());
  if (startParkedInTray) {
    initialWindowCreated = true;
    idleWindowParkedInTray = true;
    resolveNativeSurface(settings);
  } else {
    createWindow();
  }
  syncLoginItemSettingFromOs();
  cleanupStaleStaging().catch((error) => console.log(`[tokscale] staging cleanup failed: ${error.message}`));
  buildApplicationMenu();
  powerMonitor.on('resume', handleSystemResume);
  rateCache = readRateCache();
  applyEffectiveRates();                 // use cache/defaults immediately, avoid first-paint gap
  refreshExchangeRates();                // non-blocking: only fetches when stale
  rateRefreshTimer = setInterval(() => { refreshExchangeRates(); }, 6 * 60 * 60 * 1000);
  ipcMain.handle('settings:get', () => settingsForRenderer());
  ipcMain.handle('pricing:lookup', async (_event, modelId) => {
    try {
      return { ok: true, result: await lookupModelPricing(modelId) };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });
  ipcMain.handle('settings:update', (_event, patch) => {
    const previousSettingsState = settings;
    const previousRuntimeSettings = JSON.parse(JSON.stringify(settings));
    const previousEffectiveSurface = effectiveWindowSurface(settings);
    const previousStartAtLogin = settings.startAtLogin;
    const requestedUpdateChannel = normalizeUpdateChannel(patch.updateChannel ?? settings.updateChannel);
    const updateChannelChanged = requestedUpdateChannel !== normalizeUpdateChannel(previousSettingsState?.updateChannel);
    const normalizedCurrency = patch.currency !== undefined ? normalizeCurrency(patch.currency, settings.currency) : normalizeCurrency(settings.currency);
    // A renderer (or an old preload) must not resurrect a key the app has
    // retired: the same list readSettings drops on load is dropped on write.
    const normalizedPatch = {
      ...withoutRetiredKeys(withoutInternalOnlyKeys(stripLegacyLocalLimitSettings(patch))),
      currency: normalizedCurrency
    };
    if (patch.hubUrl !== undefined) normalizedPatch.hubUrl = normalizeHubUrl(patch.hubUrl);
    // A device session is bound to the Hub that issued it. Changing the address
    // must not send the old token to a different server; the next sign-in issues
    // a new session there.
    if (normalizedPatch.hubUrl !== undefined
      && String(normalizedPatch.hubUrl || '') !== String(previousSettingsState?.hubUrl || '')) {
      normalizedPatch.sessionToken = '';
    }
    delete normalizedPatch.hubAdminSecret;
    if (patch.allowInsecureHubHttp !== undefined) {
      normalizedPatch.allowInsecureHubHttp = parseBoolean(patch.allowInsecureHubHttp, false);
    }
    const requestedHubMode = patch.hubMode !== undefined ? normalizeHubMode(patch.hubMode, settings.hubMode) : settings.hubMode;
    const requestedHubUrl = normalizedPatch.hubUrl !== undefined ? normalizedPatch.hubUrl : settings.hubUrl;
    const allowInsecureHubHttp = normalizedPatch.allowInsecureHubHttp !== undefined
      ? normalizedPatch.allowInsecureHubHttp
      : settings.allowInsecureHubHttp;
    if (requestedHubMode === 'client' && requestedHubUrl) {
      requireSafeHubTransport(requestedHubUrl, { allowInsecureHttp: allowInsecureHubHttp === true });
    }
    delete normalizedPatch.hubHostPort;
    delete normalizedPatch.hubHostSecret;
    delete normalizedPatch.hubHostAdminSecret;
    delete normalizedPatch.hubAccountCredentialKey;
    if (patch.heatmapMetric !== undefined) normalizedPatch.heatmapMetric = normalizeHeatmapMetric(patch.heatmapMetric, settings.heatmapMetric);
    if (patch.homeActiveDaysWindow !== undefined) normalizedPatch.homeActiveDaysWindow = normalizeHomeActiveDaysWindow(patch.homeActiveDaysWindow, settings.homeActiveDaysWindow);
    settings = {
      ...settings,
      ...normalizedPatch,
      hubMode: patch.hubMode !== undefined ? normalizeHubMode(patch.hubMode, settings.hubMode) : settings.hubMode,
      deviceId: normalizeDeviceIdValue(patch.deviceId !== undefined ? patch.deviceId : settings.deviceId, ''),
      theme: normalizeThemeChoice(patch.theme !== undefined ? patch.theme : settings.theme),
      windowSurface: appearance().resolve(patch.windowSurface ?? settings.windowSurface),
      collectionPaused: parseBoolean(patch.collectionPaused ?? settings.collectionPaused, false),
      closeToTray: parseBoolean(patch.closeToTray ?? settings.closeToTray, true),
      startHidden: parseBoolean(patch.startHidden ?? settings.startHidden, true),
      reduceMotion: motionPreferenceApi.normalize(patch.reduceMotion ?? settings.reduceMotion),
      homeLimitAccountCount: normalizeHomeLimitAccountCount(patch.homeLimitAccountCount ?? settings.homeLimitAccountCount),
      zoomFactor: clampZoom(patch.zoomFactor ?? settings.zoomFactor),
      currency: normalizedCurrency,
      currencyRates: patch.currencyRates !== undefined ? normalizeCurrencyOverrides(patch.currencyRates) : normalizeCurrencyOverrides(settings.currencyRates),
      language: patch.language !== undefined ? normalizeLanguageSetting(patch.language, settings.language) : normalizeLanguageSetting(settings.language),
      startAtLogin: loginItemEnabledHere() ? parseBoolean(patch.startAtLogin ?? settings.startAtLogin, false) : false,
      updateChannel: requestedUpdateChannel
    };
    // A failed Mica helper is retryable from the settings row. Clear the
    // process-local failure before resolving the new effective surface so a
    // retry can rebuild into native Mica without changing the saved choice.
    if (patch.windowSurface === 'mica' && winUIFailed && fs.existsSync(workspacePath(app))) {
      winUIFailed = false;
    }
    delete settings.edgeDrawerEnabled;
    if (updateChannelChanged) resetAppUpdateChannelCache();
    try {
      saveSettings({ throwOnError: true });
    } catch (error) {
      settings = previousSettingsState;
      throw error;
    }
    if (patch.hubUrl !== undefined || patch.hubMode !== undefined
      || patch.allowInsecureHubHttp !== undefined
      || normalizedPatch.sessionToken !== undefined || normalizedPatch.secret !== undefined) {
      // Connection identity changed: the authorized capability projection must
      // be discarded and re-fetched (client mode) or cleared (local mode).
      invalidateHubCapabilities();
      if (settings.hubMode === 'client') void refreshHubCapabilities();
    }
    if (settings.startAtLogin !== previousStartAtLogin) {
      // Trust the request over the read-back: an OS layer that cannot confirm
      // the entry (a moved AppImage mount, a registry hiccup) must not bounce
      // the switch back while it is still showing the requested state. The
      // startup-time sync re-converges the stored value with reality.
      const applied = applyLoginItem(settings.startAtLogin);
      if (applied !== settings.startAtLogin) {
        console.warn(`[settings] login-item read-back mismatch: requested ${settings.startAtLogin}, OS reports ${applied}`);
      }
      saveSettings({ throwOnError: true });
    } else if (previousRuntimeSettings.startHidden !== settings.startHidden && settings.startAtLogin) {
      // The hidden-launch flag is part of what gets registered at login, so
      // changing it has to rewrite the entry even though "start at login" itself
      // did not change.
      applyLoginItem(true);
    }
    if (patch.zoomFactor !== undefined) applyZoomFactor();
    applyWindowSettings();
    // A surface owns its native controls and renderer layout for the entire
    // window lifetime. Rebuild once to detach them, even between Mac materials.
    if (previousEffectiveSurface !== effectiveWindowSurface(settings)) {
      rebuildWindow();
    } else {
      applyNativeTheme(mainWindow, settings);
      applyNativeMaterial();
    }
    const runtimeChange = classifySettingsChange(previousRuntimeSettings, settings);
    // Pause is not a structural change (same mode, same config) but it does decide
    // whether the collectors run, so it needs its own restart.
    if (previousRuntimeSettings.collectionPaused !== settings.collectionPaused) {
      startMode();
    } else if (runtimeChange.modeStructural) {
      startMode();
    }
    if (patch.currency !== undefined || patch.currencyRates !== undefined) {
      applyEffectiveRates();               // sync: settingsForRenderer() below sees fresh effective map
      refreshExchangeRates();              // async: fetch if stale, then re-push
    }
    refreshApplicationTrayMenu();
    if (previousSettingsState?.language !== settings?.language ||
      (process.platform === 'darwin' && previousEffectiveSurface !== effectiveWindowSurface())) buildApplicationMenu();
    if (updateChannelChanged) {
      applyAppUpdateChannel();
      sendAppUpdatePush();
      rerunAppUpdateCheck();
    }
    pushSettingsToRenderer();
    return settingsForRenderer();
  });
  ipcMain.handle('appearance:preview', (_event, patch) => {
    const candidate = { ...settings, ...patch };
    if (process.platform !== 'darwin' || nativeBlurEnabled(settings) === nativeBlurEnabled(candidate)) {
      applyNativeMaterial(candidate);
    }
    if (patch && patch.zoomFactor !== undefined && mainWindow && !mainWindow.isDestroyed()) {
      applyZoomFactor(mainWindow, patch.zoomFactor);
    }
    return true;
  });
  ipcMain.on('window:viewState', (_event, patch) => {
    updateRendererViewState(patch);
  });
  ipcMain.handle('window:prepareSurfaceTransition', async (event, state) => {
    const win = mainWindow;
    if (!win || win.isDestroyed() || event.sender !== win.webContents
      || event.senderFrame !== win.webContents.mainFrame) return { ok: false };
    const hash = typeof state?.hash === 'string' ? state.hash.slice(0, 1024) : '';
    const scrollTop = Math.max(0, Math.min(1_000_000, Math.round(Number(state?.scrollTop) || 0)));
    pendingSurfaceTransition = {
      hash,
      scrollTop,
      focusSurface: state?.focusSurface === true,
      startedAt: Date.now(),
      retiringWebContentsId: win.webContents.id
    };
    if (win.winUI) {
      const view = await win.winUI.setTransition('leaving');
      if (view && pendingSurfaceTransition?.retiringWebContentsId === event.sender.id) {
        if (Number.isFinite(view.scrollTop)) pendingSurfaceTransition.scrollTop = view.scrollTop;
        if (view.focusSurface === true) pendingSurfaceTransition.focusSurface = true;
      }
    }
    if (process.platform === 'darwin' && appearance().profile(settings.windowSurface).nativeToolbar) {
      // Detach floating AppKit toolbar controls before the curtain covers the
      // retiring window so native glass views do not linger over the transition.
      clearWorkspaceControls(win);
      try { syncMacosToolbar(win, {}, () => {}, () => {}); } catch (_) {}
    }
    return { ok: true };
  });
  ipcMain.on('window:cancelSurfaceTransition', (event) => {
    if (mainWindow && !mainWindow.isDestroyed() && event.sender !== mainWindow.webContents) return;
    pendingSurfaceTransition = null;
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.winUI) {
      mainWindow.winUI.setTransition('cancel');
    }
  });
  ipcMain.handle('window:range', (event, request) => {
    const win = mainWindow;
    if (process.platform !== 'darwin' || !macosNativeOverlaysAllowed() || !win || win.isDestroyed() || event.sender !== win.webContents
      || event.senderFrame !== win.webContents.mainFrame || (request && request.anchorLost !== true && !win.isFocused())) return null;
    const payload = macosEditorRequest(win, request);
    return loadMacosGlassApi()?.showRange?.(win, payload) ?? null;
  });
  ipcMain.handle('window:filter', (event, request) => {
    const win = mainWindow;
    if (process.platform !== 'darwin' || !macosNativeOverlaysAllowed() || !win || win.isDestroyed() || event.sender !== win.webContents
      || event.senderFrame !== win.webContents.mainFrame || (request && request.update !== true && request.anchorLost !== true && !win.isFocused())) return null;
    // An existing filter may be edited while its calendar owns keyboard focus.
    // The popover host only accepts updates for the live filter session ID.
    const payload = macosEditorRequest(win, request);
    return loadMacosGlassApi()?.showFilter?.(win, payload, (id, field, index) => {
      if (!win.isDestroyed()) win.webContents.send('window:filterSelection', id, field, index);
    }) ?? null;
  });
  ipcMain.handle('window:popup', (event, request) => {
    const win = mainWindow;
    if (!win || win.isDestroyed() || event.sender !== win.webContents
      || event.senderFrame !== win.webContents.mainFrame || !win.isFocused()) return null;
    if (process.platform === 'darwin') {
      if (!macosNativeOverlaysAllowed()) return null;
      return showCommandMenu(require('electron').Menu, win, request, macosControlZoom(win));
    }
    return null;
  });
  ipcMain.handle('account-alert:notify', (event, alert) => {
    const win = mainWindow;
    if (!win || win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame
      || settings?.hubMode !== 'client' || !hubCapabilities.disclaimerVersion()) return false;
    if (!alert || Object.keys(alert).length !== 4) return false;
    return accountNotifier.show(alert);
  });
  ipcMain.on('winui:frame', (event, frame) => {
    const win = mainWindow;
    if (win?.winUI && !win.isDestroyed() && event.sender === win.webContents
        && event.senderFrame === win.webContents.mainFrame) win.winUI.publish(frame);
  });
  ipcMain.handle('window:glassToolbar', (event, layouts) => handleGlassToolbar(event, layouts));
  ipcMain.on('window:overview', (event, request) => {
    const win = mainWindow;
    if (process.platform !== 'darwin' || !win || win.isDestroyed() || event.sender !== win.webContents
      || event.senderFrame !== win.webContents.mainFrame || !appearance().profile(settings.windowSurface).nativeToolbar) {
      event.returnValue = false;
      return;
    }
    if (pendingSurfaceTransition?.retiringWebContentsId === event.sender.id) request = null;
    event.returnValue = syncMacosOverview(win, request, macosControlZoom(win),
      (revision, index) => win.webContents.send('window:overviewAction', revision, index));
  });
  ipcMain.on('window:workspaceControls', (event, request) => {
    const win = mainWindow;
    if (process.platform !== 'darwin' || !win || win.isDestroyed() || event.sender !== win.webContents
      || event.senderFrame !== win.webContents.mainFrame || !appearance().profile(settings.windowSurface).nativeToolbar) {
      event.returnValue = false;
      return;
    }
    if (pendingSurfaceTransition?.retiringWebContentsId === event.sender.id) request = null;
    event.returnValue = syncWorkspaceControls(win, request, macosControlZoom(win),
      (id, type, value) => win.webContents.send('window:workspaceControlsAction', id, type, value));
  });
  ipcMain.on('window:dataMenu', (event, input) => {
    const win = mainWindow;
    if (process.platform !== 'darwin' || !win || win.isDestroyed() || event.sender !== win.webContents
      || event.senderFrame !== win.webContents.mainFrame || !appearance().profile(settings.windowSurface).nativeToolbar
      || pendingSurfaceTransition?.retiringWebContentsId === event.sender.id) return;
    const state = menuState(input);
    if (!state) return;
    dataMenus.set(win, state);
    if (win.isVisible()) buildApplicationMenu();
  });
  ipcMain.on('window:glassToolbarSync', (event, layouts) => {
    event.returnValue = handleGlassToolbar(event, layouts);
  });
  function handleGlassToolbar(event, layouts) {
    const win = mainWindow;
    if (process.platform !== 'darwin' || !win || win.isDestroyed() || event.sender !== win.webContents
      || event.senderFrame !== win.webContents.mainFrame || !appearance().profile(settings.windowSurface).nativeToolbar) return [];
    if (pendingSurfaceTransition?.retiringWebContentsId === event.sender.id) return [];
    return syncMacosToolbar(win, layouts, (slot, value) => {
      if (!win.isDestroyed()) win.webContents.send('window:toolbarAction', slot, value);
    }, open => {
      if (!win.isDestroyed()) win.webContents.send('window:deviceMenuTracking', open);
    }, { nativeZoom: macosControlZoom(win) });
  }
  ipcMain.handle('window:liquidGlassSidebar', (event, sidebar, expanded) => {
    const win = mainWindow;
    if (process.platform !== 'darwin' || !win || win.isDestroyed() || event.sender !== win.webContents
      || event.senderFrame !== win.webContents.mainFrame || !appearance().profile(settings.windowSurface).nativeToolbar) return false;
    // A null backdrop can mean reduced transparency or a compact drawer.
    // Use the actual navigation state for the View menu in all three cases.
    if (typeof expanded === 'boolean' && sidebarExpanded.get(win) !== expanded) {
      sidebarExpanded.set(win, expanded);
      // Electron snapshots item labels into NSMenu when installing the menu.
      // Rebuild only on actual changes, never on scroll or geometry reports.
      buildApplicationMenu();
    }
    if (sidebar === null) {
      const detached = attachedLiquidGlassWindows.delete(win);
      clearMacosGlass(win, { keepMinimizeBacking: true, keepToolbar: true });
      // AppKit resets traffic lights to its default inset when the split
      // sidebar leaves the view hierarchy, even if Electron reports the old inset.
      if (detached) restoreGlassWindowButtons(win);
      return false;
    }
    const hadGlass = attachedLiquidGlassWindows.has(win);
    const generation = macosLiquidGlassGeneration({ platform: process.platform, osRelease: os.release() });
    const attached = applyMacosGlass(win, MACOS_GLASS_LIQUID, {
      sidebar,
      zoomFactor: macosControlZoom(win),
      generation
    });
    if (!attached) {
      attachedLiquidGlassWindows.delete(win);
      clearMacosGlass(win, { keepMinimizeBacking: true, keepToolbar: true });
    } else if (!hadGlass) {
      attachedLiquidGlassWindows.add(win);
      try { win.setBackgroundColor('#00000000'); } catch (_) {}
      if (win.isVisible()) {
        refreshMacosGlass(win);
        if (!win.webContents.isDestroyed()) {
          win.webContents.send('window:systemAppearance', systemAppearance(win));
        }
      }
    }
    return { sidebar: attached, mode: attached ? macosGlassBackdropMode(win) : null };
  });
  ipcMain.handle('stats:getCustomRange', (_event, rangeInput) => fetchCustomRangeStats(rangeInput));

  ipcMain.handle('session:getDetail', (_event, args) => fetchSessionDetail(args));
  ipcMain.handle('sync:recover', () => recoverNow());
  ipcMain.handle('sync:health', () => syncHealthSnapshot());
  ipcMain.handle('desktop:snapshot-meta', () => desktopSnapshotMeta());
  ipcMain.handle('stream:status', () => ({ connected: streamConnected, mode, health: syncHealthSnapshot(), ...(streamFailure || {}) }));
  ipcMain.handle('app:getInfo', (event) => {
    const info = appDiagnosticsInfo();
    const win = nativeBlurEnabled() && BrowserWindow.fromWebContents(event.sender);
    return win ? { ...info, systemAppearance: systemAppearance(win) } : info;
  });
  ipcMain.handle('clipboard:write', (_event, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });
  ipcMain.handle('app:openExternal', (_event, url) => {
    if (!isAllowedExternalUrl(url)) return { ok: false, error: 'url not in allowlist' };
    return shell.openExternal(url)
      .then(() => ({ ok: true }))
      .catch((error) => ({ ok: false, error: error.message }));
  });

  // --- Shared-UI transport surface -----------------------------------------
  // The shared UI never touches the Hub directly: this process owns the secret
  // and the transport policy, and the same view code runs against local data or
  // a remote Hub without knowing which. Errors are flattened to a plain object
  // because Error instances do not survive structured clone intact.
  ipcMain.on('transport:request:cancel', (event, requestId) => {
    transportRequests.cancel(requestId, event.sender.id);
  });
  ipcMain.handle('transport:request', async (event, path, options = {}) => {
    let registration = null;
    let onDestroyed = null;
    try {
      registration = transportRequests.begin(options.requestId, event.sender.id);
      onDestroyed = () => registration.cancel();
      event.sender.once('destroyed', onDestroyed);
      const requestPath = String(path || '');
      const method = String(options.method || 'GET').toUpperCase();
      // Direct IPC may not reach the Hub-owned Model Fingerprint namespace in
      // local mode, and paid/state-changing mutations are JSON bodies only.
      if (/^\/api\/model-fingerprints(?:\/|\?|$)/.test(requestPath)) {
        if (settings?.hubMode !== 'client') {
          throw Object.assign(new Error('Hub client mode required'), { code: 'not_supported' });
        }
        if (!['GET', 'HEAD'].includes(method) && options.body !== undefined
          && (options.body === null || typeof options.body !== 'object' || Array.isArray(options.body))) {
          throw Object.assign(new Error('JSON body required'), { code: 'invalid_body' });
        }
      }
      const data = await desktopRouter.route(path, { ...options, signal: registration.signal });
      return { ok: true, data };
    } catch (error) {
      return {
        ok: false,
        error: {
          message: error?.message || String(error),
          name: error?.name || 'Error',
          code: error?.code || null,
          status: Number.isInteger(Number(error?.status)) ? Number(error.status) : null,
          retryAfterSeconds: error?.retryAfterSeconds ?? null,
          payload: error?.payload ?? null
        }
      };
    } finally {
      if (onDestroyed) event.sender.removeListener('destroyed', onDestroyed);
      registration?.finish();
    }
  });
  ipcMain.handle('hub:validate-secret', async (_event, secret) => {
    try {
      return { ok: true, data: await validateHubSecret(secret) };
    } catch (error) {
      return {
        ok: false,
        error: {
          message: error?.message || String(error),
          code: error?.code || null,
          status: Number.isInteger(Number(error?.status)) ? Number(error.status) : null,
          payload: error?.payload ?? null
        }
      };
    }
  });
  ipcMain.handle('hub:connect', async (_event, secret) => {
    try {
      return { ok: true, data: await connectHub(secret) };
    } catch (error) {
      return {
        ok: false,
        error: {
          message: error?.message || String(error),
          code: error?.code || null,
          status: Number.isInteger(Number(error?.status)) ? Number(error.status) : null,
          payload: error?.payload ?? null
        }
      };
    }
  });
  ipcMain.handle('hub:logout', async () => {
    try {
      return { ok: true, data: await logoutHub() };
    } catch (error) {
      return { ok: false, error: { message: error?.message || String(error), code: error?.code || null } };
    }
  });
  ipcMain.handle('transport:flag:read', (_event, key) => {
    if (!isUiFlagKey(key)) return null;
    const value = settings?.[String(key)];
    return value === undefined ? null : value;
  });
  ipcMain.handle('transport:flag:write', (_event, key, value) => {
    // Flags are UI scratch state. Requiring the namespace keeps a future flag from
    // landing on a real setting key by accident — the generic settings write is
    // where validated preferences belong.
    if (!isUiFlagKey(key)) return false;
    settings[String(key)] = value;
    saveSettings();
    return true;
  });
  ipcMain.handle('ui:confirm', async (event, message, options = {}) => {
    const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
    const { response } = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
      type: options.danger ? 'warning' : 'question',
      buttons: [options.confirmLabel || 'OK', options.cancelLabel || 'Cancel'],
      defaultId: options.danger ? 1 : 0,
      cancelId: 1,
      message: String(message || '')
    });
    return response === 0;
  });
  ipcMain.handle('ui:prompt', async (event, message, defaultValue = '') => {
    // Electron has no native text prompt; a modal message box cannot collect
    // input. The renderer keeps a small inline form for this one case, so the
    // main process reports "unsupported" and the shared UI falls back to it.
    return { unsupported: true, message: String(message || ''), value: String(defaultValue || '') };
  });
  ipcMain.handle('hubAccounts:list', () => requestHubAccount('/api/accounts'));
  ipcMain.handle('hubAccounts:add', (_event, request = {}) => requestHubAccount('/api/accounts', {
    method: 'POST',
    body: {
      provider: request.provider,
      name: request.name,
      label: request.label,
      credential: parseHubAccountCredential(request)
    }
  }));
  ipcMain.handle('hubAccounts:update', (_event, id, patch = {}) => {
    const body = {
      name: patch.name,
      label: patch.label,
      enabled: patch.enabled
    };
    if (patch.credential !== undefined || patch.credentialText !== undefined) {
      body.credential = parseHubAccountCredential(patch);
    }
    return requestHubAccount(`/api/accounts/${encodeURIComponent(String(id || '').trim())}`, {
      method: 'PATCH',
      body
    });
  });
  ipcMain.handle('hubAccounts:remove', (_event, id) => requestHubAccount(`/api/accounts/${encodeURIComponent(String(id || '').trim())}`, {
    method: 'DELETE'
  }));
  ipcMain.handle('hubAccounts:refresh', (_event, id) => requestHubAccount(`/api/accounts/${encodeURIComponent(String(id || '').trim())}/refresh`, {
    method: 'POST'
  }));
  ipcMain.handle('appUpdate:getState', () => deriveAppUpdateState());
  ipcMain.handle('appUpdate:checkNow', () => runAppUpdateCheck({ force: true }));
  ipcMain.handle('appUpdate:download', () => downloadAndPrepareAppUpdate());
  ipcMain.handle('appUpdate:install', () => installDownloadedAppUpdate());
  ipcMain.handle('appUpdate:dismiss', (_event, version) => dismissAppUpdateVersion(version));
  ipcMain.on('window:minimize', () => {
    mainWindow?.minimize();
  });
  ipcMain.on('window:close', () => {
    mainWindow?.close();
  });
  ipcMain.handle('history:get', () => getDashboardHistory());
  // Register the renderer/state surface before starting any collector. A fast
  // local tick or REST bootstrap must never race the initial IPC handlers.
  powerMonitor?.on?.('unlock-screen', () => {
    if (settings?.hubMode === 'client') {
      void recoverNow({ forceStream: true }).catch((error) => console.log(`[sync] unlock recovery failed: ${error.message}`));
    }
  });
  nativeTheme?.on?.('updated', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const stateKey = nativeThemeStateKey();
    const resolvedTheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    const resolvedChanged = resolvedTheme !== lastPublishedResolvedTheme;
    // Windows material windows already refresh through observeWindowsSurface.
    if (!windowsSurfaceObservers.has(mainWindow)) {
      if (stateKey !== lastAppliedNativeThemeKey || process.platform === 'darwin') {
        applyNativeTheme(mainWindow, settings);
        applyNativeMaterialToWindow(mainWindow, settings);
      }
      if (appearance().material(settings.windowSurface).enabled && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('window:systemAppearance', systemAppearance(mainWindow));
      }
    }
    if (resolvedChanged) {
      pushSettingsToRenderer();
    }
  });
  startMode();
  app.on('activate', () => {
    focusExistingWindow();
  });
  maybeRunBackgroundUpdateCheck();
  startAppUpdateBackgroundChecks();
});

app.on('second-instance', focusExistingWindow);
app.on('window-all-closed', () => {
  if (idleWindowParkedInTray && !quitRequested && applicationTray && !applicationTray.isDestroyed?.()) return;
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', () => {
  modelMonitor.start(false);
  quitRequested = true;
  flushDesktopSnapshotCache();
  // Deliver a queued push before tearing down so the final numbers reach the
  // renderer instead of being dropped with the timer.
  flushPendingPush();
  clearHiddenWindowIdleTeardown();
  if (rateRefreshTimer) clearInterval(rateRefreshTimer);
  if (appUpdateBackgroundTimer) clearInterval(appUpdateBackgroundTimer);
  stopSyncNetworkMonitor();
  // During a native update the updater owns the restart. Calling app.exit here
  // can pre-empt its hand-off; the watchdog releases this flag if the hand-off
  // never arrives so a later normal quit still works.
  if (skipForcedQuit) return;
  performQuit();
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, requestAppQuit);
}
