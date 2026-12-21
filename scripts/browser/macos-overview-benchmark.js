'use strict';
const { setTimeout: delay } = require('node:timers/promises');
const { execFileSync } = require('node:child_process');
const { app, ipcMain, nativeTheme } = require('electron');
const { refreshMacosGlass } = require('../../src/electron/macosGlassNative');
const path = require('node:path');
const assert = require('node:assert/strict');
const koffi = require('koffi');

module.exports = async function benchmark(win, mode, moves, waitFor, palette) {
  const read = expression => win.webContents.executeJavaScript(expression);
  const lib = path.join(app.getPath('userData'), 'probe.dylib');
  execFileSync('xcrun', ['clang', '-fobjc-arc', '-dynamiclib', '-framework', 'AppKit',
    path.join(__dirname, 'OverviewProbe.m'), '-o', lib]);
  const library = koffi.load(lib);
  const probe = library.func('double overviewProbe(uintptr_t view, double offset, int choice)');
  const glass = library.func('int overviewGlassProbe(uintptr_t view, int interactive)');
  const toggleDetails = library.func('void overviewToggleDetails(uintptr_t view, double gutter)');
  const tabEdge = library.func('double overviewTabEdgeOffset(uintptr_t view, int index, int bottom)');
  const dayTableFits = library.func('int overviewDayTableFits(uintptr_t view)');
  const color = library.func('int overviewRGB(uintptr_t view, int panel)');
  const editors = library.func('int workspaceEditorProbe(uintptr_t, int)');
  const workspace = library.func('int workspaceGlassProbe(uintptr_t, int, int, int, int, int, int, int)');
  const accessible = library.func('int overviewAccessibilityProbe(uintptr_t view)');
  const handle = win.getNativeWindowHandle().readBigUInt64LE();
  const native = mode === 'native';
  const mounted = "document.querySelector('.main').hasAttribute('data-native-overview')";
  const sample = (offset = -1, choice = -1) => probe(handle, offset, choice);
  const isInteractive = () => read(`document.documentElement.dataset.motion !== 'reduce' &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches`);
  async function checkPalette(selector) {
    // Compare the projected native values with actual computed fills, not
    // fixed OS colors. Include all three account states in both appearances.
    const fills = await read(`(() => {
      const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      return ['ok', 'warn', 'critical'].map(tone => {
        const bar = document.querySelector('${selector}.meter-' + tone + ' > span');
        context.fillStyle = getComputedStyle(bar).backgroundColor;
        context.fillRect(0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3);
      });
    })()`);
    const { ok, caution, critical } = palette();
    assert.deepEqual([ok, caution, critical].map(({ red, green, blue }) =>
      [red, green, blue].map(n => Math.round(n * 255))), fills, selector + ' matches SwiftUI meter colors');
    assert.equal(new Set(fills.map(rgb => rgb.join())).size, 3, 'distinct account states');
  }
  async function checkGlass() {
    // A motion change schedules the toolbar and the hosted document together.
    const expected = Number(await isInteractive());
    for (let attempt = 0; attempt < 20 && glass(handle, expected) !== 0; attempt++) {
      await delay(50);
    }
    assert.equal(glass(handle, expected), 0, 'period and summary tabs must share fitted, interactive Regular glass');
    assert.equal(accessible(handle), 1, 'one accessible reader with both summary selectors');
    for (const [i, kind] of ['canvas', 'panel'].entries()) {
      const rgb = color(handle, i);
      assert.ok(rgb >= 0);
      const css = await read(`(() => {
        const style = getComputedStyle(document.body);
        if (!style.getPropertyValue('--mac-native-${kind}')) return null;
        return getComputedStyle(document.querySelector('${i ? '.overview-workspace .panel' : '.main'}')).backgroundColor;
      })()`);
      assert.equal(css, `rgb(${rgb >> 16}, ${rgb >> 8 & 255}, ${rgb & 255})`, 'AppKit and renderer ' + kind);
    }
    return expected;
  }
  async function checkWorkspace(page, owners, { tabs = 0, buttons = 2, menus = 0, switches = 0, disabled = 0 }) {
    for (const slot of owners) {
      await waitFor(win, `document.querySelector('[data-native-owner="${slot}"]')?.inert`);
    }
    const large = await read("document.body.dataset.macosGen === '27'");
    const motion = Number(await isInteractive());
    const inspect = () => workspace(handle, motion, Number(large), tabs, buttons, menus, switches, disabled);
    for (let attempt = 0; attempt < 20 && inspect() !== 0; attempt++) await delay(50);
    assert.equal(inspect(), 0, page + ' must have exactly the expected visible AppKit controls');
    assert.ok(await read(`${JSON.stringify(owners)}.every(slot => {
      const node = document.querySelector('[data-native-owner="' + slot + '"]');
      return node?.inert && getComputedStyle(node).opacity === '0';
    })`), page + ' must not show a second renderer control');
  }
  const dir = process.env.JIRAN_GLASS_SCREENSHOTS;
  async function shot(name) {
    await delay(400);
    if (dir) require('node:fs').mkdirSync(dir, { recursive: true });
    if (dir) execFileSync('/usr/sbin/screencapture', ['-x', '-l', String(win.getMediaSourceId().split(':')[1]), dir + '/' + name + '.png']);
  }
  async function checkDisclosureHandoff() {
    const calendar = "document.querySelector('.overview-calendar .mac-chart-details')";
    const activity = "document.querySelector('.overview-activity .mac-chart-details')";
    const [wide, height] = win.getContentSize();
    const resize = async width => {
      win.setContentSize(width, height);
      await waitFor(win, 'innerWidth === ' + width + ' && ' + (width <= 860 ? '!' : '') + mounted);
    };
    const end = sample(sample(-2));
    const gutter = await read("parseFloat(getComputedStyle(document.querySelector('.main')).paddingLeft)");
    toggleDetails(handle, gutter);
    for (let i = 0; i < 40 && sample(-2) < end + 1000; i++) await delay(25);
    const expanded = sample(-2);
    assert.ok(expanded > end + 1000);
    const offset = sample(end + 800.5);
    await resize(860);
    assert.equal(sample(), -1, 'the compact reader owns scrolling');
    assert.ok(await read(calendar + '.open && !' + activity + '.open'));
    assert.ok(Math.abs(await read("document.querySelector('.main').scrollTop") - offset) < 1);
    await waitFor(win, "!!document.querySelector('.overview-calendar table[data-workspace-native]')");
    assert.equal(dayTableFits(handle), 1, 'all three columns fit in the compact reader');
    await resize(wide);
    await checkGlass();
    assert.ok(Math.abs(sample(-2) - expanded) < 1 && Math.abs(sample() - offset) < 1,
      'the native reader restores the open calendar before scrolling');
    assert.equal(editors(handle, 5), 0, 'the compact table left with its reader');
    await resize(800);
    await read(calendar + '.open = false; ' + activity + '.open = true');
    await resize(wide);
    await checkGlass();
    assert.ok(sample(-2) > end + 100 && sample(-2) < end + 1000, 'only the 14-day table is expanded');
    await resize(800);
    assert.ok(await read(activity + '.open && !' + calendar + '.open'));
    await read(activity + ".open = false; document.querySelector('.main').scrollTop = 0");
    await resize(wide);
    await checkGlass();
    assert.ok(Math.abs(sample(-2) - end) < 1 && sample() === 0, 'both tables close independently');
  }
  async function checkSummaryClipping(end, interactive, screenshot) {
    // The collapsed document ends before either selector reaches the header.
    const gutter = await read("parseFloat(getComputedStyle(document.querySelector('.main')).paddingLeft)");
    const top = [0, 1].map(i => tabEdge(handle, i, 0));
    const bottom = [0, 1].map(i => tabEdge(handle, i, 1));
    async function toggle(open) {
      toggleDetails(handle, gutter);
      // Check during SwiftUI's transition too. A centered document can
      // shift by half the table height and snap back at the end.
      for (let i = 0; i < 60; i++) {
        await delay(25);
        assert.ok(top.every((y, index) => Math.abs(tabEdge(handle, index, 0) - y) < 1),
          'the summary stays anchored throughout disclosure');
        if (i >= 15 && (open ? sample(-2) > end + 1000 : Math.abs(sample(-2) - end) < 1)) return;
      }
      assert.fail('the 90-day detail rows did not ' + (open ? 'expand' : 'collapse'));
    }
    await toggle(true);
    const above = Math.max(...top) + 36;
    assert.ok(Math.min(...bottom) > 0 && Math.min(...top) > end && above < sample(-2));
    assert.ok(Math.abs(sample(above) - above) < 1);
    await shot(screenshot);
    assert.equal(glass(handle, interactive), 0, 'neither summary selector paints or receives clicks over the toolbar');
    // Move the summary into the primary column and back while its details
    // are open. Wait for AppKit to finish laying out each document.
    const [originalWidth, height] = win.getContentSize();
    const expandedEnd = sample(-2);
    for (const width of [1060, originalWidth]) {
      win.setContentSize(width, height);
      await waitFor(win, 'innerWidth === ' + width + ' && ' + mounted);
      const settled = () => (Math.abs(sample(-2) - expandedEnd) < 1) === (width === originalWidth);
      for (let i = 0; i < 40 && !settled(); i++) await delay(25);
      assert.ok(settled(), 'the native document reflows with the window');
      assert.ok(sample(-2) > end + 1000, 'reflow must keep the calendar details open');
      assert.ok(Math.abs(sample() - above) < 1, 'reflow preserves the scroll offset');
      await checkGlass();
    }
    const steps = [...bottom, ...top].flatMap(y => [y - 8.5, y + 8.5]).sort((a, b) => a - b);
    for (const y of [0, ...steps, above, sample(-2), above, ...steps.reverse(), end]) {
      assert.ok(Math.abs(sample(y) - y) < 1);
      assert.equal(glass(handle, interactive), 0, 'summary glass follows the visible part of the document');
    }
    await toggle(false);
    assert.equal(glass(handle, interactive), 0, 'both summary selectors return with their labels');
  }
  const systemTheme = nativeTheme.themeSource;
  if (native) nativeTheme.themeSource = 'light';
  win.setContentSize(1360, 660);
  win.showInactive();
  await waitFor(win, "innerWidth === 1360 && !!document.querySelector('.overview-calendar .mac-chart-details')");
  if (native) await waitFor(win, mounted);
  await delay(400);
  const maxWeb = await read("document.querySelector('.main').scrollHeight-document.querySelector('.main').clientHeight");
  assert.equal(sample() >= 0, native);
  assert.ok((native ? sample(-2) : maxWeb) >= 400);
  await shot('shot');
  if (native) await checkPalette('.home-limit-bar');

  // The driver crosses the same IPC boundary for both tests. No test API is
  // exposed by the product preload. Measure callback pacing, not GPU FPS.
  const drive = (event, y) => {
    assert.equal(event.sender, win.webContents);
    event.returnValue = native ? sample(y) : y;
  };
  ipcMain.on('smoke:scroll', drive);
  const cpu = () => app.getAppMetrics().reduce((total, m) => total + m.cpu.cumulativeCPUUsage, 0);
  async function run(ms) {
    moves.length = 0;
    const start = performance.now();
    const used = cpu();
    const { intervals, distance } = await read(`new Promise(resolve => {
      const main = document.querySelector('.main');
      const intervals = [];
      let start, last, distance = 0;
      function tick(t) {
        if (last) intervals.push(t - last);
        last = t;
        start ??= t;
        const y = Math.round(400 * (1 - Math.abs(1 - ((t - start) % 2000) / 1000)));
        const actual = window.tokenMonitor.scrollSample(y);
        if (!${native}) main.scrollTop = actual;
        distance = Math.max(distance, ${native} ? actual : main.scrollTop);
        if (t - start < ${ms}) requestAnimationFrame(tick);
        else resolve({ intervals, distance });
      }
      requestAnimationFrame(tick);
    })`);
    const elapsed = performance.now() - start;
    const cpuPercent = (cpu() - used) * 100000 / elapsed;
    intervals.sort((a,b) => a - b);
    assert.ok(distance >= 375, 'the reading pane must actually scroll');
    if (native) assert.equal(moves.length, 0);
    else assert.ok(moves.length > 0, 'baseline must include AppKit position updates');
    console.log(JSON.stringify({ mode, elapsed, distance, cpuPercent, moves: moves.length,
      callbacks: intervals.length, p95: intervals[Math.floor(intervals.length * 0.95)],
      slow: intervals.filter(ms => ms > 25).length, worst: intervals.at(-1) }));
  }
  try {
    await run(2000);
    await run(8000);
    if (native) {
      const end = sample(sample(-2));
      await shot('bottom');
      const interactive = await checkGlass();
      await checkSummaryClipping(end, interactive, 'overview-details');
      for (const y of [end - 43.5, 0, end - 93, end]) {
        sample(y);
        assert.equal(glass(handle, interactive), 0, 'selectors move with their labels');
      }
      assert.ok(sample(-1, 1) >= 0);
      await waitFor(win, "document.querySelector('[data-selection=activeDaysWindow]')?.getAttribute('value') === 'year'");
      assert.ok(Math.abs(sample() - end) < 2, 'selection keeps the scroll position');
      assert.ok(sample(-1, 2) >= 0);
      await waitFor(win, "document.querySelector('[data-selection=heatmapMetric]')?.getAttribute('value') === 'tokens'");
      assert.ok(Math.abs(sample() - end) < 2, 'metric keeps the scroll position');
      await shot('tokens');
      await checkGlass();
      await read("document.querySelector('.main').inert = true");
      await waitFor(win, '!' + mounted);
      assert.equal(accessible(handle), 0, 'no accessible reader behind a dialog');
      await read("document.querySelector('.main').inert = false");
      await waitFor(win, mounted);
      assert.ok(Math.abs(sample() - end) < 2, 'modal dismissal restores the reading position');
      await checkGlass();
      nativeTheme.themeSource = 'dark';
      await read("document.documentElement.dataset.motion = 'reduce'");
      // The renderer can be behind a theme veil for more than one frame.
      refreshMacosGlass(win);
      await waitFor(win, "document.documentElement.dataset.theme === 'dark' && !document.documentElement.hasAttribute('data-theme-veil') && " + mounted);
      win.setContentSize(1320, 660);
      await waitFor(win, 'innerWidth === 1320 && ' + mounted);
      assert.ok(Math.abs(sample() - end) < 2, 'appearance keeps the scroll position');
      await shot('dark');
      await checkPalette('.home-limit-bar');
      await checkSummaryClipping(end, await checkGlass(), 'overview-details-dark');
      assert.equal(moves.length, 0, 'the native reader does not reposition overlays through the renderer');
      await checkDisclosureHandoff();
      await read("document.documentElement.dataset.motion = 'full'");
      await checkGlass();
      await read("document.querySelector('#nav-usage').click()");
      await waitFor(win, "!!document.querySelector('.usage-header-bar') && !" + mounted);
      assert.equal(sample(), -1, 'no native reader on Usage');
      assert.equal(accessible(handle), 0, 'no stale reader on Usage');
      win.setContentSize(1380, 840);
      await waitFor(win, 'innerWidth === 1380');
      win.webContents.send('smoke:action', 'usage', 'models');
      await checkWorkspace('Models', ['columns', 'usage', 'compare'], { tabs: 3, buttons: 4, switches: 1 });
      await shot('models');
      assert.equal(editors(handle, 1), 3, 'AppKit search and three model rows');
      await waitFor(win, "document.querySelectorAll('.model-data-row').length === 1");
      assert.equal(editors(handle, 2), 1, 'search narrowed the native table');
      await waitFor(win, "document.querySelectorAll('.model-data-row').length === 3");
      assert.equal(editors(handle, 6), 1);
      await waitFor(win, "document.querySelector('[data-model-sort=name-asc]').closest('th').ariaSort === 'ascending'");
      win.webContents.send('smoke:action', 'compare', true);
      await waitFor(win, "!!document.querySelector('input[data-compare-model]')");
      for (const action of [7, 8]) {
        assert.equal(editors(handle, action), 1, 'native compare checkbox');
        await waitFor(win, "document.querySelectorAll('input[data-compare-model]:checked').length === " + (action - 6));
      }
      await read("document.querySelector('[data-open-compare-drawer]').click()");
      await waitFor(win, "!!document.querySelector('.model-compare-table[data-workspace-native]')");
      await shot('compare');
      assert.equal(editors(handle, 9), 1, 'native comparison removal');
      await waitFor(win, "!document.querySelector('.model-compare-drawer')");
      win.webContents.send('smoke:action', 'compare', false);
      for (const tab of ['projects', 'sessions']) {
        win.webContents.send('smoke:action', 'usage', tab);
        await waitFor(win, "!!document.querySelector('[data-usage-search=" + tab + "][data-workspace-native]')");
        assert.equal(editors(handle, 4), 0, tab + ' uses NSSearchField');
      }
      await read("document.querySelector('#nav-trends').click()");
      await checkWorkspace('Trends', ['trenddevice', 'trendrange', 'trendmetric', 'trendstack'], { buttons: 3, menus: 4 });
      assert.equal(editors(handle, 4), 1, 'old search is gone');
      await read("document.querySelector('.trends-breakdown-table')?.scrollIntoView({block:'center',behavior:'instant'})");
      await shot('trends');
      assert.ok(editors(handle, 5) > 0);
      assert.equal(await read("document.querySelectorAll('.mac-chart-details [data-workspace-native]').length"), 0);
      await read("document.querySelector('.mac-chart-details > summary').click()");
      await waitFor(win, "!!document.querySelector('.mac-chart-details[open] table[data-workspace-native]')");
      await shot('details');
      await read("document.querySelector('.mac-chart-details > summary').click()");
      await waitFor(win, "!document.querySelector('.mac-chart-details [data-workspace-native]')");
      assert.equal(editors(handle, 5), 1, 'only the visible Trends breakdown remains');
      await read("document.querySelector('#nav-devices').click()");
      await checkWorkspace('Devices', ['periods'], { tabs: 1, buttons: 3 });
      await read("document.querySelector('#nav-limits').click()");
      await checkWorkspace('Limits', ['provider'], { menus: 1 });
      await checkPalette('.limit-window .meter');
      await read("document.querySelector('#nav-settings').click()");
      await checkWorkspace('Settings', ['theme', 'surface', 'motion'], { menus: 5 });
      await read("document.querySelector('[data-settings-nav=behaviour]').click()");
      await checkWorkspace('Behaviour', ['tray', 'channel'], { menus: 1, switches: 1 });
      for (const name of ['closeToTray', 'updateChannel']) {
        for (const disabled of [true, false]) {
          await read(`document.querySelector('[name=${name}]').disabled = ${disabled}`);
          await checkWorkspace(name, ['tray', 'channel'], { menus: 1, switches: 1, disabled: Number(disabled) });
        }
      }
      // Use the shared form handler with an isolated local monitor fixture.
      await read(`(() => {
        const sample = document.createElement('div');
        sample.dataset.evidenceModel = 'example';
        sample.innerHTML = '<button type="button" data-evidence-open="manual">Test</button><div data-evidence-editor></div>';
        document.querySelector('[data-desktop-group=behaviour]').append(sample);
        sample.querySelector('button').click();
      })()`);
      await waitFor(win, "!!document.querySelector('[data-model-evidence-form]')");
      await read("document.querySelector('[data-model-evidence-form]').scrollIntoView({block:'center',behavior:'instant'})");
      await shot('form');
      assert.equal(editors(handle, 3), 1, 'model verification uses a secure field');
      assert.equal(await read("document.querySelectorAll('[data-model-evidence-form] [data-workspace-native]').length"), 6);
      assert.equal(editors(handle, 10), 1);
      await waitFor(win, "document.querySelector('[data-evidence-key]').value === 'sample-input'");
      await read("document.querySelector('[data-model-evidence-form]').requestSubmit()");
      await waitFor(win, "document.activeElement?.name === 'baseUrl'");
      assert.ok(await read("document.querySelector('[name=baseUrl]').validity.valueMissing"));
      await read("document.querySelector('[data-evidence-cancel]').click()");
      await waitFor(win, "!document.querySelector('[data-model-evidence-form]')");
      await read("document.querySelector('[data-settings-nav=connection]').click()");
      await checkWorkspace('Connection', ['sync'], { tabs: 1 });
      win.webContents.send('smoke:action', 'sync', 'client');
      await waitFor(win, "!!document.querySelector('[data-hub-secret-input]')");
      await shot('connection');
      assert.equal(editors(handle, 3), 1, 'real secure field on connection form');
      assert.equal(editors(handle, 11), 1, 'edit simulated connection settings');
      await waitFor(win, "window.tokenMonitor.getSettings().then(settings => settings.hubUrl === 'https://example.invalid')");
      win.webContents.send('smoke:action', 'sync', 'local');
      await waitFor(win, "!document.querySelector('[data-hub-secret-input]')");
      assert.equal(editors(handle, 3), 0, 'password control retired on local mode');
      await read("document.querySelector('#nav-overview').click()");
      await waitFor(win, mounted);
      assert.equal(sample(), 0, 'fresh overview starts at the top');
      win.setContentSize(800, 660);
      await waitFor(win, 'innerWidth === 800 && !' + mounted);
      assert.equal(sample(), -1);
      assert.equal(accessible(handle), 0, 'compact layout exposes the renderer alone');
      assert.equal(await read("getComputedStyle(document.querySelector('.main')).visibility"), 'visible');
      await checkWorkspace('Compact period', ['periods'], { tabs: 1, buttons: 3 });
      await read("document.querySelector('.overview-days').scrollIntoView({block:'center', behavior:'instant'})");
      await checkWorkspace('Compact summary', ['activity', 'heatmap'], { tabs: 2 });
      win.setContentSize(520, 670);
      await waitFor(win, 'innerWidth === 520');
      await read("document.querySelector('.main').scrollTop = 0");
      await checkWorkspace('Narrow period menu', ['periods'], { buttons: 3, menus: 1 });
      console.log('PASS AppKit materials across all six pages and compact layouts');
    }
  } finally {
    nativeTheme.themeSource = systemTheme;
    ipcMain.removeListener('smoke:scroll', drive);
  }
};
