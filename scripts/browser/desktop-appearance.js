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
  const daily = Array.from({ length: 14 }, (_, i) => ({
    date: new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10),
    tokens: 10000 + (i * 7919) % 40000, cost: 0.1 * (i + 1)
  }));
  window.tokenMonitor = {
    getAppInfo: async () => info,
    getSettings: async () => settings,
    updateSettings: async patch => Object.assign(settings, patch),
    prefsFromSettings: s => s, prefsToSettingsPatch: p => p,
    hasSecret: async () => false, readFlag: () => null, writeFlag() {},
    onStatsPush: noop, onStreamStatus: noop, onFilterSelection: noop,
    onWindowRefresh: noop, onDeviceMenuTracking: noop, onToolbarAction: noop,
    setGlassToolbar: async () => [], setLiquidGlassSidebar: async () => false,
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

async function run() {
  const repository = new MemoryRepository();
  const period = { totalTokens: 120000, costUsd: 4, clients: { codex: 120000 }, models: { example: 120000 } };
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
          const info = { platform, windowSurfaces: profile.options, effectiveWindowSurface: surface };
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
          await page.setViewportSize({ width: 900, height: 600 });
          if (design === 'macos') await page.waitForSelector('.mac-workspace');
          await page.emulateMedia({ contrast: 'more' });
          await page.locator('#nav-settings').click();
          await page.waitForSelector('[data-desktop-group="display"]');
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
