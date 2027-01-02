package com.igng.tokenmonitor.android.ui.mochi

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.*
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import com.igng.tokenmonitor.android.ui.more.AccountCredentials
import com.igng.tokenmonitor.android.ui.more.displayTitle
import com.igng.tokenmonitor.android.ui.more.nonNegativeAmount
import com.igng.tokenmonitor.android.ui.more.probeStatus
import com.igng.tokenmonitor.android.ui.more.subtitle
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import ui.feice.mochi.anim.MochiSprings
import ui.feice.mochi.anim.mochiReduceMotion
import ui.feice.mochi.basic.*
import ui.feice.mochi.effect.glow.mochiPressIndication
import ui.feice.mochi.icons.MochiLucideIcon
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.shape.MochiRoundedRectangle
import ui.feice.mochi.theme.MochiTheme
import kotlin.math.roundToInt

@Composable
internal fun AccountTabs(health: Boolean, open: (String) -> Unit) {
  MochiSegmentedControl(
    if (health) 1 else 0,
    { if ((it == 1) != health) open(if (it == 1) "status" else "accounts") },
    persistentListOf(stringResource(R.string.probe_accounts), stringResource(R.string.probe_health))
  )
}

internal val HubUiState.canManageAccounts: Boolean
  get() = authorization.canOpenAccounts

private fun HubAccountDto.hasAttention(alerts: List<AccountAlert>): Boolean =
  this.alerts.isNotEmpty() || lastError != null || alerts.any { it.accountId == id }

private fun isAbnormalModelStatus(status: String?): Boolean {
  val s = status?.lowercase() ?: return false
  return s == "unexpected" || s == "mismatch" || s == "failed" || s == "degraded" || s == "error"
}

@Composable
internal fun Accounts(s: HubUiState, vm: HubViewModel, open: (String) -> Unit) {
  val scheme = MochiTheme.colorScheme
  val owner = s.canManageAccounts
  val probes = s.authorization.supportsAccountProbes
  val directory = s.authorization?.capabilities?.accountDirectory == true
  val hasLegacyFingerprints = (s.management as? ManagementCapabilities.Ready)?.fingerprints == true
  val fpUnread = s.fingerprints.status?.unacknowledgedCount?.takeIf { it > 0 }
  var filterAlertsOnly by rememberSaveable { mutableStateOf(false) }

  LaunchedEffect(owner, directory) { if (owner) vm.refreshAccounts() }

  val alertAccountsCount = remember(s.accounts, s.accountAlerts) {
    s.accounts.count { it.hasAttention(s.accountAlerts) }
  }
  LaunchedEffect(alertAccountsCount) {
    if (alertAccountsCount == 0 && filterAlertsOnly) filterAlertsOnly = false
  }
  val displayedAccounts = remember(s.accounts, s.accountAlerts, filterAlertsOnly) {
    val base = if (filterAlertsOnly) s.accounts.filter { it.hasAttention(s.accountAlerts) } else s.accounts
    base.sortedWith(
      compareByDescending<HubAccountDto> { it.hasAttention(s.accountAlerts) }
        .thenBy { it.archived }
        .thenBy { !it.enabled }
    )
  }

  val activeEditor = if (owner) s.accounts.firstOrNull { it.id == s.accountEditorTarget } else null

  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = canSplit()
    val listPane: @Composable () -> Unit = {
      MochiLazyLargeTitleScaffold(
        title = "账户",
        onRefresh = if (owner) ({ vm.refreshAccounts().join() }) else null,
        actions = {
          if (s.authorization.canEditAccounts) {
            MochiBarButton(
              "添加",
              {
                vm.openAccountEditor("")
                open("account/create")
              },
              enabled = !s.accountBusy && s.accountEditorTarget == null,
              navId = "add"
            )
          }
        },
        contentSpacing = 14.dp
      ) {
        item(key = "acc-tabs") { AccountTabs(false, open) }

        if (hasLegacyFingerprints && fpUnread != null) {
          item(key = "acc-fp-alert") {
            MochiListSection {
              MochiListRow(
                title = stringResource(R.string.fingerprints_title),
                subtitle = "$fpUnread 条模型指纹提醒待处理",
                leadingStyle = MochiListLeadingStyle.Tile,
                leading = { MochiTileIcon("shield-alert", scheme.error) },
                trailing = { MochiBadge(fpUnread.toString()) },
                chevron = true,
                onClick = { open("fingerprints") }
              )
            }
          }
        }

        if (!owner) {
          item(key = "acc-unavailable") { AccountUnavailable(s, vm) }
          if (hasLegacyFingerprints && fpUnread == null) {
            item(key = "acc-fp-footer") { FingerprintFooterLink(open) }
          }
          return@MochiLazyLargeTitleScaffold
        }

        s.accountsError?.let { item(key = "acc-err") { Failure(it) { vm.refreshAccounts() } } }

        if (probes || directory) {
          item(key = "acc-summary") {
            MochiMetricGrid(
              items = listOf(
                MochiMetricTile(
                  label = stringResource(R.string.probe_accounts),
                  value = s.accounts.size.toString(),
                  accent = scheme.primary,
                  onClick = if (filterAlertsOnly) ({ filterAlertsOnly = false }) else null
                ),
                MochiMetricTile(
                  label = stringResource(R.string.probe_quota),
                  value = s.accounts.count { it.quotaProbeEnabled }.toString(),
                  accent = MochiSemantic.info(scheme.isDark)
                ),
                MochiMetricTile(
                  label = stringResource(R.string.probe_fingerprint),
                  value = s.accounts.count { it.fingerprintProbeEnabled || it.modelChecks.isNotEmpty() }.toString(),
                  accent = MochiSemantic.violet(scheme.isDark)
                ),
                MochiMetricTile(
                  label = stringResource(R.string.probe_alerts),
                  value = alertAccountsCount.toString(),
                  accent = if (alertAccountsCount > 0) scheme.error else MochiSemantic.positive(scheme.isDark),
                  onClick = if (alertAccountsCount > 0) ({ filterAlertsOnly = !filterAlertsOnly }) else null
                )
              ),
              columns = 4
            )
          }
        }

        if (s.accounts.isNotEmpty() || directory) {
          item(key = "acc-filters") {
            MochiChipGroup(contentPadding = PaddingValues(0.dp), bleed = 16.dp) {
              key("all") {
                MochiChip(
                  "全部 · ${s.accounts.size}",
                  !filterAlertsOnly,
                  { filterAlertsOnly = false }
                )
              }
              if (alertAccountsCount > 0) {
                key("alerts") {
                  MochiChip(
                    "告警 · $alertAccountsCount",
                    filterAlertsOnly,
                    { filterAlertsOnly = !filterAlertsOnly }
                  )
                }
              }
              if (directory) {
                key("archived") {
                  MochiChip(
                    stringResource(R.string.directory_archived),
                    s.includeArchived,
                    {
                      if (!s.accountsLoading && !s.accountBusy) vm.refreshAccounts(!s.includeArchived)
                    }
                  )
                }
              }
            }
          }
        }

        if (s.accountsLoading && s.accounts.isEmpty()) {
          item(key = "acc-skeleton") { MochiAccountListSkeleton(count = 3) }
        } else if (displayedAccounts.isEmpty() && !s.accountsLoading && s.accountsError == null) {
          item(key = "acc-empty") {
            MochiEmptyState(
              if (filterAlertsOnly) "暂无异常或告警账户" else stringResource(R.string.probe_empty)
            )
          }
        } else {
          items(displayedAccounts.size, key = { "account/${displayedAccounts[it].id}" }) { idx ->
            val a = displayedAccounts[idx]
            val canOpen = validAccountId(a.id) && !s.accountBusy &&
              (s.accountEditorTarget == null || (wide && s.accountEditorTarget == a.id))
            val isSelected = wide && s.accountEditorTarget == a.id
            val accountAlerts = s.accountAlerts.filter { it.accountId == a.id }
            MochiAccountCard(
              account = a,
              probesEnabled = probes,
              accountAlerts = accountAlerts,
              enabled = canOpen,
              selected = isSelected,
              onClick = { vm.openAccountEditor(a.id) },
              modifier = Modifier.animateItem()
            )
          }
        }

        if (s.accountBusy && s.accounts.isNotEmpty()) {
          item(key = "acc-busy") { MochiActivityIndicator() }
        }

        if (hasLegacyFingerprints && fpUnread == null) {
          item(key = "acc-fp-footer") { FingerprintFooterLink(open) }
        }
      }
    }

    if (wide) {
      MochiListDetailScaffold(false, listPane) {
        AccountDetailPane(activeEditor, s, vm)
      }
    } else {
      listPane()
      activeEditor?.let { account ->
        key(account.id) { AccountSheet(account, s, vm) }
      }
    }
  }
}

@Composable
private fun FingerprintFooterLink(open: (String) -> Unit) {
  val scheme = MochiTheme.colorScheme
  MochiListSection(header = "高级") {
    MochiListRow(
      title = stringResource(R.string.fingerprints_title),
      subtitle = "独立模型指纹配置与历史对比",
      leadingStyle = MochiListLeadingStyle.Tile,
      leading = { MochiTileIcon("shield-check", MochiSemantic.violet(scheme.isDark)) },
      chevron = true,
      onClick = { open("fingerprints") }
    )
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MochiAccountCard(
  account: HubAccountDto,
  probesEnabled: Boolean,
  accountAlerts: List<AccountAlert>,
  enabled: Boolean,
  selected: Boolean,
  onClick: () -> Unit,
  modifier: Modifier = Modifier
) {
  val scheme = MochiTheme.colorScheme
  val reduce = mochiReduceMotion()
  val hasUnreadAlert = probesEnabled && accountAlerts.isNotEmpty()
  val statusTint = when {
    hasUnreadAlert || account.lastError != null || account.alerts.isNotEmpty() -> scheme.error
    account.archived || !account.enabled -> scheme.onSurfaceVariant
    else -> MochiSemantic.positive(scheme.isDark)
  }
  val statusText = when {
    hasUnreadAlert -> "${accountAlerts.size} 告警"
    account.archived -> stringResource(R.string.directory_archived_status)
    !account.enabled -> "已停用"
    account.lastError != null -> "异常"
    account.alerts.isNotEmpty() -> "需关注"
    else -> account.status ?: "正常"
  }
  val neutralBg = scheme.onSurface.copy(alpha = if (scheme.isDark) 0.08f else 0.06f)
  val selectedBg = if (selected) scheme.primary.copy(alpha = if (scheme.isDark) 0.14f else 0.08f) else null

  MochiListCard(modifier = modifier.fillMaxWidth()) {
    Column(
      modifier = Modifier
        .fillMaxWidth()
        .then(if (selectedBg != null) Modifier.background(selectedBg) else Modifier)
        .clickable(
          enabled = enabled,
          interactionSource = null,
          indication = mochiPressIndication(),
          role = Role.Button,
          onClick = onClick
        )
        .padding(horizontal = 16.dp, vertical = 13.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      // 1. Brand identity + metadata + consolidated status pill
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
      ) {
        MochiProviderBadge(providerId = account.provider, size = 38.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
          Text(
            text = account.displayTitle(),
            style = MochiTheme.textStyles.body.copy(fontWeight = FontWeight.SemiBold),
            color = scheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
          Text(
            text = listOfNotNull(account.subtitle(), account.lastError).joinToString(" · "),
            style = MochiTheme.textStyles.footnote,
            color = if (account.lastError != null) scheme.error else scheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
        }
        MochiStatusPill(statusText, statusTint)
        MochiLucideIcon(
          name = "chevron-right",
          size = 15.dp,
          tint = scheme.onSurface.copy(alpha = 0.35f)
        )
      }

      // 2. Compact animated quota bar
      account.limits?.let { limits ->
        val window = limitingWindow(limits)
        val remaining = window?.let(::windowUsedPercent)?.let { (100.0 - it).coerceIn(0.0, 100.0) }
        if (remaining != null && window != null) {
          val meterColor = mochiSeverityColor(remaining, scheme)
          val animatedProgress by animateFloatAsState(
            targetValue = (remaining / 100.0).toFloat().coerceIn(0f, 1f),
            animationSpec = if (reduce) snap() else MochiSprings.smooth(420),
            label = "accountQuotaProgress"
          )
          val rawReset = window.resetDescription ?: window.resetsAt?.let { "${formatIsoCompact(it)} 重置" }
          val leftLabel = listOfNotNull(
            window.label ?: windowKindLabel(window.kind),
            compactQuotaResetLabel(rawReset)
          ).joinToString(" · ")
          Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(5.dp)
          ) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.SpaceBetween
            ) {
              Text(
                text = leftLabel,
                style = MochiTheme.textStyles.footnote.copy(fontFeatureSettings = "tnum"),
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
              )
              Spacer(Modifier.width(8.dp))
              Text(
                text = "${remaining.roundToInt()}%",
                style = MochiTheme.textStyles.subhead.copy(
                  fontWeight = FontWeight.Bold,
                  fontFeatureSettings = "tnum"
                ),
                color = meterColor,
                maxLines = 1
              )
            }
            MochiProgressBar(
              progress = animatedProgress,
              modifier = Modifier.fillMaxWidth(),
              color = meterColor,
              height = 5.dp
            )
          }
        }
      }

      // 3. Compact probe capability & abnormal-only tags (wraps gracefully on large text)
      FlowRow(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
      ) {
        account.alerts.forEach { code ->
          MochiCompactTag(
            text = accountNotice(code),
            contentColor = scheme.error,
            containerColor = scheme.error.copy(alpha = if (scheme.isDark) 0.18f else 0.12f)
          )
        }
        if (!account.managed) {
          val checks = account.modelChecks
          if (checks.isEmpty()) {
            MochiCompactTag(
              text = stringResource(R.string.probe_unknown),
              contentColor = scheme.onSurfaceVariant,
              containerColor = neutralBg
            )
          } else {
            val abnormal = checks.filter { isAbnormalModelStatus(it.status) }
            val okCount = checks.size - abnormal.size
            if (okCount > 0) {
              MochiCompactTag(
                text = "检测 · $okCount/${checks.size} 正常",
                contentColor = MochiSemantic.positive(scheme.isDark),
                containerColor = MochiSemantic.positive(scheme.isDark).copy(alpha = if (scheme.isDark) 0.16f else 0.11f)
              )
            }
            abnormal.forEach { check ->
              MochiCompactTag(
                text = "${check.requestedModel} · ${probeStatus(check.status)}",
                contentColor = scheme.error,
                containerColor = scheme.error.copy(alpha = if (scheme.isDark) 0.18f else 0.12f)
              )
            }
          }
        } else if (probesEnabled) {
          val qAccent = if (account.quotaProbeEnabled) scheme.primary else scheme.onSurfaceVariant
          val qBg = if (account.quotaProbeEnabled) scheme.primary.copy(alpha = if (scheme.isDark) 0.18f else 0.12f) else neutralBg
          MochiCompactTag(
            text = stringResource(R.string.probe_quota) + " · " + if (account.quotaProbeEnabled) "开" else stringResource(R.string.probe_off),
            contentColor = qAccent,
            containerColor = qBg
          )
          val summary = account.fingerprint
          val fpViolet = MochiSemantic.violet(scheme.isDark)
          val fpModels = account.fingerprintConfig?.models.orEmpty()
          val abnormalModels = fpModels.mapNotNull { model ->
            val st = summary?.models?.firstOrNull { it.requestedModel == model.requestedModel }?.status
            if (isAbnormalModelStatus(st)) model.requestedModel to st else null
          }
          val fpSummary = when {
            !account.fingerprintProbeEnabled -> stringResource(R.string.probe_off)
            fpModels.isNotEmpty() -> {
              val okCount = fpModels.size - abnormalModels.size
              listOfNotNull(
                "$okCount/${fpModels.size} 正常",
                summary?.lastRunAt?.let { formatRelativeTime(it) }
              ).joinToString(" · ")
            }
            else -> listOfNotNull(
              probeStatus(summary?.lastStatus),
              summary?.lastRunAt?.let { formatRelativeTime(it) }
            ).joinToString(" · ")
          }
          MochiCompactTag(
            text = stringResource(R.string.probe_fingerprint) + " · $fpSummary",
            contentColor = if (account.fingerprintProbeEnabled) fpViolet else scheme.onSurfaceVariant,
            containerColor = if (account.fingerprintProbeEnabled) fpViolet.copy(alpha = if (scheme.isDark) 0.18f else 0.12f) else neutralBg
          )
          abnormalModels.forEach { (modelName, st) ->
            MochiCompactTag(
              text = "$modelName · ${probeStatus(st)}",
              contentColor = scheme.error,
              containerColor = scheme.error.copy(alpha = if (scheme.isDark) 0.18f else 0.12f)
            )
          }
        }
      }
    }
  }
}

@Composable
internal fun AccountUnavailable(s: HubUiState, vm: HubViewModel) {
  when (s.management) {
    ManagementCapabilities.Loading -> MochiActivityIndicator()
    ManagementCapabilities.Failed -> Failure("未能读取 Hub 功能", vm::retryManagementCapabilities)
    else -> MochiEmptyState(stringResource(if (s.canManageAccounts) R.string.probe_empty else R.string.probe_signin))
  }
}

@Composable
internal fun NewAccountEditor(s: HubUiState, vm: HubViewModel, close: () -> Unit) {
  val busy = s.accountBusy
  val providers = AccountCredentials.providers
  val buffer = vm.accountDraft
  var provider by remember { mutableStateOf(buffer.provider ?: providers.first()) }
  var name by remember { mutableStateOf(buffer.name ?: "") }
  var label by remember { mutableStateOf(buffer.label ?: "") }
  var fields by remember(provider) { mutableStateOf(vm.accountDraft.values) }
  var paste by remember(provider, s.oauthSession?.sessionId) { mutableStateOf(vm.accountDraft.paste) }
  val oauth = provider in AccountCredentials.oauthProviders
  val uri = LocalUriHandler.current
  val options = AccountCredentials.fieldsFor(provider).ifEmpty { AccountCredentials.fallbackFieldsFor(provider) }
  BackHandler { if (!busy) close() }
  MochiLazyCompactTitleScaffold(
    stringResource(R.string.probe_add),
    contentSpacing = 16.dp,
    navigationIcon = { MochiBackButton(onClick = { if (!busy) close() }) },
    actions = {
      if (!oauth) MochiBarButton(stringResource(R.string.probe_save), {
        val credential = buildJsonObject {
          fields.forEach { (k, v) -> if (v.isNotBlank()) put(k, JsonPrimitive(v.trim())) }
        }
        vm.addAccount(provider, name, label, credential)
      }, enabled = !busy && (fields.values.any { it.isNotBlank() }), navId = "save")
    }
  ) {
    if (busy) item { MochiActivityIndicator() }
    s.accountsError?.let { item { Text(it, color = MochiTheme.colorScheme.error) } }
    item {
      MochiListSection(
        header = "账户信息",
        footer = stringResource(if (oauth) R.string.probe_oauth_help else R.string.probe_secret_help)
      ) {
        MochiListRow(stringResource(R.string.probe_create_hint))
        MochiListPickerRow(
          stringResource(R.string.probe_provider),
          providers.map(::providerDisplayName).toImmutableList(),
          providers.indexOf(provider),
          {
            if (provider != providers[it]) {
              vm.clearAccountDraft()
              provider = providers[it]
              buffer.provider = provider
            }
          },
          enabled = !busy
        )
      }
    }
    item {
      MochiListSection(header = "标识") {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
          MochiTextField(name, { name = it; buffer.name = it }, placeholder = stringResource(R.string.probe_name), enabled = !busy)
          MochiTextField(label, { label = it; buffer.label = it }, placeholder = stringResource(R.string.probe_label), enabled = !busy)
        }
      }
    }
    if (oauth) {
      val session = s.oauthSession?.takeIf { it.provider == null || it.provider == provider }
      item {
        MochiListSection(header = "浏览器授权") {
          MochiListRow(
            stringResource(if (session == null) R.string.probe_start else R.string.probe_restart),
            enabled = !busy,
            onClick = {
              vm.clearAccountDraft()
              paste = ""
              vm.startOAuth(provider)
            }
          )
          session?.authUrl?.takeIf { it.startsWith("https://") }?.let { url ->
            Link(stringResource(R.string.probe_authorize)) { uri.openUri(url) }
          }
        }
      }
      session?.sessionId?.takeIf { it.isNotBlank() }?.let { sid ->
        item {
          MochiListSection(header = "回调凭据") {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
              MochiTextField(paste, { paste = it; vm.accountDraft.paste = it }, placeholder = stringResource(R.string.probe_callback), secure = true)
              MochiButton(
                onClick = { vm.exchangeOAuth(sid, paste, name, label, null) },
                enabled = !busy && paste.isNotBlank(),
                modifier = Modifier.fillMaxWidth()
              ) { Text(stringResource(R.string.probe_finish)) }
            }
          }
        }
      }
    } else {
      item {
        MochiListSection(header = "凭据") {
          Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            options.forEach { option ->
              MochiTextField(
                fields[option.key].orEmpty(),
                {
                  fields = fields + (option.key to it)
                  vm.accountDraft.values = fields
                },
                secure = option.key !in setOf("adapter", "baseUrl", "endpoint", "region", "org", "project", "site", "enterpriseHost"),
                enabled = !busy,
                placeholder = option.resource?.let { stringResource(it) } ?: option.label
              )
            }
          }
        }
      }
    }
  }
}

private fun PricingDto.key() = listOf(model, deviceId, client, provider).joinToString("\u0000")

@Composable
internal fun Pricing(s: HubUiState, vm: HubViewModel) {
  val scheme = MochiTheme.colorScheme
  val allowed = (s.management as? ManagementCapabilities.Ready)?.pricing == true
  var editing by rememberSaveable { mutableStateOf<String?>(null) }
  val previous = s.pricing.firstOrNull { it.key() == editing }
  val receipt = rememberSaveable(editing) { s.pricingReceipt }
  val sheet = rememberSaveableMochiSheetState(listOf(MochiSheetDetent.Large))
  LaunchedEffect(s.pricingReceipt) {
    if (s.pricingReceipt > receipt) {
      editing = null
      sheet.hide()
    }
  }
  LaunchedEffect(allowed) { if (allowed) vm.refreshPricing() }

  MochiLazyCompactTitleScaffold(
    "手动定价",
    navigationIcon = { MochiBackButton() },
    actions = {
      if (allowed) MochiBarButton("添加", {
        editing = ""
        sheet.show()
      }, navId = "add")
    },
    contentSpacing = 16.dp
  ) {
    s.pricingError?.let { item { Failure(it) { vm.refreshPricing() } } }
    if (!allowed) item {
      when (s.management) {
        ManagementCapabilities.Loading -> MochiActivityIndicator()
        ManagementCapabilities.Failed -> Failure("未能读取 Hub 功能", vm::retryManagementCapabilities)
        else -> MochiEmptyState("当前连接不支持手动定价")
      }
    } else if (s.pricing.isEmpty() && s.pricingError == null) {
      item { MochiEmptyState("暂无手动定价") }
    } else mochiListSection("prices", header = "每百万 Token 的美元单价") {
      rows(s.pricing, key = { it.key() }) { p ->
        val scopeText = listOf(p.deviceId, p.client, p.provider).filter { it.isNotBlank() }
          .joinToString("，").ifBlank { "全部范围" }
        MochiListRow(
          title = p.model,
          subtitle = "$scopeText · 输入 $${p.inputPricePerMillion} · 输出 $${p.outputPricePerMillion}",
          leadingStyle = MochiListLeadingStyle.Tile,
          leading = { MochiTileIcon("tag", MochiSemantic.orange(scheme.isDark)) },
          chevron = true,
          onClick = {
            editing = p.key()
            sheet.show()
          }
        )
      }
    }
  }

  MochiSheet(sheet, MochiSheetPresentation.Adaptive, onDismiss = { if (!s.pricingBusy) editing = null }) {
    if (allowed && (previous != null || editing == "")) {
      val original = remember(editing) { previous }
      PriceEditor(original, s, vm) {
        if (!s.pricingBusy) {
          editing = null
          sheet.hide()
        }
      }
    }
  }
}

@Composable
private fun PriceEditor(p: PricingDto?, state: HubUiState, vm: HubViewModel, close: () -> Unit) {
  val busy = state.pricingBusy
  var copy by rememberSaveable { mutableStateOf(false) }
  val unlocked = (p == null || copy) && !busy
  var model by rememberSaveable { mutableStateOf(p?.model.orEmpty()) }
  var device by rememberSaveable { mutableStateOf(p?.deviceId.orEmpty()) }
  var client by rememberSaveable { mutableStateOf(p?.client.orEmpty()) }
  var provider by rememberSaveable { mutableStateOf(p?.provider.orEmpty()) }
  var prices by rememberSaveable {
    mutableStateOf(
      arrayListOf(
        p?.inputPricePerMillion, p?.outputPricePerMillion,
        p?.cacheReadPricePerMillion, p?.cacheWritePricePerMillion
      ).map { it?.toString() ?: "0" }.toTypedArray()
    )
  }
  val parsed = prices.map { it.nonNegativeAmount() }
  val valid = model.isNotBlank() && parsed.all { it != null }
  var delete by remember { mutableStateOf(false) }
  val matches = state.pricingSuggestions.filter { it.model == model }

  MochiSheetHeader(
    title = if (p == null) "添加定价" else "编辑定价",
    actions = {
      MochiBarButton(
        if (copy) "另存" else "保存",
        {
          vm.savePricing(
            PricingRequestDto(
              model.trim(), device.trim(), client.trim(), provider.trim(),
              parsed[0]!!, parsed[1]!!, parsed[2]!!, parsed[3]!!
            ),
            p.takeUnless { copy }
          )
        },
        enabled = valid && !busy,
        navId = "save"
      )
    }
  )
  MochiSheetContent {
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
      if (busy) MochiActivityIndicator()
      state.pricingError?.let { Text(it, color = MochiTheme.colorScheme.error) }
      if (p != null) {
        MochiListSection(footer = "另存会保留原规则。请选择一个尚未使用的新范围。") {
          SwitchSetting("另存为新规则", copy, enabled = !busy) {
            copy = it
            if (!it) {
              model = p.model
              device = p.deviceId
              client = p.client
              provider = p.provider
            }
          }
        }
      }
      MochiTextField(model, { model = it }, placeholder = "模型名称", enabled = unlocked)
      if (unlocked && matches.isNotEmpty()) {
        MochiListSection(header = "已有使用范围") {
          matches.distinct().take(8).forEach { scope ->
            MochiListRow(
              listOf(scope.deviceId, scope.client, scope.provider).filter { it.isNotBlank() }
                .joinToString(" · ").ifBlank { "全部范围" },
              onClick = {
                device = scope.deviceId
                client = scope.client
                provider = scope.provider
              }
            )
          }
        }
      }
      Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("定价范围，留空表示不限", style = MochiTheme.textStyles.subhead, color = MochiTheme.colorScheme.onSurfaceVariant)
        MochiTextField(device, { device = it }, placeholder = "设备 ID", enabled = unlocked)
        MochiTextField(client, { client = it }, placeholder = "工具", enabled = unlocked)
        MochiTextField(provider, { provider = it }, placeholder = "提供商", enabled = unlocked)
      }
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("美元 / 百万 Token，仅影响未来记录", style = MochiTheme.textStyles.subhead, color = MochiTheme.colorScheme.onSurfaceVariant)
        listOf("输入", "输出", "缓存读取", "缓存写入").forEachIndexed { index, label ->
          Text(label, style = MochiTheme.textStyles.footnote, color = MochiTheme.colorScheme.onSurfaceVariant)
          MochiTextField(
            prices[index],
            { v -> prices = prices.copyOf().also { it[index] = v } },
            enabled = !busy,
            error = if (parsed[index] == null) "请填写非负数" else null
          )
        }
      }
      if (p != null && !copy) {
        MochiListSection {
          MochiListButton("删除定价", onClick = { delete = true }, destructive = true, centered = true)
        }
      }
    }
  }
  if (delete && p != null) Confirm("删除定价？", p.model, "删除定价", { delete = false }) {
    vm.deletePricing(p)
  }
}
