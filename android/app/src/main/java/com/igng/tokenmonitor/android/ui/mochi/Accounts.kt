package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.*
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.basic.*
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.theme.MochiTheme
import androidx.activity.compose.BackHandler
import androidx.compose.ui.res.stringResource
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.more.displayTitle
import com.igng.tokenmonitor.android.ui.more.probeStatus
import com.igng.tokenmonitor.android.ui.more.subtitle
import androidx.compose.ui.platform.LocalUriHandler
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import com.igng.tokenmonitor.android.ui.more.AccountCredentials
import com.igng.tokenmonitor.android.ui.more.nonNegativeAmount
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import ui.feice.mochi.basic.Text

@Composable
internal fun AccountTabs(health: Boolean, open: (String) -> Unit) {
  MochiSegmentedControl(if (health) 1 else 0, {
    if ((it == 1) != health) open(if (it == 1) "status" else "accounts")
  }, persistentListOf(stringResource(R.string.probe_accounts), stringResource(R.string.probe_health)))
}

internal val HubUiState.canManageAccounts: Boolean
  get() = authorization.canOpenAccounts

@Composable
internal fun Accounts(s: HubUiState, vm: HubViewModel, open: (String) -> Unit) {
  val owner = s.canManageAccounts
  val probes = s.authorization.supportsAccountProbes
  val creating = s.accountEditorTarget == ""
  var delete by remember { mutableStateOf<HubAccountDto?>(null) }
  LaunchedEffect(owner, s.authorization?.capabilities?.accountDirectory) { if (owner) vm.refreshAccounts() }
  if (s.authorization.canEditAccounts && creating) {
    val close = vm::closeAccountEditor
    BackHandler { if (!s.accountBusy) close() }
    NewAccountEditor(s, vm, close)
    return
  }
  Page(stringResource(R.string.probe_accounts), back = false, refresh = if (owner) ({ vm.refreshAccounts().join() }) else null,
    actions = { if (s.authorization.canEditAccounts) MochiBarButton(stringResource(R.string.probe_add), { vm.openAccountEditor("") },
      enabled = !s.accountBusy && s.accountEditorTarget == null, navId = "add") }) {
    item { AccountTabs(false, open) }
    if ((s.management as? ManagementCapabilities.Ready)?.fingerprints == true) item {
      MochiListSection { Link(stringResource(R.string.fingerprints_title)) { open("fingerprints") } }
    }
    if (!owner) {
      item { AccountUnavailable(s, vm) }
      return@Page
    }
    if (s.accountsLoading || s.accountBusy) item { MochiActivityIndicator() }
    s.accountsError?.let { item { Failure(it) { vm.refreshAccounts() } } }
    if (s.authorization?.capabilities?.accountDirectory == true) item {
      MochiListSection {
        SwitchSetting(stringResource(R.string.directory_archived), s.includeArchived, !s.accountsLoading && !s.accountBusy) {
          vm.refreshAccounts(it)
        }
      }
    }
    if (probes) item {
      MochiListSection {
        MochiListRow(stringResource(R.string.probe_accounts), value = s.accounts.size.toString())
        MochiListRow(stringResource(R.string.probe_quota), value = s.accounts.count { it.quotaProbeEnabled }.toString())
        MochiListRow(stringResource(R.string.probe_fingerprint), value = s.accounts.count { it.fingerprintProbeEnabled || it.modelChecks.isNotEmpty() }.toString())
        MochiListRow(stringResource(R.string.probe_alerts), value = s.accounts.count { it.alerts.isNotEmpty() || s.accountAlerts.any { alert -> alert.accountId == it.id } }.toString())
      }
    }
    if (s.accounts.isEmpty() && !s.accountsLoading && s.accountsError == null) item { MochiEmptyState(stringResource(R.string.probe_empty)) }
    s.accounts.forEach { a ->
      item(key = "account/" + a.id) {
        MochiListSection {
          MochiListRow(a.displayTitle(), enabled = validAccountId(a.id) && !s.accountBusy &&
            s.accountEditorTarget == null,
            onClick = { vm.openAccountEditor(a.id) }, value = stringResource(R.string.probe_configure),
            subtitle = a.subtitle())
          a.alerts.forEach { MochiListRow(accountNotice(it), destructive = true) }
          if (probes || !a.managed) {
            AccountAlerts(a.id, s, vm)
            MochiListRow(stringResource(R.string.probe_quota),
              value = if (a.quotaProbeEnabled) a.status.orEmpty() else stringResource(R.string.probe_off))
            val summary = a.fingerprint
            if (!a.managed) {
              if (a.modelChecks.isEmpty()) MochiListRow(stringResource(R.string.probe_unknown))
              a.modelChecks.forEach { check ->
                MochiListRow(check.requestedModel, value = probeStatus(check.status),
                  subtitle = check.checkedAt?.let { formatRelativeTime(it) })
              }
            } else MochiListRow(stringResource(R.string.probe_fingerprint),
              value = if (a.fingerprintProbeEnabled) probeStatus(summary?.lastStatus) else stringResource(R.string.probe_off),
              subtitle = summary?.lastRunAt?.let { formatRelativeTime(it) })
            a.fingerprintConfig?.models.orEmpty().forEach { model ->
              val run = summary?.models?.firstOrNull { it.requestedModel == model.requestedModel }
              MochiListRow(model.requestedModel, value = probeStatus(run?.status))
            }
          }
          a.limits?.let { QuotaDetails(it) }
          if (a.managed) MochiListRow(stringResource(R.string.probe_delete), enabled = !s.accountBusy && s.accountEditorTarget == null, destructive = true, onClick = { delete = a })
        }
      }
    }
  }
  if (owner) s.accounts.firstOrNull { it.id == s.accountEditorTarget }?.let { account ->
    key(account.id) { AccountSheet(account, s, vm) }
  }
  delete?.takeIf { owner }?.let { a ->
    Confirm("删除账户？", a.displayTitle(), "删除账户", { delete = null }) { vm.deleteAccount(a.id) }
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
  MochiLazyCompactTitleScaffold(stringResource(R.string.probe_add),
    navigationIcon = { MochiBackButton(onClick = { if (!busy) close() }) },
    actions = {
      if (!oauth) MochiBarButton(stringResource(R.string.probe_save), {
        val credential = buildJsonObject {
          fields.forEach { (k, v) -> if (v.isNotBlank()) put(k, JsonPrimitive(v.trim())) }
        }
        vm.addAccount(provider, name, label, credential)
      }, enabled = !busy && (fields.values.any { it.isNotBlank() }), navId = "save")
    }) {
    if (busy) item { MochiActivityIndicator() }
    s.accountsError?.let { item { Text(it) } }
    item {
      MochiListSection(header = "账户信息", footer = stringResource(
        if (oauth) R.string.probe_oauth_help else R.string.probe_secret_help
      )) {
        MochiListRow(stringResource(R.string.probe_create_hint))
        MochiListPickerRow(stringResource(R.string.probe_provider), providers.map(::providerDisplayName).toImmutableList(),
          providers.indexOf(provider), {
            if (provider != providers[it]) {
              vm.clearAccountDraft()
              provider = providers[it]
              buffer.provider = provider
            }
          }, enabled = !busy)
      }
    }
    item { MochiTextField(name, { name = it; buffer.name = it }, placeholder = stringResource(R.string.probe_name), enabled = !busy) }
    item { MochiTextField(label, { label = it; buffer.label = it }, placeholder = stringResource(R.string.probe_label), enabled = !busy) }
    if (oauth) {
      val session = s.oauthSession?.takeIf { it.provider == null || it.provider == provider }
      item {
        MochiListSection(header = "浏览器授权") {
          MochiListRow(stringResource(if (session == null) R.string.probe_start else R.string.probe_restart), enabled = !busy, onClick = {
            vm.clearAccountDraft()
            paste = ""
            vm.startOAuth(provider)
          })
          session?.authUrl?.takeIf { it.startsWith("https://") }?.let { url ->
            Link(stringResource(R.string.probe_authorize)) { uri.openUri(url) }
          }
        }
      }
      session?.sessionId?.takeIf { it.isNotBlank() }?.let { sid ->
        item {
          MochiTextField(paste, { paste = it; vm.accountDraft.paste = it }, placeholder = stringResource(R.string.probe_callback), secure = true)
        }
        item {
          MochiButton(onClick = {
            vm.exchangeOAuth(sid, paste, name, label, null)
          }, enabled = !busy && paste.isNotBlank()) { Text(stringResource(R.string.probe_finish)) }
        }
      }
    } else options.forEach { option ->
      item("$provider:${option.key}") {
        MochiTextField(fields[option.key].orEmpty(), {
          fields = fields + (option.key to it)
          vm.accountDraft.values = fields
        }, secure = option.key !in setOf("adapter", "baseUrl", "endpoint", "region", "org", "project", "site", "enterpriseHost"),
          enabled = !busy, placeholder = option.resource?.let { stringResource(it) } ?: option.label)
      }
    }
  }
}

private fun PricingDto.key() = listOf(model, deviceId, client, provider).joinToString("\u0000")

@Composable
internal fun Pricing(s: HubUiState, vm: HubViewModel) {
  val allowed = (s.management as? ManagementCapabilities.Ready)?.pricing == true
  var editing by rememberSaveable { mutableStateOf<String?>(null) }
  val previous = s.pricing.firstOrNull { it.key() == editing }
  val receipt = rememberSaveable(editing) { s.pricingReceipt }
  LaunchedEffect(s.pricingReceipt) {
    if (s.pricingReceipt > receipt) editing = null
  }
  LaunchedEffect(allowed) { if (allowed) vm.refreshPricing() }
  if (allowed && (previous != null || editing == "")) {
    BackHandler { if (!s.pricingBusy) editing = null }
    val original = remember(editing) { previous }
    PriceEditor(original, s, vm) { if (!s.pricingBusy) editing = null }
    return
  }
  Page("手动定价", actions = { if (allowed) MochiBarButton("添加", { editing = "" }, navId = "add") }) {
    s.pricingError?.let { item { Failure(it) { vm.refreshPricing() } } }
    if (!allowed) item {
      when (s.management) {
        ManagementCapabilities.Loading -> MochiActivityIndicator()
        ManagementCapabilities.Failed -> Failure("未能读取 Hub 功能", vm::retryManagementCapabilities)
        else -> MochiEmptyState("当前连接不支持手动定价")
      }
    }
    else if (s.pricing.isEmpty() && s.pricingError == null) item { MochiEmptyState("暂无手动定价") }
    else mochiListSection("prices", header = "每百万 Token 的美元单价") {
      rows(s.pricing, key = { it.key() }) { p ->
        Link(p.model, subtitle = listOf(p.deviceId, p.client, p.provider).filter { it.isNotBlank() }
          .joinToString("，").ifBlank { "全部范围" } + "，输入 ${p.inputPricePerMillion}，输出 ${p.outputPricePerMillion}") {
          editing = p.key()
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
  var prices by rememberSaveable { mutableStateOf(arrayListOf(p?.inputPricePerMillion, p?.outputPricePerMillion,
    p?.cacheReadPricePerMillion, p?.cacheWritePricePerMillion).map { it?.toString() ?: "0" }.toTypedArray()) }
  val parsed = prices.map { it.nonNegativeAmount() }
  val valid = model.isNotBlank() && parsed.all { it != null }
  var delete by remember { mutableStateOf(false) }
  val matches = state.pricingSuggestions.filter { it.model == model }
  MochiLazyCompactTitleScaffold("编辑定价", navigationIcon = { MochiBackButton(onClick = close) },
    actions = {
      MochiBarButton(if (copy) "另存" else "保存", {
        vm.savePricing(PricingRequestDto(model.trim(), device.trim(), client.trim(), provider.trim(),
          parsed[0]!!, parsed[1]!!, parsed[2]!!, parsed[3]!!), p.takeUnless { copy })
      }, enabled = valid && !busy, navId = "save")
    }) {
    if (busy) item { MochiActivityIndicator() }
    state.pricingError?.let { item { Text(it) } }
    if (p != null) item {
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
    item { MochiTextField(model, { model = it }, placeholder = "模型名称", enabled = unlocked) }
    if (unlocked && matches.isNotEmpty()) item {
      MochiListSection(header = "已有使用范围") {
        matches.distinct().take(8).forEach { scope ->
          MochiListRow(listOf(scope.deviceId, scope.client, scope.provider).filter { it.isNotBlank() }
            .joinToString("，").ifBlank { "全部范围" }, onClick = {
            device = scope.deviceId
            client = scope.client
            provider = scope.provider
          })
        }
      }
    }
    item {
      Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("定价范围，留空表示不限")
        MochiTextField(device, { device = it }, placeholder = "设备 ID", enabled = unlocked)
        MochiTextField(client, { client = it }, placeholder = "工具", enabled = unlocked)
        MochiTextField(provider, { provider = it }, placeholder = "提供商", enabled = unlocked)
      }
    }
    item {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("美元 / 百万 Token，仅影响未来记录")
        listOf("输入", "输出", "缓存读取", "缓存写入").forEachIndexed { index, label ->
          Text(label, style = MochiTheme.textStyles.subhead)
          MochiTextField(prices[index], { v -> prices = prices.copyOf().also { it[index] = v } },
            enabled = !busy, error = if (parsed[index] == null) "请填写非负数" else null)
        }
      }
    }
    if (p != null && !copy) item {
      MochiListSection { MochiListRow("删除定价", enabled = !busy, destructive = true, onClick = { delete = true }) }
    }
  }
  if (delete && p != null) Confirm("删除定价？", p.model, "删除定价", { delete = false }) {
    vm.deletePricing(p)
  }
}
