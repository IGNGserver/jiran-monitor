package com.igng.tokenmonitor.android.ui.mochi

import androidx.activity.compose.BackHandler
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.*
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.overview.deviceSecondaryPeriods
import kotlinx.collections.immutable.persistentListOf
import ui.feice.mochi.anim.mochiReduceMotion
import ui.feice.mochi.basic.*
import ui.feice.mochi.effect.content.MochiBlurVisibility
import ui.feice.mochi.icons.MochiLucideIcon
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.theme.MochiTheme
import kotlin.math.roundToInt

/** Resolve a stable unique key for pushing QuotaDetail without ever falling back to a tab switch. */
internal fun stableQuotaKey(p: LimitProviderDto, peers: List<LimitProviderDto>): String =
  keyedQuotas(peers).firstOrNull { it.second === p }?.first ?: quotaIdentity(p)

@Composable
internal fun QuotaSummary(p: LimitProviderDto, peers: List<LimitProviderDto>, open: () -> Unit) {
  MochiQuotaCardRow(p, peers, onClick = open)
}

@Composable
internal fun QuotaDetail(id: String, s: HubUiState) {
  val scheme = MochiTheme.colorScheme
  val accounts = rememberActiveLimits(s.stats?.limits)?.providers.orEmpty()
  val account = keyedQuotas(accounts).firstOrNull { it.first == id }?.second
    ?: accounts.singleOrNull { quotaIdentity(it) == id }

  MochiLazyCompactTitleScaffold(
    account?.let { limitAccountDisplayName(it, accounts) } ?: "账户额度",
    navigationIcon = { MochiBackButton() },
    contentSpacing = 16.dp
  ) {
    if (account == null) item { MochiEmptyState("此账户已不在当前额度列表中") }
    else {
      val (statusLabel, statusTint, statusBg) = quotaStatusMeta(account, scheme)
      val limiting = limitingWindow(account)
      val limitingPct = limiting?.let(::windowUsedPercent)?.let { (100.0 - it).coerceIn(0.0, 100.0) }
      item {
        MochiListCard(Modifier.fillMaxWidth()) {
          Column(
            modifier = Modifier.fillMaxWidth().padding(18.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp)
          ) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.SpaceBetween
            ) {
              Text(
                providerDisplayName(account.provider),
                style = MochiTheme.textStyles.subhead.copy(fontWeight = FontWeight.Medium),
                color = scheme.onSurfaceVariant
              )
              MochiStatusPill(statusLabel, statusTint, statusBg)
            }
            if (limitingPct != null && limiting != null) {
              MochiGauge(
                value = limitingPct.toFloat(),
                range = 0f..100f,
                label = limiting.label ?: windowKindLabel(limiting.kind),
                minLabel = "0%",
                maxLabel = "100%",
                color = mochiSeverityColor(limitingPct, scheme)
              )
              val reset = limiting.resetDescription ?: limiting.resetsAt?.let { "${formatIsoCompact(it)} 重置" }
              val compactReset = compactQuotaResetLabel(reset)
              if (!compactReset.isNullOrBlank()) {
                Text(compactReset, style = MochiTheme.textStyles.footnote, color = scheme.onSurfaceVariant)
              }
            }
          }
        }
      }
      item {
        MochiListCard(Modifier.fillMaxWidth()) {
          Column {
            MochiSectionCardHeader(
              "额度明细",
              modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 6.dp)
            )
            QuotaDetails(account)
          }
        }
      }
    }
  }
}

@Composable
internal fun QuotaDetails(p: LimitProviderDto) {
  val scheme = MochiTheme.colorScheme
  val (statusLabel, _, _) = quotaStatusMeta(p, scheme)
  MochiListRow("状态", value = statusLabel, subtitle = if (p.stale || p.lastKnown) "上次已知数据" else null)
  MochiListRow("来源", value = p.sourceLabel, subtitle = (p.updatedAt ?: p.reporting?.receivedAt)?.let { formatIsoCompact(it) })
  val plan = limitPlanLabel(p)
  if (plan.isNotBlank()) MochiListRow("方案", value = plan)
  limitBalanceLines(p).forEach { MochiListRow(it) }
  val windows = meteredLimitWindows(p)
  val grouped = groupAntigravityWindows(windows)

  @Composable fun windowMeter(w: LimitWindowDto) {
    val used = windowUsedPercent(w)
    val remaining = used?.let { (100.0 - it).coerceIn(0.0, 100.0) }
    val title = w.label ?: windowKindLabel(w.kind)
    val rawReset = w.resetDescription ?: w.resetsAt?.let { "${formatIsoCompact(it)} 重置" } ?: w.detail
    val compactReset = compactQuotaResetLabel(rawReset)
    if (remaining != null && w.showMeter) {
      val meterColor = mochiSeverityColor(remaining, scheme)
      Column(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(7.dp)
      ) {
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.SpaceBetween
        ) {
          Text(
            title,
            style = MochiTheme.textStyles.subhead.copy(fontWeight = FontWeight.Medium),
            color = scheme.onSurface,
            maxLines = 1,
            modifier = Modifier.weight(1f)
          )
          Spacer(Modifier.width(8.dp))
          Text(
            "${remaining.roundToInt()}%",
            style = MochiTheme.textStyles.subhead.copy(
              fontWeight = FontWeight.Bold,
              fontFeatureSettings = "tnum"
            ),
            color = meterColor,
            maxLines = 1
          )
        }
        MochiProgressBar(
          progress = (remaining / 100.0).toFloat().coerceIn(0f, 1f),
          modifier = Modifier.fillMaxWidth(),
          color = meterColor,
          height = 6.dp
        )
        if (!compactReset.isNullOrBlank()) {
          Text(
            compactReset,
            style = MochiTheme.textStyles.footnote.copy(fontFeatureSettings = "tnum"),
            color = scheme.onSurfaceVariant,
            maxLines = 2
          )
        }
      }
    } else {
      MochiListRow(
        title,
        value = remaining?.let { "${it.roundToInt()}%" } ?: "—",
        subtitle = compactReset
      )
    }
  }

  grouped?.groups?.forEach { group ->
    MochiListRow(group.title)
    group.items.forEach { windowMeter(it) }
  }
  (grouped?.ungrouped ?: windows).forEach { windowMeter(it) }
}

@Composable
internal fun Quotas(
  s: HubUiState,
  hub: HubViewModel,
  open: (String) -> Unit,
  back: Boolean = false
) {
  val scheme = MochiTheme.colorScheme
  val page = rememberQuotaPage(s.stats?.limits)
  val projection = page.projection
  var selected by rememberSaveable { mutableStateOf<String?>(null) }
  val entries = keyedQuotas(projection.rows)
  val active = entries.firstOrNull { it.first == selected }?.second

  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = canSplit()
    val body: LazyListScope.() -> Unit = {
      if (!back) item(key = "q-tabs") { AccountTabs(true, open) }
      if (projection.sources.size > 1) item(key = "q-sources") {
        MochiChipGroup(contentPadding = PaddingValues(0.dp), bleed = 16.dp) {
          key("all-src") {
            MochiChip("全部来源", projection.sourceFilter.isEmpty(), { page.selectSource("") })
          }
          projection.sources.forEach { (id, label) ->
            key("src:$id") {
              MochiChip(label, projection.sourceFilter == id, { page.selectSource(id) })
            }
          }
        }
      }
      if (projection.providers.size > 1) item(key = "q-providers") {
        MochiChipGroup(contentPadding = PaddingValues(0.dp), bleed = 16.dp) {
          key("all-prov") {
            MochiChip("全部提供商", projection.providerFilter.isEmpty(), { page.selectProvider("") })
          }
          projection.providers.forEach { providerId ->
            key("prov:$providerId") {
              MochiChip(
                providerDisplayName(providerId),
                projection.providerFilter == providerId,
                { page.selectProvider(providerId) }
              )
            }
          }
        }
      }
      if (entries.isEmpty()) item(key = "q-empty") { MochiEmptyState("暂无额度记录") }
      else item(key = "q-list") {
        MochiListCard(Modifier.fillMaxWidth()) {
          Column {
            MochiSectionCardHeader(
              "额度账户",
              badge = "${entries.size}",
              modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)
            )
            entries.forEachIndexed { idx, (key, provider) ->
              if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 16.dp))
              if (wide) {
                MochiQuotaCardRow(provider, projection.rows, onClick = { selected = key })
              } else {
                MochiQuotaCardRow(
                  provider = provider,
                  peers = projection.rows,
                  expanded = selected == key,
                  onClick = { selected = if (selected == key) null else key },
                  detailContent = { QuotaDetails(provider) }
                )
              }
            }
          }
        }
      }
      if (s.devices.isNotEmpty()) item(key = "q-device-health") {
        val online = fleetOnlineCount(s.devices)
        MochiListSection(header = "设备健康") {
          MochiListRow(
            title = "查看全部设备",
            value = "$online / ${s.devices.size} 在线",
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("monitor-smartphone", MochiSemantic.info(scheme.isDark)) },
            chevron = true,
            onClick = { open("drill/devices") }
          )
        }
      }
    }

    val list: @Composable () -> Unit = {
      if (back) {
        MochiLazyCompactTitleScaffold(
          title = "账户额度",
          navigationIcon = { MochiBackButton() },
          onRefresh = hub::refreshAndAwaitSummary,
          contentSpacing = 16.dp,
          content = body
        )
      } else {
        MochiLazyLargeTitleScaffold(
          title = "账户",
          onRefresh = hub::refreshAndAwaitSummary,
          contentSpacing = 16.dp,
          content = body
        )
      }
    }

    if (!wide) list()
    else MochiListDetailScaffold(false, list) {
      MochiLazyCompactTitleScaffold("账户详情", contentSpacing = 16.dp) {
        item {
          if (active == null) MochiEmptyState("选择账户")
          else MochiListCard(Modifier.fillMaxWidth()) {
            Column {
              MochiSectionCardHeader(
                limitAccountDisplayName(active, projection.rows),
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 6.dp)
              )
              QuotaDetails(active)
            }
          }
        }
      }
    }
  }
}

@Composable
internal fun Devices(
  s: HubUiState,
  hub: HubViewModel,
  open: (String) -> Unit,
  back: Boolean = false
) {
  var selected by rememberSaveable { mutableStateOf<String?>(null) }
  val current = selected
  val sorted = remember(s.devices) { fleetSorted(s.devices) }
  val activeDevices = remember(sorted) { sorted.filter { deviceCountsAsOnline(it.stale, it.clientStatus) } }

  BoxWithConstraints(Modifier.fillMaxSize()) {
    val split = canSplit()
    val body: LazyListScope.() -> Unit = {
      if (s.devices.isEmpty()) {
        item { MochiEmptyState(if (s.isLoading) "正在读取设备" else "暂无设备") }
      } else {
        if (activeDevices.size >= 2) {
          item(key = "dev-compare") {
            MochiDeviceComparisonCard(
              devices = activeDevices,
              title = "今日对比",
              badge = "${fleetOnlineCount(s.devices)}/${s.devices.size} 在线",
              limit = 8,
              modifier = Modifier.animateItem()
            )
          }
        }
        item(key = "dev-list") {
          val keyed = keyedDevices(sorted)
          MochiListCard(Modifier.fillMaxWidth().animateItem()) {
            Column {
              MochiSectionCardHeader(
                title = "全部设备",
                badge = "${fleetOnlineCount(s.devices)}/${s.devices.size} 在线",
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)
              )
              keyed.forEachIndexed { idx, entry ->
                val id = entry.device.deviceId?.takeIf { it.isNotBlank() }
                if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 64.dp))
                MochiDeviceRow(
                  device = entry.device,
                  selected = split && current == id,
                  onClick = id?.let { deviceId ->
                    {
                      if (split) selected = deviceId else open(routeFor("device", deviceId))
                    }
                  }
                )
              }
            }
          }
        }
      }
    }

    val list: @Composable () -> Unit = {
      if (back) {
        MochiLazyCompactTitleScaffold(
          title = "设备",
          navigationIcon = { MochiBackButton() },
          onRefresh = { hub.refreshDevices().join() },
          contentSpacing = 16.dp,
          content = body
        )
      } else {
        MochiLazyLargeTitleScaffold(
          title = "设备",
          onRefresh = { hub.refreshDevices().join() },
          contentSpacing = 16.dp,
          content = body
        )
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
  val scheme = MochiTheme.colorScheme
  val auth = s.authorization
  val d = s.visibleDevice(id)
  var seen by rememberSaveable(id) { mutableStateOf(false) }
  LaunchedEffect(id, d != null, s.isLoading) {
    if (d != null) seen = true else if (seen && !s.isLoading) close()
  }
  var period by rememberSaveable(id) { mutableIntStateOf(0) }
  var remove by remember(id) { mutableStateOf(false) }
  LaunchedEffect(id, auth, d != null) {
    if (d == null) return@LaunchedEffect
    if (auth?.authenticated == true) vm.refreshDeviceHistory(id)
    if (auth?.capabilities?.deviceDetail == true) vm.refreshDeviceDetail(id)
  }

  MochiLazyCompactTitleScaffold(
    d?.hostname ?: id,
    navigationIcon = if (!inline) ({ MochiBackButton() }) else null,
    actions = { if (inline) MochiBarButton("关闭", close, navId = "close") },
    contentSpacing = 16.dp
  ) {
    if (s.deviceDetailStatusId == id && s.deviceDetailError != null) item {
      Failure(s.deviceDetailError) { vm.refreshDeviceDetail(id) }
    }
    if (d == null) {
      item { MochiEmptyState("未找到设备") }
      return@MochiLazyCompactTitleScaffold
    }
    val p = listOf(d.periods.today, d.periods.month, d.periods.allTime)[period]
    val online = deviceCountsAsOnline(d.stale, d.clientStatus)
    item { MochiSegmentedControl(period, { period = it }, persistentListOf("今日", "本月", "全部")) }
    item {
      Readout(
        label = listOfNotNull(d.osName ?: d.platform, d.osVersion).joinToString(" ").ifBlank { "设备用量" },
        tokens = p.totalTokens,
        cost = p.costUsd,
        statusBadge = {
          MochiStatusPill(
            deviceConnectionLabel(d.stale, d.clientStatus),
            if (online) MochiSemantic.positive(scheme.isDark) else scheme.onSurfaceVariant
          )
        }
      )
    }
    item {
      val slots = deviceSecondaryPeriods(period, d.periods)
      MochiMetricGrid(
        items = slots.map { slot ->
          val nextIndex = when (slot.label) {
            "今日" -> 0
            "本月" -> 1
            "全部" -> 2
            else -> period
          }
          MochiMetricTile(
            label = slot.label,
            value = slot.period?.let { formatTokensShort(it.totalTokens) } ?: "—",
            onClick = { period = nextIndex }
          )
        },
        columns = 2
      )
    }
    val tools = p.tools()
    val loadingTools = tools.isEmpty() &&
      auth?.capabilities?.deviceDetail == true &&
      (id !in s.deviceDetails) &&
      ((s.deviceDetailStatusId == id && s.deviceDetailLoading) || s.deviceDetailError == null)
    if (tools.isNotEmpty() || loadingTools) item(key = "dev-tools") {
      val reduce = mochiReduceMotion()
      Crossfade(
        targetState = tools.isNotEmpty(),
        animationSpec = tween(if (reduce) 0 else 220),
        label = "deviceToolsSlot",
        modifier = Modifier.animateItem()
      ) { hasTools ->
        if (!hasTools) {
          MochiCardSkeleton(height = 148.dp)
        } else {
          val maxTool = tools.maxOfOrNull { if (it.creditsOnly) 0L else it.tokens } ?: 0L
          MochiListCard(Modifier.fillMaxWidth()) {
            Column {
              MochiSectionCardHeader("工具用量", modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp))
              tools.forEachIndexed { idx, tool ->
                if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 48.dp))
                var expanded by rememberSaveable(tool.key) { mutableStateOf(false) }
                val models = p.clientModels[tool.key].orEmpty()
                MochiShareRow(
                  entry = tool,
                  totalTokens = p.totalTokens,
                  maxTokens = maxTool,
                  brandClient = true,
                  accentColor = mochiSeriesColor(idx, scheme),
                  onClick = if (models.isEmpty()) null else ({ expanded = !expanded })
                )
                if (models.isNotEmpty()) {
                  MochiBlurVisibility(visible = expanded) {
                    Column(Modifier.padding(start = 32.dp, bottom = 6.dp)) {
                      models.entries.sortedByDescending { it.value }.forEach { (model, n) ->
                        MochiListRow(model, value = formatTokensShort(n))
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    s.deviceHistoryErrors[id]?.let { error ->
      item(key = "dev-history-err") { Failure("设备历史加载失败，$error") { vm.refreshDeviceHistory(id) } }
    }
    val history = s.deviceHistories[id]
    val loadingHistory = history == null &&
      auth?.authenticated == true &&
      s.deviceHistoryErrors[id] == null &&
      (id in s.deviceHistoryLoadingIds)
    if (history != null || loadingHistory) item(key = "dev-history") {
      val reduce = mochiReduceMotion()
      Crossfade(
        targetState = history != null,
        animationSpec = tween(if (reduce) 0 else 220),
        label = "deviceHistorySlot",
        modifier = Modifier.animateItem()
      ) { hasHistory ->
        if (!hasHistory) {
          MochiCardSkeleton(height = 260.dp)
        } else {
          TrendPlot(requireNotNull(history).daily, "近 30 天", 30, today = FleetCalendar.today(s.fleetTimeZone))
        }
      }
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
    if (auth?.authenticated == true && (auth.capabilities.deviceRename || auth.capabilities.deviceDelete)) {
      if (auth.capabilities.deviceRename) item {
        MochiListSection(header = "设备管理") {
          MochiListInputRow(
            title = "重命名",
            value = d.hostname.orEmpty(),
            placeholder = "设备名称",
            validate = { if (it.isBlank()) "请输入设备名称" else null },
            onConfirm = { vm.renameDevice(id, it.trim()) },
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("pencil", MochiSemantic.info(scheme.isDark)) }
          )
        }
      }
      if (auth.capabilities.deviceDelete) item {
        MochiListSection {
          MochiListButton("删除设备", onClick = { remove = true }, destructive = true, centered = true)
        }
      }
    }
  }
  if (remove && d != null && auth?.authenticated == true && auth.capabilities.deviceDelete) {
    Confirm("删除设备？", "将同时删除 ${d.hostname ?: id} 的历史记录。", "删除设备", { remove = false }) {
      vm.deleteDevice(id)
    }
  }
}
