'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { configureViewContext } = require('../../src/shared-ui/core/viewContext.js');
const { t, MESSAGE_KEYS, SUPPORTED_LOCALES } = require('../../src/shared-ui/core/i18n.js');
const { renderModelWorkspace } = require('../../src/shared-ui/views/models.js');
const { renderAnalysisScopeBar, renderAnalysisFilterTrigger } = require('../../src/shared-ui/views/analysis.js');
const { renderHome } = require('../../src/shared-ui/views/home.js');
const { renderUsage, renderUsageSessions } = require('../../src/shared-ui/views/usage.js');
const { renderTrends, renderSparkline, renderStackedBars } = require('../../src/shared-ui/views/trends.js');
const { renderLimits } = require('../../src/shared-ui/views/limits.js');
const { renderDevices } = require('../../src/shared-ui/views/devices.js');
const { renderAccounts } = require('../../src/shared-ui/views/accounts.js');

const { presentation: liquidGlass } = require('../../src/electron/renderer/themes/macos-liquid-glass/index');
// Exercise opt-in shared view features without importing a platform theme.
const optionalPresentation = {
  filters: 'popover', details: 'dialog', activityChart: 'line',
  quotaLines: ({ provider, duplicate, detail, reset }, formatReset) =>
    [duplicate ? '' : provider, detail, reset && formatReset(reset)]
};
const REPO_ROOT = path.join(__dirname, '..', '..');

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const tr = (key, params = {}) => Object.entries(params).reduce(
  (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
  key
);

function samplePeriod() {
  return {
    totalTokens: 1000,
    costUsd: 12.5,
    inputTokens: 600,
    outputTokens: 200,
    cacheReadTokens: 150,
    cacheWriteTokens: 50,
    clients: { claude: 700, codex: 300 },
    clientCosts: { claude: 8.5, codex: 4.0 },
    models: { 'claude-sonnet': 500, 'gpt-5': 300, 'gemini-2.5': 120, 'deepseek-r1': 50, 'qwen-3': 30 },
    modelCosts: { 'claude-sonnet': 6, 'gpt-5': 4, 'gemini-2.5': 1.5, 'deepseek-r1': 0.7, 'qwen-3': 0.3 },
    modelOutputs: { 'claude-sonnet': 100, 'gpt-5': 60, 'gemini-2.5': 25, 'deepseek-r1': 10, 'qwen-3': 5 },
    modelCacheReads: { 'claude-sonnet': 120, 'gpt-5': 20, 'gemini-2.5': 10, 'deepseek-r1': 0, 'qwen-3': 0 },
    modelCacheWrites: { 'claude-sonnet': 30, 'gpt-5': 15, 'gemini-2.5': 5, 'deepseek-r1': 0, 'qwen-3': 0 },
    clientModels: { claude: { 'claude-sonnet': 500, 'gemini-2.5': 120, 'deepseek-r1': 50, 'qwen-3': 30 }, codex: { 'gpt-5': 300 } },
    clientModelCosts: { claude: { 'claude-sonnet': 6, 'gemini-2.5': 1.5, 'deepseek-r1': 0.7, 'qwen-3': 0.3 }, codex: { 'gpt-5': 4 } },
    projects: { p1: { label: 'Jiran', totalTokens: 1000, costUsd: 12.5 } },
    sessions: {
      'dev1:claude:s1': {
        sessionId: 's1',
        deviceId: 'dev1',
        client: 'claude',
        projectLabel: 'Jiran',
        totalTokens: 500,
        costUsd: 6,
        inputTokens: 300,
        outputTokens: 100,
        cacheReadTokens: 80,
        cacheWriteTokens: 20,
        models: { 'claude-sonnet': 500 },
        modelCosts: { 'claude-sonnet': 6 },
        lastUsedAt: '2026-12-06T10:00:00.000Z'
      }
    }
  };
}

function sampleHistory() {
  return {
    summary: { activeDays: 14, currentStreak: 5, peakDayTokens: 2400, activeTimeMs: 3600000 },
    daily: [
      {
        date: '2026-12-05',
        tokens: 800,
        cost: 8,
        activeTimeMs: 1800000,
        perClient: { claude: { tokens: 500, cost: 5 }, codex: { tokens: 300, cost: 3 } },
        perModel: {
          m1: { tokens: 200, cost: 2 }, m2: { tokens: 150, cost: 1.5 }, m3: { tokens: 120, cost: 1.2 },
          m4: { tokens: 100, cost: 1 }, m5: { tokens: 80, cost: 0.8 }, m6: { tokens: 60, cost: 0.6 },
          m7: { tokens: 40, cost: 0.4 }, m8: { tokens: 30, cost: 0.3 }, m9: { tokens: 20, cost: 0.2 }
        }
      },
      {
        date: '2026-12-06',
        tokens: 1200,
        cost: 12,
        activeTimeMs: 2400000,
        perClient: { claude: { tokens: 700, cost: 7 }, opencode: { tokens: 500, cost: 5 } },
        perModel: {
          m1: { tokens: 400, cost: 4 }, m2: { tokens: 300, cost: 3 }, m3: { tokens: 200, cost: 2 },
          m4: { tokens: 100, cost: 1 }, m5: { tokens: 60, cost: 0.6 }, m6: { tokens: 50, cost: 0.5 },
          m7: { tokens: 40, cost: 0.4 }, m8: { tokens: 30, cost: 0.3 }, m9: { tokens: 20, cost: 0.2 }
        }
      }
    ]
  };
}

function sampleStats(period = samplePeriod()) {
  return {
    devices: [
      {
        deviceId: 'dev1',
        hostname: 'workstation',
        platform: 'linux',
        updatedAt: '2026-12-06T11:00:00.000Z',
        receivedAt: '2026-12-06T11:00:00.000Z',
        stale: false,
        periods: { today: period, month: period, allTime: period }
      }
    ],
    limits: {
      providers: [
        {
          id: 'acc-healthy',
          provider: 'claude',
          accountLabel: 'Claude Pro',
          status: 'ok',
          stale: false,
          updatedAt: '2026-12-06T11:00:00.000Z',
          windows: [{ kind: 'session', remainingPercent: 82 }]
        },
        {
          id: 'acc-low',
          provider: 'codex',
          accountLabel: 'Codex Work',
          status: 'ok',
          stale: false,
          updatedAt: '2026-12-06T11:00:00.000Z',
          windows: [{ kind: 'session', remainingPercent: 12 }]
        },
        {
          id: 'acc-err',
          provider: 'deepseek',
          accountLabel: 'DeepSeek API',
          status: 'unauthorized',
          stale: false,
          updatedAt: '2026-12-06T11:00:00.000Z',
          windows: []
        }
      ]
    },
    periods: { today: period, month: period, allTime: period }
  };
}

function setupContext(overrides = {}) {
  const period = overrides.period || samplePeriod();
  const stats = overrides.stats || sampleStats(period);
  const history = overrides.history === undefined ? sampleHistory() : overrides.history;
  const state = {
    locale: 'en',
    stats,
    history,
    historyDeviceId: '',
    historyLoading: false,
    historyError: null,
    customPeriod: null,
    analysisFilterOpen: false,
    modelCompareMode: false,
    modelCompareDrawerOpen: false,
    modelShowAllColumns: false,
    trendsIsolatedSeries: '',
    limitProvider: '',
    limitsRefreshing: false,
    authorization: { authenticated: true, capabilities: { hubAccounts: true, desktopSettings: false } },
    accounts: [
      { id: 'a1', provider: 'deepseek', name: 'DS', status: 'error', enabled: true, lastErrorMessage: 'Invalid key' }
    ],
    accountsLoading: false,
    accountsError: null,
    accountsSaving: false,
    accountDrawerOpen: false,
    accountEditId: '',
    prefs: {
      period: 'today',
      usageTab: 'models',
      limitTab: 'limits',
      currency: 'USD',
      deviceFilter: '',
      analysisClient: '',
      analysisModel: '',
      analysisProject: '',
      savedAnalysisViews: [],
      modelQuery: '',
      modelSort: 'tokens-desc',
      modelCompare: [],
      selectedModelId: '',
      selectedSessionId: '',
      trendsRange: '30',
      trendsMetric: 'tokens',
      trendsStack: 'model',
      heatmapMetric: 'cost',
      activeDaysWindow: 'all',
      homeLimitAccountCount: 3,
      ...(overrides.prefs || {})
    },
    ...overrides.state
  };

  configureViewContext({
    state,
    tr: overrides.tr || tr,
    escapeHtml,
    toolIconHtml: (id) => `<span class="icon-${escapeHtml(id)}"></span>`,
    activePeriod: () => period,
    viewStats: () => stats,
    emptyHtml: (key) => `<div class="empty">${key}</div>`,
    loadingHtml: () => '<div class="loading"></div>',
    managementError: () => '<div class="error"></div>',
    renderTokenMix: () => '<div class="token-mix"></div>',
    renderListView: () => '<div class="list-empty"></div>',
    renderCompletenessNotice: () => '',
    renderHistoryScopeNotice: () => '',
    toolRows: () => [{ key: 'claude', name: 'Claude', value: 700, cost: 8.5, color: 'var(--chart-series-1)' }],
    formatDuration: (ms) => `${Math.round(ms / 60000)}m`,
    trendValue: (entry, metric) => Number(metric === 'cost' ? entry?.cost : metric === 'activeTime' ? entry?.activeTimeMs : entry?.tokens) || 0,
    formatTrendValue: (val, metric) => metric === 'cost' ? `$${val}` : String(val),
    uiIcon: (name) => `<svg data-icon="${name}"></svg>`,
    segButtons: (items, current, prefix) => items.map(([val, label]) => `<fluent-radio data-${prefix}="${val}" value="${val}"${val === current ? ' checked' : ''}>${label}</fluent-radio>`).join('')
  });
  return { state, period, stats };
}

test('usage captions use localized counters and distinguish one item in English', () => {
  for (const locale of SUPPORTED_LOCALES) {
    for (const key of ['usage.toolCount', 'usage.modelCount']) {
      assert.ok(MESSAGE_KEYS[locale].includes(key), locale + ' ' + key);
      assert.match(t(locale, key, { count: 3 }), /3/);
    }
  }
  for (const [key, noun] of Object.entries({
    'usage.toolCount': 'tool', 'usage.modelCount': 'model', 'analysis.clientsCount': 'client',
    'analysis.results': 'result', 'limits.accountsCount': 'account', 'trends.range.days': 'day'
  })) {
    for (const count of [0, 1, 2]) {
      assert.equal(t('en', key, { count }), count + ' ' + noun + (count === 1 ? '' : 's'));
    }
  }
  assert.equal(t('en', 'limits.attentionSummary', { count: 1 }), '1 account needs attention');
  assert.equal(t('zh-CN', 'usage.toolCount', { count: 1 }), '1 个工具');
  assert.equal(t('ko', 'usage.modelCount', { count: 1 }), '모델 1개');
});

test('Mac model shortcuts reflect the top three positive totals independent of text search and sort', () => {
  const { state, period } = setupContext();
  assert.doesNotMatch(renderModelWorkspace(period), /data-model-suggestion/);
  state.presentation = liquidGlass;
  state.prefs.modelQuery = 'gpt-5';
  state.prefs.modelSort = 'name-asc';
  const html = renderModelWorkspace(period);
  const suggestions = markup => [...markup.matchAll(/data-model-suggestion="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(suggestions(html), ['claude-sonnet', 'gpt-5', 'gemini-2.5']);
  assert.match(html, /data-model-suggestion="gpt-5" aria-pressed="true"/);
  assert.match(html, /<fluent-switch [^>]*name="modelCompare"[^>]* disabled>/);
  assert.match(html, /name="modelColumns" value="compact"/);
  assert.doesNotMatch(html, /data-toggle-compare-mode|data-toggle-model-columns/);
  state.modelCompareMode = true;
  state.modelShowAllColumns = true;
  const expanded = renderModelWorkspace(period);
  assert.match(expanded, /name="modelCompare"[^>]* checked>/);
  assert.match(expanded, /name="modelColumns" value="full"/);
  assert.match(expanded, /class="model-compare-results">[\s\S]*class="model-compare-bar"/);
  state.prefs.modelQuery = '';
  assert.deepEqual(suggestions(renderModelWorkspace({ models: { 'a<b': 3, unused: 0 } })), ['a&lt;b']);
  assert.doesNotMatch(renderModelWorkspace({ models: {} }), /model-suggestions/);
});

test('model workspace defaults to compact 5 columns without checkboxes or ghost chart, and reveals compare drawer on demand', () => {
  const { state, period } = setupContext();

  const compactHtml = renderModelWorkspace(period);
  assert.doesNotMatch(compactHtml, /type="checkbox" data-compare-model/, 'checkboxes hidden until compare mode is enabled');
  assert.doesNotMatch(compactHtml, /analysis\.modelTrend/, 'ghost top-1 model trend removed from list view');
  assert.doesNotMatch(compactHtml, /analysis\.costPerMillion/, 'secondary detail columns hidden by default');
  assert.match(compactHtml, /data-toggle-compare-mode/);
  assert.match(compactHtml, /data-toggle-model-columns/);
  assert.doesNotMatch(compactHtml, /model-compare-bar/);

  state.modelShowAllColumns = true;
  const expandedHtml = renderModelWorkspace(period);
  assert.match(expandedHtml, /analysis\.costPerMillion/);
  assert.match(expandedHtml, /usage\.cacheRead/);
  assert.match(expandedHtml, /analysis\.clients/);

  state.modelCompareMode = true;
  state.prefs.modelCompare = ['claude-sonnet', 'gpt-5', 'gemini-2.5', 'deepseek-r1'];
  const compareModeHtml = renderModelWorkspace(period);
  assert.match(compareModeHtml, /type="checkbox" data-compare-model="claude-sonnet" checked/);
  assert.match(compareModeHtml, /data-compare-model="qwen-3"\s+disabled/, '5th model checkbox disabled at 4-model cap');
  assert.match(compareModeHtml, /class="model-compare-bar"/);
  assert.match(compareModeHtml, /data-open-compare-drawer/);
  assert.match(compareModeHtml, /class="analysis-chip"[^>]+aria-label="analysis\.removeCompare · claude-sonnet"/);

  state.modelCompareDrawerOpen = true;
  const drawerHtml = renderModelWorkspace(period);
  assert.match(drawerHtml, /data-management-drawer="compare"/);
  assert.match(drawerHtml, /class="data-table model-compare-table"/);
  assert.match(drawerHtml, /class="icon-text-btn"[^>]+aria-label="analysis\.removeCompare · gpt-5"/);
  assert.match(drawerHtml, /class="col-num is-best"/);

  state.prefs.selectedModelId = 'claude-sonnet';
  const detailHtml = renderModelWorkspace(period);
  assert.match(detailHtml, /<fluent-button[^>]*class="model-detail-back" data-close-model/);
  assert.doesNotMatch(detailHtml, /<button[^>]*class="ghost-btn"/);
  assert.match(detailHtml, /analysis\.modelTrend/, 'model detail still renders its own 30-day trend');
});

test('analysis scope bar hides when idle and derives Trends options from historyDailyRows without project filter', () => {
  const { state } = setupContext();
  assert.equal(renderAnalysisScopeBar({ compact: true, hideWhenIdle: true, showTrigger: false }), '');
  assert.match(renderAnalysisFilterTrigger({ includeProject: false }), /data-analysis-toggle/);

  state.analysisFilterOpen = true;
  const trendsScopeHtml = renderAnalysisScopeBar({
    compact: true,
    hideWhenIdle: true,
    showTrigger: false,
    includeProject: false,
    historyDailyRows: sampleHistory().daily
  });
  assert.match(trendsScopeHtml, /analysis-filter-grid cols-2/);
  assert.doesNotMatch(trendsScopeHtml, /data-analysis-filter="project"/);
  assert.match(trendsScopeHtml, /value="opencode"/, 'client list comes from trends history rows');
  assert.match(trendsScopeHtml, /value="m9"/, 'model list comes from trends history rows');
  assert.match(trendsScopeHtml, /analysis\.trendsScopeHint/);
});

test('overview hides idle filter bar, places activeDaysWindow in sparkline header, and surfaces critical quota bar', () => {
  setupContext();
  const html = renderHome();
  assert.doesNotMatch(html, /class="analysis-scope/, 'overview omits idle filter box');
  assert.match(html, /class="home-sparkline-controls"[\s\S]*name="activeDaysWindow"/);
  assert.match(html, /class="home-attention-bar is-critical"/);
  assert.match(html, /limits\.attentionSummary/);
});

test('grouped overview isolates activity settings from the chart and adapts to unequal rankings', () => {
  const { period } = setupContext();
  period.clients = { codex: 60 };
  period.models = { one: 30, two: 20, three: 10 };
  const html = renderHome({ groupActivity: true });
  assert.match(html, /overview-primary[\s\S]*overview-activity[\s\S]*overview-breakdowns is-stacked[\s\S]*overview-history[\s\S]*overview-health/);
  assert.match(html, /overview-days[\s\S]*home.activeDays[\s\S]*name="activeDaysWindow"[\s\S]*overview-calendar[\s\S]*name="heatmapMetric"/);
  assert.equal(html.match(/name="activeDaysWindow"/g).length, 1);
  assert.equal(html.match(/name="heatmapMetric"/g).length, 1);
  assert.doesNotMatch(renderHome(), /overview-primary|overview-days|overview-calendar|overview-breakdowns is-stacked/);
  setupContext({ history: null });
  assert.doesNotMatch(renderHome({ groupActivity: true }), /overview-history|name="activeDaysWindow"|name="heatmapMetric"/);
});

test('with opt-in popovers the Usage and Trends filter buttons toggle the same persistent popover through their native invoker', () => {
  const { state, period } = setupContext();
  state.presentation = liquidGlass;
  for (const view of ['usage', 'trends']) {
    state.prefs.view = view;
    assert.match(renderAnalysisFilterTrigger(), /<button[^>]*popovertarget="analysis-filter-panel"/);
    assert.match(renderAnalysisScopeBar({ hideWhenIdle: true, showTrigger: false }), /id="analysis-filter-panel"[^>]*popover="auto" role="dialog"/);
  }
  state.prefs.view = 'overview';
  assert.equal(renderAnalysisScopeBar({ hideWhenIdle: true, showTrigger: false }), '');

  state.presentation = optionalPresentation;
  for (const view of ['usage', 'trends']) {
    state.prefs.view = view;
    assert.match(renderAnalysisFilterTrigger(), /<button[^>]*popovertarget="analysis-filter-panel"/);
    assert.match(renderAnalysisScopeBar({ hideWhenIdle: true, showTrigger: false }), /id="analysis-filter-panel"[^>]*popover="auto" role="dialog"/);
  }
  assert.doesNotMatch(renderModelWorkspace(period), /data-model-suggestion/);
});

test('usage view merges tabs + filter trigger, shows Cost as 2nd KPI, and session detail avoids recursive open button', () => {
  const { state } = setupContext({ prefs: { usageTab: 'tools' } });
  const usageHtml = renderUsage();
  assert.match(usageHtml, /<header class="usage-header-bar">/);
  assert.match(usageHtml, /data-analysis-toggle/);
  assert.doesNotMatch(usageHtml, /class="analysis-scope/);
  assert.ok(usageHtml.indexOf('stats.cost') > -1 && usageHtml.indexOf('stats.cost') < usageHtml.indexOf('usage.output'));

  state.prefs.selectedSessionId = 'dev1:claude:s1';
  const sessionDetail = renderUsageSessions(samplePeriod());
  assert.match(sessionDetail, /<fluent-button[^>]*class="model-detail-back" data-close-session/);
  assert.doesNotMatch(sessionDetail, /<button[^>]*class="ghost-btn"/);
  assert.doesNotMatch(sessionDetail, /data-select-session="dev1:claude:s1"/, 'no recursive open-session button inside detail view');
});

test('trends reserves all four metrics while the next device history loads', () => {
  const { state } = setupContext();
  state.prefs.deviceFilter = 'dev1';
  state.historyDeviceId = '';
  state.historyLoading = true;
  state.historyLoadingDeviceId = 'dev1';
  const html = renderTrends();
  assert.match(html, /trend-loading/);
  const summary = html.slice(html.indexOf('trend-summary'), html.indexOf('trend-loading'));
  assert.equal((summary.match(/>—</g) || []).length, 4);
});

test('chart date slots do not overlap for a year or repeat tick labels for short histories', () => {
  setupContext();
  const days = Array.from({ length: 365 }, (_, index) => ({
    date: new Date(Date.UTC(2025, 0, 1 + index)).toISOString().slice(0, 10),
    tokens: 100, perClient: { codex: { tokens: 100 } }
  }));
  for (const draw of [renderSparkline, daily => renderStackedBars(daily, 'client')]) {
    for (const length of [1, 2, 30, 365]) {
      const html = draw(days.slice(0, length));
      const labels = [...html.matchAll(/<text class="axis-label"[^>]*>([^<]+)<\/text>/g)].map(match => match[1]);
      assert.equal(labels.length, Math.min(3, length));
      assert.equal(labels[0], '01-01');
      assert.equal(labels.at(-1), days[length - 1].date.slice(5));
      const bars = [...html.matchAll(/<rect class="bar-seg chart-hit" x="([^"]+)"[^>]*width="([^"]+)"/g)];
      assert.equal(bars.length, length);
      for (let i = 1; i < length; i++) {
        assert.ok(Number(bars[i - 1][1]) + Number(bars[i - 1][2]) <= Number(bars[i][1]), 'each bar fits its day');
      }
    }
  }
});

test('trends places toolbar above summary, assigns 8 distinct colors + neutral other, and supports series isolation', () => {
  const { state } = setupContext();
  const html = renderTrends();
  assert.ok(html.indexOf('class="trends-toolbar"') < html.indexOf('trend-summary'), 'controls appear before the summary they control');
  assert.match(html, /var\(--chart-series-8\)/);
  assert.match(html, /var\(--chart-series-other\)/);
  assert.match(html, /data-isolate-series="m1"/);

  state.trendsIsolatedSeries = 'm1';
  const isolatedHtml = renderStackedBars(sampleHistory().daily, 'model', 'tokens');
  assert.match(isolatedHtml, /class="trend-rank-row is-isolated" data-isolate-series="m1"/);
  assert.match(isolatedHtml, /class="trend-rank-row is-dimmed" data-isolate-series="m2"/);
  assert.match(isolatedHtml, /class="bar-seg chart-hit is-dimmed"/);
  assert.match(isolatedHtml, /data-clear-isolate-series/);
});

test('limits keeps critical and error accounts under their providers and preserves the health route', () => {
  const { state } = setupContext();
  const html = renderLimits();
  assert.doesNotMatch(html, /limits-attention-panel/);
  assert.match(html, /class="badge warn bad">limits\.attention</);
  assert.equal((html.match(/class="panel provider-limit-group"/g) || []).length, 3);
  assert.equal((html.match(/Codex Work/g) || []).length, 1);
  assert.equal((html.match(/DeepSeek API/g) || []).length, 1);
  assert.equal((html.match(/Claude Pro/g) || []).length, 1);

  state.prefs.limitTab = 'health';
  const statusHtml = renderLimits();
  assert.match(statusHtml, /nav\.status/);
  assert.doesNotMatch(statusHtml, /class="provider-limit-groups"/, 'health route does not duplicate provider limit groups');
});

test('all accounts needing attention still form separate provider groups', () => {
  const { stats } = setupContext();
  stats.limits.providers = ['codex', 'antigravity', 'codex'].map((provider, index) => ({
    provider, accountEmail: `user-${index}@example.test`, status: 'ok',
    windows: [{ kind: 'weekly', remainingPercent: index }]
  }));
  const groups = [...renderLimits().matchAll(/<section class="panel provider-limit-group">([\s\S]*?)<\/section>/g)];
  assert.equal(groups.length, 2);
  const codex = groups.find(([, markup]) => markup.includes('Codex'))[1];
  assert.match(codex, /user-0@example.test/);
  assert.match(codex, /user-2@example.test/);
  assert.doesNotMatch(codex, /user-1@example.test|accounts\.statusOk/);
  assert.match(groups.find(([, markup]) => markup.includes('Antigravity'))[1], /user-1@example.test/);
});

test('critical and healthy Codex accounts share one provider section with independent quota windows', () => {
  const { state, stats } = setupContext();
  const accounts = ['work@example.test', 'personal@example.test'];
  stats.limits.providers.push(...accounts.map((accountEmail, i) => ({
    provider: 'codex', status: 'ok', accountEmail, windows: [{ kind: 'weekly', remainingPercent: 67 + i }]
  })));
  state.limitProvider = 'codex';
  const html = renderLimits();
  const providers = [...html.matchAll(/<section class="panel provider-limit-group">([\s\S]*?)<\/section>/g)];
  assert.equal(providers.length, 1);
  const [group] = providers[0];
  assert.equal((group.match(/<ul /g) || []).length, 1);
  const rows = [...group.matchAll(/<li class="limit-card[^"]*">([\s\S]*?)<\/li>/g)];
  assert.equal(rows.length, 3);
  assert.match(rows[0][0], /Codex Work/);
  for (const [i, name] of accounts.entries()) {
    const row = rows.find(([markup]) => markup.includes(name));
    assert.ok(row);
    assert.ok(row[0].includes(`${67 + i}%`));
  }
  assert.doesNotMatch(group, /Claude Pro/);
});

test('devices, accounts, CSS tokens, HTML shell, and app.js interactive guards are aligned with Fluent 2', () => {
  setupContext({ prefs: { deviceFilter: 'dev1' } });
  const devicesHtml = renderDevices();
  assert.doesNotMatch(devicesHtml, /•••/);
  assert.match(devicesHtml, /data-icon="moreHorizontal"/);
  assert.match(devicesHtml, /class="notice devices-filter-notice"/);
  assert.match(devicesHtml, /data-clear-device-filter/);

  const accountsHtml = renderAccounts();
  assert.doesNotMatch(accountsHtml, /•••/);
  assert.doesNotMatch(accountsHtml, /#e06c75/);
  assert.match(accountsHtml, /data-account-action="configure"/);

  const css = fs.readFileSync(path.join(REPO_ROOT, 'src/shared-ui/styles/app.css'), 'utf8');
  assert.match(css, /\.limit-window \.meter\.meter-critical/);
  assert.doesNotMatch(css, /var\(--ok\)/);
  assert.doesNotMatch(css, /#e5a50a/);
  assert.doesNotMatch(css, /#e06c75/);
  assert.match(css, /\.settings-form \.drawer-actions\s*\{[^}]*bottom:\s*0;/);

  const html = fs.readFileSync(path.join(REPO_ROOT, 'src/hub/web/index.html'), 'utf8');
  assert.doesNotMatch(html, /<button[^>]*data-pwa-/);

  const appSource = fs.readFileSync(path.join(REPO_ROOT, 'src/shared-ui/app.js'), 'utf8');
  assert.match(appSource, /state\.searchComposing/);
  assert.match(appSource, /compositionstart/);
  assert.match(appSource, /row-action-menu\[open\]/);
  assert.match(appSource, /open-up/);
});

function firstOverviewQuotaCard() {
  return renderHome().match(/class="home-limit-card[^"]*"[\s\S]*?<\/fluent-button>/)[0];
}

test('compact Web and Liquid Glass readings include source and balance without an empty meter', () => {
  const { stats, state } = setupContext();
  stats.limits.providers = [{
    provider: 'deepseek', accountName: 'Worker', status: 'ok',
    reporting: { sourceId: 'pool', sourceName: 'Pool A' },
    balance: { amount: 0, currency: 'CNY' },
    windows: [{ kind: 'billing', metric: 'credits', remaining: 0, currency: 'CNY' }]
  }];
  for (const presentation of [undefined, liquidGlass]) {
    state.presentation = presentation;
    const html = firstOverviewQuotaCard();
    assert.match(html, /class="home-limit-name">Worker/);
    assert.match(html, /class="home-limit-sub">DeepSeek · Pool A/);
    assert.match(html, /class="row-value">0 CNY/);
    assert.doesNotMatch(html, /home-limit-bar/);
  }
});

test('overview scopes Antigravity percentages to model groups within one account', () => {
  const { stats, state } = setupContext({
    tr: (key, params) => t('zh-CN', key, params),
    prefs: { homeLimitAccountCount: 1 }
  });
  const provider = {
    provider: 'antigravity', accountEmail: 'test@example.org', plan: 'Pro', status: 'ok',
    windows: [
      { kind: 'session', label: 'Gemini 5-hour', remainingPercent: 82 },
      { kind: 'weekly', label: 'Gemini weekly', remainingPercent: 65 },
      { kind: 'session', label: 'Claude/GPT 5-hour', remainingPercent: 0 },
      { kind: 'weekly', label: 'Claude/GPT weekly', remainingPercent: 50 },
      { kind: 'weekly', label: 'Argon weekly', remainingPercent: 0, showMeter: false }
    ]
  };
  stats.limits.providers = [provider];
  for (const presentation of [undefined, liquidGlass]) {
    state.presentation = presentation;
    const html = firstOverviewQuotaCard();
    assert.ok(renderHome().includes(t('zh-CN', 'limits.attentionSummary', { count: 1 })));
    assert.match(html, /Antigravity · Pro/);
    const prefix = presentation === liquidGlass ? '剩余 ' : '';
    assert.match(html, new RegExp('Gemini.*?每周额度.*?remaining-tone-ok">' + prefix + '65%', 's'));
    assert.match(html, new RegExp('Claude/GPT.*?5 小时额度.*?remaining-tone-critical">' + prefix + '0%', 's'));
    assert.equal(html.match(/class="home-limit-val/g).length, 2);
    assert.doesNotMatch(html, /Argon/);
  }
  state.presentation = { compactLayout: true };
  const alert = renderHome().match(/class="overview-alert[^"]*"[\s\S]*?<\/fluent-button>/)[0];
  assert.match(alert, /Claude\/GPT 5 小时额度 · 剩余 0%/);
  assert.doesNotMatch(alert, /Gemini/);
  provider.windows[0].remainingPercent = 7;
  assert.ok(renderHome().includes(t('zh-CN', 'limits.attentionSummary', { count: 1 })), 'two low pools still count as one account');
  provider.windows[2].remainingPercent = 98;
  const refreshed = firstOverviewQuotaCard();
  assert.match(refreshed, /Gemini[\s\S]*?5 小时额度[\s\S]*?remaining-tone-critical">7%/);
  assert.match(refreshed, /Claude\/GPT[\s\S]*?每周额度[\s\S]*?remaining-tone-ok">50%/);
});

test('Antigravity overview skips missing readings and keeps partial and legacy pool names', () => {
  const { stats } = setupContext();
  const provider = { provider: 'antigravity', status: 'ok', windows: [
    { kind: 'session', label: 'Gemini 5-hour', remainingPercent: null, usedPercent: null },
    { kind: 'weekly', label: 'Claude/GPT weekly', remainingPercent: null, usedPercent: 100 }
  ] };
  stats.limits.providers = [provider];
  const partial = firstOverviewQuotaCard();
  assert.match(partial, /Claude\/GPT[\s\S]*?>0%/);
  assert.doesNotMatch(partial, /Gemini/);
  provider.windows.pop();
  assert.doesNotMatch(renderHome(), /home-attention-bar/);
  assert.match(firstOverviewQuotaCard(), /remaining-tone-unknown">—/);
  provider.windows = [
    { kind: 'weekly', label: 'Gemini Flash', remainingPercent: 72 },
    { kind: 'weekly', label: 'Claude', remainingPercent: 0 }
  ];
  provider.stale = true;
  const html = firstOverviewQuotaCard();
  assert.match(html, /Gemini Flash[\s\S]*?>72%/);
  assert.match(html, /Claude[\s\S]*?>0%/);
  assert.match(html, /limits\.hintStale/);
});

test('the optional presentation shows only the reset time of the displayed quota window while current', () => {
  const { state, stats } = setupContext();
  const provider = stats.limits.providers[0];
  stats.limits.providers = [provider];
  provider.windows.push({ kind: 'weekly', remainingPercent: 70, resetsAt: '2026-12-10T12:00:00Z' });
  assert.doesNotMatch(renderHome(), /limits\.reset/);
  state.presentation = optionalPresentation;
  assert.match(renderHome(), /limits\.reset/);
  provider.stale = true;
  assert.doesNotMatch(renderHome(), /limits\.reset/);
  provider.stale = false;
  provider.windows[0].remainingPercent = 50;
  assert.doesNotMatch(renderHome(), /limits\.reset/);
});

test('the optional presentation shows daily activity with gaps, isolated readings and measured zero', () => {
  const { state } = setupContext();
  state.history.daily = [
    { date: '2026-12-01', tokens: 100 },
    { date: '2026-12-02', tokens: 0 },
    { date: '2026-12-03', tokens: null },
    { date: '2026-12-04', tokens: 120 },
    { date: '2026-12-06', tokens: 90 }
  ];
  const original = renderHome();
  assert.match(original, /class="chart-bar"/);
  assert.doesNotMatch(original, /class="activity-line"/);
  state.presentation = optionalPresentation;
  const html = renderHome().split('</svg>').find(fragment => fragment.includes('class="activity-line"'));
  assert.equal((html.match(/class="activity-line"/g) || []).length, 3);
  assert.equal((html.match(/class="activity-day isolated"/g) || []).length, 2);
  assert.match(html, /data-tip="2026-12-02 · 0 stats.tokens/);
  assert.doesNotMatch(html, /data-tip="2026-12-03 · 0 stats.tokens/);
});

test('optional detail panes preserve the model or session list and its existing back action', () => {
  const { state, period } = setupContext();
  state.prefs.selectedModelId = 'claude-sonnet';
  state.prefs.selectedSessionId = 'dev1:claude:s1';
  for (const [kind, render] of [['model', renderModelWorkspace], ['session', renderUsageSessions]]) {
    state.presentation = {};
    const original = render(period);
    assert.doesNotMatch(original, /<dialog/);
    assert.ok(original.includes('data-close-' + kind));
    state.presentation = optionalPresentation;
    const withPane = render(period);
    const [list, pane] = withPane.split('<dialog class="usage-detail-pane"');
    assert.ok(list.includes('data-select-' + kind));
    assert.ok(pane.includes(original));
    assert.equal(withPane.match(/<dialog/g).length, 1);
  }
});

test('Liquid Glass daily readings follow the plotted scope and preserve zero, gaps and series names', () => {
  const { state } = setupContext();
  const daily = Array.from({ length: 40 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    tokens: 21, cost: 0, perModel: { '<local>': { tokens: 21, cost: 0 } }
  }));
  assert.doesNotMatch(renderSparkline(daily), /mac-chart-details/);
  state.presentation = liquidGlass;
  state.history.daily = daily;
  state.prefs.trendsRange = 'all';
  state.prefs.view = 'trends';
  const spark = renderSparkline(daily);
  assert.equal(spark.match(/scope="row"/g).length, daily.length);
  assert.ok(spark.indexOf('>2026-02<') < spark.indexOf('>2026-01<'));
  assert.match(spark, />21<\/td><td>\$0\.0000</);
  const bars = renderStackedBars(daily, 'model');
  assert.match(bars, /<small>&lt;local&gt;: 21<\/small>/);
  assert.doesNotMatch(bars, /<local>/);
  daily[0].cost = null;
  assert.match(renderSparkline(daily), />2026-01-01<\/th><td>21<\/td><td>—</);
  assert.match(renderTrends(), /stats.cost<\/span><strong>—<\/strong>/);
  assert.match(renderTrends(), /home.activeTime<\/span><strong>—<\/strong>/);
  for (const day of daily) day.activeTimeMs = 0;
  assert.match(renderTrends(), /home.activeTime<\/span><strong>0m<\/strong>/);
  assert.match(renderStackedBars(daily, 'model', 'cost'), /data.unavailable/);
  daily[1].analysisUnknown = true;
  assert.match(renderSparkline(daily), />2026-01-02<\/th><td>—<\/td><td>—</);
});

test('Liquid Glass uses known daily totals without assigning a false share to incomplete model costs', () => {
  const { state } = setupContext();
  state.presentation = liquidGlass;
  Object.assign(state.prefs, { view: 'trends', trendsRange: 'all', trendsMetric: 'cost', trendsStack: 'model' });
  const daily = state.history.daily = [{
    date: '2026-01-01', tokens: 21, cost: 9,
    perModel: { alpha: { tokens: 12, cost: 4 }, beta: { tokens: 9, cost: null } }
  }];
  const chart = renderStackedBars(daily, 'model', 'cost');
  assert.match(chart, /trends.allUsage/);
  assert.match(chart, />2026-01-01<\/th><td>\$9/);
  assert.doesNotMatch(chart, /NaN|data-isolate-series/);
  const table = renderTrends().split('class="trends-breakdown-table"')[1];
  assert.match(table, /alpha<\/th><td>12<\/td><td>\$4[^<]*<\/td><td>—<\/td><td>—</);
  daily[0].perModel.beta.cost = 5;
  assert.match(renderStackedBars(daily, 'model', 'cost'), /data-isolate-series="beta"/);
});
