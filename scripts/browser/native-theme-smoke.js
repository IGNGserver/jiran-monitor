'use strict';

// Run with Node from local scratch after building the host's native helper.
// Never launch the collector, read credentials, or reuse the user's app profile.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
// Windows locks Chromium profile files until Electron has exited.
if (!process.versions.electron) {
  const { spawnSync } = require('node:child_process');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-theme-smoke-'));
  try {
    const result = spawnSync(require('electron'), [__filename, temp], { stdio: 'inherit', timeout: 60000 });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  }
  return;
}
const { app, BrowserWindow, ipcMain } = require('electron');
const { windowAppearance } = require('../../src/electron/windowAppearance');
const { macosLiquidGlassGeneration } = require('../../src/electron/macosGlassMode');
const mac = require('../../src/electron/macosGlassNative');

const root = process.argv[2];
app.setPath('userData', root);
app.setPath('sessionData', root);
app.dock?.hide();
app.on('window-all-closed', () => {});

async function waitFor(win, expression) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await win.webContents.executeJavaScript(expression)) return;
    await delay(80);
  }
  throw new Error('Timed out waiting for ' + expression);
}

async function checkGlassSidebar(win, macosGen) {
  // Exercise both material policies even when the runner starts with
  // reduced transparency. Emulation is scoped to this test window.
  const { debugger: inspector } = win.webContents;
  const policy = (transparency, contrast) => inspector.sendCommand('Emulation.setEmulatedMedia', {
    features: [
      { name: 'prefers-reduced-transparency', value: transparency },
      { name: 'prefers-contrast', value: contrast },
      { name: 'forced-colors', value: 'none' }
    ]
  });
  const normal = () => policy('no-preference', 'no-preference');
  const attached = "document.body.hasAttribute('data-native-glass-sidebar') && document.querySelector('#periodTabs').inert";
  inspector.attach('1.3');
  try {
    await normal();
    await waitFor(win, attached);
    const sidebarMode = mac.macosGlassBackdropMode(win);
    assert.ok(['split-view', 'regular-fallback'].includes(sidebarMode));
    const sidebar = await win.webContents.executeJavaScript(`(() => {
      const pane = document.querySelector('#navigationPane');
      const { x, y } = pane.getBoundingClientRect();
      return [x, y, pane.scrollWidth - pane.clientWidth, getComputedStyle(pane).backgroundColor, getComputedStyle(document.querySelector('.app')).backgroundColor];
    })()`);
    const inset = macosGen === '26' ? 8 : 0;
    assert.deepEqual(sidebar, [inset, inset, 0, 'rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);
    console.log('AppKit sidebar', macosGen, sidebarMode);
    for (const [transparency, contrast] of [['reduce', 'no-preference'], ['no-preference', 'more']]) {
      await policy(transparency, contrast);
      await waitFor(win, "!document.body.hasAttribute('data-native-glass-sidebar') && document.querySelector('#periodTabs').inert");
      assert.ok(!mac.macosGlassBackdropMode(win));
      assert.notEqual(await win.webContents.executeJavaScript(
        "getComputedStyle(document.querySelector('#navigationPane')).backgroundColor"), 'rgba(0, 0, 0, 0)');
      await normal();
      await waitFor(win, attached);
      assert.ok(mac.macosGlassBackdropMode(win));
    }
  } finally {
    inspector.detach();
  }
}

async function checkGlassSyncDisclosure(win) {
  await waitFor(win, "document.querySelector('#streamStatus[aria-expanded]') !== null");
  const states = await win.webContents.executeJavaScript(`(() => {
    const status = document.getElementById('streamStatus');
    status.focus();
    const initial = status.getAttribute('aria-expanded');
    const changes = [];
    for (const key of ['Enter', ' ']) {
      for (const repeat of [false, true, true]) {
        const event = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
        status.dispatchEvent(event);
        if (!event.defaultPrevented || document.activeElement !== status) throw Error('Sidebar lost keyboard ownership');
        changes.push(status.getAttribute('aria-expanded') !== initial);
      }
      status.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
    }
    return changes;
  })()`);
  assert.deepEqual(states, [true, true, true, false, false, false], 'holding a key toggles sync details only once');
}

async function checkGlassNavigationFocus(win) {
  const read = expression => win.webContents.executeJavaScript(expression);
  await read("document.querySelector('#nav-overview').focus()");
  await waitFor(win, "document.activeElement.id === 'nav-overview'");
  win.setContentSize(840, 690);
  await waitFor(win, "innerWidth === 840 && document.querySelector('#navigationPane').inert && document.activeElement.id === 'menuToggle'");
  // Let AppKit own the trigger, then dismiss before the first drawer frame.
  await read("document.activeElement.blur()");
  win.setContentSize(820, 690);
  await waitFor(win, "innerWidth === 820 && document.querySelector('#menuToggle').inert");
  await read(`(() => {
    const pane = document.getElementById('navigationPane');
    const observer = new MutationObserver(() => {
      if (!pane.hasAttribute('aria-modal')) return;
      observer.disconnect();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    observer.observe(pane, { attributeFilter: ['aria-modal'] });
  })()`);
  win.webContents.send('smoke:action', 'navigation', true);
  await waitFor(win, "document.activeElement.id === 'menuToggle' && document.querySelector('#navigationPane').inert");
  await waitFor(win, "document.querySelector('#refreshBtn').inert");
  assert.equal(await read("document.activeElement.id"), 'menuToggle', 'reattaching AppKit preserves focus after Escape');
  win.setContentSize(1180, 780);
  await waitFor(win, "innerWidth === 1180 && document.activeElement.id === 'nav-overview'");
}

async function checkGlassLayout(win) {
  const read = expression => win.webContents.executeJavaScript(expression);
  // A short window used to remove entire destinations from Overview.
  for (const [width, height] of [[1180, 620], [520, 670]]) {
    win.setContentSize(width, height);
    await waitFor(win, 'innerWidth === ' + width + ' && innerHeight === ' + height);
    await waitFor(win, "!!document.querySelector('.chart-svg-heat')");
    const sections = await read(`[...document.querySelectorAll('.overview-workspace .panel, .overview-workspace + .panel')]
      .filter(panel => panel.offsetHeight && panel.offsetWidth).length`);
    assert.equal(sections, 6, 'all Overview sections remain reachable at ' + width);
  }
  await waitFor(win, "document.getElementById('compactPeriod').inert");
  for (const [page, selector, columns] of [
    ['usage', '.usage-metric-strip', 2], ['trends', '.trend-summary', 2],
    ['devices', '.device-summary-strip', 3], ['limits', '.limit-health-strip', 3],
    ['settings', '.settings-section-nav', 0], ['overview', '.overview-workspace', 0]
  ]) {
    // A focused renderer button deliberately retains keyboard ownership.
    if (await read("document.getElementById('menuToggle').inert")) {
      win.webContents.send('smoke:action', 'navigation', true);
    } else {
      await read("document.getElementById('menuToggle').click()");
    }
    await waitFor(win, "document.getElementById('navigationPane').hasAttribute('aria-modal')");
    await read("document.getElementById('nav-" + page + "').click()");
    await waitFor(win, "!!document.querySelector('" + selector + "')?.offsetWidth");
    const layout = await read(`(() => {
      const main = document.querySelector('.main');
      const row = document.querySelector('${selector}');
      return {
        overflow: main.scrollWidth - main.clientWidth,
        columns: [...row.children].filter(el => el.offsetTop === row.firstElementChild.offsetTop).length,
        stale: document.body.matches('[data-native-glass-compare], [data-native-glass-columns]')
      };
    })()`);
    assert.equal(layout.overflow, 0, page);
    assert.equal(layout.stale, false, page);
    if (columns) assert.equal(layout.columns, columns, page);
    if (page === 'devices') {
      assert.equal(await read("document.querySelectorAll('.device-detail-section').length"), 1);
      assert.equal(await read("!!document.querySelector('.mac-tool-heading .mac-tool-model')"), true);
    }
  }
  win.setContentSize(1180, 780);
  await waitFor(win, "innerWidth === 1180 && document.getElementById('periodTabs').inert");
}

async function checkClassicDevices() {
  const win = new BrowserWindow({
    show: false, width: 1180, height: 900,
    webPreferences: { preload: path.join(__dirname, 'theme-smoke-preload.js'),
      backgroundThrottling: false, additionalArguments: ['--device-workspace-sample'] }
  });
  ipcMain.handle('smoke:info', () => ({ platform: process.platform, effectiveWindowSurface: 'regular' }));
  try {
    const read = expression => win.webContents.executeJavaScript(expression);
    await win.loadFile(path.resolve(__dirname, '../../src/electron/renderer/index.html'), { hash: '/devices' });
    const dir = process.env.WINUI_SCREENSHOTS;
    if (dir) {
      win.showInactive();
      win.setContentSize(1180, 900);
    }
    await waitFor(win, "document.querySelectorAll('.classic-tool').length === 2");
    await read("document.querySelector('[data-select-device]').click()");
    const group = "document.querySelector('details.classic-tool')";
    await waitFor(win, group + ".offsetWidth > 0");
    assert.equal(await read(group + ".querySelector('summary .share-list:last-of-type .row-name').textContent"), 'gemini-4-neon-r');
    await read(group + ".querySelector('summary').click()");
    await waitFor(win, group + ".open && document.querySelectorAll('.device-detail-section').length === 2");
    if (dir) {
      fs.mkdirSync(dir, { recursive: true });
      await read("document.querySelector('.device-detail-breakdowns').scrollIntoView({ block: 'center', behavior: 'instant' })");
      await delay(350);
      const image = await win.webContents.capturePage();
      assert.ok(!image.isEmpty());
      fs.writeFileSync(path.join(dir, 'classic-devices.png'), image.toPNG());
    }
    console.log('PASS Classic device tools and model ranking');
  } finally {
    win.destroy();
    ipcMain.removeHandler('smoke:info');
  }
}

async function checkWinUI() {
  const { workspacePath, startWinUI } = require('../../src/electron/winuiHost');
  const win = new BrowserWindow({
    show: false, width: 1180, height: 780,
    webPreferences: { preload: path.join(__dirname, 'theme-smoke-preload.js'), backgroundThrottling: false }
  });
  let failed = false;
  let page;
  const session = startWinUI(win, {
    executable: workspacePath(app), bounds: { width: 1180, height: 780 },
    fallback() { failed = true; }
  });
  const until = async check => {
    for (let i = 0; i < 160; i++) {
      assert.equal(failed, false, 'native process exited or fell back');
      if (check()) return;
      await delay(80);
    }
    throw Error('WinUI did not acknowledge the controller');
  };
  ipcMain.handle('smoke:info', () => ({
    platform: 'win32', effectiveWindowSurface: 'mica', windowSurfaces: ['regular', 'mica']
  }));
  function forward(event, frame) {
    assert.equal(event.sender, win.webContents);
    if (frame.type === 'page') page = frame;
    session.publish(frame);
  }
  ipcMain.on('smoke:frame', forward);
  try {
    session.show();
    await win.loadFile(path.resolve(__dirname, '../../src/electron/renderer/index.html'),
      { query: { platform: 'win32', windowSurface: 'mica', winUI: '1' } });
    await until(() => session.visible && page?.view === 'overview');
    let selection = 0;
    const select = (key, value = null) => win.webContents.send('winui:event',
      { type: 'command', view: page.view, key, value, selection: ++selection });
    const navigate = view => select(page.nav.find(item => item.value === view).key);
    for (const period of ['month', 'today', 'allTime']) select('period', period);
    await until(() => page?.selection === selection && page.periods.selected === 'allTime');
    navigate('usage');
    await until(() => page?.view === 'usage' && page.tabs);
    for (const tab of ['models', 'tools', 'projects']) select(page.tabs.key, tab);
    await until(() => page?.selection === selection && page.tabs.selected === 'projects');
    navigate('settings');
    await until(() => page?.view === 'settings' && page.selection === selection);
    session.hide();
    assert.equal(session.visible, false);
    session.show();
    await until(() => session.visible);
    assert.equal(win.isVisible(), false, 'controller must stay hidden');
    console.log('PASS Electron controller + WinUI, settings and tray restore');
  } finally {
    win.destroy();
    ipcMain.removeListener('smoke:frame', forward);
    ipcMain.removeHandler('smoke:info');
  }
}

// Exercise the real Electron renderer with synthetic data even on hosts that
// cannot load AppKit. No native attachment is acknowledged in this check.
async function checkGlassRenderer() {
  const win = new BrowserWindow({
    width: 1180, height: 780, show: false,
    webPreferences: { preload: path.join(__dirname, 'theme-smoke-preload.js'), backgroundThrottling: false }
  });
  const errors = [];
  win.webContents.on('console-message', event => {
    if (event.level === 'error') errors.push(event.message);
  });
  ipcMain.handle('smoke:info', () => ({
    platform: 'darwin', macosGen: '26', effectiveWindowSurface: 'liquid-glass',
    windowSurfaces: ['regular', 'liquid-glass'], systemAppearance: { active: true, accent: '0066ccff' }
  }));
  ipcMain.handle('smoke:sidebar', () => false);
  ipcMain.handle('smoke:toolbar', () => []);
  const syncFallbackToolbar = event => { event.returnValue = []; };
  ipcMain.on('smoke:toolbarSync', syncFallbackToolbar);
  const read = expression => win.webContents.executeJavaScript(expression);
  async function capture(name) {
    const dir = process.env.JIRAN_GLASS_SCREENSHOTS;
    if (!dir) return;
    fs.mkdirSync(dir, { recursive: true });
    await read(`(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    })()`);
    await delay(240);
    const image = await win.webContents.capturePage();
    assert.ok(!image.isEmpty());
    fs.writeFileSync(path.join(dir, 'fallback-' + name + '.png'), image.toPNG());
  }
  try {
    await win.loadFile(path.resolve(__dirname, '../../src/electron/renderer/index.html'));
    // A hidden window can keep the first compositor frame even after the DOM is ready.
    if (process.env.JIRAN_GLASS_SCREENSHOTS) win.showInactive();
    win.setContentSize(1180, 780);
    await waitFor(win, "innerWidth > 860 && !!document.querySelector('.overview-workspace [data-jump-tool]')");
    assert.equal(await read("getComputedStyle(document.body).getPropertyValue('--mac-system-accent').trim()"), '#0066cc');
    await capture('overview');
    await read("document.querySelector('#nav-usage').click()");
    await waitFor(win, "!!document.querySelector('.usage-metric-strip')");
    await delay(240);
    await capture('usage');
    const result = await read(`(async () => {
      const row = document.querySelector('.usage-metric-strip');
      const tabs = document.querySelector('.page-tabs');
      const bounds = node => JSON.stringify(node.getBoundingClientRect());
      const rect = bounds(row);
      const points = [];
      for (const tab of ['models', 'projects', 'sessions', 'tools']) {
        document.querySelector('[data-usage-tab="' + tab + '"]').click();
        const animated = tabs.getAnimations({ subtree: true })
          .some(a => a.constructor === Animation);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        points.push({
          tab, correctMotion: !animated, sameRow: row.isConnected, sameTabs: tabs.isConnected, stable: bounds(row) === rect,
          selected: document.querySelector('.page-tabs .active')?.dataset.usageTab,
          motion: row.getAnimations().length
        });
      }
      return points;
    })()`);
    for (const point of result) {
      assert.deepEqual(point, { tab: point.tab, correctMotion: true, sameRow: true, sameTabs: true, stable: true, selected: point.tab, motion: 0 });
    }
    await read("document.querySelector('#nav-settings').click()");
    await waitFor(win, "document.querySelectorAll('.settings-section-nav .settings-section-ico .ui-icon').length === 3");
    await delay(200);
    const settingsNav = await read(`(() => {
      const nav = document.querySelector('.settings-section-nav');
      const active = nav.querySelector('.settings-section-link[aria-current]');
      const inactive = nav.querySelector('.settings-section-link:not([aria-current])');
      const navStyle = getComputedStyle(nav);
      const activeStyle = getComputedStyle(active);
      const iconStyle = getComputedStyle(active.querySelector('.settings-section-ico'));
      const animsBefore = nav.getAnimations({ subtree: true })
        .filter(a => a instanceof Animation && a.constructor === Animation).length;
      inactive.click();
      const animsAfter = nav.getAnimations({ subtree: true })
        .filter(a => a instanceof Animation && a.constructor === Animation).length;
      active.click();
      return {
        navRadius: navStyle.borderTopLeftRadius,
        activeBg: activeStyle.backgroundColor,
        iconColor: iconStyle.color,
        animsBefore,
        animsAfter
      };
    })()`);
    assert.equal(settingsNav.navRadius, '12px');
    assert.match(settingsNav.iconColor, /^oklch\(/);
    assert.equal(settingsNav.animsBefore, 0);
    assert.equal(settingsNav.animsAfter, 0);
    assert.notEqual(settingsNav.activeBg, 'rgba(0, 102, 204, 0.13)');
    await capture('settings');
    await read("document.documentElement.dataset.motion = 'reduce'; document.querySelector('#nav-overview').click()");
    assert.equal(await read("document.getElementById('content').getAnimations({ subtree: true }).filter(a => a instanceof Animation && a.constructor === Animation).length"), 0);
    for (const width of [860, 861, 1180]) {
      win.setContentSize(width, 780);
      await delay(90);
      assert.equal(await read("document.documentElement.scrollWidth <= innerWidth && !document.getElementById('periodTabs').inert"), true);
    }
    assert.deepEqual(errors, []);
    console.log('PASS Liquid Glass renderer, stable tabs and metrics, reduced motion and responsive fallback');
  } finally {
    if (errors.length) console.error(errors);
    win.destroy();
    ipcMain.removeListener('smoke:toolbarSync', syncFallbackToolbar);
    for (const name of ['info', 'sidebar', 'toolbar']) ipcMain.removeHandler('smoke:' + name);
  }
}

// Exercise the hidden renderer controls too. Keyboard focus or clipping can
// return a slot from AppKit without a new page render.
async function checkGlassSettings(win) {
  const { webContents } = win;
  const read = expression => webContents.executeJavaScript(expression);
  await waitFor(win, "!!document.querySelector('.settings-section-link[aria-current] .settings-section-ico')");
  const nav = await read(`(() => {
    const link = document.querySelector('.settings-section-link[aria-current]');
    const icons = [...document.querySelectorAll('#primaryNav .nav-btn .nav-ico')];
    return {
      visible: icons.filter(icon => icon.offsetWidth && icon.offsetHeight).length,
      count: document.querySelectorAll('#primaryNav .nav-btn').length,
      ink: getComputedStyle(link.querySelector('.settings-section-ico')).color,
      fill: getComputedStyle(link).backgroundColor,
      weight: getComputedStyle(document.querySelector('#primaryNav .nav-btn.active')).fontWeight
    };
  })()`);
  assert.ok(nav.count && nav.visible === nav.count);
  assert.notEqual(nav.ink, nav.fill, 'the selected settings icon must remain visible');
  assert.equal(nav.weight, '600');
  webContents.debugger.attach('1.3');
  try {
    await webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });
    const durations = await read(`(() => {
      document.documentElement.dataset.motion = 'full';
      const toggle = document.querySelector('fluent-switch[name="closeToTray"]');
      const thumb = toggle.shadowRoot.querySelector('[part~="checked-indicator"]');
      return [toggle, thumb].map(node => getComputedStyle(node).transitionDuration);
    })()`);
    assert.deepEqual(durations, ['0s', '0s'], 'Reduce Motion covers the switch and its thumb');
  } finally {
    webContents.debugger.detach();
  }
}

async function run() {
  if (process.env.JIRAN_GLASS_RENDERER_SMOKE === '1') return checkGlassRenderer();
  if (process.platform !== 'darwin') await checkClassicDevices();
  if (process.platform === 'win32' && process.env.WINUI_SMOKE_ONLY === '1') return checkWinUI();
  const platform = process.platform;
  const osRelease = os.release();
  const macosGen = macosLiquidGlassGeneration({ platform, osRelease });
  const liquidSupported = platform === 'darwin' && mac.macosLiquidGlassSupported();
  if (macosGen) assert.ok(liquidSupported, 'AppKit glass support');
  if (platform === 'win32') {
    if (Number(osRelease.split('.')[2]) >= 22621) await checkWinUI();
  }
  const appearance = windowAppearance({ platform, osRelease, liquidSupported });
  for (const id of appearance.options) {
    const profile = appearance.profile(id);
    if (profile.nativeWorkspace) continue;
    const win = new BrowserWindow({
      width: 1180, height: 780, show: false,
      ...(profile.design === 'macos' ? { transparent: true, titleBarStyle: 'hiddenInset', visualEffectState: 'followWindow' } : {}),
      ...(profile.backgroundMaterial ? { backgroundMaterial: profile.backgroundMaterial } : {}),
      webPreferences: {
        preload: path.join(__dirname, 'theme-smoke-preload.js'), backgroundThrottling: false,
        additionalArguments: profile.nativeToolbar ? ['--glass-workspace-sample'] : []
      }
    });
    let toolbarState, sidebarState;
    const check = event => assert.equal(event.sender, win.webContents);
    ipcMain.handle('smoke:info', event => {
      check(event);
      return { platform, macosGen, effectiveWindowSurface: id, windowSurfaces: appearance.options, windowSurfaceLabels: appearance.labels };
    });
    ipcMain.handle('smoke:sidebar', (event, sidebar) => {
      check(event);
      assert.ok(profile.nativeToolbar);
      sidebarState = sidebar;
      if (!sidebar) return mac.clearMacosGlass(win, { keepToolbar: true });
      return { sidebar: mac.applyMacosGlass(win, id, { sidebar, generation: macosGen, zoomFactor: 1 }) };
    });
    const handleToolbar = (event, layouts) => {
      check(event);
      assert.ok(profile.nativeToolbar);
      const attached = mac.syncMacosToolbar(win, layouts, () => {}, () => {});
      toolbarState = { slots: Object.keys(layouts), attached };
      return attached;
    };
    ipcMain.handle('smoke:toolbar', handleToolbar);
    const handleToolbarSync = (event, layouts) => {
      event.returnValue = handleToolbar(event, layouts);
    };
    ipcMain.on('smoke:toolbarSync', handleToolbarSync);
    try {
      await win.loadFile(path.resolve(__dirname, '../../src/electron/renderer/index.html'));
      win.setContentSize(1180, 780);
      await waitFor(win, "document.querySelector('#nav-usage') !== null && document.querySelector('#content .panel') !== null");
      assert.equal(await win.webContents.executeJavaScript('document.body.dataset.windowSurface'), id);
      if (profile.nativeToolbar) {
        await waitFor(win, "document.querySelector('#periodTabs').inert");
        await checkGlassSidebar(win, macosGen);
        await checkGlassSyncDisclosure(win);
        await checkGlassNavigationFocus(win);
        await checkGlassLayout(win);
        win.webContents.send('smoke:action', 'periods', 'month');
        await waitFor(win, "document.querySelector('#periodTabs').value === 'month'");
        await win.webContents.executeJavaScript("document.querySelector('#nav-usage').click()");
        await waitFor(win, "document.querySelector('.usage-header-bar .page-tabs')?.inert");
        win.webContents.send('smoke:action', 'usage', 'models');
        await waitFor(win, "!!document.querySelector('#modelSearch')");
        const read = expression => win.webContents.executeJavaScript(expression);
        await waitFor(win, "document.body.hasAttribute('data-native-glass-compare')");
        for (const tab of ['tools', 'models', 'tools']) win.webContents.send('smoke:action', 'usage', tab);
        await waitFor(win, "!!document.querySelector('.tools-layout') && !document.querySelector('#modelSearch')");
        assert.equal(await read("document.body.matches('[data-native-glass-compare], [data-native-glass-columns]')"), false);
        await win.webContents.executeJavaScript("document.querySelector('#nav-settings').click()");
        await waitFor(win, "document.querySelector('[data-native-owner=theme]') !== null");
        await checkGlassSettings(win);
      }
      console.log('PASS', platform, osRelease, id);
    } catch (error) {
      if (profile.nativeToolbar) {
        const state = await win.webContents.executeJavaScript(`(() => {
          const tabs = document.getElementById('periodTabs');
          return {
            viewport: [innerWidth, innerHeight], sidebar: document.body.hasAttribute('data-native-glass-sidebar'),
            periods: tabs && [tabs.offsetWidth, tabs.scrollWidth, tabs.offsetHeight, tabs.inert],
            focus: document.activeElement?.id, transition: document.documentElement.dataset.surfaceTransition,
            visibleDialogs: [...document.querySelectorAll('[aria-modal=true]')].filter(d => d.getClientRects().length).map(d => d.id)
          };
        })()`).catch(() => null);
        console.error('Native toolbar state', JSON.stringify({ toolbarState, sidebarState, state }));
      }
      throw error;
    } finally {
      if (profile.nativeToolbar) {
        // Retire the renderer before removing its IPC handlers. A resize or
        // media preference change can still have a toolbar request queued.
        if (!win.isDestroyed()) await win.loadURL('about:blank');
        mac.clearMacosGlass(win);
      }
      win.destroy();
      ipcMain.removeListener('smoke:toolbarSync', handleToolbarSync);
      for (const name of ['info', 'sidebar', 'toolbar']) ipcMain.removeHandler('smoke:' + name);
    }
  }
}

app.whenReady().then(run).then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
});
