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

async function run() {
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
      webPreferences: { preload: path.join(__dirname, 'theme-smoke-preload.js'), backgroundThrottling: false }
    });
    const check = event => assert.equal(event.sender, win.webContents);
    ipcMain.handle('smoke:info', event => {
      check(event);
      return { platform, macosGen, effectiveWindowSurface: id, windowSurfaces: appearance.options, windowSurfaceLabels: appearance.labels };
    });
    ipcMain.handle('smoke:sidebar', (event, sidebar) => {
      check(event);
      assert.ok(profile.nativeToolbar);
      if (!sidebar) return mac.clearMacosGlass(win);
      return { sidebar: mac.applyMacosGlass(win, id, { sidebar, zoomFactor: 1 }) };
    });
    ipcMain.handle('smoke:toolbar', (event, layouts) => {
      check(event);
      assert.ok(profile.nativeToolbar);
      return mac.syncMacosToolbar(win, layouts, () => {}, () => {});
    });
    try {
      await win.loadFile(path.resolve(__dirname, '../../src/electron/renderer/index.html'));
      await waitFor(win, "document.querySelector('#nav-usage') !== null && document.querySelector('#content .panel') !== null");
      assert.equal(await win.webContents.executeJavaScript('document.body.dataset.windowSurface'), id);
      if (profile.nativeToolbar) {
        await waitFor(win, "document.querySelector('#periodTabs').inert");
        win.webContents.send('smoke:action', 'periods', 'month');
        await waitFor(win, "document.querySelector('#periodTabs').value === 'month'");
        await win.webContents.executeJavaScript("document.querySelector('#nav-settings').click()");
        await waitFor(win, "document.querySelector('[data-native-owner=theme]') !== null");
      }
      console.log('PASS', platform, osRelease, id);
    } finally {
      if (profile.nativeToolbar) mac.clearMacosGlass(win);
      win.destroy();
      for (const name of ['info', 'sidebar', 'toolbar']) ipcMain.removeHandler('smoke:' + name);
    }
  }
}

app.whenReady().then(run).then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
});
