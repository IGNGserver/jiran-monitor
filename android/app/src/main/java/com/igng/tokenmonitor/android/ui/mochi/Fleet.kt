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
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.overview.deviceSecondaryPeriods
import ui.feice.mochi.basic.Text
import kotlin.math.roundToInt

private fun LimitProviderDto.statusText(): String = when (status?.lowercase()) {
  "unauthorized" -> "凭据失效"
  "ratelimited", "sourceratelimited" -> "请求受限"
  "unavailable", "error" -> "获取失败"
  "notconfigured" -> "尚未配置"
  "ok", "active", "available" -> if (lastKnown || stale) "上次已知" else "正常"
  else -> if (lastKnown || stale) "上次已知" else status ?: "未知"
}

private fun LimitProviderDto.remaining(): String? = limitingWindow(this)?.let(::windowUsedPercent)
  ?.let { "剩余 ${(100 - it).roundToInt()}%" }

private fun LimitProviderDto.summary(): String {
  val window = limitingWindow(this)
  return listOfNotNull(providerDisplayName(provider), statusText(),
    window?.let { it.label ?: windowKindLabel(it.kind) },
    window?.resetDescription ?: window?.resetsAt?.let { "${formatIsoCompact(it)} 重置" },
    if (stale || lastKnown) (updatedAt ?: reporting?.receivedAt)?.let { "上次获取 ${formatIsoCompact(it)}" } else null
  ).joinToString("，")
}

@Composable
internal fun QuotaSummary(p: LimitProviderDto, peers: List<LimitProviderDto>, open: () -> Unit) {
  Link(limitAccountDisplayName(p, peers), p.remaining(), p.summary(), open)
}

@Composable
internal fun QuotaDetail(id: String, s: HubUiState) {
  val accounts = rememberActiveLimits(s.stats?.limits)?.providers.orEmpty()
  val account = accounts.singleOrNull { quotaIdentity(it) == id }
  Page(account?.let { limitAccountDisplayName(it, accounts) } ?: "账户额度") {
    if (account == null) item { MochiEmptyState("此账户已不在当前额度列表中") }
    else item { MochiListSection(header = account.summary()) { QuotaDetails(account) } }
  }
}

@Composable
internal fun QuotaDetails(p: LimitProviderDto) {
  MochiListRow("状态", value = p.statusText(), subtitle = if (p.stale || p.lastKnown) "上次已知数据" else null)
  MochiListRow("来源", value = p.sourceLabel, subtitle = (p.updatedAt ?: p.reporting?.receivedAt)?.let { formatIsoCompact(it) })
  val plan = limitPlanLabel(p)
  if (plan.isNotBlank()) MochiListRow("方案", value = plan)
  limitBalanceLines(p).forEach { MochiListRow(it) }
  val windows = meteredLimitWindows(p)
  val grouped = groupAntigravityWindows(windows)
  @Composable fun window(w: LimitWindowDto) {
    val percentage = windowUsedPercent(w)
    if (percentage != null && w.showMeter) {
      MochiProgressBar(((100 - percentage) / 100).toFloat().coerceIn(0f, 1f),
        Modifier.fillMaxWidth().padding(horizontal = 16.dp))
    }
    MochiListRow(w.label ?: windowKindLabel(w.kind),
      value = percentage?.let { "剩余 ${(100 - it).roundToInt()}%" } ?: "—",
      subtitle = w.resetDescription ?: w.resetsAt?.let { "${formatIsoCompact(it)} 重置" } ?: w.detail)
  }
  grouped?.groups?.forEach { group ->
    MochiListRow(group.title)
    group.items.forEach { window(it) }
  }
  (grouped?.ungrouped ?: windows).forEach { window(it) }
}

@Composable
internal fun Quotas(s: HubUiState, hub: HubViewModel, open: (String) -> Unit) {
  val page = rememberQuotaPage(s.stats?.limits)
  val projection = page.projection
  var selected by rememberSaveable { mutableStateOf<String?>(null) }
  val entries = keyedQuotas(projection.rows)
  val active = entries.firstOrNull { it.first == selected }?.second
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = canSplit()
    val list: @Composable () -> Unit = {
      Page("账户", back = false, refresh = hub::refreshAndAwaitSummary) {
        item { AccountTabs(true, open) }
        if (projection.sources.isNotEmpty() || projection.providers.isNotEmpty()) item {
          MochiListSection {
            if (projection.sources.isNotEmpty()) {
              MochiListPickerRow("来源", (listOf("全部来源") + projection.sources.map { it.second }).toImmutableList(),
                1 + projection.sources.indexOfFirst { it.first == projection.sourceFilter },
                { page.selectSource(projection.sources.getOrNull(it - 1)?.first.orEmpty()) })
            }
            if (projection.providers.isNotEmpty()) {
              MochiListPickerRow("提供商", (listOf("全部提供商") + projection.providers.map(::providerDisplayName)).toImmutableList(),
                1 + projection.providers.indexOf(projection.providerFilter),
                { page.selectProvider(projection.providers.getOrNull(it - 1).orEmpty()) })
            }
          }
        }
        if (entries.isEmpty()) item { MochiEmptyState("暂无额度记录") }
        else mochiListSection("quota", header = "账户") {
          rows(entries, key = { it.first }) { (key, p) ->
            if (wide) QuotaSummary(p, projection.rows) { selected = key }
            else MochiListDisclosure(
              limitAccountDisplayName(p, projection.rows), selected == key,
              { selected = if (it) key else null }, value = p.remaining(),
              subtitle = p.summary()
            ) { QuotaDetails(p) }
          }
        }
        if (s.devices.isNotEmpty()) mochiListSection("health", header = "设备健康") {
          rows(keyedDevices(s.devices), key = { it.key }) { (device, _) -> DeviceRow(device, open) }
        }
      }
    }
    if (!wide) list()
    else MochiListDetailScaffold(false, list) {
      Page("账户详情", back = false) {
        item { if (active == null) MochiEmptyState("选择账户") else MochiListSection { QuotaDetails(active) } }
      }
    }
  }
}

@Composable
private fun DeviceRow(d: DeviceDto, open: (String) -> Unit) {
  val id = d.deviceId?.takeIf { it.isNotBlank() }
  val status = deviceConnectionLabel(d.stale, d.clientStatus)
  val count = formatTokensShort(d.periods.today.totalTokens)
  val cost = rememberCostFormatter().format(d.periods.today.costUsd)
  MochiListRow(d.hostname ?: id ?: "未知设备", value = count,
    subtitle = "$status，${formatRelativeTime(d.receivedAt ?: d.updatedAt)}，$cost",
    chevron = id != null, onClick = if (id == null) null else ({ open(routeFor("device", id)) }))
}

@Composable
internal fun Devices(s: HubUiState, hub: HubViewModel, open: (String) -> Unit) {
  var selected by rememberSaveable { mutableStateOf<String?>(null) }
  val current = selected
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val split = canSplit()
    val list: @Composable () -> Unit = {
      Page("设备", back = false, refresh = { hub.refreshDevices().join() }) {
        if (s.devices.isEmpty()) item { MochiEmptyState(if (s.isLoading) "正在读取设备" else "暂无设备") }
        else mochiListSection("devices", header = "今日用量，${fleetOnlineCount(s.devices)} 台在线") {
          rows(keyedDevices(fleetSorted(s.devices)), key = { it.key }) { entry ->
            DeviceRow(entry.device) { route -> if (split) selected = entry.device.deviceId else open(route) }
          }
        }
      }
    }
    BackHandler(current != null && !split) { selected = null }
    if (split || current != null) {
      MochiListDetailScaffold(current != null, list) {
        if (current == null) Page("设备详情", back = false) { item { MochiEmptyState("选择设备") } }
        else key(current) { DeviceDetail(current, s, hub, open, inline = true, close = { selected = null }) }
      }
    } else list()
  }
}

@Composable
internal fun DeviceDetail(
  id: String, s: HubUiState, vm: HubViewModel, open: (String) -> Unit,
  inline: Boolean = false, close: () -> Unit = {}
) {
  val auth = s.authorization
  val d = s.visibleDevice(id)
  var seen by rememberSaveable(id) { mutableStateOf(false) }
  LaunchedEffect(id, d != null, s.isLoading) {
    if (d != null) seen = true else if (seen && !s.isLoading) close()
  }
  var period by rememberSaveable(id) { mutableIntStateOf(0) }
  var rename by rememberSaveable(id) { mutableStateOf(false) }
  var remove by remember(id) { mutableStateOf(false) }
  var name by rememberSaveable(id) { mutableStateOf("") }
  LaunchedEffect(id, auth, d != null) {
    if (d == null) return@LaunchedEffect
    if (auth?.authenticated == true) vm.refreshDeviceHistory(id)
    if (auth?.capabilities?.deviceDetail == true) vm.refreshDeviceDetail(id)
  }
  Page(d?.hostname ?: id, back = !inline, actions = {
    if (inline) MochiBarButton("关闭", close, navId = "close")
  }) {
    if (s.deviceDetailStatusId == id && s.deviceDetailError != null) item {
      Failure(s.deviceDetailError) { vm.refreshDeviceDetail(id) }
    }
    if (d == null) {
      item { MochiEmptyState("未找到设备") }
      return@Page
    }
    val p = listOf(d.periods.today, d.periods.month, d.periods.allTime)[period]
    item { MochiSegmentedControl(period, { period = it }, persistentListOf("今日", "本月", "全部")) }
    item { Readout(deviceConnectionLabel(d.stale, d.clientStatus), p.totalTokens, p.costUsd) }
    item {
      MochiListSection(header = "其他时段") {
        deviceSecondaryPeriods(period, d.periods).forEach { slot ->
          MochiListRow(slot.label, value = slot.period?.let { formatTokensShort(it.totalTokens) } ?: "—")
        }
      }
    }
    mochiListSection("tools", header = "工具") {
      rows(p.tools(), key = { it.key }) { tool ->
        var expanded by rememberSaveable { mutableStateOf(false) }
        val models = p.clientModels[tool.key].orEmpty()
        val count = if (tool.creditsOnly) tool.credits?.let(::formatCredits) else formatTokensShort(tool.tokens)
        if (models.isEmpty()) MochiListRow(ClientBranding.label(tool.key), value = count)
        else MochiListDisclosure(ClientBranding.label(tool.key), expanded, { expanded = it }, value = count) {
          models.entries.sortedByDescending { it.value }.forEach { (model, n) ->
            MochiListRow(model, value = formatTokensShort(n))
          }
        }
      }
    }
    s.deviceHistoryErrors[id]?.let { error ->
      item { Failure("设备历史加载失败，$error") { vm.refreshDeviceHistory(id) } }
    }
    s.deviceHistories[id]?.let { history ->
      item { TrendPlot(history.daily, "近 30 天", 30, today = FleetCalendar.today(s.fleetTimeZone)) }
    }
    item {
      MochiListSection(header = "采集诊断") {
        MochiListRow("系统", value = listOfNotNull(d.osName ?: d.platform, d.osVersion).joinToString(" "))
        MochiListRow("采集器", value = d.agentVersion ?: "—", subtitle = agentRuntimeLabel(d.agentRuntime))
        MochiListRow("最近上报", value = formatIsoCompact(d.receivedAt ?: d.updatedAt))
        d.wslStatus?.let { MochiListRow("WSL", value = wslStatusLabel(it.state)) }
        d.clientStatus.forEach { (client, state) ->
          MochiListRow(ClientBranding.label(client), value = clientStatusLabel(state))
        }
      }
    }
    if (auth?.authenticated == true) item {
      MochiListSection {
        if (auth.capabilities.deviceRename) {
          if (rename) {
            MochiTextField(name, { name = it }, placeholder = "设备名称")
            MochiListRow("保存名称", enabled = name.isNotBlank(), onClick = {
              vm.renameDevice(id, name.trim())
              rename = false
            })
            MochiListRow("取消", onClick = { rename = false })
          } else MochiListRow("重命名", onClick = { name = d.hostname.orEmpty(); rename = true })
        }
        if (auth.capabilities.deviceDelete) MochiListRow("删除设备", destructive = true, onClick = { remove = true })
      }
    }
  }
  if (remove && d != null && auth?.authenticated == true && auth.capabilities.deviceDelete) {
    Confirm("删除设备？", "将同时删除 ${d.hostname ?: id} 的历史记录。", "删除设备", { remove = false }) {
      vm.deleteDevice(id)
    }
  }
}
