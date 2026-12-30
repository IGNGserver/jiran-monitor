// Accounts view: Hub-owned quota accounts, including the OAuth sign-in flow.
//
// Extracted from app.js so a view can be read and tested on its own. Credentials
// live on the Hub; this view never holds one — it posts the user's input and
// renders the normalized result the Hub returns.

import { canManageAccounts, hasDirectory, publicEndpoint, reported } from '../core/accountProbes.js';
import { accountNote, config, originLabel, renderAccountWorkspace, titleFor } from './accountWorkspace.js';
import { clientLabel, HUB_ACCOUNT_PROVIDERS, isBrowserLoginProvider } from '../core/data.js';
import { tr, escapeHtml, appState, viewHelper } from '../core/viewContext.js';

const uiIcon = (...args) => viewHelper('uiIcon')(...args);
export function accountRecords() {
  return Array.isArray(appState().accounts) ? appState().accounts : [];
}

function accountField(record, key, fallback = '') {
  const value = record?.[key];
  return escapeHtml(value === undefined || value === null ? fallback : value);
}

function accountCredentialField(record, key, fallback = '') {
  const value = record?.credentialMetadata?.[key];
  if (['baseUrl', 'endpoint'].includes(key)) return escapeHtml(publicEndpoint(value));
  return escapeHtml(value === undefined || value === null ? fallback : value);
}

// The only identity the Hub can safely surface for a stored credential is the
// safe-metadata subset (never the secret). Show whichever of those is present so
// the owner can tell two logins apart without seeing a token.
function accountCredentialMetadataLine(record) {
  const metadata = record?.credentialMetadata;
  if (!metadata || typeof metadata !== 'object') return '';
  const parts = [];
  if (record.accountEmail) parts.push(String(record.accountEmail));
  for (const key of ['accountId', 'endpoint', 'enterpriseHost', 'baseUrl', 'organizationId', 'projectId', 'region', 'site']) {
    const value = metadata[key];
    if (value === undefined || value === null || value === '') continue;
    if (['baseUrl', 'endpoint'].includes(key) && !publicEndpoint(value)) continue;
    const text = String(value);
    if (parts.some((part) => part === text || part.endsWith(text))) continue;
    parts.push(text);
  }
  if (!parts.length) return '';
  return `<span class="account-credential-meta tiny">${escapeHtml(parts.join(' · '))}</span>`;
}


export function renderAccounts(options = {}) {
  const workspace = renderAccountWorkspace(options);
  const state = appState();
  const selected = accountRecords().find(item => item.id === state.accountId);
  if (!canManageAccounts(state) || (!state.accountDrawerOpen && !selected)) return workspace;
  const editing = selected || accountRecords().find(record => record.id === state.accountEditId) || null;
  const credential = reported(editing) || editing?.capabilities?.editCredential === false ? '' : credentialForm(editing, Boolean(selected));
  const title = selected ? titleFor(selected) : tr(editing ? 'accounts.edit' : 'accounts.add');
  const hint = selected ? [originLabel(selected), accountNote(selected)].filter(Boolean).join(' · ') : tr('accounts.hint');
  return workspace + `<div class="drawer management-drawer${selected ? ' account-center' : ''}" data-management-drawer="account" aria-hidden="false">
    <div class="drawer-backdrop" data-close-management-drawer></div>
    <aside class="drawer-panel management-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="account-form-title" tabindex="-1">
      <header class="drawer-head"><div><h2 id="account-form-title">${escapeHtml(title)}</h2><p class="muted tiny">${escapeHtml(hint)}</p></div>
        <fluent-button appearance="transparent" icon-only type="button" class="icon-btn" data-close-management-drawer aria-label="${escapeHtml(tr('actions.close'))}">${uiIcon('close')}</fluent-button>
      </header>
      <div class="drawer-body" data-scroll-key="account-${escapeHtml(selected?.id || 'new')}">${selected ? config(selected, credential) : credential}</div>
    </aside>
  </div>`;
}

function credentialForm(editing, inline) {
  const currentProvider = editing?.provider || appState().accountSelectedProvider || 'deepseek';
  const isEditing = Boolean(editing);
  const providerOptionsHtml = HUB_ACCOUNT_PROVIDERS.map((provider) => {
    const label = provider.id === 'thirdparty' ? tr('accounts.channels') : provider.label || clientLabel(provider.id);
    return `<fluent-option value="${escapeHtml(provider.id)}"${provider.id === currentProvider ? ' selected' : ''}>${escapeHtml(label)}</fluent-option>`;
  }).join('');
  const providerSelectHtml = `
    <div class="field account-provider-field">
      <label for="account-provider-select">${escapeHtml(tr('accounts.provider'))}</label>
      <fluent-dropdown id="account-provider-select" class="account-provider-dropdown" aria-label="${escapeHtml(tr('accounts.provider'))}" data-account-provider-select${isEditing ? ' disabled' : ''}><fluent-listbox>${providerOptionsHtml}</fluent-listbox></fluent-dropdown>
      <input type="hidden" name="provider" value="${escapeHtml(currentProvider)}" data-account-provider-input />
    </div>`;
  // Codex and Antigravity only know the browser sign-in: their manual token /
  // endpoint shapes are gone from the UI, on add and on edit alike. Everything
  // else keeps the simple / JSON pair.
  const browserLogin = isBrowserLoginProvider(currentProvider);
  const effectiveMode = browserLogin
    ? 'oauth'
    : (appState().accountFormMode === 'json' ? 'json' : 'simple');
  const oauthModeActive = effectiveMode === 'oauth';
  const simpleModeActive = effectiveMode === 'simple';

  let simpleFieldsHtml;
  switch (currentProvider) {
    case 'claude':
      // OAuth is listed first and is the better path: the usage endpoint accepts
      // the OAuth token and the collector renews it from the refresh token, so the
      // account keeps working. The web cookie is Cloudflare-gated and short-lived.
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="accessToken" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.claudeAccessTokenPlaceholder'))}">${tr('accounts.accessToken')}</fluent-text-input>
        <fluent-text-input class="field field-wide" name="refreshToken" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.claudeRefreshTokenPlaceholder'))}">${tr('accounts.claudeRefreshToken')}</fluent-text-input>
        <fluent-text-input class="field field-wide" name="cookie" type="password" autocomplete="off" spellcheck="false" placeholder="sessionKey=... / cookie">${tr('accounts.cookie')}</fluent-text-input>
        <p class="muted tiny notice warn" style="margin-top:4px">${escapeHtml(tr('accounts.claudeRiskNotice'))}</p>
      `;
      break;
    // ollama/sakana take a session cookie. Sakana has no usage API at all: its
    // billing console page is scraped, so a cookie is the only credential it
    // accepts.
    case 'ollama':
    case 'sakana':
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="cookie" type="password" autocomplete="off" spellcheck="false" placeholder="sessionKey=... / cookie" ${isEditing ? '' : 'required'}>${tr('accounts.cookie')}</fluent-text-input>
      `;
      break;
    case 'commandcode':
      // The API key is listed first because it is the better credential: the
      // `cmd` CLI's own, minted by `cmd login` into ~/.commandcode/auth.json, and
      // it does not expire the way a session cookie does. The cookie stays
      // available for accounts configured before the key path existed.
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.commandcodeKeyPlaceholder'))}">${tr('accounts.apiKey')}</fluent-text-input>
        <fluent-text-input class="field field-wide" name="cookie" type="password" autocomplete="off" spellcheck="false" placeholder="sessionKey=... / cookie">${tr('accounts.cookie')}</fluent-text-input>
        <p class="muted tiny" style="grid-column:1 / -1;margin-top:2px">${escapeHtml(tr('accounts.commandcodeCredentialHelp'))}</p>
      `;
      break;
    case 'gemini':
      // Gemini Code Assist uses an OAuth access/refresh pair (Standard/Enterprise
      // only; the consumer tiers were retired on 2026-06-18).
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="accessToken" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.geminiAccessTokenPlaceholder'))}" ${isEditing ? '' : 'required'}>${tr('accounts.accessToken')}</fluent-text-input>
        <fluent-text-input class="field field-wide" name="refreshToken" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.geminiRefreshTokenPlaceholder'))}">${tr('accounts.claudeRefreshToken')}</fluent-text-input>
        <p class="muted tiny notice warn" style="margin-top:4px">${escapeHtml(tr('accounts.geminiRetiredNotice'))}</p>
      `;
      break;
    case 'kilocode':
      // Kilo Code authenticates with a Bearer API key (or the CLI login token).
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.kiloKeyPlaceholder'))}" ${isEditing ? '' : 'required'}>${tr('accounts.apiKey')}</fluent-text-input>
      `;
      break;
    case 'cline':
      // ClinePass authenticates with a Bearer API key from app.cline.bot.
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.clineKeyPlaceholder'))}" ${isEditing ? '' : 'required'}>${tr('accounts.apiKey')}</fluent-text-input>
      `;
      break;
    case 'droid':
      // Droid (Factory) takes a WorkOS access token; the refresh token is
      // optional and lets the Hub renew instead of expiring every ~7 days.
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="accessToken" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.droidTokenPlaceholder'))}" ${isEditing ? '' : 'required'}>${tr('accounts.accessToken')}</fluent-text-input>
        <fluent-text-input class="field field-wide" name="refreshToken" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.droidRefreshTokenPlaceholder'))}">${tr('accounts.claudeRefreshToken')}</fluent-text-input>
      `;
      break;
    case 'warp':
      // Warp takes a `wk-` API key (Settings → Platform → API keys). A raw Cookie
      // header value is accepted too, so the same field serves both.
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.warpKeyPlaceholder'))}" ${isEditing ? '' : 'required'}>${tr('accounts.apiKey')}</fluent-text-input>
      `;
      break;
    case 'grok':
      // Grok bills through a bearer token; ~/.grok/auth.json stores it under `key`.
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="accessToken" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.grokTokenPlaceholder'))}" ${isEditing ? '' : 'required'}>${tr('accounts.accessToken')}</fluent-text-input>
      `;
      break;
    case 'cursor':
      // Cursor's quota endpoints take the WorkosCursorSessionToken cookie value.
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="cookie" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.cursorTokenPlaceholder'))}" ${isEditing ? '' : 'required'}>WorkosCursorSessionToken</fluent-text-input>
      `;
      break;
    case 'amp':
      // Amp authenticates with the API key its own CLI stores in
      // ~/.local/share/amp/secrets.json under `apiKey@https://ampcode.com/`.
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.ampApiKeyPlaceholder'))}" ${isEditing ? '' : 'required'}>${tr('accounts.apiKey')}</fluent-text-input>
      `;
      break;
    case 'codex':
    case 'antigravity':
      // Unreachable: these providers run the browser sign-in wizard on both add
      // and edit (`BROWSER_LOGIN_PROVIDERS`), whose OAuth branch is chosen before
      // simple fields are rendered. Kept as an explicit case so a future change
      // cannot quietly fall through to the generic API-key field.
      simpleFieldsHtml = '';
      break;
    case 'qoder':
      simpleFieldsHtml = `
        <fluent-text-input class="field" name="cookie" type="password" autocomplete="off" spellcheck="false" placeholder="cookie" ${isEditing ? '' : 'required'}>${tr('accounts.cookie')}</fluent-text-input>
        <label class="field"><span>${tr('accounts.site')}</span><fluent-dropdown name="site"><fluent-listbox><fluent-option value="global"${accountCredentialField(editing, 'site', 'global') === 'global' ? ' selected' : ''}>Global</fluent-option><fluent-option value="cn"${accountCredentialField(editing, 'site') === 'cn' ? ' selected' : ''}>China (CN)</fluent-option></fluent-listbox></fluent-dropdown></label>
      `;
      break;
    case 'mimo':
      simpleFieldsHtml = `
        <fluent-text-input class="field" name="serviceToken" type="password" autocomplete="off" spellcheck="false" placeholder="api-platform_serviceToken">${tr('accounts.mimoServiceToken')}</fluent-text-input>
        <fluent-text-input class="field" name="userId" autocomplete="off" spellcheck="false" placeholder="1000...">${tr('accounts.mimoUserId')}</fluent-text-input>
        <fluent-text-input class="field field-wide" name="cookie" type="password" autocomplete="off" spellcheck="false" placeholder="userId=...; api-platform_serviceToken=...">${tr('accounts.cookie')} (Header)</fluent-text-input>
        <p class="muted tiny" style="grid-column:1 / -1;margin-top:2px">${escapeHtml(tr('accounts.mimoHint'))}</p>
      `;
      break;
    case 'copilot':
      simpleFieldsHtml = `
        <fluent-text-input class="field" name="accessToken" type="password" autocomplete="off" spellcheck="false" placeholder="ghu_... / token" ${isEditing ? '' : 'required'}>${tr('accounts.accessToken')}</fluent-text-input>
        <fluent-text-input class="field" name="enterpriseHost" value="${accountCredentialField(editing, 'enterpriseHost')}" spellcheck="false" placeholder="github.mycompany.com">Enterprise Host (optional)</fluent-text-input>
      `;
      break;
    case 'volcengine':
      simpleFieldsHtml = `
        <fluent-text-input class="field" name="accessKeyId" type="password" autocomplete="off" spellcheck="false" placeholder="AKLT...">${tr('accounts.accessKeyId')}</fluent-text-input>
        <fluent-text-input class="field" name="secretAccessKey" type="password" autocomplete="off" spellcheck="false" placeholder="Secret Access Key">${tr('accounts.secretAccessKey')}</fluent-text-input>
        <fluent-text-input class="field" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="Ark API Key (alternative)">${tr('accounts.apiKey')}</fluent-text-input>
        <fluent-text-input class="field" name="region" value="${accountCredentialField(editing, 'region')}" spellcheck="false" placeholder="cn-beijing">${tr('accounts.region')}</fluent-text-input>
      `;
      break;
    case 'zaiteam':
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="API Key" ${isEditing ? '' : 'required'}>${tr('accounts.apiKey')}</fluent-text-input>
        <fluent-text-input class="field" name="organizationId" value="${accountCredentialField(editing, 'organizationId')}" spellcheck="false" placeholder="org_..." ${isEditing ? '' : 'required'}>Organization ID</fluent-text-input>
        <fluent-text-input class="field" name="projectId" value="${accountCredentialField(editing, 'projectId')}" spellcheck="false" placeholder="proj_..." ${isEditing ? '' : 'required'}>Project ID</fluent-text-input>
      `;
      break;
    case 'thirdparty':
      simpleFieldsHtml = `
        <label class="field"><span>${tr('accounts.thirdPartyAdapter')}</span><fluent-dropdown name="adapter"><fluent-listbox><fluent-option value="newapi"${accountCredentialField(editing, 'adapter', 'newapi') === 'newapi' ? ' selected' : ''}>New API / OneAPI</fluent-option><fluent-option value="custom"${accountCredentialField(editing, 'adapter') === 'custom' ? ' selected' : ''}>${tr('accounts.custom')}</fluent-option></fluent-listbox></fluent-dropdown></label>
        <fluent-text-input class="field" name="baseUrl" type="url" value="${accountCredentialField(editing, 'baseUrl')}" spellcheck="false" placeholder="https://api.example.com" ${isEditing ? '' : 'required'}>${tr('accounts.thirdPartyBaseUrl')}</fluent-text-input>
        <fluent-text-input class="field field-wide" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="sk-..." ${isEditing ? '' : 'required'}>${tr('accounts.apiKey')}</fluent-text-input>
      `;
      break;
    case 'zai':
      simpleFieldsHtml = `
        <fluent-text-input class="field" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="API Key" ${isEditing ? '' : 'required'}>${tr('accounts.apiKey')}</fluent-text-input>
        <label class="field"><span>${tr('accounts.region')}</span><fluent-dropdown name="region"><fluent-listbox><fluent-option value="global"${accountCredentialField(editing, 'region', 'global') === 'global' ? ' selected' : ''}>Global</fluent-option><fluent-option value="cn"${accountCredentialField(editing, 'region') === 'cn' ? ' selected' : ''}>China (BigModel)</fluent-option></fluent-listbox></fluent-dropdown></label>
      `;
      break;
    case 'kimi':
      simpleFieldsHtml = `
        <fluent-text-input class="field" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="sk-...">${tr('accounts.apiKey')}</fluent-text-input>
        <fluent-text-input class="field" name="accessToken" type="password" autocomplete="off" spellcheck="false" placeholder="Access token">Web Access Token</fluent-text-input>
        <fluent-text-input class="field field-wide" name="refreshToken" type="password" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(tr('accounts.kimiRefreshTokenPlaceholder'))}">${tr('accounts.claudeRefreshToken')}</fluent-text-input>
        <p class="muted tiny" style="grid-column:1 / -1;margin-top:2px">${escapeHtml(tr('accounts.kimiKeyHelp'))}</p>
      `;
      break;
    case 'opencode':
      simpleFieldsHtml = `
        <fluent-text-input class="field" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="API Key">${tr('accounts.apiKey')}</fluent-text-input>
        <fluent-text-input class="field" name="cookie" type="password" autocomplete="off" spellcheck="false" placeholder="Cookie / Token">${tr('accounts.cookie')}</fluent-text-input>
      `;
      break;
    default:
      // deepseek, openrouter, minimax
      simpleFieldsHtml = `
        <fluent-text-input class="field field-wide" name="apiKey" type="password" autocomplete="off" spellcheck="false" placeholder="sk-..." ${isEditing ? '' : 'required'}>${tr('accounts.apiKey')}</fluent-text-input>
      `;
      break;
  }

  let credentialInputsHtml;
  if (oauthModeActive) {
    const session = appState().oauthSession && appState().oauthSession.provider === currentProvider
      ? appState().oauthSession
      : null;
    // On edit, state who the Hub currently holds and give the owner a way to drop
    // it. The Hub never echoes the credential, so the best this can say is
    // whether one is stored — which is exactly the question "is this account
    // still authorized, and did the sign-in I just did land?".
    const credentialStatusHtml = isEditing ? `
      <div class="account-credential-status${editing?.credentialConfigured === false ? ' is-empty' : ''}">
        <div class="account-credential-status-copy">
          <span class="account-credential-badge">${escapeHtml(tr(editing?.credentialConfigured === false ? 'accounts.credentialMissing' : 'accounts.credentialPresent'))}</span>
          ${accountCredentialMetadataLine(editing)}
        </div>
        <fluent-button appearance="transparent" type="button" class="ghost-btn danger-btn" data-account-clear-credential="${escapeHtml(editing?.id || '')}" ${appState().accountsSaving ? 'disabled' : ''}>${tr('accounts.clearCredential')}</fluent-button>
      </div>` : '';
    credentialInputsHtml = `
      <div class="account-oauth-wizard">
        ${credentialStatusHtml}
        <div class="account-oauth-step">
          <strong>${escapeHtml(tr(isEditing ? 'accounts.oauthReauthTitle' : 'accounts.oauthStep1'))}</strong>
          <p class="muted tiny">${escapeHtml(tr(isEditing ? 'accounts.oauthReauthDesc' : 'accounts.oauthStep1Desc'))}</p>
          ${session ? `
            <div class="account-oauth-link-row">
              <fluent-button appearance="primary" type="button" class="primary-btn" data-account-oauth-open>${tr('accounts.oauthOpenLink')}</fluent-button>
              <fluent-button appearance="transparent" type="button" class="ghost-btn" data-account-oauth-copy>${tr('accounts.oauthCopyLink')}</fluent-button>
            </div>
          ` : `
            <fluent-button appearance="primary" type="button" class="primary-btn" data-account-oauth-start="${escapeHtml(currentProvider)}" ${appState().oauthLoading ? 'disabled' : ''}>
              ${appState().oauthLoading ? tr('accounts.oauthStarting') : tr(isEditing ? 'accounts.oauthRestart' : 'accounts.oauthStart')}
            </fluent-button>
          `}
        </div>
        ${session ? `
          <div class="account-oauth-step account-oauth-step-secondary">
            <strong>${escapeHtml(tr('accounts.oauthStep2'))}</strong>
            <p class="muted tiny">${escapeHtml(tr('accounts.oauthStep2Desc'))}</p>
            ${currentProvider === 'codex' ? `
              <div class="notice warn" style="margin:4px 0 8px">
                <span class="tiny">${escapeHtml(tr('accounts.codexOauthLocalhostNotice'))}</span>
              </div>
            ` : ''}
            <input name="redirectUrl" type="password" required placeholder="${escapeHtml(tr('accounts.oauthUrlPlaceholder'))}" class="account-oauth-redirect-input" spellcheck="false" autocomplete="off" autocapitalize="off" />
            <p class="muted tiny">${escapeHtml(tr(currentProvider === 'antigravity' ? 'accounts.oauthCodeHint' : 'accounts.oauthUrlHint'))}</p>
            ${isEditing ? `<input type="hidden" name="oauthAccountId" value="${escapeHtml(editing.id)}" />` : ''}
          </div>
        ` : ''}
      </div>
    `;
  } else if (simpleModeActive) {
    credentialInputsHtml = `<div class="form-grid account-simple-fields">${simpleFieldsHtml}</div>`;
  } else {
    credentialInputsHtml = `<label class="field field-wide"><span>${tr('accounts.modeJson')}</span>
        <textarea name="credentialJson" rows="4" spellcheck="false" autocomplete="off" placeholder='{"apiKey":"sk-..."}'></textarea>
      </label>`;
  }

  const accountDraftKey = `account:${editing?.id || 'new'}`;
  const identityDetails = inline && hasDirectory(appState()) && editing.name;
  const form = `<form class="management-form account-form" data-account-form aria-busy="${Boolean(appState().accountsSaving || appState().oauthLoading)}" data-account-mode="${escapeHtml(effectiveMode)}" data-draft-key="${escapeHtml(accountDraftKey)}">
    <fieldset class="account-credential-fields"${appState().accountsSaving || appState().oauthLoading ? ' disabled' : ''}>
    ${browserLogin && inline ? '' : `<div class="form-section-head">
      <div>${isEditing && !browserLogin ? `<p class="muted tiny">${tr('accounts.credentialKeepHint')}</p>` : ''}</div>
      ${browserLogin ? '' : `<div class="account-form-head-actions">
        <div class="mode-toggle-group">
          <fluent-button appearance="transparent" type="button" class="ghost-btn ${simpleModeActive ? 'active' : ''}" data-account-mode="simple">${tr('accounts.modeSimple')}</fluent-button>
          <fluent-button appearance="transparent" type="button" class="ghost-btn ${!simpleModeActive ? 'active' : ''}" data-account-mode="json">${tr('accounts.modeJson')}</fluent-button>
        </div>
      </div>`}
    </div>`}
    ${identityDetails ? `<details data-row-key="account-identity"><summary>${escapeHtml(editing.name)}</summary>` : ''}
    <div class="form-grid">
      ${providerSelectHtml}
      <fluent-text-input class="field" name="name" required value="${accountField(editing, 'name')}" placeholder="${escapeHtml(currentProvider)}-1" maxlength="128">${tr('accounts.name')}</fluent-text-input>
      <fluent-text-input class="field field-wide" name="label" value="${accountField(editing, 'label')}" maxlength="256">${tr('accounts.label')}</fluent-text-input>
      ${isEditing ? `
      <label class="check-row field-wide">
        <input name="enabled" type="checkbox" ${editing?.enabled !== false ? 'checked' : ''} />
        <span>${tr('accounts.enabled')}</span>
      </label>` : ''}
    </div>
    ${identityDetails ? '</details>' : ''}
    ${credentialInputsHtml}
    ${!isEditing && appState().authorization?.capabilities?.accountProbes ? `<label class="check-row">
      <fluent-switch data-new-account-quota ${appState().newAccountQuota ? 'checked' : ''}></fluent-switch>
      <span>${tr('accounts.quota')}</span></label>` : ''}
    ${browserLogin && !appState().authorization?.capabilities?.accountProbes ? `
    <div class="account-disclaimer-box">
      <div class="account-disclaimer-head">
        <span class="account-disclaimer-icon">${uiIcon('warning')}</span>
        <strong>${escapeHtml(tr('accounts.disclaimerTitle'))}</strong>
      </div>
      <p class="account-disclaimer-text">${escapeHtml(tr('accounts.disclaimerText'))}</p>
      ${!isEditing ? `
      <label class="check-row account-disclaimer-check">
        <input name="disclaimerAgree" type="checkbox" required />
        <span>${escapeHtml(tr('accounts.disclaimerAgree'))}</span>
      </label>` : ''}
    </div>` : ''}
    ${appState().accountFormError ? `<p class="form-error account-form-error" role="alert">${escapeHtml(appState().accountFormError)}</p>` : ''}
    ${inline ? '' : `<div class="drawer-actions management-form-actions">
      <fluent-button appearance="transparent" type="button" class="ghost-btn" data-account-reset>${tr('actions.cancel')}</fluent-button>
      <fluent-button appearance="primary" type="submit" class="primary-btn" ${appState().accountsSaving ? 'disabled' : ''}>
        ${appState().accountsSaving ? tr('actions.saving') : tr('actions.save')}
      </fluent-button>
    </div>`}
    </fieldset>
  </form>`;

  return form;
}
