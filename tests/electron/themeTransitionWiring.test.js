'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const { observeWindowsSurface } = require('../../src/electron/windowsBackdrop');
const { createIpcTransport } = require('../../src/shared-ui/transport/ipcTransport.js');

const ROOT = path.join(__dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

test('desktop theme-init.js applies resolvedTheme, motion, and entering curtain synchronously before stylesheets', () => {
  const source = read('src', 'electron', 'renderer', 'theme-init.js');

  const runInit = (search, systemDark = false) => {
    const dataset = {};
    const metaAttrs = { content: '#f5f5f5' };
    const context = {
      URLSearchParams,
      window: {
        location: { search },
        matchMedia: (q) => ({ matches: q === '(prefers-color-scheme: dark)' && systemDark })
      },
      document: {
        documentElement: { dataset },
        querySelector: () => ({ setAttribute: (k, v) => { metaAttrs[k] = v; } })
      }
    };
    vm.createContext(context);
    vm.runInContext(source, context);
    return { dataset, metaContent: metaAttrs.content };
  };

  assert.deepEqual(
    runInit('?resolvedTheme=dark&reduceMotion=reduce&surfaceTransition=1', false),
    {
      dataset: { theme: 'dark', motion: 'reduce', surfaceTransition: 'entering' },
      metaContent: '#292929'
    }
  );
  assert.deepEqual(
    runInit('?resolvedTheme=light&reduceMotion=full', true),
    {
      dataset: { theme: 'light', motion: 'full' },
      metaContent: '#f5f5f5'
    }
  );
  assert.deepEqual(
    runInit('', true),
    {
      dataset: { theme: 'dark' },
      metaContent: '#292929'
    }
  );
});

test('desktop shell loads theme-init.js before stylesheets and renders the surface transition curtain', () => {
  const html = read('src', 'electron', 'renderer', 'index.html');
  const scriptIdx = html.indexOf('<script src="./theme-init.js"></script>');
  const cssIdx = html.indexOf('../../shared-ui/styles/app.css');
  assert.ok(scriptIdx > 0 && scriptIdx < cssIdx, 'theme-init.js must execute before stylesheets');
  assert.match(html, /id="surfaceTransitionCurtain"/);

  const desktopCss = read('src', 'electron', 'renderer', 'desktop.css');
  assert.match(desktopCss, /html\[data-surface-transition="leaving"\]/);
  assert.match(desktopCss, /html\[data-surface-transition="entering"\]/);
  assert.match(desktopCss, /html\[data-surface-transition="revealing"\]/);

  const workspace = read('native', 'windows', 'Jiran.Mica', 'Workspace.xaml.cs');
  assert.match(workspace, /Root.RequestedTheme/);
  assert.match(workspace, /Root.ActualThemeChanged/);
});

test('main process coordinates native theme sync, Liquid Glass refresh, and cross-window curtain handoff', () => {
  const main = read('src', 'electron', 'main.js');
  const preload = read('src', 'electron', 'preload.js');
  const boot = read('src', 'electron', 'renderer', 'boot.js');

  assert.match(main, /suppressNativeThemeUpdatedUntil/);
  assert.match(main, /nativeTheme\?\.on\?\.\('updated'/);
  assert.match(main, /if \(profile\.nativeToolbar\) \{[\s\S]*?refreshMacosGlass\(win\)/);
  assert.match(main, /ipcMain\.handle\('window:prepareSurfaceTransition'/);
  assert.match(main, /ipcMain\.on\('window:cancelSurfaceTransition'/);
  assert.match(main, /resolvedTheme,/);
  assert.match(main, /surfaceTransition:\s*'1'/);
  assert.match(main, /window:surfaceReveal/);

  for (const api of ['prepareSurfaceTransition:', 'cancelSurfaceTransition:', 'onSurfaceReveal:']) {
    assert.ok(preload.includes(api), `preload should expose ${api}`);
  }
  assert.match(boot, /prepareSurfaceTransition/);
  assert.match(boot, /awaitThemeReady/);
  assert.match(boot, /onSurfaceReveal/);
});

test('observeWindowsSurface distinguishes theme echoes from surface events without losing coalesced surface events', async () => {
  const listeners = new Map();
  const winMessages = new Map();
  const win = {
    isDestroyed: () => false,
    hookWindowMessage: (msg, cb) => winMessages.set(msg, cb),
    once: () => {}
  };
  const theme = {
    on: (ev, cb) => listeners.set(ev, cb),
    off: () => {}
  };
  const reasons = [];
  observeWindowsSurface(win, theme, (reason) => reasons.push(reason), () => () => false);

  listeners.get('updated')();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(reasons, ['theme']);

  // Coalescing a theme update and a WM_SETTINGCHANGE in the same turn preserves 'surface'.
  listeners.get('updated')();
  winMessages.get(0x001a)();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(reasons, ['theme', 'surface']);
});

test('ipcTransport delegates surface transition and theme readiness hooks cleanly', async () => {
  const events = [];
  const transport = createIpcTransport({
    request: async () => ({ ok: true, data: {} }),
    getSettings: async () => ({}),
    updateSettings: async (p) => p,
    hasSecret: () => false,
    readFlag: () => null,
    writeFlag: () => true,
    openExternal: async () => ({ ok: true }),
    copyText: async () => true,
    confirm: async () => true,
    prompt: async () => ({ unsupported: true }),
    onStatsPush: () => () => {},
    prepareSurfaceTransition: (s) => events.push(['bridge:prepare', s]),
    cancelSurfaceTransition: () => events.push(['bridge:cancel'])
  }, {
    prepareSurfaceTransition: async (s) => { events.push(['hook:prepare', s]); },
    cancelSurfaceTransition: () => { events.push(['hook:cancel']); },
    awaitThemeReady: async () => { events.push(['hook:ready']); }
  });

  await transport.desktop.prepareSurfaceTransition({ hash: '#/settings', scrollTop: 120 });
  await transport.desktop.awaitThemeReady();
  transport.desktop.cancelSurfaceTransition();

  assert.deepEqual(events, [
    ['hook:prepare', { hash: '#/settings', scrollTop: 120 }],
    ['hook:ready'],
    ['hook:cancel'],
    ['bridge:cancel']
  ]);
});
