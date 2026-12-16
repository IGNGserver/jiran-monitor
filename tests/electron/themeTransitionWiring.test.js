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
  assert.match(html, /id="themeTransitionVeil"/);

  const desktopCss = read('src', 'electron', 'renderer', 'desktop.css');
  assert.match(desktopCss, /html\[data-surface-transition="leaving"\]/);
  assert.match(desktopCss, /html\[data-surface-transition="entering"\]/);
  assert.match(desktopCss, /html\[data-surface-transition="revealing"\]/);
  assert.match(desktopCss, /html\[data-theme-veil="hiding"\]/);
  assert.match(desktopCss, /html\[data-theme-veil="switching"\]/);
  assert.match(desktopCss, /html\[data-theme-veil="revealing"\]/);
  // `.app` must stay un-transformed during surface transitions so native
  // `getBoundingClientRect()` measurements never drift and snap after reveal.
  for (const phase of ['leaving', 'entering', 'revealing']) {
    const rule = desktopCss.match(new RegExp(`html\\[data-surface-transition="${phase}"\\]\\s*\\.app\\s*\\{([^}]*)\\}`));
    assert.ok(rule, `${phase} .app rule must exist`);
    assert.doesNotMatch(rule[1], /\btransform\s*:/, `${phase} .app must not apply CSS transform`);
  }

  const workspace = read('native', 'windows', 'Jiran.Mica', 'Workspace.xaml.cs');
  const shell = read('native', 'windows', 'Jiran.Mica', 'Shell.cs');
  const manifest = read('native', 'windows', 'Jiran.Mica', 'app.manifest');
  const motion = read('native', 'windows', 'Jiran.Mica', 'Motion.cs');
  const content = read('native', 'windows', 'Jiran.Mica', 'Content.cs');
  const buildWinUI = read('scripts', 'build-winui.js');
  assert.match(manifest, /8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a/, 'WinUI manifest must declare Windows 10/11 compatibility');
  assert.match(workspace, /Root\.RequestedTheme/);
  assert.match(workspace, /Root\.ActualThemeChanged/);
  assert.match(workspace, /ColorValuesChanged/);
  assert.match(workspace, /UIColorType\.Background/);
  assert.match(workspace, /TitleBar\.PreferredTheme/);
  assert.match(workspace, /SetNotice/);
  assert.match(workspace, /ClientToScreen/);
  assert.match(workspace, /GetDpiForWindow/);
  assert.match(workspace, /ResizeClient/);
  assert.match(workspace, /SetTransition/);
  assert.match(workspace, /transitionAck/);
  assert.match(workspace, /pendingMaximize/);
  assert.match(shell, /TransitionCurtain/);
  assert.match(shell, /TransitionSpinner/);
  assert.match(buildWinUI, /Jiran\.png/);
  assert.match(motion, /StartHeight/);
  assert.match(motion, /CollapsibleSlot/);
  assert.match(content, /StageSlot/);
  assert.match(content, /new Thickness\(16, 4, 12, 4\)/, 'interactive WinUI list items must clear the left selection indicator');
  assert.match(content, /new Thickness\(0, 3, 0, 3\)/, 'non-interactive WinUI list items should align flush with card headers');
});

test('main process coordinates native theme sync, Liquid Glass refresh, and cross-window curtain handoff', () => {
  const main = read('src', 'electron', 'main.js');
  const preload = read('src', 'electron', 'preload.js');
  const boot = read('src', 'electron', 'renderer', 'boot.js');
  const sidebar = read('src', 'electron', 'renderer', 'themes', 'macos-liquid-glass', 'sidebar.js');
  const toolbar = read('src', 'electron', 'renderer', 'themes', 'macos-liquid-glass', 'toolbar.js');
  const fluent = read('src', 'shared-ui', 'core', 'fluent.js');

  assert.match(main, /nativeThemeStateKey/);
  assert.match(main, /scheduleMacosGlassAppearanceRefresh/);
  assert.doesNotMatch(main, /SURFACE_CURTAIN_MIN_HOLD_MS/);
  assert.match(boot, /getAnimations/);
  assert.match(main, /previousEffectiveSurface !== effectiveWindowSurface\(settings\)/);
  assert.match(main, /retiringWebContentsId/);
  assert.match(main, /nativeTheme\?\.on\?\.\('updated'/);
  assert.match(main, /if \(profile\.nativeToolbar\) \{[\s\S]*?refreshMacosGlass\(win\)/);
  assert.match(main, /ipcMain\.handle\('window:prepareSurfaceTransition'/);
  assert.match(main, /ipcMain\.on\('window:cancelSurfaceTransition'/);
  assert.match(main, /win\.winUI\.setTransition\('leaving'\)/);
  assert.match(main, /mainWindow\.winUI\.setTransition\('cancel'\)/);
  assert.match(main, /nextWin\.winUI\.setTransition\('reveal'\)/);
  assert.match(main, /captureWindowGeometry/);
  assert.match(main, /readNormalBounds/);
  assert.match(main, /mainWindow\.isMaximized\(\)/);
  assert.match(main, /win\.setContentBounds\(targetBounds\)/);
  assert.match(main, /options\.maximized === true/);
  assert.match(main, /resolvedTheme,/);
  assert.match(main, /surfaceTransition:\s*'1'/);
  assert.match(main, /window:surfaceReveal/);

  for (const api of ['prepareSurfaceTransition:', 'cancelSurfaceTransition:', 'onSurfaceReveal:']) {
    assert.ok(preload.includes(api), `preload should expose ${api}`);
  }
  assert.match(boot, /prepareSurfaceTransition/);
  assert.match(boot, /if \(controller\) \{[\s\S]*?await notify;/, 'hidden WinUI controller must not wait on hidden-window rAF during surface transition');
  assert.match(boot, /awaitThemeReady/);
  assert.match(boot, /runHostThemeTransition/);
  assert.match(boot, /onSurfaceReveal/);
  assert.match(boot, /postRenderSync\(\)/, 'awaitThemeReady must invoke theme layout sync after content renders');
  assert.match(sidebar, /data-surface-transition[\s\S]*data-theme-veil/, 'sidebar must observe surface and theme veil transitions');
  assert.match(sidebar, /surfacePhase === 'leaving' \|\| surfacePhase === 'entering' \|\| surfacePhase === 'revealing'/);
  assert.match(toolbar, /surfaceTransition === 'leaving'/, 'toolbar must never re-attach over the leaving curtain');
  assert.match(toolbar, /pendingPopupValues/, 'rapid native popup switches must not be dropped against stale field.value');
  assert.match(fluent, /surfaceTransitionPhase === 'entering' \|\| surfaceTransitionPhase === 'revealing'/, 'Fluent entrance animation must not stack on surface curtain reveal');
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
    awaitThemeReady: async () => { events.push(['hook:ready']); },
    runThemeTransition: async (opts) => { events.push(['hook:theme', opts.targetTheme]); return { animated: true, skipped: false }; },
    isThemeTransitioning: () => true
  });

  await transport.desktop.prepareSurfaceTransition({ hash: '#/settings', scrollTop: 120 });
  await transport.desktop.awaitThemeReady();
  const themeRes = await transport.desktop.runThemeTransition({ targetTheme: 'dark' });
  assert.deepEqual(themeRes, { animated: true, skipped: false });
  assert.equal(transport.desktop.isThemeTransitioning(), true);
  transport.desktop.cancelSurfaceTransition();

  assert.deepEqual(events, [
    ['hook:prepare', { hash: '#/settings', scrollTop: 120 }],
    ['hook:ready'],
    ['hook:theme', 'dark'],
    ['hook:cancel'],
    ['bridge:cancel']
  ]);
});
