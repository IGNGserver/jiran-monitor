package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.FleetCalendar
import com.igng.tokenmonitor.android.ui.*
import com.igng.tokenmonitor.android.ui.analytics.*
import com.igng.tokenmonitor.android.ui.components.*
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.basic.*
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.theme.MochiTheme
import java.time.Instant

// The session endpoint spells the last preset "allTime". The shared reader compares lowercase keys.
private fun matchingSessions(s: HubUiState) =
  modelSessionsFor(if (s.sessionsPeriod == "allTime") s.copy(sessionsPeriod = "alltime") else s)

@Composable
private fun rowsFor(s: HubUiState): List<ModelAnalyticsRow> {
  val p = ScopePeriod.resolve(s)
  return remember(p, s.devices, s.deviceDetails, s.sessions, s.sessionsPeriod, s.deviceFilter, s.analyticsPeriod, s.management) {
    buildModelRows(
      p, matchingSessions(s),
      devicePeriodsForKind(s.devices, s.deviceDetails, s.analyticsPeriod, s.deviceFilter)
    )
  }
}

private val modelSortLabels = listOf("用量", "费用", "输入", "输出", "名称")
private val analysisModeTabs = persistentListOf("工具", "模型", "趋势", "会话", "项目")

@Composable
internal fun Analysis(
  s: HubUiState,
  vm: HubViewModel,
  tab: Int,
  select: (Int) -> Unit,
  open: (String) -> Unit,
  back: Boolean = false
) {
  val scheme = MochiTheme.colorScheme
  val p = ScopePeriod.resolve(s)
  var query by rememberSaveable { mutableStateOf("") }
  var sort by rememberSaveable { mutableStateOf(ModelSort.Tokens) }
  var choosing by rememberSaveable { mutableStateOf(false) }
  val deviceSheet = rememberSaveableMochiSheetState(listOf(MochiSheetDetent.Medium, MochiSheetDetent.Large))
  val sortSheet = rememberSaveableMochiSheetState(listOf(MochiSheetDetent.Medium))
  var showDeviceSheet by rememberSaveable { mutableStateOf(false) }
  var showSortSheet by rememberSaveable { mutableStateOf(false) }

  val models = if (tab == 1) rowsFor(s) else emptyList()
  val devices = remember(s.devices) { s.devices.filter { !it.deviceId.isNullOrBlank() }.distinctBy { it.deviceId } }
  val activeDeviceLabel = if (s.deviceFilter == null) "全部设备"
  else devices.firstOrNull { it.deviceId == s.deviceFilter }?.hostname ?: s.deviceFilter
  val showDeviceAction = !(s.analyticsPeriod.needsRange && tab != 2)

  LaunchedEffect(tab, s.deviceFilter, s.analyticsPeriod, s.authorization?.capabilities?.sessionList, s.fleetTimeZone) {
    if (tab == 2) vm.refreshHistory()
    if (tab == 1 && !s.analyticsPeriod.needsRange) vm.refreshSessions()
  }

  val visibleModels = remember(models, query, sort) { queryModelRows(models, query, sort) }
  val matchedCompareCount = remember(models, s.comparisonModels) {
    s.comparisonModels.count { id -> models.any { it.name == id } }
  }
  val showCompareDock = tab == 1 && (choosing || s.comparisonModels.isNotEmpty())

  val pageTitle = if (back) when (tab) {
    0 -> "工具分析"
    1 -> "模型分析"
    else -> "趋势分析"
  } else "分析"

  val bodyContent: LazyListScope.() -> Unit = {
    item(key = "an-tabs") {
      MochiTabRow(
        tabs = analysisModeTabs,
        selectedIndex = tab,
        onSelect = { index ->
          when (index) {
            3 -> open("sessions")
            4 -> open("projects")
            else -> select(index)
          }
        },
        scrollable = true
      )
    }
    if (tab != 2) {
      item(key = "an-periods") {
        MochiPeriodStrip(s, vm)
      }
      if (s.analyticsPeriod.needsRange) {
        ScopePeriod.rangeSourceLabel(s.customRangeResult?.source)?.let { src ->
          item(key = "an-range-note") {
            Text(
              "区间统计使用全部设备汇总，$src",
              style = MochiTheme.textStyles.footnote,
              color = scheme.onSurfaceVariant
            )
          }
        }
      }
    }
    if (tab == 2) {
      trends(s, vm)
    } else if (p == null) {
      waiting(s, vm)
    } else if (tab == 0) {
      val tools = p.tools()
      if (tools.isEmpty()) {
        item(key = "an-tools-empty") { MochiEmptyState("当前时段暂无工具明细") }
      } else {
        item(key = "an-tools-sector") {
          MochiSectorShareCard(
            title = "工具份额",
            entries = tools,
            totalTokens = p.totalTokens,
            totalCost = p.costUsd,
            brandClients = true,
            onSelectEntry = { entry -> open(routeFor("client", entry.key, false)) }
          )
        }
        item(key = "an-tools-list") {
          ToolsRankingCard(tools, p.totalTokens, open)
        }
      }
    } else {
      val modelShares = topShareEntries(p.models, p.modelCosts, limit = 12)
      if (query.isBlank() && modelShares.isNotEmpty()) {
        item(key = "an-models-sector") {
          MochiSectorShareCard(
            title = "模型份额",
            entries = modelShares,
            totalTokens = p.totalTokens,
            totalCost = p.costUsd,
            brandClients = false,
            onSelectEntry = { entry -> open(routeFor("model", entry.key, false)) }
          )
        }
      }
      item(key = "an-models-toolbar") {
        MochiChipGroup(contentPadding = PaddingValues(0.dp), bleed = 16.dp) {
          MochiChip(
            label = "排序：${modelSortLabels[sort.ordinal]}",
            selected = false,
            onClick = {
              showSortSheet = true
              sortSheet.show()
            }
          )
          MochiChip(
            label = if (choosing) "结束选择" else "选择模型",
            selected = choosing,
            showCheck = true,
            onClick = { choosing = !choosing }
          )
          if (s.comparisonModels.size >= 2) {
            MochiChip(
              label = "比较模型 (${s.comparisonModels.size})",
              selected = true,
              onClick = { open("models/compare") }
            )
          }
        }
      }
      item(key = "an-models-search") {
        MochiSearchBar(query, { query = it }, placeholder = "搜索模型")
      }
      if (visibleModels.isEmpty()) {
        item(key = "an-models-empty") {
          MochiEmptyState(if (query.isBlank()) "当前时段没有模型明细" else "未找到匹配的模型")
        }
      } else if (choosing) {
        mochiListSection(
          "models-pick",
          header = "选择 2–4 个模型对比",
          footer = if (visibleModels.size > 100) "仅显示前 100 项" else null
        ) {
          rows(visibleModels.take(100), key = { it.name }) { row ->
            val picked = row.name in s.comparisonModels
            val money = rememberCostFormatter()
            MochiListRow(
              row.name,
              value = formatTokensShort(row.tokens),
              subtitle = row.costUsd?.let { money.format(it) },
              checked = picked,
              enabled = picked || s.comparisonModels.size < 4,
              onClick = { vm.toggleModelComparison(row.name) }
            )
          }
        }
      } else {
        item(key = "an-models-list") {
          ModelsRankingCard(visibleModels, p.totalTokens, open)
        }
      }
      if (showCompareDock) {
        item(key = "an-dock-spacer") { Spacer(Modifier.height(84.dp)) }
      }
    }
  }

  val topActions: @Composable RowScope.() -> Unit = {
    if (showDeviceAction) {
      MochiBarButton(
        text = activeDeviceLabel.take(10),
        onClick = {
          showDeviceSheet = true
          deviceSheet.show()
        },
        navId = "device-filter"
      )
    }
  }

  Box(Modifier.fillMaxSize()) {
    val refresh: suspend () -> Unit = {
      vm.refreshAndAwaitSummary()
      if (tab == 2) vm.refreshHistory()?.join()
    }
    if (back) {
      MochiLazyCompactTitleScaffold(
        title = pageTitle,
        navigationIcon = { MochiBackButton() },
        actions = topActions,
        onRefresh = refresh,
        contentSpacing = 16.dp,
        content = bodyContent
      )
    } else {
      MochiLazyLargeTitleScaffold(
        title = pageTitle,
        actions = topActions,
        onRefresh = refresh,
        contentSpacing = 16.dp,
        content = bodyContent
      )
    }

    MochiCompareDock(
      visible = showCompareDock,
      selectedCount = s.comparisonModels.size,
      matchedCount = matchedCompareCount,
      onClear = {
        vm.clearModelComparison()
        choosing = false
      },
      onCompare = { open("models/compare") },
      modifier = Modifier
        .align(Alignment.BottomCenter)
        .padding(bottom = (if (back) 16.dp else MochiTabScaffoldDefaults.contentBottomPadding()))
    )
  }

  MochiSheet(deviceSheet, MochiSheetPresentation.Adaptive, onDismiss = { showDeviceSheet = false }) {
    if (showDeviceSheet) {
      MochiLazySheetScaffold(
        header = { MochiSheetHeader("筛选设备") }
      ) {
        mochiListSection("device-filter-options") {
          row(key = "all") {
            MochiListRow(
              title = "全部设备",
              subtitle = "汇总全部 ${devices.size} 台设备",
              checked = s.deviceFilter == null,
              onClick = {
                vm.setDeviceFilter(null)
                deviceSheet.hide()
              }
            )
          }
          rows(devices, key = { it.deviceId.orEmpty() }) { device ->
            val online = deviceCountsAsOnline(device.stale, device.clientStatus)
            MochiListRow(
              title = device.hostname ?: device.deviceId.orEmpty(),
              subtitle = if (online) "在线" else "离线",
              checked = device.deviceId == s.deviceFilter,
              onClick = {
                vm.setDeviceFilter(device.deviceId)
                deviceSheet.hide()
              }
            )
          }
        }
      }
    }
  }

  MochiSheet(sortSheet, MochiSheetPresentation.Adaptive, onDismiss = { showSortSheet = false }) {
    if (showSortSheet) {
      MochiSheetHeader("排序方式")
      MochiSheetContent {
        MochiListSection {
          ModelSort.entries.forEach { option ->
            MochiListRow(
              title = modelSortLabels[option.ordinal],
              checked = sort == option,
              onClick = {
                sort = option
                sortSheet.hide()
              }
            )
          }
        }
      }
    }
  }
}

@Composable
private fun ToolsRankingCard(tools: List<ShareEntry>, totalTokens: Long, open: (String) -> Unit) {
  val scheme = MochiTheme.colorScheme
  val maxTool = tools.maxOfOrNull { if (it.creditsOnly) 0L else it.tokens } ?: 0L
  MochiListCard(Modifier.fillMaxWidth()) {
    Column {
      MochiSectionCardHeader(
        title = "用量排行",
        subtitle = "共 ${tools.size} 个工具，点击查看拆分",
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)
      )
      tools.forEachIndexed { idx, entry ->
        if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 48.dp))
        ToolRow(
          row = entry,
          fleet = false,
          open = open,
          totalTokens = totalTokens,
          maxTokens = maxTool,
          accentColor = mochiSeriesColor(idx, scheme)
        )
      }
      Spacer(Modifier.height(6.dp))
    }
  }
}

@Composable
private fun ModelsRankingCard(visibleModels: List<ModelAnalyticsRow>, totalTokens: Long, open: (String) -> Unit) {
  val scheme = MochiTheme.colorScheme
  val maxModel = visibleModels.maxOfOrNull { it.tokens } ?: 0L
  val shown = visibleModels.take(100)
  MochiListCard(Modifier.fillMaxWidth()) {
    Column {
      MochiSectionCardHeader(
        title = "模型明细",
        subtitle = if (visibleModels.size > 100) "共 ${visibleModels.size} 项，仅显示前 100 项" else "共 ${visibleModels.size} 项",
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)
      )
      shown.forEachIndexed { idx, row ->
        if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 36.dp))
        MochiShareRow(
          entry = ShareEntry(row.name, row.tokens, row.costUsd, estimated = false),
          totalTokens = totalTokens,
          maxTokens = maxModel,
          brandClient = false,
          accentColor = mochiSeriesColor(idx, scheme),
          onClick = { open(routeFor("model", row.name, false)) }
        )
      }
      Spacer(Modifier.height(6.dp))
    }
  }
}

@Composable
internal fun ClientDetail(id: String, s: HubUiState, fleet: Boolean, open: (String) -> Unit) {
  val scheme = MochiTheme.colorScheme
  val p = ScopePeriod.resolve(s)
  val direct = p?.clientModels?.get(id).orEmpty()
  val (split, costs) = if (direct.isEmpty()) modelsFromSessions(p, id)
  else direct to p?.clientModelCosts?.get(id).orEmpty()
  val allocated = direct.isEmpty() && p?.sessions.orEmpty().values.any {
    it.client == id && it.models.isNotEmpty() && it.modelCosts.isEmpty() && it.totalTokens > 0L
  }
  val sessions = matchingSessions(s).filter { it.session.client == id }
  val tool = p?.tools()?.find { it.key == id }
  val modelShares = remember(split, costs) { topShareEntries(split, costs, limit = 20) }

  MochiLazyCompactTitleScaffold(ClientBranding.label(id), navigationIcon = { MochiBackButton() }, contentSpacing = 16.dp) {
    if (tool == null) item { MochiEmptyState("当前时段没有该工具的数据") }
    else {
      if (!tool.creditsOnly) item {
        Readout(
          label = "${s.periodLabel()} · ${s.scopeLabel()}",
          tokens = tool.tokens,
          cost = tool.costUsd,
          statusBadge = if (tool.estimated) {
            { MochiStatusPill("估算", MochiSemantic.warning(scheme.isDark)) }
          } else null
        )
      }
      if (tool.credits != null || tool.creditsOnly) item {
        MochiMetricGrid(
          items = listOfNotNull(
            tool.credits?.let { MochiMetricTile("积分消耗", formatCredits(it), accent = MochiSemantic.orange(scheme.isDark)) },
            MochiMetricTile("统计范围", s.scopeLabel(), accent = scheme.primary)
          ),
          columns = 2
        )
      }
      if (sessions.isNotEmpty() && s.sessionCoverage() == SessionCoverage.Complete &&
        sessions.sumOf { it.session.totalTokens } == tool.tokens) {
        fun totalOf(read: (NormalizedSessionRow) -> Long?): Long? {
          val values = sessions.mapNotNull(read)
          return if (values.size == sessions.size) values.sum() else null
        }
        item {
          MochiTokenMixBar(
            input = totalOf { it.session.inputTokens },
            output = totalOf { it.session.outputTokens },
            cacheRead = totalOf { it.session.cacheReadTokens },
            cacheWrite = totalOf { it.session.cacheWriteTokens }
          )
        }
      }
      if (split.isEmpty()) item {
        MochiEmptyState(if (ScopePeriod.rangeLacksModelSplit(s)) "该时段的日报不含工具与模型的对应关系" else "暂无模型拆分")
      } else {
        if (modelShares.size >= 2) item {
          MochiSectorShareCard(
            title = "模型占比",
            entries = modelShares,
            totalTokens = tool.tokens,
            totalCost = tool.costUsd,
            brandClients = false,
            onSelectEntry = { open(routeFor("model", it.key, fleet)) }
          )
        }
        item {
          val maxModel = modelShares.maxOfOrNull { it.tokens } ?: 0L
          MochiListCard(Modifier.fillMaxWidth()) {
            Column {
              MochiSectionCardHeader(
                title = "模型拆分",
                subtitle = if (allocated) "部分费用按会话用量分摊" else null,
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)
              )
              modelShares.forEachIndexed { idx, entry ->
                if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 36.dp))
                MochiShareRow(
                  entry = entry,
                  totalTokens = tool.tokens,
                  maxTokens = maxModel,
                  brandClient = false,
                  accentColor = mochiSeriesColor(idx, scheme),
                  onClick = if (entry.key == "其他") null else ({ open(routeFor("model", entry.key, fleet)) })
                )
              }
            }
          }
        }
      }
      if (sessions.isNotEmpty()) mochiListSection("sessions", header = "已载入的会话") {
        rows(sessions, key = { it.key }) { row ->
          Link(
            row.session.projectLabel ?: row.session.sessionId ?: "会话",
            formatTokensShort(row.session.totalTokens),
            formatIsoCompact(row.session.lastUsedAt)
          ) { open(routeFor("session", row.key, fleet)) }
        }
      }
    }
  }
}

private fun HubUiState.scopeLabel(): String {
  val device = ScopePeriod.deviceId(this) ?: return "全部设备"
  return devices.find { it.deviceId == device }?.hostname ?: device
}

private fun ModelAnalyticsRow.comparisonValues(coverage: SessionCoverage): List<Double?> = listOf(
  tokens.toDouble(), costUsd, costPerMillionUsd, inputTokens?.toDouble(), outputTokens?.toDouble(),
  cacheReadTokens?.toDouble(), cacheWriteTokens?.toDouble(), cacheHitPercent,
  clients.size.toDouble(), devices.size.takeIf { it > 0 }?.toDouble(),
  sessions.size.takeIf { coverage == SessionCoverage.Complete }?.toDouble()
)

private fun ModelAnalyticsRow.metrics(money: CostFormatter, coverage: SessionCoverage) = linkedMapOf(
  "Token" to formatTokens(tokens), "费用" to costUsd?.let { money.format(it) },
  "每百万 Token" to costPerMillionUsd?.let { money.format(it) },
  "输入" to inputTokens?.let { formatTokens(it) }, "输出" to outputTokens?.let { formatTokens(it) },
  "缓存读取" to cacheReadTokens?.let { formatTokens(it) }, "缓存写入" to cacheWriteTokens?.let { formatTokens(it) },
  "缓存命中" to cacheHitPercent?.let { "%.1f%%".format(it) },
  "工具" to clients.size.toString(), "设备" to devices.size.takeIf { it > 0 }?.toString(),
  "会话" to coverage.countLabel(sessions.size)
)

@Composable
internal fun ModelDetail(id: String, s: HubUiState, vm: HubViewModel, fleet: Boolean, open: (String) -> Unit) {
  val scheme = MochiTheme.colorScheme
  val row = rowsFor(s).find { it.name == id }
  val money = rememberCostFormatter()
  val p = ScopePeriod.resolve(s)
  val (tools, toolCosts) = clientsFromPeriod(p, id).takeIf { it.first.isNotEmpty() } ?: clientsFromSessions(p, id)
  if (row == null) {
    Page(id) { item { MochiEmptyState("当前范围没有该模型的明细") } }
    return
  }
  val coverage = s.sessionCoverage()
  LaunchedEffect(s.deviceFilter, s.analyticsPeriod, s.authorization?.capabilities?.sessionList) {
    if (!s.analyticsPeriod.needsRange && s.sessionsPeriod.isNotEmpty() &&
      s.authorization?.capabilities?.sessionList == true && !s.sessionsLoaded && !s.sessionsLoading) {
      vm.refreshSessions()
    }
  }
  val toolShares = remember(tools, toolCosts) { topShareEntries(tools, toolCosts, limit = 16) }

  fun LazyListScope.measures() {
    item { Readout("${s.periodLabel()} · ${s.scopeLabel()}", row.tokens, row.costUsd) }
    item {
      MochiMetricGrid(
        items = listOf(
          MochiMetricTile("每百万 Token", row.costPerMillionUsd?.let { money.format(it) } ?: "—", accent = MochiSemantic.info(scheme.isDark)),
          MochiMetricTile("缓存命中", row.cacheHitPercent?.let { "%.1f%%".format(it) } ?: "—", accent = MochiSemantic.positive(scheme.isDark)),
          MochiMetricTile("来源工具", tools.size.toString(), accent = scheme.primary),
          MochiMetricTile("会话", coverage.countLabel(row.sessions.size) ?: "—", accent = MochiSemantic.violet(scheme.isDark))
        ),
        columns = 2
      )
    }
    item {
      MochiTokenMixBar(
        input = row.inputTokens,
        output = row.outputTokens,
        cacheRead = row.cacheReadTokens,
        cacheWrite = row.cacheWriteTokens
      )
    }
    item {
      val selected = id in s.comparisonModels
      Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        MochiButton(
          onClick = { vm.toggleModelComparison(id) },
          enabled = selected || s.comparisonModels.size < 4,
          style = if (selected) MochiButtonStyle.Tonal else MochiButtonStyle.Filled,
          modifier = Modifier.weight(1f)
        ) { Text(if (selected) "移出对比" else "加入对比") }
        if (s.comparisonModels.size >= 2) {
          MochiButton(
            onClick = { open(if (fleet) "models/compare?fleet=true" else "models/compare") },
            modifier = Modifier.weight(1f)
          ) { Text("查看对比 (${s.comparisonModels.size})") }
        }
      }
    }
  }

  fun LazyListScope.sources() {
    if (toolShares.size >= 2) item {
      MochiSectorShareCard(
        title = "来源工具占比",
        entries = toolShares,
        totalTokens = row.tokens,
        totalCost = row.costUsd,
        brandClients = true,
        onSelectEntry = { open(routeFor("client", it.key, fleet)) }
      )
    }
    if (toolShares.isNotEmpty()) item {
      val maxTool = toolShares.maxOfOrNull { it.tokens } ?: 0L
      MochiListCard(Modifier.fillMaxWidth()) {
        Column {
          MochiSectionCardHeader("来源工具", modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp))
          toolShares.forEachIndexed { idx, entry ->
            if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 48.dp))
            ToolRow(entry, fleet, open, row.tokens, maxTool, mochiSeriesColor(idx, scheme))
          }
        }
      }
    }
    if (row.projects.isNotEmpty()) item {
      val maxProj = row.projects.maxOfOrNull { it.tokens } ?: 0L
      MochiListCard(Modifier.fillMaxWidth()) {
        Column {
          MochiSectionCardHeader("相关项目", modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp))
          row.projects.forEachIndexed { idx, proj ->
            if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 36.dp))
            MochiShareRow(
              entry = ShareEntry(proj.label, proj.tokens, costUsd = null, estimated = false),
              totalTokens = row.tokens,
              maxTokens = maxProj,
              brandClient = false,
              accentColor = mochiSeriesColor(idx, scheme)
            )
          }
        }
      }
    }
  }

  fun LazyListScope.sessionLinks() {
    if (coverage != SessionCoverage.Complete) item {
      Text(
        if (coverage == SessionCoverage.Unknown) "当前范围未载入会话明细" else "仅统计已载入的会话",
        style = MochiTheme.textStyles.footnote,
        color = scheme.onSurfaceVariant
      )
    }
    if (row.sessions.isNotEmpty()) mochiListSection("sessions", header = "相关会话") {
      rows(row.sessions, key = { it.key }) {
        Link(it.label, formatTokensShort(it.tokens), if (it.costEstimated) "费用按用量分摊" else null) {
          open(routeFor("session", it.key, fleet))
        }
      }
    }
  }

  BoxWithConstraints(Modifier.fillMaxSize()) {
    if (canSplit(1600.dp) && row.sessions.isNotEmpty() && (tools.isNotEmpty() || row.projects.isNotEmpty())) {
      Row(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f)) { MochiLazyCompactTitleScaffold(id, navigationIcon = { MochiBackButton() }, contentSpacing = 16.dp) { measures() } }
        Box(Modifier.weight(1f)) { MochiLazyCompactTitleScaffold("来源与项目", contentSpacing = 16.dp) { sources() } }
        Box(Modifier.weight(1f)) { MochiLazyCompactTitleScaffold("会话", contentSpacing = 16.dp) { sessionLinks() } }
      }
    } else MochiLazyCompactTitleScaffold(id, navigationIcon = { MochiBackButton() }, contentSpacing = 16.dp) {
      measures()
      sources()
      sessionLinks()
    }
  }
}

@Composable
internal fun Compare(s: HubUiState, vm: HubViewModel, fleet: Boolean, open: (String) -> Unit) {
  val scheme = MochiTheme.colorScheme
  val money = rememberCostFormatter()
  val rows = rowsFor(s).filter { it.name in s.comparisonModels }
  MochiLazyCompactTitleScaffold(
    "模型对比",
    navigationIcon = { MochiBackButton() },
    actions = { MochiBarButton("清空", vm::clearModelComparison, navId = "clear") },
    contentSpacing = 16.dp
  ) {
    item(key = "cmp-chips") {
      MochiChipGroup(wrap = true, contentPadding = PaddingValues(0.dp)) {
        s.comparisonModels.forEach { id ->
          key(id) {
            MochiRemovableChip(label = id, onRemove = { vm.toggleModelComparison(id) })
          }
        }
      }
    }
    if (rows.size < 2) item { MochiEmptyState("当前范围内至少需要两个模型") }
    else {
      val coverage = s.sessionCoverage()
      val metrics = rows.associate { it.name to it.metrics(money, coverage) }
      val numbers = rows.map { it.comparisonValues(coverage) }
      metrics.values.first().keys.forEachIndexed { index, metric ->
        val peak = numbers.mapNotNull { it[index] }.maxOrNull() ?: 0.0
        item(key = "cmp-$metric") {
          MochiListCard(Modifier.fillMaxWidth()) {
            Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
              MochiSectionCardHeader(metric)
              rows.forEachIndexed { i, row ->
                val value = metrics[row.name]?.get(metric) ?: "—"
                val color = mochiSeriesColor(i, scheme)
                val fraction = numbers[i][index]?.let { if (peak > 0.0) (it / peak).toFloat().coerceIn(0f, 1f) else 0f } ?: 0f
                val isTop = peak > 0.0 && numbers[i][index] == peak
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                  Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(
                      row.name,
                      style = MochiTheme.textStyles.subhead.copy(fontWeight = if (isTop) FontWeight.SemiBold else FontWeight.Normal),
                      color = scheme.onSurface,
                      modifier = Modifier.weight(1f)
                    )
                    Text(
                      value,
                      style = MochiTheme.textStyles.subhead.copy(
                        fontWeight = if (isTop) FontWeight.Bold else FontWeight.Medium,
                        fontFeatureSettings = "tnum"
                      ),
                      color = if (isTop) color else scheme.onSurfaceVariant
                    )
                  }
                  MochiProgressBar(fraction, Modifier.fillMaxWidth(), color = color, height = 6.dp)
                }
              }
            }
          }
        }
      }
    }
  }
}

@Composable
internal fun Records(s: HubUiState, vm: HubViewModel, projects: Boolean, open: (String) -> Unit) {
  val scheme = MochiTheme.colorScheme
  var query by rememberSaveable { mutableStateOf("") }
  var sort by rememberSaveable { mutableIntStateOf(0) }
  LaunchedEffect(projects, s.deviceFilter, s.analyticsPeriod, s.authorization?.capabilities?.sessionList) {
    if (!projects) vm.refreshSessions()
    else if (s.authorization?.capabilities?.deviceDetail == true) s.deviceFilter?.let { vm.refreshDeviceDetail(it) }
  }
  var selected by rememberSaveable(s.deviceFilter, s.analyticsPeriod) { mutableStateOf<String?>(null) }
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = !projects && canSplit()
    val listPane: @Composable () -> Unit = {
      MochiLazyCompactTitleScaffold(
        title = if (projects) "项目" else "会话",
        navigationIcon = { MochiBackButton() },
        searchBar = { MochiSearchBar(query, { query = it }, placeholder = "搜索已载入记录") },
        contentSpacing = 16.dp
      ) {
        item(key = "rec-sort") {
          val options = if (projects) listOf("用量", "费用", "名称") else listOf("最近", "用量", "费用", "名称")
          MochiChipGroup(contentPadding = PaddingValues(0.dp), bleed = 16.dp) {
            options.forEachIndexed { idx, label ->
              key(label) {
                MochiChip(label = label, selected = sort == idx, onClick = { sort = idx })
              }
            }
          }
        }
        if (projects) {
          val list = queryProjects(ScopePeriod.resolve(s)?.projects.orEmpty(), query, ProjectSort.entries[sort])
          if (list.isEmpty()) item { MochiEmptyState("未找到项目") }
          else item(key = "rec-projects") {
            val total = list.sumOf { it.tokens }.coerceAtLeast(1L)
            val maxProj = list.maxOfOrNull { it.tokens } ?: 0L
            MochiListCard(Modifier.fillMaxWidth()) {
              Column {
                MochiSectionCardHeader(
                  title = "项目用量",
                  subtitle = if (s.stats?.projectsIncomplete == true || s.stats?.periodProjectsOmitted == true) "部分项目未上报" else "共 ${list.size} 个项目",
                  modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)
                )
                list.forEachIndexed { idx, proj ->
                  if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 36.dp))
                  MochiShareRow(
                    entry = ShareEntry(proj.label, proj.tokens, proj.costUsd, estimated = false),
                    totalTokens = total,
                    maxTokens = maxProj,
                    brandClient = false,
                    accentColor = mochiSeriesColor(idx, scheme)
                  )
                }
              }
            }
          }
        } else {
          val list = querySessionRows(matchingSessions(s), query, SessionSort.entries[sort])
          when {
            s.sessionsLoading -> item { MochiOverviewSkeleton() }
            s.sessionsError != null -> item { Failure(s.sessionsError) { vm.refreshSessions() } }
            list.isEmpty() -> item { MochiEmptyState("未找到会话") }
          }
          val zone = FleetCalendar.zone(s.fleetTimeZone)
          val groups = if (sort == SessionSort.Recent.ordinal) list.groupBy {
            runCatching { Instant.parse(it.session.lastUsedAt).atZone(zone).toLocalDate().toString() }
              .getOrDefault("日期未知")
          } else mapOf("会话" to list)
          groups.forEach { (date, entries) ->
            mochiListSection("sessions-$date", header = date) {
              rows(entries, key = { it.key }) { row ->
                val session = row.session
                Link(
                  session.projectLabel ?: session.sessionId ?: "会话",
                  formatTokensShort(session.totalTokens),
                  formatIsoCompact(session.lastUsedAt)
                ) { if (wide) selected = row.key else open(routeFor("session", row.key)) }
              }
            }
          }
          if (s.sessionsTotal > 0) item {
            Text(
              "已载入 ${s.sessionsShown} 条，共 ${s.sessionsTotal} 条" +
                if (s.stats?.sessionDetailsOmitted == true) "（部分会话未上报）" else "",
              style = MochiTheme.textStyles.footnote,
              color = scheme.onSurfaceVariant
            )
          }
        }
      }
    }
    val session = selected
    if (!wide && session == null) listPane()
    else {
      androidx.activity.compose.BackHandler(session != null) { selected = null }
      MochiListDetailScaffold(session != null, listPane) {
        if (session == null) Page("会话详情", back = false) { item { MochiEmptyState("选择会话") } }
        else key(session) { SessionDetail(session, s, false, open, close = { selected = null }) }
      }
    }
  }
}

@Composable
internal fun SessionDetail(
  key: String, s: HubUiState, fleet: Boolean, open: (String) -> Unit, close: (() -> Unit)? = null
) {
  val row = matchingSessions(s).find { it.key == key }?.session
  MochiLazyCompactTitleScaffold(
    "会话详情",
    navigationIcon = if (close == null) ({ MochiBackButton() }) else null,
    actions = { if (close != null) MochiBarButton("关闭", close, navId = "close") },
    contentSpacing = 16.dp
  ) {
    if (row == null) item { MochiEmptyState("会话已不在当前范围内") }
    else {
      item { Readout(row.projectLabel ?: row.sessionId ?: "会话", row.totalTokens, row.costUsd) }
      item {
        MochiMetricGrid(
          items = listOf(
            MochiMetricTile("消息", row.messageCount.toString()),
            MochiMetricTile("开始", formatIsoCompact(row.startedAt)),
            MochiMetricTile("最近使用", formatIsoCompact(row.lastUsedAt)),
            MochiMetricTile("推理（可能重叠）", row.reasoningTokens?.let { formatTokensShort(it) } ?: "—")
          ),
          columns = 2
        )
      }
      item {
        MochiTokenMixBar(
          input = row.inputTokens,
          output = row.outputTokens,
          cacheRead = row.cacheReadTokens,
          cacheWrite = row.cacheWriteTokens
        )
      }
      if (row.models.isNotEmpty()) mochiListSection("models", header = "相关模型") {
        rows(row.models.entries.toList(), key = { it.key }) { (name, n) ->
          Link(name, formatTokensShort(n)) { open(routeFor("model", name, fleet)) }
        }
      }
    }
  }
}
