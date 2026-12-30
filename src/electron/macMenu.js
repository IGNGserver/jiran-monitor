'use strict';

// Keep page shortcuts in the same order as the macOS sidebar.
const pages = ['overview', 'usage', 'trends', 'devices', 'accounts', 'settings'];
const separator = () => ({ type: 'separator' });

// Renderer input describes choices only. Never pass arbitrary menu templates,
// URLs, selectors, accelerators or roles across the process boundary.
function menuState(input) {
  if (!pages.includes(input?.view)) return null;
  function choices(items) {
    if (!Array.isArray(items) || items.length > 512) return [];
    return items.filter(item => typeof item?.value === 'string' && item.value.length <= 512
      && typeof item.title === 'string' && item.title.trim())
      .map(({ value, title, checked }) => ({
        value, title: title.replace(/[\r\n\t]/g, ' ').slice(0, 160), checked: checked === true
      }));
  }
  return {
    view: input.view, refresh: input.refresh === true, exportModels: input.exportModels === true,
    periods: choices(input.periods), devices: choices(input.devices)
  };
}

function glassMenu(deps, t, repository) {
  const state = deps.menuState;
  const name = t('brand.name');
  const role = (key, label = key) => ({ role: key, label: t('menu.' + label, { name }) });
  const send = (command, value) => {
    const win = deps.getWindow();
    if (!win || win.isDestroyed() || !win.isFocused() || win.webContents.isDestroyed()) return;
    if (command === 'sidebarCommand') win.webContents.send('window:toolbarAction', command, value);
    else if (state) win.webContents.send('window:dataCommand', state.view, command, value);
  };
  const submenu = (label, key) => ({
    label: t(label), enabled: Boolean(state?.[key].length),
    submenu: (state?.[key] || []).map(({ title, value, checked }) => ({
      type: 'checkbox', label: title, checked,
      click(item) {
        // Only the renderer can confirm a new scope. A stale click must
        // not leave an extra checkmark when the page rejects the command.
        item.checked = checked;
        send(key, value);
      }
    }))
  });
  const settings = { label: t('settings.title') + '…', accelerator: 'Cmd+,', click: () => deps.openView('settings') };
  const sidebar = {
    id: 'toggle-sidebar', label: t(deps.sidebarExpanded === false ? 'nav.showSidebar' : 'nav.hideSidebar'),
    accelerator: 'Cmd+Ctrl+S', enabled: Boolean(state),
    click: () => send('sidebarCommand', deps.sidebarExpanded === false)
  };
  const views = pages.map((view, i) => ({
    label: t('nav.' + view), accelerator: 'Cmd+' + (i + 1),
    click: () => deps.openView(view)
  }));
  const refresh = {
    label: t('menu.refresh'), accelerator: 'Cmd+R', enabled: Boolean(state?.refresh),
    click: () => send('refresh')
  };
  const shortcuts = [settings, sidebar, ...views, refresh].map(item =>
    item.accelerator.replace('Cmd+Ctrl+', '⌃⌘').replace('Cmd+', '⌘') + '    ' + item.label
  ).join('\n');
  const link = (label, path) => ({ label: t(label), click: () => deps.openExternal(repository + path) });
  return [
    { label: name, submenu: [
      role('about'), { label: t('menu.checkUpdates'), click: deps.checkForUpdates },
      separator(), settings, separator(), role('services'), separator(),
      role('hide'), role('hideOthers'), role('unhide'), separator(), role('quit')
    ] },
    { label: t('menu.file'), submenu: [
      { label: t('menu.openDataFolder'), click: deps.openUserData }, separator(), role('close')
    ] },
    { label: t('menu.edit'), submenu: [
      role('undo'), role('redo'), separator(), role('cut'), role('copy'), role('paste'),
      role('pasteAndMatchStyle'), role('delete'), role('selectAll')
    ] },
    { label: t('menu.view'), submenu: [
      sidebar, separator(), ...views, separator(), role('resetZoom'), role('zoomIn'), role('zoomOut'),
      separator(), role('togglefullscreen', deps.fullScreen ? 'exitFullScreen' : 'enterFullScreen'),
      ...(deps.development ? [separator(), role('forceReload'), role('toggleDevTools')] : [])
    ] },
    { label: t('menu.data'), submenu: [
      refresh, separator(), submenu('menu.period', 'periods'), submenu('menu.device', 'devices'),
      separator(), { label: t('menu.export'), enabled: Boolean(state?.exportModels), click: () => send('exportModels') }
    ] },
    // AppKit supplies window management and the dynamic list of windows.
    { role: 'window', label: t('menu.window'), submenu: [
      role('minimize'), role('zoom'), separator(), role('front')
    ] },
    { role: 'help', label: t('menu.help'), submenu: [
      { label: t('menu.helpTitle', { name }), accelerator: 'Cmd+Shift+/',
        click: () => deps.showHelp(t('menu.helpTitle', { name }), t('menu.helpText')) },
      link('menu.guide', '/blob/main/' + (deps.chinese ? 'README.zh-CN.md' : 'README.md')),
      { label: t('menu.shortcuts'), click: () => deps.showHelp(t('menu.shortcuts'), shortcuts) },
      separator(), link('menu.reportIssue', '/issues'), link('menu.repository', '')
    ] }
  ];
}

module.exports = { glassMenu, menuState };
