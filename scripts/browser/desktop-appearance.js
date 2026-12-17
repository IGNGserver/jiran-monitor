'use strict';

// Run from scratch with PLAYWRIGHT_MODULE and CHROMIUM_PATH as in fluent-acceptance.js.
// Browser checks exercise both shells and the fallback controls. Native materials
// and window recreation still need Electron on each OS.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { createHub } = require('../../src/hub/server');
const { MemoryRepository } = require('../../tests/hub/memory-repository');
const { windowAppearance } = require('../../src/electron/windowAppearance');

function installFixture({ info, stats, theme, language = 'en', monitor }) {
  const settings = { language, theme, hubMode: 'local', windowSurface: info.effectiveWindowSurface };
  const noop = () => () => {};
  window.nativeFixture = { settings, updates: [], layouts: {}, attached: false, clicks: 0 };
  const host = window.nativeFixture;
  host.stats = stats;
  document.addEventListener('click', event => {
    if (event.target.closest?.('[data-native-owner]')) host.clicks++;
  }, true);
  const daily = Array.from({ length: 14 }, (_, i) => ({
    date: new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10),
    tokens: 10000 + (i * 7919) % 40000, cost: 0.1 * (i + 1)
  }));
  window.tokenMonitor = {
    publishWorkspace: frame => { host.frame = frame; },
    onWorkspaceEvent: callback => { host.command = callback; },
    getAppInfo: async () => info,
    getSettings: async () => settings,
    updateSettings: async patch => {
      host.updates.push(patch);
      return Object.assign(settings, patch);
    },
    prefsFromSettings: s => s, prefsToSettingsPatch: p => p,
    hasSecret: async () => false, readFlag: () => null, writeFlag() {},
    onStatsPush: callback => { host.push = callback; }, onStreamStatus: noop, onFilterSelection: noop,
    onWindowRefresh: noop, onDeviceMenuTracking: noop, onToolbarAction: callback => { host.action = callback; },
    onSystemAppearance: callback => { window.changeAppearance = callback; },
    setGlassToolbar: async layouts => {
      host.layouts = layouts;
      return host.attached ? Object.keys(layouts) : [];
    },
    setGlassToolbarSync: layouts => {
      host.syncCount = (host.syncCount || 0) + 1;
      host.layouts = layouts;
      return host.attached ? Object.keys(layouts) : [];
    },
    setLiquidGlassSidebar: async bounds => {
      host.sidebar = bounds;
      return { sidebar: Boolean(bounds && host.attached) };
    },
    showFilter: async () => null, showRange: async () => null, showWindowPopup: async () => null,
    request: async (url, options) => {
      if (url.startsWith('/api/history') && host.historyResponse) return host.historyResponse;
      if (monitor && url === '/api/model-evidence/monitor') {
        if (options.method === 'POST') {
          host.actionTaken = options.body.action;
          if (options.body.action === 'authorize') {
            host.count = options.body.value.probeCount;
            monitor.jobs.push({ model: 'example', route: 'r', endpoint: 'example.test', probeCount: host.count });
          }
          monitor.revision++;
        }
        return { ok: true, data: monitor };
      }
      if (url === '/api/model-evidence/history') return { ok: true, data: { runs: [] } };
      return { ok: true, data: url.startsWith('/api/stats') ? stats : url.startsWith('/api/history') ? { daily } : {} };
    }
  };
}

function sharedStyles() {
  return ['.nav-btn.active', '.page-title', '.scope-commandbar', '.hero', '.panel'].map(selector => {
    const style = window.getComputedStyle(document.querySelector(selector));
    return [selector, style.fontFamily, style.fontSize, style.borderRadius, style.backgroundColor,
      style.color, style.padding, style.boxShadow];
  });
}

async function exerciseRangeSwitch(page) {
  // Leave the transport pending even after cancellation to reproduce a late reply.
  await page.evaluate(() => {
    const host = window.nativeFixture;
    const request = window.tokenMonitor.request;
    host.pending = [];
    window.tokenMonitor.request = (url, ...args) => url.startsWith('/api/usage/range')
      ? new Promise(resolve => host.pending.push(resolve))
      : request(url, ...args);
  });
  const click = period => page.locator('label[for="choice-period-' + period + '"]').click();
  async function reply(payload) {
    await page.waitForFunction(() => window.nativeFixture.pending.length > 0);
    await page.evaluate(result => window.nativeFixture.pending.shift()(result), payload);
  }
  const metrics = page.locator('.usage-metric-strip');
  await click('week');
  await page.waitForSelector('.range-status');
  await click('month');
  await reply({ ok: true, data: { totalTokens: 123456 } });
  await page.evaluate(() => new Promise(resolve => window.requestAnimationFrame(resolve)));
  assert.match(await metrics.innerText(), /120,000/);
  await click('yesterday');
  await reply({ ok: false, error: 'offline' });
  await page.locator('[data-retry-range]').click();
  await reply({ ok: true, data: { totalTokens: 123456 } });
  assert.match(await metrics.innerText(), /123,456/);
  assert.equal(await page.evaluate(() => window.nativeFixture.header.isConnected), true);
  await click('today');
}

async function checkGlassSidebar(browser, desktop, stats) {
  for (const macosGen of ['26', '27']) {
    const page = await browser.newPage({ viewport: { width: 1180, height: 780 } });
    const info = { platform: 'darwin', macosGen, macos27Style: true, effectiveWindowSurface: 'liquid-glass',
      windowSurfaces: ['regular', 'liquid-glass'] };
    await page.addInitScript(installFixture, { info, stats, theme: 'light' });
    await page.goto(desktop);
    await page.waitForSelector('.overview-workspace');
    const material = () => page.evaluate(() => {
      const color = selector => window.getComputedStyle(document.querySelector(selector)).backgroundColor;
      return [color('.app'), color('#navigationPane'), color('.main')];
    });
    const clear = 'rgba(0, 0, 0, 0)';
    assert.notEqual((await material())[1], clear, 'opaque until AppKit confirms attachment');
    await page.evaluate(() => {
      window.nativeFixture.attached = true;
      window.dispatchEvent(new Event('focus'));
    });
    await page.waitForFunction(() => document.body.hasAttribute('data-native-glass-sidebar'), null, { timeout: 3000 });
    const { x, y, radius } = await page.evaluate(() => window.nativeFixture.sidebar);
    assert.deepEqual([x, y, radius], macosGen === '26' ? [8, 8, 16] : [0, 0, 0]);
    const [app, sidebar, main] = await material();
    assert.equal(app, clear);
    assert.equal(sidebar, clear);
    assert.notEqual(main, clear);
    await page.emulateMedia({ contrast: 'more' });
    await page.waitForFunction(() => window.nativeFixture.sidebar === null);
    assert.notEqual((await material())[1], clear);
    await page.emulateMedia({ contrast: 'no-preference' });
    await page.waitForFunction(() => document.body.hasAttribute('data-native-glass-sidebar'));
    await page.setViewportSize({ width: 860, height: 780 });
    await page.waitForFunction(() => window.nativeFixture.sidebar === null);
    await page.close();
  }
}

async function exerciseGlassLayouts(browser, desktop, stats, errors) {
  for (const [i, language] of ['en', 'zh-CN', 'zh-TW', 'ja', 'ko'].entries()) {
    const theme = i % 2 ? 'dark' : 'light';
    const page = await browser.newPage({ colorScheme: theme, viewport: { width: 1180, height: 780 } });
    page.on('pageerror', e => errors.push(e.message));
    const info = { platform: 'darwin', macosGen: '26', effectiveWindowSurface: 'liquid-glass',
      windowSurfaces: ['regular', 'liquid-glass'] };
    await page.addInitScript(installFixture, { info, stats, theme, language });
    await page.goto(desktop);
    await page.waitForSelector('.overview-workspace');
    const colors = await page.evaluate(() => [true, false, true].map(active => {
      window.changeAppearance({ active, accent: '834ad9ff' });
      return window.getComputedStyle(document.querySelector('.nav-btn.active .nav-ico')).color;
    }));
    assert.ok(colors[0].startsWith('oklch('), 'accent tint is adjusted for contrast');
    assert.notEqual(colors[1], colors[0]);
    assert.equal(colors[2], colors[0]);
    await page.locator('#nav-usage').click();
    await page.waitForSelector('.usage-metric-strip');
    if (language === 'en') {
      await page.waitForTimeout(240);
      await page.evaluate(snapshot => {
        const host = window.nativeFixture;
        host.header = document.querySelector('.usage-header-bar');
        host.metrics = document.querySelector('.usage-metric-strip');
        snapshot.periods.today.totalTokens = 135000;
        host.push({ event: 'stats', data: snapshot });
      }, stats);
      await page.waitForFunction(() => document.querySelector('.usage-metric-strip')?.textContent.includes('135,000'));
      assert.equal(await page.evaluate(() => {
        const { header, metrics } = window.nativeFixture;
        return header.isConnected && metrics.isConnected &&
          !document.querySelector('#content').getAnimations({ subtree: true }).some(a => a.constructor === window.Animation);
      }), true, 'a changed snapshot updates figures in place without replaying motion');
    }
    for (const width of [1180, 900, 861, 800]) {
      await page.setViewportSize({ width, height: 780 });
      const failures = await page.evaluate(async () => {
        await new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
        const issues = [];
        for (const group of document.querySelectorAll('#periodTabs, .usage-header-bar .page-tabs')) {
          const rect = group.getBoundingClientRect();
          if (rect.left < 0 || rect.right > window.innerWidth + 1) issues.push('offscreen group');
          for (const item of group.querySelectorAll('.choice-option, .page-tab')) {
            // Only measure visible text. The invisible Fluent radio has a wider hit area.
            const range = document.createRange();
            range.selectNodeContents(item.querySelector('span') || item);
            const text = range.getBoundingClientRect();
            const bounds = item.getBoundingClientRect();
            if (text.left < bounds.left - 1 || text.right > bounds.right + 1
              || text.top < bounds.top - 1 || text.bottom > bounds.bottom + 1) issues.push(item.textContent.trim());
          }
        }
        return issues;
      });
      assert.deepEqual(failures, [], language + ' at ' + width + 'px: ' + failures.join(', '));
      if (process.env.APPEARANCE_SCREENSHOTS && width === 1180) {
        await page.waitForTimeout(220);
        await page.screenshot({ path: path.join(process.env.APPEARANCE_SCREENSHOTS, 'usage-' + language + '.png') });
      }
    }
    if (language === 'en') {
      await page.setViewportSize({ width: 1180, height: 780 });
      await page.waitForSelector('.mac-workspace');
      await exerciseRangeSwitch(page);
    }
    await page.close();
    console.log('PASS Liquid Glass layout', language);
  }
}

async function exerciseNativeBridge(page) {
  // Exercise the same bridge used by AppKit. A real NSSwitch/Picker is
  // deliberately absent, so synthetic DOM activation would be observable.
  await page.evaluate(() => {
    window.nativeFixture.attached = true;
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForSelector('#periodTabs[data-native-owner="periods"]', { state: 'attached', timeout: 4000 });
  assert.equal(await page.locator('#periodTabs').evaluate(el => el.inert), true);
  await page.evaluate(() => window.nativeFixture.action('periods', 'month'));
  await page.waitForFunction(() => window.nativeFixture.layouts.periods?.selected === 'month', null, { timeout: 4000 });
  await page.locator('#nav-usage').click();
  await page.waitForSelector('[data-native-owner="usage"]', { state: 'attached', timeout: 4000 });
  await page.evaluate(() => {
    const host = window.nativeFixture;
    host.metrics = document.querySelector('.usage-metric-strip');
    host.header = document.querySelector('.usage-header-bar');
    host.action('usage', 'models');
  });
  await page.waitForSelector('#modelSearch', { timeout: 4000 });
  assert.equal(await page.evaluate(() => {
    const { metrics, header } = window.nativeFixture;
    return metrics.isConnected && header.isConnected && header.querySelector('.page-tabs').inert;
  }), true, 'the native action preserves the pinned header, ownership and summary');
  await page.waitForSelector('[data-native-owner="filter"]', { state: 'attached', timeout: 4000 });
  await page.evaluate(() => window.nativeFixture.action('filter'));
  await page.waitForSelector('#analysis-filter-panel:popover-open', { timeout: 4000 });
  await page.keyboard.press('Escape');
  await page.locator('#nav-settings').click();
  // Synchronous toolbar alignment attaches Settings slots on the same turn as
  // the navigation click, without waiting an extra animation frame.
  assert.deepEqual(await page.evaluate(() => ({
    themeOwned: document.querySelector('[data-native-owner="theme"]') !== null,
    syncUsed: (window.nativeFixture.syncCount || 0) > 0,
    iconCount: document.querySelectorAll('.settings-section-nav .settings-section-ico .ui-icon').length,
    linkCount: document.querySelectorAll('.settings-section-nav .settings-section-link').length
  })), { themeOwned: true, syncUsed: true, iconCount: 3, linkCount: 3 });
  // Switching secondary menu groups updates native slots on the same click turn.
  const behaviourSync = await page.evaluate(() => {
    const before = window.nativeFixture.syncCount || 0;
    document.querySelector('[data-settings-nav="behaviour"]').click();
    return {
      syncDelta: (window.nativeFixture.syncCount || 0) - before,
      themeOwned: document.querySelector('[data-native-owner="theme"]') !== null,
      trayOwned: document.querySelector('[data-native-owner="tray"]') !== null
    };
  });
  assert.deepEqual(behaviourSync, { syncDelta: 1, themeOwned: false, trayOwned: true });
  await page.evaluate(() => document.querySelector('[data-settings-nav="display"]').click());
  await page.waitForSelector('[data-native-owner="theme"]', { state: 'attached', timeout: 4000 });
  const result = await page.evaluate(async () => {
    const host = window.nativeFixture;
    host.updates.length = 0;
    host.action('theme', 'invalid');
    host.action('theme', 'system');
    await new Promise(resolve => window.requestAnimationFrame(resolve));
    return { updates: host.updates, clicks: host.clicks };
  });
  assert.deepEqual(result, { updates: [{ theme: 'system' }], clicks: 0 });
  await page.evaluate(() => {
    window.nativeFixture.attached = false;
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForSelector('[data-native-owner]', { state: 'detached', timeout: 4000 });
  assert.equal(await page.locator('fluent-dropdown[name="theme"]').evaluate(el => el.inert), false);
  await page.locator('#nav-overview').click();
}

async function exerciseDesktopDetails(browser, desktop, errors) {
  const period = {
    totalTokens: 1000, costUsd: 5, outputTokens: 320, cacheReadTokens: 200, cacheWriteTokens: 10,
    clients: { antigravity: 700, codex: 300 }, clientCosts: { antigravity: 4, codex: 1 },
    models: { 'gemini-4-neon-r': 490, 'gemini-4-neon': 210, 'gpt-6.3-astra': 300 },
    clientModels: { antigravity: { 'gemini-4-neon-r': 490, 'gemini-4-neon': 210 }, codex: { 'gpt-6.3-astra': 300 } },
    clientModelCosts: { antigravity: { 'gemini-4-neon-r': 4, 'gemini-4-neon': 0 } },
    sessions: { example: { sessionId: 'example', client: 'codex', totalTokens: 300, models: { 'gpt-6.3-astra': 300 } } }
  };
  const periods = { today: period, month: period, allTime: period };
  const stats = { periods, updatedAt: new Date().toISOString(), devices: [
    { deviceId: 'a', hostname: 'Desktop', platform: 'win32', periods, clientStatus: { codex: 'active' } },
    { deviceId: 'b', hostname: 'Laptop', platform: 'linux', periods: { today: { totalTokens: 0 } }, clientStatus: { cursor: 'waiting' } }
  ] };
  for (const surface of ['regular', 'mica']) {
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    const info = { platform: 'win32', effectiveWindowSurface: surface, windowSurfaces: ['regular', 'mica'] };
    await page.addInitScript(installFixture, { info, stats, theme: 'light', language: 'zh-CN' });
    if (surface === 'mica') {
      await page.goto(desktop + '?platform=win32&winUI=1&windowSurface=mica#/devices');
      await page.waitForFunction(() => window.nativeFixture.frame?.cards?.[0]?.rows?.length === 2);
      await page.evaluate(() => {
        const host = window.nativeFixture;
        host.run = (key, value) => host.command({ type: 'command', key, view: host.frame.view, value });
        host.nav = value => host.run(host.frame.nav.find(n => n.value === value).key);
        host.historyResponse = { ok: false, error: { status: 503 } };
        host.nav('trends');
      });
      await page.waitForFunction(() => window.nativeFixture.frame.buttons?.[0]?.key === '["retryHistory"]');
      await page.evaluate(() => {
        const host = window.nativeFixture;
        host.historyResponse = { ok: true, data: { daily: [{ date: '2026-12-01', tokens: 1000, activeTimeMs: 3600000,
          perClient: { codex: { tokens: 300 }, antigravity: { tokens: 700 } } }] } };
        host.run(host.frame.buttons[0].key);
      });
      await page.waitForFunction(() => window.nativeFixture.frame.cards[0]?.points?.length === 1);
      const visits = await page.evaluate(() => {
        const host = window.nativeFixture;
        const result = [];
        host.run(host.frame.fields.find(f => f.id === 'trendsMetric').key, 'activeTime');
        result.push(host.frame.cards[0].points[0].value, host.frame.cards[0].rows.length);
        host.nav('overview');
        host.run(host.frame.cards[3].rows.find(r => r.title === 'Laptop').key);
        result.push(host.frame.detail.title, host.frame.detail.rows[1].value);
        host.nav('overview');
        host.run(host.frame.cards[2].rows.find(r => r.title === 'Codex').key);
        result.push(host.frame.detail.title);
        host.run(host.frame.tabs.key, 'models');
        host.run(host.frame.fields[0].key, 'gemini');
        host.nav('overview');
        host.run(host.frame.cards[4].rows.find(r => r.title === 'gpt-6.3-astra').key);
        result.push(host.frame.detail.title);
        host.run(host.frame.backKey);
        result.push(host.frame.fields[0].selected, host.frame.cards[0].rows.length);
        return result;
      });
      assert.deepEqual(visits, [3600000, 0, 'Laptop', '—', 'Codex', 'gpt-6.3-astra', 'gemini', 2]);
    } else {
      await page.goto(desktop + '?platform=win32&windowSurface=regular#/devices');
      await page.click('[data-select-device="a"]');
      const group = page.locator('details.classic-tool');
      assert.match(await group.innerText(), /Antigravity.*gemini-4-neon-r/s);
      assert.equal(await group.locator('.share-row:visible').count(), 2);
      await group.locator('summary').focus();
      await page.keyboard.press('Enter');
      await page.waitForSelector('details.classic-tool[open]');
      assert.equal(await group.locator('.share-row:visible').count(), 3);
      if (process.env.CLASSIC_SCREENSHOT) {
        await page.locator('.device-detail-breakdowns').screenshot({ path: process.env.CLASSIC_SCREENSHOT });
      }
      const update = () => page.evaluate(() => {
        const { stats, push } = window.nativeFixture;
        const period = stats.devices[0].periods.today;
        period.clientModels.antigravity = { 'gemini-4-neon': 490, 'gemini-4-neon-r': 210 };
        stats.devices[0].clientStatus.cursor = 'waiting';
        stats.updatedAt = new Date().toISOString();
        push({ event: 'stats', data: { stats: structuredClone(stats) } });
      });
      await update();
      await page.waitForSelector('details.classic-tool[open] > summary:focus');
      assert.equal(await group.locator('summary .row-name').last().innerText(), 'gemini-4-neon');
      await page.click('.device-status-details summary');
      await page.evaluate(() => {
        const { stats, push } = window.nativeFixture;
        stats.devices[0].clientStatus.claude = 'active';
        push({ event: 'stats', data: { stats: structuredClone(stats) } });
      });
      await page.waitForSelector('.device-status-details[open] summary:focus');
      assert.match(await page.locator('.device-status-details summary').innerText(), /3/);
      await page.click('[data-select-device="b"]');
      assert.equal(await page.locator('.devices-layout .summary-chip strong').last().innerText(), '—');
      assert.equal(await page.locator('.device-status-details').evaluate(el => el.open), false);
      await page.setViewportSize({ width: 520, height: 680 });
      await page.click('[data-list-back]');
      await page.waitForSelector('[data-select-device="b"]:focus');
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.click('#nav-usage');
      await page.click('#usage-tab-tools');
      await page.click('[data-select-tool="codex"]');
      assert.equal(await page.locator('.tools-layout .share-row .row-cost').innerText(), '—');
      for (const kind of ['session', 'model']) {
        await page.click('#usage-tab-' + kind + 's');
        if (kind === 'session') await page.click('.usage-table-row summary');
        const opener = kind === 'session' ? '[data-select-session="example"]' : '[data-select-model="gpt-6.3-astra"]';
        await page.click(opener);
        await page.waitForSelector('[data-close-' + kind + ']:focus');
        await page.click('[data-close-' + kind + ']');
        await page.waitForSelector(opener + ':focus');
        await page.evaluate(kind => {
          const { stats, push } = window.nativeFixture;
          const period = stats.periods.today;
          if (kind === 'session') period.sessions.example.totalTokens++;
          else period.models['gpt-6.3-astra']++;
          push({ event: 'stats', data: { stats: structuredClone(stats) } });
        }, kind);
        await page.waitForSelector(opener + ':focus');
      }
    }
    await page.close();
    console.log('PASS desktop detail navigation and reporting', surface);
  }
}

async function exerciseWinUI(browser, desktop, stats, errors) {
  const page = await browser.newPage();
  const info = { platform: 'win32', effectiveWindowSurface: 'mica', windowSurfaces: ['regular', 'mica'], loginItemSupported: true };
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(installFixture, { info, stats, theme: 'light' });
  await page.goto(desktop + '?platform=win32&winUI=1&windowSurface=mica');
  await page.waitForFunction(() => window.nativeFixture.frame?.metrics?.[0]?.tip === '120,000', null, { timeout: 6000 });
  for (const view of ['usage', 'trends', 'devices', 'limits', 'settings', 'overview']) {
    await page.evaluate(view => {
      const { frame, command } = window.nativeFixture;
      command({ type: 'command', key: frame.nav.find(item => item.value === view).key, view: frame.view, value: null });
    }, view);
    await page.waitForFunction(id => window.nativeFixture.frame?.view === id, view, { timeout: 5000 });
    if (view === 'usage') {
      for (const tab of ['models', 'projects', 'sessions', 'tools']) {
        await page.evaluate(value => {
          const { frame, command } = window.nativeFixture;
          command({ type: 'command', key: frame.tabs.key, view: frame.view, value });
        }, tab);
        await page.waitForFunction(tab => window.nativeFixture.frame?.tabs?.selected === tab, tab, { timeout: 5000 });
      }
    }
    if (view === 'settings') {
      await page.evaluate(() => {
        const { frame, command } = window.nativeFixture;
        const key = frame.cards.flatMap(c => c.settings).find(field => field.id === 'closeToTray').key;
        command({ type: 'command', key, view: frame.view, value: false });
      });
      await page.waitForFunction(() => window.nativeFixture.settings.closeToTray === false);
    }
  }
  await page.close();
}

async function exerciseTrace(browser, desktop, stats, errors) {
  const snapshot = structuredClone(stats);
  snapshot.periods.today.sessions = { 'demo:codex:s': { client: 'codex', sessionId: 's', totalTokens: 100, models: { example: 100 } } };
  const monitor = { revision: 1, enabled: true, days: 30, jobs: [], aliases: [], runs: [],
    records: [{ client: 'codex', sessionId: 's', declaredModel: 'requested', observedModel: 'example', provider: '',
      at: Date.now(), metadataMatch: false, exchange: 3, ordinal: 1, requestId: 'example-id' }] };
  for (const [platform, surface] of [['linux', 'regular'], ['darwin', 'liquid-glass'], ['win32', 'mica']]) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 780 }, reducedMotion: 'reduce' });
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(6000);
    const info = { platform, effectiveWindowSurface: surface, windowSurfaces: ['regular', surface], macosGen: '27' };
    await page.addInitScript(installFixture, { info, stats: snapshot, monitor, theme: platform === 'darwin' ? 'dark' : 'light' });
    if (surface === 'mica') {
      await page.goto(desktop + '?platform=win32&winUI=1&windowSurface=mica');
      await page.waitForFunction(() => window.nativeFixture.frame?.cards.some(c => c.rows?.some(r => r.note?.includes('Different names'))));
      await page.evaluate(() => {
        const { frame, command } = window.nativeFixture;
        const row = frame.cards.flatMap(c => c.rows || []).find(r => r.title === 'example');
        command({ type: 'command', key: row.key, view: frame.view });
      });
      await page.waitForFunction(() => window.nativeFixture.frame?.cards.some(c => c.rows?.some(r => r.note?.includes('example-id'))));
      await page.evaluate(() => {
        const { frame, command } = window.nativeFixture;
        const row = frame.cards.flatMap(c => c.rows || []).find(r => r.note?.includes('example-id'));
        command({ type: 'command', key: row.key, view: frame.view });
      });
      await page.waitForFunction(() => window.nativeFixture.frame.cards.some(c => c.buttons?.some(b => b.title === 'Back to model')));
      await page.evaluate(() => {
        const { frame, command } = window.nativeFixture;
        const button = frame.cards.flatMap(c => c.buttons || []).find(r => r.title === 'Back to model');
        command({ type: 'command', key: button.key, view: frame.view });
      });
      await page.waitForFunction(() => window.nativeFixture.frame.detail?.title === 'example');
      await page.evaluate(() => {
        const { frame, command } = window.nativeFixture;
        const button = frame.cards.flatMap(c => c.buttons || []).find(r => r.title === 'Set up automatic checks');
        command({ type: 'command', key: button.key, view: frame.view });
      });
      await page.waitForFunction(() => window.nativeFixture.frame?.monitor?.automatic === true);
    } else {
      await page.goto(desktop);
      await page.locator('[data-select-model="example"] .trace-warning').click();
      await page.locator('.trace-detail .trace-record summary').first().click();
      await page.locator('[data-trace="jump"]').first().click();
      await page.waitForSelector('.session-detail-view .trace-record[open]');
      await page.locator('[data-trace="return"]').click();
      await page.setViewportSize({ width: 780, height: 720 });
      await page.locator('[data-evidence-open="auto"]').click();
      await page.locator('[name=baseUrl]').fill('https://example.test/v1');
      await page.locator('[data-evidence-run]').click();
      await page.waitForSelector('[data-trace="stop"]');
      assert.equal(await page.evaluate(() => window.nativeFixture.count), 12);
      assert.equal(await page.locator('[data-evidence-key]').count(), 0);
    }
    await page.close();
    console.log('PASS model trace', surface);
  }
}

async function run() {
  const repository = new MemoryRepository();
  const period = { totalTokens: 120000, costUsd: 4, clients: { codex: 80000, claude: 40000 }, models: { example: 120000 } };
  repository.devices.set('demo', { deviceId: 'demo', hostname: 'Example', platform: 'linux',
    updatedAt: new Date().toISOString(), receivedAt: Date.now(), today: period, month: period, allTime: period });
  const hub = createHub({ port: 0, host: '127.0.0.1', repository, secret: '' });
  const desktop = pathToFileURL(path.resolve(__dirname, '../../src/electron/renderer/index.html')).href;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--allow-file-access-from-files'] });
  const errors = [];
  try {
    await hub.start();
    const base = 'http://127.0.0.1:' + hub.server.address().port;
    const stats = await (await fetch(base + '/api/stats')).json();
    await exerciseDesktopDetails(browser, desktop, errors);
    await exerciseTrace(browser, desktop, stats, errors);
    await exerciseWinUI(browser, desktop, stats, errors);
    await checkGlassSidebar(browser, desktop, stats);
    await exerciseGlassLayouts(browser, desktop, stats, errors);
    for (const theme of ['light', 'dark']) {
      const options = { colorScheme: theme, reducedMotion: 'reduce', serviceWorkers: 'block',
        viewport: { width: 1180, height: 780 } };
      const web = await browser.newPage(options);
      web.on('pageerror', e => errors.push(e.message));
      await web.goto(base);
      await web.waitForSelector('[data-jump-tool]');
      const original = await web.evaluate(sharedStyles);
      await web.close();
      for (const platform of ['linux', 'win32', 'darwin']) {
        const profile = windowAppearance({ platform, osRelease: platform === 'darwin' ? '25.6' : '10.0.22621', liquidSupported: true });
        for (const surface of profile.options) {
          const info = { platform, windowSurfaces: profile.options, effectiveWindowSurface: surface,
            windowSurfaceLabels: profile.labels, macosGen: platform === 'darwin' ? '26' : '' };
          const page = await browser.newPage(options);
          page.on('pageerror', e => errors.push(e.message));
          await page.addInitScript(installFixture, { info, stats, theme });
          await page.goto(desktop);
          await page.waitForSelector('[data-jump-tool]', { timeout: 8000 });
          const design = surface === 'liquid-glass' ? 'macos' : 'fluent';
          assert.equal(await page.locator('body').getAttribute('data-design'), design);
          assert.equal(await page.locator('.mac-workspace').count(), Number(design === 'macos'));
          if (design === 'fluent') assert.deepEqual(await page.evaluate(sharedStyles), original);
          if (process.env.APPEARANCE_SCREENSHOTS) {
            await page.screenshot({ path: path.join(process.env.APPEARANCE_SCREENSHOTS, [platform, surface, theme].join('-') + '.png') });
          }
          if (surface === 'liquid-glass') await exerciseNativeBridge(page);
          if (design !== 'fluent') {
            await page.locator('#nav-usage').click();
            await page.locator('[data-usage-tab="tools"]').click();
            const tool = page.locator('[data-select-tool]');
            await tool.first().focus();
            await page.keyboard.press('ArrowDown');
            assert.equal(await tool.nth(1).getAttribute('aria-pressed'), 'true');
            assert.equal(await tool.nth(1).evaluate(el => el === document.activeElement), true);
            await page.keyboard.press('Home');
            assert.equal(await tool.first().getAttribute('aria-pressed'), 'true');
            await page.keyboard.press('End');
            assert.equal(await tool.last().getAttribute('aria-pressed'), 'true');
            assert.equal(await tool.last().evaluate(el => window.getComputedStyle(el).outlineStyle), 'solid');
          }
          const session = await page.context().newCDPSession(page);
          await session.send('Emulation.setEmulatedMedia', { features: [
            { name: 'prefers-reduced-transparency', value: 'reduce' },
            { name: 'prefers-color-scheme', value: theme }
          ] });
          if (design !== 'fluent') {
            assert.match(await page.locator('.app').evaluate(el => window.getComputedStyle(el).backgroundColor), /^(?:rgb|color)\([^/]+\)$/);
          }
          await page.setViewportSize({ width: 800, height: 600 });
          await page.waitForSelector('.mac-workspace', { state: 'detached' });
          await page.setViewportSize({ width: 900, height: 600 });
          if (design === 'macos') await page.waitForSelector('.mac-workspace');
          await page.emulateMedia({ contrast: 'more' });
          await page.locator('#nav-settings').click();
          await page.waitForSelector('[data-desktop-group="display"]');
          assert.equal(await page.locator('#windowSurfaceInput').count(), Number(profile.options.length > 1));
          assert.ok(await page.locator('.main').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
          await page.close();
          console.log('PASS', platform, surface === 'mica' ? 'mica → Classic recovery' : surface, theme);
        }
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await hub.stop();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
