import { traceTools } from './trace.js';
import { CURRENCY_OPTIONS, LANGUAGE_OPTIONS, THEME_OPTIONS } from '../../../../shared-ui/core/data.js';
import { tr } from '../../../../shared-ui/core/viewContext.js';
import { primarySyncHealthFailure } from '../../../../shared-ui/core/syncHealth.js';
import { desktopUpdateModel, REDUCE_MOTION, UPDATE_CHANNEL_OPTIONS } from '../../../../shared-ui/views/settingsDesktop.js';

// The page is intentionally built from allowlisted fields. No settings
// document, stored credential, update URL or account record crosses the pipe.
export function settings(state, page, bind) {
  const values = state.desktopSettings || {};
  const info = state.desktopInfo || {};
  const model = desktopUpdateModel(values, info);
  const localize = pairs => pairs.map(([value, key]) => [value, tr(key)]);
  const choice = (id, label, pairs, selected, kind = 'choice') => ({
    id, kind, title: tr(label), selected,
    key: bind('changeSetting', [id], input => pairs.some(([value]) => input === value)),
    items: pairs.map(([value, title]) => ({ value, title }))
  });
  const toggle = (id, checked, note = '') => ({
    id, kind: 'switch', checked, note, title: tr('desktop.settings.' + id),
    key: bind('changeSetting', [id], value => typeof value === 'boolean')
  });
  const action = (name, label, disabled = false, primary = false) => ({
    title: tr('desktop.settings.' + label), disabled, primary, key: bind('desktopAction', [name], () => !disabled)
  });
  const display = [
    choice('language', 'settings.language', LANGUAGE_OPTIONS, values.language || 'auto'),
    choice('theme', 'settings.theme', THEME_OPTIONS.map(([key]) => [key, tr('settings.theme.' + key)]), values.theme || 'system'),
    choice('currency', 'settings.currency', CURRENCY_OPTIONS, values.currency || 'USD')
  ];
  const surfaces = (info.windowSurfaces || []).map(key => [key, tr(info.windowSurfaceLabels?.[key] || 'settings.surface.' + key)]);
  if (surfaces.length > 1) display.push(choice('windowSurface', 'desktop.settings.windowSurface', surfaces, values.windowSurface || 'regular'));
  display.push(choice('reduceMotion', 'desktop.settings.reduceMotion', localize(REDUCE_MOTION), values.reduceMotion || 'system'));
  const behaviour = [];
  if (info.loginItemSupported) {
    behaviour.push(toggle('startAtLogin', values.startAtLogin === true), toggle('startHidden', values.startHidden !== false));
  }
  behaviour.push(toggle('closeToTray', values.closeToTray !== false));
  const { update, updateChannel, currentVersionText, statusText, latestText, checkedAt } = model;
  const notices = [statusText, latestText, checkedAt && tr('desktop.settings.lastChecked', { time: checkedAt })];
  const buttons = [action('check-updates', 'checkUpdates', Boolean(update?.checking))];
  if (model.installVisible && model.installSupported) buttons.push(action('download-install-update',
    update.downloaded ? 'installUpdate' : 'downloadInstallUpdate', Boolean(update.installBusy || update.installRetryBlocked), true));
  if (model.installVisible && !model.installSupported) {
    notices.push(tr(model.installBlockedKey));
    buttons.push(action('open-release-page', 'openReleasePage'));
  }
  if (update?.installedChannel === 'preview' && updateChannel === 'stable') {
    notices.push(tr('desktop.settings.prereleaseNotice', { version: model.currentVersion }));
    buttons.push(action('switch-to-prerelease-channel', 'switchToPrerelease'));
  }
  page.cards.push(
    { title: tr('desktop.settings.groupDisplay'), settings: display },
    { title: tr('desktop.settings.groupBehaviour'), settings: behaviour },
    { title: currentVersionText, note: notices.filter(Boolean).join(' · '), buttons, settings: [
      choice('updateChannel', 'desktop.settings.updateChannel', localize(UPDATE_CHANNEL_OPTIONS), updateChannel)
    ] }
  );
  const mode = values.hubMode === 'client' ? 'client' : 'local';
  const sync = { title: tr('desktop.settings.groupSync'), settings: [
    choice('hubMode', 'desktop.settings.groupSync', localize([
      ['local', 'desktop.settings.hubLocal'], ['client', 'desktop.settings.hubClient']
    ]), mode, 'radio')
  ], buttons: [] };
  if (mode === 'client') {
    const input = id => ({ id, kind: 'text', selected: values[id] || '', title: tr('desktop.settings.' + id),
      key: bind('changeSetting', [id], value => typeof value === 'string') });
    sync.settings.push(input('hubUrl'), {
      id: 'secret', kind: 'password', title: tr('settings.secret'), note: tr('desktop.settings.hubSecretHint'),
      placeholder: tr(values.hubSecretConfigured ? 'desktop.settings.hubSecretConfigured' : 'desktop.settings.hubSecretMissing'),
      key: bind('desktopAction', ['save-hub-secret'], value => typeof value === 'string' && Boolean(value.trim()))
    }, { ...toggle('allowInsecureHubHttp', values.allowInsecureHubHttp === true, tr('desktop.settings.allowInsecureHttpDesc')),
      title: tr('desktop.settings.allowInsecureHttp') }, input('deviceId'));
    if (values.hubSecretConfigured) sync.buttons.push(action('clear-hub-secret', 'clearHubSecret'));
    if (state.desktopConnectionError || primarySyncHealthFailure(state.desktopSyncHealth)) {
      page.notice = tr('desktop.sync.connectionFailure');
      sync.buttons.push({ title: tr('desktop.sync.retryConnection'), key: bind('desktopAction', ['recover-sync']) });
    }
  }
  page.cards.push(sync);
  traceTools(state, page, bind);
}
