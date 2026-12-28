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
    const result = spawnSync(require('electron'), [__filename, temp], { stdio: 'inherit', timeout: process.env.JIRAN_OVERVIEW_TEST ? 150000 : 60000 });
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
// Offscreen fallback screenshots should not depend on an active display GPU.
// The separate AppKit test still exercises the normal window compositor.
const fallbackShots = process.env.JIRAN_GLASS_RENDERER_SMOKE === '1' && process.env.JIRAN_GLASS_SCREENSHOTS;
if (process.platform === 'darwin' && fallbackShots) {
  app.disableHardwareAcceleration();
}
console.log('Starting Electron smoke test', process.platform, process.arch);
app.dock?.hide();
app.on('window-all-closed', () => {});

async function waitFor(win, expression) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await win.webContents.executeJavaScript(expression)) return;
    await delay(80);
  }
  throw new Error('Timed out waiting for ' + expression);
}

async function checkSidebarMetrics(win) {
  for (const width of [861, 1470, 1180]) {
    win.setContentSize(width, 780);
    await waitFor(win, 'innerWidth === ' + width + " && !!document.querySelector('.mac-toolbar > .topbar')");
    const layout = await win.webContents.executeJavaScript(`(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const pane = rect('#navigationPane');
      const row = rect('#nav-overview');
      const icon = rect('#nav-overview .nav-ico');
      const active = document.querySelector('#primaryNav .nav-btn.active');
      const label = getComputedStyle(active.querySelector('.nav-label'));
      const otherLabel = getComputedStyle(document.querySelector('#primaryNav .nav-btn:not(.active) .nav-label'));
      const fill = () => getComputedStyle(active, '::before').backgroundColor;
      const selected = fill();
      const ink = getComputedStyle(active).color;
      const iconInk = getComputedStyle(active.querySelector('.nav-ico')).color;
      document.body.setAttribute('data-window-inactive', '');
      const inactive = fill();
      document.body.removeAttribute('data-window-inactive');
      return {
        columns: [pane.width, rect('.main').left, rect('.main').right],
        row: [row.left, pane.right - row.right, row.height, icon.left, icon.width, rect('#nav-overview .nav-label').left],
        labels: [label.fontSize, label.fontWeight, otherLabel.fontSize, otherLabel.fontWeight],
        gaps: [rect('#nav-usage').top - row.bottom, rect('#nav-devices').top - rect('#nav-trends').bottom],
        ink, iconInk, selected, inactive
      };
    })()`);
    assert.deepEqual(layout.columns, [232, 232, width]);
    assert.deepEqual(layout.row, [10, 10, 32, 17, 24, 46]);
    assert.deepEqual(layout.labels, ['12.75px', '600', '12.75px', '400']);
    assert.deepEqual(layout.gaps, [0, 13]);
    assert.equal(layout.ink, layout.iconInk);
    assert.notEqual(layout.ink, layout.selected);
    assert.notEqual(layout.selected, layout.inactive);
  }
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
    if (macosGen === '27') await checkSidebarMetrics(win);
    console.log('AppKit sidebar', macosGen, sidebarMode);
    for (const [transparency, contrast] of [['reduce', 'no-preference'], ['no-preference', 'more']]) {
      await policy(transparency, contrast);
      await waitFor(win, "!document.body.hasAttribute('data-native-glass-sidebar') && document.querySelector('#periodTabs').inert");
      assert.ok(!mac.macosGlassBackdropMode(win));
      assert.notEqual(await win.webContents.executeJavaScript(
        "getComputedStyle(document.querySelector('#navigationPane')).backgroundColor"), 'rgba(0, 0, 0, 0)');
      await checkSidebarToggle(win, { glass: false });
      await normal();
      await waitFor(win, attached);
      assert.ok(mac.macosGlassBackdropMode(win));
    }
    // Detaching restores the host's settings. A runner with reduced
    // transparency correctly removes the backdrop while keeping the button.
    await checkSidebarToggle(win, { glass: true });
    await checkSidebarPointer(win, inspector, macosGen);
    await waitFor(win, attached);
    assert.equal(mac.macosGlassBackdropMode(win), sidebarMode, 'the wide window restores its sidebar material');
  } finally {
    inspector.detach();
  }
}

function windowButtonProbe(win) {
  const lib = path.join(app.getPath('userData'), 'sidebar-probe.dylib');
  require('node:child_process').execFileSync('xcrun', ['clang', '-fobjc-arc', '-dynamiclib', '-framework', 'AppKit',
    path.join(__dirname, 'OverviewProbe.m'), '-o', lib]);
  const probe = require('koffi').load(lib).func('int sidebarWindowButtons(uintptr_t, _Out_ double *)');
  const handle = win.getNativeWindowHandle().readBigUInt64LE();
  return () => {
    const positions = new Float64Array(6);
    assert.equal(probe(handle, positions), 1, 'all three standard window buttons stay visible');
    return [...positions];
  };
}

async function checkSidebarPointer(win, inspector, macosGen) {
  const read = expression => win.webContents.executeJavaScript(expression);
  const attached = "document.querySelector('#menuToggle[data-native-owner=navigation]')?.inert";
  const buttons = macosGen === '27' ? windowButtonProbe(win) : null;
  // A scripted .click() doesn't give the link pointer focus.
  await inspector.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  async function click(id) {
    const point = await read(`(() => {
      const rect = document.getElementById('${id}').getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await inspector.sendCommand('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    }
  }
  async function toggleWide() {
    const before = buttons?.();
    for (const expanded of [false, true]) {
      win.webContents.send('smoke:action', 'navigation', true);
      // Sample across AppKit layout passes. Waiting just for the final
      // renderer state misses an inset reset followed by a delayed restore.
      if (buttons) {
        for (let i = 0; i < 16; i++) {
          await delay(4);
          assert.deepEqual(buttons(), before, 'toggling the sidebar moved the window buttons');
        }
      }
      await waitFor(win, attached + ` && document.getElementById('menuToggle').getAttribute('aria-expanded') === '${expanded}'`);
    }
  }
  await click('nav-trends');
  await waitFor(win, "!!document.querySelector('#nav-trends[aria-current=page]:focus:not(:focus-visible)')");
  await toggleWide();
  await click('nav-trends');
  await waitFor(win, "document.activeElement.id === 'nav-trends'");
  win.setContentSize(780, 700);
  await waitFor(win, attached + " && innerWidth === 780 && document.getElementById('navigationPane').inert");
  for (const target of ['navScrim', 'nav-overview']) {
    win.webContents.send('smoke:action', 'navigation', true);
    await waitFor(win, "document.querySelector('#navigationPane[aria-modal=true]') && document.activeElement.id === 'nav-trends'");
    await read("Promise.all(document.getElementById('navigationPane').getAnimations().map(a => a.finished.catch(() => {})))");
    await click(target);
    await waitFor(win, attached + " && document.getElementById('navigationPane').inert");
  }
  // Escape must still return keyboard focus to the trigger. Resizing back
  // to the wide layout transfers it to the selected link and restores glass.
  win.webContents.send('smoke:action', 'navigation', true);
  await waitFor(win, "document.activeElement.id === 'nav-overview'");
  for (const type of ['keyDown', 'keyUp']) {
    await inspector.sendCommand('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  }
  await waitFor(win, "document.querySelector('#menuToggle:focus-visible') && document.getElementById('refreshBtn').inert");
  win.setContentSize(1180, 780);
  await waitFor(win, attached + " && innerWidth === 1180 && document.querySelector('#nav-overview:focus-visible')");
  await toggleWide();
  await inspector.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: false });
}

async function checkSidebarToggle(win, { glass }) {
  const read = expression => win.webContents.executeJavaScript(expression);
  const ready = "document.querySelector('#menuToggle[data-native-owner=navigation]')?.inert";
  const geometry = () => read(`(() => {
    const toggle = document.getElementById('menuToggle');
    const rect = toggle.getBoundingClientRect();
    const title = document.getElementById('pageTitle').getBoundingClientRect();
    return [rect.x, rect.y, rect.width, rect.height, rect.right < title.left,
      toggle.getAttribute('aria-expanded'), toggle.getAttribute('aria-label'),
      document.querySelector('.main').clientWidth];
  })()`);
  await waitFor(win, ready);
  const initial = await geometry();
  assert.ok(initial[0] >= 90 && initial[2] >= 28 && initial[4]);
  assert.deepEqual(initial.slice(5, 7), ['true', 'Hide Sidebar']);
  for (let i = 0; i < (glass ? 3 : 1); i++) {
    await read("document.getElementById('chartTip').classList.remove('hidden')");
    win.webContents.send('smoke:action', 'navigation', true);
    await waitFor(win, ready + " && !document.querySelector('#navigationPane').offsetWidth && !document.body.hasAttribute('data-native-glass-sidebar')");
    const collapsed = await geometry();
    assert.ok(await read("document.getElementById('chartTip').classList.contains('hidden')"));
    assert.deepEqual(collapsed.slice(0, 5), initial.slice(0, 5));
    assert.deepEqual(collapsed.slice(5, 7), ['false', 'Show Sidebar']);
    assert.ok(collapsed[7] > initial[7]);
    assert.ok(await read("!document.querySelector('.main').inert && document.querySelector('#periodTabs').inert"));
    if (i === 0) {
      win.setContentSize(780, 700);
      await waitFor(win, "innerWidth === 780 && document.querySelector('.main > .topbar') && document.querySelector('#navigationPane').inert");
      win.webContents.send('smoke:action', 'sidebarCommand', true);
      await waitFor(win, "document.querySelector('.main').inert && document.getElementById('navigationPane').hasAttribute('aria-modal')");
      // Reverse a dismissal while the compact drawer's scrim can still be
      // visible. The menu command must work even as native slots are hidden.
      await read("Promise.all(document.querySelector('#navScrim').getAnimations().map(a => a.finished.catch(() => {})))");
      win.webContents.send('smoke:action', 'sidebarCommand', false);
      await waitFor(win, "!document.querySelector('.main').inert && document.querySelector('#navigationPane').inert");
      win.webContents.send('smoke:action', 'sidebarCommand', true);
      await waitFor(win, "document.querySelector('.main').inert && document.getElementById('navigationPane').hasAttribute('aria-modal')");
      win.webContents.send('smoke:action', 'sidebarCommand', false);
      await waitFor(win, "!document.querySelector('.main').inert && document.querySelector('#navigationPane').inert");
      win.setContentSize(1180, 780);
      await waitFor(win, ready + " && innerWidth === 1180 && document.querySelector('.mac-toolbar > .topbar') && !document.querySelector('#navigationPane').offsetWidth");
    }
    if (i === 1) {
      await read(`window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, metaKey: true, code: 'KeyS', cancelable: true }))`);
    } else if (i === 2) {
      win.webContents.send('smoke:action', 'sidebarCommand', true);
      win.webContents.send('smoke:action', 'sidebarCommand', true);
    } else win.webContents.send('smoke:action', 'navigation', true);
    await waitFor(win, ready + " && document.querySelector('#navigationPane').offsetWidth > 0"
      + " && document.body.hasAttribute('data-native-glass-sidebar') === " + glass);
    assert.equal(Boolean(mac.macosGlassBackdropMode(win)), glass);
    assert.deepEqual(await geometry(), initial);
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

async function checkOverviewSegments(win, read, width, moves) {
  // The native host's identity includes the measured slot size. Even
  // fractional changes can round to a different point at another zoom.
  const frames = () => read(`['activeDaysWindow', 'heatmapMetric'].map(name => {
    const group = document.querySelector('[name=' + name + ']');
    const { x, y, width, height } = group.getBoundingClientRect();
    return [group.dataset.nativeOwner, group.inert, x, y, width, height];
  })`);
  const initial = await frames();
  const anchor = await read(`(() => {
    const plot = document.querySelector('.overview-activity .chart-svg');
    plot.dataset.smokeRetained = 'yes';
    return document.querySelector('.main').scrollTop;
  })()`);
  // Use the same two AppKit controls as the user drags down and back.
  // Keep both slots visible and verify the last move reached the native
  // bridge, including when the scroll settles on its original position.
  moves.length = 0;
  const stable = await read(`(async () => {
    const main = document.querySelector('.main');
    const start = main.scrollTop;
    const groups = ['activeDaysWindow', 'heatmapMetric'].map(name => document.querySelector('[name=' + name + ']'));
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    for (const offset of [4, 9.5, 15, 12, 6.5, 2, 0]) {
      main.scrollTop = start - offset;
      await frame();
      if (!groups.every(group => group.isConnected && group.inert)) return false;
    }
    await frame();
    return true;
  })()`);
  assert.ok(stable, 'scrolling must not drop a visible AppKit owner');
  for (let attempt = 0; attempt < 40; attempt++) {
    if (moves.length >= 2 && initial.every(([slot, , , y]) => moves.at(-1)[slot]?.y === y)) break;
    await delay(25);
  }
  assert.ok(moves.length >= 2, 'both scroll directions reached AppKit at ' + width);
  for (const [slot, , , y] of initial) {
    assert.equal(moves.at(-1)[slot]?.y, y, slot + ' returned to its anchor');
    assert.ok(moves.some(move => move[slot]?.y > y), slot + ' followed the reading pane');
  }
  assert.deepEqual(await frames(), initial);
  for (const [slot, value] of [['activity', 'year'], ['heatmap', 'tokens'], ['heatmap', 'cost'],
    ['activity', 'all'], ['heatmap', 'tokens'], ['heatmap', 'cost']]) {
    win.webContents.send('smoke:action', slot, value);
    await waitFor(win, `document.querySelector('[data-native-owner=${slot}]')?.value === '${value}'`);
    assert.deepEqual(await frames(), initial, slot + ' must keep its AppKit frame at ' + width);
    if (slot === 'heatmap') {
      assert.ok(await read(`!!document.querySelector('.chart-svg-heat .heat-${value}')`));
    }
  }
  assert.ok(await read("!!document.querySelector('.overview-activity [data-smoke-retained]')"));
  assert.equal(await read("document.querySelector('.main').scrollTop"), anchor);
}

async function checkGlassLayout(win, moves) {
  const read = expression => win.webContents.executeJavaScript(expression);
  // A short window used to remove entire destinations from Overview.
  for (const [width, height] of [[1180, 620], [520, 670]]) {
    win.setContentSize(width, height);
    await waitFor(win, 'innerWidth === ' + width + ' && innerHeight === ' + height);
    // A new viewport size can be visible to script before resize is dispatched.
    // Wait for the title to move before scrolling or sampling native frames.
    await waitFor(win, width > 860 ? "!!document.querySelector('.mac-toolbar > .topbar')"
      : "!!document.querySelector('.main > .topbar')");
    await waitFor(win, "!!document.querySelector('.chart-svg-heat')");
    const sections = await read(`[...document.querySelectorAll('.overview-workspace .panel, .overview-workspace + .panel')]
      .filter(panel => panel.offsetHeight && panel.offsetWidth).length`);
    assert.equal(sections, 6, 'all Overview sections remain reachable at ' + width);
    assert.ok(await read(`(() => {
      const groups = [...document.querySelectorAll('.overview-workspace .mac-chart-details')];
      return groups.length === 2 && groups.every(group => {
        const trigger = group.querySelector('summary');
        trigger.click();
        const table = group.querySelector('table');
        const valid = group.open && trigger.offsetHeight >= 20 && trigger.ariaLabel &&
          table.rows.length === 15 && table.offsetWidth <= group.clientWidth + 1;
        trigger.click();
        return valid && !group.open;
      });
    })()`), 'daily chart readings fit the pane and keep the same number of observations');
    assert.equal(await read("!!document.querySelector('.overview-alert.is-critical[data-jump-view=limits]').offsetWidth"),
      width === 520, 'surface urgent quota above the chart only in a single column');
    assert.match(await read("document.querySelector('.home-limit-sub').textContent"), /\d/, 'show the weekly reset');
    assert.equal(await read("document.querySelectorAll('.overview-primary .chart-svg-heat').length"), 1);
    assert.ok(await read(`(() => {
      const workspace = document.querySelector('.overview-workspace');
      const rail = workspace.querySelector('.overview-health');
      const chart = workspace.querySelector('.overview-activity .panel');
      const lists = workspace.querySelector('.overview-breakdowns');
      const gap = () => lists.getBoundingClientRect().top - chart.getBoundingClientRect().bottom;
      const expected = parseFloat(getComputedStyle(lists.parentElement).rowGap);
      const before = gap();
      rail.style.minHeight = '1600px';
      const after = gap();
      rail.style.removeProperty('min-height');
      return Math.abs(before - expected) < 1 && before === after
        && workspace.scrollWidth <= workspace.clientWidth;
    })()`), 'quota height cannot push the rankings away from the chart at ' + width);
    await read("document.querySelector('.overview-days').scrollIntoView({ block: 'center', behavior: 'instant' })");
    await waitFor(win, "document.querySelector('[name=activeDaysWindow]').inert && document.querySelector('[name=heatmapMetric]').inert");
    assert.ok(await read(`['.overview-days', '.overview-calendar .toolbar-row'].every(selector => {
      const row = document.querySelector(selector);
      const label = row.firstElementChild.getBoundingClientRect();
      const group = row.querySelector('fluent-radio-group').getBoundingClientRect();
      return label.right <= group.left || label.bottom <= group.top;
    })`), 'each period or metric stays with its own label');
    await checkOverviewSegments(win, read, width, moves);
    await read("document.querySelector('.main').scrollTop = 0");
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
        scrollbar: [getComputedStyle(main).scrollbarWidth, getComputedStyle(main).scrollbarColor],
        blurred: [...main.querySelectorAll('.panel, .trends-toolbar, .usage-metric-strip, .drawer-actions')]
          .filter(el => el.offsetWidth && getComputedStyle(el).backdropFilter !== 'none').map(el => el.className),
        overflow: main.scrollWidth - main.clientWidth,
        columns: [...row.children].filter(el => el.offsetTop === row.firstElementChild.offsetTop).length,
        stale: document.body.matches('[data-native-glass-compare], [data-native-glass-columns]')
      };
    })()`);
    assert.deepEqual(layout.scrollbar, ['auto', 'auto'], page);
    assert.deepEqual(layout.blurred, [], page);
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

// Fingerprints has no usage metrics, but its tab strip must stay under the
// pointer when the device and date controls disappear and return.
async function checkUsageTabPosition(win, select) {
  const read = expression => win.webContents.executeJavaScript(expression);
  const viewport = await read('innerWidth');
  const frame = () => read(`(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const { x, y, width, height } = document.querySelector('.usage-header-bar .page-tabs').getBoundingClientRect();
    const fields = document.querySelector('.scope-fields');
    const note = document.querySelector('.fingerprint-scope');
    return {
      rect: { x, y, width, height },
      inactive: fields.inert && getComputedStyle(fields).visibility === 'hidden',
      explained: note.offsetHeight > 0 && !!note.textContent.trim(),
      attached: !!fields.querySelector('[data-native-owner]')
    };
  })()`);
  let initial;
  for (const tab of ['sessions', 'fingerprints', 'sessions', 'tools', 'models', 'projects', 'fingerprints']) {
    if (select) await select(tab);
    else await read(`document.getElementById('usage-tab-${tab}').click()`);
    await waitFor(win, `!!document.querySelector('#usage-tab-${tab}[aria-selected="true"]')`);
    const { rect, inactive, explained, attached } = await frame();
    assert.ok(rect.width > 0 && rect.height > 0);
    initial ??= rect;
    assert.deepEqual(rect, initial, 'Usage tabs moved on ' + tab + ' at width ' + viewport);
    assert.equal(inactive, tab === 'fingerprints');
    assert.equal(explained, tab === 'fingerprints');
    if (select) assert.equal(attached, tab !== 'fingerprints');
  }
  console.log('PASS Usage tab position', viewport, initial);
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
    if (process.platform === 'darwin') {
      await read("window.location.hash = '#/settings?section=model-fingerprints'");
      await waitFor(win, "!!document.querySelector('#usage-tab-fingerprints.active') && !!document.querySelector('.member-workspace')");
      await read("document.querySelector('[data-fp-source=api]').click()");
      await waitFor(win, "!!document.querySelector('[data-fp-unavailable]')");
      await read("document.querySelector('[data-fp-source=membership]').click()");
      await waitFor(win, "!!document.querySelector('.member-workspace')");
      assert.equal(await read("document.querySelector('#usage-tab-fingerprints').textContent.trim()"), 'Model Fingerprints');
      assert.equal(await read("!!document.querySelector('[data-settings-section=model-fingerprints], [data-fp-action]')"), false);
      await checkUsageTabPosition(win);
      await waitFor(win, "location.hash === '#/usage?tab=fingerprints'");
      await waitFor(win, `!!document.querySelector('[data-fp-source="membership"][aria-pressed="true"]')`);
      await waitFor(win, "!!document.querySelector('.member-workspace')");
      console.log('PASS Classic Mac fingerprint navigation and legacy link');
    }
  } finally {
    win.destroy();
    ipcMain.removeHandler('smoke:info');
  }
}

async function checkComposingSearch(win, kind) {
  const read = expression => win.webContents.executeJavaScript(expression);
  const id = kind === 'session' ? 'sessionsSearch' : 'modelSearch';
  await read(`(() => {
    const field = document.getElementById('${id}');
    field.focus();
    field.addEventListener('blur', () => { field.lostSearchFocus = true; }, { once: true });
    field.lostSearchFocus = false;
    field.value = 'a';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    field.value = 'ajiran';
    field.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
  })()`);
  // Outlast both search debounces. A stale render would replace the marked
  // string with "a" and prevent compositionend reaching the active field.
  await delay(380);
  assert.equal(await read("document.activeElement.value"), 'ajiran');
  await read(`(() => {
    const field = document.activeElement;
    field.value = 'a计然';
    field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '计然' }));
  })()`);
  await waitFor(win, `!document.querySelector('[data-select-${kind}]')`);
  assert.equal(await read("document.activeElement.value"), 'a计然');
  assert.equal(await read("document.activeElement.lostSearchFocus"), false, 'retain IME focus across a search commit');
  await read(`(() => {
    const field = document.activeElement;
    field.value = '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor(win, `!!document.querySelector('[data-select-${kind}]')`);
}

async function checkGlassDetails(win) {
  const read = expression => win.webContents.executeJavaScript(expression);
  const action = (slot, value) => win.webContents.send('smoke:action', slot, value);
  for (const query of ['missing', '']) {
    await read(`(() => {
      const search = document.querySelector('#modelSearch');
      search.value = ${JSON.stringify(query)};
      search.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await waitFor(win, `!!document.querySelector('fluent-radio-group[name=modelColumns][data-native-owner=columns]${query ? '[disabled]' : ':not([disabled])'}')`);
  }
  for (const kind of ['model', 'session']) {
    if (kind === 'session') action('usage', 'sessions');
    await waitFor(win, `!!document.querySelector('[data-select-${kind}]')`);
    await checkComposingSearch(win, kind);
    if (kind === 'session') {
      await read("document.querySelector('[data-select-session]').closest('details').querySelector('summary').click()");
      await waitFor(win, "!!document.querySelector('details[open] [data-select-session]')");
    }
    await read(`document.querySelector('[data-select-${kind}]').click()`);
    const back = `.usage-header-bar [data-native-owner=${kind}back]`;
    await waitFor(win, `!!document.querySelector('${back}')`);
    assert.equal(await read("document.activeElement.id"), 'usage-detail-title');
    assert.equal(await read("document.querySelectorAll('.model-detail-back').length"), 1);
    assert.equal(await read("!!document.querySelector('.usage-tabpanel > .usage-metric-strip')"), false);
    await read("document.querySelector('.main').scrollTop = 500");
    await delay(60);
    assert.ok(await read(`document.querySelector('${back}')?.getBoundingClientRect().top >= 0`));
    if (kind === 'model') {
      action('modelback');
    } else {
      action('modelback');
      await delay(60);
      assert.ok(await read(`!!document.querySelector('${back}')`));
      await read("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '[', metaKey: true, bubbles: true, cancelable: true }))");
    }
    await waitFor(win, `document.activeElement.matches('[data-select-${kind}]')`);
    assert.equal(await read("!!document.querySelector('.model-detail-back')"), false);
  }
  action('usage', 'models');
  await waitFor(win, "document.body.matches('[data-native-glass-compare][data-native-glass-columns]')");
}

async function checkGlassLists(win) {
  const read = expression => win.webContents.executeJavaScript(expression);
  for (const [page, selector] of [['usage', '.tools-layout'], ['devices', '.devices-layout']]) {
    await read("document.querySelector('#nav-" + page + "').click()");
    await waitFor(win, "!!document.querySelector('" + selector + " > [data-mac-pin-list]')");
    if (page === 'devices') {
      assert.ok(await read(`(() => {
        const row = document.querySelector('.device-row-select');
        return row.querySelector('.device-row-usage').offsetWidth > 0
          && row.querySelector('.device-row-description .device-row-last-seen').offsetWidth > 0
          && row.scrollWidth <= row.clientWidth;
      })()`));
    }
    const amount = page === 'usage' ? '.tool-select-row .row-cost' : '.mac-tool-amount small';
    assert.equal(await read("document.querySelector('" + amount + "').textContent"), '—');
    await read(`document.querySelector('${selector} > :last-child').style.minHeight = '1600px';
      document.querySelector('.main').scrollTop = 500`);
    assert.ok(await read(`(() => {
      const panel = document.querySelector('${selector} > :first-child');
      const top = document.querySelector('.usage-header-bar')?.getBoundingClientRect().bottom
        ?? document.querySelector('.main').getBoundingClientRect().top;
      return getComputedStyle(panel).position === 'sticky' && panel.getBoundingClientRect().top >= top;
    })()`), page + ' picker stays clear of the header');
    await read("document.querySelector('" + selector + " > :first-child').style.minHeight = '1200px'");
    await waitFor(win, "!document.querySelector('[data-mac-pin-list]')");
    if (page === 'usage') {
      for (const tab of ['sessions', 'projects']) {
        win.webContents.send('smoke:action', 'usage', tab);
        await waitFor(win, "!!document.querySelector('[data-usage-list-sort=" + tab + "][data-native-owner=usagesort]')");
        await read("document.querySelector('.view-toolbar').nextElementSibling.style.minHeight = '1600px'; document.querySelector('.main').scrollTop = 500");
        await waitFor(win, "Math.abs(document.querySelector('.view-toolbar').getBoundingClientRect().top - document.querySelector('.usage-header-bar').getBoundingClientRect().bottom) <= 1");
        assert.ok(await read("document.querySelector('[data-usage-list-sort]').inert"));
      }
      win.webContents.send('smoke:action', 'usage', 'tools');
      await waitFor(win, "!!document.querySelector('.tools-layout') && !document.body.hasAttribute('data-native-glass-usagesort')");
    }
  }
  await read("document.querySelector('#nav-limits').click()");
  await waitFor(win, "!!document.querySelector('[data-native-owner=provider]')");
  assert.ok(await read(`(() => {
    const meter = document.querySelector('.limit-windows > .limit-window:only-child');
    return meter.offsetWidth === meter.parentElement.clientWidth;
  })()`));
  await read("document.querySelector('.provider-limit-groups').style.minHeight = '1800px'; document.querySelector('.main').scrollTop = 600");
  await waitFor(win, "document.querySelector('.view-toolbar').getBoundingClientRect().top === document.querySelector('.main').getBoundingClientRect().top");
  assert.ok(await read("document.querySelector('[data-limit-provider]').inert"));
  await read("document.querySelector('#nav-overview').click()");
  await waitFor(win, "!!document.querySelector('.overview-days') && !document.body.hasAttribute('data-native-glass-provider')");
  await read("document.querySelector('.overview-days').scrollIntoView({ block: 'center', behavior: 'instant' })");
  await waitFor(win, "!!document.querySelector('[data-native-owner=activity]')");
  await read("document.querySelector('.main').scrollTop = 0");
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
  // The renderer-only fixture needs fresh frames even on a locked CI desktop.
  // The separate AppKit run still uses the real window and native controls.
  const dir = process.env.JIRAN_GLASS_SCREENSHOTS;
  console.log('Preparing renderer fallback window');
  const win = new BrowserWindow({
    width: 1180, height: 780, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'theme-smoke-preload.js'), backgroundThrottling: false,
      offscreen: Boolean(dir)
    }
  });
  const errors = [];
  win.webContents.on('render-process-gone', (_, details) => {
    console.error('Fallback renderer exited', details.reason, details.exitCode);
  });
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
    if (!dir) return;
    console.log('Capturing Liquid Glass fallback', name);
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
    console.log('Loaded renderer fallback document');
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
    await checkUsageTabPosition(win);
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
  const fingerprints = process.env.JIRAN_FINGERPRINT_TEST === '1';
  if (!process.env.JIRAN_OVERVIEW_TEST && !fingerprints) await checkClassicDevices();
  if (process.platform === 'win32' && process.env.WINUI_SMOKE_ONLY === '1') return checkWinUI();
  const benchmark = process.env.JIRAN_OVERVIEW_TEST;
  const platform = process.platform;
  const osRelease = benchmark && process.env.JIRAN_OVERVIEW_GEN === '26' ? '25.6.0' : os.release();
  const macosGen = macosLiquidGlassGeneration({ platform, osRelease });
  const liquidSupported = platform === 'darwin' && mac.macosLiquidGlassSupported();
  if (fingerprints) assert.ok(liquidSupported && !benchmark, 'Run the fingerprint test on a Mac with native glass');
  if (macosGen) assert.ok(liquidSupported, 'AppKit glass support');
  if (platform === 'win32') {
    if (Number(osRelease.split('.')[2]) >= 22621) await checkWinUI();
  }
  const appearance = windowAppearance({ platform, osRelease, liquidSupported });
  for (const id of appearance.options) {
    const profile = appearance.profile(id);
    if (profile.nativeWorkspace || ((benchmark || fingerprints) && !profile.nativeToolbar)) continue;
    const win = new BrowserWindow({
      width: 1180, height: 780, show: false,
      ...(profile.design === 'macos' ? { transparent: true, titleBarStyle: 'hiddenInset', visualEffectState: 'followWindow' } : {}),
      ...(profile.backgroundMaterial ? { backgroundMaterial: profile.backgroundMaterial } : {}),
      webPreferences: {
        preload: path.join(__dirname, 'theme-smoke-preload.js'), backgroundThrottling: false,
        additionalArguments: profile.nativeToolbar ? ['--glass-workspace-sample',
          ...(fingerprints ? ['--fingerprint-sample'] : []),
          ...(benchmark ? ['--overview-sample', '--device-workspace-sample'] : [])] : []
      }
    });
    let toolbarState, sidebarState, menuState;
    if (profile.nativeToolbar) {
      require('../../src/electron/macosWindowChrome').applyMacosNativeWindowButtons(win, { surface: id, osRelease });
    }
    const onMenu = (event, state) => {
      assert.equal(event.sender, win.webContents);
      menuState = state;
    };
    ipcMain.on('smoke:dataMenu', onMenu);
    const overview = require('../../src/electron/macosOverview');
    const workspaceControls = require('../../src/electron/macosWorkspaceControls');
    const sample = fingerprints && require('./macos-fingerprints-smoke')(win, waitFor, checkUsageTabPosition);
    if (sample) ipcMain.handle('smoke:fingerprints', sample.request);
    const onControls = (event, request) => {
      if (sample) sample.observe(request);
      event.returnValue = (benchmark === 'native' || fingerprints) && workspaceControls.syncWorkspaceControls(win, request, 1,
        (...args) => win.webContents.send('smoke:control', ...args));
    };
    if (benchmark || fingerprints) ipcMain.on('smoke:controls', onControls);
    let overviewColors;
    const onOverview = (event, request) => {
      check(event);
      if (request?.model) overviewColors = request.model.colors;
      if (sample) sample.observeReader(request);
      event.returnValue = (benchmark === 'native' || fingerprints) && overview.syncMacosOverview(win, request, 1,
        (id, index) => win.webContents.send('smoke:overviewAction', id, index));
    };
    if (benchmark || fingerprints) ipcMain.on('smoke:overview', onOverview);
    const moves = [];
    const check = event => assert.equal(event.sender, win.webContents);
    ipcMain.handle('smoke:info', event => {
      check(event);
      const systemAppearance = profile.nativeToolbar ? { active: true, macColors: mac.loadMacosGlassApi()?.readColors() } : undefined;
      return { platform, macosGen, effectiveWindowSurface: id, windowSurfaces: appearance.options,
        windowSurfaceLabels: appearance.labels, systemAppearance };
    });
    ipcMain.handle('smoke:sidebar', (event, sidebar) => {
      check(event);
      assert.ok(profile.nativeToolbar);
      sidebarState = sidebar;
      if (!sidebar) {
        if (!mac.hideMacosSplitSidebar(win)) mac.clearMacosGlass(win, { keepToolbar: true });
        return false;
      }
      return { sidebar: mac.applyMacosGlass(win, id, { sidebar, generation: macosGen, zoomFactor: 1 }) };
    });
    const handleToolbar = (event, layouts) => {
      check(event);
      assert.ok(profile.nativeToolbar);
      const attached = mac.syncMacosToolbar(win, layouts, () => {}, () => {});
      if (layouts.positions) {
        if (attached === true) moves.push(layouts.positions);
        return attached;
      }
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
      if (liquidSupported) {
        const width = await win.webContents.executeJavaScript("getComputedStyle(document.querySelector('.main')).scrollbarWidth");
        assert.equal(width, profile.nativeToolbar ? 'auto' : 'thin', id);
      }
      if (profile.nativeToolbar) {
        await waitFor(win, "document.querySelector('#periodTabs').inert");
        if (sample) {
          await sample.run();
          continue;
        }
        if (benchmark) {
          const inset = await win.webContents.executeJavaScript("document.querySelector('#navigationPane').getBoundingClientRect().x");
          assert.equal(inset, macosGen === '26' ? 8 : 0);
          await require('./macos-overview-benchmark')(win, benchmark, moves, waitFor, () => overviewColors);
          continue;
        }
        await checkGlassSidebar(win, macosGen);
        if (macosGen === '27') assert.equal(sidebarState.width, 232, 'native sidebar receives the full column');
        await checkGlassSyncDisclosure(win);
        await checkGlassNavigationFocus(win);
        await checkGlassLayout(win, moves);
        await checkGlassLists(win);
        assert.equal(menuState.view, 'overview');
        assert.ok(menuState.periods.some(option => option.value === 'month'));
        win.webContents.send('smoke:dataCommand', 'overview', 'periods', 'allTime');
        await waitFor(win, "document.querySelector('#periodTabs').value === 'allTime'");
        win.webContents.send('smoke:action', 'periods', 'month');
        await waitFor(win, "document.querySelector('#periodTabs').value === 'month'");
        await win.webContents.executeJavaScript("document.querySelector('#nav-usage').click()");
        await waitFor(win, "document.querySelector('.usage-header-bar .page-tabs')?.inert");
        win.webContents.send('smoke:action', 'usage', 'models');
        await waitFor(win, "!!document.querySelector('#modelSearch')");
        const read = expression => win.webContents.executeJavaScript(expression);
        await waitFor(win, "document.body.matches('[data-native-glass-compare][data-native-glass-columns]')");
        assert.deepEqual(await read(`(() => {
          const group = document.querySelector('fluent-radio-group[name="modelColumns"]');
          return [group.inert, getComputedStyle(group).opacity, getComputedStyle(group).boxShadow,
            getComputedStyle(group.querySelector('.selected'), '::before').content];
        })()`), [true, '0', 'none', 'none']);
        assert.equal(menuState.view, 'usage');
        assert.equal(menuState.exportModels, true);
        await checkGlassDetails(win);
        for (const tab of ['tools', 'models', 'tools']) win.webContents.send('smoke:action', 'usage', tab);
        await waitFor(win, "!!document.querySelector('.tools-layout') && !document.querySelector('#modelSearch')");
        assert.equal(await read("document.body.matches('[data-native-glass-compare], [data-native-glass-columns]')"), false);
        await win.webContents.executeJavaScript("document.querySelector('#nav-settings').click()");
        await waitFor(win, "document.querySelector('[data-native-owner=theme]') !== null");
        assert.equal(menuState.view, 'settings');
        assert.deepEqual(menuState.periods, []);
        assert.equal(menuState.exportModels, false);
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
        workspaceControls.clearWorkspaceControls(win);
        overview.clearMacosOverview(win);
        mac.clearMacosGlass(win);
      }
      if (sample) ipcMain.removeHandler('smoke:fingerprints');
      if (benchmark || fingerprints) ipcMain.removeListener('smoke:controls', onControls);
      if (benchmark || fingerprints) ipcMain.removeListener('smoke:overview', onOverview);
      win.destroy();
      ipcMain.removeListener('smoke:dataMenu', onMenu);
      ipcMain.removeListener('smoke:toolbarSync', handleToolbarSync);
      for (const name of ['info', 'sidebar', 'toolbar']) ipcMain.removeHandler('smoke:' + name);
    }
  }
}

app.whenReady().then(() => {
  console.log('Electron ready');
  return run();
}).then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
});
