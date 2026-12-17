'use strict';

const { configureViewContext } = require('../../src/shared-ui/core/viewContext');
const { t } = require('../../src/shared-ui/core/i18n');
const { commands } = require('../../src/electron/renderer/platform/winui/controller');
const { makePage } = require('../../src/electron/renderer/platform/winui/pages');

function fixture(locale = 'en') {
  const period = {
    totalTokens: 1320000, costUsd: 11.83, cacheReadTokens: 849000,
    clients: { codex: 920000, claude: 400000 }, clientCosts: { codex: 7.3, claude: 4.53 },
    models: { 'gpt-5.4': 920000, 'claude-sonnet': 400000 },
    modelCosts: { 'gpt-5.4': 7.3, 'claude-sonnet': 4.53 },
    clientModels: { codex: { 'gpt-5.4': 920000 } },
    projects: { demo: { label: 'Demo', tokens: 1320000 } },
    sessions: { example: { totalTokens: 120000, costUsd: 1.12, client: 'codex', models: { 'gpt-5.4': 120000 } } }
  };
  const stats = {
    periods: { today: period },
    devices: ['Workstation', 'Laptop'].map((hostname, index) => ({
      deviceId: 'demo' + index, hostname, platform: 'win32', periods: { today: { ...period, totalTokens: period.totalTokens / 2 } }
    })),
    limits: { providers: ['codex', 'claude'].map((provider, i) => ({
      provider, status: 'ok', windows: [{ label: 'Weekly', remainingPercent: 32 + 36 * i }]
    })) }
  };
  const state = {
    stats, locale, prefs: { period: 'today', theme: 'light', currency: 'USD', modelCompare: [] },
    historyDeviceId: '', history: { daily: Array.from({ length: 90 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 8, 15 + i)).toISOString().slice(0, 10),
      tokens: 45000 + i * 10321 % 67000, cost: 0.1 * (i + 1),
      perClient: { codex: { tokens: 25000 }, claude: { tokens: 20000 + i * 10321 % 67000 } }
    })) },
    desktopSettings: { hubMode: 'client', windowSurface: 'mica' },
    desktopInfo: { windowSurfaces: ['regular', 'mica'], loginItemSupported: true }
  };
  const tr = (key, params) => t(locale, key, params);
  const registry = commands();
  const model = { activePeriod: () => period, viewStats: () => stats, prefs: state.prefs };
  configureViewContext({ state, tr, ...model, trendValue: (day, key) => day[key === 'activeTime' ? 'activeTimeMs' : key] || 0,
    formatTrendValue: n => n.toLocaleString(locale) });
  const chrome = {};
  function page(view, prefs = {}, detailStatus) {
    Object.assign(state.prefs, prefs, { view });
    registry.reset();
    Object.assign(chrome, {
      scoped: ['overview', 'usage', 'devices'].includes(view), range: true, live: tr('stats.live.on'),
      periods: { selected: 'today', items: ['today', 'yesterday', 'week', 'month', 'allTime'].map(value =>
        ({ value, title: tr('period.' + value) })) }
    });
    return makePage({ ...model, detailStatus }, chrome, registry.bind);
  }
  return { state, page, registry, period, model, chrome };
}

module.exports = { fixture };
