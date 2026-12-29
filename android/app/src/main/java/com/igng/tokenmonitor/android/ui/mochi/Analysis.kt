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
import androidx.compose.foundation.lazy.LazyListScope
import com.igng.tokenmonitor.android.ui.analytics.*
import com.igng.tokenmonitor.android.ui.components.*
import ui.feice.mochi.basic.Text
import com.igng.tokenmonitor.android.data.model.FleetCalendar
import java.time.Instant

// The session endpoint spells the last preset "allTime". The shared reader compares lowercase keys.
private fun matchingSessions(s: HubUiState) =
  modelSessionsFor(if (s.sessionsPeriod == "allTime") s.copy(sessionsPeriod = "alltime") else s)

@Composable
private fun rowsFor(s: HubUiState): List<ModelAnalyticsRow> {
  val p = ScopePeriod.resolve(s)
  return remember(p, s.devices, s.deviceDetails, s.sessions, s.sessionsPeriod, s.deviceFilter, s.analyticsPeriod, s.management) {
    buildModelRows(p, matchingSessions(s),
      devicePeriodsForKind(s.devices, s.deviceDetails, s.analyticsPeriod, s.deviceFilter))
  }
}

@Composable
internal fun Analysis(s: HubUiState, vm: HubViewModel, tab: Int, select: (Int) -> Unit, open: (String) -> Unit) {
  val p = ScopePeriod.resolve(s)
  var query by rememberSaveable { mutableStateOf("") }
  var sort by rememberSaveable { mutableStateOf(ModelSort.Tokens) }
  var choosing by rememberSaveable { mutableStateOf(false) }
  val money = rememberCostFormatter()
  val models = if (tab == 1) rowsFor(s) else emptyList()
  val devices = s.devices.filter { !it.deviceId.isNullOrBlank() }.distinctBy { it.deviceId }
  LaunchedEffect(tab, s.deviceFilter, s.analyticsPeriod, s.authorization?.capabilities?.sessionList, s.fleetTimeZone) {
    if (tab == 2) vm.refreshHistory()
    if (tab == 1 && !s.analyticsPeriod.needsRange) vm.refreshSessions()
  }
  Page("分析", back = false, actions = { if (tab != 2) PeriodAction(s, vm) }, refresh = {
    vm.refreshAndAwaitSummary()
    if (tab == 2) vm.refreshHistory()?.join()
  }) {
    item {
      MochiSegmentedControl(tab, select, persistentListOf("工具", "模型", "趋势"))
    }
    item {
      MochiListSection {
        if (tab != 2) MochiListRow("时段", value = s.periodLabel())
        if (s.analyticsPeriod.needsRange && tab != 2) {
          MochiListRow("全部设备", subtitle = ScopePeriod.rangeSourceLabel(s.customRangeResult?.source)
            ?: "区间统计使用设备群汇总")
        } else {
          MochiListPickerRow("设备", (listOf("全部设备") + devices.map { it.hostname ?: it.deviceId.orEmpty() }).toImmutableList(),
            devices.indexOfFirst { it.deviceId == s.deviceFilter } + 1,
            { vm.setDeviceFilter(devices.getOrNull(it - 1)?.deviceId) })
        }
        if (tab == 1 && p != null) {
          MochiListPickerRow("排序", persistentListOf("用量", "费用", "输入", "输出", "名称"), sort.ordinal,
            { sort = ModelSort.entries[it] })
          MochiListRow(if (choosing) "结束选择" else "选择模型", value = "${s.comparisonModels.size} / 4",
            onClick = { choosing = !choosing })
          if (s.comparisonModels.size >= 2) Link("比较模型") { open("models/compare") }
        }
      }
    }
    if (tab == 2) {
      trends(s, vm)
      return@Page
    }
    if (p == null) waiting(s, vm)
    else if (tab == 0) {
      val tools = p.tools()
      if (tools.isEmpty()) item { MochiEmptyState("当前时段暂无工具明细") }
      else mochiListSection("tools", header = "用量排行") {
        rows(tools, key = { it.key }) { ToolRow(it, false, open) }
      }
    } else {
      val visible = queryModelRows(models, query, sort)
      item {
        MochiSearchBar(query, { query = it }, placeholder = "搜索模型")
      }
      if (visible.isEmpty()) item {
        MochiEmptyState(if (query.isBlank()) "当前时段没有模型明细" else "未找到匹配的模型")
      } else mochiListSection("models", header = "模型", footer = if (visible.size > 100) "仅显示前 100 项" else null) {
        rows(visible.take(100), key = { it.name }) { row ->
          val picked = row.name in s.comparisonModels
          MochiListRow(row.name, value = formatTokensShort(row.tokens), subtitle = row.costUsd?.let { money.format(it) },
            chevron = !choosing, checked = choosing && picked, enabled = !choosing || picked || s.comparisonModels.size < 4,
            onClick = { if (choosing) vm.toggleModelComparison(row.name) else open(routeFor("model", row.name)) })
        }
      }
    }
    if (!s.analyticsPeriod.needsRange) item {
      MochiListSection(header = "记录") {
        Link("会话") { open("sessions") }
        Link("项目") { open("projects") }
      }
    }
  }
}

@Composable
internal fun ClientDetail(id: String, s: HubUiState, fleet: Boolean, open: (String) -> Unit) {
  val p = ScopePeriod.resolve(s)
  val direct = p?.clientModels?.get(id).orEmpty()
  val (split, costs) = if (direct.isEmpty()) modelsFromSessions(p, id)
    else direct to p?.clientModelCosts?.get(id).orEmpty()
  val allocated = direct.isEmpty() && p?.sessions.orEmpty().values.any {
    it.client == id && it.models.isNotEmpty() && it.modelCosts.isEmpty() && it.totalTokens > 0L
  }
  val money = rememberCostFormatter()
  val sessions = matchingSessions(s).filter { it.session.client == id }
  val tool = p?.tools()?.find { it.key == id }
  Page(ClientBranding.label(id)) {
    if (tool == null) item { MochiEmptyState("当前时段没有该工具的数据") }
    else {
      if (!tool.creditsOnly) item { Readout(s.periodLabel(), tool.tokens, tool.costUsd) }
      item {
        MochiListSection {
          tool.credits?.let { MochiListRow("积分", value = formatCredits(it)) }
          if (tool.estimated) MochiListRow("用量来源", value = "估算")
          MochiListRow("范围", value = s.scopeLabel())
          if (sessions.isNotEmpty() && s.sessionCoverage() == SessionCoverage.Complete &&
            sessions.sumOf { it.session.totalTokens } == tool.tokens) {
            fun total(read: (NormalizedSessionRow) -> Long?): String {
              val values = sessions.mapNotNull(read)
              return if (values.size == sessions.size) formatTokens(values.sum()) else "—"
            }
            MochiListRow("输入", value = total { it.session.inputTokens })
            MochiListRow("输出", value = total { it.session.outputTokens })
            MochiListRow("缓存读取", value = total { it.session.cacheReadTokens })
            MochiListRow("缓存写入", value = total { it.session.cacheWriteTokens })
          }
        }
      }
      if (split.isEmpty()) item {
        MochiEmptyState(if (ScopePeriod.rangeLacksModelSplit(s)) "该时段的日报不含工具与模型的对应关系" else "暂无模型拆分")
      }
      else mochiListSection("split", header = "模型", footer = if (allocated) "部分费用按会话用量分摊" else null) {
        rows(split.entries.sortedByDescending { it.value }, key = { it.key }) { (model, count) ->
          Link(model, formatTokensShort(count), costs[model]?.let { money.format(it) }) {
            open(routeFor("model", model, fleet))
          }
        }
      }
      if (sessions.isNotEmpty()) mochiListSection("sessions", header = "已载入的会话") {
        rows(sessions, key = { it.key }) { row ->
          Link(row.session.projectLabel ?: row.session.sessionId ?: "会话", formatTokensShort(row.session.totalTokens),
            formatIsoCompact(row.session.lastUsedAt)) { open(routeFor("session", row.key, fleet)) }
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
  clients.size.toDouble(), devices.size.takeIf { it > 0 }?.toDouble(), sessions.size.takeIf { coverage == SessionCoverage.Complete }?.toDouble()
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
  val row = rowsFor(s).find { it.name == id }
  val money = rememberCostFormatter()
  val p = ScopePeriod.resolve(s)
  val tools = clientsFromPeriod(p, id).first.ifEmpty { clientsFromSessions(p, id).first }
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
  fun LazyListScope.measures() {
    item { Readout("${s.periodLabel()}，${s.scopeLabel()}", row.tokens, row.costUsd) }
    item {
      MochiListSection(header = "用量明细") {
        row.metrics(money, coverage).entries.drop(2).forEach { (label, value) -> MochiListRow(label, value = value ?: "—") }
        val selected = id in s.comparisonModels
        MochiListRow(if (selected) "移出对比" else "加入对比", enabled = selected || s.comparisonModels.size < 4,
          onClick = { vm.toggleModelComparison(id) })
        if (s.comparisonModels.size >= 2) Link("查看对比") { open(if (fleet) "models/compare?fleet=true" else "models/compare") }
      }
    }
  }
  fun LazyListScope.sources() {
    if (tools.isNotEmpty()) mochiListSection("clients", header = "来源工具") {
      rows(tools.entries.toList(), key = { it.key }) { (client, tokens) ->
        Link(ClientBranding.label(client), formatTokensShort(tokens)) { open(routeFor("client", client, fleet)) }
      }
    }
    if (row.projects.isNotEmpty()) mochiListSection("projects", header = "相关项目") {
      rows(row.projects, key = { it.id }) { MochiListRow(it.label, value = formatTokensShort(it.tokens)) }
    }
  }
  fun LazyListScope.sessionLinks() {
    if (coverage != SessionCoverage.Complete) item {
      Text(if (coverage == SessionCoverage.Unknown) "当前范围未载入会话明细" else "仅统计已载入的会话")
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
        Box(Modifier.weight(1f)) { Page(id) { measures() } }
        Box(Modifier.weight(1f)) { Page("来源与项目", back = false) { sources() } }
        Box(Modifier.weight(1f)) { Page("会话", back = false) { sessionLinks() } }
      }
    } else Page(id) {
      measures()
      sources()
      sessionLinks()
    }
  }
}

@Composable
internal fun Compare(s: HubUiState, vm: HubViewModel, fleet: Boolean, open: (String) -> Unit) {
  val money = rememberCostFormatter()
  val rows = rowsFor(s).filter { it.name in s.comparisonModels }
  Page("模型对比", actions = { MochiBarButton("清空", vm::clearModelComparison, navId = "clear") }) {
    item {
      MochiListSection(header = "已选模型") {
        s.comparisonModels.forEach { id ->
          MochiListRow(id, value = "移除", onClick = { vm.toggleModelComparison(id) })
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
        item(metric) {
          MochiListSection(header = metric) {
            BoxWithConstraints(Modifier.fillMaxWidth()) {
              val wide = maxWidth >= 180.dp * rows.size
              @Composable fun cell(i: Int, modifier: Modifier) {
                val row = rows[i]
                val value = metrics[row.name]?.get(metric) ?: "—"
                Column(modifier) {
                  MochiListRow(row.name, value = value.takeUnless { wide }, subtitle = value.takeIf { wide },
                    onClick = { open(routeFor("model", row.name, fleet)) })
                  numbers[i][index]?.let { amount ->
                    MochiProgressBar(if (peak > 0.0) (amount / peak).toFloat().coerceIn(0f, 1f) else 0f,
                      Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 8.dp))
                  }
                }
              }
              if (wide) Row { rows.indices.forEach { cell(it, Modifier.weight(1f)) } }
              else Column { rows.indices.forEach { cell(it, Modifier.fillMaxWidth()) } }
            }
          }
        }
      }
    }
  }
}

@Composable
internal fun Records(s: HubUiState, vm: HubViewModel, projects: Boolean, open: (String) -> Unit) {
  var query by rememberSaveable { mutableStateOf("") }
  var sort by rememberSaveable { mutableIntStateOf(0) }
  val money = rememberCostFormatter()
  LaunchedEffect(projects, s.deviceFilter, s.analyticsPeriod, s.authorization?.capabilities?.sessionList) {
    if (!projects) vm.refreshSessions()
    else if (s.authorization?.capabilities?.deviceDetail == true) s.deviceFilter?.let { vm.refreshDeviceDetail(it) }
  }
  var selected by rememberSaveable(s.deviceFilter, s.analyticsPeriod) { mutableStateOf<String?>(null) }
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = !projects && canSplit()
    val listPane: @Composable () -> Unit = {
      Page(if (projects) "项目" else "会话", search = {
        MochiSearchBar(query, { query = it }, placeholder = "搜索已载入记录")
      }) {
        item {
          MochiListSection {
            val options = if (projects) persistentListOf("用量", "费用", "名称") else persistentListOf("最近", "用量", "费用", "名称")
            MochiListPickerRow("排序", options, sort, { sort = it })
          }
        }
        if (projects) {
          val list = queryProjects(ScopePeriod.resolve(s)?.projects.orEmpty(), query, ProjectSort.entries[sort])
          if (list.isEmpty()) item { MochiEmptyState("未找到项目") }
          mochiListSection("projects", header = "项目", footer = if (s.stats?.projectsIncomplete == true ||
              s.stats?.periodProjectsOmitted == true) "部分项目未上报" else null) {
            rows(list, key = { it.id }) {
              MochiListRow(it.label, value = formatTokensShort(it.tokens), subtitle = money.format(it.costUsd))
            }
          }
        } else {
          val list = querySessionRows(matchingSessions(s), query, SessionSort.entries[sort])
          when {
            s.sessionsLoading -> item { MochiActivityIndicator() }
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
                Link(session.projectLabel ?: session.sessionId ?: "会话", formatTokensShort(session.totalTokens),
                  formatIsoCompact(session.lastUsedAt)) { if (wide) selected = row.key else open(routeFor("session", row.key)) }
              }
            }
          }
          if (s.sessionsTotal > 0) item { Text("已载入 ${s.sessionsShown} 条，共 ${s.sessionsTotal} 条") }
          if (s.stats?.sessionDetailsOmitted == true) item { Text("部分会话未上报") }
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
  Page("会话详情", back = close == null, actions = {
    if (close != null) MochiBarButton("关闭", close, navId = "close")
  }) {
    if (row == null) item { MochiEmptyState("会话已不在当前范围内") }
    else {
      item { Readout(row.projectLabel ?: row.sessionId ?: "会话", row.totalTokens, row.costUsd) }
      item {
        MochiListSection(header = "记录") {
          MochiListRow("消息", value = row.messageCount.toString())
          MochiListRow("开始", value = formatIsoCompact(row.startedAt))
          MochiListRow("最近使用", value = formatIsoCompact(row.lastUsedAt))
          listOf("输入" to row.inputTokens, "输出" to row.outputTokens, "缓存读取" to row.cacheReadTokens,
            "缓存写入" to row.cacheWriteTokens, "推理（可能重叠）" to row.reasoningTokens).forEach { (key, n) ->
            MochiListRow(key, value = n?.let { formatTokens(it) } ?: "—")
          }
        }
      }
      if (row.models.isNotEmpty()) mochiListSection("models", header = "相关模型") {
        rows(row.models.entries.toList(), key = { it.key }) { (name, n) ->
          Link(name, formatTokensShort(n)) { open(routeFor("model", name, fleet)) }
        }
      }
    }
  }
}
