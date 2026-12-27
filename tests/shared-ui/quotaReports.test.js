'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { limitCards, quotaAttentionLevel, MANAGED_QUOTA_SOURCE, nextReportDeadline } = require('../../src/shared-ui/core/data');
const { configureViewContext } = require('../../src/shared-ui/core/viewContext');
const { t, MESSAGE_KEYS, SUPPORTED_LOCALES } = require('../../src/shared-ui/core/i18n');
const { bindWorkspaceActions } = require('../../src/shared-ui/core/presentation');
const { limitPageModel, renderLimits } = require('../../src/shared-ui/views/limits');
const { overviewAlert } = require('../../src/shared-ui/views/home');
const { fixture } = require('../helpers/winuiFixture');

const now = Date.now();
const time = delta => new Date(now + delta * 60_000).toISOString();
function report(sourceId, index, overrides = {}) {
  return {
    provider: 'codex', status: 'ok', accountKey: 'reported:' + index, accountName: 'Worker',
    authority: 'hub', source: 'api', updatedAt: time(-2),
    reporting: { sourceId, sourceKind: 'account_pool', sourceName: 'Pool ' + sourceId,
      receivedAt: time(-1), staleAt: time(13), expiresAt: time(1438) },
    windows: [{ kind: 'session', remainingPercent: 75 }], ...overrides
  };
}

function context() {
  const a = report('A', 1);
  const stale = report('A', 2, { windows: [{ kind: 'weekly', remainingPercent: 0 }] });
  stale.reporting.staleAt = time(-1);
  const failed = report('B', 3, { status: 'unavailable', updatedAt: '', windows: [] });
  const balance = report('A', 4, { provider: 'claude', balance: { amount: 0, currency: 'CNY' },
    windows: [{ kind: 'billing', remaining: 0, metric: 'credits', currency: 'CNY' }] });
  const managed = { provider: 'codex', accountName: 'Managed', accountKey: 'managed', status: 'ok' };
  const stats = { limits: { providers: [failed, balance, a, managed, stale] } };
  const state = { stats, locale: 'en', prefs: { limitTab: 'limits' },
    authorization: { authenticated: true, capabilities: { hubAccounts: true } } };
  configureViewContext({
    state, tr: (key, params) => t('en', key, params), viewStats: () => stats,
    emptyHtml: key => key, escapeHtml: text => String(text).replaceAll('<', '&lt;')
  });
  return { a, stale, failed, balance, managed, state, stats };
}

test('the combined projection keeps identities, ages cached reports and renders absolute balances once', () => {
  const { stats, stale } = context();
  assert.equal(nextReportDeadline(stats, now), Date.parse(time(13)));
  assert.equal(nextReportDeadline(stats, Date.parse(time(13))), Date.parse(time(1438)));
  assert.equal(nextReportDeadline(stats, Date.parse(time(1438))), null);
  const cards = limitCards(stats, 'en', now);
  assert.equal(new Set(cards.map(c => c.key)).size, 5);
  const card = cards.find(c => c.accountKey === stale.accountKey);
  assert.equal(card.reportingSourceId, 'A');
  assert.equal(card.reportingSourceKind, 'account_pool');
  assert.equal(card.reportedAt, stale.updatedAt);
  assert.equal(card.receivedAt, stale.reporting.receivedAt);
  assert.equal(card.stale, true);
  assert.equal(quotaAttentionLevel(card), 'stale');
  const alert = overviewAlert([card], 'en');
  assert.equal(alert.critical, false);
  assert.match(alert.message, /Pool A/);
  assert.doesNotMatch(alert.message, /0%/);
  const balance = cards.find(c => c.provider === 'claude');
  assert.equal(balance.windows.length, 1);
  assert.equal(balance.windows[0].value, '0 CNY');
  assert.equal(balance.lowestRemaining, null);
  assert.deepEqual(limitCards(stats, 'en', Date.parse(stale.reporting.expiresAt)).map(c => c.key), ['codex:managed']);
});

test('providers contain ordered source sections and source selection intersects the provider', () => {
  const { stats, state, a, stale } = context();
  const model = limitPageModel(stats, state);
  assert.equal(model.groups.size, 2);
  const sections = model.groups.get('codex').sections;
  assert.deepEqual(sections.map(section => section.id), [MANAGED_QUOTA_SOURCE, 'A', 'B']);
  assert.deepEqual(sections[1].rows.map(c => c.accountKey), [stale.accountKey, a.accountKey]);
  assert.deepEqual(model.counts, { healthy: 3, attention: 1, stale: 1 });
  const html = renderLimits();
  assert.match(html, /data-limit-source/);
  assert.equal((html.match(/class="limit-source-heading"/g) || []).length, 4);
  assert.match(html, /Refresh Hub accounts/);
  assert.match(html, /Waiting for a new report/);
  assert.doesNotMatch(html, /limit-account-action|meter-critical/);
  state.limitProvider = 'codex';
  state.limitSource = 'A';
  assert.deepEqual(limitPageModel(stats, state).counts, { healthy: 1, attention: 0, stale: 1 });
  for (const provider of stats.limits.providers) {
    if (provider.reporting?.sourceId === 'A') provider.reporting.sourceName = 'Pool renamed';
  }
  const filtered = renderLimits();
  assert.match(filtered, /value="A" selected>Pool renamed/);
  assert.doesNotMatch(filtered, /data-limits-refresh-all|0 CNY|Waiting for a new report/);
  assert.equal((filtered.match(/class="limit-card limit-card-compact"/g) || []).length, 2);
  state.limitSource = 'B';
  state.limitProvider = 'claude';
  assert.match(renderLimits(), /empty.limits/);
  stats.limits.providers = [a];
  assert.match(renderLimits(), /Pool renamed/);
  assert.equal(state.limitSource, '');
  assert.equal(state.limitProvider, '');
});

test('the source filter is absent on managed-only Hubs and survives report revocation safely', () => {
  const { stats, state, managed, failed } = context();
  state.limitSource = 'B';
  state.prefs.limitTab = 'health';
  assert.match(renderLimits(), /Reported by Pool B/);
  failed.reporting.sourceName = '<example>';
  assert.doesNotMatch(renderLimits(), /<example>/);
  stats.limits.providers = [managed];
  state.prefs.limitTab = 'limits';
  const managedHtml = renderLimits();
  assert.doesNotMatch(managedHtml, /data-limit-source|limit-source-heading/);
  assert.match(managedHtml, /Refresh all/);
  assert.equal(state.limitSource, '');
});

test('WinUI shares grouping, validates current selector choices and attributes compact cards', () => {
  const { stats } = context();
  const { state, page, registry } = fixture();
  state.stats.limits = stats.limits;
  bindWorkspaceActions({ selectQuotaSource: value => { state.limitSource = value; } });
  const limits = page('limits');
  assert.equal(limits.cards.length, 2);
  const source = limits.fields[1];
  assert.deepEqual(source.items.slice(-2).map(item => item.title), ['Pool A', 'Pool B']);
  registry.invoke(source.key, 'removed');
  assert.equal(state.limitSource, '');
  registry.invoke(source.key, 'A');
  const filtered = page('limits');
  assert.equal(filtered.fields[1].selected, 'A');
  assert.equal(filtered.cards.find(c => c.title === 'Codex').rows[0].title, 'Pool A · External report');
  assert.equal(filtered.cards.find(c => c.title === 'Claude Code').rows[1].meters.length, 1);
  assert.ok(page('overview').cards[1].rows.some(row => row.note.includes('Pool B')));
});

test('each quota source string is present in every locale', () => {
  for (const locale of SUPPORTED_LOCALES) {
    for (const key of ['sourceFilter', 'allSources', 'hubManaged', 'externalReport', 'reportedBy',
      'reportedAt', 'awaitingReport', 'refreshHub', 'lastKnownQuota']) {
      assert.ok(MESSAGE_KEYS[locale].includes('limits.' + key), locale + ' ' + key);
    }
  }
});
