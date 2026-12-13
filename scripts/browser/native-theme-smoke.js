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

async function run() {
  const platform = process.platform;
  const osRelease = os.release();
  const macosGen = macosLiquidGlassGeneration({ platform, osRelease });
  const liquidSupported = platform === 'darwin' && mac.macosLiquidGlassSupported();
  if (macosGen) assert.ok(liquidSupported, 'AppKit glass support');
  if (platform === 'win32') {
    assert.ok(require('../../src/electron/windowsNative').loadWindowsNative(), 'popup DLL');
  }
  const appearance = windowAppearance({ platform, osRelease, liquidSupported });
  for (const id of appearance.options) {
    const profile = appearance.profile(id);
    const win = new BrowserWindow({
      width: 1180, height: 780, show: false,
      ...(profile.design === 'macos' ? { transparent: true, titleBarStyle: 'hiddenInset', visualEffectState: 'followWindow' } : {}),
      ...(profile.vibrancy ? { vibrancy: profile.vibrancy } : {}),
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
