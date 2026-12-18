package com.igng.tokenmonitor.android.ui.more

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.HubAccountDto
import com.igng.tokenmonitor.android.data.model.SubscriptionDto
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.components.AccountLimitDetailsBody
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.FormDialog
import com.igng.tokenmonitor.android.ui.components.IconAction
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.DataRow
import com.igng.tokenmonitor.android.ui.components.Busy
import com.igng.tokenmonitor.android.ui.components.OptionGroup
import com.igng.tokenmonitor.android.ui.components.FormField
import com.igng.tokenmonitor.android.ui.components.SwitchRow
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.formatRelativeTime
import com.igng.tokenmonitor.android.ui.components.limitAccountDisplayName
import com.igng.tokenmonitor.android.ui.components.listGroupPosition
import com.igng.tokenmonitor.android.ui.components.rememberScrolledFlag
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.coui.CouiIndicatorGlyph
import com.igng.tokenmonitor.android.ui.theme.coui.CouiIndicatorIcon
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageScaffold
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageSubtitle
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.couiScroll
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiContentPadding
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiListOverscroll
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

// ─── Hub account management ────────────────────────────────────────────────
//
// The client used to be a read-only mirror of quota: `LimitsUi` rendered the
// provider rows that ride on the stats snapshot, and everything that produces them —
// adding an account, pasting a cookie, starting an OAuth sign-in, forcing a refresh —
// existed only on the web.  That made the phone a viewer for a thing you configure on
// another device.
//
// Credential handling mirrors the Hub contract rather than inventing a client-side
// model: the field set is provider-specific (`docs/API.md` "The credential shape is
// provider-specific"), the Hub never echoes a credential back, and so nothing here
// holds one across a recomposition any longer than the dialog that is being typed into.

/**
 * Per-provider credential fields, in the order the web field editor shows them.
 *
 * This table is a deliberate copy of `src/shared-ui/views/accounts.js`'s simple-mode
 * field sets.  It is not generated from the Hub, because the Hub accepts any object and
 * the *shape* is a UI decision; the two lists have to be kept in step by hand, and
 * saying so here is cheaper than discovering it as a silent mismatch.
 */
internal object AccountCredentials {
  /** Providers whose credential is obtained by a Hub-side OAuth dance, not typed. */
  val oauthProviders = setOf("codex", "antigravity")

  /** Providers the web warns about before adding (token handling risks the account). */
  val riskNoticeProviders = setOf("claude", "codex", "antigravity", "gemini")

  private val fields: Map<String, List<Field>> = mapOf(
    "claude" to listOf(Field("accessToken", "访问令牌"), Field("refreshToken", "刷新令牌")),
    "codex" to listOf(Field("accessToken", "访问令牌"), Field("refreshToken", "刷新令牌")),
    "opencode" to listOf(Field("apiKey", "API Key"), Field("cookie", "Cookie")),
    "cursor" to listOf(Field("cookie", "Cookie")),
    "antigravity" to listOf(Field("csrfToken", "CSRF Token"), Field("endpoint", "端点")),
    "kimi" to listOf(Field("apiKey", "API Key"), Field("webAccessToken", "Web 访问令牌")),
    "grok" to listOf(Field("accessToken", "访问令牌")),
    "copilot" to listOf(Field("accessToken", "访问令牌"), Field("enterpriseHost", "企业主机")),
    "commandcode" to listOf(Field("apiKey", "API Key"), Field("cookie", "Cookie")),
    "mimo" to listOf(Field("serviceToken", "serviceToken"), Field("userId", "用户 ID"), Field("cookie", "Cookie")),
    "zai" to listOf(Field("apiKey", "API Key"), Field("region", "区域")),
    "zaiteam" to listOf(Field("apiKey", "API Key"), Field("org", "组织"), Field("project", "项目")),
    "kiro" to listOf(Field("accessToken", "访问令牌")),
    "qoder" to listOf(Field("cookie", "Cookie"), Field("site", "站点（global / cn）")),
    "qodercn" to listOf(Field("cookie", "Cookie"), Field("site", "站点（global / cn）")),
    "deepseek" to listOf(Field("apiKey", "API Key")),
    "openrouter" to listOf(Field("apiKey", "API Key")),
    "minimax" to listOf(Field("apiKey", "API Key")),
    "volcengine" to listOf(
      Field("accessKeyId", "AccessKeyId"),
      Field("secretAccessKey", "SecretAccessKey"),
      Field("apiKey", "API Key"),
      Field("region", "区域")
    ),
    "ollama" to listOf(Field("cookie", "Cookie")),
    "thirdparty" to listOf(
      Field("adapter", "适配器"),
      Field("baseUrl", "Base URL"),
      Field("apiKey", "API Key")
    )
  )

  /** Providers the picker offers; the union of the field table and the OAuth set. */
  val providers: List<String> = (fields.keys + oauthProviders).sorted()

  fun fieldsFor(provider: String): List<Field> = fields[provider].orEmpty()

  /** Providers with a free-form single field, used as the fallback for unknown ids. */
  fun fallbackFieldsFor(provider: String): List<Field> = listOf(Field("apiKey", "API Key"))

  data class Field(val key: String, val label: String)
}

@Composable
fun AccountsScreen(
  state: HubUiState,
  viewModel: HubViewModel,
  onBack: () -> Unit,
  onHome: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  val owner = state.authorization?.authenticated == true
  LaunchedEffect(owner, state.authorization?.capabilities?.hubAccounts) {
    if (owner && state.authorization?.capabilities?.hubAccounts != false) viewModel.refreshAccounts()
  }
  var editingId by rememberSaveable { mutableStateOf<String?>(null) }
  val editing = state.accounts.firstOrNull { it.id == editingId }
  var creating by rememberSaveable { mutableStateOf(false) }

  val coui = LocalCouiColors.current
  val subtitle = if (owner) "Hub 托管凭据与额度刷新" else "连接 Hub 后管理托管凭据"
  val accounts = state.accounts
  val addButtonRow: @Composable (Modifier) -> Unit = { mod ->
    Row(
      mod.fillMaxWidth(),
      horizontalArrangement = Arrangement.spacedBy(Space.s)
    ) {
      ActionButton(
        label = "添加账号",
        onClick = {
          haptics.perform(HapticEvent.Tap)
          creating = true
        },
        leadingIcon = Symbols.Add
      )
    }
  }
  val renderAccountsBody: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    val isCouiBleed = innerPadding != null
    Column(Modifier.fillMaxSize()) {
      if (!isCouiBleed) {
        if (owner) {
          addButtonRow(
            Modifier.padding(start = Space.l, end = Space.l, top = Space.m, bottom = Space.s)
          )
        }
        state.accountsError?.let { message ->
          AppCard(modifier = Modifier.padding(horizontal = Space.l, vertical = Space.xs)) {
            Text(message, style = MaterialTheme.typography.bodyMedium, color = colors.error)
          }
        }
      }
      when {
        state.accountsLoading && accounts.isEmpty() -> {
          if (innerPadding != null) {
            Column(Modifier.fillMaxSize().couiScroll(rememberScrollState()).padding(innerPadding)) {
              CouiPageSubtitle(subtitle)
              if (owner) addButtonRow(Modifier.padding(horizontal = Space.l, vertical = Space.xs))
              state.accountsError?.let { message ->
                AppCard(modifier = Modifier.padding(horizontal = Space.l, vertical = Space.xs)) {
                  Text(message, style = MaterialTheme.typography.bodyMedium, color = colors.error)
                }
              }
              Row(
                Modifier.padding(Space.l),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Space.s)
              ) {
                Busy(size = 18.dp, strokeWidth = 2.dp)
                Text("正在读取账号…", style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
              }
            }
          } else {
            Row(
              Modifier.padding(Space.l),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(Space.s)
            ) {
              Busy(size = 18.dp, strokeWidth = 2.dp)
              Text("正在读取账号…", style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
            }
          }
        }
        accounts.isEmpty() -> {
          if (innerPadding != null) {
            Column(Modifier.fillMaxSize().couiScroll(rememberScrollState()).padding(innerPadding)) {
              CouiPageSubtitle(subtitle)
              if (owner) addButtonRow(Modifier.padding(horizontal = Space.l, vertical = Space.xs))
              state.accountsError?.let { message ->
                AppCard(modifier = Modifier.padding(horizontal = Space.l, vertical = Space.xs)) {
                  Text(message, style = MaterialTheme.typography.bodyMedium, color = colors.error)
                }
              }
              EmptyState(
                title = "还没有配额账号",
                text = if (owner) {
                  "添加一个账号后，Hub 会按它自己的节奏抓取额度，这个页面和「服务状态」都会显示结果。"
                } else {
                  "请先连接 Hub 并登录。"
                },
                icon = Symbols.Wallet
              )
            }
          } else {
            EmptyState(
              title = "还没有配额账号",
              text = if (owner) {
                "添加一个账号后，Hub 会按它自己的节奏抓取额度，这个页面和「服务状态」都会显示结果。"
              } else {
                "请先连接 Hub 并登录。"
              },
              icon = Symbols.Wallet
            )
          }
        }
        else -> {
          val listPadding = if (innerPadding != null) {
            rememberCouiContentPadding(innerPadding, start = Space.l, end = Space.l, top = 2.dp, bottom = Space.xxxl)
          } else {
            PaddingValues(
              start = Space.l,
              end = Space.l,
              top = Space.xs,
              bottom = Space.xxxl
            )
          }
          LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize(),
            overscrollEffect = rememberCouiListOverscroll(),
            contentPadding = listPadding,
            verticalArrangement = Arrangement.spacedBy(Space.m)
          ) {
            if (isCouiBleed) {
              item(key = "accounts-subtitle") {
                CouiPageSubtitle(subtitle, horizontalPadding = 8.dp)
              }
              if (owner) {
                item(key = "accounts-add") {
                  addButtonRow(Modifier)
                }
              }
              state.accountsError?.let { message ->
                item(key = "accounts-error") {
                  AppCard {
                    Text(message, style = MaterialTheme.typography.bodyMedium, color = colors.error)
                  }
                }
              }
            }
            itemsIndexed(accounts, key = { _, account -> account.id }) { _, account ->
              AccountCard(
                account = account,
                isOwner = owner,
                onRefresh = {
                  haptics.perform(HapticEvent.Refresh)
                  viewModel.refreshAccountQuota(account.id)
                },
                onToggleEnabled = { enabled ->
                  haptics.perform(HapticEvent.Selection)
                  viewModel.saveAccount(
                    accountId = account.id,
                    provider = account.provider,
                    name = account.name,
                    label = account.label,
                    enabled = enabled,
                    credential = null
                  )
                },
                onEdit = {
                  haptics.perform(HapticEvent.Tap)
                  editingId = account.id
                },
                onDelete = {
                  haptics.perform(HapticEvent.Error)
                  viewModel.deleteAccount(account.id)
                }
              )
            }
          }
        }
      }
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = "配额账号",
      scrollState = listState,
      onBack = {
        haptics.perform(HapticEvent.Tap)
        onBack()
      },
      onHome = onHome,
      actions = {
        IconAction(
          icon = Symbols.ArrowSync,
          contentDescription = "刷新账号列表",
          onClick = {
            haptics.perform(HapticEvent.Refresh)
            viewModel.refreshAccounts()
          },
          tint = colors.onSurface
        )
      },
      content = renderAccountsBody
    )
  } else {
    Column(Modifier.fillMaxSize()) {
      DetailBar(
        title = "配额账号",
        subtitle = subtitle,
        onBack = {
          haptics.perform(HapticEvent.Tap)
          onBack()
        },
        onHome = onHome,
        scrolled = scrolled,
        actions = {
          IconAction(
            icon = Symbols.ArrowSync,
            contentDescription = "刷新账号列表",
            onClick = {
              haptics.perform(HapticEvent.Refresh)
              viewModel.refreshAccounts()
            },
            tint = colors.onSurface
          )
        }
      )
      renderAccountsBody(null)
    }
  }

  if (creating || editing != null) {
    AccountEditorDialog(
      existing = editing,
      credentials = viewModel.accountDraft,
      onDismiss = {
        viewModel.clearAccountDraft()
        creating = false
        editingId = null
      },
      onSave = { provider, name, label, credential ->
        viewModel.saveAccount(
          accountId = editing?.id,
          provider = provider,
          name = name,
          label = label,
          enabled = editing?.enabled ?: true,
          credential = credential
        )
        viewModel.clearAccountDraft()
        creating = false
        editingId = null
      },
      onStartOAuth = { provider -> viewModel.startOAuth(provider) },
      // The exchange must target the account being edited, or "finish login" would
      // post a new account and the Hub would reject it as a duplicate.
      onExchangeOAuth = { sessionId, pasted, name, label ->
        viewModel.exchangeOAuth(sessionId, pasted, name, label, editing?.id)
      },
      onClearOAuth = { viewModel.clearOAuthSession() },
      onClearCredential = editing?.let { account ->
        { viewModel.clearAccountCredential(account.id) }
      },
      oauthSession = state.oauthSession
    )
  }
}

@Composable
private fun AccountCard(
  account: HubAccountDto,
  isOwner: Boolean,
  onRefresh: () -> Unit,
  onToggleEnabled: (Boolean) -> Unit,
  onEdit: () -> Unit,
  onDelete: () -> Unit
) {
  val colors = MaterialTheme.colorScheme
  var confirmDelete by remember(account.id) { mutableStateOf(false) }
  val display = limitAccountDisplayName(
    com.igng.tokenmonitor.android.data.model.LimitProviderDto(
      provider = account.provider,
      accountLabel = account.label,
      accountName = account.accountName,
      accountEmail = account.accountEmail
    )
  )
  val status = account.status?.lowercase()
  val statusLabel = when {
    !account.enabled -> "已禁用"
    status == "ok" -> "正常"
    status == "refreshing" || status == "pending" -> "刷新中"
    status == "unauthorized" -> "需要重新授权"
    status == "ratelimited" -> "触发限流"
    status == "notconfigured" -> "未配置凭据"
    !status.isNullOrBlank() -> status
    else -> "未知"
  }
  AppCard {
    DataRow(
      primary = display,
      secondary = listOfNotNull(
        account.provider,
        account.plan?.takeIf { it.isNotBlank() },
        account.name?.takeIf { it.isNotBlank() }
      ).joinToString(" · "),
      tertiary = account.lastSuccessAt?.let { "最近成功 ${formatRelativeTime(it)}" }
        ?: account.lastError?.let { "上次失败：$it" },
      trailing = {
        Row(verticalAlignment = Alignment.CenterVertically) {
          Text(
            statusLabel,
            style = MaterialTheme.typography.bodySmall,
            fontWeight = FontWeight.SemiBold,
            color = when {
              status == "ok" && account.enabled -> colors.success
              !account.enabled -> colors.onSurfaceVariant
              else -> colors.warning
            }
          )
          Spacer(Modifier.width(Space.xs))
          IconAction(
            icon = Symbols.ArrowSync,
            contentDescription = "立即刷新 $display 的额度",
            onClick = onRefresh,
            tint = colors.primary,
            targetSize = 40.dp,
            iconSize = 18.dp
          )
        }
      },
      contentPadding = 0.dp
    )
    if (isOwner) {
      Spacer(Modifier.height(Space.s))
      Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
          Text("启用", style = MaterialTheme.typography.bodyMedium, color = colors.onSurface)
          Text(
            "关闭后 Hub 不再抓取这个账号的额度。",
            style = MaterialTheme.typography.labelSmall,
            color = colors.onSurfaceVariant
          )
        }
        SwitchRow(
          checked = account.enabled,
          onCheckedChange = onToggleEnabled,
          label = "启用 ${display}"
        )
      }
      Spacer(Modifier.height(Space.s))
      Row(horizontalArrangement = Arrangement.spacedBy(Space.s)) {
        ActionButton(
          label = "编辑凭据",
          onClick = onEdit,
          variant = ActionStyle.Subtle
        )
        ActionButton(
          label = if (confirmDelete) "确认删除" else "删除",
          onClick = {
            if (confirmDelete) onDelete() else confirmDelete = true
          },
          variant = if (confirmDelete) ActionStyle.Filled else ActionStyle.Outline
        )
      }
    }
    account.limits?.let { provider ->
      Spacer(Modifier.height(Space.m))
      AccountLimitDetailsBody(
        provider = provider,
        modifier = Modifier
          .clip(GroupShapes.controlCorner)
          .background(colors.surfaceContainerHighest)
          .padding(Space.m)
      )
    }
  }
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
  oauthSession: com.igng.tokenmonitor.android.data.model.OAuthStartDto?
) {
  val colors = MaterialTheme.colorScheme
  val uriHandler = LocalUriHandler.current
  var provider by rememberSaveable(existing?.id) { mutableStateOf(existing?.provider ?: "claude") }
  var name by rememberSaveable(existing?.id) { mutableStateOf(existing?.name.orEmpty()) }
  var label by rememberSaveable(existing?.id) { mutableStateOf(existing?.label.orEmpty()) }
  val fields = remember(provider) {
    AccountCredentials.fieldsFor(provider).ifEmpty { AccountCredentials.fallbackFieldsFor(provider) }
  }
  // Keep sensitive fields in memory across folding and rotation. Never put them in a Bundle.
  val values = remember(credentials, provider) { mutableStateOf(credentials.values) }
  var pasted by remember(credentials, provider) { mutableStateOf(credentials.paste) }
  val isOauth = AccountCredentials.oauthProviders.contains(provider)
  val needsCredential = !isOauth && existing == null
  val credentialFilled = values.value.values.any { it.isNotBlank() }
  val valid = provider.isNotBlank() && (!needsCredential || credentialFilled)

  FormDialog(
    onDismissRequest = onDismiss,
    title = if (existing == null) "添加配额账号" else "编辑 ${existing.provider} 账号",
    subtitle = if (isOauth) {
      "该提供商走 Hub 侧 OAuth：先点「开始登录」，在浏览器完成，再把回调地址粘回来。"
    } else {
      "凭据只会发给 Hub 加密保存，响应里不会回传，所以编辑时需要重新粘贴。"
    },
    // The account is created by the *exchange* for an OAuth provider: posting a null
    // credential would leave a configured-but-empty account behind.
    confirmText = if (isOauth) null else if (existing == null) "添加" else "保存",
    onConfirm = if (!isOauth && valid) {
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
    dismissText = "取消"
  ) {
    Column(
      Modifier.fillMaxWidth(),
      verticalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      if (existing == null) {
        AccountProviderPicker(selected = provider, onSelect = {
          if (it != provider) {
            credentials.clear()
            onClearOAuth()
            provider = it
          }
        })
      } else {
        Text(
          "提供商：${existing.provider}",
          style = MaterialTheme.typography.bodyMedium,
          color = colors.onSurfaceVariant
        )
      }
      FormField(value = name, onValueChange = { name = it }, label = "名称（可选）")
      FormField(value = label, onValueChange = { label = it }, label = "展示标签（可选）")
      if (AccountCredentials.riskNoticeProviders.contains(provider)) {
        Text(
          "提示：使用非官方登录凭据可能触发提供商风控，账户存在被限制的风险。",
          style = MaterialTheme.typography.labelSmall,
          color = colors.warning
        )
      }
      if (isOauth) {
        Text(
          if (existing == null) {
            "账号由完成授权时创建：先登录，再把回调地址粘回来并点「完成登录」。"
          } else {
            "该账号已保存凭据。重新登录并粘贴结果即可原地替换，账号本身保留。"
          },
          style = MaterialTheme.typography.labelSmall,
          color = colors.onSurfaceVariant
        )
        if (existing != null) {
          // The Hub never echoes a credential, so the best this can show is whether
          // one is stored — which is the question "am I still authorized?".
          val configured = existing.credentialConfigured
          Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
              Text(
                when (configured) {
                  false -> "未填写凭据 — 请重新登录"
                  null -> "凭据状态未知"
                  else -> "已填写凭据"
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
                label = "清除凭据",
                onClick = onClearCredential,
                variant = ActionStyle.Outline
              )
            }
          }
        }
        ActionButton(
          label = if (oauthSession != null) "重新开始登录" else "开始登录",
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
          if (!session.authUrl.isNullOrBlank()) {
            ActionButton(
              label = "在浏览器打开授权页",
              onClick = { uriHandler.openUri(session.authUrl) },
              variant = ActionStyle.Quiet
            )
          }
          FormField(
            value = pasted,
            onValueChange = { credentials.paste = it; pasted = it },
            label = "粘贴回调地址或授权码",
            supportingText = "完整回调 URL、带查询串的地址、或裸授权码都可以，客户端不解析。"
          )
          ActionButton(
            label = "完成登录",
            onClick = {
              val sessionId = session.sessionId
              if (!sessionId.isNullOrBlank() && pasted.isNotBlank()) {
                onExchangeOAuth(sessionId, pasted, name.ifBlank { null }, label.ifBlank { null })
              }
            },
            enabled = !session.sessionId.isNullOrBlank() && pasted.isNotBlank()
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
            label = field.label,
            isPassword = field.key.contains("token", ignoreCase = true) ||
              field.key.equals("apiKey", ignoreCase = true) ||
              field.key.equals("cookie", ignoreCase = true),
            keyboardType = KeyboardType.Text
          )
        }
        if (needsCredential && !credentialFilled) {
          Text(
            "至少填写一项凭据。",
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
    "提供商",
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

// ─── Subscription ledger ───────────────────────────────────────────────────

private fun intervalLabelZh(interval: String): String = when (interval.lowercase()) {
  "month" -> "按月"
  "year", "annual" -> "按年"
  "week" -> "按周"
  "quarter" -> "按季"
  else -> interval
}

@Composable
fun SubscriptionsScreen(
  state: HubUiState,
  viewModel: HubViewModel,
  onBack: () -> Unit,
  onHome: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  var editingId by rememberSaveable { mutableStateOf<String?>(null) }
  val editing = state.subscriptions.firstOrNull { it.id == editingId }
  var creating by rememberSaveable { mutableStateOf(false) }
  val monthly = remember(state.subscriptions) { monthlyEquivalent(state.subscriptions) }

  val coui = LocalCouiColors.current
  val subtitle = "手工记账的计划价与月度折算"
  val renderSubsList: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    val listPadding = if (innerPadding != null) {
      rememberCouiContentPadding(innerPadding, start = Space.l, end = Space.l, top = 2.dp, bottom = Space.xxxl)
    } else {
      PaddingValues(
        start = Space.l,
        end = Space.l,
        top = Space.m,
        bottom = Space.xxxl
      )
    }
    LazyColumn(
      state = listState,
      modifier = Modifier.fillMaxSize(),
      overscrollEffect = rememberCouiListOverscroll(),
      contentPadding = listPadding,
      verticalArrangement = Arrangement.spacedBy(0.dp)
    ) {
      if (innerPadding != null) {
        item(key = "sub-subtitle") {
          CouiPageSubtitle(subtitle, horizontalPadding = 8.dp)
        }
      }
      item(key = "sub-summary") {
        AppCard(modifier = Modifier.padding(bottom = Space.m)) {
          Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
          ) {
            if (coui != null) {
              CouiIndicatorIcon(glyph = CouiIndicatorGlyph.SubscriptionCalendar, size = 24.dp, dark = coui.isDark)
            }
            Text(
              "月度折算",
              style = MaterialTheme.typography.titleMediumEmphasized,
              color = colors.onSurface
            )
          }
          Spacer(Modifier.height(Space.xs))
          if (monthly.isEmpty()) {
            Text("暂无记录。", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
          } else {
            Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
              monthly.forEach { (currency, total) ->
                Row(
                  Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.SpaceBetween
                ) {
                  Text(currency, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
                  Text(
                    "%.2f".format(total),
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.onSurface
                  )
                }
              }
            }
          }
          Spacer(Modifier.height(Space.m))
          ActionButton(
            label = "添加记录",
            onClick = {
              haptics.perform(HapticEvent.Tap)
              creating = true
            },
            leadingIcon = Symbols.Add
          )
        }
      }
      state.subscriptionsError?.let { message ->
        item(key = "sub-error") {
          AppCard(modifier = Modifier.padding(bottom = Space.m)) {
            Text(message, style = MaterialTheme.typography.bodyMedium, color = colors.error)
            Spacer(Modifier.height(Space.xs))
            Text(
              "如果提示版本冲突，说明另一个客户端刚改过台账；请点右上角刷新后再看。",
              style = MaterialTheme.typography.labelSmall,
              color = colors.onSurfaceVariant
            )
          }
        }
      }
      val rows = state.subscriptions
      if (rows.isEmpty()) {
        item(key = "sub-empty") {
          EmptyState(
            title = "还没有订阅记录",
            text = "计划价与自动续费周期由你自己录入，Hub 全局保存一份。",
            icon = Symbols.Timeline
          )
        }
      } else {
        itemsIndexed(rows, key = { _, subscription -> subscription.id }) { index, subscription ->
          DataRow(
            primary = subscription.plan?.ifBlank { null } ?: subscription.provider ?: "未命名",
            secondary = listOfNotNull(
              subscription.provider,
              subscription.interval?.let { interval ->
                val count = subscription.intervalCount ?: 1
                val label = intervalLabelZh(interval)
                if (count > 1) "$label × $count" else label
              },
              subscription.currency
            ).joinToString(" · "),
            trailingPrimary = subscription.amount?.let { "%.2f".format(it) } ?: "—",
            trailingSecondary = subscription.currency,
            tertiary = subscription.nextRenewalOverride
              ?.let { "下次续费 $it" }
              ?: subscription.startDate?.let { "起始 $it" },
            disclosure = true,
            dividerAbove = index > 0,
            groupPosition = listGroupPosition(index, rows.size),
            onClick = {
              haptics.perform(HapticEvent.Tap)
              editingId = subscription.id
            }
          )
        }
      }
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = "订阅",
      scrollState = listState,
      onBack = {
        haptics.perform(HapticEvent.Tap)
        onBack()
      },
      onHome = onHome,
      actions = {
        IconAction(
          icon = Symbols.ArrowSync,
          contentDescription = "刷新订阅台账",
          onClick = {
            haptics.perform(HapticEvent.Refresh)
            viewModel.refreshSubscriptions()
          },
          tint = colors.onSurface
        )
      },
      content = renderSubsList
    )
  } else {
    Column(Modifier.fillMaxSize()) {
      DetailBar(
        title = "订阅",
        subtitle = subtitle,
        onBack = {
          haptics.perform(HapticEvent.Tap)
          onBack()
        },
        onHome = onHome,
        scrolled = scrolled,
        actions = {
          IconAction(
            icon = Symbols.ArrowSync,
            contentDescription = "刷新订阅台账",
            onClick = {
              haptics.perform(HapticEvent.Refresh)
              viewModel.refreshSubscriptions()
            },
            tint = colors.onSurface
          )
        }
      )
      renderSubsList(null)
    }
  }

  if (creating || editing != null) {
    SubscriptionEditorDialog(
      existing = editing,
      onDismiss = { creating = false; editingId = null },
      onSave = { next ->
        // lambda.
        val target = editing
        val current = state.subscriptions
        val updated = if (target == null) {
          current + next
        } else {
          current.map { if (it.id == target.id) next.copy(id = target.id) else it }
        }
        viewModel.saveSubscriptions(updated)
        creating = false
        editingId = null
      },
      onDelete = editing?.let { target ->
        {
          viewModel.saveSubscriptions(state.subscriptions.filterNot { it.id == target.id })
          creating = false
          editingId = null
        }
      }
    )
  }
}

/**
 * Monthly-equivalent spend per currency.
 *
 * Same folding rule as the web ledger: an annual plan divides by 12, an
 * `intervalCount` stretches the cadence, and a top-up is *not* amortised — it was
 * spent this month or it was not.  Averaging a top-up would understate the month it
 * happened in, which is the number this screen exists to answer.
 */
internal fun monthlyEquivalent(subscriptions: List<SubscriptionDto>): Map<String, Double> {
  val totals = linkedMapOf<String, Double>()
  for (record in subscriptions) {
    val amount = record.amount ?: continue
    val currency = record.currency?.ifBlank { null } ?: "USD"
    if (record.recordType?.lowercase() == "topup") {
      totals[currency] = (totals[currency] ?: 0.0) + amount
      continue
    }
    val perInterval = when (record.interval?.lowercase()) {
      "week" -> amount * 52 / 12
      "quarter" -> amount / 3
      "year", "annual" -> amount / 12
      else -> amount
    }
    val divisor = (record.intervalCount ?: 1).coerceAtLeast(1)
    totals[currency] = (totals[currency] ?: 0.0) + perInterval / divisor
  }
  return totals
}

@Composable
private fun SubscriptionEditorDialog(
  existing: SubscriptionDto?,
  onDismiss: () -> Unit,
  onSave: (SubscriptionDto) -> Unit,
  onDelete: (() -> Unit)?
) {
  var provider by rememberSaveable(existing?.id) { mutableStateOf(existing?.provider.orEmpty()) }
  var plan by rememberSaveable(existing?.id) { mutableStateOf(existing?.plan.orEmpty()) }
  var amount by rememberSaveable(existing?.id) { mutableStateOf(existing?.amount?.toString().orEmpty()) }
  var currency by rememberSaveable(existing?.id) { mutableStateOf(existing?.currency ?: "USD") }
  var interval by rememberSaveable(existing?.id) { mutableStateOf(existing?.interval ?: "month") }
  var startDate by rememberSaveable(existing?.id) { mutableStateOf(existing?.startDate.orEmpty()) }
  var note by rememberSaveable(existing?.id) { mutableStateOf(existing?.note.orEmpty()) }
  var autoRenew by rememberSaveable(existing?.id) { mutableStateOf(existing?.autoRenew ?: true) }
  val parsed = amount.nonNegativeAmount()
  val valid = parsed != null && plan.isNotBlank()

  FormDialog(
    onDismissRequest = onDismiss,
    title = if (existing == null) "添加订阅记录" else "编辑订阅记录",
    subtitle = "日期格式 YYYY-MM-DD；金额按你填写的币种记账。",
    confirmText = "保存",
    onConfirm = if (valid) {
      {
        onSave(
          SubscriptionDto(
            id = existing?.id ?: "",
            provider = provider.ifBlank { null },
            plan = plan.trim(),
            amount = parsed,
            currency = currency,
            interval = interval,
            intervalCount = existing?.intervalCount,
            startDate = startDate.ifBlank { null },
            endDate = existing?.endDate,
            nextRenewalOverride = existing?.nextRenewalOverride,
            autoRenew = autoRenew,
            recordType = existing?.recordType ?: "recurring",
            accountEmail = existing?.accountEmail,
            profileName = existing?.profileName,
            note = note.ifBlank { null }
          )
        )
      }
    } else {
      null
    },
    dismissText = "取消"
  ) {
    Column(
      Modifier.fillMaxWidth(),
      verticalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      val colors = MaterialTheme.colorScheme
      FormField(value = provider, onValueChange = { provider = it }, label = "提供商（可选）")
      FormField(value = plan, onValueChange = { plan = it }, label = "计划名称")
      FormField(
        value = amount,
        onValueChange = { amount = it },
        label = "金额",
        keyboardType = KeyboardType.Decimal,
        errorText = if (amount.isNotEmpty() && parsed == null) "请输入非负数字。" else null
      )
      val currencyOptions = listOf("USD", "CNY", "TWD", "HKD")
      Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
        Text("币种", style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
        OptionGroup(
          options = currencyOptions,
          selectedIndex = currencyOptions.indexOf(currency).coerceAtLeast(0),
          onSelect = { currency = currencyOptions[it] }
        )
      }
      val intervalOptions = listOf("month" to "按月", "year" to "按年", "week" to "按周", "quarter" to "按季")
      Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
        Text("周期", style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold, color = colors.onSurfaceVariant)
        OptionGroup(
          options = intervalOptions.map { it.second },
          selectedIndex = intervalOptions.indexOfFirst { it.first == interval }.coerceAtLeast(0),
          onSelect = { interval = intervalOptions[it].first }
        )
      }
      FormField(
        value = startDate,
        onValueChange = { startDate = it },
        label = "起始日期",
        placeholder = "2026-01-01"
      )
      FormField(value = note, onValueChange = { note = it }, label = "备注（可选）")
      DataRow(
        primary = "自动续费",
        trailing = {
          SwitchRow(checked = autoRenew, onCheckedChange = { autoRenew = it }, label = "自动续费")
        },
        contentPadding = 0.dp
      )
      if (onDelete != null) {
        ActionButton(
          label = "删除这条记录",
          onClick = onDelete,
          variant = ActionStyle.Outline,
          filledWidth = true
        )
      }
    }
  }
}
