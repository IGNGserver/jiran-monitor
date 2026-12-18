'use strict';

// Application menu.
//
// A normal desktop application is expected to have a menu bar: on macOS the
// first menu carries About/Services/Hide/Quit, and every platform expects
// standard Edit and View roles so clipboard shortcuts and zoom work. The
// widget-era build had no menu at all because it also hid from the Dock and the taskbar.

const { Menu, shell } = require('electron');

const REPOSITORY_URL = 'https://github.com/IGNGserver/jiran';

// The shared UI's navigable views, in sidebar order, with the label key each one
// already uses. Written as literals on purpose: `tests/electron/i18n.test.js`
// scrapes this file for `nav.*` keys and fails if a native label has no
// translation, which is the guard against a menu that renders its own keys.
// Administration is a single view (`settings`, labelled 管理); the accounts and
// consumption surfaces are sections inside it, not separate destinations.
const VIEW_MENU_ITEMS = [
  { id: 'overview', labelKey: 'nav.overview' },
  { id: 'usage', labelKey: 'nav.usage' },
  { id: 'devices', labelKey: 'nav.devices' },
  { id: 'limits', labelKey: 'nav.limits' },
  { id: 'trends', labelKey: 'nav.trends' }
];

/**
 * @param {object} deps
 * @param {boolean} [deps.liquidGlass]
 * @param {boolean} [deps.sidebarExpanded]
 * @param {() => BrowserWindow|null} deps.getWindow
 * @param {(viewId: string) => void} deps.openView       Navigate the renderer.
 * @param {() => Promise<object>} deps.checkForUpdates
 * @param {() => void} deps.openUserData
 * @param {(key: string, params?: object) => string} deps.translate
 * @param {string} deps.appVersion
 */
function createAppMenu(deps) {
  const isMac = process.platform === 'darwin';
  const glass = isMac && deps.liquidGlass;
  const t = (key, params) => {
    try {
      const value = deps.translate(key, params);
      return typeof value === 'string' && value ? value : key;
    } catch {
      return key;
    }
  };
  const template = [];
  const settingsItem = {
    label: glass ? t('settings.title') + '…' : t('nav.settings'),
    accelerator: isMac ? 'Cmd+,' : 'Ctrl+,',
    click: () => deps.openView('settings')
  };

  if (isMac) {
    template.push({
      // Localized display name (计然 in zh); macOS renders the bundle name for
      // the very first item regardless, but the About/Hide/Quit subitems and
      // Windows/Linux menu bars use this label.
      label: t('brand.name'),
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        ...(glass ? [settingsItem] : []),
        {
          label: t('menu.checkUpdates'),
          click: () => { void deps.checkForUpdates(); }
        },
        {
          label: t('menu.openDataFolder'),
          click: () => deps.openUserData()
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    });
  }

  template.push({
    label: t('menu.file'),
    submenu: [
      ...(glass ? [] : [settingsItem, { type: 'separator' }]),
      ...(isMac
        ? [{ role: 'close' }]
        : [
          { role: 'close' },
          { type: 'separator' },
          { role: 'quit' }
        ])
    ]
  });

  template.push({
    label: t('menu.edit'),
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      ...(isMac
        ? [
          { role: 'pasteAndMatchStyle' },
          { role: 'delete' },
          { role: 'selectAll' }
        ]
        : [{ role: 'delete' }, { type: 'separator' }, { role: 'selectAll' }])
    ]
  });

  template.push({
    label: t('menu.view'),
    submenu: [
      ...(glass ? [{
        id: 'toggle-sidebar',
        label: t(deps.sidebarExpanded === false ? 'nav.showSidebar' : 'nav.hideSidebar'),
        accelerator: 'Cmd+Ctrl+S',
        click: () => {
          const win = deps.getWindow();
          if (win?.isFocused() && !win.webContents.isDestroyed()) {
            win.webContents.send('window:toolbarAction', 'sidebarCommand', deps.sidebarExpanded === false);
          }
        }
      }, { type: 'separator' }] : []),
      ...VIEW_MENU_ITEMS.map((item, index) => ({
        label: t(item.labelKey),
        ...(index < 9 ? { accelerator: `CmdOrCtrl+${index + 1}` } : {}),
        click: () => deps.openView(item.id)
      })),
      { type: 'separator' },
      { role: 'reload' },
      { role: 'forceReload' },
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
      ...(isMac ? [{ type: 'separator' }, { role: 'toggleDevTools' }] : [])
    ]
  });

  template.push({
    label: t('menu.window'),
    submenu: [
      { role: 'minimize' },
      { role: 'zoom' },
      ...(isMac
        ? [{ type: 'separator' }, { role: 'front' }]
        : [{ role: 'close' }])
    ]
  });

  template.push({
    role: 'help',
    ...(glass ? { label: t('menu.help') } : {}),
    submenu: [
      {
        label: t('menu.repository'),
        click: () => { void shell.openExternal(REPOSITORY_URL); }
      },
      {
        label: t('menu.reportIssue'),
        click: () => { void shell.openExternal(`${REPOSITORY_URL}/issues`); }
      },
      ...(isMac
        ? []
        : [
          { type: 'separator' },
          {
            label: t('menu.checkUpdates'),
            click: () => { void deps.checkForUpdates(); }
          },
          {
            label: t('menu.openDataFolder'),
            click: () => deps.openUserData()
          },
          { type: 'separator' },
          { role: 'about' }
        ])
    ]
  });

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
  return menu;
}

module.exports = { createAppMenu, REPOSITORY_URL };
