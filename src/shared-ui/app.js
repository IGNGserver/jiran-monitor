import { monitorActions } from './core/monitorActions.js';
import { buildTrace, localEvidence } from './core/modelTrace.js';
import { bindModelEvidence } from './core/modelEvidenceActions.js';
import { presentation, bindWorkspaceActions, renderPage, publishControl } from './core/presentation.js';
import { createWorkspaceActions, rowCommand } from './core/workspaceActions.js';
import { setupBrowserPwa } from './core/browserPwa.js';
let browserPwaControls = null;
import {
  finishFluentRender,
  setupFluentInteractions,
  syncFluentMotion,
  animateNavigation,
  animateDataUpdate,
  setFluentDropdownValue,
  setFluentRadioGroupValue
} from './core/fluent.js';
import {
  isThemeTransitioning,
  resolveEffectiveTheme,
  runThemeTransition,
  withFrozenThemeTransitions
} from './core/themeTransition.js';
import {
  capabilities,
  clearSecret,
  confirmAction,
  copyText,
  currentSession,
  fetchHealth,
  fetchJson,
  getTransport,
  isCapable,
  listSessions,
  loadPrefs,
  loadSecret,
  login,
  logout,
  logoutAll,
  openExternal,
  openStatsStream,
  promptAction,
  readFlag,
  readRoute,
  revokeSession,
  savePrefs,
  saveSecret,
  secretIsRemembered,
  testSecret,
  writeFlag,
  writeRoute
} from './transport/index.js';
import { applyI18n, resolveLocale, t } from './core/i18n.js';
import { markLoadingStage } from './core/loadingPerformance.js';
import { createDetailCache, detailRequest, withStatsDetail } from './core/stagedStats.js';
import { filterPeriodByAnalysis, toCsv } from './core/analysis.js';
import { modelRowsForExport } from './views/models.js';
import {
  isPresetRangePeriod,
  coerceRangeInstants,
  localDayKey,
  presetRangeWindow,
  presetRangeWindowMatches,
  resolveScopePeriod
} from './core/dateRanges.js';
import { configureViewContext, VIEW_HELPER_NAMES } from './core/viewContext.js';
import {
  primarySyncHealthFailure,
  syncHealthFailureLabel,
  syncHealthStateLabel
} from './core/syncHealth.js';
import { renderLimits } from './views/limits.js';
import { renderHome } from './views/home.js';
import { renderUsage, renderTokenMix } from './views/usage.js';
import { rangeStatus } from './views/sections.js';
import { renderDevices } from './views/devices.js';
import {
  appUpdateInstallErrorText,
  appUpdateToastText,
  readDesktopSettingsPatch
} from './views/settingsDesktop.js';
import { managementSections, normalizeManagementSection, renderSettingsPage } from './views/settings.js';
import { submitTransfer } from './views/transfer.js';
import {
  renderTrends,
  renderCompletenessNotice,
  renderHistoryScopeNotice
} from './views/trends.js';
import {
  configureRates,
  formatCompact,
  formatCost,
  formatNumber,
  toDatetimeLocalValue
} from './core/format.js';
import {
  clientIconPath,
  clampHomeLimitAccountCount,
  customPeriodFromRangePayload,
  ALL_DEVICES_OPTION_VALUE,
  ALL_PROVIDERS_OPTION_VALUE,
  deviceIdFromOptionValue,
  deviceOptionValue,
  isBrowserLoginProvider,
  toolRows
} from './core/data.js';

const UI_ICON_PATHS = Object.freeze({
  home: '<path d="M3.5 10.5 12 3l8.5 7.5v8a1 1 0 0 1-1 1h-5v-5h-5v5h-5a1 1 0 0 1-1-1z"/><path d="M8 20.5h8"/>',
  tool: '<path d="m14.7 6.3 3-3a4 4 0 0 0 1.1 4.9l-6.4 6.4-2-2 6.4-6.4a4 4 0 0 0-4.9-1.1z"/><path d="m11.4 13.6-6.7 6.7a1.4 1.4 0 0 1-2-2l6.7-6.7"/>',
  usage: '<path d="M4 19V5M4 19h16"/><path d="m7 15 3-4 3 2 5-7"/>',
  device: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h8M8 15h3M16 15h.01"/>',
  model: '<path d="m12 3 2.5 5.5L20 11l-5.5 2.5L12 19l-2.5-5.5L4 11l5.5-2.5z"/>',
  project: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10l2 2h6.5A1.5 1.5 0 0 1 20 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5z"/>',
  session: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 12h5M8 15h7"/>',
  limits: '<path d="M5 19V9M12 19V5M19 19v-8"/><path d="M3 19h18"/>',
  accounts: '<circle cx="12" cy="8" r="3"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  status: '<circle cx="12" cy="12" r="8"/><path d="m8.5 12 2.2 2.2 4.8-5"/>',
  trends: '<path d="M4 17 9 12l3 3 7-8"/><path d="M15 7h4v4"/>',
  subscriptions: '<path d="M5 7h14M5 12h14M5 17h8"/><path d="M17 16v4M15 18h4"/>',
  pricing: '<path d="M6 4h12M6 20h12M8 4c0 4 8 4 8 8s-8 4-8 8"/><path d="M16 4c0 4-8 4-8 8s8 4 8 8"/>',
  management: '<path d="M4 7h16M4 12h16M4 17h10"/><path d="M17 15v6M14 18h6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  back: '<path d="m15 5-7 7 7 7"/><path d="M8 12h12"/>',
  range: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 9h16M8 13h3M13 13h3M8 16h3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.7-4L3 10"/><path d="M3 5v5h5M4 13a8 8 0 0 0 14.7 4L21 14"/><path d="M21 19v-5h-5"/>',
  settings: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/><path d="m19.4 15 .1.1a2 2 0 0 1-2.8 2.8l-.1-.1a2 2 0 0 0-3.4 1.4v.2a2 2 0 0 1-4 0v-.2a2 2 0 0 0-3.4-1.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A2 2 0 0 0 1.6 12a2 2 0 0 1 2-2h.2a2 2 0 0 0 1.4-3.4l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A2 2 0 0 0 11.4 2h.2a2 2 0 0 1 2 2v.2A2 2 0 0 0 17 5.6l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A2 2 0 0 0 21.2 12a2 2 0 0 1-2 2H19a2 2 0 0 0-1.4 3.4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  warning: '<path d="m12 3 9 16H3z"/><path d="M12 9v4M12 16h.01"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
  moreHorizontal: '<circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/><circle cx="5" cy="12" r="1.5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="m15.2 15.2 5.8 5.8"/>',
  compare: '<rect x="3" y="4" width="7" height="16" rx="1.5"/><rect x="14" y="4" width="7" height="16" rx="1.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>',
  download: '<path d="M12 4v11M8 11l4 4 4-4M4 19h16"/>',
  sortAsc: '<path d="m7 14 5-5 5 5"/>',
  sortDesc: '<path d="m7 10 5 5 5-5"/>'
});

function uiIcon(name) {
  const path = UI_ICON_PATHS[name] || UI_ICON_PATHS.status;
  return `<svg class="ui-icon" data-icon-name="${escapeHtml(name)}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${path}</svg>`;
}

// Compare against the HTML this code last wrote, never against `innerHTML`:
// serialization does not round-trip a template. An inline SVG `<path/>` reads
// back as `<path></path>`, `" >` as `">`, and an upgraded Fluent element adds
// its own role/aria attributes — so the old `innerHTML !== html` guards were
// always true and rebuilt the nav, the period tabs and the device options on
// every stats frame, recreating Fluent elements (and their shadow roots) each
// time. Returns whether the container was rewritten.
const writtenHtml = new WeakMap();
function writeHtmlIfChanged(element, html) {
  if (!element) return false;
  if (writtenHtml.get(element) === html && element.childNodes.length > 0) return false;
  element.innerHTML = html;
  writtenHtml.set(element, html);
  return true;
}

function renderStaticUiIcons() {
  document.querySelectorAll('[data-ui-icon]').forEach((element) => {
    element.innerHTML = uiIcon(element.dataset.uiIcon);
  });
}

// The Administration group has one destination: `settings`, labelled 管理. The
// provider accounts and the subscriptions/pricing pages are sections inside it
// rather than separate views, so they are no longer in this list. Which sections
// the page shows is the page's own decision per host (`managementSections()` in
// views/settings.js); the desktop host renders none of the Hub sections.
const VIEWS = [
  { id: 'overview', icon: 'home' },
  { id: 'usage', icon: 'usage' },
  { id: 'devices', icon: 'device' },
  { id: 'limits', icon: 'limits' },
  { id: 'trends', icon: 'trends' },
  { id: 'settings', icon: 'settings' }
];

// Views that were folded into another page. A persisted preference, bookmark or
// native-menu id must still land on the page that now owns their content, not
// fall through to the overview.
const VIEW_REDIRECTS = Object.freeze({ accounts: 'settings', management: 'settings' });

// Which section of the consolidated 管理 page a redirect targets.
const VIEW_SECTION_REDIRECTS = Object.freeze({ accounts: 'accounts', management: 'consumption' });

// Keep the old identifiers in the source and in the URL resolver so existing
// bookmarks, pinned shortcuts, and persisted preferences land on the new page
// without keeping the old 12-item navigation visible.
const LEGACY_VIEWS = [
  { id: 'home', icon: 'home' },
  { id: 'tool', icon: 'tool' },
  { id: 'device', icon: 'device' },
  { id: 'model', icon: 'model' },
  { id: 'project', icon: 'project' },
  { id: 'session', icon: 'session' },
  { id: 'status', icon: 'status' },
  { id: 'subscriptions', icon: 'subscriptions' },
  { id: 'pricing', icon: 'pricing' }
];

// The scope bar's tab order: today / month / allTime are the periods the collector
// puts on the wire, and yesterday / week are calendar presets that resolve through
// /api/usage/range like a picked custom range does. A host without the range API
// hides the preset tabs.
const PERIOD_TABS = ['today', 'yesterday', 'week', 'month', 'allTime'];

const VIEW_PATHS = Object.freeze({
  overview: '/',
  usage: '/usage',
  devices: '/devices',
  limits: '/limits',
  accounts: '/accounts',
  trends: '/trends',
  management: '/management',
  settings: '/settings'
});

const LEGACY_ROUTE_ALIASES = Object.freeze({
  '/home': { view: 'overview' },
  '/tool': { view: 'usage', usageTab: 'tools' },
  '/tools': { view: 'usage', usageTab: 'tools' },
  '/model': { view: 'usage', usageTab: 'models' },
  '/models': { view: 'usage', usageTab: 'models' },
  '/project': { view: 'usage', usageTab: 'projects' },
  '/projects': { view: 'usage', usageTab: 'projects' },
  '/session': { view: 'usage', usageTab: 'sessions' },
  '/sessions': { view: 'usage', usageTab: 'sessions' },
  '/device': { view: 'devices' },
  '/status': { view: 'limits', limitTab: 'health' },
  '/subscriptions': { view: 'settings', managementSection: 'consumption', managementTab: 'subscriptions' },
  '/pricing': { view: 'settings', managementSection: 'consumption', managementTab: 'pricing' },
  '/accounts': { view: 'settings', managementSection: 'accounts' }
});

function normalizeViewId(value) {
  const id = String(value || '').trim();
  if (VIEW_REDIRECTS[id]) return VIEW_REDIRECTS[id];
  if (VIEWS.some((view) => view.id === id)) return id;
  if (!LEGACY_VIEWS.some((view) => view.id === id)) return 'overview';
  return LEGACY_ROUTE_ALIASES[`/${id}`]?.view || 'overview';
}

function routeFromLocation() {
  // The host decides where a route lives: a path on the Hub, a fragment on the
  // desktop client where file:// has no server-side SPA fallback.
  const { path, params } = readRoute();
  const target = LEGACY_ROUTE_ALIASES[path]
    || (Object.entries(VIEW_PATHS).find(([, targetPath]) => targetPath === path)
      ? { view: Object.entries(VIEW_PATHS).find(([, targetPath]) => targetPath === path)[0] }
      : null);
  if (!target) return { view: 'overview' };
  return {
    view: target.view,
    usageTab: ['tools', 'models', 'projects', 'sessions'].includes(params.get('tab'))
      ? params.get('tab')
      : target.usageTab,
    managementTab: ['subscriptions', 'pricing'].includes(params.get('tab'))
      ? params.get('tab')
      : target.managementTab,
    managementSection: managementSections().includes(params.get('section'))
      ? params.get('section')
      : target.managementSection,
    limitTab: params.get('tab') === 'health' || target.limitTab ? 'health' : 'limits',
    selectedModelId: String(params.get('model') || '').slice(0, 512),
    selectedSessionId: String(params.get('session') || '').slice(0, 512),
    analysisClient: String(params.get('client') || '').slice(0, 256),
    analysisModel: String(params.get('modelFilter') || '').slice(0, 512),
    analysisProject: String(params.get('project') || '').slice(0, 512),
    modelQuery: String(params.get('q') || '').slice(0, 256)
  };
}

function viewFromLocation() {
  return routeFromLocation().view;
}

function syncUrlForView(viewId, { replace = false, tab = '' } = {}) {
  const targetPath = VIEW_PATHS[viewId] || '/';
  try {
    const params = new URLSearchParams();
    const nextTab = tab || (viewId === 'usage'
      ? state?.prefs?.usageTab
      : viewId === 'settings'
        ? state?.prefs?.managementTab
        : viewId === 'limits'
          ? (state?.prefs?.limitTab === 'health' ? 'health' : '')
          : '');
    if (nextTab && ((viewId === 'usage' && ['tools', 'models', 'projects', 'sessions'].includes(nextTab))
      || (viewId === 'settings' && ['subscriptions', 'pricing'].includes(nextTab))
      || (viewId === 'limits' && nextTab === 'health'))) {
      params.set('tab', nextTab);
    }
    // The consolidated page keeps its section in the URL so a bookmark or a
    // hand-off lands on 账号 / 消费 / 偏好 / 高级 rather than the first section. The
    // desktop host has no routed sections, so it writes no `section` param.
    if (viewId === 'settings' && managementSections().includes(state?.prefs?.managementSection)) {
      params.set('section', state.prefs.managementSection);
    }
    // Analysis routes carry object/filter identity only — never credentials,
    // account ids or raw session content. They are valid on both path and hash hosts.
    if (['overview', 'usage', 'trends'].includes(viewId)) {
      for (const [key, param] of [['analysisClient', 'client'], ['analysisModel', 'modelFilter'], ['analysisProject', 'project']]) {
        if (state.prefs[key]) params.set(param, state.prefs[key]);
      }
    }
    if (viewId === 'usage' && state.prefs.usageTab === 'models') {
      if (state.prefs.selectedModelId) params.set('model', state.prefs.selectedModelId);
      if (state.prefs.modelQuery) params.set('q', state.prefs.modelQuery);
    }
    if (viewId === 'usage' && state.prefs.usageTab === 'sessions' && state.prefs.selectedSessionId) {
      params.set('session', state.prefs.selectedSessionId);
    }
    const query = params.toString();
    // Desktop loads from file://, where there is no server-side SPA fallback and
    // a path change would 404. Its transport reports routing:'hash' and builds a
    // `#/view` URL instead.
    if (isCapable('routing') && capabilities().routing === 'hash') {
      writeRoute(viewId, { targetPath, query, replace, hash: true });
      return;
    }
    writeRoute(viewId, { targetPath, query, replace, hash: false });
  } catch {
    /* ignore history errors if sandboxed */
  }
}

const els = {
  app: document.getElementById('app'),
  primaryNav: document.getElementById('primaryNav'),
  streamStatus: document.getElementById('streamStatus'),
  streamStatusText: document.getElementById('streamStatusText'),
  streamStatusDetail: document.getElementById('streamStatusDetail'),
  desktopSyncStatus: document.getElementById('desktopSyncStatus'),
  desktopSnapshotSource: document.getElementById('desktopSnapshotSource'),
  brandSubtitle: document.getElementById('brandSubtitle'),
  settingsOpen: document.getElementById('settingsOpen'),
  settingsOpenTop: document.getElementById('settingsOpenTop'),
  menuToggle: document.getElementById('menuToggle'),
  pwaBanner: document.getElementById('pwaBanner'),
  pwaBannerText: document.getElementById('pwaBannerText'),
  pwaInstallBtn: document.getElementById('pwaInstallBtn'),
  pwaDismissBtn: document.getElementById('pwaDismissBtn'),
  pageTitle: document.getElementById('pageTitle'),
  pageMeta: document.getElementById('pageMeta'),
  desktopScopeMeta: document.getElementById('desktopScopeMeta'),
  periodTabs: document.getElementById('periodTabs'),
  customRangeBtn: document.getElementById('customRangeBtn'),
  refreshBtn: document.getElementById('refreshBtn'),
  totalTokens: document.getElementById('totalTokens'),
  totalCost: document.getElementById('totalCost'),
  deviceCount: document.getElementById('deviceCount'),
  liveLabel: document.getElementById('liveLabel'),
  // Static nodes, captured once: every hero card that shows a period-scoped figure
  // carries one, and renderHero() is their only writer.
  heroScopes: typeof document === 'undefined' ? [] : document.querySelectorAll('[data-hero-scope]'),
  heroNotes: typeof document === 'undefined' ? [] : document.querySelectorAll('[data-hero-note]'),
  deviceFilter: document.getElementById('deviceFilter'),
  content: document.getElementById('content'),
  authGate: document.getElementById('authGate'),
  authForm: document.getElementById('authForm'),
  secretInput: document.getElementById('secretInput'),
  rememberSecret: document.getElementById('rememberSecret'),
  authError: document.getElementById('authError'),
  settingsDrawer: document.getElementById('settingsDrawer'),
  languageSelect: document.getElementById('languageSelect'),
  themeSelect: document.getElementById('themeSelect'),
  currencySelect: document.getElementById('currencySelect'),
  homeLimitAccountCount: document.getElementById('homeLimitAccountCount'),
  settingsSecret: document.getElementById('settingsSecret'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  signOutBtn: document.getElementById('signOutBtn'),
  aboutLine: document.getElementById('aboutLine'),
  rangePopover: document.getElementById('rangePopover'),
  rangeFrom: document.getElementById('rangeFrom'),
  rangeTo: document.getElementById('rangeTo'),
  rangeError: document.getElementById('rangeError'),
  rangeApply: document.getElementById('rangeApply'),
  rangeClear: document.getElementById('rangeClear'),
  rangeClose: document.getElementById('rangeClose'),
  toast: document.getElementById('toast'),
  navScrim: document.getElementById('navScrim'),
  heroStrip: document.getElementById('heroStrip')
};

// Preferences and credentials are asynchronous in the desktop transport.
// Start from safe defaults and merge them during init(); spreading a Promise
// here silently discarded the persisted desktop view state.
const storedPrefs = {};
const initialRoute = routeFromLocation();

const state = {
  prefs: {
    language: 'auto',
    theme: 'system',
    currency: 'USD',
    period: 'today',
    trendsRange: '30',
    trendsStack: 'client',
    trendsMetric: 'tokens',
    heatmapMetric: 'cost',
    activeDaysWindow: 'all',
    homeLimitAccountCount: 3,
    deviceFilter: '',
    selectedDeviceId: '',
    selectedToolId: '',
    modelSort: 'tokens-desc',
    modelCompare: [],
    projectQuery: '',
    projectSort: 'tokens-desc',
    sessionQuery: '',
    sessionSort: 'recent-desc',
    savedAnalysisViews: [],
    ...storedPrefs,
    view: initialRoute.view || viewFromLocation() || 'overview',
    usageTab: initialRoute.usageTab || 'tools',
    selectedModelId: initialRoute.selectedModelId || storedPrefs.selectedModelId || '',
    selectedSessionId: initialRoute.selectedSessionId || storedPrefs.selectedSessionId || '',
    analysisClient: initialRoute.analysisClient || storedPrefs.analysisClient || '',
    analysisModel: initialRoute.analysisModel || storedPrefs.analysisModel || '',
    analysisProject: initialRoute.analysisProject || storedPrefs.analysisProject || '',
    modelQuery: initialRoute.modelQuery || storedPrefs.modelQuery || '',
    managementTab: initialRoute.managementTab || 'subscriptions',
    managementSection: normalizeManagementSection(initialRoute.managementSection),
    limitTab: initialRoute.limitTab || 'limits'
  },
  secret: '',
  session: null,
  sessions: null,
  sessionsLoading: false,
  sessionsError: null,
  sessionAnalytics: { enabled: false, key: '', rows: [], total: 0, nextCursor: '', loading: false, loaded: false, error: null, stale: false, request: null },
  sessionAnalyticsSequence: 0,
  sessionQueryDebounce: null,
  locale: 'en',
  health: null,
  authorization: null,
  // Transfer form pickers are rebuilt by every stats render; without this the
  // user's source/target selection snaps back to the defaults mid-form.
  transferSelection: null,
  stats: null,
  history: null,
  historyDeviceId: '',
  historyRequest: null,
  historyRequestDeviceId: '',
  historyRequestSequence: 0,
  historyLoading: false,
  historyLoadingDeviceId: '',
  historyError: null,
  historyErrorDeviceId: '',
  // The revision changed while a document for the same scope is still painted.
  historyStale: false,
  subscriptions: null,
  subscriptionsLoading: false,
  subscriptionsError: null,
  subscriptionsSaving: false,
  subscriptionsConflict: false,
  subscriptionsPending: null,
  subscriptionEditId: '',
  subscriptionDrawerOpen: false,
  pricing: null,
  pricingLoading: false,
  pricingError: null,
  pricingSaving: false,
  pricingEditModel: '',
  pricingDrawerOpen: false,
  accounts: null,
  accountsLoading: false,
  accountsError: null,
  accountsSaving: false,
  limitsRefreshing: false,
  accountFormError: '',
  accountEditId: '',
  accountDrawerOpen: false,
  accountFormMode: 'simple',
  accountSelectedProvider: 'deepseek',
  oauthSession: null,
  oauthLoading: false,
  limitProvider: '',
  analysisFilterOpen: false,
  presentation: presentation(),
  modelCompareMode: false,
  modelCompareDrawerOpen: false,
  modelShowAllColumns: false,
  trendsIsolatedSeries: '',
  searchComposing: false,
  searchRenderDebounce: null,
  searchPrefSaveTimers: new Map(),
  loading: true,
  error: null,
  customRange: null,
  customPeriod: null,
  // Calendar presets (yesterday / this week) are fetched ranges, not snapshot
  // periods, so they carry their own request bookkeeping.
  presetRangeRequest: null,
  presetController: null,
  presetRangeRequestKey: '',
  presetRangeSequence: 0,
  presetRangeFailedKey: '',
  presetRangeRetryAfter: 0,
  stream: 'offline',
  // Wall-clock time of the last data frame, so the UI can state how old the
  // displayed numbers are instead of implying they are current.
  dataAsOf: null,
  stopStream: null,
  toastTimer: null,
  navOpen: false,
  overlayFocus: {
    navigation: null,
    settings: null,
    range: null
  },
  managementReturnFocus: null,
  deferredInstall: null,
  formDrafts: new Map(),
  hubSecretDraft: '',
  managementRequestSeq: {
    subscriptions: 0,
    pricing: 0,
    accounts: 0
  },
  managementControllers: {
    subscriptions: null,
    pricing: null,
    accounts: null
  },
  managementPromises: {
    subscriptions: null,
    pricing: null,
    accounts: null
  },
  pwaDismissed: readFlag('token-monitor.hub.pwaDismissed') === '1',
  // Desktop-only settings, loaded from the main process when the host has them.
  desktopSettings: null,
  desktopInfo: null,
  desktopAppUpdate: null,
  desktopSyncHealth: null,
  desktopConnectionError: null,
  desktopSnapshotMeta: null
};

const EMPTY_STATS_MODEL = Object.freeze({
  devices: [],
  periods: {},
  limits: { providers: [] },
  historyPreview: { daily: [], summary: null }
});

function tr(key, params) {
  return t(state.locale, key, params);
}

const statsDetails = createDetailCache((path, options) => fetchJson(path, { ...options, secret: state.secret }));

function viewStats() {
  const spec = detailRequest(state.stats, state.prefs);
  // A revision bump invalidates the cache key, not the document the user is
  // looking at: render the previous revision of the same scope until the new
  // one lands instead of collapsing the page to a skeleton.
  const stats = withStatsDetail(state.stats || EMPTY_STATS_MODEL, spec, statsDetails.get(spec)?.data || statsDetails.last(spec));
  const deviceId = String(state.prefs.deviceFilter || '').trim();
  if (!deviceId) return stats;
  const device = (stats.devices || []).find((entry) => String(entry?.deviceId || '') === deviceId);
  if (!device) return stats;
  return {
    ...stats,
    devices: [device],
    periods: device.periods || {},
    // Limits are Hub-owned account data, not per-device usage. Keep the
    // top-level collection when a device filter is active.
    limits: stats.limits || { providers: [] },
    projectsIncomplete: Boolean(device.allTimeProjectsOmitted || device.allTimeProjectsIncomplete)
  };
}

function activePeriod({ applyAnalysis = true } = {}) {
  // A range answer belongs to the tab that asked for it — see `resolveScopePeriod()`.
  // Reading `state.customPeriod` unconditionally would let one fetched range answer every
  // tab, which is exactly how the desktop/Hub client showed the same figure under two
  // different scope labels.
  const resolved = resolveScopePeriod({
    period: state.prefs.period,
    customRange: state.customRange,
    customPeriod: state.customPeriod,
    periods: viewStats()?.periods
  });
  const period = resolved || {
    unresolved: isPresetRangePeriod(state.prefs.period),
    totalTokens: 0,
    costUsd: 0,
    clients: {},
    clientCosts: {},
    models: {},
    modelCosts: {},
    projects: {},
    sessions: {}
  };
  // A Hub-wide range cannot be narrowed locally without pretending to have a
  // joint device×client×model fact. Fixed snapshots have that joint map and can
  // be filtered exactly; range filtering is negotiated separately with the Hub.
  return applyAnalysis && !period.unresolved && !state.customPeriod ? filterPeriodByAnalysis(period, state.prefs) : period;
}

// The range API is what makes the calendar presets answerable; a Hub that does not
// expose it must not offer tabs that would only ever render zeros.
function presetRangesEnabled() {
  const capabilities = state.authorization?.capabilities || state.health?.capabilities || {};
  return capabilities.usageRange !== false;
}

/**
 * The calendar the Hub reports its day/month totals in, or '' for this viewer's
 * own. When a fleet timezone is configured, 昨日/本周 must be computed in it too:
 * the labels are what the Hub aggregates on, so a viewer in another zone asking
 * with local labels would get a different window than the numbers shown.
 */
function fleetTimeZone() {
  return String(state.stats?.fleetTimeZone || state.health?.fleetTimeZone || '').trim();
}

function periodTabs() {
  return PERIOD_TABS.filter((period) => !isPresetRangePeriod(period) || presetRangesEnabled());
}

/**
 * The scope key the numbers on screen belong to.
 *
 * One source of truth for both the tab bar's highlight and the label the hero card
 * prints next to its figure. Splitting them is how a 累计 total came to sit under a
 * card that named no window at all: the tab bar said 累计, the card said only
 * "Tokens", and the reader supplied "today" themselves.
 */
function selectedScopeKey() {
  return state.customRange?.kind === 'custom' ? 'custom' : state.prefs.period;
}

/** Drop a persisted or stale selection that this host cannot answer. */
function normalizePeriodSelection() {
  const period = String(state.prefs.period || '');
  if (periodTabs().includes(period)) return;
  state.prefs.period = 'today';
  savePrefs({ period: 'today' });
  // Demoting the selection has to demote its answer too. A fetched range is this
  // selection's number, so leaving `customPeriod` populated would render yesterday's
  // window under the Day tab — the same leak the scope-tab gating exists to prevent,
  // reached here by switching to a Hub that cannot answer presets at all.
  state.customRange = null;
  state.customPeriod = null;
  cancelPresetRange();
}

function formatDuration(milliseconds) {
  const totalMinutes = Math.max(0, Math.round(Number(milliseconds || 0) / 60_000));
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 24) return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remainder = hours % 24;
  return remainder ? `${days}d ${remainder}h` : `${days}d`;
}

function renderDesktopSyncStatus() {
  if (!isCapable('desktopSettings')) return;
  renderDesktopConnectionError();
  if (!els.desktopSyncStatus) return;
  els.desktopSyncStatus.classList.remove('hidden');
  const health = state.desktopSyncHealth || {};
  const channels = [
    ['local', health.local],
    ['upload', health.upload],
    ['rest', health.rest],
    ['stream', health.stream]
  ];
  for (const [channel, value] of channels) {
    const row = els.desktopSyncStatus.querySelector(`[data-sync-channel="${channel}"]`);
    if (!row) continue;
    const stateValue = value?.state || 'unknown';
    row.dataset.state = stateValue;
    const stateNode = row.querySelector('[data-sync-state]');
    if (stateNode) stateNode.textContent = syncHealthStateLabel(stateValue, tr);
    const failure = value?.failureCode
      ? ` · ${syncHealthFailureLabel(value.failureCode, tr)}`
      : '';
    row.title = `${syncHealthStateLabel(stateValue, tr)}${failure}`;
  }
  const source = String(state.desktopSnapshotMeta?.source || 'empty');
  const sourceChannel = source.startsWith('local') ? 'settings.sync.healthLocal' : 'settings.sync.healthRest';
  const sourceState = source.includes('cache') ? 'offline' : source === 'empty' ? 'unknown' : 'ok';
  if (els.desktopSnapshotSource) {
    els.desktopSnapshotSource.textContent = `${tr(sourceChannel)} · ${syncHealthStateLabel(sourceState, tr)}`;
  }
  if (els.streamStatusDetail) {
    const detail = source.includes('cache')
      ? tr('settings.sync.healthState.offline')
      : source === 'empty'
        ? tr('settings.sync.healthState.unknown')
        : tr('settings.sync.healthState.ok');
    const primary = els.streamStatusText?.textContent?.trim() || '';
    const redundant = Boolean(detail && primary && (
      detail === primary
      || primary.toLocaleLowerCase().includes(detail.toLocaleLowerCase())
      || (sourceState === 'offline' && els.streamStatus?.dataset?.state === 'offline')
    ));
    els.streamStatusDetail.textContent = redundant ? '' : detail;
  }
  renderDesktopConnectionError();
}

function desktopConnectionFailure() {
  return state.desktopConnectionError || primarySyncHealthFailure(state.desktopSyncHealth);
}

function renderDesktopConnectionError() {
  const node = document.querySelector('[data-desktop-connection-error]');
  if (!node || !isCapable('desktopSettings')) return;
  const failure = desktopConnectionFailure();
  const clientMode = state.desktopSettings?.hubMode === 'client';
  const visible = clientMode && Boolean(failure);
  node.classList.toggle('hidden', !visible);
  if (!visible) return;

  const channelKeys = {
    local: 'settings.sync.healthLocal',
    upload: 'settings.sync.healthUpload',
    rest: 'settings.sync.healthRest',
    stream: 'settings.sync.healthStream'
  };
  const channel = tr(channelKeys[failure.channel] || 'settings.sync.healthRest');
  const reason = syncHealthFailureLabel(failure.code, tr);
  const status = Number.isInteger(Number(failure.status)) && Number(failure.status) > 0
    ? ` · ${tr('settings.sync.httpStatus', { status: Number(failure.status) })}`
    : '';
  const message = node.querySelector('[data-desktop-connection-message]');
  if (message) message.textContent = `${channel}：${reason}${status}`;
  node.dataset.failureCode = failure.code;
}

function showToast(message) {
  state.presentation?.notify?.(message);
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2200);
}

function setStreamStatus(status, meta = {}) {
  state.stream = status;
  const map = {
    connecting: 'status.connecting',
    retrying: 'status.retrying',
    live: 'status.live',
    disconnected: 'status.offline',
    offline: 'status.offline',
    unauthorized: 'status.unauthorized',
    'idle-timeout': 'status.idleTimeout',
    error: 'status.error'
  };
  const live = status === 'live';
  // A paused collector is neither live nor broken: saying "offline" would send the
  // user looking for a network fault.
  const collectionPaused = isCapable('desktopSettings') && state.desktopSettings?.collectionPaused === true;
  els.streamStatus.dataset.state = collectionPaused ? 'offline' : (live ? 'live' : (status === 'unauthorized' || status === 'error' ? 'error' : 'offline'));
  els.streamStatusText.textContent = collectionPaused ? tr('status.paused') : tr(map[status] || 'status.offline');
  els.liveLabel.textContent = collectionPaused ? tr('status.paused') : (live ? tr('stats.live.on') : tr('stats.live.off'));
  const compactStatus = document.getElementById('compactStatus');
  if (compactStatus) {
    compactStatus.textContent = els.streamStatusText.textContent;
    compactStatus.dataset.state = els.streamStatus.dataset.state;
  }
  // Always publish the age of the displayed data: the badge alone used to read
  // "live" while the numbers could be arbitrarily old.
  const at = Number(meta.lastEventAt) || null;
  if (at) state.dataAsOf = at;
  els.streamStatus.title = state.dataAsOf
    ? `${tr('status.dataAsOf')} ${new Date(state.dataAsOf).toLocaleTimeString()}`
    : '';
  if (status === 'unauthorized') showAuth(true);
  renderDesktopSyncStatus();
}

let themeMutationSeq = 0;
let pendingThemeSeq = 0;
let pendingThemePref = null;
let authoritativeResolvedTheme = null;
let pendingSystemThemeReconcile = false;

function normalizeResolvedTheme(value) {
  return value === 'dark' || value === 'light' ? value : null;
}

function effectiveThemeForPref(pref = state.prefs.theme || 'system', resolvedOverride = null) {
  if (pref === 'dark' || pref === 'light') return pref;
  const override = normalizeResolvedTheme(resolvedOverride);
  if (override) return override;
  if (isCapable('desktopSettings') && authoritativeResolvedTheme) {
    return authoritativeResolvedTheme;
  }
  return resolveEffectiveTheme('system');
}

function isAnyThemeTransitioning() {
  const desktop = getTransport().desktop;
  return isThemeTransitioning() || Boolean(desktop?.isThemeTransitioning?.());
}

async function runHostThemeTransition(options) {
  const desktop = getTransport().desktop;
  if (typeof desktop?.runThemeTransition === 'function') {
    const handled = await desktop.runThemeTransition(options);
    if (handled !== null && handled !== undefined) return handled;
  }
  return runThemeTransition(options);
}

function applyTheme({ resolvedTheme = null } = {}) {
  const pref = state.prefs.theme || 'system';
  const theme = effectiveThemeForPref(pref, resolvedTheme);
  document.documentElement.dataset.theme = theme;
  const motionPreference = isCapable('desktopSettings')
    ? state.desktopSettings?.reduceMotion
    : state.prefs.reduceMotion;
  syncFluentMotion(motionPreference || 'system');
  const meta = document.querySelector('meta[name="theme-color"]:not([media])')
    || document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#292929' : '#f5f5f5');
}

function reconcileThemeAfterTransition() {
  const pref = state.prefs.theme || 'system';
  const expected = effectiveThemeForPref(pref);
  const current = document.documentElement.dataset.theme || null;
  if (pendingSystemThemeReconcile || current !== expected) {
    pendingSystemThemeReconcile = false;
    withFrozenThemeTransitions(() => applyTheme());
  }
  renderDeferred();
  if (isCapable('desktopSettings')) syncDesktopSettingsControls();
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if ((state.prefs.theme || 'system') !== 'system') return;
  const mediaTheme = resolveEffectiveTheme('system');
  if (isCapable('desktopSettings')) authoritativeResolvedTheme = mediaTheme;
  if (isAnyThemeTransitioning()) {
    pendingSystemThemeReconcile = true;
    return;
  }
  void runHostThemeTransition({
    targetTheme: mediaTheme,
    apply: () => applyTheme({ resolvedTheme: mediaTheme }),
    onFinish: reconcileThemeAfterTransition
  });
});

function applyLocale({ render: shouldRender = true } = {}) {
  state.locale = resolveLocale(state.prefs.language);
  document.documentElement.lang = state.locale;
  applyI18n(document, state.locale);
  // The window/plateau title is the app name: zh shows 计然, other locales the
  // romanized brand — same brand.name surface as the sidebar and PWA banner.
  document.title = tr('brand.name');
  if (shouldRender) {
    renderChrome();
    render();
  }
}

/**
 * On the desktop host the settings document *is* the prefs store (the preload
 * bridges PREFS_KEYS onto it), so a settings write has to land back in
 * `state.prefs` — otherwise the theme, locale and currency keep rendering the
 * pre-change values until the next restart. `savePrefs` does this on the Hub;
 * here the main process is the one that just answered.
 */
function adoptDesktopPrefs(settings) {
  if (!settings) return;
  const skipStaleTheme = pendingThemeSeq > 0 && pendingThemePref && settings.theme !== pendingThemePref;
  const incomingResolved = normalizeResolvedTheme(settings.resolvedTheme);
  if (!skipStaleTheme && incomingResolved) {
    authoritativeResolvedTheme = incomingResolved;
  }
  const before = {
    language: state.prefs.language || 'auto',
    theme: state.prefs.theme || 'system',
    currency: state.prefs.currency || 'USD'
  };
  let changed = false;
  for (const key of ['language', 'theme', 'currency']) {
    if (key === 'theme' && skipStaleTheme) continue;
    if (settings[key] === undefined || state.prefs[key] === settings[key]) continue;
    state.prefs[key] = settings[key];
    changed = true;
  }
  const resolvedDrifted = !skipStaleTheme
    && (state.prefs.theme || 'system') === 'system'
    && Boolean(incomingResolved)
    && incomingResolved !== (document.documentElement.dataset.theme || null);
  if (!changed && !resolvedDrifted) return;
  const localeChanged = before.language !== (state.prefs.language || 'auto')
    || before.currency !== (state.prefs.currency || 'USD');
  const themeChanged = before.theme !== (state.prefs.theme || 'system') || resolvedDrifted;
  if (themeChanged) {
    if (isAnyThemeTransitioning()) {
      pendingSystemThemeReconcile = true;
      if (localeChanged) applyLocale();
      return;
    }
    const targetTheme = effectiveThemeForPref(state.prefs.theme || 'system', incomingResolved);
    void runHostThemeTransition({
      targetTheme,
      apply: () => {
        applyTheme({ resolvedTheme: incomingResolved });
        if (localeChanged) applyLocale();
      },
      onFinish: reconcileThemeAfterTransition
    });
    return;
  }
  applyTheme();
  // Labels and formatted costs are baked into the rendered content, so a locale
  // or currency change repaints it; a theme change is pure CSS.
  if (localeChanged) applyLocale();
}

function showAuth(show) {
  els.authGate.classList.toggle('hidden', !show);
  els.app.toggleAttribute('inert', show);
  if (show) {
    els.secretInput.value = state.secret || '';
    els.authError.classList.add('hidden');
    els.secretInput.focus();
  }
}

const OVERLAY_FOCUSABLE = 'a[href], button:not([disabled]), fluent-button:not([disabled]), fluent-tab, fluent-radio-group:not([disabled]), fluent-dropdown:not([disabled]), fluent-switch:not([disabled]), fluent-text-input:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function overlayFocusable(root) {
  if (!root) return [];
  return [...root.querySelectorAll(OVERLAY_FOCUSABLE)]
    .filter((element) => !element.hidden && !element.closest('[hidden], .hidden')
      && (!presentation().compactDrawer?.() || (!element.closest('[inert]') && element.getClientRects().length > 0)));
}

function restoreOverlayFocus(key) {
  const opener = state.overlayFocus[key];
  state.overlayFocus[key] = null;
  if (!opener || !opener.isConnected || opener.disabled) return;
  opener.focus({ preventScroll: true });
}

function trapOverlayFocus(event) {
  const root = !els.authGate.classList.contains('hidden')
    ? els.authGate.querySelector('.auth-card')
    : !els.rangePopover.classList.contains('hidden')
    ? els.rangePopover.querySelector('.popover-card')
    : els.content.querySelector('.management-drawer:not(.hidden) [role="dialog"]')
      || (!els.settingsDrawer.classList.contains('hidden')
        ? els.settingsDrawer.querySelector('.drawer-panel')
        : state.navOpen && presentation().compactDrawer?.() ? document.getElementById('navigationPane') : null);
  if (!root || event.key !== 'Tab') return false;
  const focusable = overlayFocusable(root);
  if (!focusable.length) {
    event.preventDefault();
    root.focus();
    return true;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && (document.activeElement === first || !root.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
  return true;
}

function openSettings(open) {
  const nextOpen = Boolean(open);
  const wasOpen = !els.settingsDrawer.classList.contains('hidden');
  if (nextOpen && !wasOpen) state.overlayFocus.settings = document.activeElement;
  els.settingsDrawer.classList.toggle('hidden', !nextOpen);
  els.settingsDrawer.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
  els.settingsOpen?.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
  els.settingsOpenTop?.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
  if (nextOpen) {
    setFluentDropdownValue(els.languageSelect, state.prefs.language || 'auto');
    setFluentDropdownValue(els.themeSelect, state.prefs.theme || 'system');
    setFluentDropdownValue(els.currencySelect, state.prefs.currency || 'USD');
    if (els.homeLimitAccountCount) {
      els.homeLimitAccountCount.value = String(clampHomeLimitAccountCount(state.prefs.homeLimitAccountCount, 3));
    }
    if (els.settingsSecret) els.settingsSecret.value = state.secret || '';
    (els.languageSelect.control || els.languageSelect).focus({ preventScroll: true });
  } else if (wasOpen) {
    restoreOverlayFocus('settings');
  }
}


function isMobileNav() {
  return window.matchMedia(presentation().drawerQuery || '(max-width: 860px)').matches;
}

function openNav(open) {
  const wasOpen = state.navOpen;
  const compact = isMobileNav();
  state.navOpen = Boolean(open) && compact;
  const pane = document.getElementById('navigationPane');
  pane?.toggleAttribute('inert', compact && !state.navOpen && !presentation().persistentRail?.());
  document.querySelector('.main')?.toggleAttribute('inert', state.navOpen);
  pane?.setAttribute('role', state.navOpen ? 'dialog' : 'complementary');
  if (state.navOpen) pane?.setAttribute('aria-modal', 'true');
  else pane?.removeAttribute('aria-modal');
  els.app.classList.toggle('nav-open', state.navOpen);
  document.body.classList.toggle('nav-open', state.navOpen);
  if (els.navScrim) els.navScrim.classList.toggle('hidden', !state.navOpen);
  if (els.menuToggle) els.menuToggle.setAttribute('aria-expanded', state.navOpen ? 'true' : 'false');
  if (!presentation().compactDrawer?.()) {
    if (state.navOpen && !wasOpen) requestAnimationFrame(() => pane?.querySelector('a')?.focus());
    if (wasOpen && !state.navOpen) els.menuToggle?.focus();
    return;
  }
  const currentLink = () => els.primaryNav.querySelector('[aria-current="page"]') || els.primaryNav.querySelector('a');
  if (state.navOpen && !wasOpen) {
    state.overlayFocus.navigation = els.menuToggle;
    requestAnimationFrame(() => {
      if (state.navOpen) currentLink()?.focus();
    });
  } else if (wasOpen && !state.navOpen) {
    // The compact triggers disappear when resizing to a wide window.
    if (!compact) state.overlayFocus.navigation = currentLink();
    restoreOverlayFocus('navigation');
  }
}

function isStandaloneDisplay() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
}

function pwaStatusText() {
  if (isStandaloneDisplay()) return tr('pwa.status.installed');
  if (!window.isSecureContext) return tr('pwa.status.insecure');
  if (!('serviceWorker' in navigator)) return tr('pwa.status.unsupported');
  if (state.deferredInstall) return tr('pwa.status.ready');
  return tr('pwa.status.hint');
}

function refreshPwaUi() {
  browserPwaControls?.refresh();
  if (els.aboutLine) {
    const base = `${tr('brand.name')} hub web · ${state.health?.now ? new Date(state.health.now).toLocaleString(state.locale) : 'ready'}`;
    els.aboutLine.textContent = `${base} · ${pwaStatusText()}`;
  }
  if (!els.pwaBanner) return;
  const canPrompt = Boolean(state.deferredInstall) && !state.pwaDismissed && !isStandaloneDisplay();
  const showInsecureHint = !window.isSecureContext && !state.pwaDismissed && !isStandaloneDisplay() && isMobileNav();
  if (canPrompt) {
    if (els.pwaBannerText) els.pwaBannerText.textContent = tr('pwa.hint');
    if (els.pwaInstallBtn) els.pwaInstallBtn.classList.remove('hidden');
    els.pwaBanner.classList.remove('hidden');
  } else if (showInsecureHint) {
    if (els.pwaBannerText) els.pwaBannerText.textContent = tr('pwa.insecure');
    if (els.pwaInstallBtn) els.pwaInstallBtn.classList.add('hidden');
    els.pwaBanner.classList.remove('hidden');
  } else {
    els.pwaBanner.classList.add('hidden');
  }
}

let rangeSubmission = 0;

function openRange(open) {
  const nextOpen = Boolean(open);
  const wasOpen = !els.rangePopover.classList.contains('hidden');
  if (nextOpen !== wasOpen) {
    rangeSubmission++;
    els.rangeApply.disabled = false;
  }
  if (nextOpen && !wasOpen) {
    els.content.querySelector('#analysis-filter-panel:popover-open')?.hidePopover();
    state.overlayFocus.range = state.presentation?.rangeFocus === 'invoker' ? els.customRangeBtn : document.activeElement;
  }
  els.rangePopover.classList.toggle('hidden', !nextOpen);
  els.rangePopover.setAttribute('aria-hidden', nextOpen ? 'false' : 'true');
  els.customRangeBtn?.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
  if (nextOpen) {
    els.rangeClose.setAttribute('aria-label', tr('actions.close'));
    const now = new Date();
    const start = state.customRange?.from
      ? new Date(state.customRange.from)
      : new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const end = state.customRange?.to ? new Date(state.customRange.to) : now;
    els.rangeFrom.value = toDatetimeLocalValue(start);
    els.rangeTo.value = toDatetimeLocalValue(end);
    els.rangeError.classList.add('hidden');
    els.rangeFrom.focus({ preventScroll: true });
  } else if (wasOpen) {
    restoreOverlayFocus('range');
  }
}

function viewUsesUsageScope(view = state.prefs.view) {
  return ['overview', 'usage', 'devices'].includes(view);
}

function viewKicker(view = state.prefs.view) {
  if (view === 'settings') return tr(isCapable('desktopSettings') ? 'settings.desktopTitle' : 'settings.webOnly');
  if (view === 'limits') return tr('limits.health');
  return tr('page.overview.kicker');
}

function viewDescription(view = state.prefs.view) {
  if (view === 'settings' && isCapable('desktopSettings')) return tr('settings.desktopDescription');
  return tr(`page.${view}.description`);
}

function renderChrome() {
  normalizePeriodSelection();
  // Administration is a single destination whose account/consumption sections
  // gate themselves, so the nav list is the full VIEWS set.
  const visibleViews = VIEWS;
  if (!visibleViews.some((view) => view.id === state.prefs.view)) state.prefs.view = 'overview';
  if (els.brandSubtitle) {
    els.brandSubtitle.textContent = isCapable('desktopSettings')
      ? tr('brand.desktopSubtitle')
      : tr('brand.subtitle');
  }
  els.primaryNav.setAttribute('aria-label', tr('nav.primary'));
  document.querySelector('.scope-commandbar')?.setAttribute('aria-label', tr('filters.scope'));
  // Administration is one entry now; the accounts and consumption surfaces are
  // sections inside it, so they are not navigation destinations.
  const navGroups = [
    ['nav.groupInsights', ['overview', 'usage', 'trends']],
    ['nav.groupResources', ['devices', 'limits']],
    ['nav.groupAdministration', ['settings']]
  ];
  const navHtml = navGroups.map(([label, ids]) => {
    const items = visibleViews.filter((view) => ids.includes(view.id));
    if (!items.length) return '';
    return `<div class="nav-group"><span class="nav-group-label">${tr(label)}</span>${items.map((view) => `
      <a id="nav-${view.id}" title="${escapeHtml(tr('nav.' + view.id))}" aria-label="${escapeHtml(tr('nav.' + view.id))}" href="${isCapable('desktopSettings') ? '#' : ''}${VIEW_PATHS[view.id]}" class="nav-btn ${state.prefs.view === view.id ? 'active' : ''}" data-view="${view.id}" ${state.prefs.view === view.id ? 'aria-current="page"' : ''}>
        <span class="nav-ico">${uiIcon(view.icon)}</span><span class="nav-label">${tr(`nav.${view.id}`)}</span>
      </a>`).join('')}</div>`;
  }).join('');
  // Compare before assigning: a stats tick used to rebuild this list every few
  // seconds, dropping focus and hover on a nav link the user was on.
  writeHtmlIfChanged(els.primaryNav, navHtml);
  const scoped = viewUsesUsageScope();
  document.querySelector('.scope-commandbar')?.classList.toggle('hidden', !scoped);
  els.deviceFilter?.closest('.device-filter')?.classList.toggle('hidden', !scoped);
  els.periodTabs?.classList.toggle('hidden', !scoped);
  els.customRangeBtn?.classList.toggle('hidden', !scoped || !presetRangesEnabled());
  if (els.customRangeBtn && els.customRangeBtn.title !== tr('range.title')) {
    els.customRangeBtn.title = tr('range.title');
    els.customRangeBtn.setAttribute('aria-label', tr('range.title'));
  }

  // Only a hand-picked range falls back to the transient "custom" chip; a preset is
  // selected because the user selected it, so `prefs.period` is the truth either way.
  // Reading the chip off `customRange.kind` instead would highlight whichever range was
  // fetched last, which is the same leak `resolveScopePeriod()` closes for the figures.
  const rangeKind = state.customRange?.kind || '';
  const selectedPeriod = selectedScopeKey();
  const periodOptions = periodTabs().map((period) => [period, tr(`period.${period}`)]);
  if (rangeKind === 'custom') periodOptions.push(['custom', tr('period.custom')]);
  publishControl('periods', {
    label: tr('period.label'), selected: selectedPeriod,
    items: periodOptions.map(([value, title]) => ({ value, title }))
  });
  els.periodTabs.dataset.selection = 'period';
  els.periodTabs.setAttribute('name', 'period');
  els.periodTabs.setAttribute('aria-label', tr('period.label'));
  const periodOptionsKey = periodOptions.map(([value, label]) => `${value}\u0000${label}`).join('\u0001');
  const picker = document.getElementById('compactPeriod');
  if (picker) {
    if (picker.dataset.optionsKey !== periodOptionsKey) {
      picker.dataset.optionsKey = periodOptionsKey;
      picker.setAttribute('aria-label', tr('period.label'));
      writeHtmlIfChanged(picker.querySelector('fluent-listbox'), periodOptions.map(([value, label]) =>
        `<fluent-option value="${escapeHtml(value)}">${escapeHtml(label)}</fluent-option>`).join(''));
      setFluentDropdownValue(picker, selectedPeriod);
    } else if (picker.value !== selectedPeriod) setFluentDropdownValue(picker, selectedPeriod);
  }
  if (els.periodTabs.dataset.optionsKey !== periodOptionsKey) {
    els.periodTabs.dataset.optionsKey = periodOptionsKey;
    const periodTabsHtml = segButtons(periodOptions, selectedPeriod, 'period');
    const focusedRadio = els.periodTabs.contains(document.activeElement)
      ? document.activeElement?.closest?.('fluent-radio')
      : null;
    const focusedValue = focusedRadio?.value || '';
    // Rebuild only when tabs or locale changed; keep DOM nodes intact on selection switches so focus never drops.
    writeHtmlIfChanged(els.periodTabs, periodTabsHtml);
    if (focusedValue) {
      queueMicrotask(() => {
        const target = [...els.periodTabs.querySelectorAll('fluent-radio')]
          .find((radio) => radio.value === focusedValue || radio.value === selectedPeriod);
        target?.focus?.({ preventScroll: true });
      });
    }
  }
  setFluentRadioGroupValue(els.periodTabs, selectedPeriod);

  els.pageTitle.textContent = tr(`nav.${state.prefs.view}`);
  const allDevices = state.stats?.devices || [];
  const totalDevices = allDevices.length;
  const periodLabel = tr(`period.${selectedPeriod}`);
  const selectedDevice = allDevices.find((device) => device.deviceId === state.prefs.deviceFilter);
  const scopedDeviceCount = selectedDevice ? 1 : totalDevices;
  const dataAsOf = state.dataAsOf && Number.isFinite(new Date(state.dataAsOf).getTime())
    ? `${tr('status.dataAsOf')} ${new Date(state.dataAsOf).toLocaleTimeString(state.locale, { hour: 'numeric', minute: '2-digit' })}`
    : '';
  const deviceCountLabel = scopedDeviceCount === 1 ? tr('stats.device') : tr('stats.devices');
  // The period name is not a device-filter detail. Gating it on `scoped` left the
  // page with no statement of which window its figures describe whenever all
  // devices were selected, which is the default.
  const deviceScope = scoped ? `${scopedDeviceCount} ${deviceCountLabel.toLowerCase()}` : '';
  const scopeMeta = [periodLabel, deviceScope, dataAsOf].filter(Boolean).join(' · ');
  const desc = String(viewDescription() || '').replace(/[。.]+$/u, '');
  const kicker = viewKicker();
  if (els.desktopScopeMeta) els.desktopScopeMeta.textContent = scoped ? scopeMeta : '';
  state.presentation?.chrome?.({ scopeMeta, scoped, range: presetRangesEnabled(), live: els.streamStatusText?.textContent });
  els.pageMeta.textContent = [scoped ? '' : kicker, desc, scopeMeta].filter(Boolean).join(' · ');
  if (els.deviceFilter) {
    const current = state.prefs.deviceFilter || '';
    const selectedDeviceId = allDevices.some((device) => device.deviceId === current) ? current : '';
    const selectedDeviceOption = selectedDeviceId ? deviceOptionValue(selectedDeviceId) : ALL_DEVICES_OPTION_VALUE;
    const deviceOptionsHtml = [
      `<fluent-option value="${ALL_DEVICES_OPTION_VALUE}"${selectedDeviceId ? '' : ' selected'}>${escapeHtml(tr('filters.allDevices'))}</fluent-option>`,
      ...allDevices.map((device) => `<fluent-option value="${escapeHtml(deviceOptionValue(device.deviceId || ''))}"${device.deviceId === selectedDeviceId ? ' selected' : ''}>${escapeHtml(device.hostname || device.deviceId || tr('devices.title'))}</fluent-option>`)
    ].join('');
    let deviceListbox = els.deviceFilter.querySelector('fluent-listbox');
    let optionsChanged = true;
    if (!deviceListbox) {
      els.deviceFilter.innerHTML = `<fluent-listbox>${deviceOptionsHtml}</fluent-listbox>`;
      deviceListbox = els.deviceFilter.querySelector('fluent-listbox');
      if (deviceListbox) writtenHtml.set(deviceListbox, deviceOptionsHtml);
    } else {
      // Keep Dropdown's generated slotted control connected while refreshing
      // the options; replacing the Dropdown's own innerHTML leaves a blank trigger.
      optionsChanged = writeHtmlIfChanged(deviceListbox, deviceOptionsHtml);
    }
    // Re-selecting an unchanged value queues a frame-polling synchronizer per
    // render; only do it when the options were rebuilt or the value moved.
    if (optionsChanged || els.deviceFilter.value !== selectedDeviceOption) {
      setFluentDropdownValue(els.deviceFilter, selectedDeviceOption);
    }
    els.deviceFilter.title = selectedDevice?.hostname || selectedDevice?.deviceId || tr('filters.allDevices');
  }
  if (!isCapable('desktopSettings')) renderMobileNav();
  refreshPwaUi();
}

function renderMobileNav() {
  if (typeof document === 'undefined') return;
  let nav = document.getElementById('mobileBottomNav');
  if (!nav) {
    nav = document.createElement('nav');
    nav.id = 'mobileBottomNav';
    nav.className = 'mobile-bottom-nav';
    nav.setAttribute('aria-label', tr('nav.primary'));
    nav.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-view]');
      if (!btn) return;
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const targetView = btn.dataset.view;
      if (targetView === 'more') {
        openNav(!state.navOpen);
      } else {
        switchView(targetView);
      }
    });
    document.body.appendChild(nav);
  }
  nav.setAttribute('aria-label', tr('nav.primary'));
  const currentView = state.prefs.view;
  const primaryKeys = ['overview', 'usage', 'devices'];
  const isMoreActive = !primaryKeys.includes(currentView);

  const items = [
    { id: 'overview', icon: 'home', label: tr('nav.overview'), active: currentView === 'overview' },
    { id: 'usage', icon: 'usage', label: tr('nav.usage'), active: currentView === 'usage' },
    { id: 'devices', icon: 'device', label: tr('nav.devices'), active: currentView === 'devices' },
    { id: 'more', icon: 'moreHorizontal', label: tr('nav.more'), active: isMoreActive }
  ];

  const navHtml = items.map((item) => `
    <a href="${isCapable('desktopSettings') ? '#' : ''}${VIEW_PATHS[item.id] || '#'}" class="mobile-nav-item ${item.active ? 'active' : ''}" data-view="${item.id}" ${item.active ? 'aria-current="page"' : ''}>
      <span class="mobile-nav-icon">${uiIcon(item.icon)}</span>
      <span class="mobile-nav-label">${escapeHtml(item.label)}</span>
    </a>
  `).join('');
  // Only the active marker changes between frames; rewriting the whole bar on a
  // stats tick dropped the tap feedback on whichever item the user was touching.
  writeHtmlIfChanged(nav, navHtml);
}

function rowHtml(row, { showIcon = false, sub } = {}) {
  // A row with no known client falls back to the colour swatch rather than
  // collapsing the row's leading column, so the metric columns stay aligned.
  const iconId = row.client || row.key;
  const icon = showIcon && iconId
    ? `<img class="client-icon" src="${clientIconPath(iconId)}" alt="" />`
    : `<span class="swatch" style="background:${row.color}"></span>`;
  return `
    <div class="row">
      <div class="row-main">
        ${icon}
        <div class="row-copy">
          <div class="row-name">${escapeHtml(row.name)}</div>
          ${sub || row.sub ? `<div class="row-sub">${escapeHtml(sub || row.sub)}</div>` : ''}
        </div>
      </div>
      <div class="row-metrics">
        <div class="row-value">${formatNumber(row.value)}</div>
        <div class="row-cost">${formatCost(row.cost, state.prefs.currency)}</div>
      </div>
    </div>
  `;
}

function emptyHtml(key) {
  return `<div class="empty-card">${tr(key)}</div>`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function draftKeyForForm(container) {
  return String(container?.dataset?.draftKey || '').trim();
}

/**
 * Any element that owns a draft: the management `<form>`s and the two non-form
 * groups (the desktop settings stack, the transfer form) all carry
 * `data-draft-key`. The selector is a static literal so it stays trivially
 * greppable.
 */
function draftScopes(root = els.content) {
  return [...root.querySelectorAll('[data-draft-key]')];
}

/** The draft scope a control belongs to, if any. */
function draftScopeFor(target) {
  return target?.closest?.('[data-draft-key]') || null;
}

function formFieldSnapshot(form) {
  const fields = {};
  form?.querySelectorAll?.('[name]').forEach((control) => {
    const name = String(control.name || '').trim();
    if (!name || name === 'provider' || name === 'oauthSessionId') return;
    // Fluent's web components do not surface `.type`/`.value`/`.checked` the way
    // a native control does, so a switch or radio group is snapshotted by its
    // own property. Without this branch, a desktop settings draft could not
    // remember the checkbox rows it owns.
    if (control.matches('fluent-switch, fluent-checkbox')) {
      fields[name] = { checked: Boolean(control.checked) };
    } else if (control.matches('fluent-radio-group')) {
      fields[name] = { value: String(control.value ?? '') };
    } else if (control.type === 'checkbox' || control.type === 'radio') {
      fields[name] = { checked: Boolean(control.checked) };
    } else if (control.multiple) {
      fields[name] = { value: [...control.selectedOptions].map((option) => option.value) };
    } else {
      fields[name] = { value: control.value };
    }
  });
  return fields;
}

function rememberFormDraft(target) {
  if (target?.closest?.('[data-model-evidence-form], [data-monitor-field]')) return;
  const form = draftScopeFor(target);
  const key = draftKeyForForm(form);
  if (!form || !key) return;
  const hasTopUpLedger = Boolean(form.querySelector('[data-topup-ledger]'));
  const previous = state.formDrafts.get(key);
  const topUpRows = [...form.querySelectorAll('[data-topup-row]')].map((row) => ({
    id: row.getAttribute('data-topup-id') || '',
    date: row.querySelector('[data-topup-date]')?.value || '',
    amount: row.querySelector('[data-topup-amount]')?.value || ''
  }));
  state.formDrafts.set(key, {
    dirty: true,
    fields: { ...previous?.fields, ...formFieldSnapshot(form) },
    topUpRows: hasTopUpLedger ? topUpRows : (previous?.topUpRows || []),
    topUpRowsPresent: hasTopUpLedger || Boolean(previous?.topUpRowsPresent)
  });
}

function clearFormDraft(key) {
  if (key) state.formDrafts.delete(String(key));
}

function hasDirtyFormDraft(prefix) {
  return [...state.formDrafts.entries()].some(([key, draft]) => key.startsWith(prefix) && draft?.dirty);
}

function restoreFormDrafts() {
  draftScopes().forEach((scope) => {
    const draft = state.formDrafts.get(draftKeyForForm(scope));
    if (!draft?.dirty || !draft.fields) return;
    for (const control of scope.querySelectorAll('[name]')) {
      const name = String(control.name || '').trim();
      const value = draft.fields[name];
      if (!name || !value || name === 'provider' || name === 'oauthSessionId') continue;
      if (control.matches('fluent-switch, fluent-checkbox')) {
        control.checked = Boolean(value.checked);
      } else if (control.matches('fluent-radio-group')) {
        if (value.value !== undefined) setFluentRadioGroupValue(control, value.value);
      } else if (control.type === 'checkbox' || control.type === 'radio') {
        control.checked = Boolean(value.checked);
      } else if (control.multiple && Array.isArray(value.value)) {
        const selected = new Set(value.value);
        for (const option of control.options) option.selected = selected.has(option.value);
      } else if (value.value !== undefined) {
        if (control.matches('fluent-dropdown')) {
          // Only restore a value an option actually offers. A draft can outlive
          // the option it named (a device was removed, a provider was retired),
          // and `setFluentDropdownValue` deselects every option when it finds no
          // match — which would blank the control instead of leaving its default.
          const hasOption = [...control.querySelectorAll('fluent-option')]
            .some((option) => option.value === String(value.value));
          if (hasOption) setFluentDropdownValue(control, value.value);
        } else {
          control.value = value.value;
        }
      }
    }
  });
}

function rememberManagementOpener(element) {
  if (!element) return;
  for (const attribute of ['data-account-add', 'data-account-edit', 'data-subscription-add', 'data-subscription-edit', 'data-pricing-add', 'data-pricing-edit', 'data-open-compare-drawer']) {
    if (element.hasAttribute(attribute)) {
      state.managementReturnFocus = { attribute, value: element.getAttribute(attribute) || '' };
      return;
    }
  }
  const menuTrigger = element.closest('.row-action-menu')?.querySelector(':scope > summary[data-management-focus]');
  if (menuTrigger) state.managementReturnFocus = { attribute: 'data-management-focus', value: menuTrigger.dataset.managementFocus || '' };
}

function closeManagementDrawer(kind) {
  const stateKey = ({
    account: 'accountDrawerOpen',
    subscription: 'subscriptionDrawerOpen',
    pricing: 'pricingDrawerOpen',
    compare: 'modelCompareDrawerOpen'
  })[kind];
  if (!stateKey) return;
  state[stateKey] = false;
  render();
}

// Attributes that identify a control across a re-render. The first one present
// (with a value) is the fingerprint, so a menu, a dropdown or a select row is
// found again by what it *is*, not by where it sat in the list.
const IDENTITY_ATTRIBUTES = [
  'data-management-focus',
  'data-view',
  'data-select-tool',
  'data-select-device',
  'data-model-sort',
  'data-model-sort-select',
  'data-isolate-series',
  'data-compare-model',
  'data-toggle-compare-mode',
  'data-toggle-model-columns',
  'data-open-compare-drawer',
  'data-row-key',
  'data-limit-provider',
  'data-trends-device',
  'data-trends-setting',
  'data-desktop-action'
];

/** The nearest ancestor (or self) that a re-render can find again by identity. */
function identityKeyFor(element) {
  if (!element || element.nodeType !== 1) return null;
  for (const attribute of IDENTITY_ATTRIBUTES) {
    const match = element.closest(`[${attribute}]`);
    if (match) return { attribute, value: match.getAttribute(attribute) || '' };
  }
  return null;
}

/**
 * A stable descriptor for a form control, scoped to its draft form when one
 * exists. Value is the discriminative field: two same-name controls in a
 * repeated row (top-up date/amount) are told apart by the row's `data-topup-id`.
 */
function describeFormControl(element) {
  const form = draftScopeFor(element);
  const key = draftKeyForForm(form);
  if (!key) return { key: '', name: '', index: 0 };
  const controls = [...form.querySelectorAll('[name]')].filter((control) => control.name === element.name);
  const rowId = element.closest('[data-topup-id]')?.getAttribute('data-topup-id') || '';
  const indexInRow = rowId
    ? [...element.closest('[data-topup-id]').querySelectorAll('[name]')]
      .filter((control) => control.name === element.name)
      .indexOf(element)
    : 0;
  return { key, name: element.name, index: Math.max(0, controls.indexOf(element)), rowId, indexInRow };
}

function describeActiveElement(element) {
  const selection = element?.control || element;
  if (!element || element === document.body || element === document.documentElement) return null;
  const selectionSnapshot = {
    selectionStart: typeof selection.selectionStart === 'number' ? selection.selectionStart : null,
    selectionEnd: typeof selection.selectionEnd === 'number' ? selection.selectionEnd : null,
    selectionDirection: selection.selectionDirection || 'none'
  };
  // Draft forms come first: a control registered by `rememberFormDraft` may also
  // carry an identity attribute, and the form-scoped descriptor is the more
  // precise one.
  const formControl = describeFormControl(element);
  if (formControl.key) {
    if (element.matches('[data-account-provider-select]')) return { kind: 'account-provider-select', key: formControl.key };
    return {
      kind: 'form-control',
      ...formControl,
      ...selectionSnapshot
    };
  }
  // Standalone controls (e.g. `#desktop-hub-secret-input`) keep identity by `id` or `name` across frames.
  if (element.id) return { kind: 'id', id: element.id, ...selectionSnapshot };
  if (element.name) return { kind: 'named', name: element.name, ...selectionSnapshot };
  // A model can appear in the table and in a removal control at the same
  // time. Preserve the surface, then the nearest item if this one goes away.
  if (element.matches('button[data-compare-model]')) {
    const scope = element.closest('.model-compare-table') ? '.model-compare-table' : '.model-compare-bar-items';
    const selector = scope + ' button[data-compare-model]';
    return { kind: 'compare-remove', selector, model: element.dataset.compareModel,
      index: [...els.content.querySelectorAll(selector)].indexOf(element) };
  }
  if (element.matches('[data-clear-compare]')) return { kind: 'compare-clear' };
  const identity = identityKeyFor(element);
  if (identity) return { kind: 'data', attribute: identity.attribute, value: identity.value, ...selectionSnapshot };
  // A menu summary is identified by the menu it opens.
  const summary = element.closest('summary');
  if (summary) {
    const nested = identityKeyFor(summary.parentElement || summary);
    if (nested) return { kind: 'data', attribute: nested.attribute, value: nested.value };
  }
  return null;
}

function findActiveElement(snapshot) {
  if (!snapshot) return null;
  if (snapshot.kind === 'settings-heading') {
    const section = document.getElementById(snapshot.id);
    return section && !section.hidden ? section.querySelector('h2') : null;
  }
  if (snapshot.kind === 'compare-remove') {
    const buttons = [...els.content.querySelectorAll(snapshot.selector)];
    return buttons.find(button => button.dataset.compareModel === snapshot.model)
      || buttons[Math.min(snapshot.index, buttons.length - 1)]
      || findByIdentity({ attribute: 'data-compare-model', value: snapshot.model })
      || els.content.querySelector('#modelSearch');
  }
  if (snapshot.kind === 'compare-clear') {
    return els.content.querySelector('input[data-compare-model]') || els.content.querySelector('#modelSearch');
  }
  if (snapshot.kind === 'id') return document.getElementById(snapshot.id);
  if (snapshot.kind === 'named') {
    return els.content.querySelector(`[name="${CSS.escape(snapshot.name)}"]`)
      || document.querySelector(`#settingsDrawer [name="${CSS.escape(snapshot.name)}"]`);
  }
  if (snapshot.kind === 'account-provider-select') {
    return [...draftScopes()]
      .find((form) => draftKeyForForm(form) === snapshot.key)
      ?.querySelector('[data-account-provider-select]') || null;
  }
  if (snapshot.kind === 'form-control') {
    const form = [...draftScopes()]
      .find((entry) => draftKeyForForm(entry) === snapshot.key);
    if (!form) return null;
    if (snapshot.rowId) {
      const row = form.querySelector(`[data-topup-id="${CSS.escape(snapshot.rowId)}"]`);
      const control = row && [...row.querySelectorAll('[name]')]
        .filter((entry) => entry.name === snapshot.name)[snapshot.indexInRow];
      if (control) return control;
    }
    return [...form.querySelectorAll('[name]')]
      .filter((control) => control.name === snapshot.name)[snapshot.index] || null;
  }
  if (snapshot.kind === 'data') {
    return [...els.content.querySelectorAll(`[${snapshot.attribute}]`)]
      .find((element) => (element.getAttribute(snapshot.attribute) || '') === snapshot.value) || null;
  }
  return null;
}

// Nested scroll regions that a frame must not reset. `#content` is rebuilt
// wholesale, so a scroll the user made inside a table wrapper or a status list
// is lost unless it is keyed and restored with the rest of the render state.
const SCROLL_REGIONS = ['.trends-table-wrap', '.device-status-details .status-tags', '.pricing-table', '.account-list', '.table-scroll', '.model-compare-bar-items', '.chart-wrap', '.page-tabs', '.settings-section-nav'];

function captureScrollRegions() {
  const regions = [];
  for (const selector of SCROLL_REGIONS) {
    els.content.querySelectorAll(selector).forEach((element, index) => {
      if (!element.scrollTop && !element.scrollLeft) return;
      // These wrappers carry no identity attribute of their own, and there is
      // normally exactly one per view, so position among same-selector matches is
      // the stable-enough key. An identity ancestor, when there is one, is
      // preferred so a list that also reorders still restores the right wrapper.
      regions.push({
        selector,
        index,
        identity: identityKeyFor(element),
        scrollTop: element.scrollTop,
        scrollLeft: element.scrollLeft
      });
    });
  }
  return regions;
}

function restoreScrollRegions(regions) {
  for (const region of regions || []) {
    const candidates = region.identity
      ? [...els.content.querySelectorAll(region.selector)].filter((element) => (
        element.closest(`[${region.identity.attribute}]`)?.getAttribute(region.identity.attribute)
        === region.identity.value))
      : [...els.content.querySelectorAll(region.selector)];
    const target = candidates[region.identity ? 0 : region.index];
    if (!target) continue;
    target.scrollTop = region.scrollTop;
    target.scrollLeft = region.scrollLeft;
  }
}

let scrollRevision = 0;
function captureRenderState() {
  draftScopes().forEach((form) => {
    const key = draftKeyForForm(form);
    const draft = state.formDrafts.get(key);
    if (draft?.dirty) draft.fields = { ...draft.fields, ...formFieldSnapshot(form) };
  });
  const openDetails = [];
  els.content.querySelectorAll('details[open]').forEach((detail) => {
    const rowKey = detail.dataset.rowKey;
    const focusKey = detail.querySelector(':scope > summary[data-management-focus]')?.dataset?.managementFocus;
    const className = detail.className;
    if (rowKey) {
      openDetails.push({ type: 'rowKey', value: rowKey });
    } else if (focusKey) {
      openDetails.push({ type: 'focus', value: focusKey });
    } else if (className) {
      // A class-only menu is not unique (the device list has one per row), so
      // record its position among same-class menus and restore that index. The
      // old `querySelector` always reopened the *first* match, which is how an
      // expanded device menu moved to the top row after a refresh.
      const sameClass = [...els.content.querySelectorAll(`details.${className.trim().split(/\s+/).join('.')}`)];
      openDetails.push({ type: 'class', value: className, index: sameClass.indexOf(detail) });
    }
  });
  const openDropdowns = [...els.content.querySelectorAll('fluent-dropdown')]
    .map((dropdown) => ({
      dropdown,
      listbox: dropdown.listbox,
      identity: dropdown.id ? { attribute: 'id', value: dropdown.id } : identityKeyFor(dropdown)
    }))
    .filter((entry) => entry.listbox?.matches?.(':popover-open') && entry.identity);
  const active = document.activeElement;
  const mainEl = document.querySelector('.main');
  // The document scrolls on the Hub; `.main` scrolls in the desktop shell. Either
  // is user state regardless of which element owns focus: wheel/trackpad reading
  // leaves focus on `<body>`, and gating on `#content` made the position
  // unrecoverable exactly when it mattered.
  const scrolling = document.scrollingElement || null;
  const pageScrollTop = scrolling
    ? scrolling.scrollTop
    : (typeof window.scrollY === 'number' ? window.scrollY : null);
  // The section switch focuses its title. It lives inside the draft scope
  // but has no form name, so restore it by its section's stable ID.
  const section = state.presentation?.restoreSettingsHeading?.() && active?.tagName === 'H2'
    ? active.closest('.settings-sections > :not([hidden])') : null;
  return {
    active: section?.id && section.querySelector('h2') === active
      ? { kind: 'settings-heading', id: section.id } : describeActiveElement(active),
    openDetails,
    filterView: els.content.querySelector('#analysis-filter-panel:popover-open') ? lastRenderedView : null,
    openDropdowns: openDropdowns.map((entry) => entry.identity),
    scrollRegions: captureScrollRegions(),
    scrollY: pageScrollTop,
    mainScrollTop: mainEl ? mainEl.scrollTop : null
  };
}

function findByIdentity(identity) {
  if (!identity) return null;
  if (identity.attribute === 'id') return document.getElementById(identity.value);
  return [...els.content.querySelectorAll(`[${identity.attribute}]`)]
    .find((element) => (element.getAttribute(identity.attribute) || '') === identity.value) || null;
}

/**
 * Apply a scroll offset, then retry for a couple of frames while the page is
 * still shorter than the offset. A rebuild that drops content first clamps the
 * offset; the content that restores the height (history, a chart, a detail
 * document) may land a frame later, and without the retry the position is lost.
 */
function restoreScrollOffset(read, write, top, isCurrent, attempts = 2, revision = scrollRevision) {
  if (isCurrent ? !isCurrent() : revision !== scrollRevision) return;
  write(top);
  if (attempts <= 0 || typeof requestAnimationFrame !== 'function') return;
  // Only a clamped write needs a retry. Re-applying an offset that already landed
  // would fight a user who starts scrolling on the next frame.
  const clamped = read();
  if (Math.abs(clamped - top) <= 1) return;
  requestAnimationFrame(() => {
    if (Math.abs(read() - clamped) > 1) return;
    restoreScrollOffset(read, write, top, isCurrent, attempts - 1, revision);
  });
}

function restoreRenderState(snapshot) {
  scrollRevision++;
  finishFluentRender(els.content, state.prefs.view, snapshot?.quiet);
  restoreFormDrafts();
  const remoteSecretInput = els.content.querySelector('[data-hub-secret-input]');
  if (remoteSecretInput && state.hubSecretDraft) remoteSecretInput.value = state.hubSecretDraft;
  els.content.querySelectorAll('[data-web-settings-form]').forEach(syncWebSettingsFormState);
  // Reopen the dropdowns that were open *before* the rebuild. `showPopover()`
  // re-attaches the same listbox implementation, so the selection popover does
  // not use the generic `setFluentDropdownValue` path.
  // Reopening is best-effort: a dropdown whose options vanished with the frame is
  // simply not restored.
  if (snapshot?.filterView && snapshot.filterView === state.prefs.view) {
    const panel = els.content.querySelector('#analysis-filter-panel[popover]');
    if (panel) {
      panel.dataset.resumed = '';
      panel.showPopover({ source: els.content.querySelector('[data-analysis-toggle]') });
    }
  }
  for (const identity of snapshot?.openDropdowns || []) {
    const dropdown = findByIdentity(identity);
    const listbox = dropdown?.listbox;
    try {
      if (listbox && !listbox.matches(':popover-open')) listbox.showPopover();
    } catch (_) {
      // A popover without a valid DOM anchor throws; the dropdown stays closed.
    }
  }
  if (Array.isArray(snapshot?.openDetails)) {
    snapshot.openDetails.forEach((entry) => {
      let match = null;
      if (entry.type === 'rowKey') {
        match = els.content.querySelector(`details[data-row-key="${CSS.escape(entry.value)}"]`);
      } else if (entry.type === 'focus') {
        match = els.content.querySelector(`details:has(> summary[data-management-focus="${CSS.escape(entry.value)}"])`);
      } else if (entry.type === 'class') {
        const sameClass = [...els.content.querySelectorAll(`details.${entry.value.trim().split(/\s+/).join('.')}`)];
        match = sameClass[Number.isInteger(entry.index) ? entry.index : 0] || sameClass[0] || null;
      }
      // Assign only when it actually changed: setting `.open = true` on an
      // already-open element fires a `toggle` event, and the tree's `toggle`
      // listener replays the row's entrance animation — a re-render would
      // re-animate every expanded row. The `data-restored-open` marker tells
      // that listener this open is a snapshot restore, not a user opening.
      if (match && !match.open) {
        match.dataset.restoredOpen = '1';
        match.open = true;
      }
    });
  }
  const active = findActiveElement(snapshot?.active);
  if (active && !active.disabled) {
    active.focus({ preventScroll: true });
    const selection = active.control || active;
    if (typeof snapshot.active.selectionStart === 'number'
      && typeof selection.setSelectionRange === 'function') {
      try {
        selection.setSelectionRange(snapshot.active.selectionStart, snapshot.active.selectionEnd, snapshot.active.selectionDirection);
      } catch (_) {
        // Some input types reject selection ranges; focus preservation still applies.
      }
    }
  }
  if (typeof snapshot?.scrollY === 'number') {
    const scrolling = document.scrollingElement || null;
    const read = () => (scrolling ? scrolling.scrollTop : window.scrollY);
    const write = (top) => {
      if (typeof window.scrollTo === 'function') window.scrollTo({ top, behavior: 'auto' });
      else if (scrolling) scrolling.scrollTop = top;
    };
    restoreScrollOffset(read, write, snapshot.scrollY);
  }
  if (typeof snapshot?.mainScrollTop === 'number') {
    const mainEl = document.querySelector('.main');
    if (mainEl) {
      const page = presentation().readingScroll?.(state.prefs.view, state.prefs.usageTab, snapshot.quiet);
      restoreScrollOffset(() => mainEl.scrollTop, (top) => { mainEl.scrollTop = top; },
        page?.reset ? 0 : snapshot.mainScrollTop, page?.isCurrent);
    }
  }
  restoreScrollRegions(snapshot?.scrollRegions);
  const managementDialog = els.content.querySelector('.management-drawer:not(.hidden) [role="dialog"]');
  if (managementDialog && !managementDialog.contains(document.activeElement)) {
    (managementDialog.querySelector('input:not([type="hidden"]), textarea, fluent-text-input, fluent-dropdown, button, fluent-button') || managementDialog).focus({ preventScroll: true });
  } else if (!managementDialog && state.managementReturnFocus) {
    const { attribute, value } = state.managementReturnFocus;
    const target = [...els.content.querySelectorAll(`[${attribute}]`)].find((item) => item.getAttribute(attribute) === value);
    state.managementReturnFocus = null;
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }
}

function syncWebSettingsFormState(form) {
  if (!form) return;
  const values = {
    language: state.prefs.language || 'auto',
    theme: state.prefs.theme || 'system',
    reduceMotion: state.prefs.reduceMotion || 'system',
    currency: state.prefs.currency || 'USD',
    homeLimitAccountCount: String(clampHomeLimitAccountCount(state.prefs.homeLimitAccountCount, 3)),
    secret: state.secret || ''
  };
  const dirty = Object.entries(values).some(([name, expected]) => {
    const control = form.querySelector(`[name="${name}"]`);
    if (!control) return false;
    const actual = name === 'homeLimitAccountCount'
      ? String(clampHomeLimitAccountCount(control.value, 3))
      : String(control.value ?? '');
    return actual !== String(expected);
  });
  const submit = form.querySelector('[data-settings-submit]');
  if (submit) submit.disabled = !dirty;
  form.toggleAttribute('data-dirty', dirty);
  if (!dirty) clearFormDraft('preferences');
}

function segButtons(options, current, groupName) {
  return options.map(([value, label]) => {
    const selected = String(current) === String(value);
    const id = `choice-${groupName}-${String(value).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
    return `<label class="choice-option${selected ? ' selected' : ''}" for="${id}">
      <fluent-radio id="${id}" value="${escapeHtml(value)}" aria-labelledby="${id}-label"${selected ? ' checked' : ''}></fluent-radio>
      <span id="${id}-label">${escapeHtml(label)}</span>
    </label>`;
  }).join('');
}

function loadingHtml() {
  return `<fluent-spinner size="small">${tr('loading')}</fluent-spinner><div class="loading-stack" aria-live="polite"><div class="skeleton skeleton-title"></div><div class="skeleton-grid"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div><div class="skeleton skeleton-panel"></div><span class="muted tiny">${tr('loading')}</span></div>`;
}

function managementError(title, error, retryAction) {
  const isHubUnconfigured = error?.code === 'hub_not_configured'
    || error?.code === 'hub_secret_not_configured'
    || String(error?.message || '').toLowerCase().includes('hub is not configured');

  if (isHubUnconfigured) {
    return `
      <section class="panel empty-card" style="text-align:center;padding:48px 24px;display:flex;flex-direction:column;align-items:center;gap:12px;">
        <div class="empty-kicker muted tiny" style="text-transform:uppercase;letter-spacing:0.05em;font-weight:600;">${escapeHtml(title)}</div>
        <h2 style="margin:0;font-size:18px;">${escapeHtml(tr('desktop.settings.hubClient'))}</h2>
        <p class="muted" style="max-width:440px;margin:0;font-size:13px;line-height:1.5;">${escapeHtml(tr('desktop.settings.hubSecretHint'))}</p>
        <div style="margin-top:8px;">
          <fluent-button appearance="primary" type="button" class="primary-btn" data-jump-view="settings">${escapeHtml(tr('nav.settings'))}</fluent-button>
        </div>
      </section>
    `;
  }

  return `<section class="error-card"><div class="error-kicker">${escapeHtml(title)}</div><h2>${escapeHtml(tr('error.title'))}</h2><p>${escapeHtml(error?.message || tr('error.generic'))}</p><fluent-button appearance="primary" type="button" class="primary-btn" data-management-retry="${retryAction}">${tr('actions.retry')}</fluent-button></section>`;
}

function renderHero() {
  const onHome = state.prefs.view === 'overview';
  if (els.heroStrip) {
    els.heroStrip.classList.toggle('hidden', !onHome);
  }
  if (!onHome) return;
  const period = activePeriod();
  const stats = viewStats();
  const tokens = period.totalTokens || 0;
  // Both period-scoped cards name their window. Without this the card read
  // "Tokens 731亿" while 累计 was selected, and every reader supplied "today".
  const scopeLabel = tr(`period.${selectedScopeKey()}`);
  for (const scope of els.heroScopes || []) {
    if (scope.textContent !== scopeLabel) scope.textContent = scopeLabel;
  }
  // The footnote explains the headline instead of restating it, because the headline
  // is not what a reader assumes. Two facts do the explaining:
  //
  // 1. A cache re-read counts as a token here, matching tokscale and the harness that
  //    reported it. An agentic tool re-reads its whole context on every step, so cache
  //    reads are routinely 95%+ of a day's figure; the "new" consumption is input +
  //    output. Without the share, a 27亿 day reads as a counting bug instead of as a
  //    measurement definition.
  // 2. 累计 also takes every archived session — usage whose source tool was deleted.
  //    That share cannot be proven from disk, so it has to be named.
  const cacheRead = Math.max(0, Math.round(Number(period.cacheReadTokens) || 0));
  const archived = Math.max(0, Math.round(Number(period.archivedTokens) || 0));
  const notes = [];
  if (tokens > 0 && cacheRead > 0) {
    notes.push(tr('stats.cacheReadShare', { percent: Math.round((cacheRead / tokens) * 1000) / 10 }));
  }
  if (archived > 0) notes.push(tr('stats.archived', { value: formatCompact(archived) }));
  const heroNote = notes.join(' · ');
  for (const note of els.heroNotes || []) {
    if (note.textContent !== heroNote) note.textContent = heroNote;
    if (note.hidden !== (heroNote === '')) note.hidden = heroNote === '';
  }
  // The exact figure is always available on hover; the narrow hero card only
  // fits the compact form.
  els.totalTokens.textContent = period.unresolved ? '—' : formatCompact(tokens);
  els.totalTokens.title = period.unresolved ? '' : formatNumber(tokens);
  const missingCost = state.presentation?.reportedCosts && period.costUsd == null;
  els.totalCost.textContent = period.unresolved || missingCost ? '—' : formatCost(period.costUsd || 0, state.prefs.currency);
  els.deviceCount.textContent = formatNumber(stats?.devices?.length || 0);
}




function formatSubscriptionMoney(amountMinor, currency) {
  const code = ['USD', 'CNY', 'TWD', 'HKD'].includes(String(currency || '').toUpperCase())
    ? String(currency).toUpperCase()
    : 'USD';
  try {
    return new Intl.NumberFormat(state.locale, { style: 'currency', currency: code }).format(Number(amountMinor || 0) / 100);
  } catch {
    return `${(Number(amountMinor || 0) / 100).toFixed(2)} ${code}`;
  }
}

function subscriptionToday() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function nextSubscriptionRenewal(record) {
  if (!record || record.kind === 'topup' || record.autoRenew === false) return '';
  const today = subscriptionToday();
  const override = String(record.nextRenewalOverride || '');
  if (override >= today) return override;
  const start = String(record.startDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return '';
  const [year, month, day] = start.split('-').map(Number);
  const step = Math.max(1, Number(record.intervalCount || 1)) * (record.interval === 'year' ? 12 : 1);
  const todayDate = new Date(`${today}T00:00:00Z`);
  let index = Math.max(0, ((todayDate.getUTCFullYear() - year) * 12 + todayDate.getUTCMonth() + 1 - month) / step | 0);
  const candidate = () => {
    const total = (year * 12) + (month - 1) + index * step;
    const nextYear = Math.floor(total / 12);
    const nextMonth = total % 12;
    const maxDay = new Date(Date.UTC(nextYear, nextMonth + 1, 0)).getUTCDate();
    return `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-${String(Math.min(day, maxDay)).padStart(2, '0')}`;
  };
  let result = candidate();
  while (result < today) {
    index += 1;
    result = candidate();
  }
  return result;
}

function subscriptionRecords() {
  return Array.isArray(state.subscriptions?.subscriptions) ? state.subscriptions.subscriptions : [];
}

function subscriptionMonthlyTotals(records) {
  const totals = {};
  const month = subscriptionToday().slice(0, 7);
  for (const record of records) {
    if (record?.endDate && String(record.endDate) <= subscriptionToday()) continue;
    let minor = Number(record.amountMinor || 0);
    if (record.kind === 'topup') {
      minor = (record.topUps || [])
        .filter((entry) => String(entry?.date || '').startsWith(month))
        .reduce((sum, entry) => sum + Number(entry?.amountMinor || 0), 0);
    } else if (record.interval === 'year') {
      minor /= Math.max(1, Number(record.intervalCount || 1) * 12);
    } else {
      minor /= Math.max(1, Number(record.intervalCount || 1));
    }
    const currency = String(record.currency || 'USD').toUpperCase();
    totals[currency] = (totals[currency] || 0) + minor;
  }
  return totals;
}

function subscriptionField(record, key, fallback = '') {
  const value = record?.[key];
  return escapeHtml(value === undefined || value === null ? fallback : value);
}

function subscriptionTopUpRows(record, draft, enabled) {
  if (!enabled) return [];
  if (draft?.dirty && draft.topUpRowsPresent) {
    return Array.isArray(draft.topUpRows) ? draft.topUpRows : [];
  }
  const rows = Array.isArray(record?.topUps)
    ? record.topUps.map((entry, index) => ({
      id: String(entry?.id || `top_existing_${index}`),
      date: String(entry?.date || ''),
      amount: Number.isFinite(Number(entry?.amountMinor)) ? (Number(entry.amountMinor) / 100).toFixed(2) : ''
    }))
    : [];
  return rows.length ? rows : [{ id: 'top_new_0', date: '', amount: '' }];
}

function subscriptionTopUpRowHtml(row) {
  const id = String(row?.id || `top_${Date.now()}`);
  const date = escapeHtml(row?.date || '');
  const amount = escapeHtml(row?.amount ?? '');
  return `<div class="topup-row" data-topup-row data-topup-id="${escapeHtml(id)}">
    <label class="field"><span>${tr('subscriptions.topupDate')}</span><input name="topupDate_${escapeHtml(id)}" data-topup-date type="date" value="${date}" /></label>
    <label class="field"><span>${tr('subscriptions.topupAmount')}</span><input name="topupAmount_${escapeHtml(id)}" data-topup-amount type="number" min="0" step="0.01" value="${amount}" /></label>
    <fluent-button appearance="transparent" type="button" class="ghost-btn topup-remove" data-topup-remove>${tr('subscriptions.topupRemove')}</fluent-button>
  </div>`;
}

function renderSubscriptions() {
  if (state.subscriptionsLoading && !state.subscriptions) return loadingHtml();
  if (state.subscriptionsError && !state.subscriptions) {
    return managementError(tr('subscriptions.title'), state.subscriptionsError, 'subscriptions-retry');
  }
  const records = subscriptionRecords();
  const totals = subscriptionMonthlyTotals(records);
  const editing = records.find((record) => record.id === state.subscriptionEditId) || null;
  const canManage = state.authorization?.authenticated === true;
  const subscriptionDraftKey = `subscription:${state.subscriptionEditId || 'new'}`;
  const subscriptionDraft = state.formDrafts.get(subscriptionDraftKey);
  const draftKind = subscriptionDraft?.dirty ? String(subscriptionDraft.fields?.kind?.value || '') : '';
  const formKind = draftKind === 'topup' || (!draftKind && editing?.kind === 'topup') ? 'topup' : 'subscription';
  const formIsTopUp = formKind === 'topup';
  const topUpRows = subscriptionTopUpRows(editing, subscriptionDraft, formIsTopUp);
  const firstTopUp = topUpRows[0] || null;
  const amount = formIsTopUp
    ? Number(firstTopUp?.amount || 0)
    : Number(editing?.amountMinor || 0) / 100;
  const summary = Object.entries(totals).length
    ? Object.entries(totals).map(([currency, minor]) => `<div class="summary-chip"><span class="summary-label">${escapeHtml(tr('subscriptions.monthly'))} · ${currency}</span><strong>${escapeHtml(formatSubscriptionMoney(minor, currency))}</strong></div>`).join('')
    : `<div class="summary-chip"><span class="summary-label">${tr('subscriptions.monthly')}</span><strong>—</strong></div>`;
  const conflictNotice = state.subscriptionsConflict
    ? `<div class="notice warn management-conflict" role="alert"><span>${escapeHtml(tr('subscriptions.conflict'))}</span><fluent-button appearance="transparent" type="button" class="ghost-btn" data-subscription-reload-latest>${tr('subscriptions.reloadLatest')}</fluent-button></div>`
    : '';
  const list = records.length
    ? `<div class="management-list">${records.map((record) => {
      const topUp = record.kind === 'topup';
      const renewal = nextSubscriptionRenewal(record);
      const detail = [
        record.planName || '',
        record.binding?.accountEmail || '',
        topUp ? tr('subscriptions.topup') : (record.interval === 'year' ? tr('subscriptions.yearly') : tr('subscriptions.monthly')),
        renewal ? `${tr('subscriptions.next')} ${renewal}` : ''
      ].filter(Boolean).join(' · ');
      const recordAmount = topUp
        ? (record.topUps || []).reduce((sum, entry) => sum + Number(entry?.amountMinor || 0), 0)
        : Number(record.amountMinor || 0);
      return `<article class="management-row ${record.id === state.subscriptionEditId && state.subscriptionDrawerOpen ? 'is-editing' : ''}">
        <div class="row-main">
          <span class="management-icon">${uiIcon(topUp ? 'arrowUpRight' : 'refresh')}</span>
          <div class="row-copy"><div class="row-name">${escapeHtml(record.provider || tr('subscriptions.untitled'))}</div><div class="row-sub">${escapeHtml(detail || tr('subscriptions.noDetails'))}</div></div>
        </div>
        <div class="row-metrics"><div class="row-value">${escapeHtml(formatSubscriptionMoney(recordAmount, record.currency))}</div><div class="row-cost">${escapeHtml(record.currency || 'USD')}</div></div>
        ${canManage ? `<details class="row-action-menu"><summary aria-haspopup="menu" aria-label="${escapeHtml(tr('actions.more'))}" data-management-focus="subscription-${escapeHtml(record.id)}">${uiIcon('moreHorizontal')}</summary><div class="row-action-popover"><fluent-button appearance="transparent" type="button" data-subscription-edit="${escapeHtml(record.id)}">${tr('actions.edit')}</fluent-button><fluent-button appearance="transparent" type="button" class="danger-btn" data-subscription-delete="${escapeHtml(record.id)}">${tr('actions.delete')}</fluent-button></div></details>` : ''}
      </article>`;
    }).join('')}</div>`
    : emptyHtml('subscriptions.empty');
  const form = `<form class="management-form" data-subscription-form data-draft-key="${escapeHtml(subscriptionDraftKey)}">
    <div class="form-section-head"><div><p class="muted tiny">${tr('subscriptions.formHint')}</p></div></div>
    <div class="form-grid">
      <fluent-text-input class="field" name="provider" required value="${subscriptionField(editing, 'provider')}" placeholder="codex">${tr('subscriptions.provider')}</fluent-text-input>
      <label class="field"><span>${tr('subscriptions.kind')}</span><fluent-dropdown name="kind" data-subscription-kind><fluent-listbox><fluent-option value="subscription"${!formIsTopUp ? ' selected' : ''}>${tr('subscriptions.plan')}</fluent-option><fluent-option value="topup"${formIsTopUp ? ' selected' : ''}>${tr('subscriptions.topup')}</fluent-option></fluent-listbox></fluent-dropdown></label>
      <fluent-text-input class="field" name="planName" value="${subscriptionField(editing, 'planName')}" placeholder="Pro">${tr('subscriptions.planName')}</fluent-text-input>
      ${!formIsTopUp ? `<label class="field"><span>${tr('subscriptions.amount')}</span><input name="amount" type="number" min="0" step="0.01" value="${escapeHtml(amount || '')}" required /></label>` : ''}
      <label class="field"><span>${tr('subscriptions.currency')}</span><fluent-dropdown name="currency"><fluent-listbox>${['USD', 'CNY', 'TWD', 'HKD'].map((code) => `<fluent-option value="${code}"${(editing?.currency || 'USD') === code ? ' selected' : ''}>${code}</fluent-option>`).join('')}</fluent-listbox></fluent-dropdown></label>
      <label class="field"><span>${tr('subscriptions.interval')}</span><fluent-dropdown name="interval"><fluent-listbox><fluent-option value="month"${editing?.interval !== 'year' ? ' selected' : ''}>${tr('subscriptions.monthly')}</fluent-option><fluent-option value="year"${editing?.interval === 'year' ? ' selected' : ''}>${tr('subscriptions.yearly')}</fluent-option></fluent-listbox></fluent-dropdown></label>
      <label class="field"><span>${tr('subscriptions.intervalCount')}</span><input name="intervalCount" type="number" min="1" max="24" step="1" value="${subscriptionField(editing, 'intervalCount', '1')}" /></label>
      ${formIsTopUp ? `<div class="field field-wide topup-ledger" data-topup-ledger><div class="topup-ledger-head"><span>${tr('subscriptions.topupLedger')}</span><fluent-button appearance="transparent" type="button" class="ghost-btn" data-topup-add>${tr('subscriptions.topupAdd')}</fluent-button></div>${topUpRows.map(subscriptionTopUpRowHtml).join('')}</div>` : `<label class="field"><span>${tr('subscriptions.startDate')}</span><input name="startDate" type="date" value="${subscriptionField(editing, 'startDate')}" /></label>`}
      <label class="field"><span>${tr('subscriptions.nextRenewal')}</span><input name="nextRenewalOverride" type="date" value="${subscriptionField(editing, 'nextRenewalOverride')}" /></label>
      <label class="field"><span>${tr('subscriptions.endDate')}</span><input name="endDate" type="date" value="${subscriptionField(editing, 'endDate')}" /></label>
      <fluent-text-input class="field" name="accountEmail" type="email" value="${subscriptionField(editing?.binding, 'accountEmail')}">${tr('subscriptions.accountEmail')}</fluent-text-input>
      <fluent-text-input class="field" name="profileName" value="${subscriptionField(editing?.binding, 'profileName')}">${tr('subscriptions.profileName')}</fluent-text-input>
      <fluent-text-input class="field field-wide" name="note" value="${subscriptionField(editing, 'note')}">${tr('subscriptions.note')}</fluent-text-input>
    </div>
    <label class="check-row"><input name="autoRenew" type="checkbox"${editing?.autoRenew !== false ? ' checked' : ''} /><span>${tr('subscriptions.autoRenew')}</span></label>
    <div class="drawer-actions management-form-actions"><fluent-button appearance="transparent" type="button" class="ghost-btn" data-subscription-reset>${tr('actions.cancel')}</fluent-button><fluent-button appearance="primary" type="submit" class="primary-btn"${state.subscriptionsSaving ? ' disabled' : ''}>${state.subscriptionsSaving ? tr('actions.saving') : tr('actions.save')}</fluent-button></div>
  </form>`;
  const addAction = canManage
    ? `<fluent-button appearance="primary" type="button" class="primary-btn" data-subscription-add>${tr('subscriptions.add')}</fluent-button>`
    : '';
  const management = canManage
    ? `<div class="drawer management-drawer${state.subscriptionDrawerOpen ? '' : ' hidden'}" data-management-drawer="subscription" aria-hidden="${state.subscriptionDrawerOpen ? 'false' : 'true'}">
        <div class="drawer-backdrop" data-close-management-drawer></div>
        <aside class="drawer-panel management-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="subscription-form-title" tabindex="-1">
          <header class="drawer-head"><div><h2 id="subscription-form-title">${editing ? tr('subscriptions.edit') : tr('subscriptions.add')}</h2><p class="muted tiny">${tr('subscriptions.formHint')}</p></div><fluent-button appearance="transparent" icon-only type="button" class="icon-btn" data-close-management-drawer aria-label="${tr('actions.close')}"><span class="ui-icon-slot" data-ui-icon="close"></span></fluent-button></header>
          <div class="drawer-body">${form}</div>
        </aside>
      </div>`
    : '';
  return `${conflictNotice}<div class="settings-section-toolbar">${addAction}</div><div class="summary-grid subscription-summary">${summary}</div>${list}${management}`;
}

function renderPricing() {
  if (state.pricingLoading && !state.pricing) return loadingHtml();
  if (state.pricingError && !state.pricing) return managementError(tr('pricing.title'), state.pricingError, 'pricing-retry');
  const entries = Array.isArray(state.pricing) ? state.pricing : [];
  const formatPrice = (value) => new Intl.NumberFormat(state.locale, { maximumFractionDigits: 6 }).format(Number(value || 0));
  const rows = entries.length
    ? `<div class="pricing-table" role="table" aria-label="${escapeHtml(tr('pricing.title'))}">
        <div class="pricing-table-head" role="row"><span role="columnheader">${tr('pricing.model')}</span><span role="columnheader">${tr('pricing.input')}</span><span role="columnheader">${tr('pricing.output')}</span><span role="columnheader">${tr('pricing.cacheRead')}</span><span role="columnheader">${tr('pricing.cacheWrite')}</span><span role="columnheader"></span></div>
        ${entries.map((entry) => `<div class="pricing-row" role="row">
          <div class="pricing-model" role="cell"><strong>${escapeHtml(entry.model)}</strong><span class="row-sub">${escapeHtml(entry.source || '')}${entry.updatedAt ? ` · ${escapeHtml(entry.updatedAt)}` : ''}</span></div>
          <span class="pricing-value" role="cell" data-label="${escapeHtml(tr('pricing.input'))}">${formatPrice(entry.inputPricePerMillion)}</span>
          <span class="pricing-value" role="cell" data-label="${escapeHtml(tr('pricing.output'))}">${formatPrice(entry.outputPricePerMillion)}</span>
          <span class="pricing-value" role="cell" data-label="${escapeHtml(tr('pricing.cacheRead'))}">${formatPrice(entry.cacheReadPricePerMillion)}</span>
          <span class="pricing-value" role="cell" data-label="${escapeHtml(tr('pricing.cacheWrite'))}">${formatPrice(entry.cacheWritePricePerMillion)}</span>
          <details class="row-action-menu" role="cell"><summary aria-haspopup="menu" aria-label="${escapeHtml(tr('actions.more'))}" data-management-focus="pricing-${escapeHtml(entry.model)}">${uiIcon('moreHorizontal')}</summary><div class="row-action-popover"><fluent-button appearance="transparent" type="button" data-pricing-edit="${escapeHtml(entry.model)}">${tr('actions.edit')}</fluent-button><fluent-button appearance="transparent" type="button" data-pricing-upstream="${escapeHtml(entry.model)}">${tr('pricing.fetch')}</fluent-button></div></details>
        </div>`).join('')}
      </div>`
    : emptyHtml('pricing.empty');
  const editing = entries.find((entry) => entry.model === state.pricingEditModel) || null;
  const addAction = `<fluent-button appearance="primary" type="button" class="primary-btn" data-pricing-add>${tr('pricing.add')}</fluent-button>`;
  const actions = `<div class="pricing-toolbar"><span class="muted tiny">${tr('pricing.hint')}</span><div class="pricing-toolbar-actions"><fluent-button appearance="transparent" type="button" class="ghost-btn" data-pricing-refresh-all>${tr('pricing.refreshAll')}</fluent-button>${addAction}</div></div>`;
  const drawer = state.pricingDrawerOpen
    ? `<div class="drawer management-drawer" data-management-drawer="pricing" aria-hidden="false">
        <div class="drawer-backdrop" data-close-management-drawer></div>
        <aside class="drawer-panel management-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="pricing-form-title" tabindex="-1">
          <header class="drawer-head"><div><h2 id="pricing-form-title">${editing ? tr('actions.edit') : tr('pricing.add')}</h2><p class="muted tiny">${tr('pricing.hint')}</p></div><fluent-button appearance="transparent" icon-only type="button" class="icon-btn" data-close-management-drawer aria-label="${tr('actions.close')}"><span class="ui-icon-slot" data-ui-icon="close"></span></fluent-button></header>
          <div class="drawer-body">${pricingForm(editing)}</div>
        </aside>
      </div>`
    : '';
  return `${actions}${rows}${drawer}`;
}

function pricingForm(entry) {
  const model = entry?.model || '';
  const value = (field) => escapeHtml(entry?.[field] ?? '');
  const draftKey = `pricing:${model || 'new'}`;
  return `<form class="pricing-form" data-pricing-form data-pricing-model="${escapeHtml(model)}" data-draft-key="${escapeHtml(draftKey)}">
    <div class="pricing-form-head"><div><h3>${escapeHtml(model || tr('pricing.newModel'))}</h3><p class="muted tiny">${entry?.source ? `${escapeHtml(entry.source)} · ${escapeHtml(entry.updatedAt || '')}` : tr('pricing.formHint')}</p></div>${entry ? `<fluent-button appearance="transparent" type="button" class="ghost-btn" data-pricing-upstream="${escapeHtml(model)}">${tr('pricing.fetch')}</fluent-button>` : ''}</div>
    <div class="form-grid pricing-grid">
      <label class="field${entry ? '' : ' field-wide'}"><span>${tr('pricing.model')}</span><input name="model" required value="${escapeHtml(model)}" placeholder="gpt-5"${entry ? ' readonly' : ''} /></label>
      <label class="field"><span>${tr('pricing.input')}</span><input name="inputPricePerMillion" type="number" min="0" step="any" required value="${value('inputPricePerMillion')}" /></label>
      <label class="field"><span>${tr('pricing.output')}</span><input name="outputPricePerMillion" type="number" min="0" step="any" required value="${value('outputPricePerMillion')}" /></label>
      <label class="field"><span>${tr('pricing.cacheRead')}</span><input name="cacheReadPricePerMillion" type="number" min="0" step="any" required value="${value('cacheReadPricePerMillion')}" /></label>
      <label class="field"><span>${tr('pricing.cacheWrite')}</span><input name="cacheWritePricePerMillion" type="number" min="0" step="any" required value="${value('cacheWritePricePerMillion')}" /></label>
    </div>
    <div class="drawer-actions management-form-actions"><fluent-button appearance="transparent" type="button" class="ghost-btn" data-close-management-drawer>${tr('actions.cancel')}</fluent-button><fluent-button appearance="primary" type="submit" class="primary-btn"${state.pricingSaving ? ' disabled' : ''}>${state.pricingSaving ? tr('actions.saving') : tr('actions.save')}</fluent-button></div>
  </form>`;
}

// The 消费 section body: the subscriptions/pricing tablist and its panel. It
// lives in app.js because those renderers read the app's ledger state; the
// Management page receives the rendered body.
function renderConsumptionSection() {
  const owner = state.authorization?.authenticated === true;
  const pricingVisible = state.authorization?.capabilities?.pricing !== false && owner;
  const current = state.prefs.managementTab === 'pricing' && pricingVisible ? 'pricing' : 'subscriptions';
  if (state.prefs.managementTab !== current) state.prefs.managementTab = current;
  const body = current === 'pricing' ? renderPricing() : renderSubscriptions();
  return `<tm-tablist class="page-tabs" aria-label="${escapeHtml(tr('management.section.consumption'))}" role="tablist">
    <fluent-tab id="management-tab-subscriptions" role="tab" aria-controls="management-tabpanel" aria-selected="${current === 'subscriptions' ? 'true' : 'false'}" class="page-tab${current === 'subscriptions' ? ' active' : ''}" data-management-tab="subscriptions">${escapeHtml(tr('management.tabs.subscriptions'))}</fluent-tab>
    ${pricingVisible ? `<fluent-tab id="management-tab-pricing" role="tab" aria-controls="management-tabpanel" aria-selected="${current === 'pricing' ? 'true' : 'false'}" class="page-tab${current === 'pricing' ? ' active' : ''}" data-management-tab="pricing">${escapeHtml(tr('management.tabs.pricing'))}</fluent-tab>` : ''}
  </tm-tablist>
  <section class="management-tabpanel" id="management-tabpanel" role="tabpanel" aria-labelledby="management-tab-${current}" tabindex="0">${body}</section>`;
}

function settingsOptionList(options, selected) {
  return `<fluent-listbox>${options.map(([value, label]) => `<fluent-option value="${escapeHtml(value)}"${String(value) === String(selected) ? ' selected' : ''}>${escapeHtml(label)}</fluent-option>`).join('')}</fluent-listbox>`;
}


async function saveWebSettingsForm(form) {
  const values = new FormData(form);
  const previousLanguage = state.prefs.language || 'auto';
  const previousCurrency = state.prefs.currency || 'USD';
  const previousHomeLimit = state.prefs.homeLimitAccountCount;
  state.prefs.language = String(values.get('language') || 'auto');
  state.prefs.theme = String(values.get('theme') || 'system');
  state.prefs.currency = String(values.get('currency') || 'USD');
  if (!isCapable('desktopSettings')) state.prefs.reduceMotion = String(values.get('reduceMotion') || 'system');
  // On desktop the quota-count control lives in the desktop group; reading the
  // absent field here would reset it to the default on every language or theme save.
  if (!isCapable('desktopSettings')) {
    state.prefs.homeLimitAccountCount = clampHomeLimitAccountCount(values.get('homeLimitAccountCount'), 3);
  }
  savePrefs({
    language: state.prefs.language,
    theme: state.prefs.theme,
    reduceMotion: state.prefs.reduceMotion,
    currency: state.prefs.currency,
    homeLimitAccountCount: state.prefs.homeLimitAccountCount
  });
  clearFormDraft('preferences');
  const nextSecret = String(values.get('secret') || '').trim();
  const secretChanged = nextSecret !== state.secret;
  const localeChanged = previousLanguage !== state.prefs.language || previousCurrency !== state.prefs.currency;
  const homeLimitChanged = previousHomeLimit !== state.prefs.homeLimitAccountCount;
  if (!isCapable('desktopSettings')) syncFluentMotion(state.prefs.reduceMotion || 'system');
  await runThemeTransition({
    targetTheme: resolveEffectiveTheme(state.prefs.theme),
    apply: () => {
      applyTheme();
      if (localeChanged) applyLocale();
      else if (homeLimitChanged) render();
    },
    onFinish: () => renderDeferred()
  });
  if (secretChanged) {
    const ok = await tryConnect(nextSecret, true, { persist: true });
    if (!ok) return false;
  }
  showToast(tr('toast.saved'));
  return true;
}

async function signOutFromHub() {
  try {
    await logout();
  } catch (_) {
    // A failed server-side logout must still clear this browser's copy; the
    // device list on another session remains the recovery path.
  }
  try { await clearSecret(); } catch (_) { /* best effort */ }
  statsDetails.clear();
  state.statsFrameVersion = (state.statsFrameVersion || 0) + 1;
  state.statsRequest = null;
  state.stats = null;
  state.history = null;
  state.historyStale = false;
  state.secret = '';
  state.session = null;
  state.sessions = null;
  if (state.stopStream) state.stopStream();
  state.stopStream = null;
  setStreamStatus('offline');
  showAuth(true);
}

async function revokeDeviceSession(sessionId) {
  if (!sessionId) return;
  if (!(await confirmAction(tr('settings.sessionRevokeConfirm')))) return;
  try {
    if (state.secret) {
      await fetchJson(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
        secret: state.secret,
        method: 'DELETE'
      });
    } else {
      await revokeSession(sessionId);
    }
    if (state.session?.id === sessionId) {
      await signOutFromHub();
      return;
    }
    await loadSessions();
  } catch (error) {
    showToast(error?.message || tr('error.generic'));
  }
}

async function revokeAllDeviceSessions() {
  if (!(await confirmAction(tr('settings.sessionRevokeAllConfirm')))) return;
  try {
    if (state.secret) {
      await fetchJson('/api/auth/logout-all', { secret: state.secret, method: 'POST' });
    } else {
      await logoutAll();
    }
  } catch (error) {
    showToast(error?.message || tr('error.generic'));
    return;
  }
  await signOutFromHub();
}




function trendValue(value, metric) {
  if (metric === 'cost') return Number(value?.cost ?? value ?? 0);
  if (metric === 'activeTime') return Number(value?.activeTimeMs || 0);
  return Number(value?.tokens ?? value ?? 0);
}

function formatTrendValue(value, metric) {
  return metric === 'cost'
    ? formatCost(value, state.prefs.currency)
    : metric === 'activeTime'
      ? formatDuration(value)
      : formatNumber(value);
}


// A "quiet" render is one the user did not ask for: an SSE/stats frame, a
// settings push, a history or management request settling. Those may need to
// rebuild the DOM, but they must never do it while the user has a transient
// control open (a Fluent dropdown popover, a dirty form) — replacing the DOM
// closes the dropdown and snaps a half-typed value back. Each quiet render is
// deferred to `renderPending` and retried once the interaction ends.
const DEFERRED_RENDER_EVENTS = ['pointerdown', 'focusout', 'keyup'];

// `renderPending` is the anchor the performance test slices this file on, so it
// is declared first and every other deferral variable follows it: the test
// evaluates the slice from here to `ensureHistory`, and a declaration above this
// line would be missing from that context.
let renderPending = false;
let quietFailed = false; // a quiet view render threw; stay eager until one succeeds

function queueDeferredRender() {
  renderPending = true;
}

/**
 * True while the user has a transient surface open that a content rebuild would
 * destroy: a Fluent dropdown popover, a modal management drawer, or a form the
 * *focused* control belongs to with unsaved input.
 *
 * The draft check is deliberately focus-scoped rather than "any dirty draft":
 * a draft the user abandoned by clicking a nav link must not suppress updates
 * for the rest of the session. A `details` menu is not counted — the render
 * snapshot restores it, and a menu that closed on every frame is worse than one
 * that stays open.
 */
function hasOpenTransientInteraction() {
  if (state?.searchComposing || els?.content?.hasAttribute?.('data-presentation-editing')) return true;
  if (els.app?.hasAttribute?.('data-popup-open') || els.app?.hasAttribute?.('data-toolbar-menu-open')
    || els.app?.hasAttribute?.('data-filter-open') || els.app?.hasAttribute?.('data-theme-transitioning')) return true;
  const content = els?.content;
  if (!content?.querySelector) return false;
  if (content.querySelector('#analysis-filter-panel:popover-open')) return true;
  if (content.querySelector('dialog.usage-detail-pane[open]')) return true;
  if (content.querySelector('[data-model-evidence-form]')) return true;
  if (content.querySelector('fluent-dropdown fluent-listbox:popover-open')) return true;
  if (content.querySelector('.management-drawer:not(.hidden)')) return true;
  // Only the scope the focused control belongs to counts: a draft abandoned by
  // clicking elsewhere must not suppress updates for the rest of the session.
  const active = document?.activeElement;
  if (active?.closest) {
    if (active.closest('[data-hub-secret-input]') && state.hubSecretDraft) return true;
    const scope = active.closest('[data-draft-key]');
    const key = String(scope?.dataset?.draftKey || '').trim();
    if (key && state.formDrafts?.get(key)?.dirty) return true;
  }
  return false;
}

function renderDeferred() {
  // Replay as a *quiet* render so an interaction that is still open keeps
  // deferring rather than being torn down by the retry itself. Once the
  // interaction ends this applies the pending frame; until then it stays
  // pending, which is the whole point of deferring.
  if (renderPending) render({ quiet: true });
}

function queueSearchPrefWrite(key, value) {
  const timers = state.searchPrefSaveTimers;
  const previous = timers.get(key);
  if (previous) clearTimeout(previous);
  const timer = setTimeout(() => {
    timers.delete(key);
    savePrefs({ [key]: value });
  }, 350);
  timers.set(key, timer);
}

function flushSearchPrefWrites() {
  for (const [key, timer] of state.searchPrefSaveTimers) {
    clearTimeout(timer);
    state.searchPrefSaveTimers.delete(key);
    savePrefs({ [key]: state.prefs[key] });
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) flushSearchPrefWrites();
  if ((!document.hidden || state.presentation?.backgroundController) && renderPending) render({ quiet: true });
});
if (typeof window !== 'undefined') window.addEventListener('pagehide', flushSearchPrefWrites);
// The replay listeners are installed in `bindEvents()` rather than at module
// scope: booting the app is a host concern, and a module-scope `for` loop here
// would also run in the unit tests that evaluate a slice of this file.

// The desktop window delays its own reveal until this fires, so a reopened window
// never paints the shell's static "0" placeholders first. The main process keeps a
// timeout fallback, so an unreachable collector still shows the window.
let contentReadySignalled = false;
function signalContentReady() {
  if (contentReadySignalled || !state.stats) return;
  contentReadySignalled = true;
  const desktop = getTransport().desktop;
  if (typeof desktop?.awaitThemeReady === 'function') {
    void Promise.resolve(desktop.awaitThemeReady()).catch(() => {}).finally(() => {
      desktop.signalContentReady?.();
    });
    return;
  }
  desktop?.signalContentReady?.();
}

function isSurfaceTransitionEntering() {
  return document.documentElement?.dataset?.surfaceTransition === 'entering';
}

function render({ quiet = false } = {}) {
  // Continue accepting snapshots while hidden, but rebuild the DOM only once
  // with the latest state when the user returns to the window/tab. An entering
  // replacement window must still render before it signals `window:contentReady`.
  if (document.hidden && !state.presentation?.backgroundController && !isSurfaceTransitionEntering()) {
    queueDeferredRender();
    return;
  }
  // A quiet render that would destroy a control the user is in the middle of
  // using is deferred, not dropped: `renderDeferred` replays it once the
  // interaction ends. A user-driven render (a click, a preference change) is
  // never deferred — the caller states the interaction is already committed.
  if (quiet && !quietFailed && hasOpenTransientInteraction()) {
    queueDeferredRender();
    return;
  }
  renderPending = false;
  const renderState = captureRenderState();
  renderState.quiet = quiet;
  renderChrome();
  if (typeof renderDesktopSyncStatus === 'function') renderDesktopSyncStatus();
  // A browser has to wait for its authorized Hub snapshot. The desktop host
  // has an independent local collector/cache and must keep navigation and
  // settings usable while a remote request is timing out.
  const desktopHost = isCapable('desktopSettings');
  if (state.loading && !state.stats && !desktopHost) {
    writeContentHtml(loadingHtml(), renderState);
    return;
  }
  if (state.error && !state.stats && !desktopHost) {
    writeContentHtml(`<section class="error-card"><div class="error-kicker">${escapeHtml(tr('brand.name'))}</div><h2>${escapeHtml(tr('error.title'))}</h2><p>${escapeHtml(state.error.message || tr('error.generic'))}</p><fluent-button appearance="primary" type="button" class="primary-btn" data-retry-dashboard>${tr('actions.retry')}</fluent-button></section>`, renderState);
    return;
  }
  let html;
  try {
    // A detail document hydrates the view; it is never a reason to replace a
    // painted page. `detailRevision` / `sessionRevision` move on every ingest, so
    // a background frame routinely invalidates the cache key.
    if (typeof statsDetails !== 'undefined') {
      const spec = detailRequest(state.stats, state.prefs);
      if (spec && !statsDetails.get(spec)) {
        void statsDetails.load(spec).then(() => render({ quiet: true }));
      }
      if (spec && !statsDetails.get(spec)?.data) {
        const previous = statsDetails.last(spec);
        // Sessions cannot be rendered from a summary (it omits the rows); a
        // device can, because the summary already carries its periods. Either
        // way the previous revision of the same scope keeps the page alive.
        const renderable = Boolean(previous) || Boolean(spec.deviceId);
        if (!renderable) {
          renderHero();
          if (state.presentation?.detailStatus) {
            state.presentation.detailStatus({
              prefs: state.prefs, activePeriod, viewStats, locale: state.locale, quiet,
              detailStatus: statsDetails.get(spec)?.error ? 'error' : 'loading'
            });
            return;
          }
          // A background frame keeps whatever is painted. The skeleton and the
          // failure card belong to a user-driven first open only.
          const error = statsDetails.get(spec)?.error;
          if (!quiet || error) {
            const status = error ? managementError(tr('error.title'), error, 'retry-dashboard') : loadingHtml();
            const fragment = state.prefs.view === 'usage' ? renderUsage({ detailStatus: status }) : status;
            writeContentHtml(fragment, renderState);
          }
          return;
        }
      }
    }
    // Keep the hero update before the view render: it is useful to show the
    // latest aggregate even when a secondary view has a local rendering bug.
    renderHero();
    if (state.modelEvidenceAvailable) {
      state.trace = localEvidence(state)?.enabled ? buildTrace(state, activePeriod()) : null;
      if (!state.trace) state.traceOnly = false;
    }
    const pageModel = { prefs: state.prefs, activePeriod, viewStats, locale: state.locale, quiet };
    switch (state.prefs.view) {
      case 'usage':
        if (state.prefs.usageTab === 'sessions' && !state.prefs.selectedSessionId) {
          const request = ensureSessionAnalytics();
          if (request) void request.then(() => render({ quiet: true }));
        }
        html = renderPage('usage', renderUsage, pageModel);
        break;
      case 'devices':
        html = renderPage('devices', options => activePeriod()?.unresolved ? rangeStatus() : renderDevices(options), pageModel);
        break;
      case 'limits':
        html = renderPage('limits', renderLimits, pageModel);
        break;
      case 'trends':
        html = renderPage('trends', renderTrends, pageModel);
        break;
      case 'settings':
        // The 消费 body only ever mounts into the web section; building it for the
        // desktop host would walk ledger state no section renders.
        html = renderPage('settings', () => renderSettingsPage({
          consumption: desktopHost ? '' : renderConsumptionSection()
        }), pageModel);
        break;
      default:
        html = renderPage('overview', renderHome, pageModel);
    }
  } catch (error) {
    // A view exception used to leave the previous loading skeleton in place,
    // which made a valid stats response look like a dead Hub. Keep the
    // diagnostic in the console without exposing internal details or secrets
    // in the page, and give the user a retry path.
    console.error('[token-monitor] view render failed', error);
    // A throwing quiet render must not take the quiet path on later frames:
    // the error card is the only signal the user gets, so it has to paint.
    quietFailed = true;
    writeContentHtml(`<section class="error-card" role="alert"><div class="error-kicker">${escapeHtml(tr('brand.name'))}</div><h2>${escapeHtml(tr('error.title'))}</h2><p>${escapeHtml(tr('error.generic'))}</p><fluent-button appearance="primary" type="button" class="primary-btn" data-retry-dashboard>${tr('actions.retry')}</fluent-button></section>`, renderState);
    return;
  }
  // The skip-write check below makes per-frame work bounded: a tick that changes
  // nothing the user can see costs one `innerHTML` read and no DOM mutation.
  // A successful view render re-enables the quiet path after an earlier throw.
  quietFailed = false;
  writeContentHtml(html, renderState);
}

// The last HTML written to `#content`, and the view it belonged to. A quiet
// render that reproduces the previous bytes leaves the DOM untouched, which is
// what keeps an open dropdown, a focused input, a scroll position and a
// restored `<details>` alive across a stats tick that changed nothing visible.
let lastRenderedHtml = null;
let lastRenderedView = '';

/** Write `#content` only when the bytes actually changed; restore state either way. */
function writeContentHtml(html, renderState) {
  const view = state.prefs.view;
  if (html === lastRenderedHtml && view === lastRenderedView) {
    if (typeof syncDesktopSettingsControls === 'function') syncDesktopSettingsControls();
    if (typeof renderDesktopConnectionError === 'function') renderDesktopConnectionError();
    state.presentation?.afterRender?.({ view, quiet: Boolean(renderState.quiet), tab: state.prefs.usageTab, contentChanged: false });
    return;
  }
  state.cancelEvidence?.();
  const commit = state.presentation?.commitContent;
  if (commit) commit(els.content, html, { view, quiet: renderState.quiet, tab: state.prefs.usageTab });
  else els.content.innerHTML = html;
  lastRenderedHtml = html;
  lastRenderedView = view;
  const next = state.presentation?.readingSnapshot?.(els.content, state.prefs, renderState);
  restoreRenderState(next ?? renderState);
  if (typeof renderDesktopConnectionError === 'function') renderDesktopConnectionError();
  state.presentation?.afterRender?.({ view, quiet: Boolean(renderState.quiet), tab: state.prefs.usageTab, contentChanged: true });
}

async function ensureHistory({ force = false, deviceId = state.prefs.deviceFilter || '' } = {}) {
  // Full /api/history includes perClient/perModel stacks needed by Trends.
  // historyPreview from /api/stats is totals-only and must NOT block this fetch.
  // The browser normally holds only an HttpOnly session cookie, not the owner
  // secret. A successful capabilities read (or restored session) authorizes this
  // fetch; the server still rejects revoked/expired credentials with 401.
  if (!state.secret && !state.session?.id && state.authorization?.authenticated !== true && state.health?.secretRequired) return;
  const scopedDeviceId = String(deviceId || '').trim();
  if (!force && !state.historyStale && state.history && state.historyDeviceId === scopedDeviceId) return;
  if (state.historyRequest && state.historyRequestDeviceId === scopedDeviceId) return state.historyRequest;
  const requestSequence = ++state.historyRequestSequence;
  // A document for this scope stays painted while its replacement loads; only a
  // first load turns into the full-height placeholder the views render.
  const hasDocument = Boolean(state.history) && state.historyDeviceId === scopedDeviceId;
  state.historyLoading = !hasDocument;
  state.historyLoadingDeviceId = scopedDeviceId;
  state.historyError = null;
  state.historyErrorDeviceId = '';
  state.historyRequestDeviceId = scopedDeviceId;
  const path = scopedDeviceId
    ? `/api/history?deviceId=${encodeURIComponent(scopedDeviceId)}`
    : '/api/history';
  const request = (async () => {
    try {
      const full = await fetchJson(path, { secret: state.secret });
      if (!full || !Array.isArray(full.daily)) throw new Error('bad_history_payload');
      if (requestSequence === state.historyRequestSequence) {
        state.history = full;
        state.historyDeviceId = scopedDeviceId;
        state.historyStale = false;
      }
    } catch (error) {
      if (requestSequence === state.historyRequestSequence) {
        if (error.status === 401) showAuth(true);
        // A failed refresh keeps the previous document visible; an inline error
        // is only honest when there is nothing else to show.
        if (!hasDocument) {
          state.historyError = error;
          state.historyErrorDeviceId = scopedDeviceId;
        }
      }
    } finally {
      if (requestSequence === state.historyRequestSequence) {
        state.historyLoading = false;
        state.historyLoadingDeviceId = '';
        state.historyRequest = null;
        state.historyRequestDeviceId = '';
      }
    }
  })();
  state.historyRequest = request;
  return request;
}

function applyStatsSnapshot(stats, meta = null) {
  if (!stats || typeof stats !== 'object') return;
  markLoadingStage('snapshot');
  const previous = state.stats;
  const historyChanged = Boolean(previous)
    && (previous.historyRevision !== stats.historyRevision
      || previous.deviceHistoryRevision !== stats.deviceHistoryRevision);
  const subscriptionsChanged = Boolean(previous)
    && previous.subscriptionsUpdatedAt !== stats.subscriptionsUpdatedAt;
  state.stats = stats;
  if (meta?.snapshot) state.desktopSnapshotMeta = meta.snapshot;
  else if (meta && isCapable('desktopSettings')) state.desktopSnapshotMeta = meta;
  state.loading = false;
  state.error = null;
  if (historyChanged) {
    // Keep the previous document painted. Clearing it collapses every history
    // panel for a round trip, which also drops the scroll position; the new
    // document replaces it in place when `/api/history` answers.
    state.historyStale = true;
    if (state.prefs.view === 'overview' || state.prefs.view === 'trends') {
      void ensureHistory({ force: true }).then(() => render({ quiet: true }));
    }
  }
  if (subscriptionsChanged && state.subscriptions) {
    void loadSubscriptions({ force: true, preserveDraft: hasDirtyFormDraft('subscription:') });
  }
  // Also the boot and post-auth retry path for a persisted preset: the selection is
  // restored before any range has been fetched, and the first snapshot is the signal
  // that the host can answer it.
  const presetRange = pendingPresetRangeWindow();
  // A snapshot frame is data-driven: it must not tear down an open dropdown or a
  // form the user is typing into. Deferring still accepts the frame; it just paints
  // after the interaction ends.
  render({ quiet: true });
  if (presetRange) void loadPresetRange(presetRange).then(() => render({ quiet: true }));
  // Painted with real data: release a desktop window that is waiting to reveal.
  signalContentReady();
}

async function refreshStats() {
  if (state.statsRequest) return state.statsRequest;
  state.error = null;
  const version = state.statsFrameVersion || 0;
  const secret = state.secret;
  const request = (async () => {
    const staged = state.authorization?.capabilities?.statsSummary === true;
    const stats = await fetchJson(staged ? '/api/stats/summary' : '/api/stats', { secret });
    if (staged && !stats.detail) stats.detail = 'summary';
    let meta = null;
    if (isCapable('desktopSettings')) {
      try { meta = await getTransport().desktop?.getSnapshotMeta?.(); } catch (_) {}
    }
    // A late REST response may not overwrite a newer live frame or another login.
    if (secret === state.secret && version === (state.statsFrameVersion || 0)) applyStatsSnapshot(stats, meta);
    return stats;
  })();
  state.statsRequest = request;
  try { return await request; }
  finally { if (state.statsRequest === request) state.statsRequest = null; }
}

function connectStream() {
  if (state.stopStream) {
    state.stopStream();
    state.stopStream = null;
  }
  state.stopStream = openStatsStream({
    detail: state.authorization?.capabilities?.statsSummary === true ? 'slim' : 'full',
    secret: state.secret,
    onStatus: setStreamStatus,
    onStats: (stats, _event, meta) => {
      state.statsFrameVersion = (state.statsFrameVersion || 0) + 1;
      markLoadingStage('live');
      if (!stats.detail && state.authorization?.capabilities?.statsSummary === true) stats.detail = 'summary';
      if (meta?.lastEventAt) state.dataAsOf = meta.lastEventAt;
      applyStatsSnapshot(stats, meta);
    },
    onHealth: (health) => {
      if (!isCapable('desktopSettings')) return;
      if (health?.snapshot) state.desktopSnapshotMeta = health.snapshot;
      state.desktopSyncHealth = health;
      if (health?.local || health?.upload || health?.rest || health?.stream) {
        state.desktopConnectionError = null;
      }
      renderDesktopSyncStatus();
    },
    onRetry: (delay) => {
      // A proxy may buffer SSE indefinitely while ordinary REST still works.
      // The transport's bounded backoff also bounds this lightweight fallback.
      if (delay >= 4000 && !document.hidden) void refreshStats().catch(() => {});
      if (state.stream !== 'live') setStreamStatus('retrying');
      if (delay) els.streamStatus.title = `${tr('status.retrying')} · ${Math.ceil(delay / 1000)}s`;
    }
  });
}

function startManagementRequest(kind) {
  state.managementControllers[kind]?.abort();
  const controller = new AbortController();
  const seq = (state.managementRequestSeq[kind] || 0) + 1;
  state.managementRequestSeq[kind] = seq;
  state.managementControllers[kind] = controller;
  return { controller, seq };
}

function isCurrentManagementRequest(kind, seq) {
  return state.managementRequestSeq[kind] === seq;
}

function isAbortError(error) {
  return error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
}

async function loadSubscriptions({ force = false, preserveDraft = false } = {}) {
  if (!force && state.subscriptions) return state.subscriptions;
  if (!force && state.subscriptionsLoading) return state.managementPromises.subscriptions || state.subscriptions;
  const { controller, seq } = startManagementRequest('subscriptions');
  state.subscriptionsLoading = true;
  state.subscriptionsError = null;
  const keepDraft = Boolean(preserveDraft || hasDirtyFormDraft('subscription:'));
  const request = (async () => {
    try {
      const next = await fetchJson('/api/subscriptions', { secret: state.secret, signal: controller.signal });
      if (!isCurrentManagementRequest('subscriptions', seq)) return state.subscriptions;
      if (keepDraft && state.subscriptions) {
        state.subscriptionsPending = next;
        state.subscriptionsConflict = true;
      } else {
        state.subscriptions = next;
        state.subscriptionsPending = null;
        state.subscriptionsConflict = false;
      }
      return state.subscriptions;
    } catch (error) {
      if (!isCurrentManagementRequest('subscriptions', seq) || isAbortError(error)) return state.subscriptions;
      state.subscriptionsError = error;
      if (error.status === 401) showAuth(true);
      return null;
    } finally {
      if (isCurrentManagementRequest('subscriptions', seq)) {
        state.subscriptionsLoading = false;
        state.managementControllers.subscriptions = null;
        state.managementPromises.subscriptions = null;
        if (state.prefs.view === 'settings' && state.prefs.managementSection === 'consumption' && state.prefs.managementTab === 'subscriptions') render({ quiet: true });
      }
    }
  })();
  state.managementPromises.subscriptions = request;
  return request;
}

async function loadPricing({ force = false } = {}) {
  if (!force && state.pricing) return state.pricing;
  if (!force && state.pricingLoading) return state.managementPromises.pricing || state.pricing;
  const { controller, seq } = startManagementRequest('pricing');
  state.pricingLoading = true;
  state.pricingError = null;
  const request = (async () => {
    try {
      const payload = await fetchJson('/api/pricing', { secret: state.secret, signal: controller.signal });
      if (!isCurrentManagementRequest('pricing', seq)) return state.pricing;
      state.pricing = Array.isArray(payload?.pricing) ? payload.pricing : [];
      return state.pricing;
    } catch (error) {
      if (!isCurrentManagementRequest('pricing', seq) || isAbortError(error)) return state.pricing;
      state.pricingError = error;
      if (error.status === 401) showAuth(true);
      return null;
    } finally {
      if (isCurrentManagementRequest('pricing', seq)) {
        state.pricingLoading = false;
        state.managementControllers.pricing = null;
        state.managementPromises.pricing = null;
        if (state.prefs.view === 'settings' && state.prefs.managementSection === 'consumption' && state.prefs.managementTab === 'pricing') render({ quiet: true });
      }
    }
  })();
  state.managementPromises.pricing = request;
  return request;
}

async function loadAccounts({ force = false } = {}) {
  if (!force && state.accounts) return state.accounts;
  if (!force && state.accountsLoading) return state.managementPromises.accounts || state.accounts;
  const { controller, seq } = startManagementRequest('accounts');
  state.accountsLoading = true;
  state.accountsError = null;
  const request = (async () => {
    try {
      const payload = await fetchJson('/api/accounts', { secret: state.secret, signal: controller.signal });
      if (!isCurrentManagementRequest('accounts', seq)) return state.accounts;
      state.accounts = Array.isArray(payload?.accounts) ? payload.accounts : [];
      return state.accounts;
    } catch (error) {
      if (!isCurrentManagementRequest('accounts', seq) || isAbortError(error)) return state.accounts;
      state.accountsError = error;
      if (error.status === 401) showAuth(true);
      return null;
    } finally {
      if (isCurrentManagementRequest('accounts', seq)) {
        state.accountsLoading = false;
        state.managementControllers.accounts = null;
        state.managementPromises.accounts = null;
        if (state.prefs.view === 'settings' && state.prefs.managementSection === 'accounts') render({ quiet: true });
      }
    }
  })();
  state.managementPromises.accounts = request;
  return request;
}



async function saveAccountFromForm(form) {
  const values = new FormData(form);
  const editing = state.accounts?.find((a) => a.id === state.accountEditId) || null;
  const mode = String(form.dataset.accountMode || state.accountFormMode || 'simple');
  const draftKey = draftKeyForForm(form);
  const provider = editing ? editing.provider : String(values.get('provider') || '').trim().toLowerCase();
  const name = String(values.get('name') || '').trim();
  const label = String(values.get('label') || '').trim();
  const enabled = values.get('enabled') !== null ? values.get('enabled') === 'on' : true;

  if (!name) throw new Error(tr('accounts.nameRequired'));
  if (!provider) throw new Error(tr('accounts.providerRequired'));

  const oauthMode = mode === 'oauth' && isBrowserLoginProvider(provider);
  const oauthAccountId = editing ? editing.id : '';
  if (oauthMode) {
    const agree = values.get('disclaimerAgree');
    // The disclaimer is a one-time acknowledgement on creation; re-authorizing an
    // account the owner already accepted must not require it again.
    if (!editing && agree !== 'on') throw new Error(tr('accounts.disclaimerRequired'));
    const sessionId = String(values.get('oauthSessionId') || '').trim();
    const redirectUrl = String(values.get('redirectUrl') || '').trim();
    if (!sessionId || !redirectUrl) throw new Error(tr('accounts.oauthInputRequired'));

    state.accountsSaving = true;
    state.accountFormError = '';
    render();
    try {
      // With an accountId the Hub replaces this account's credential in place,
      // so re-authorizing never creates a duplicate login.
      await fetchJson('/api/accounts/oauth/exchange', {
        secret: state.secret,
        method: 'POST',
        body: { sessionId, redirectUrl, name, label, ...(oauthAccountId ? { accountId: oauthAccountId } : {}) }
      });
      state.oauthSession = null;
      state.accountFormMode = 'simple';
      state.accountSelectedProvider = 'deepseek';
      state.accountFormError = '';
      state.accountDrawerOpen = false;
      state.accountEditId = '';
      clearFormDraft(draftKey);
      showToast(tr('accounts.updated'));
      await loadAccounts({ force: true });
      await refreshStats();
    } catch (error) {
      state.accountFormError = error.message || tr('error.generic');
      showToast(state.accountFormError);
    } finally {
      state.accountsSaving = false;
      render();
    }
    return;
  }

  let credential = null;
  if (mode === 'json') {
    const rawJson = String(values.get('credentialJson') || '').trim();
    if (rawJson) {
      try {
        credential = JSON.parse(rawJson);
      } catch (err) {
        throw new Error(tr('accounts.invalidJson'), { cause: err });
      }
      if (!credential || typeof credential !== 'object' || Array.isArray(credential)) {
        throw new Error(tr('accounts.invalidJson'));
      }
    }
  } else {
    // Simple mode
    const apiKey = String(values.get('apiKey') || '').trim();
    const cookie = String(values.get('cookie') || '').trim();
    const accessToken = String(values.get('accessToken') || '').trim();
    const accessKeyId = String(values.get('accessKeyId') || '').trim();
    const secretAccessKey = String(values.get('secretAccessKey') || '').trim();
    const region = String(values.get('region') || '').trim();
    const site = String(values.get('site') || '').trim();
    const organizationId = String(values.get('organizationId') || '').trim();
    const projectId = String(values.get('projectId') || '').trim();
    const adapter = String(values.get('adapter') || '').trim();
    const baseUrl = String(values.get('baseUrl') || '').trim();
    const enterpriseHost = String(values.get('enterpriseHost') || '').trim();
    const authJson = String(values.get('authJson') || '').trim();
    const endpoint = String(values.get('endpoint') || '').trim();
    const csrfToken = String(values.get('csrfToken') || '').trim();
    const accountId = String(values.get('accountId') || '').trim();
    const serviceToken = String(values.get('serviceToken') || '').trim();
    const userId = String(values.get('userId') || '').trim();
    const refreshToken = String(values.get('refreshToken') || '').trim();

    const credObj = {};
    if (apiKey) credObj.apiKey = apiKey;
    if (cookie) credObj.cookie = cookie;
    if (serviceToken || userId) {
      if (!credObj.cookie) {
        const parts = [];
        if (serviceToken) parts.push(`api-platform_serviceToken=${serviceToken}`);
        if (userId) parts.push(`userId=${userId}`);
        credObj.cookie = parts.join('; ');
      }
    }
    if (accessToken) credObj.accessToken = accessToken;
    if (refreshToken) credObj.refreshToken = refreshToken;
    if (accessKeyId) credObj.accessKeyId = accessKeyId;
    if (secretAccessKey) credObj.secretAccessKey = secretAccessKey;
    if (region) credObj.region = region;
    if (site) credObj.site = site;
    if (organizationId) credObj.organizationId = organizationId;
    if (projectId) credObj.projectId = projectId;
    if (enterpriseHost) credObj.enterpriseHost = enterpriseHost;
    if (endpoint) credObj.endpoint = endpoint;
    if (csrfToken) credObj.csrfToken = csrfToken;
    if (accountId) credObj.accountId = accountId;
    if (authJson) {
      try { credObj.authJson = JSON.parse(authJson); }
      catch (_) { credObj.authJson = authJson; }
    }
    if (adapter || baseUrl) {
      credObj.adapter = adapter || 'newapi';
      credObj.baseUrl = baseUrl;
    }
    if (Object.keys(credObj).length > 0) {
      credential = credObj;
    }
  }

  if (!editing && !credential) {
    throw new Error(tr('accounts.credentialRequired'));
  }

  if (!editing && isBrowserLoginProvider(provider)) {
    const agree = values.get('disclaimerAgree');
    if (agree !== 'on') {
      throw new Error(tr('accounts.disclaimerRequired'));
    }
  }

  state.accountsSaving = true;
  state.accountFormError = '';
  render();
  try {
    if (editing) {
      const patch = { name, label, enabled };
      if (credential) {
        patch.credential = credential;
        patch.credentialMode = mode === 'json' ? 'replace' : 'merge';
      }
      await fetchJson(`/api/accounts/${encodeURIComponent(editing.id)}`, {
        secret: state.secret,
        method: 'PATCH',
        body: patch
      });
      state.accountEditId = '';
    } else {
      await fetchJson('/api/accounts', {
        secret: state.secret,
        method: 'POST',
        body: { provider, name, label, credential }
      });
    }
    state.accountDrawerOpen = false;
    clearFormDraft(draftKey);
    state.accountFormError = '';
    state.accountFormMode = 'simple';
    state.accountSelectedProvider = 'deepseek';
    showToast(tr('accounts.updated'));
    await loadAccounts({ force: true });
    await refreshStats();
  } catch (error) {
    state.accountFormError = error.message || tr('error.generic');
    showToast(state.accountFormError);
  } finally {
    state.accountsSaving = false;
    render();
  }
}

async function refreshAccount(accountId) {
  if (!accountId) return;
  state.accountsSaving = true;
  render();
  try {
    await fetchJson(`/api/accounts/${encodeURIComponent(accountId)}/refresh`, {
      secret: state.secret,
      method: 'POST'
    });
    showToast(tr('toast.refreshed'));
    await loadAccounts({ force: true });
    await refreshStats();
  } catch (error) {
    showToast(error.message || tr('error.generic'));
  } finally {
    state.accountsSaving = false;
    render();
  }
}

async function refreshAllLimits() {
  if (state.limitsRefreshing) return;
  state.limitsRefreshing = true;
  render();
  try {
    await fetchJson('/api/accounts/refresh', {
      secret: state.secret,
      method: 'POST'
    });
    showToast(tr('toast.refreshed'));
    await loadAccounts({ force: true });
    await refreshStats();
  } catch (error) {
    showToast(error.message || tr('error.generic'));
  } finally {
    state.limitsRefreshing = false;
    render();
  }
}

async function clearAccountCredential(accountId) {
  const account = state.accounts?.find((a) => a.id === accountId);
  if (!account) return;
  if (!(await confirmAction(tr('accounts.confirmClearCredential', { name: account.name || account.provider })))) return;
  state.accountsSaving = true;
  render();
  try {
    await fetchJson(`/api/accounts/${encodeURIComponent(accountId)}/credential`, {
      secret: state.secret,
      method: 'DELETE'
    });
    state.oauthSession = null;
    showToast(tr('accounts.credentialCleared'));
    await loadAccounts({ force: true });
    await refreshStats();
  } catch (error) {
    showToast(error.message || tr('error.generic'));
  } finally {
    state.accountsSaving = false;
    render();
  }
}

async function toggleAccount(accountId) {
  const account = state.accounts?.find((a) => a.id === accountId);
  if (!account) return;
  state.accountsSaving = true;
  render();
  try {
    await fetchJson(`/api/accounts/${encodeURIComponent(accountId)}`, {
      secret: state.secret,
      method: 'PATCH',
      body: { enabled: !account.enabled }
    });
    showToast(tr('accounts.updated'));
    await loadAccounts({ force: true });
    await refreshStats();
  } catch (error) {
    showToast(error.message || tr('error.generic'));
  } finally {
    state.accountsSaving = false;
    render();
  }
}

async function deleteAccount(accountId) {
  const account = state.accounts?.find((a) => a.id === accountId);
  if (!account) return;
  if (!(await confirmAction(tr('accounts.confirmDelete', { name: account.name || account.provider })))) return;
  state.accountsSaving = true;
  render();
  try {
    await fetchJson(`/api/accounts/${encodeURIComponent(accountId)}`, {
      secret: state.secret,
      method: 'DELETE'
    });
    if (state.accountEditId === accountId) state.accountEditId = '';
    if (Array.isArray(state.accounts)) {
      state.accounts = state.accounts.filter((a) => a.id !== accountId);
    }
    clearFormDraft(`account:${accountId}`);
    showToast(tr('accounts.deleted'));
    await loadAccounts({ force: true });
    await refreshStats();
  } catch (error) {
    showToast(error.message || tr('error.generic'));
  } finally {
    state.accountsSaving = false;
    render();
  }
}

async function loadSessions() {
  if (isCapable('desktopSettings') || !isCapable('sessionAuth')) return;
  if (state.authorization?.capabilities?.sessionAuth !== true) return;
  if (state.sessionsLoading) return;
  state.sessionsLoading = true;
  state.sessionsError = null;
  try {
    const payload = state.secret
      ? await fetchJson('/api/auth/sessions', { secret: state.secret })
      : await listSessions();
    state.sessions = Array.isArray(payload?.sessions) ? payload.sessions : [];
  } catch (error) {
    state.sessionsError = error?.message || tr('error.generic');
    if (error?.status === 401) showAuth(true);
  } finally {
    state.sessionsLoading = false;
    if (state.prefs.view === 'settings') render({ quiet: true });
  }
}

async function bootstrapAuthorized() {
  markLoadingStage('authorized');
  showAuth(false);
  state.loading = true;
  state.error = null;
  render();
  await refreshStats();
  // The stats snapshot is the required boot dependency. Establish the stream
  // and paint the core dashboard immediately; history and management data are
  // useful enhancements and must not keep a healthy snapshot behind a spinner.
  connectStream();
  render();
  if (state.authorization?.capabilities?.sessionAuth === true) void loadSessions();
  void loadVisibleDocuments().then(() => {
    if (state.stats) render({ quiet: true });
  });
}

function loadVisibleDocuments() {
  const capabilities = state.authorization?.capabilities || state.health?.capabilities || {};
  const hubManagement = managementSections().length > 0 && state.prefs.view === 'settings';
  const consumption = hubManagement && state.prefs.managementSection === 'consumption';
  return Promise.allSettled([
    ['overview', 'trends'].includes(state.prefs.view) ? ensureHistory() : null,
    consumption && state.prefs.managementTab === 'subscriptions' && capabilities.subscriptions !== false ? loadSubscriptions() : null,
    consumption && state.prefs.managementTab === 'pricing' && capabilities.pricing !== false ? loadPricing() : null,
    hubManagement && state.prefs.managementSection === 'accounts' && capabilities.hubAccounts !== false ? loadAccounts() : null
  ]);
}

async function tryConnect(secret, remember = true, { persist = false, silent = false } = {}) {
  const candidateSecret = String(secret || '').trim();
  const desktopOwnsSecret = isCapable('desktopSettings');
  // Electron's main process owns the credential. Keep it out of renderer state;
  // a newly entered value is validated through the dedicated bridge before it is
  // persisted, because ordinary IPC requests intentionally ignore `secret`.
  if (state.secret !== candidateSecret && typeof statsDetails !== 'undefined') {
    statsDetails.clear();
    state.statsFrameVersion = (state.statsFrameVersion || 0) + 1;
    state.statsRequest = null;
    state.stats = null;
    state.history = null;
    state.historyStale = false;
  }
  state.secret = desktopOwnsSecret ? '' : candidateSecret;
  try {
    if (desktopOwnsSecret) {
      if (candidateSecret) {
        state.authorization = await testSecret(candidateSecret);
        // Desktop credentials are always persisted by the main-process store;
        // `remember` remains an interface-compatible argument for the Hub form.
        await saveSecret(candidateSecret, remember);
      }
    } else if (candidateSecret) {
      // The browser exchanges the owner secret once. The returned credential is
      // an HttpOnly cookie, so no long-lived token ever enters script storage.
      state.secret = '';
      if (isCapable('sessionAuth')) {
        const previousSessionId = state.session?.id
          || await currentSession().then((payload) => payload?.session?.id || '').catch(() => '');
        try {
          const loginResult = await login(candidateSecret, remember);
          // Once the HttpOnly cookie exists the legacy copy must go, even on a
          // boot-time migration where `persist` is false. Otherwise every launch
          // would find the old secret and mint another device session.
          await Promise.resolve(clearSecret()).catch(() => {});
          if (previousSessionId) await revokeSession(previousSessionId).catch(() => {});
          state.session = await currentSession().then((payload) => payload?.session || null).catch(() => null);
          if (state.session) {
            state.authorization = await fetchJson('/api/capabilities');
          } else {
            // The server accepted the secret but this browser did not retain the
            // cookie (cookies disabled or an old proxy stripped Set-Cookie).
            // Preserve the previous behaviour rather than locking the user out.
            if (loginResult?.session?.id) {
              await fetchJson(`/api/auth/sessions/${encodeURIComponent(loginResult.session.id)}`, {
                secret: candidateSecret,
                method: 'DELETE'
              }).catch(() => {});
            }
            state.secret = candidateSecret;
            state.authorization = await fetchJson('/api/capabilities', { secret: candidateSecret });
            if (persist || remember) await saveSecret(candidateSecret, remember);
          }
        } catch (error) {
          if (error.code === 'session_auth_unsupported' || error.status === 404 || error.status === 405 || error.status === 501) {
            // Mixed-version window: an older Hub has no session endpoint, so keep
            // the original localStorage/sessionStorage secret behaviour.
            state.secret = candidateSecret;
            state.authorization = await fetchJson('/api/capabilities', { secret: candidateSecret });
            if (persist) await saveSecret(candidateSecret, remember);
          } else {
            throw error;
          }
        }
      } else {
        state.authorization = await fetchJson('/api/capabilities', { secret: candidateSecret });
        if (persist) await saveSecret(candidateSecret, remember);
      }
    } else {
      state.secret = '';
      if (isCapable('sessionAuth')
        && (state.health?.sessionAuth === true || state.authorization?.capabilities?.sessionAuth === true)) {
        const payload = await currentSession();
        state.session = payload?.session || null;
      }
      state.authorization = await fetchJson('/api/capabilities');
    }
    els.secretInput.value = '';
    if (els.settingsSecret) els.settingsSecret.value = '';
    els.authError.classList.add('hidden');
    await bootstrapAuthorized();
    return true;
  } catch (error) {
    if (error.status === 401 || error.status === 429) {
      state.secret = desktopOwnsSecret ? '' : candidateSecret;
      if (!silent) {
        els.authError.textContent = error.status === 429
          ? (error.message || tr('error.generic'))
          : tr('auth.error');
        els.authError.classList.remove('hidden');
      }
      showAuth(true);
      return false;
    }
    state.error = error;
    state.loading = false;
    showAuth(false);
    render();
    return false;
  }
}

async function deleteDevice(deviceId) {
  if (!deviceId) return;
  if (!(await confirmAction(tr('devices.confirmDelete')))) return;
  await fetchJson(`/api/devices/${encodeURIComponent(deviceId)}`, {
    secret: state.secret,
    method: 'DELETE'
  });
  showToast(tr('toast.deleted'));
  await refreshStats();
}

async function renameDevice(deviceId) {
  if (!deviceId) return;
  const nextDeviceId = String(await promptForValue(tr('devices.renamePrompt'), deviceId) || '').trim();
  if (!nextDeviceId || nextDeviceId === deviceId) return;
  if (!(await confirmAction(tr('devices.renameCredentialWarning')))) return;
  await fetchJson(`/api/devices/${encodeURIComponent(deviceId)}/rename`, {
    secret: state.secret,
    method: 'POST',
    body: { deviceId: nextDeviceId }
  });
  showToast(tr('devices.renamed'));
  await refreshStats();
}

/**
 * Electron intentionally has no native text-prompt API. Keep the shared
 * action usable there by falling back to a small DOM dialog when the host
 * reports that its native prompt is unavailable.
 */
async function promptForValue(message, defaultValue = '') {
  try {
    return await promptAction(message, defaultValue);
  } catch (error) {
    if (error?.code !== 'prompt_unsupported') throw error;
  }

  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'inline-prompt-backdrop';
    backdrop.setAttribute('role', 'presentation');

    const dialog = document.createElement('form');
    dialog.className = 'inline-prompt';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.addEventListener('submit', (event) => {
      event.preventDefault();
      finish(input.value);
    });

    const title = document.createElement('h2');
    title.textContent = message;
    const input = document.createElement('input');
    input.type = 'text';
    input.value = defaultValue;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.className = 'inline-prompt-input';
    input.setAttribute('aria-label', message);

    const actions = document.createElement('div');
    actions.className = 'drawer-actions';
    const cancel = document.createElement('fluent-button');
    cancel.setAttribute('appearance', 'transparent');
    cancel.type = 'button';
    cancel.className = 'ghost-btn';
    cancel.textContent = tr('actions.cancel');
    cancel.addEventListener('click', () => finish(null));
    const submit = document.createElement('fluent-button');
    submit.setAttribute('appearance', 'primary');
    submit.type = 'submit';
    submit.className = 'primary-btn';
    submit.textContent = tr('actions.save');
    actions.append(cancel, submit);
    dialog.append(title, input, actions);
    backdrop.append(dialog);

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish(null);
      }
    };
    const finish = (value) => {
      window.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
      resolve(value);
    };
    window.addEventListener('keydown', onKeyDown, true);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) finish(null);
    });
    document.body.append(backdrop);
    input.focus();
    input.select();
  });
}

const ANALYSIS_PREF_KEYS = [
  'deviceFilter', 'period', 'usageTab', 'selectedModelId', 'modelQuery', 'modelSort', 'modelCompare',
  'projectQuery', 'projectSort', 'sessionQuery', 'sessionSort', 'analysisClient', 'analysisModel',
  'analysisProject', 'trendsRange', 'trendsMetric', 'trendsStack'
];

function analysisViewSnapshot(name) {
  const preferences = Object.fromEntries(ANALYSIS_PREF_KEYS.map((key) => [key, state.prefs[key]]));
  return {
    id: `view_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: String(name || '').trim().slice(0, 80),
    preferences,
    customRange: state.customRange ? { ...state.customRange } : null
  };
}

async function saveCurrentAnalysisView() {
  const name = String(await promptForValue(tr('analysis.saveViewPrompt'), '') || '').trim();
  if (!name) return;
  const views = Array.isArray(state.prefs.savedAnalysisViews) ? state.prefs.savedAnalysisViews : [];
  state.prefs.savedAnalysisViews = [...views.filter((view) => view.name !== name), analysisViewSnapshot(name)].slice(-20);
  savePrefs({ savedAnalysisViews: state.prefs.savedAnalysisViews });
  render();
  showToast(tr('analysis.viewSaved'));
}

function deleteSavedAnalysisView(id) {
  if (!id) return;
  const views = Array.isArray(state.prefs.savedAnalysisViews) ? state.prefs.savedAnalysisViews : [];
  const next = views.filter((view) => view.id !== id);
  if (next.length === views.length) return;
  state.prefs.savedAnalysisViews = next;
  savePrefs({ savedAnalysisViews: next });
  render();
  showToast(tr('analysis.viewDeleted'));
}

async function applySavedAnalysisView(id) {
  const view = (state.prefs.savedAnalysisViews || []).find((item) => item.id === id);
  if (!view) return;
  const allowedPeriod = periodTabs().includes(view.preferences?.period) ? view.preferences.period : 'today';
  const patch = { period: allowedPeriod };
  for (const key of ANALYSIS_PREF_KEYS) {
    if (key === 'period' || view.preferences?.[key] === undefined) continue;
    patch[key] = view.preferences[key];
    state.prefs[key] = view.preferences[key];
  }
  cancelPresetRange();
  state.prefs.period = allowedPeriod;
  state.customPeriod = null;
  state.customRange = null;
  savePrefs(patch);
  render();
  const preset = presetRangeWindow(allowedPeriod, new Date(), fleetTimeZone());
  const sequence = state.presetRangeSequence;
  if (view.customRange?.kind === 'custom' && view.customRange?.from && view.customRange?.to) {
    const controller = new AbortController();
    state.presetController = controller;
    try {
      const payload = await requestUsageRange(view.customRange, controller.signal);
      if (sequence !== state.presetRangeSequence) return;
      state.customRange = { ...view.customRange };
      state.customPeriod = customPeriodFromRangePayload(payload);
    } catch (error) {
      if (sequence !== state.presetRangeSequence) return;
      throw error;
    } finally {
      if (sequence === state.presetRangeSequence) state.presetController = null;
    }
  } else if (preset) {
    await loadPresetRange(preset, { notify: true });
  }
  if (['overview', 'trends'].includes(state.prefs.view)) await ensureHistory({ force: true });
  render({ quiet: true });
}

function sessionQueryEnabled() {
  const capability = state.authorization?.capabilities || state.health?.capabilities || {};
  return !state.customPeriod && !isCapable('desktopSettings') && capability.sessionQuery === true;
}

function sessionQueryKey() {
  const prefs = state.prefs;
  return JSON.stringify([prefs.period, prefs.deviceFilter, prefs.analysisClient, prefs.analysisModel, prefs.analysisProject, prefs.sessionQuery, prefs.sessionSort]);
}

function ensureSessionAnalytics({ append = false, force = false } = {}) {
  if (!sessionQueryEnabled()) {
    state.sessionAnalytics.enabled = false;
    return null;
  }
  const key = sessionQueryKey();
  const current = state.sessionAnalytics;
  if (state.sessionQueryDebounce) return null;
  if (!append && !force && current.enabled && current.key === key && (current.loaded || current.loading || current.error)) return current.request;
  if (append && (!current.nextCursor || current.loading || current.key !== key)) return current.request;
  const sequence = ++state.sessionAnalyticsSequence;
  const baseRows = append ? current.rows : [];
  const cursor = append ? current.nextCursor : '';
  state.sessionAnalytics = {
    enabled: true, key, rows: baseRows, total: append ? current.total : 0,
    nextCursor: '', loading: true, loaded: false, error: null, stale: false, request: null
  };
  const sort = { 'recent-desc': 'lastUsedAt', 'tokens-desc': 'totalTokens', 'cost-desc': 'costUsd' }[state.prefs.sessionSort] || 'lastUsedAt';
  const query = new URLSearchParams({ period: state.prefs.period, sort, order: 'desc', limit: '100' });
  for (const [preference, parameter] of [['deviceFilter', 'deviceId'], ['analysisClient', 'client'], ['analysisModel', 'model'], ['analysisProject', 'project'], ['sessionQuery', 'q']]) {
    const value = String(state.prefs[preference] || '').trim();
    if (value) query.set(parameter, value);
  }
  if (cursor) query.set('cursor', cursor);
  const request = (async () => {
    try {
      const payload = await fetchJson(`/api/sessions?${query.toString()}`, { secret: state.secret });
      if (sequence !== state.sessionAnalyticsSequence) return;
      const rows = [...baseRows, ...(Array.isArray(payload.sessions) ? payload.sessions : Array.isArray(payload.rows) ? payload.rows : [])];
      const unique = [...new Map(rows.map((row) => [row.key, row])).values()];
      state.sessionAnalytics = {
        enabled: true, key, rows: unique, total: Number(payload.total || unique.length),
        nextCursor: String(payload.nextCursor || ''), loading: false, loaded: true,
        error: null, stale: false, request: null
      };
    } catch (error) {
      if (sequence !== state.sessionAnalyticsSequence) return;
      state.sessionAnalytics = {
        ...state.sessionAnalytics, rows: baseRows, nextCursor: cursor,
        loading: false, loaded: false, error, stale: false, request: null
      };
    }
  })();
  state.sessionAnalytics.request = request;
  return request;
}

function exportCurrentModels() {
  const rows = modelRowsForExport();
  const csv = toCsv([
    { label: tr('analysis.model'), value: 'key' },
    { label: tr('stats.tokens'), value: 'tokens' },
    { label: tr('stats.cost'), value: 'cost' },
    { label: tr('analysis.costProvenance'), value: 'costProvenance' },
    { label: tr('usage.output'), value: 'outputTokens' },
    { label: tr('usage.cacheRead'), value: 'cacheReadTokens' },
    { label: tr('usage.cacheWrite'), value: 'cacheWriteTokens' },
    { label: tr('usage.uncached'), value: 'uncachedInputTokens' },
    { label: tr('usage.cacheRate'), value: 'cacheHitPercent' },
    { label: tr('analysis.costPerMillion'), value: 'costPerMillion' },
    { label: tr('analysis.clients'), value: 'clients' },
    { label: tr('analysis.sessions'), value: 'sessions' }
  ], rows);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `jiran-models-${state.prefs.period}-${localDayKey(new Date())}.csv`;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(tr('analysis.exported'));
}

function subscriptionFromForm(form) {
  const values = new FormData(form);
  const id = String(state.subscriptionEditId || '').trim();
  const existing = subscriptionRecords().find((record) => record.id === id) || null;
  const kind = values.get('kind') === 'topup' ? 'topup' : 'subscription';
  if (!String(values.get('provider') || '').trim()) throw new Error(tr('subscriptions.providerRequired'));
  let startDate = String(values.get('startDate') || '').trim();
  let amountMinor = Math.max(0, Math.round(Number(values.get('amount') || 0) * 100));
  let topUps = [];
  if (kind === 'topup') {
    const rows = [...form.querySelectorAll('[data-topup-row]')];
    topUps = rows.map((row) => ({
      id: row.getAttribute('data-topup-id') || `top_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      date: String(row.querySelector('[data-topup-date]')?.value || '').trim(),
      amountMinor: Math.max(0, Math.round(Number(row.querySelector('[data-topup-amount]')?.value || 0) * 100))
    }));
    if (!topUps.length || topUps.some((entry) => !entry.date)) throw new Error(tr('subscriptions.dateRequired'));
    amountMinor = topUps.reduce((sum, entry) => sum + entry.amountMinor, 0);
    startDate = null;
  } else if (!startDate) {
    throw new Error(tr('subscriptions.dateRequired'));
  }
  return {
    ...(existing || {}),
    id: id || undefined,
    provider: String(values.get('provider') || '').trim(),
    kind,
    binding: {
      ...(existing?.binding || {}),
      profileName: String(values.get('profileName') || '').trim(),
      accountEmail: String(values.get('accountEmail') || '').trim()
    },
    planName: String(values.get('planName') || '').trim(),
    amountMinor,
    currency: String(values.get('currency') || 'USD').toUpperCase(),
    interval: values.get('interval') === 'year' ? 'year' : 'month',
    intervalCount: Math.max(1, Math.min(24, Math.round(Number(values.get('intervalCount') || 1)))),
    startDate: kind === 'topup' ? null : startDate,
    topUps,
    autoRenew: kind === 'subscription' && values.get('autoRenew') === 'on',
    nextRenewalOverride: String(values.get('nextRenewalOverride') || '').trim() || null,
    endDate: String(values.get('endDate') || '').trim() || null,
    note: String(values.get('note') || '').trim()
  };
}

async function saveSubscriptions(next, { closeDrawer = false } = {}) {
  const draftKey = `subscription:${state.subscriptionEditId || 'new'}`;
  state.subscriptionsSaving = true;
  render();
  try {
    const response = await fetchJson('/api/subscriptions', {
      secret: state.secret,
      method: 'PUT',
      body: {
        baseUpdatedAt: state.subscriptions?.updatedAt || '',
        subscriptions: next
      }
    });
    state.subscriptions = response;
    state.subscriptionEditId = '';
    if (closeDrawer) state.subscriptionDrawerOpen = false;
    clearFormDraft(draftKey);
    state.subscriptionsConflict = false;
    state.subscriptionsPending = null;
    state.subscriptionsError = null;
    showToast(tr('toast.saved'));
  } catch (error) {
    if (error.status === 409 && error.payload?.subscriptions) {
      state.subscriptionsPending = error.payload;
      state.subscriptionsConflict = true;
      showToast(tr('subscriptions.conflict'));
    } else {
      state.subscriptionsError = error;
      showToast(error.message || tr('error.generic'));
    }
  } finally {
    state.subscriptionsSaving = false;
    render();
  }
}

async function deleteSubscription(id) {
  const record = subscriptionRecords().find((entry) => entry.id === id);
  if (!record || !(await confirmAction(tr('subscriptions.confirmDelete')))) return;
  await saveSubscriptions(subscriptionRecords().filter((entry) => entry.id !== id));
}

async function savePricingForm(form) {
  const values = new FormData(form);
  const draftKey = draftKeyForForm(form);
  const model = String(values.get('model') || '').trim();
  if (!model) return;
  const fields = ['inputPricePerMillion', 'outputPricePerMillion', 'cacheReadPricePerMillion', 'cacheWritePricePerMillion'];
  const prices = {};
  for (const field of fields) {
    const value = Number(values.get(field));
    if (!Number.isFinite(value) || value < 0) {
      showToast(tr('pricing.invalid'));
      return;
    }
    prices[field] = value;
  }
  state.pricingSaving = true;
  render();
  try {
    await fetchJson(`/api/pricing/${encodeURIComponent(model)}`, {
      secret: state.secret,
      method: 'PUT',
      body: prices
    });
    await loadPricing({ force: true });
    clearFormDraft(draftKey);
    state.pricingDrawerOpen = false;
    state.pricingEditModel = '';
    showToast(tr('toast.saved'));
  } catch (error) {
    showToast(error.message || tr('error.generic'));
  } finally {
    state.pricingSaving = false;
    render();
  }
}

async function fetchPricingUpstream(model) {
  if (!model) return;
  state.pricingSaving = true;
  render();
  try {
    await fetchJson(`/api/pricing/${encodeURIComponent(model)}/fetch-upstream`, {
      secret: state.secret,
      method: 'POST'
    });
    await loadPricing({ force: true });
    showToast(tr('pricing.updated'));
  } catch (error) {
    showToast(error.message || tr('pricing.fetchFailed'));
  } finally {
    state.pricingSaving = false;
    render();
  }
}

async function fetchAllPricing() {
  state.pricingSaving = true;
  render();
  try {
    await fetchJson('/api/pricing/fetch-upstream-all', { secret: state.secret, method: 'POST' });
    await loadPricing({ force: true });
    showToast(tr('pricing.updated'));
  } catch (error) {
    showToast(error.message || tr('pricing.fetchFailed'));
  } finally {
    state.pricingSaving = false;
    render();
  }
}

// The range is sent as both the caller's own calendar-day labels and the
// absolute instants they name. The Hub needs the day keys because its own clock
// is the *Hub host's*: re-deriving `from`/`to` there shifted the window by a day
// whenever the browser and the server sat in different zones, so the "yesterday"
// label could answer with two days of data (and echo wrong `startDate`/`endDate`
// back). The instants stay in the request so the event-ledger fallback can filter
// by the caller's real window instead of the server's.
async function requestUsageRange({ from, to, startDate, endDate, startHour, endHour }, signal) {
  const instants = coerceRangeInstants({ from, to });
  if (!instants) throw new Error(tr('range.invalid'));
  const { from: fromInstant, to: toInstant } = instants;
  const query = new URLSearchParams({
    from: fromInstant.toISOString(),
    to: toInstant.toISOString()
  });
  if (startDate && endDate) {
    query.set('startDate', startDate);
    query.set('endDate', endDate);
    query.set('startHour', String(startHour));
    query.set('endHour', String(endHour));
  }
  return fetchJson(`/api/usage/range?${query.toString()}`, { secret: state.secret, signal });
}

async function applyCustomRange() {
  const fromValue = els.rangeFrom.value;
  const toValue = els.rangeTo.value;
  if (!fromValue || !toValue) {
    els.rangeError.textContent = tr('range.invalid');
    els.rangeError.classList.remove('hidden');
    return;
  }
  const from = new Date(fromValue);
  const to = new Date(toValue);
  if (!(from.getTime() < to.getTime())) {
    els.rangeError.textContent = tr('range.invalid');
    els.rangeError.classList.remove('hidden');
    return;
  }
  const attempt = ++rangeSubmission;
  els.rangeApply.disabled = true;
  try {
    const payload = await requestUsageRange({
      from,
      to,
      startDate: localDayKey(from),
      // `to` is an exclusive instant in the range dialog, so the last included
      // calendar day is the day of `to - 1ms` — the same rule the Hub applied to
      // a raw `from`/`to` pair before the labels existed.
      endDate: localDayKey(new Date(to.getTime() - 1)),
      startHour: from.getHours(),
      endHour: new Date(to.getTime() - 1).getHours()
    });
    if (attempt !== rangeSubmission || fromValue !== els.rangeFrom.value || toValue !== els.rangeTo.value) return;
    cancelPresetRange();
    state.customRange = {
      kind: 'custom', from: from.toISOString(), to: to.toISOString(),
      startDate: localDayKey(from), endDate: localDayKey(new Date(to.getTime() - 1)),
      startHour: from.getHours(), endHour: new Date(to.getTime() - 1).getHours()
    };
    state.customPeriod = customPeriodFromRangePayload(payload);
    openRange(false);
    render();
  } catch {
    if (attempt !== rangeSubmission) return;
    els.rangeError.textContent = tr('range.failed');
    els.rangeError.classList.remove('hidden');
  } finally {
    if (attempt === rangeSubmission) els.rangeApply.disabled = false;
  }
}

function clearCustomRange() {
  cancelPresetRange();
  state.customRange = null;
  state.customPeriod = null;
  // A preset has no snapshot period to fall back to, so clearing it lands on Day.
  if (isPresetRangePeriod(state.prefs.period)) {
    state.prefs.period = 'today';
    savePrefs({ period: 'today' });
  }
  openRange(false);
  render();
}

const PRESET_RANGE_RETRY_MS = 30_000;

function cancelPresetRange() {
  state.presetRangeSequence++;
  state.presetController?.abort();
  state.presetController = null;
  state.presetRangeRequest = null;
  state.presetRangeRequestKey = '';
  state.presetRangeFailedKey = '';
  state.presetRangeRetryAfter = 0;
}

function presetRangeKey(rangeWindow) {
  return `${rangeWindow.period}:${rangeWindow.startDate}:${rangeWindow.endDate}`;
}

/**
 * The calendar window the current selection asks for but does not have yet, or null.
 *
 * The window identity is what makes a range that crossed midnight refetch on the
 * next snapshot, and it is also the guard against re-requesting on every frame:
 * once `customRange` describes this window, nothing is pending.
 */
function pendingPresetRangeWindow() {
  if (!presetRangesEnabled() || state.customRange?.kind === 'custom'
    || (state.presetController && !state.presetRangeRequestKey)) return null;
  const rangeWindow = presetRangeWindow(state.prefs.period, new Date(), fleetTimeZone());
  if (!rangeWindow) return null;
  if (presetRangeWindowMatches(rangeWindow, state.customRange)
    && (state.customPeriod?.source !== 'local_fallback_after_hub_error' || Date.now() < state.presetRangeRetryAfter)) return null;
  const key = presetRangeKey(rangeWindow);
  if (state.presetRangeRequest && state.presetRangeRequestKey === key) return null;
  if (key === state.presetRangeFailedKey && Date.now() < state.presetRangeRetryAfter) return null;
  return rangeWindow;
}

/**
 * Fetch one preset calendar range.
 *
 * Deliberately not a poll: in local mode a range request runs tokscale, so it stays
 * a user action plus the snapshot-driven rollover check in pendingPresetRangeWindow().
 * A failure exposes a retry state for this window, and
 * backs off before the next snapshot retries it — a background retry stays quiet,
 * because the toast belongs to the click that asked for the number.
 */
function loadPresetRange(rangeWindow, { notify = false } = {}) {
  cancelPresetRange();
  const controller = new AbortController();
  state.presetController = controller;
  const key = presetRangeKey(rangeWindow);
  const sequence = state.presetRangeSequence;
  state.presetRangeRequestKey = key;
  const current = () => sequence === state.presetRangeSequence
    && state.prefs.period === rangeWindow.period && state.customRange?.kind !== 'custom';
  const request = (async () => {
    try {
      const payload = await requestUsageRange({
        from: rangeWindow.from,
        to: new Date(rangeWindow.to.getTime() + 1),
        startDate: rangeWindow.startDate,
        endDate: rangeWindow.endDate,
        startHour: 0,
        endHour: 23
      }, controller.signal);
      if (!current()) return;
      state.customRange = {
        kind: rangeWindow.period,
        from: rangeWindow.from.toISOString(),
        to: new Date(rangeWindow.to.getTime() + 1).toISOString(),
        startDate: rangeWindow.startDate,
        endDate: rangeWindow.endDate
      };
      state.customPeriod = customPeriodFromRangePayload(payload);
      state.presetRangeFailedKey = '';
      if (state.customPeriod.source === 'local_fallback_after_hub_error') state.presetRangeRetryAfter = Date.now() + PRESET_RANGE_RETRY_MS;
    } catch (error) {
      if (!current()) return;
      if (error?.status === 401) showAuth(true);
      state.customRange = null;
      state.customPeriod = null;
      state.presetRangeFailedKey = key;
      state.presetRangeRetryAfter = Date.now() + PRESET_RANGE_RETRY_MS;
      if (notify) showToast(tr('range.failed'));
    } finally {
      if (sequence === state.presetRangeSequence) {
        state.presetController = null;
        state.presetRangeRequest = null;
        state.presetRangeRequestKey = '';
      }
    }
  })();
  state.presetRangeRequest = request;
  return request;
}

function switchView(viewId, { updateHistory = true, replace = false, tab = '', section = '', clearDetail = false } = {}) {
  const target = String(viewId || 'overview').trim().replace(/^\/+/, '');
  const legacy = LEGACY_ROUTE_ALIASES[`/${target}`];
  const validView = legacy?.view || normalizeViewId(target);
  const nextUsageTab = tab || legacy?.usageTab || state.prefs.usageTab;
  const nextManagementTab = tab || legacy?.managementTab || state.prefs.managementTab;
  const nextManagementSection = section || legacy?.managementSection || state.prefs.managementSection;
  const nextLimitTab = tab || legacy?.limitTab || state.prefs.limitTab;
  const usageTab = ['tools', 'models', 'projects', 'sessions'].includes(nextUsageTab) ? nextUsageTab : 'tools';
  const managementTab = ['subscriptions', 'pricing'].includes(nextManagementTab) ? nextManagementTab : 'subscriptions';
  const managementSection = normalizeManagementSection(nextManagementSection);
  const limitTab = nextLimitTab === 'health' ? 'health' : 'limits';
  state.accountDrawerOpen = false;
  state.subscriptionDrawerOpen = false;
  state.pricingDrawerOpen = false;
  state.modelCompareDrawerOpen = false;
  if (validView !== 'trends') state.trendsIsolatedSeries = '';
  if (validView !== 'settings') state.hubSecretDraft = '';
  const resetDetail = clearDetail && validView === 'usage'
    && Boolean(state.prefs.selectedModelId || state.prefs.selectedSessionId);
  const changed = resetDetail || state.prefs.view !== validView
    || (validView === 'usage' && state.prefs.usageTab !== usageTab)
    || (validView === 'settings' && state.prefs.managementSection !== managementSection)
    || (validView === 'limits' && state.prefs.limitTab !== limitTab);
  if (resetDetail) {
    state.prefs.selectedModelId = '';
    state.prefs.selectedSessionId = '';
  }
  state.prefs.view = validView;
  if (validView === 'usage') state.prefs.usageTab = usageTab;
  if (validView === 'settings') {
    state.prefs.managementSection = managementSection;
    state.prefs.managementTab = managementTab;
  }
  if (validView === 'limits') state.prefs.limitTab = limitTab;
  savePrefs({
    view: validView,
    ...(resetDetail ? { selectedModelId: '', selectedSessionId: '' } : {}),
    usageTab: state.prefs.usageTab,
    managementTab: state.prefs.managementTab,
    managementSection: state.prefs.managementSection,
    limitTab: state.prefs.limitTab
  });
  if (updateHistory) {
    syncUrlForView(validView, {
      replace: replace || !changed,
      tab: validView === 'usage' ? usageTab : validView === 'settings' ? managementTab : (validView === 'limits' && limitTab === 'health' ? 'health' : '')
    });
  }
  openNav(false);
  if (changed) {
    // The tooltip lives outside #content, so replacing a hovered chart
    // during navigation can remove its target without a pointerleave.
    document.getElementById('chartTip')?.classList.add('hidden');
    // A newly selected destination starts at its heading. Background renders
    // still preserve the current scroll position in restoreRenderState.
    const scroller = document.querySelector('.main');
    scrollRevision++;
    if (scroller) scroller.scrollTop = 0;
    animateNavigation(els.content);
  }
  if (validView === 'settings' && managementSection === 'consumption' && managementTab === 'subscriptions') void loadSubscriptions().then(() => render({ quiet: true }));
  if (validView === 'settings' && managementSection === 'consumption' && managementTab === 'pricing') void loadPricing().then(() => render({ quiet: true }));
  if (validView === 'settings' && managementSection === 'accounts') void loadAccounts().then(() => render({ quiet: true }));
  if (validView === 'settings') void loadSessions();
  if (validView === 'trends' || validView === 'overview') {
    if (changed || updateHistory) render();
    void ensureHistory().then(() => render({ quiet: true }));
    return;
  }
  if (!changed && !updateHistory) return;
  render();
}

async function refreshWorkspace() {
  if (els.refreshBtn.disabled) return;
  els.refreshBtn.disabled = true;
  els.refreshBtn.setAttribute('aria-busy', 'true');
  try {
    await refreshStats();
    // Keep the painted document: the manual refresh updates it in place
    // instead of collapsing the page while `/api/history` answers.
    state.historyStale = true;
    const refreshTasks = [];
    if (['overview', 'trends'].includes(state.prefs.view) || state.history) {
      refreshTasks.push(ensureHistory({ force: true }));
    }
    const caps = state.authorization?.capabilities || state.health?.capabilities || {};
    const hubManagement = managementSections().length > 0;
    const owner = state.authorization?.authenticated === true;
    if (hubManagement) {
      const onSettings = state.prefs.view === 'settings';
      if (caps.subscriptions !== false && (state.subscriptions || (onSettings && state.prefs.managementSection === 'consumption' && state.prefs.managementTab === 'subscriptions'))) {
        refreshTasks.push(loadSubscriptions({ force: true }));
      }
      if (caps.pricing !== false && owner && (state.pricing || (onSettings && state.prefs.managementSection === 'consumption' && state.prefs.managementTab === 'pricing'))) {
        refreshTasks.push(loadPricing({ force: true }));
      }
      if (caps.hubAccounts !== false && (state.accounts || (onSettings && state.prefs.managementSection === 'accounts'))) {
        refreshTasks.push(loadAccounts({ force: true }));
      }
    }
    await Promise.allSettled(refreshTasks);
    render({ quiet: true });
    showToast(tr('toast.refreshed'));
  } catch (error) {
    if (error.status === 401) showAuth(true);
    else {
      state.error = error;
      render();
    }
  } finally {
    els.refreshBtn.disabled = false;
    els.refreshBtn.removeAttribute('aria-busy');
  }
}

function selectRecord(tab, id) {
  state.traceLimit = 30;
  if (tab !== 'sessions' || state.traceTarget?.[0] !== id) state.traceTarget = null;
  const isModel = tab === 'models';
  const field = isModel ? 'selectedModelId' : 'selectedSessionId';
  const patch = id ? {
    selectedModelId: isModel ? id : '', selectedSessionId: isModel ? '' : id,
    ...(isModel ? { analysisModel: '' } : {})
  } : { [field]: '' };
  Object.assign(state.prefs, patch);
  savePrefs(patch);
  if (id) switchView('usage', { tab });
  else {
    syncUrlForView('usage', { replace: true });
    render();
  }
}

function selectListRow({ selectDevice, selectTool }, navigate = false) {
  const name = selectTool !== undefined ? 'selectedToolId' : 'selectedDeviceId';
  state.prefs[name] = selectTool ?? selectDevice ?? '';
  savePrefs({ [name]: state.prefs[name] });
  if (navigate) return switchView(selectTool !== undefined ? 'tool' : 'devices');
  animateDataUpdate();
  render();
}

function retryHistory() {
  const request = ensureHistory({ force: true });
  render();
  void request.then(() => render({ quiet: true }));
}

function handleRowAction({ name, value, focus }) {
  switch (name) {
    case 'account-refresh': return void refreshAccount(value);
    case 'account-toggle': return void toggleAccount(value);
    case 'account-delete': return void deleteAccount(value);
    case 'subscription-delete': return void deleteSubscription(value);
    case 'pricing-upstream': return void fetchPricingUpstream(value);
    case 'delete-device':
    case 'rename-device':
      return void (name === 'delete-device' ? deleteDevice(value) : renameDevice(value)).catch(error => {
        if (error.status === 401) showAuth(true);
        else showToast(error.message || tr('error.generic'));
      });
    case 'account-edit':
      state.accountEditId = value;
      state.accountDrawerOpen = true;
      state.accountFormError = '';
      state.accountFormMode = 'simple';
      // Never reuse a sign-in from a different provider.
      state.oauthSession = null;
      break;
    case 'subscription-edit':
      state.subscriptionEditId = value;
      state.subscriptionDrawerOpen = true;
      break;
    case 'pricing-edit':
      state.pricingEditModel = value;
      state.pricingDrawerOpen = true;
      break;
    default: return;
  }
  state.managementReturnFocus = focus;
  render();
}

function openComparison(opener) {
  const availableModels = activePeriod({ applyAnalysis: false })?.models || {};
  const validCompare = (Array.isArray(state.prefs.modelCompare) ? state.prefs.modelCompare : [])
    .filter((item) => Object.prototype.hasOwnProperty.call(availableModels, item));
  if (validCompare.length !== (state.prefs.modelCompare || []).length) {
    state.prefs.modelCompare = validCompare;
    savePrefs({ modelCompare: validCompare });
  }
  if (validCompare.length < 2) {
    showToast(tr('analysis.compareNeedTwo'));
    return;
  }
  // Native openers do not take DOM focus.
  if (document.activeElement === opener) rememberManagementOpener(opener);
  state.modelCompareDrawerOpen = true;
  render();
}

function clearComparison() {
  state.prefs.modelCompare = [];
  state.modelCompareDrawerOpen = false;
  savePrefs({ modelCompare: [] });
  render();
}

function toggleComparison(key, event, compareModel) {
  const availableModels = activePeriod({ applyAnalysis: false })?.models || {};
  const current = (Array.isArray(state.prefs.modelCompare) ? state.prefs.modelCompare : [])
    .filter((item) => Object.prototype.hasOwnProperty.call(availableModels, item));
  if (current.includes(key)) {
    state.prefs.modelCompare = current.filter((item) => item !== key);
    if (state.prefs.modelCompare.length < 2) state.modelCompareDrawerOpen = false;
  } else if (current.length >= 4) {
    event?.preventDefault();
    if (compareModel?.type === 'checkbox') compareModel.checked = false;
    showToast(tr('analysis.compareLimit'));
    render();
    return;
  } else {
    state.prefs.modelCompare = [...current, key];
    state.modelCompareMode = true;
  }
  savePrefs({ modelCompare: state.prefs.modelCompare });
  render();
}

function clearFilters(dimension) {
  const patch = {};
  for (const [key, name] of [['analysisClient', 'client'], ['analysisModel', 'model'], ['analysisProject', 'project']]) {
    if (dimension === 'all' || dimension === name) {
      state.prefs[key] = '';
      patch[key] = '';
    }
  }
  savePrefs(patch);
  syncUrlForView(state.prefs.view, { replace: true });
  render();
}

function saveFilters() {
  els.content.querySelector('#analysis-filter-panel:popover-open')?.hidePopover();
  void saveCurrentAnalysisView().catch((error) => showToast(error?.message || tr('error.generic')));
}

function applyFilters(id) {
  void applySavedAnalysisView(id || '').catch((error) => showToast(error?.message || tr('error.generic')));
}

function deleteFilters(id) {
  deleteSavedAnalysisView(id || '');
}

function setSort(target, value) {
  const key = target === 'models' ? 'modelSort' : target === 'sessions' ? 'sessionSort' : 'projectSort';
  state.prefs[key] = String(value || (key === 'sessionSort' ? 'recent-desc' : 'tokens-desc'));
  savePrefs({ [key]: state.prefs[key] });
  render();
}

function setTrend(setting, value) {
  const allowed = {
    trendsStack: ['client', 'model'],
    trendsRange: ['7', '30', '90', '365', 'all'],
    trendsMetric: ['tokens', 'cost', 'activeTime']
  };
  if (!Object.hasOwn(allowed, setting) || !allowed[setting].includes(value)) return;
  if (setting === 'trendsStack') state.trendsIsolatedSeries = '';
  workspace.setChoice(setting, value);
}

function selectProvider(value) {
  state.limitProvider = value === ALL_PROVIDERS_OPTION_VALUE ? '' : value || '';
  animateDataUpdate();
  render();
}

function saveSetting(name, value) {
  if (desktopSettingControlValue(name) === undefined || isEditableSetting(name)) return;
  void saveDesktopSettings({ [name]: value });
}

function isEditableSetting(name) {
  return name === 'hubUrl' || name === 'deviceId';
}

const monitor = monitorActions(state, { render, selectRecord, showToast });
const workspace = createWorkspaceActions({
  state, savePrefs, render, animateDataUpdate, ensureHistory, switchView,
  deviceIdFromOptionValue, periodTabs, presetRangeWindow, fleetTimeZone,
  loadPresetRange, cancelPresetRange, openRange, syncUrlForView
});

bindWorkspaceActions({
  trace: monitor.command,
  navigate: switchView,
  openListRow: row => selectListRow(row, true),
  retryHistory,
  retryDetail() { statsDetails.clear(); render(); },
  searchUsage(key, value) {
    if (!['modelQuery', 'projectQuery', 'sessionQuery'].includes(key)) return;
    state.prefs[key] = String(value).slice(0, 256);
    queueSearchPrefWrite(key, state.prefs[key]);
    render();
  },
  selectRecord,
  exportModels: exportCurrentModels,
  copyModel: name => copyText(name).then(() => showToast(tr('analysis.modelCopied'))).catch(() => showToast(tr('error.generic'))),
  moreSessions() {
    const task = ensureSessionAnalytics({ append: Boolean(state.sessionAnalytics.nextCursor), force: true });
    if (task) void task.then(() => render({ quiet: true }));
  },
  isolateSeries(key) {
    state.trendsIsolatedSeries = state.trendsIsolatedSeries === key ? '' : key;
    render();
  },
  async submitRange(from, to) {
    openRange(true);
    els.rangeFrom.value = from;
    els.rangeTo.value = to;
    await applyCustomRange();
    if (!els.rangeError.classList.contains('hidden')) {
      showToast(els.rangeError.textContent);
      openRange(false);
    }
  },
  async changeSetting(name, value) {
    if (desktopSettingControlValue(name) === undefined) return;
    await saveDesktopSettings({ [name]: value });
    render({ quiet: true });
  },
  desktopAction: (name, value) => runDesktopAction(name, null, value),
  ...workspace, selectListRow, handleRowAction, openComparison, clearComparison, toggleComparison,
  clearFilters, applyFilters, saveFilters, deleteFilters,
  setSort, setTrend, selectProvider, saveSetting,
  toggleNavigation: () => openNav(!state.navOpen),
  refresh: refreshWorkspace, openRange, applyRange: applyCustomRange, clearRange: clearCustomRange,
  toggleRange: () => openRange(els.rangePopover.classList.contains('hidden'))
});

function bindEvents() {
  setupFluentInteractions();
  // Replay a render that was deferred because a transient control was open.
  // These are passive and idempotent: `render()` is a no-op unless a deferral is
  // actually pending, so a plain click or focus move costs one boolean read.
  // Capture phase, so the replay sees the state *before* a handler that opens a
  // new dropdown (which would otherwise be torn down by its own retry).
  for (const eventName of DEFERRED_RENDER_EVENTS) {
    document.addEventListener(eventName, renderDeferred, true);
  }
  document.addEventListener('pointerdown', (event) => {
    const insideMenu = event.target?.closest?.('details.row-action-menu');
    document.querySelectorAll('details.row-action-menu[open]').forEach((menu) => {
      if (menu !== insideMenu) menu.open = false;
    });
  });
  document.addEventListener('toggle', (event) => {
    const target = event.target;
    if (target?.matches?.('details.row-action-menu') && target.open) {
      document.querySelectorAll('details.row-action-menu[open]').forEach((other) => {
        if (other !== target) other.open = false;
      });
      const summary = target.querySelector(':scope > summary');
      const rect = summary?.getBoundingClientRect?.();
      target.classList.toggle('open-up', Boolean(rect && rect.bottom + 180 > window.innerHeight));
    }
    queueMicrotask(renderDeferred);
  }, true);
  window.addEventListener('popstate', () => {
    const route = routeFromLocation();
    switchView(route.view, {
      updateHistory: false,
      tab: route.usageTab || route.managementTab || route.limitTab,
      section: route.managementSection || ''
    });
  });

  els.primaryNav.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-view]');
    if (!btn) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    switchView(btn.dataset.view);
  });

  els.deviceFilter?.addEventListener('change', () => workspace.selectDevice(els.deviceFilter.value));
  document.getElementById('compactPeriod')?.addEventListener('change', event => {
    const value = event.currentTarget.value;
    if (value !== selectedScopeKey() && periodTabs().includes(value)) workspace.selectPeriod(value);
  });
  els.periodTabs.addEventListener('change', () => workspace.selectPeriod(String(els.periodTabs.value || '')));

  const chartTip = document.createElement('div');
  chartTip.id = 'chartTip';
  chartTip.className = 'chart-tip hidden';
  chartTip.setAttribute('role', 'tooltip');
  document.body.appendChild(chartTip);

  function placeChartTip(clientX, clientY) {
    const pad = 12;
    const rect = chartTip.getBoundingClientRect();
    let left = clientX + 14;
    let top = clientY + 14;
    if (left + rect.width + pad > window.innerWidth) left = clientX - rect.width - 14;
    if (top + rect.height + pad > window.innerHeight) top = clientY - rect.height - 14;
    chartTip.style.left = `${Math.max(pad, left)}px`;
    chartTip.style.top = `${Math.max(pad, top)}px`;
  }

  function showChartTip(text, clientX, clientY) {
    if (!text) {
      chartTip.classList.add('hidden');
      return;
    }
    chartTip.textContent = text;
    chartTip.classList.remove('hidden');
    placeChartTip(clientX, clientY);
  }

  // A missing client icon must not leave a broken-image glyph in a row, and the
  // old inline `onerror` could never do that under `script-src 'self'` — inline
  // event handlers are blocked, so the attribute silently did nothing. `error`
  // does not bubble, hence the capture phase on the rebuilt container.
  els.content.addEventListener('error', (event) => {
    const target = event.target;
    if (target instanceof HTMLImageElement && target.classList.contains('client-icon')) {
      target.classList.add('hidden');
    }
  }, true);

  els.content.addEventListener('pointerover', (event) => {
    const hit = event.target.closest('[data-tip]');
    if (!hit || !els.content.contains(hit)) return;
    showChartTip(hit.getAttribute('data-tip') || '', event.clientX, event.clientY);
  });
  els.content.addEventListener('pointermove', (event) => {
    const hit = event.target.closest('[data-tip]');
    if (!hit || !els.content.contains(hit)) {
      chartTip.classList.add('hidden');
      return;
    }
    showChartTip(hit.getAttribute('data-tip') || '', event.clientX, event.clientY);
  });
  els.content.addEventListener('pointerleave', () => {
    chartTip.classList.add('hidden');
  });

  state.modelEvidenceAvailable = isCapable('modelEvidence');
  if (state.modelEvidenceAvailable) monitor.bind(els.content);
  state.cancelEvidence = bindModelEvidence(els.content, writeHtmlIfChanged, renderDeferred, monitor);
  els.content.addEventListener('click', (event) => {
    // Desktop-only settings actions (folder picker, export, update check).
    const desktopAction = event.target.closest('[data-desktop-action]');
    if (desktopAction) {
      void runDesktopAction(desktopAction.dataset.desktopAction, desktopAction);
      return;
    }
    const managementDrawerClose = event.target.closest('[data-close-management-drawer]');
    if (managementDrawerClose) {
      const kind = managementDrawerClose.closest('.management-drawer')?.dataset.managementDrawer;
      closeManagementDrawer(kind);
      return;
    }
    const accountAdd = event.target.closest('[data-account-add]');
    if (accountAdd) {
      rememberManagementOpener(accountAdd);
      state.accountEditId = '';
      state.accountDrawerOpen = true;
      state.accountFormError = '';
      state.accountFormMode = 'simple';
      state.accountSelectedProvider = 'deepseek';
      state.oauthSession = null;
      render();
      return;
    }
    const usageTab = event.target.closest('[data-usage-tab]');
    if (usageTab) return workspace.selectUsageTab(usageTab.dataset.usageTab);
    const managementTab = event.target.closest('[data-management-tab]');
    if (managementTab) {
      const nextTab = managementTab.dataset.managementTab === 'pricing' ? 'pricing' : 'subscriptions';
      state.prefs.managementTab = nextTab;
      state.prefs.managementSection = 'consumption';
      savePrefs({ managementTab: nextTab, managementSection: 'consumption' });
      switchView('settings', { tab: nextTab, section: 'consumption' });
      return;
    }
    const analysisToggle = event.target.closest('[data-analysis-toggle]');
    if (analysisToggle) {
      if (analysisToggle.hasAttribute('popovertarget')) return;
      state.analysisFilterOpen = !state.analysisFilterOpen;
      render();
      return;
    }
    const clearAnalysis = event.target.closest('[data-clear-analysis]');
    if (clearAnalysis) return clearFilters(clearAnalysis.dataset.clearAnalysis);
    const saveAnalysis = event.target.closest('[data-save-analysis-view]');
    if (saveAnalysis) return saveFilters();
    const applySavedView = event.target.closest('[data-apply-saved-view]');
    if (applySavedView) return applyFilters(applySavedView.dataset.applySavedView);
    const deleteSavedView = event.target.closest('[data-delete-saved-view]');
    if (deleteSavedView) return deleteFilters(deleteSavedView.dataset.deleteSavedView);
    const suggestion = event.target.closest('[data-model-suggestion]');
    if (suggestion) {
      const input = els.content.querySelector('[data-model-search]');
      if (!input) return;
      const model = suggestion.dataset.modelSuggestion;
      input.value = input.value === model ? '' : model;
      applyUsageSearchInput(input, { immediate: true });
      els.content.querySelector('[data-model-search]')?.focus({ preventScroll: true });
      return;
    }
    const toggleCompareMode = event.target.closest('[data-toggle-compare-mode]');
    if (toggleCompareMode) return workspace.setCompareMode(!state.modelCompareMode);
    const openCompareDrawer = event.target.closest('[data-open-compare-drawer]');
    if (openCompareDrawer) return openComparison(openCompareDrawer);
    const clearCompare = event.target.closest('[data-clear-compare]');
    if (clearCompare) return clearComparison();
    const toggleModelColumns = event.target.closest('[data-toggle-model-columns]');
    if (toggleModelColumns) return workspace.setColumns(state.modelShowAllColumns ? 'compact' : 'full');
    const isolateSeries = event.target.closest('[data-isolate-series]');
    if (isolateSeries) {
      const key = isolateSeries.dataset.isolateSeries || '';
      state.trendsIsolatedSeries = state.trendsIsolatedSeries === key ? '' : key;
      render();
      return;
    }
    const clearIsolateSeries = event.target.closest('[data-clear-isolate-series]');
    if (clearIsolateSeries) {
      state.trendsIsolatedSeries = '';
      render();
      return;
    }
    const clearDeviceFilter = event.target.closest('[data-clear-device-filter]');
    if (clearDeviceFilter) {
      state.prefs.deviceFilter = '';
      savePrefs({ deviceFilter: '' });
      animateDataUpdate();
      render();
      return;
    }
    const selectModel = event.target.closest('[data-select-model]');
    if (selectModel) return selectRecord('models', selectModel.dataset.selectModel || '');
    const closeModel = event.target.closest('[data-close-model]');
    if (closeModel) return selectRecord('models', '');
    const compareModel = event.target.closest('[data-compare-model]');
    if (compareModel) return toggleComparison(compareModel.dataset.compareModel, event, compareModel);
    const modelSort = event.target.closest('[data-model-sort]');
    if (modelSort) {
      state.prefs.modelSort = modelSort.dataset.modelSort || 'tokens-desc';
      savePrefs({ modelSort: state.prefs.modelSort });
      render();
      return;
    }
    const filterClient = event.target.closest('[data-filter-client]');
    if (filterClient) {
      state.prefs.analysisClient = filterClient.dataset.filterClient || '';
      state.prefs.selectedModelId = '';
      savePrefs({ analysisClient: state.prefs.analysisClient, selectedModelId: '' });
      render();
      return;
    }
    const filterProject = event.target.closest('[data-filter-project]');
    if (filterProject) {
      state.prefs.analysisProject = filterProject.dataset.filterProject || '';
      state.prefs.selectedModelId = '';
      savePrefs({ analysisProject: state.prefs.analysisProject, selectedModelId: '' });
      switchView('usage', { tab: 'projects' });
      return;
    }
    const loadMoreSessions = event.target.closest('[data-load-more-sessions]');
    if (loadMoreSessions) {
      const append = state.sessionAnalytics.rows.length > 0 && Boolean(state.sessionAnalytics.nextCursor);
      const request = ensureSessionAnalytics({ append, force: !append });
      render();
      if (request) void request.then(() => render({ quiet: true }));
      return;
    }
    const selectSession = event.target.closest('[data-select-session]');
    if (selectSession) return selectRecord('sessions', selectSession.dataset.selectSession || '');
    const closeSession = event.target.closest('[data-close-session]');
    if (closeSession) return selectRecord('sessions', '');
    const exportModels = event.target.closest('[data-export-models]');
    if (exportModels) {
      exportCurrentModels();
      return;
    }
    const copyModel = event.target.closest('[data-copy-model]');
    if (copyModel) {
      event.preventDefault();
      event.stopPropagation();
      void copyText(copyModel.dataset.copyModel || '').then(() => showToast(tr('analysis.modelCopied'))).catch(() => showToast(tr('error.generic')));
      return;
    }
    const jumpView = event.target.closest('[data-jump-view]');
    if (jumpView) {
      const view = jumpView.dataset.jumpView;
      if (jumpView.dataset.jumpTool) {
        state.prefs.selectedToolId = jumpView.dataset.jumpTool;
        savePrefs({ selectedToolId: state.prefs.selectedToolId });
      }
      if (jumpView.dataset.jumpDevice) {
        state.prefs.selectedDeviceId = jumpView.dataset.jumpDevice;
        savePrefs({ selectedDeviceId: state.prefs.selectedDeviceId });
      }
      if (jumpView.dataset.pricingModel) {
        state.pricingEditModel = jumpView.dataset.pricingModel;
        state.pricingDrawerOpen = true;
      }
      // A jump to a folded view lands on the Management page's owning section.
      if (VIEW_REDIRECTS[view]) {
        switchView(VIEW_REDIRECTS[view], {
          tab: jumpView.dataset.jumpUsageTab || '',
          section: VIEW_SECTION_REDIRECTS[view] || ''
        });
        return;
      }
      switchView(view, { tab: jumpView.dataset.jumpUsageTab || '', section: jumpView.dataset.jumpSection || '' });
      return;
    }
    const sessionRevoke = event.target.closest('[data-session-revoke]');
    if (sessionRevoke) {
      void revokeDeviceSession(sessionRevoke.dataset.sessionRevoke);
      return;
    }
    const sessionRevokeAll = event.target.closest('[data-session-revoke-all]');
    if (sessionRevokeAll) {
      void revokeAllDeviceSessions();
      return;
    }
    const webSignOut = event.target.closest('[data-web-signout]');
    if (webSignOut) {
      void signOutFromHub();
      return;
    }
    const pwaInstall = event.target.closest('[data-pwa-install]');
    if (pwaInstall) {
      if (!state.deferredInstall) return;
      const promptEvent = state.deferredInstall;
      state.deferredInstall = null;
      void promptEvent.prompt().then(() => promptEvent.userChoice).catch(() => {}).finally(() => refreshPwaUi());
      return;
    }
    if (event.target.closest('[data-retry-range]')) {
      workspace.selectPeriod(state.prefs.period);
      return;
    }
    const retryDashboard = event.target.closest('[data-retry-dashboard]');
    if (retryDashboard) statsDetails.clear();
    if (retryDashboard) {
      void bootstrapAuthorized().catch((error) => {
        state.error = error;
        state.loading = false;
        render();
      });
      return;
    }
    if (event.target.closest('[data-retry-history]')) return retryHistory();
    const managementRetry = event.target.closest('[data-management-retry]');
    if (managementRetry) {
      if (managementRetry.dataset.managementRetry === 'retry-dashboard') {
        statsDetails.clear();
        render();
      }
      if (managementRetry.dataset.managementRetry === 'subscriptions-retry') void loadSubscriptions({ force: true });
      if (managementRetry.dataset.managementRetry === 'pricing-retry') void loadPricing({ force: true });
      if (managementRetry.dataset.managementRetry === 'accounts-retry') void loadAccounts({ force: true });
      return;
    }
    const limitsRefreshAll = event.target.closest('[data-limits-refresh-all]');
    if (limitsRefreshAll) {
      void refreshAllLimits();
      return;
    }
    const command = rowCommand(event.target);
    if (command) return handleRowAction(command);
    const accountReset = event.target.closest('[data-account-reset]');
    if (accountReset) {
      clearFormDraft(`account:${state.accountEditId || 'new'}`);
      state.accountDrawerOpen = false;
      state.accountEditId = '';
      state.accountFormError = '';
      state.accountFormMode = 'simple';
      render();
      return;
    }
    const accountClearCredential = event.target.closest('[data-account-clear-credential]');
    if (accountClearCredential) {
      void clearAccountCredential(accountClearCredential.dataset.accountClearCredential);
      return;
    }
    const accountMode = event.target.closest('fluent-button[data-account-mode]');
    if (accountMode) {
      state.accountFormMode = accountMode.dataset.accountMode;
      state.accountFormError = '';
      render();
      return;
    }
    const accountOAuthStart = event.target.closest('[data-account-oauth-start]');
    if (accountOAuthStart) {
      const form = accountOAuthStart.closest('form');
      const providerInput = form?.querySelector('[data-account-provider-input]');
      const provider = String(providerInput?.value || accountOAuthStart.dataset.accountOAuthStart || state.accountSelectedProvider || '').trim().toLowerCase();
      state.oauthLoading = true;
      render();
      void (async () => {
        try {
          const res = await fetchJson('/api/accounts/oauth/start', {
            secret: state.secret,
            method: 'POST',
            body: { provider }
          });
          state.oauthSession = res;
        } catch (err) {
          showToast(err.message || tr('error.generic'));
        } finally {
          state.oauthLoading = false;
          render();
        }
      })();
      return;
    }
    const accountOAuthOpen = event.target.closest('[data-account-oauth-open]');
    if (accountOAuthOpen) {
      const url = accountOAuthOpen.dataset.accountOauthOpen;
      void (async () => {
        try {
          await openExternal(url);
        } catch {
          showToast(tr('error.generic'));
        }
      })();
      return;
    }
    const accountOAuthCopy = event.target.closest('[data-account-oauth-copy]');
    if (accountOAuthCopy) {
      const url = accountOAuthCopy.dataset.accountOauthCopy;
      void (async () => {
        try {
          const ok = await copyText(url);
          if (ok === false) throw new Error('clipboard_unavailable');
          showToast(tr('accounts.oauthLinkCopied'));
        } catch {
          showToast(tr('accounts.oauthLinkCopyFailed'));
        }
      })();
      return;
    }
    const topUpAdd = event.target.closest('[data-topup-add]');
    if (topUpAdd) {
      const form = topUpAdd.closest('[data-subscription-form]');
      const ledger = form?.querySelector('[data-topup-ledger]');
      if (!form || !ledger) return;
      const id = `top_new_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      ledger.insertAdjacentHTML('beforeend', subscriptionTopUpRowHtml({ id, date: '', amount: '' }));
      rememberFormDraft(form);
      ledger.querySelector(`[data-topup-id="${id}"] [data-topup-date]`)?.focus();
      return;
    }
    const topUpRemove = event.target.closest('[data-topup-remove]');
    if (topUpRemove) {
      const form = topUpRemove.closest('[data-subscription-form]');
      const row = topUpRemove.closest('[data-topup-row]');
      if (!form || !row) return;
      row.remove();
      rememberFormDraft(form);
      return;
    }
    const subscriptionAdd = event.target.closest('[data-subscription-add]');
    if (subscriptionAdd) {
      rememberManagementOpener(subscriptionAdd);
      state.subscriptionEditId = '';
      state.subscriptionDrawerOpen = true;
      render();
      return;
    }
    const subscriptionReloadLatest = event.target.closest('[data-subscription-reload-latest]');
    if (subscriptionReloadLatest) {
      for (const key of state.formDrafts.keys()) {
        if (key.startsWith('subscription:')) state.formDrafts.delete(key);
      }
      if (state.subscriptionsPending) {
        state.subscriptions = state.subscriptionsPending;
        state.subscriptionsPending = null;
        state.subscriptionsConflict = false;
        state.subscriptionEditId = '';
        state.subscriptionDrawerOpen = false;
        render();
      } else {
        void loadSubscriptions({ force: true });
      }
      return;
    }
    const subscriptionReset = event.target.closest('[data-subscription-reset]');
    if (subscriptionReset) {
      clearFormDraft(`subscription:${state.subscriptionEditId || 'new'}`);
      state.subscriptionEditId = '';
      state.subscriptionDrawerOpen = false;
      render();
      return;
    }
    const pricingRefresh = event.target.closest('[data-pricing-refresh-all]');
    if (pricingRefresh) {
      void fetchAllPricing();
      return;
    }
    const pricingAdd = event.target.closest('[data-pricing-add]');
    if (pricingAdd) {
      rememberManagementOpener(pricingAdd);
      state.pricingEditModel = '';
      state.pricingDrawerOpen = true;
      render();
      return;
    }
    const limitProvider = event.target.closest('[data-limit-provider]');
    if (limitProvider) return;
    const row = event.target.closest('[data-select-tool], [data-select-device]');
    if (row && !event.target.closest('[data-delete-device]')) selectListRow(row.dataset);
  });

  const applyUsageSearchInput = (target, { immediate = false } = {}) => {
    const modelSearch = target?.closest?.('[data-model-search]');
    const usageSearch = target?.closest?.('[data-usage-search]');
    if (!modelSearch && !usageSearch) return;
    const key = modelSearch ? 'modelQuery' : usageSearch.dataset.usageSearch === 'sessions' ? 'sessionQuery' : 'projectQuery';
    state.prefs[key] = String(target.value || '').slice(0, 256);
    queueSearchPrefWrite(key, state.prefs[key]);
    if (!modelSearch && usageSearch.dataset.usageSearch === 'sessions' && sessionQueryEnabled()) {
      state.sessionAnalytics.stale = true;
      clearTimeout(state.sessionQueryDebounce);
      state.sessionQueryDebounce = setTimeout(() => {
        state.sessionQueryDebounce = null;
        state.sessionAnalytics.key = '';
        // An earlier keystroke can finish debouncing with IME text still
        // marked. Keep the editor mounted until compositionend reschedules.
        if (!state.searchComposing) render();
      }, 300);
      return;
    }
    if (modelSearch) syncUrlForView('usage', { replace: true });
    clearTimeout(state.searchRenderDebounce);
    if (immediate || !state.prefs[key]) {
      state.searchRenderDebounce = null;
      render();
    } else {
      state.searchRenderDebounce = setTimeout(() => {
        state.searchRenderDebounce = null;
        if (!state.searchComposing) render();
      }, 120);
    }
  };

  els.content.addEventListener('compositionstart', (event) => {
    if (event.target?.closest?.('[data-model-search], [data-usage-search]')) {
      state.searchComposing = true;
    }
  });
  els.content.addEventListener('compositionend', (event) => {
    if (!state.searchComposing) return;
    state.searchComposing = false;
    applyUsageSearchInput(event.target, { immediate: true });
  });

  els.content.addEventListener('input', (event) => {
    const remoteSecretInput = event.target.closest?.('[data-hub-secret-input]');
    if (remoteSecretInput) state.hubSecretDraft = String(remoteSecretInput.value ?? '');
    rememberFormDraft(event.target);
    syncWebSettingsFormState(event.target.closest('[data-web-settings-form]'));
    if (event.isComposing || state.searchComposing) return;
    applyUsageSearchInput(event.target);
  });

  // A section-rail click on the Management page persists the choice and keeps
  // the URL in step, so a refresh or a bookmark returns to the same section.
  els.content.addEventListener('settings-section-change', (event) => {
    const section = String(event.detail?.section || '');
    if (!managementSections().includes(section)) return;
    state.prefs.managementSection = section;
    savePrefs({ managementSection: section });
    syncUrlForView('settings', { replace: true, tab: state.prefs.managementTab });
  });

  els.content.addEventListener('change', (event) => {
    syncWebSettingsFormState(event.target.closest?.('[data-web-settings-form]'));
    const analysisFilter = event.target.closest?.('[data-analysis-filter]');
    if (analysisFilter) return workspace.setFilter(analysisFilter.dataset.analysisFilter, analysisFilter.value);
    const savedAnalysis = event.target.closest?.('[data-saved-analysis-view]');
    if (savedAnalysis) {
      void applySavedAnalysisView(String(savedAnalysis.value || '')).catch((error) => showToast(error?.message || tr('error.generic')));
      return;
    }
    const compare = event.target.closest?.('fluent-switch[name="modelCompare"]');
    if (compare) return workspace.setCompareMode(compare.checked);
    const columns = event.target.closest?.('fluent-radio-group[name="modelColumns"]');
    if (columns) return workspace.setColumns(columns.value);
    const modelSort = event.target.closest?.('[data-model-sort-select]');
    if (modelSort) return setSort('models', modelSort.value);
    const usageSort = event.target.closest?.('[data-usage-list-sort]');
    if (usageSort) return setSort(usageSort.dataset.usageListSort, usageSort.value);
    const trendsDevice = event.target.closest?.('[data-trends-device]');
    if (trendsDevice) return workspace.selectDevice(trendsDevice.value);
    const trendsSetting = event.target.closest?.('[data-trends-setting]');
    if (trendsSetting) return setTrend(trendsSetting.dataset.trendsSetting, trendsSetting.value);
    const choice = event.target.closest?.('fluent-radio-group[data-selection]');
    if (choice) return workspace.setChoice(choice.dataset.selection, String(choice.value || ''));
    const accountProvider = event.target.closest?.('[data-account-provider-select]');
    if (accountProvider) {
      const provider = String(accountProvider.value || '').trim().toLowerCase();
      const providerInput = accountProvider.closest('form')?.querySelector('[data-account-provider-input]');
      if (providerInput) providerInput.value = provider;
      if (!provider || provider === state.accountSelectedProvider) return;
      state.accountSelectedProvider = provider;
      state.oauthSession = null;
      state.accountFormError = '';
      state.accountFormMode = isBrowserLoginProvider(provider) ? 'oauth' : 'simple';
      animateDataUpdate();
      render();
      return;
    }
    rememberFormDraft(event.target);
    const subscriptionKind = event.target.closest('[data-subscription-kind]');
    if (subscriptionKind) {
      animateDataUpdate();
      render();
      return;
    }
    const provider = event.target.closest('[data-limit-provider]');
    if (provider) selectProvider(provider.value);
  });

  // Desktop settings persist on change: a form round-trip would be needed to
  // batch them, but each control owns exactly one key. The transfer form's two
  // device pickers are kept apart here: a collision moves the other dropdown to
  // an unused device, so the pair can never be submitted as same-device (the
  // Hub rejects that with `same_device`).
  els.content.addEventListener('change', (event) => {
    const transferForm = event.target.closest('[data-transfer-form]');
    if (transferForm) {
      const source = transferForm.querySelector('[name="sourceDevice"]');
      const target = transferForm.querySelector('[name="targetDevice"]');
      if (source?.value && target?.value && source.value === target.value) {
        const alternative = [...target.querySelectorAll('fluent-option')]
          .map((option) => option.value)
          .find((value) => value !== source.value);
        if (alternative) setFluentDropdownValue(target, alternative);
      }
      state.transferSelection = {
        source: String(source?.value || ''),
        target: String(target?.value || '')
      };
      return;
    }
    const control = event.target.closest('[data-desktop-settings] [name]');
    if (!control || control.closest('[data-model-evidence-form], [data-monitor-field]')) return;
    const form = control.closest('[data-desktop-settings]');
    if (!form) return;
    if (control.matches('fluent-radio-group')) {
      setFluentRadioGroupValue(control, control.value);
    }
    void saveDesktopSettings(readDesktopSettingsPatch(form, control.getAttribute('name')), form);
  });

  els.content.addEventListener('submit', (event) => {
    const webSettingsForm = event.target.closest('[data-web-settings-form]');
    if (webSettingsForm) {
      event.preventDefault();
      void saveWebSettingsForm(webSettingsForm).catch((error) => {
        showToast(error.message || tr('error.generic'));
      });
      return;
    }
    const transferForm = event.target.closest('[data-transfer-form]');
    if (transferForm) {
      event.preventDefault();
      void submitTransfer(transferForm).then((error) => {
        if (error) showToast(error);
      }).catch((error) => {
        showToast(error?.message || tr('error.generic'));
      });
      return;
    }
    const accountForm = event.target.closest('[data-account-form]');
    if (accountForm) {
      event.preventDefault();
      void saveAccountFromForm(accountForm).catch((error) => {
        state.accountFormError = error.message || tr('error.generic');
        showToast(state.accountFormError);
        render();
      });
      return;
    }
    const subscriptionForm = event.target.closest('[data-subscription-form]');
    if (subscriptionForm) {
      event.preventDefault();
      try {
        const next = subscriptionRecords().filter((record) => record.id !== state.subscriptionEditId);
        next.push(subscriptionFromForm(subscriptionForm));
        void saveSubscriptions(next, { closeDrawer: true });
      } catch (error) {
        showToast(error.message || tr('error.generic'));
      }
      return;
    }
    const pricingFormElement = event.target.closest('[data-pricing-form]');
    if (pricingFormElement) {
      event.preventDefault();
      void savePricingForm(pricingFormElement);
    }
  });

  els.refreshBtn.addEventListener('click', refreshWorkspace);

  els.customRangeBtn.addEventListener('click', () => openRange(els.rangePopover.classList.contains('hidden')));
  els.rangeClose.addEventListener('click', () => openRange(false));
  els.rangeApply.addEventListener('click', () => void applyCustomRange());
  els.rangeClear.addEventListener('click', () => clearCustomRange());
  els.rangePopover.addEventListener('click', (event) => {
    if (event.target === els.rangePopover) openRange(false);
  });

  if (els.menuToggle) {
    els.menuToggle.addEventListener('click', () => openNav(!state.navOpen));
  }
  if (els.navScrim) {
    els.navScrim.addEventListener('click', () => openNav(false));
  }
  window.addEventListener('keydown', (event) => {
    if (trapOverlayFocus(event)) return;
    if (event.key === 'Escape') {
      if (els.content.querySelector('#analysis-filter-panel:popover-open')) return;
      if (!els.rangePopover.classList.contains('hidden')) {
        event.preventDefault();
        openRange(false);
        return;
      }
      // A Fluent dropdown popover is its own overlay: Escape must close it
      // before this handler starts closing page-level overlays under it.
      const openPopover = els.content.querySelector('fluent-dropdown fluent-listbox:popover-open');
      if (openPopover) return;
      const openRowMenu = els.content.querySelector('details.row-action-menu[open]');
      if (openRowMenu) {
        event.preventDefault();
        openRowMenu.open = false;
        openRowMenu.querySelector(':scope > summary')?.focus({ preventScroll: true });
        return;
      }
      const managementDrawer = els.content.querySelector('.management-drawer:not(.hidden)');
      if (managementDrawer) {
        event.preventDefault();
        closeManagementDrawer(managementDrawer.dataset.managementDrawer);
        return;
      }
      if (!els.settingsDrawer.classList.contains('hidden')) {
        event.preventDefault();
        openSettings(false);
        return;
      }
      openNav(false);
    }
  });
  window.addEventListener('resize', () => {
    if (state.navOpen && !isMobileNav()) openNav(false);
    refreshPwaUi();
  });

  const navigateToSettingsAndCloseNav = () => {
    openNav(false);
    switchView('settings');
  };
  els.customRangeBtn?.setAttribute('aria-controls', 'rangePopover');
  els.customRangeBtn?.setAttribute('aria-expanded', 'false');
  els.settingsOpen?.addEventListener('click', navigateToSettingsAndCloseNav);
  if (els.settingsOpenTop) {
    els.settingsOpenTop.addEventListener('click', navigateToSettingsAndCloseNav);
  }
  els.settingsDrawer.querySelectorAll('[data-close-settings]').forEach((el) => {
    el.addEventListener('click', () => openSettings(false));
  });

  // The install prompt and offline shell only exist in a browser. The desktop
  // client sets capabilities.pwa=false and these listeners stay unbound.
  if (isCapable('pwa')) {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      state.deferredInstall = event;
      refreshPwaUi();
    });
    window.addEventListener('appinstalled', () => {
      state.deferredInstall = null;
      state.pwaDismissed = true;
      writeFlag('token-monitor.hub.pwaDismissed', '1');
      refreshPwaUi();
      showToast(tr('pwa.installed'));
    });
  }
  if (els.pwaInstallBtn) {
    els.pwaInstallBtn.addEventListener('click', async () => {
      if (!state.deferredInstall) return;
      const promptEvent = state.deferredInstall;
      state.deferredInstall = null;
      try {
        await promptEvent.prompt();
        await promptEvent.userChoice;
      } catch {
        /* user dismissed native sheet */
      }
      refreshPwaUi();
    });
  }
  if (els.pwaDismissBtn) {
    els.pwaDismissBtn.addEventListener('click', () => {
      state.pwaDismissed = true;
      writeFlag('token-monitor.hub.pwaDismissed', '1');
      refreshPwaUi();
    });
  }
  els.saveSettingsBtn?.addEventListener('click', async () => {
    const previousLanguage = state.prefs.language || 'auto';
    const previousCurrency = state.prefs.currency || 'USD';
    const previousHomeLimit = state.prefs.homeLimitAccountCount;
    state.prefs.language = els.languageSelect.value;
    state.prefs.theme = els.themeSelect.value;
    state.prefs.currency = els.currencySelect.value;
    if (els.homeLimitAccountCount) {
      state.prefs.homeLimitAccountCount = clampHomeLimitAccountCount(els.homeLimitAccountCount.value, 3);
      els.homeLimitAccountCount.value = String(state.prefs.homeLimitAccountCount);
    }
    savePrefs({
      language: state.prefs.language,
      theme: state.prefs.theme,
      currency: state.prefs.currency,
      homeLimitAccountCount: state.prefs.homeLimitAccountCount
    });
    const nextSecret = els.settingsSecret?.value.trim() || '';
    const secretChanged = nextSecret !== state.secret;
    const localeChanged = previousLanguage !== state.prefs.language || previousCurrency !== state.prefs.currency;
    const homeLimitChanged = previousHomeLimit !== state.prefs.homeLimitAccountCount;
    openSettings(false);
    await runThemeTransition({
      targetTheme: resolveEffectiveTheme(state.prefs.theme),
      apply: () => {
        applyTheme();
        if (localeChanged) applyLocale();
        else if (homeLimitChanged) render();
      },
      onFinish: () => renderDeferred()
    });
    if (secretChanged) {
      const ok = await tryConnect(nextSecret, true, { persist: true });
      if (!ok) return;
    }
    showToast(tr('toast.saved'));
  });
  els.signOutBtn?.addEventListener('click', () => {
    openSettings(false);
    void signOutFromHub();
  });

  els.authForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    await tryConnect(els.secretInput.value, els.rememberSecret.checked, { persist: true });
  });
}

// Desktop-only settings live in the main process: the collector cadence, the
// window surface and the update channel are all owned there, and the shared UI
// only renders their current values.
async function loadDesktopSettings() {
  const desktop = getTransport().desktop;
  if (!desktop) return;
  try {
    const [settings, info, syncHealth, snapshotMeta, appUpdateState] = await Promise.all([
      desktop.getSettings(),
      desktop.getAppInfo ? desktop.getAppInfo() : Promise.resolve({}),
      desktop.getSyncHealth ? desktop.getSyncHealth() : Promise.resolve(null),
      desktop.getSnapshotMeta ? desktop.getSnapshotMeta() : Promise.resolve(null),
      desktop.getAppUpdateState ? desktop.getAppUpdateState() : Promise.resolve(null)
    ]);
    state.desktopSettings = settings || {};
    const initialResolved = normalizeResolvedTheme(state.desktopSettings.resolvedTheme);
    if (initialResolved) authoritativeResolvedTheme = initialResolved;
    state.desktopInfo = info || {};
    state.desktopAppUpdate = appUpdateState || null;
    state.desktopSyncHealth = syncHealth || null;
    state.desktopConnectionError = null;
    state.desktopSnapshotMeta = snapshotMeta || syncHealth?.snapshot || null;
    renderDesktopSyncStatus();
  } catch (error) {
    // A settings read failure must not blank the whole dashboard; the section
    // simply renders with defaults until the next successful read.
    state.desktopSettings = {};
    state.desktopInfo = {};
    state.desktopSyncHealth = null;
    state.desktopConnectionError = { channel: 'rest', code: 'sync_failed', status: null };
    state.desktopSnapshotMeta = null;
    console.warn('Could not load desktop settings:', error?.message || error);
  }
}

function desktopSettingControlValue(name, settings = {}) {
  switch (name) {
    case 'startAtLogin': return settings.startAtLogin === true;
    case 'startHidden': return settings.startHidden !== false;
    case 'closeToTray': return settings.closeToTray !== false;
    case 'allowInsecureHubHttp': return settings.allowInsecureHubHttp === true;
    case 'windowSurface': return settings.windowSurface || 'regular';
    case 'language': return settings.language || 'auto';
    case 'theme': return settings.theme || 'system';
    case 'currency': return settings.currency || 'USD';
    case 'reduceMotion': return settings.reduceMotion || 'system';
    case 'updateChannel': return settings.updateChannel === 'preview' ? 'preview' : 'stable';
    case 'hubMode': return settings.hubMode === 'client' ? 'client' : 'local';
    case 'hubUrl':
    case 'deviceId': return String(settings[name] ?? '');
    default: return undefined;
  }
}

function isEditableTextControl(element) {
  return Boolean(element?.matches?.('fluent-text-input, input, textarea'));
}

function clearDesktopSettingDraft(form) {
  if (!form) return;
  const key = draftKeyForForm(form);
  if (!key) return;
  const active = document?.activeElement;
  if (active && form.contains(active) && isEditableTextControl(active)) return;
  clearFormDraft(key);
}

/** Reconcile rendered desktop controls with `state.desktopSettings` after saves, failures, or skipped DOM writes. */
function syncDesktopSettingsControls() {
  if (!els.content?.querySelectorAll) return;
  const settings = state.desktopSettings || {};
  const active = document?.activeElement;
  for (const scope of els.content.querySelectorAll('[data-desktop-settings]')) {
    const draft = state.formDrafts?.get(draftKeyForForm(scope));
    for (const control of scope.querySelectorAll('[name]')) {
      const name = String(control.name || '').trim();
      if (!name) continue;
      const expected = desktopSettingControlValue(name, settings);
      if (expected === undefined) continue;
      if (control.matches('fluent-switch, fluent-checkbox')) {
        if (Boolean(control.checked) !== expected) control.checked = expected;
        if ('dirtyChecked' in control) control.dirtyChecked = false;
        control.toggleAttribute?.('checked', expected);
      } else if (control.matches('fluent-radio-group')) {
        setFluentRadioGroupValue(control, expected);
      } else if (control.matches('fluent-dropdown')) {
        if (control.listbox?.matches?.(':popover-open')) continue;
        if (String(control.value ?? '') !== expected) setFluentDropdownValue(control, expected);
      } else if (isEditableTextControl(control)) {
        if (control === active && draft?.dirty) continue;
        if (String(control.value ?? '') !== expected) control.value = expected;
      }
    }
  }
}

/** Persist a desktop settings patch and refresh the cached snapshot. */
async function saveDesktopSettings(patch, form = null, { forceSurfaceRefresh = false } = {}) {
  const desktop = getTransport().desktop;
  if (!desktop) return false;
  const previousSettings = state.desktopSettings || {};
  const previousHubMode = previousSettings.hubMode === 'client' ? 'client' : 'local';
  const previousSurface = previousSettings.effectiveWindowSurface || previousSettings.windowSurface || 'regular';
  const previousSavedSurface = previousSettings.windowSurface || previousSurface;
  const previousThemePref = (pendingThemeSeq > 0 && pendingThemePref)
    || state.prefs.theme
    || previousSettings.theme
    || 'system';
  const surfaceChanging = patch?.windowSurface !== undefined
    && (patch.windowSurface !== previousSavedSurface || forceSurfaceRefresh);
  const themeChanging = !surfaceChanging && patch?.theme !== undefined && patch.theme !== previousThemePref;
  let themeOptimisticallyApplied = false;
  const myThemeSeq = themeChanging ? ++themeMutationSeq : 0;
  if (themeChanging) {
    pendingThemeSeq = myThemeSeq;
    pendingThemePref = String(patch.theme || 'system');
  }
  try {
    let next;
    if (surfaceChanging) {
      const scrollTop = Math.max(0, Math.round(document.querySelector('.main')?.scrollTop || 0));
      await desktop.prepareSurfaceTransition?.({
        hash: window.location?.hash || '',
        scrollTop,
        focusSurface: forceSurfaceRefresh
      });
      next = await desktop.updateSettings(patch);
    } else if (themeChanging) {
      if (patch.reduceMotion !== undefined) {
        syncFluentMotion(patch.reduceMotion || 'system');
      }
      const nextThemePref = String(patch.theme || 'system');
      const isSystemTarget = nextThemePref === 'system';
      const targetTheme = isSystemTarget ? null : resolveEffectiveTheme(nextThemePref);
      let updatePromise;
      const transitionResult = await runHostThemeTransition({
        targetTheme,
        force: isSystemTarget,
        apply: () => {
          if (myThemeSeq !== themeMutationSeq) return;
          state.prefs.theme = nextThemePref;
          themeOptimisticallyApplied = true;
          if (!isSystemTarget) applyTheme();
        },
        commit: () => {
          if (myThemeSeq !== themeMutationSeq) return undefined;
          updatePromise = desktop.updateSettings(patch);
          return updatePromise;
        },
        afterCommit: (committed) => {
          if (myThemeSeq !== themeMutationSeq) return;
          const resolved = normalizeResolvedTheme(committed?.resolvedTheme);
          if (resolved) authoritativeResolvedTheme = resolved;
          if (isSystemTarget || resolved) {
            applyTheme({ resolvedTheme: resolved });
          }
        },
        onFinish: () => {
          if (myThemeSeq === themeMutationSeq) {
            pendingThemeSeq = 0;
            pendingThemePref = null;
          }
          reconcileThemeAfterTransition();
        }
      });
      if (transitionResult?.superseded || myThemeSeq !== themeMutationSeq) {
        return true;
      }
      next = await (updatePromise || desktop.updateSettings(patch));
      if (myThemeSeq !== themeMutationSeq) {
        return true;
      }
      const nextResolved = normalizeResolvedTheme(next?.resolvedTheme);
      if (nextResolved) authoritativeResolvedTheme = nextResolved;
      if (next && !isAnyThemeTransitioning()) {
        pendingThemeSeq = 0;
        pendingThemePref = null;
      }
    } else {
      next = await desktop.updateSettings(patch);
    }
    if (next) {
      state.desktopSettings = pendingThemeSeq > 0 && pendingThemePref && next.theme !== pendingThemePref
        ? { ...next, theme: pendingThemePref }
        : next;
    }
    state.desktopConnectionError = null;
    clearDesktopSettingDraft(form);
    syncFluentMotion(state.desktopSettings?.reduceMotion || 'system');
    adoptDesktopPrefs(next);
    if (themeChanging && myThemeSeq === themeMutationSeq && !isAnyThemeTransitioning()) {
      reconcileThemeAfterTransition();
    }
    const nextHubMode = state.desktopSettings?.hubMode === 'client' ? 'client' : 'local';
    if (nextHubMode !== previousHubMode) {
      render({ quiet: true });
    } else if (renderPending) {
      renderDeferred();
    }
    syncDesktopSettingsControls();
    renderDesktopConnectionError();
    return true;
  } catch (error) {
    if (surfaceChanging) desktop.cancelSurfaceTransition?.();
    if (themeChanging && myThemeSeq === themeMutationSeq) {
      pendingThemeSeq = 0;
      pendingThemePref = null;
    }
    if (themeOptimisticallyApplied && myThemeSeq === themeMutationSeq) {
      state.prefs.theme = previousThemePref;
      withFrozenThemeTransitions(() => applyTheme());
    }
    clearDesktopSettingDraft(form);
    syncDesktopSettingsControls();
    state.desktopConnectionError = {
      channel: 'rest',
      code: error?.code || 'sync_failed',
      status: Number.isInteger(Number(error?.status)) ? Number(error.status) : null
    };
    renderDesktopConnectionError();
    showToast(error?.message || tr('error.generic'));
    return false;
  }
}

/**
 * Run a desktop-only settings action. These are the operations that need the
 * main process — a native folder picker, a filesystem export, an update check —
 * so each one is a named transport capability rather than a browser call the
 * shared UI could attempt on its own.
 */
async function runDesktopAction(action, element, suppliedValue) {
  const desktop = getTransport().desktop;
  if (!desktop) return;
  try {
    switch (action) {
      case 'retry-surface':
        await saveDesktopSettings({ windowSurface: state.desktopSettings?.windowSurface || 'mica' }, null,
          { forceSurfaceRefresh: true });
        render();
        break;
      case 'check-updates': {
        element?.setAttribute('disabled', 'disabled');
        const update = await desktop.checkAppUpdateNow();
        state.desktopAppUpdate = update || await desktop.getAppUpdateState();
        showToast(appUpdateToastText(state.desktopAppUpdate));
        element?.removeAttribute('disabled');
        render();
        break;
      }
      case 'download-install-update': {
        // One click, one intent: fetch the update and quit into the installer.
        // The confirm gate is the quit, not the download; without a pending
        // update the install side is a no-op.
        const update = state.desktopAppUpdate;
        if (!update || (!update.hasUpdate && !update.downloaded)) {
          showToast(tr('desktop.settings.upToDate'));
          return;
        }
        const version = update.latest?.version || update.installVersion || '';
        const confirmed = await confirmAction(
          update.downloaded
            ? tr('desktop.settings.installConfirm', { version })
            : tr('desktop.settings.downloadInstallConfirm', { version }),
          { danger: true }
        );
        if (!confirmed) return;
        element?.setAttribute('disabled', 'disabled');
        await desktop.downloadAppUpdate();
        const next = await desktop.getAppUpdateState();
        state.desktopAppUpdate = next || null;
        render();
        if (next?.installPhase !== 'downloaded') {
          showToast(appUpdateInstallErrorText(next));
          return;
        }
        await desktop.installAppUpdate();
        break;
      }
      case 'switch-to-prerelease-channel': {
        await saveDesktopSettings({ updateChannel: 'prerelease' });
        render();
        break;
      }
      case 'open-release-page': {
        const url = state.desktopAppUpdate?.latest?.htmlUrl
          || state.desktopAppUpdate?.releaseListUrl;
        if (url) await openExternal(url);
        break;
      }
      case 'save-hub-secret': {
        const input = element?.closest('[data-desktop-settings]')?.querySelector('[data-hub-secret-input]');
        try {
          // This path must use the session bridge, not the generic settings
          // writer: the owner secret is exchanged and never persisted as-is.
          await saveSecret(String(suppliedValue ?? input?.value ?? '').trim(), true);
          state.desktopSettings = await desktop.getSettings();
          state.hubSecretDraft = '';
          if (input) input.value = '';
          render();
          showToast(tr('toast.saved'));
        } catch (error) {
          showToast(error?.status === 401 ? tr('auth.error') : (error?.message || tr('auth.error')));
        }
        break;
      }
      case 'clear-hub-secret':
        try {
          await clearSecret();
          state.desktopSettings = await desktop.getSettings();
          state.hubSecretDraft = '';
          const input = element?.closest('[data-desktop-settings]')?.querySelector('[data-hub-secret-input]');
          if (input) input.value = '';
          render();
          showToast(tr('toast.saved'));
        } catch (error) {
          showToast(error?.message || tr('error.generic'));
        }
        break;
      case 'recover-sync': {
        element?.setAttribute('disabled', 'disabled');
        state.desktopConnectionError = null;
        const result = await desktop.recoverNow?.();
        state.desktopSyncHealth = await desktop.getSyncHealth?.() || state.desktopSyncHealth;
        const failure = primarySyncHealthFailure(state.desktopSyncHealth)
          || (result?.ok === false
            ? {
              channel: 'rest',
              code: result.rest?.code || result.upload?.code || 'sync_failed',
              status: result.rest?.status || result.upload?.status || null
            }
            : null);
        state.desktopConnectionError = failure;
        render();
        if (!failure) showToast(tr('desktop.sync.recovered'));
        element?.removeAttribute('disabled');
        break;
      }
      default:
        break;
    }
  } catch (error) {
    showToast(error?.message || tr('error.generic'));
  }
}

async function init() {
  // Views read translations and escaping through this context; app.js stays the
  // single owner of both while view modules remain importable and testable.
  configureViewContext({
    tr,
    escapeHtml,
    settingsOptionList,
    state,
    els,
    render,
    savePrefs,
    switchView,
    showToast,
    // Helpers the extracted views use; installing them here rather than
    // re-exporting keeps the call sites unchanged.
    emptyHtml,
    segButtons,
    formatDuration,
    trendValue,
    formatTrendValue,
    viewStats,
    activePeriod,
    uiIcon,
    toolRows,
    rowHtml,
    loadingHtml,
    managementError,
    renderCompletenessNotice,
    renderHistoryScopeNotice,
    renderTokenMix
  }, { requiredHelpers: VIEW_HELPER_NAMES });
  const loadedPrefs = await loadPrefs();
  if (loadedPrefs && typeof loadedPrefs === 'object') {
    Object.assign(state.prefs, loadedPrefs);
    const routeView = initialRoute.view || viewFromLocation();
    const prefsPatch = { ...loadedPrefs };
    if (routeView) delete prefsPatch.view;
    else if (loadedPrefs.view) prefsPatch.view = normalizeViewId(loadedPrefs.view);
    if (initialRoute.usageTab) delete prefsPatch.usageTab;
    if (initialRoute.managementTab) delete prefsPatch.managementTab;
    if (initialRoute.managementSection) delete prefsPatch.managementSection;
    if (initialRoute.limitTab) delete prefsPatch.limitTab;
    for (const key of ['selectedModelId', 'selectedSessionId', 'analysisClient', 'analysisModel', 'analysisProject', 'modelQuery']) {
      if (initialRoute[key]) delete prefsPatch[key];
    }
    Object.assign(state.prefs, prefsPatch);
  }
  const loadedSecret = await loadSecret();
  if (!isCapable('desktopSettings') && loadedSecret !== undefined && loadedSecret !== null) {
    state.secret = loadedSecret;
  }
  if (isCapable('desktopSettings')) await loadDesktopSettings();
  renderStaticUiIcons();
  applyTheme();
  applyLocale({ render: false });
  bindEvents();
  if (isCapable('desktopSettings')) {
    const desktop = getTransport().desktop;
    desktop?.onSettingsPush?.((next) => {
      const stalePush = pendingThemeSeq > 0 && pendingThemePref && next?.theme !== pendingThemePref;
      state.desktopSettings = stalePush
        ? { ...(next || {}), theme: pendingThemePref }
        : (next || {});
      if (state.desktopSettings.hubMode !== 'local' || !state.monitor) void monitor.poll();
      syncFluentMotion(state.desktopSettings.reduceMotion || 'system');
      adoptDesktopPrefs(next);
      // The main process pushes settings on a folder-picker or a collector tick;
      // treat it as data so it cannot close a dropdown the user has open.
      render({ quiet: true });
      syncDesktopSettingsControls();
    });
    desktop?.onOpenSettings?.(() => switchView('settings'));
    desktop?.onOpenView?.((view) => switchView(normalizeViewId(view)));
    // The update panel is driven by the main process, which owns the download and
    // install lifecycles; without this it would only ever show boot state.
    desktop?.onAppUpdatePush?.((next) => {
      state.desktopAppUpdate = next || null;
      // A pushed update state (a download that started or finished) is data, not
      // a user action: it must not tear down a control the user has open.
      render({ quiet: true });
    });
  }
  renderChrome();
  // Paint the shell before any remote request. On desktop this is what keeps
  // Settings and local navigation available during a Hub timeout.
  render();
  markLoadingStage('shell');

  if (isCapable('pwa')) {
    browserPwaControls = setupBrowserPwa({
      translate: tr,
      confirmUpdate: confirmAction,
      canInstall: () => Boolean(state.deferredInstall),
      hasDraft: () => [...state.formDrafts.values()].some((draft) => draft?.dirty)
        || Boolean(els.content.querySelector('[data-dirty]')),
      install: async () => {
        const prompt = state.deferredInstall;
        if (!prompt) return;
        state.deferredInstall = null;
        try { await prompt.prompt(); await prompt.userChoice; } catch { /* native sheet dismissed */ }
        refreshPwaUi();
      }
    });
  }
  if (isCapable('pwa')) refreshPwaUi();

  // Display rates keep this dashboard's costs in the same currency units as the
  // device that collected them; the built-in table is only a fallback while the
  // request is in flight or unavailable. A failure must never block boot.
  void fetchJson('/api/rates').then((payload) => {
    if (payload?.rates) configureRates(payload.rates, { source: payload.source, date: payload.date });
    if (state.stats) render({ quiet: true });
  }).catch(() => { /* keep the built-in rates */ });
  const healthReady = fetchHealth().then((health) => {
    state.health = health;
  }).catch(() => {
    state.health = { secretRequired: true };
  });
  // A saved credential can authenticate without waiting for the public health
  // probe. Rates and Service Worker registration are never boot dependencies.
  if (state.secret || isCapable('desktopSettings')) {
    const ok = await tryConnect(state.secret, await secretIsRemembered());
    if (ok) return;
  }
  await healthReady;

  if (!state.health.secretRequired) {
    await tryConnect('', true);
    return;
  }

  // A browser keeps its device session in an HttpOnly cookie, which is invisible
  // to JS. Probe it once after the public health document tells us this Hub
  // supports sessions; silence the failure because "no cookie yet" is the normal
  // first visit, not a bad secret.
  if (isCapable('sessionAuth') && state.health.sessionAuth === true) {
    const ok = await tryConnect('', true, { silent: true });
    if (ok) return;
  }

  showAuth(true);
}

void init();
