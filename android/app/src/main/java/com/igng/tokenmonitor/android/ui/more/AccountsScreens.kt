package com.igng.tokenmonitor.android.ui.more

import androidx.compose.material3.MaterialTheme
import androidx.compose.foundation.lazy.items
import androidx.compose.ui.res.stringResource
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.supportsAccountProbes
import com.igng.tokenmonitor.android.data.model.validAccountId
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import com.igng.tokenmonitor.android.ui.components.PageHeading
import com.igng.tokenmonitor.android.ui.components.OptionGroup
import com.igng.tokenmonitor.android.ui.theme.*
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.HubAccountDto
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.components.AccountLimitDetailsBody
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.FormDialog
import com.igng.tokenmonitor.android.ui.components.IconAction
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.Busy
import com.igng.tokenmonitor.android.ui.components.FormField
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiListOverscroll
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

/** Only write-only provider fields belong here. Probe settings use a separate PATCH. */
internal object AccountCredentials {
  /** Providers whose credential is obtained by a Hub-side OAuth dance, not typed. */
  val oauthProviders = setOf("codex", "antigravity")

  private val fields: Map<String, List<Field>> = mapOf(
    "gemini" to listOf(Field("accessToken", R.string.probe_access), Field("refreshToken", R.string.probe_renew)),
    "warp" to listOf(Field("apiKey", "API Key")),
    "claude" to listOf(Field("accessToken", R.string.probe_access), Field("refreshToken", R.string.probe_renew)),
    "codex" to listOf(Field("accessToken", R.string.probe_access), Field("refreshToken", R.string.probe_renew)),
    "opencode" to listOf(Field("apiKey", "API Key"), Field("cookie", "Cookie")),
    "cursor" to listOf(Field("cookie", "Cookie")),
    "antigravity" to listOf(Field("csrfToken", "CSRF Token"), Field("endpoint", R.string.probe_endpoint)),
    "kimi" to listOf(Field("apiKey", "API Key"), Field("webAccessToken", R.string.probe_web_token)),
    "grok" to listOf(Field("accessToken", R.string.probe_access)),
    "copilot" to listOf(Field("accessToken", R.string.probe_access), Field("enterpriseHost", R.string.probe_host)),
    "commandcode" to listOf(Field("apiKey", "API Key"), Field("cookie", "Cookie")),
    "mimo" to listOf(Field("serviceToken", "serviceToken"), Field("userId", R.string.probe_user), Field("cookie", "Cookie")),
    "zai" to listOf(Field("apiKey", "API Key"), Field("region", R.string.probe_region)),
    "zaiteam" to listOf(Field("apiKey", "API Key"), Field("org", R.string.probe_org), Field("project", R.string.probe_project)),
    "kiro" to listOf(Field("accessToken", R.string.probe_access)),
    "qoder" to listOf(Field("cookie", "Cookie"), Field("site", R.string.probe_site)),
    "qodercn" to listOf(Field("cookie", "Cookie"), Field("site", R.string.probe_site)),
    "deepseek" to listOf(Field("apiKey", "API Key")),
    "openrouter" to listOf(Field("apiKey", "API Key")),
    "minimax" to listOf(Field("apiKey", "API Key")),
    "volcengine" to listOf(
      Field("accessKeyId", "AccessKeyId"),
      Field("secretAccessKey", "SecretAccessKey"),
      Field("apiKey", "API Key"),
      Field("region", R.string.probe_region)
    ),
    "ollama" to listOf(Field("cookie", "Cookie")),
    "thirdparty" to listOf(
      Field("adapter", R.string.probe_adapter),
      Field("baseUrl", "Base URL"),
      Field("apiKey", "API Key")
    )
  )

  /** Providers the picker offers; the union of the field table and the OAuth set. */
  val providers: List<String> = (fields.keys + oauthProviders).sorted()

  fun fieldsFor(provider: String): List<Field> = fields[provider].orEmpty()

  /** Providers with a free-form single field, used as the fallback for unknown ids. */
  fun fallbackFieldsFor(provider: String): List<Field> = listOf(Field("apiKey", "API Key"))

  data class Field(val key: String, val label: String, val resource: Int? = null) {
    constructor(key: String, resource: Int) : this(key, "", resource)
  }
}

@Composable
internal fun AccountSegments(health: Boolean, onSwitch: () -> Unit) {
  OptionGroup(
    listOf(stringResource(R.string.probe_accounts), stringResource(R.string.probe_health)),
    if (health) 1 else 0,
    { if ((it == 1) != health) onSwitch() },
    Modifier.fillMaxWidth().padding(horizontal = Space.l, vertical = Space.s)
  )
}

@Composable
fun AccountsScreen(
  state: HubUiState, viewModel: HubViewModel, onHealth: () -> Unit,
  onProfiles: () -> Unit, onConfigure: (String) -> Unit
) {
  val owner = state.authorization?.let { it.authenticated && it.capabilities.hubAccounts != false } == true
  val supported = state.authorization.supportsAccountProbes
  val rows = state.accounts
  val creating = state.accountEditorTarget == ""
  var deleting by remember { mutableStateOf<HubAccountDto?>(null) }
  LaunchedEffect(owner) { if (owner) viewModel.refreshAccounts() }
  Column(Modifier.fillMaxSize()) {
    PageHeading(stringResource(R.string.probe_accounts), trailing = {
      if (owner) IconAction(Symbols.ArrowSync, stringResource(R.string.probe_reload), {
        viewModel.refreshAccounts()
      })
    })
    AccountSegments(false, onHealth)
    LazyColumn(
      Modifier.fillMaxSize(),
      overscrollEffect = rememberCouiListOverscroll(),
      contentPadding = PaddingValues(start = Space.l, end = Space.l, bottom = Space.xxxl + LocalFloatingNavigationInset.current),
      verticalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      item {
        if (state.management == ManagementCapabilities.Failed || state.management == ManagementCapabilities.Loading) {
          ManagementStatus(state.management, viewModel::retryManagementCapabilities)
        }
        if (owner) {
          AppCard {
            Text(stringResource(R.string.probe_accounts) + " · " + rows.size, style = MaterialTheme.typography.titleLarge)
            if (supported) {
              Text(stringResource(R.string.probe_quota) + " · " + rows.count { it.quotaProbeEnabled })
              Text(stringResource(R.string.probe_fingerprint) + " · " + rows.count { it.fingerprintProbeEnabled })
              Text(stringResource(R.string.probe_alerts) + " · " + state.accountAlerts.size)
            }
            ActionButton(stringResource(R.string.probe_add), { viewModel.openAccountEditor("") }, leadingIcon = Symbols.Add,
              enabled = !state.accountBusy && state.accountEditorTarget == null)
          }
        }
        if ((state.management as? ManagementCapabilities.Ready)?.fingerprints == true) {
          ActionButton(stringResource(R.string.fingerprints_title), onProfiles, variant = ActionStyle.Quiet)
        }
        if (state.accountsLoading || state.accountBusy) Busy()
        state.accountsError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        if (rows.isEmpty() && !state.accountsLoading && state.management is ManagementCapabilities.Ready) {
          Text(stringResource(if (owner) R.string.probe_empty else R.string.probe_signin))
        }
      }
      if (owner) items(rows, key = { it.id }) { account ->
        AppCard {
          Text(account.displayTitle(), style = MaterialTheme.typography.titleMedium)
          Text(account.provider + " · " + account.status.orEmpty())
          if (supported) {
            AccountWarnings(account.id, state, viewModel)
            Text(stringResource(R.string.probe_quota) + " · " +
              if (account.quotaProbeEnabled) account.status.orEmpty() else stringResource(R.string.probe_off))
          }
          account.limits?.let { AccountLimitDetailsBody(it) }
          if (supported) FingerprintSummary(account)
          Row(horizontalArrangement = Arrangement.spacedBy(Space.s)) {
            ActionButton(stringResource(R.string.probe_configure), { onConfigure(account.id) },
              enabled = validAccountId(account.id) && !state.accountBusy &&
                (state.accountEditorTarget == null || state.accountEditorTarget == account.id))
            ActionButton(stringResource(R.string.probe_delete), { deleting = account }, variant = ActionStyle.Quiet,
              enabled = !state.accountBusy && state.accountEditorTarget == null)
          }
        }
      }
    }
  }
  deleting?.let { account ->
    FormDialog(onDismissRequest = { deleting = null }, title = stringResource(R.string.probe_delete),
      confirmText = stringResource(R.string.probe_delete), dismissText = stringResource(R.string.probe_cancel),
      onConfirm = { deleting = null; viewModel.deleteAccount(account.id) }) {
      Text(account.displayTitle())
    }
  }
  if (creating && owner) CredentialEditor(null, state, viewModel)
}

internal fun HubAccountDto.displayTitle() = listOf(label, name, accountEmail, provider)
  .firstOrNull { !it.isNullOrBlank() }.orEmpty()

@Composable
internal fun CredentialEditor(
  existing: HubAccountDto?, state: HubUiState, viewModel: HubViewModel
) {
  AccountEditorDialog(
    existing = existing,
    credentials = viewModel.accountDraft,
    onDismiss = viewModel::closeAccountEditor,
    onSave = { provider, name, label, credential ->
      viewModel.saveAccount(existing?.id, provider, name, label, existing?.enabled ?: true, credential)
    },
    onStartOAuth = { viewModel.startOAuth(it) },
    onExchangeOAuth = { sessionId, pasted, name, label ->
      viewModel.exchangeOAuth(sessionId, pasted, name, label, existing?.id)
    },
    onClearOAuth = viewModel::clearOAuthSession,
    onClearCredential = existing?.let { account ->
      { viewModel.clearAccountCredential(account.id) }
    },
    busy = state.accountBusy, error = state.accountsError,
    oauthSession = state.oauthSession
  )
}

/**
 * Create/edit dialog.  A credential is typed into local state and handed to the
 * callback as a [JsonObject]; it is never stored in [HubUiState], because the Hub
 * does not return one and a client that kept its own copy would be holding plaintext
 * it cannot refresh or reconcile.
 */
@Composable
internal fun AccountEditorDialog(
  credentials: com.igng.tokenmonitor.android.ui.AccountDraft,
  existing: HubAccountDto?,
  onDismiss: () -> Unit,
  onSave: (provider: String, name: String?, label: String?, credential: JsonObject?) -> Unit,
  onStartOAuth: (String) -> Unit,
  onExchangeOAuth: (sessionId: String, pasted: String, name: String?, label: String?) -> Unit,
  onClearOAuth: () -> Unit,
  onClearCredential: (() -> Unit)?,
  busy: Boolean, error: String?,
  oauthSession: com.igng.tokenmonitor.android.data.model.OAuthStartDto?
) {
  val colors = MaterialTheme.colorScheme
  val uriHandler = LocalUriHandler.current
  var provider by remember(existing?.id) { mutableStateOf(existing?.provider ?: credentials.provider ?: "claude") }
  var name by remember(existing?.id) { mutableStateOf(credentials.name ?: existing?.name.orEmpty()) }
  var label by remember(existing?.id) { mutableStateOf(credentials.label ?: existing?.label.orEmpty()) }
  val fields = remember(provider) {
    AccountCredentials.fieldsFor(provider).ifEmpty { AccountCredentials.fallbackFieldsFor(provider) }
  }
  // Keep sensitive fields in memory across folding and rotation. Never put them in a Bundle.
  val values = remember(credentials, provider) { mutableStateOf(credentials.values) }
  var pasted by remember(credentials, provider, oauthSession?.sessionId) { mutableStateOf(credentials.paste) }
  val isOauth = AccountCredentials.oauthProviders.contains(provider)
  val needsCredential = !isOauth && existing == null
  val credentialFilled = values.value.values.any { it.isNotBlank() }
  val valid = provider.isNotBlank() && (!needsCredential || credentialFilled)

  FormDialog(
    onDismissRequest = onDismiss,
    title = stringResource(if (existing == null) R.string.probe_add else R.string.probe_credentials),
    subtitle = if (isOauth) {
      stringResource(R.string.probe_oauth_help)
    } else {
      stringResource(R.string.probe_secret_help)
    },
    // The account is created by the *exchange* for an OAuth provider: posting a null
    // credential would leave a configured-but-empty account behind.
    confirmText = if (isOauth) null else stringResource(if (existing == null) R.string.probe_add else R.string.probe_save),
    onConfirm = if (!busy && !isOauth && valid) {
      {
        onSave(
          provider,
          name.ifBlank { null },
          label.ifBlank { null },
          buildJsonObject {
            values.value.forEach { (key, value) ->
              if (value.isNotBlank()) put(key, JsonPrimitive(value.trim()))
            }
          }
        )
      }
    } else {
      null
    },
    dismissText = stringResource(R.string.probe_cancel)
  ) {
    Column(
      Modifier.fillMaxWidth(),
      verticalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      error?.let { Text(it, color = colors.error) }
      if (busy) Busy()
      if (existing == null) {
        Text(stringResource(R.string.probe_create_hint))
        AccountProviderPicker(selected = provider, onSelect = {
          if (!busy && it != provider) {
            credentials.clear()
            onClearOAuth()
            provider = it
            credentials.provider = it
          }
        })
      } else {
        Text(
          stringResource(R.string.probe_provider) + " · " + existing.provider,
          style = MaterialTheme.typography.bodyMedium,
          color = colors.onSurfaceVariant
        )
      }
      FormField(value = name, enabled = !busy, onValueChange = { name = it; credentials.name = it }, label = stringResource(R.string.probe_name))
      FormField(value = label, enabled = !busy, onValueChange = { label = it; credentials.label = it }, label = stringResource(R.string.probe_label))
      if (isOauth) {
        if (existing != null) {
          Text(stringResource(R.string.probe_reauth))
          // The Hub never echoes a credential, so the best this can show is whether
          // one is stored — which is the question "am I still authorized?".
          val configured = existing.credentialConfigured
          Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
              Text(
                when (configured) {
                  false -> stringResource(R.string.probe_missing)
                  null -> stringResource(R.string.probe_unverified)
                  else -> stringResource(R.string.probe_configured)
                },
                style = MaterialTheme.typography.bodySmall,
                color = if (configured == false) colors.warning else colors.onSurface
              )
              existing.credentialMetadata?.let { metadata ->
                val identity = listOfNotNull(
                  existing.accountEmail?.takeIf { it.isNotBlank() },
                  metadata["accountId"]?.let { it.toString().trim('"').takeIf { text -> text.isNotBlank() } }
                ).joinToString(" · ")
                if (identity.isNotBlank()) {
                  Text(identity, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
                }
              }
            }
            if (onClearCredential != null) {
              ActionButton(
                label = stringResource(R.string.probe_clear),
                onClick = onClearCredential, enabled = !busy,
                variant = ActionStyle.Outline
              )
            }
          }
        }
        ActionButton(
          label = if (oauthSession != null) stringResource(R.string.probe_restart) else stringResource(R.string.probe_start),
          enabled = !busy,
          onClick = {
            // A fresh sign-in invalidates the previous session; keeping its paste buffer
            // would let the next 完成登录 exchange a code that was never issued by it.
            credentials.paste = ""
            pasted = ""
            onStartOAuth(provider)
          },
          variant = ActionStyle.Subtle
        )
        oauthSession?.let { session ->
          if (session.authUrl?.startsWith("https://") == true) {
            ActionButton(
              label = stringResource(R.string.probe_authorize),
              onClick = { uriHandler.openUri(session.authUrl.orEmpty()) },
              variant = ActionStyle.Quiet
            )
          }
          FormField(
            value = pasted, isPassword = true,
            onValueChange = { credentials.paste = it; pasted = it },
            label = stringResource(R.string.probe_callback)
          )
          ActionButton(
            label = stringResource(R.string.probe_finish),
            onClick = {
              val sessionId = session.sessionId
              if (!sessionId.isNullOrBlank() && pasted.isNotBlank()) {
                onExchangeOAuth(sessionId, pasted, name.ifBlank { null }, label.ifBlank { null })
              }
            },
            enabled = !busy && !session.sessionId.isNullOrBlank() && pasted.isNotBlank()
          )
        }
      } else {
        fields.forEach { field ->
          FormField(
            value = values.value[field.key].orEmpty(),
            onValueChange = { next ->
              values.value = values.value + (field.key to next)
              credentials.values = values.value
            },
            label = field.resource?.let { stringResource(it) } ?: field.label,
            enabled = !busy,
            isPassword = field.key !in setOf("adapter", "baseUrl", "endpoint", "region", "org", "project", "site", "enterpriseHost"),
            keyboardType = KeyboardType.Text
          )
        }
        if (needsCredential && !credentialFilled) {
          Text(
            stringResource(R.string.probe_required),
            style = MaterialTheme.typography.labelSmall,
            color = colors.error
          )
        }
      }
    }
  }
}


@Composable
private fun AccountProviderPicker(selected: String, onSelect: (String) -> Unit) {
  val colors = MaterialTheme.colorScheme
  Text(
    stringResource(R.string.probe_provider),
    style = MaterialTheme.typography.bodySmall,
    fontWeight = FontWeight.SemiBold,
    color = colors.onSurfaceVariant
  )
  Spacer(Modifier.height(Space.xs))
  Column(
    Modifier
      .fillMaxWidth()
      .heightIn(max = 220.dp)
      .verticalScroll(rememberScrollState())
  ) {
    AccountCredentials.providers.forEach { provider ->
      com.igng.tokenmonitor.android.ui.components.ChoiceRow(
        selected = provider == selected,
        onSelect = { onSelect(provider) },
        label = provider
      )
    }
  }
}
