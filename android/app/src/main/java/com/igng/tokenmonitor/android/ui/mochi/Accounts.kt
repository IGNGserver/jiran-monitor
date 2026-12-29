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
internal fun Accounts(s: HubUiState, vm: HubViewModel) {
  val auth = s.authorization
  val owner = auth?.authenticated == true && auth.capabilities.hubAccounts != false
  var edit by rememberSaveable { mutableStateOf<String?>(null) }
  var delete by remember { mutableStateOf<HubAccountDto?>(null) }
  LaunchedEffect(auth) { if (owner) vm.refreshAccounts() }
  val editing = s.accounts.find { it.id == edit }
  if (owner && edit != null && (edit == "" || editing != null)) {
    val close = { vm.clearAccountDraft(); edit = null }
    BackHandler { close() }
    AccountEditor(editing, s, vm, close)
    return
  }
  Page("配额账户", refresh = if (owner) ({ vm.refreshAccounts().join() }) else null,
    actions = { if (owner) MochiBarButton("添加", { vm.clearAccountDraft(); edit = "" }, navId = "add") }) {
    if (!owner) {
      item { MochiEmptyState("当前连接无法管理账户") }
      return@Page
    }
    s.accountsError?.let { item { Failure(it) { vm.refreshAccounts() } } }
    if (s.accounts.isEmpty()) item {
      if (s.accountsLoading) MochiActivityIndicator() else MochiEmptyState("暂无托管账户")
    }
    mochiListSection("accounts", header = "Hub 托管") {
      rows(s.accounts, key = { it.id }) { a ->
        var expanded by rememberSaveable { mutableStateOf(false) }
        MochiListDisclosure(a.label ?: a.name ?: a.accountEmail ?: providerDisplayName(a.provider),
          expanded, { expanded = it }, value = if (a.enabled) "已启用" else "已停用",
          subtitle = a.lastError ?: a.status ?: providerDisplayName(a.provider)) {
          SwitchSetting("启用", a.enabled) { vm.saveAccount(a.id, a.provider, a.name, a.label, it, null) }
          MochiListRow("立即抓取", enabled = a.enabled, subtitle = a.lastSuccessAt?.let { formatRelativeTime(it) },
            onClick = { vm.refreshAccountQuota(a.id) })
          Link("编辑凭据") { vm.clearAccountDraft(); edit = a.id }
          MochiListRow("删除账户", destructive = true, onClick = { delete = a })
        }
      }
    }
  }
  delete?.takeIf { owner }?.let { a ->
    Confirm("删除账户？", a.label ?: a.name ?: a.provider, "删除账户", { delete = null }) { vm.deleteAccount(a.id) }
  }
}

@Composable
private fun AccountEditor(existing: HubAccountDto?, s: HubUiState, vm: HubViewModel, close: () -> Unit) {
  val providers = AccountCredentials.providers
  var provider by rememberSaveable { mutableStateOf(existing?.provider ?: providers.first()) }
  var name by rememberSaveable { mutableStateOf(existing?.name.orEmpty()) }
  var label by rememberSaveable { mutableStateOf(existing?.label.orEmpty()) }
  var clear by remember { mutableStateOf(false) }
  var fields by remember(provider) { mutableStateOf(vm.accountDraft.values) }
  var paste by remember(provider) { mutableStateOf(vm.accountDraft.paste) }
  val oauth = provider in AccountCredentials.oauthProviders
  val uri = LocalUriHandler.current
  val options = AccountCredentials.fieldsFor(provider).ifEmpty { AccountCredentials.fallbackFieldsFor(provider) }
  MochiLazyCompactTitleScaffold(if (existing == null) "添加账户" else "编辑账户",
    navigationIcon = { MochiBackButton(onClick = close) },
    actions = {
      if (!oauth) MochiBarButton("保存", {
        val credential = buildJsonObject {
          fields.forEach { (k, v) -> if (v.isNotBlank()) put(k, JsonPrimitive(v.trim())) }
        }
        vm.saveAccount(existing?.id, provider, name, label, existing?.enabled ?: true, credential)
        close()
      }, enabled = existing != null || fields.values.any { it.isNotBlank() }, navId = "save")
    }) {
    item {
      MochiListSection(header = "账户信息", footer = if (provider in AccountCredentials.riskNoticeProviders)
        "使用非官方登录凭据可能触发提供商风控，账户存在被限制的风险。" else null) {
        if (existing == null) MochiListPickerRow("提供商", providers.map(::providerDisplayName).toImmutableList(),
          providers.indexOf(provider), {
            if (provider != providers[it]) {
              vm.clearAccountDraft()
              provider = providers[it]
            }
          })
        else MochiListRow("提供商", value = providerDisplayName(provider))
      }
    }
    item { MochiTextField(name, { name = it }, placeholder = "名称（可选）") }
    item { MochiTextField(label, { label = it }, placeholder = "展示标签（可选）") }
    if (existing != null) item {
      MochiListSection {
        MochiListRow("凭据", value = when (existing.credentialConfigured) {
          true -> "已保存"
          false -> "未填写"
          null -> "未知"
        })
        MochiListRow("清除凭据", destructive = true, onClick = { clear = true })
      }
    }
    if (oauth) {
      val session = s.oauthSession?.takeIf { it.provider == null || it.provider == provider }
      item {
        MochiListSection(header = "浏览器授权") {
          MochiListRow(if (session == null) "开始登录" else "重新登录", onClick = {
            vm.clearAccountDraft()
            paste = ""
            vm.startOAuth(provider)
          })
          session?.authUrl?.takeIf { it.startsWith("https://") }?.let { url ->
            Link("在浏览器中授权") { uri.openUri(url) }
          }
        }
      }
      session?.sessionId?.let { sid ->
        item {
          MochiTextField(paste, { paste = it; vm.accountDraft.paste = it }, placeholder = "回调地址或授权码", secure = true)
        }
        item {
          MochiButton(onClick = {
            vm.exchangeOAuth(sid, paste, name, label, existing?.id)
            close()
          }, enabled = paste.isNotBlank()) { Text("完成登录") }
        }
      }
    } else options.forEach { option ->
      item("$provider:${option.key}") {
        MochiTextField(fields[option.key].orEmpty(), {
          fields = fields + (option.key to it)
          vm.accountDraft.values = fields
        }, secure = true, placeholder = option.label)
      }
    }
    s.accountsError?.let { item { Text(it) } }
  }
  if (clear && existing != null) Confirm("清除凭据？", "需要重新授权后才能抓取额度。", "清除凭据", { clear = false }) {
    vm.clearAccountCredential(existing.id)
    close()
  }
}

private fun PricingDto.key() = listOf(model, deviceId, client, provider).joinToString("\u0000")

@Composable
internal fun Pricing(s: HubUiState, vm: HubViewModel) {
  val allowed = (s.management as? ManagementCapabilities.Ready)?.pricing == true
  var editing by rememberSaveable { mutableStateOf<String?>(null) }
  val previous = s.pricing.firstOrNull { it.key() == editing }
  LaunchedEffect(allowed) { if (allowed) vm.refreshPricing() }
  if (allowed && (previous != null || editing == "")) {
    BackHandler { editing = null }
    PriceEditor(previous, s.pricingSuggestions, vm, { editing = null })
    return
  }
  Page("手动定价", actions = { if (allowed) MochiBarButton("添加", { editing = "" }, navId = "add") }) {
    if (!allowed) item { MochiEmptyState("当前连接不支持手动定价") }
    else if (s.pricing.isEmpty()) item { MochiEmptyState("暂无手动定价") }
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
private fun PriceEditor(p: PricingDto?, suggestions: List<PricingSuggestionDto>, vm: HubViewModel, close: () -> Unit) {
  var model by rememberSaveable { mutableStateOf(p?.model.orEmpty()) }
  var device by rememberSaveable { mutableStateOf(p?.deviceId.orEmpty()) }
  var client by rememberSaveable { mutableStateOf(p?.client.orEmpty()) }
  var provider by rememberSaveable { mutableStateOf(p?.provider.orEmpty()) }
  var prices by rememberSaveable { mutableStateOf(arrayListOf(p?.inputPricePerMillion, p?.outputPricePerMillion,
    p?.cacheReadPricePerMillion, p?.cacheWritePricePerMillion).map { it?.toString() ?: "0" }.toTypedArray()) }
  val parsed = prices.map { it.nonNegativeAmount() }
  val valid = model.isNotBlank() && parsed.all { it != null }
  var delete by remember { mutableStateOf(false) }
  val matches = suggestions.filter { it.model == model }
  MochiLazyCompactTitleScaffold("编辑定价", navigationIcon = { MochiBackButton(onClick = close) },
    actions = {
      MochiBarButton("保存", {
        vm.savePricing(PricingRequestDto(model.trim(), device.trim(), client.trim(), provider.trim(),
          parsed[0]!!, parsed[1]!!, parsed[2]!!, parsed[3]!!), p)
        close()
      }, enabled = valid, navId = "save")
    }) {
    item { MochiTextField(model, { model = it }, placeholder = "模型名称") }
    if (matches.isNotEmpty()) item {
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
        MochiTextField(device, { device = it }, placeholder = "设备 ID")
        MochiTextField(client, { client = it }, placeholder = "工具")
        MochiTextField(provider, { provider = it }, placeholder = "提供商")
      }
    }
    item {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("美元 / 百万 Token，仅影响未来记录")
        listOf("输入", "输出", "缓存读取", "缓存写入").forEachIndexed { index, label ->
          Text(label, style = MochiTheme.textStyles.subhead)
          MochiTextField(prices[index], { v -> prices = prices.copyOf().also { it[index] = v } },
            error = if (parsed[index] == null) "请填写非负数" else null)
        }
      }
    }
    if (p != null) item {
      MochiListSection { MochiListRow("删除定价", destructive = true, onClick = { delete = true }) }
    }
  }
  if (delete && p != null) Confirm("删除定价？", p.model, "删除定价", { delete = false }) {
    vm.deletePricing(p)
    close()
  }
}
