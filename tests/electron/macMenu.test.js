'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { glassMenu, menuState } = require('../../src/electron/macMenu');
const { t, SUPPORTED_LOCALES } = require('../../src/shared-ui/core/i18n.js');
const { bindWorkspaceActions } = require('../../src/shared-ui/core/presentation.js');
const { dataMenuState, runDataCommand } = require('../../src/electron/renderer/themes/macos-liquid-glass/dataMenu.js');

function fixture(locale, state, overrides = {}) {
  const calls = [];
  const win = {
    isFocused: () => true, isDestroyed: () => false,
    webContents: { isDestroyed: () => false, send: (...args) => calls.push(args) }
  };
  const menu = glassMenu({
    chinese: locale.startsWith('zh'), menuState: menuState(state), getWindow: () => win,
    openView: view => calls.push(view), openExternal: url => calls.push(url),
    showHelp: (title, text) => calls.push([title, text]), ...overrides
  }, (key, params) => t(locale, key, params), 'https://example.com/repo');
  return { menu, calls };
}

test('localized Mac menu follows sidebar order, keeps native roles and hides developer commands', () => {
  for (const locale of SUPPORTED_LOCALES) {
    const { menu, calls } = fixture(locale, { view: 'overview' });
    const labels = menu.map(item => item.label);
    if (locale === 'zh-CN') assert.deepEqual(labels, ['计然', '文件', '编辑', '视图', '数据', '窗口', '帮助']);
    if (locale === 'en') assert.deepEqual(labels, ['Jiran', 'File', 'Edit', 'View', 'Data', 'Window', 'Help']);
    const items = menu.flatMap(item => [item, ...item.submenu]).filter(item => item.type !== 'separator');
    for (const item of items) {
      assert.ok(item.label);
      assert.doesNotMatch(item.label, /^(menu|nav|settings)\.|\{name\}/);
    }
    assert.equal(menu[5].role, 'window');
    assert.equal(menu[6].role, 'help');
    assert.ok(menu[2].submenu.some(item => item.role === 'pasteAndMatchStyle'));
    assert.ok(!items.some(item => ['reload', 'forceReload', 'toggleDevTools'].includes(item.role)));
    const shortcuts = items.map(item => item.accelerator).filter(Boolean);
    assert.equal(new Set(shortcuts).size, shortcuts.length);
    for (let i = 1; i <= 6; i++) items.find(item => item.accelerator === 'Cmd+' + i).click();
    assert.deepEqual(calls, ['overview', 'usage', 'trends', 'devices', 'accounts', 'settings']);
    menu[6].submenu[1].click();
    assert.ok(calls.pop().endsWith(locale.startsWith('zh') ? 'README.zh-CN.md' : 'README.md'));
    menu[6].submenu[2].click();
    assert.match(calls.pop()[1], /⌘6/);
  }
});

test('the Data menu checks choices, removes untrusted properties and rejects background actions', () => {
  assert.equal(menuState({ view: 'preferences' }), null);
  const { menu, calls } = fixture('en', {
    view: 'overview', refresh: true, periods: [null, { value: 'week', title: 'Week', checked: true, role: 'quit' }]
  });
  const [refresh, , range, devices, , csv] = menu[4].submenu;
  assert.equal(refresh.enabled, true);
  assert.equal(devices.enabled, false);
  assert.equal(csv.enabled, false);
  assert.equal(range.submenu.length, 1);
  assert.equal(range.submenu[0].checked, true);
  assert.equal(range.submenu[0].role, undefined);
  range.submenu[0].click(range.submenu[0]);
  assert.deepEqual(calls, [['window:dataCommand', 'overview', 'periods', 'week']]);
  const hidden = fixture('en', null, { getWindow: () => null });
  assert.equal(hidden.menu[4].submenu[0].enabled, false);
  hidden.menu[4].submenu[0].click();
  assert.deepEqual(hidden.calls, []);
});

test('page-specific scope and model CSV actions revalidate against the rendered controls', () => {
  const calls = [];
  bindWorkspaceActions(Object.fromEntries(['selectPeriod', 'selectDevice', 'setTrend', 'toggleRange', 'exportModels']
    .map(name => [name, (...args) => calls.push([name, ...args])])));
  const button = { hasAttribute: () => false, closest: () => null, getAttribute: () => 'Calendar' };
  const field = (...values) => ({
    value: values[0], querySelectorAll: () => values.map(value => ({ getAttribute: () => value, textContent: value }))
  });
  const root = {
    getElementById: id => id === 'deviceFilter' ? field('scope:all', 'scope:device:mac') : button,
    querySelector: selector => selector === '[data-export-models]' ? button : selector.includes('data-trends') ? field('7', '30', '90') : null
  };
  const controls = { periods: { items: [{ value: 'today', title: 'Today' }], selected: 'today' } };
  const usage = dataMenuState('usage', controls, root);
  const fingerprints = dataMenuState('usage', controls, {
    ...root, querySelector: selector => selector.includes('fingerprints') ? button : null
  });
  assert.deepEqual(fingerprints.periods, []);
  assert.deepEqual(fingerprints.devices, []);
  assert.equal(fingerprints.refresh, true);
  assert.equal(fingerprints.exportModels, false);
  const trends = dataMenuState('trends', controls, root);
  assert.equal(runDataCommand(usage, 'periods', '90'), false);
  assert.equal(runDataCommand(trends, 'periods', 'today'), false);
  assert.equal(runDataCommand(usage, 'devices', 'scope:device:gone'), false);
  assert.equal(runDataCommand(trends, 'exportModels'), false);
  assert.equal(runDataCommand(usage, 'periods', 'today'), false);
  runDataCommand(trends, 'periods', '90');
  runDataCommand(usage, 'periods', 'custom');
  runDataCommand(usage, 'devices', 'scope:device:mac');
  runDataCommand(usage, 'exportModels');
  assert.deepEqual(calls, [['setTrend', 'trendsRange', '90'], ['toggleRange'], ['selectDevice', 'scope:device:mac'], ['exportModels']]);
  button.disabled = true;
  assert.equal(dataMenuState('usage', controls, root).exportModels, false);
  assert.deepEqual(dataMenuState('limits', controls, root).periods, []);
});
