// Desktop-only settings.
//
// The Hub dashboard offers browser preferences; a desktop install additionally
// owns the window and the update channel. Those controls live here rather than
// in the Hub's settings view, and the whole module is inert unless the host
// reports `capabilities.desktopSettings` — so the same shared settings page
// renders correctly in both hosts.
//
// Device groups include an optional local membership evidence panel.
// Collector, export, view-preference and JSON-mapping keys stay configurable
// through env vars and settings.json — they remain part of the settings
// document and its normalizers, they just have no GUI anymore.
//
// 显示 also carries the appearance choices the Hub keeps in its 偏好 section
// (language, theme, currency): the desktop page has no 偏好 section, and these
// are `settings.json` keys this machine's window, locale and cost formatters
// read, so dropping the controls would leave those keys without any writer.
//
// Every key written here is an existing settings.json key. Renaming one would
// silently drop a user's configuration on upgrade, so the field `name`
// attributes are the compatibility surface.

import { localEvidence } from '../core/modelTrace.js';
import { monitorTools } from './trace.js';
import { presentation } from '../core/presentation.js';
import { sectionHeading } from './sections.js';
import { tr, escapeHtml, appState, settingsOptionList } from '../core/viewContext.js';
import { CURRENCY_OPTIONS, LANGUAGE_OPTIONS, THEME_OPTIONS } from '../core/data.js';

// The host resolves capabilities and legacy preferences before the first paint.
export const REDUCE_MOTION = [
  ['system', 'desktop.settings.motionSystem'],
  ['on', 'desktop.settings.motionOn'],
  ['off', 'desktop.settings.motionOff']
];
export const UPDATE_CHANNEL_OPTIONS = [
  ['stable', 'desktop.settings.channelStable'],
  ['preview', 'desktop.settings.channelPrerelease']
];
const UPDATE_ERROR_KEYS = {
  rateLimited: 'desktop.settings.updateErrorRateLimited',
  timeout: 'desktop.settings.updateErrorTimeout',
  network: 'desktop.settings.updateErrorNetwork',
  githubUnavailable: 'desktop.settings.updateErrorGithubUnavailable',
  metadata: 'desktop.settings.updateErrorMetadata',
  unknown: 'desktop.settings.updateErrorUnknown'
};
const INSTALL_ERROR_KEYS = {
  'channel-mismatch': 'desktop.settings.installErrorChannelMismatch',
  'installer-did-not-start': 'desktop.settings.installErrorInstaller',
  'installer-did-not-start-spent': 'desktop.settings.installErrorInstaller',
  'install-spent-by-failure': 'desktop.settings.installErrorAttemptSpent',
  'attempt-spent': 'desktop.settings.installErrorAttemptSpent'
};
const INSTALL_SUPPORT_KEYS = {
  unpackaged: 'desktop.settings.installBlockedUnpackaged',
  'windows-portable': 'desktop.settings.installBlockedWindowsPortable',
  'linux-not-appimage': 'desktop.settings.installBlockedLinux',
  'unsupported-platform': 'desktop.settings.installBlockedUnsupported'
};

function optionLabels(pairs) {
  return pairs.map(([value, key]) => [value, tr(key)]);
}

function channelLabel(channel) {
  if (!channel) return '';
  return tr(channel === 'preview' ? 'desktop.settings.channelPrerelease' : 'desktop.settings.channelStable');
}

function versionWithChannel(version, channel) {
  if (!version) return '';
  const label = channelLabel(channel);
  return label
    ? tr('desktop.settings.versionWithChannel', { version, channel: label })
    : String(version);
}

function releaseChannelOf(release) {
  if (!release) return null;
  return release.prerelease === true ? 'preview' : 'stable';
}

function formatCheckedAt(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  } catch (_) {
    return date.toISOString();
  }
}

function updateErrorText(update) {
  if (!update?.lastError) return '';
  return tr(UPDATE_ERROR_KEYS[update.lastErrorKind] || UPDATE_ERROR_KEYS.unknown);
}

function installErrorText(update) {
  return tr(INSTALL_ERROR_KEYS[update?.installErrorKind] || 'desktop.settings.installErrorUnknown');
}

export function appUpdateInstallErrorText(update) {
  return installErrorText(update);
}

/** Shown after a manual check; keeps the row and the toast on the same wording. */
export function appUpdateToastText(update) {
  if (!update) return tr('desktop.settings.upToDate');
  if (update.lastError) return updateErrorText(update);
  if (update.hasUpdate) {
    return tr('desktop.settings.updateAvailableWithVersion', {
      version: versionWithChannel(update.latest?.version, releaseChannelOf(update.latest))
    });
  }
  if (update.currentAhead) {
    return tr('desktop.settings.aheadOfChannel', { channel: channelLabel(update.channel) });
  }
  if (update.noChannelRelease) {
    return tr('desktop.settings.noChannelRelease', { channel: channelLabel(update.channel) });
  }
  return tr('desktop.settings.upToDate');
}

export function desktopUpdateModel(settings, info) {
  const update = appState()?.desktopAppUpdate;
  const updateChannel = settings.updateChannel === 'preview' ? 'preview' : 'stable';
  const currentVersion = update?.currentVersion || info.version || '';
  const installedChannel = update?.installedChannel || null;
  const latest = update?.latest || null;
  const checkedAt = formatCheckedAt(update?.lastCheckedAt);
  const currentVersionText = currentVersion
    ? tr('desktop.settings.currentVersion', { version: versionWithChannel(currentVersion, installedChannel) })
    : '';
  const latestText = latest
    ? tr('desktop.settings.latestVersion', { version: versionWithChannel(latest.version, releaseChannelOf(latest)) })
    : '';
  const installVisible = Boolean(update?.hasUpdate || update?.downloaded);
  const installSupported = update?.installSupported !== false;
  const installBlockedKey = INSTALL_SUPPORT_KEYS[update?.installSupportReason] || 'desktop.settings.installBlockedUnsupported';
  const statusText = (() => {
    if (!update) return tr('desktop.settings.notCheckedYet');
    if (update.checking || update.installPhase === 'checking') return tr('desktop.settings.checkingUpdates');
    if (update.lastError) return updateErrorText(update);
    if (update.installPhase === 'downloading') {
      return tr('desktop.settings.updateProgress', { pct: Math.round(Number(update.installProgress) || 0) });
    }
    if (update.installPhase === 'error') return installErrorText(update);
    if (update.downloaded) return tr('desktop.settings.readyToInstall');
    if (update.hasUpdate) return tr('desktop.settings.updateAvailable');
    if (update.currentAhead) return tr('desktop.settings.aheadOfChannel', { channel: channelLabel(updateChannel) });
    if (update.latest) return tr('desktop.settings.upToDate');
    if (update.noChannelRelease) return tr('desktop.settings.noChannelRelease', { channel: channelLabel(updateChannel) });
    return tr('desktop.settings.notCheckedYet');
  })();
  return { update, updateChannel, currentVersion, checkedAt, currentVersionText, latestText, installVisible,
    installSupported, installBlockedKey, statusText };
}

function checkbox(name, labelKey, checked, { description = '', id = '' } = {}) {
  const controlId = id || `desktop-setting-${name}`;
  const labelId = `${controlId}-label`;
  const descriptionId = description ? `${controlId}-description` : '';
  return `<label class="desktop-setting-switch-row" for="${escapeHtml(controlId)}">
    <span class="desktop-setting-switch-copy">
      <span class="desktop-setting-switch-label" id="${escapeHtml(labelId)}">${escapeHtml(tr(labelKey))}</span>
      ${description ? `<span class="desktop-setting-switch-description" id="${escapeHtml(descriptionId)}">${escapeHtml(description)}</span>` : ''}
    </span>
    <fluent-switch id="${escapeHtml(controlId)}" name="${escapeHtml(name)}" role="switch" aria-labelledby="${escapeHtml(labelId)}"${descriptionId ? ` aria-describedby="${escapeHtml(descriptionId)}"` : ''}${checked ? ' checked' : ''}></fluent-switch>
  </label>`;
}

function dropdownField(name, labelKey, options, value, { id = '' } = {}) {
  const idAttr = id ? ` id="${id}"` : '';
  return `<label class="field"><span>${escapeHtml(tr(labelKey))}</span>
    <fluent-dropdown name="${name}"${idAttr}>${settingsOptionList(options, value)}</fluent-dropdown>
  </label>`;
}

function textField(name, labelKey, value, { id = '', placeholder = '', type = 'text' } = {}) {
  const idAttr = id ? ` id="${id}"` : '';
  return `<fluent-text-input class="field" type="${type}" name="${name}"${idAttr} value="${escapeHtml(String(value ?? ''))}" spellcheck="false"${placeholder ? ` placeholder="${escapeHtml(placeholder)}"` : ''}>${escapeHtml(tr(labelKey))}</fluent-text-input>`;
}

function actionButton(action, labelKey, appearance = 'transparent', { disabled = false } = {}) {
  const buttonClass = appearance === 'primary' ? 'primary-btn' : 'ghost-btn';
  return `<fluent-button appearance="${appearance}" type="button" class="${buttonClass}" data-desktop-action="${escapeHtml(action)}"${disabled ? ' disabled' : ''}>${escapeHtml(tr(labelKey))}</fluent-button>`;
}

/**
 * @param {object} settings  Current settings (redacted) from the main process.
 * @param {object} info      Platform facts, e.g. whether a login item exists.
 */
export function renderDesktopSettings(settings = {}, info = {}) {
  const groups = [];

  // --- Display -------------------------------------------------------------
  const surfaceOptions = (info.windowSurfaces || []).map(value => [value, info.windowSurfaceLabels?.[value] || 'settings.surface.' + value]);
  const displayRows = [];
  displayRows.push(dropdownField('language', 'settings.language', LANGUAGE_OPTIONS,
    settings.language || 'auto', { id: 'desktopLanguageInput' }));
  const themes = THEME_OPTIONS.map(([value]) => [value, tr('settings.theme.' + value)]);
  displayRows.push(dropdownField('theme', 'settings.theme', themes,
    settings.theme || 'system'));
  displayRows.push(dropdownField('currency', 'settings.currency', CURRENCY_OPTIONS,
    settings.currency || 'USD'));
  if (surfaceOptions.length > 1) {
    displayRows.push(dropdownField('windowSurface', 'desktop.settings.windowSurface',
      optionLabels(surfaceOptions), settings.windowSurface || 'regular', { id: 'windowSurfaceInput' }));
    if (settings.windowSurface === 'mica' && settings.effectiveWindowSurface === 'regular') {
      displayRows.push(`<div class="notice" role="status">${escapeHtml(tr('desktop.settings.micaFallback'))}
        ${actionButton('retry-surface', 'actions.retry')}</div>`);
    }
  }
  displayRows.push(dropdownField('reduceMotion', 'desktop.settings.reduceMotion',
    optionLabels(REDUCE_MOTION), settings.reduceMotion || 'system'));
  groups.push(group('display', 'desktop.settings.groupDisplay', displayRows.join('')));

  // --- Behaviour -----------------------------------------------------------
  const behaviourRows = [];
  if (info.loginItemSupported) {
    behaviourRows.push(checkbox('startAtLogin', 'desktop.settings.startAtLogin', settings.startAtLogin === true, {
      // Linux autostart points at the AppImage's current path, so moving or
      // renaming the file silently breaks it. Saying so up front is cheaper than
      // debugging "it stopped starting" later.
      description: info.platform === 'linux' ? tr('desktop.settings.startAtLoginNote') : ''
    }));
    behaviourRows.push(checkbox('startHidden', 'desktop.settings.startHidden', settings.startHidden !== false));
  } else {
    behaviourRows.push(`<p class="row-sub">${escapeHtml(tr('desktop.settings.startAtLoginUnavailable'))}</p>`);
  }
  // Closing the window is not quitting the app by default; the collector keeps
  // running and the tray is the way back.
  behaviourRows.push(checkbox('closeToTray', 'desktop.settings.closeToTray', settings.closeToTray !== false));
  // Update controls: the channel is an explicit user choice, and both the
  // release-list check and electron-updater read it. The install action only
  // appears when the pushed state actually has something to install.
  const { update, updateChannel, currentVersion, checkedAt, currentVersionText, latestText, installVisible,
    installSupported, installBlockedKey, statusText } = desktopUpdateModel(settings, info);
  const checkButton = actionButton('check-updates', 'desktop.settings.checkUpdates', 'transparent', {
    disabled: Boolean(update?.checking)
  });
  const installButton = installVisible && installSupported
    ? actionButton(
      'download-install-update',
      update?.downloaded ? 'desktop.settings.installUpdate' : 'desktop.settings.downloadInstallUpdate',
      'primary',
      { disabled: Boolean(update?.installBusy || update?.installRetryBlocked) }
    )
    : '';
  const releaseButton = installVisible && !installSupported
    ? actionButton('open-release-page', 'desktop.settings.openReleasePage', 'primary')
    : '';
  const prereleaseNotice = update?.installedChannel === 'preview' && updateChannel === 'stable'
    ? `<div class="desktop-update-notice">
        <span class="row-sub">${escapeHtml(tr('desktop.settings.prereleaseNotice', { version: currentVersion }))}</span>
        <fluent-button appearance="transparent" type="button" class="ghost-btn" data-desktop-action="switch-to-prerelease-channel">${escapeHtml(tr('desktop.settings.switchToPrerelease'))}</fluent-button>
      </div>`
    : '';
  behaviourRows.push(`<div class="desktop-setting-block desktop-update-panel">
      <div class="desktop-setting-row">
        <div class="desktop-setting-switch-copy">
          <span class="desktop-setting-switch-label">${escapeHtml(currentVersionText)}</span>
          <span class="desktop-setting-switch-description">${escapeHtml(statusText)}</span>
        </div>
        <label class="field desktop-update-channel"><span>${escapeHtml(tr('desktop.settings.updateChannel'))}</span>
          <fluent-dropdown name="updateChannel" id="desktopUpdateChannelInput">${settingsOptionList(optionLabels(UPDATE_CHANNEL_OPTIONS), updateChannel)}</fluent-dropdown>
        </label>
      </div>
      ${latestText ? `<span class="row-sub">${escapeHtml(latestText)}</span>` : ''}
      <div class="desktop-setting-row">
        <span class="row-sub">${checkedAt ? escapeHtml(tr('desktop.settings.lastChecked', { time: checkedAt })) : ''}</span>
        <span class="drawer-actions">${checkButton}${installButton}${releaseButton}</span>
      </div>
      <p class="row-sub">${escapeHtml(tr('desktop.settings.updateChannelHint'))}</p>
      ${installVisible && !installSupported ? `<p class="row-sub">${escapeHtml(tr(installBlockedKey))}</p>` : ''}
      ${prereleaseNotice}
    </div>`);
  const monitor = localEvidence(appState());
  if (monitor) {
    behaviourRows.push(`<div class="trace-settings" data-evidence-retired><h3>${escapeHtml(tr('evidence.localRecords'))}</h3>
      <p class="row-sub" role="note">${escapeHtml(tr('evidence.retired'))}</p>
      <p class="row-sub">${escapeHtml(tr('evidence.localRecordsHint'))}</p>
      <p class="row-sub">${escapeHtml(tr('evidence.connectHub'))}</p>
      ${checkbox('monitorEnabled', 'evidence.local', monitor.enabled, { description: tr('evidence.privacy') })
        .replace('<fluent-switch ', '<fluent-switch data-monitor-field="enabled" ')}
      ${dropdownField('monitorDays', 'evidence.days', [7, 30, 90].map(n => [String(n), tr('trends.range.days', { count: n })]), String(monitor.days))
        .replace('<fluent-dropdown ', '<fluent-dropdown data-monitor-field="days" ')}
      ${monitorTools()}</div>`);
  }
  groups.push(group('behaviour', 'desktop.settings.groupBehaviour', behaviourRows.join('')));

  // --- Connection ----------------------------------------------------------
  const hubMode = settings.hubMode === 'client' ? 'client' : 'local';
  const hubOnly = (rows) => (hubMode === 'client' ? rows.join('') : '');
  const connectionRows = [];
  connectionRows.push(`<fluent-radio-group class="mode-toggle-group" name="hubMode" value="${hubMode}" orientation="horizontal" aria-label="${escapeHtml(tr('desktop.settings.groupSync'))}">
      <label class="mode-toggle${hubMode === 'local' ? ' selected' : ''}" for="hub-mode-local"><fluent-radio id="hub-mode-local" value="local" aria-labelledby="hub-mode-local-label"${hubMode === 'local' ? ' checked' : ''}></fluent-radio><span id="hub-mode-local-label">${escapeHtml(tr('desktop.settings.hubLocal'))}</span></label>
      <label class="mode-toggle${hubMode === 'client' ? ' selected' : ''}" for="hub-mode-client"><fluent-radio id="hub-mode-client" value="client" aria-labelledby="hub-mode-client-label"${hubMode === 'client' ? ' checked' : ''}></fluent-radio><span id="hub-mode-client-label">${escapeHtml(tr('desktop.settings.hubClient'))}</span></label>
    </fluent-radio-group>`);
  connectionRows.push(hubOnly([
    `<div class="desktop-connection-feedback hidden" data-desktop-connection-error role="alert" aria-live="assertive">
      <div class="desktop-connection-feedback-copy">
        <strong>${escapeHtml(tr('desktop.sync.connectionFailure'))}</strong>
        <span data-desktop-connection-message></span>
      </div>
      <fluent-button appearance="primary" type="button" class="primary-btn" data-desktop-action="recover-sync">${escapeHtml(tr('desktop.sync.retryConnection'))}</fluent-button>
    </div>`,
    textField('hubUrl', 'desktop.settings.hubUrl', settings.hubUrl || '', { placeholder: 'http://hub-host:17321' }),
    `<div class="desktop-setting-block desktop-hub-secret" data-hub-secret>
      <fluent-text-input id="desktop-hub-secret-input" class="field" type="password" data-hub-secret-input autocomplete="new-password" spellcheck="false" placeholder="${escapeHtml(settings.hubSecretConfigured ? tr('desktop.settings.hubSecretConfigured') : tr('desktop.settings.hubSecretMissing'))}">${escapeHtml(tr('settings.secret'))}</fluent-text-input>
      <div class="desktop-setting-row">
        <span class="row-sub">${escapeHtml(tr('desktop.settings.hubSecretHint'))}</span>
        <span class="drawer-actions">
          <fluent-button appearance="transparent" type="button" class="ghost-btn" data-desktop-action="save-hub-secret">${escapeHtml(tr('desktop.settings.saveHubSecret'))}</fluent-button>
          ${settings.hubSecretConfigured ? `<fluent-button appearance="transparent" type="button" class="ghost-btn" data-desktop-action="clear-hub-secret">${escapeHtml(tr('desktop.settings.clearHubSecret'))}</fluent-button>` : ''}
        </span>
      </div>
    </div>`,
    checkbox('allowInsecureHubHttp', 'desktop.settings.allowInsecureHttp', settings.allowInsecureHubHttp === true,
      { description: tr('desktop.settings.allowInsecureHttpDesc') }),
    textField('deviceId', 'desktop.settings.deviceId', settings.deviceId || '', { placeholder: tr('desktop.settings.deviceIdHint') })
  ]));
  groups.push(group('connection', 'desktop.settings.groupSync', connectionRows.join('')));

  if (monitor?.antigravity && presentation().renderMemberChecks && !presentation().fingerprintsInUsage) {
    groups.push(group('membership', 'member.title', presentation().renderMemberChecks()));
  }
  return groups.join('');
}

function group(id, titleKey, body) {
  return `<section class="panel desktop-settings-group" data-desktop-group="${escapeHtml(id)}">
    ${sectionHeading(tr(titleKey))}
    <div class="desktop-settings-body">${body}</div>
  </section>`;
}

const CHECKBOX_FIELDS = new Set([
  'startAtLogin', 'startHidden', 'closeToTray', 'allowInsecureHubHttp'
]);

/** Read a form back into a settings patch. */
export function readDesktopSettingsPatch(form, changedName) {
  const patch = {};
  if (!form) return patch;

  for (const name of CHECKBOX_FIELDS) {
    const input = form.querySelector(`[name="${name}"]`);
    if (input) patch[name] = input.checked;
  }
  for (const name of ['deviceId', 'hubUrl']) {
    const input = form.querySelector(`[name="${name}"]`);
    if (input) patch[name] = String(input.value || '').trim();
  }
  const surface = form.querySelector('[name="windowSurface"]');
  if (surface?.value) patch.windowSurface = surface.value;
  const language = form.querySelector('[name="language"]');
  if (language) patch.language = String(language.value || 'auto');
  const updateChannel = form.querySelector('[name="updateChannel"]');
  if (updateChannel) patch.updateChannel = String(updateChannel.value || 'stable');
  const reduceMotion = form.querySelector('[name="reduceMotion"]');
  if (reduceMotion) patch.reduceMotion = String(reduceMotion.value || 'system');
  // The two appearance keys the Hub keeps in 偏好; the main process normalizes
  // both, so an out-of-range value cannot be persisted from here.
  const theme = form.querySelector('[name="theme"]');
  if (theme) patch.theme = String(theme.value || 'system');
  const currency = form.querySelector('[name="currency"]');
  if (currency) patch.currency = String(currency.value || 'USD');
  const hubMode = form.querySelector('fluent-radio-group[name="hubMode"]');
  if (hubMode) patch.hubMode = String(hubMode.value || '');
  if (changedName) return Object.hasOwn(patch, changedName) ? { [changedName]: patch[changedName] } : {};
  return patch;
}
