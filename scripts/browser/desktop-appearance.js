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

function installFixture({ info, stats, theme }) {
  const settings = { language: 'en', theme, hubMode: 'local', windowSurface: info.effectiveWindowSurface };
  const noop = () => () => {};
  window.nativeFixture = { settings, updates: [], layouts: {}, attached: false, clicks: 0 };
  const host = window.nativeFixture;
  document.addEventListener('click', event => {
    if (event.target.closest?.('[data-native-owner]')) host.clicks++;
  }, true);
  const daily = Array.from({ length: 14 }, (_, i) => ({
    date: new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10),
    tokens: 10000 + (i * 7919) % 40000, cost: 0.1 * (i + 1)
  }));
  window.tokenMonitor = {
    getAppInfo: async () => info,
    getSettings: async () => settings,
    updateSettings: async patch => {
      host.updates.push(patch);
      return Object.assign(settings, patch);
    },
    prefsFromSettings: s => s, prefsToSettingsPatch: p => p,
    hasSecret: async () => false, readFlag: () => null, writeFlag() {},
    onStatsPush: noop, onStreamStatus: noop, onFilterSelection: noop,
    onWindowRefresh: noop, onDeviceMenuTracking: noop, onToolbarAction: callback => { host.action = callback; },
    onSystemAppearance: callback => { window.changeAppearance = callback; },
    setGlassToolbar: async layouts => {
      host.layouts = layouts;
      return host.attached ? Object.keys(layouts) : [];
    },
    setLiquidGlassSidebar: async bounds => ({ sidebar: Boolean(bounds && host.attached) }),
    showFilter: async () => null, showRange: async () => null, showWindowPopup: async () => null,
    request: async url => ({ ok: true, data: url.startsWith('/api/stats') ? stats : url.startsWith('/api/history') ? { daily } : {} })
  };
}

function sharedStyles() {
  return ['.nav-btn.active', '.page-title', '.scope-commandbar', '.hero', '.panel'].map(selector => {
    const style = window.getComputedStyle(document.querySelector(selector));
    return [selector, style.fontFamily, style.fontSize, style.borderRadius, style.backgroundColor,
      style.color, style.padding, style.boxShadow];
  });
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
  await page.evaluate(() => window.nativeFixture.action('usage', 'models'));
  await page.waitForSelector('#modelSearch', { timeout: 4000 });
  await page.waitForSelector('[data-native-owner="filter"]', { state: 'attached', timeout: 4000 });
  await page.evaluate(() => window.nativeFixture.action('filter'));
  await page.waitForSelector('#analysis-filter-panel:popover-open', { timeout: 4000 });
  await page.keyboard.press('Escape');
  await page.locator('#nav-settings').click();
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
          const design = surface === 'regular' ? 'fluent' : platform === 'darwin' ? 'macos' : 'windows';
          assert.equal(await page.locator('body').getAttribute('data-design'), design);
          assert.equal(await page.locator('.mac-workspace').count(), Number(design === 'macos'));
          if (design === 'fluent') assert.deepEqual(await page.evaluate(sharedStyles), original);
          if (process.env.APPEARANCE_SCREENSHOTS) {
            await page.screenshot({ path: path.join(process.env.APPEARANCE_SCREENSHOTS, [platform, surface, theme].join('-') + '.png') });
          }
          if (surface === 'liquid-glass') await exerciseNativeBridge(page);
          if (surface === 'vibrancy') {
            const toggle = page.locator('.classic-sidebar-toggle');
            const side = page.locator('#navigationPane');
            assert.equal(await toggle.getAttribute('aria-label'), 'Toggle Sidebar');
            assert.equal(await side.evaluate(el => el.getBoundingClientRect().top), 0);
            assert.equal(await side.evaluate(el => window.getComputedStyle(el).borderRadius), '0px');
            await toggle.click();
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
            assert.ok(await side.isHidden());
            assert.equal(await page.locator('.mac-workspace').evaluate(el => el.getBoundingClientRect().left), 0);
            assert.ok(await toggle.evaluate(el => el.getBoundingClientRect().left >= 78));
            await toggle.click();
            await page.locator('#nav-usage').focus();
            await page.keyboard.press('Control+Meta+s');
            assert.ok(await side.isHidden());
            assert.ok(await toggle.evaluate(el => el === document.activeElement));
            await page.keyboard.press('Control+Meta+s');
            assert.ok(await side.isVisible());
          } else {
            assert.equal(await page.locator('.classic-sidebar-toggle').count(), 0);
          }
          if (design !== 'fluent') {
            await page.locator('#nav-usage').click();
            await page.locator('[data-usage-tab="tools"]').click();
            const tool = page.locator('[data-select-tool]');
            await tool.first().focus();
            await page.keyboard.press('ArrowDown');
            assert.equal(await tool.nth(1).getAttribute('aria-pressed'), 'true');
            assert.equal(await tool.nth(1).evaluate(el => el === document.activeElement), true);
            if (surface === 'vibrancy') assert.equal(await page.locator('#content').evaluate(el => el.getAnimations({ subtree: true }).length), 0);
            await page.keyboard.press('Home');
            assert.equal(await tool.first().getAttribute('aria-pressed'), 'true');
            await page.keyboard.press('End');
            assert.equal(await tool.last().getAttribute('aria-pressed'), 'true');
            assert.equal(await tool.last().evaluate(el => window.getComputedStyle(el).outlineStyle), 'solid');
          }
          if (surface === 'vibrancy') {
            const tool = page.locator('[data-select-tool]');
            const before = await tool.nth(1).evaluate(el => window.getComputedStyle(el).backgroundColor);
            await page.evaluate(() => window.changeAppearance({ active: false, accent: 'ffbb00ff' }));
            assert.notEqual(await tool.nth(1).evaluate(el => window.getComputedStyle(el).backgroundColor), before);
            await page.evaluate(() => window.changeAppearance({ active: true, accent: '007affff' }));
            assert.equal(await page.locator('#periodTabs').evaluate(el => window.getComputedStyle(el).borderRadius), '7px');
            await page.locator('.classic-sidebar-toggle').click();
          }
          const session = await page.context().newCDPSession(page);
          await session.send('Emulation.setEmulatedMedia', { features: [
            { name: 'prefers-reduced-transparency', value: 'reduce' },
            { name: 'prefers-color-scheme', value: theme }
          ] });
          if (design !== 'fluent') {
            assert.match(await page.locator('.app').evaluate(el => window.getComputedStyle(el).backgroundColor), /^rgb\(/);
          }
          await page.setViewportSize({ width: 800, height: 600 });
          await page.waitForSelector('.mac-workspace', { state: 'detached' });
          if (surface === 'vibrancy') {
            assert.ok(await page.locator('.classic-sidebar-toggle').isHidden());
            assert.ok(await page.locator('#menuToggle').isVisible());
          }
          await page.setViewportSize({ width: 900, height: 600 });
          if (design === 'macos') await page.waitForSelector('.mac-workspace');
          if (surface === 'vibrancy') {
            assert.ok(await page.locator('#navigationPane').isHidden());
            await page.locator('.classic-sidebar-toggle').click();
          }
          await page.emulateMedia({ contrast: 'more' });
          await page.locator('#nav-settings').click();
          await page.waitForSelector('[data-desktop-group="display"]');
          if (surface === 'vibrancy') {
            const toggle = page.locator('.classic-sidebar-toggle');
            await toggle.click();
            assert.ok(await toggle.evaluate(el => el.getBoundingClientRect().left >= 78));
            assert.ok(await page.locator('.settings-section-nav').isVisible());
          }
          assert.equal(await page.locator('#windowSurfaceInput').count(), Number(platform !== 'linux'));
          assert.ok(await page.locator('.main').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
          await page.close();
          console.log('PASS', platform, surface, theme);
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
