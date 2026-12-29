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
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.input.key.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.components.*
import kotlin.math.roundToInt
import java.time.LocalDate
import java.time.YearMonth
import ui.feice.mochi.basic.Text
import ui.feice.mochi.chart.*

@Composable
internal fun HistorySummary(summary: HistorySummaryDto) {
  MochiListSection(header = "活跃度") {
    MochiListRow("活跃天数", value = summary.activeDays.toInt().toString())
    MochiListRow("连续活跃", value = "${summary.currentStreak.toInt()} 天")
    MochiListRow("单日峰值", value = formatTokensShort(summary.peakDayTokens.toLong()))
  }
}

internal fun LazyListScope.trends(s: HubUiState, vm: HubViewModel) {
  val today = FleetCalendar.today(s.fleetTimeZone)
  val history = s.historyForFilter() ?: s.stats?.historyPreview.takeIf { s.deviceFilter == null }
  s.historyError?.let { item { Failure(it) { vm.refreshHistory() } } }
  if (history == null) {
    if (s.historyError == null) item { MochiEmptyState("暂无历史数据") }
    return
  }
  item {
    var range by rememberSaveable { mutableIntStateOf(0) }
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
      MochiSegmentedControl(range, { range = it }, persistentListOf("7 日", "30 日", "12 月"))
      val period = if (range == 2) history.monthly.map {
        HistoryDayDto(it.month, it.tokens, it.cost, it.activeTimeMs, it.perClient, it.perModel)
      } else history.daily
      TrendPlot(period, "趋势", if (range == 0) 7 else 30, monthly = range == 2, full = true, today = today)
    }
  }
  item { HistorySummary(history.summary) }
  item { Heatmap(history.daily, today) }
}

@Composable
internal fun TrendPlot(
  reports: List<HistoryDayDto>, title: String, days: Int = 7, monthly: Boolean = false, full: Boolean = false,
  today: LocalDate
) {
  val points = remember(reports, days, monthly, today) {
    if (monthly) monthlyTimeline(reports, YearMonth.from(today)) else timeline(reports, days, today)
  }
  if (points.isEmpty()) {
    MochiEmptyState("暂无趋势数据")
    return
  }
  var metric by rememberSaveable { mutableIntStateOf(0) }
  var pinned by rememberSaveable { mutableStateOf<String?>(null) }
  val money = rememberCostFormatter()
  val selected = points.indexOfFirst { it.date == pinned }.takeIf { it >= 0 } ?: points.lastIndex
  val point = points[selected]
  fun value(day: HistoryDayDto): Double = when (metric) {
    1 -> day.cost
    2 -> day.activeTimeMs
    else -> day.tokens
  }
  fun format(n: Double) = when (metric) {
    1 -> money.format(n)
    2 -> formatActiveTimeMs(n)
    else -> formatTokens(n.toLong(), compact = true)
  }
  val reading = point.report?.let {
    if (metric == 3) "${format(it.tokens)} Token，${money.format(it.cost)}" else format(value(it))
  } ?: "未上报"
  fun select(i: Int) { pinned = points[i.coerceIn(points.indices)].date }
  val inspect = Modifier.fillMaxWidth().height(192.dp)
    .onKeyEvent {
      when {
        it.type != KeyEventType.KeyDown -> false
        it.key == Key.DirectionLeft -> { select(selected - 1); true }
        it.key == Key.DirectionRight -> { select(selected + 1); true }
        else -> false
      }
    }.focusable().semantics {
      contentDescription = title
      stateDescription = "${point.date}，$reading"
      progressBarRangeInfo = ProgressBarRangeInfo(selected.toFloat(), 0f..points.lastIndex.toFloat())
      setProgress { select(it.roundToInt()); true }
    }
  Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
    Text(title, style = MochiTheme.textStyles.titleLarge)
    Text("${points.first().date} 至 ${points.last().date}，${points.count { it.report == null }} 期未上报",
      style = MochiTheme.textStyles.footnote)
    MochiSegmentedControl(metric, { metric = it },
      if (full) persistentListOf("Token", "费用", "时长", "对比") else persistentListOf("Token", "费用"))
    Text("${point.date}   $reading", style = MochiTheme.textStyles.subhead)
    if (metric == 3 || points.any { it.report == null || !value(it.report).isFinite() }) {
      GapPlot(points, metric == 3, ::value, selected, ::select, inspect)
      if (metric == 3) Text("主色为 Token，辅助色为费用。两条曲线分别按各自峰值缩放。", style = MochiTheme.textStyles.footnote)
    } else {
      MochiLineChart(
        points = points.map { MochiChartPoint(it.date, value(requireNotNull(it.report)).toFloat()) }.toImmutableList(),
        modifier = inspect, showPoints = points.size < 10, includeZero = true,
        behavior = MochiChartDefaults.behavior(keepSelection = true, hapticProfile = LocalFeedback.current),
        valueFormatter = { format(it.toDouble()) },
        onSelectionChange = { index -> pinned = index?.let { points.getOrNull(it)?.date } }
      )
    }
    if (full) {
      var table by rememberSaveable { mutableStateOf(false) }
      MochiListSection {
        MochiListDisclosure("逐期读数", table, { table = it }, value = "${points.size} 期") {
          points.forEachIndexed { index, entry ->
            val day = entry.report
            MochiListRow(entry.date, value = day?.let { format(value(it)) } ?: "未上报",
              subtitle = if (metric == 3 && day != null) money.format(day.cost) else null,
              checked = index == selected, onClick = { select(index) })
          }
        }
      }
      if (!monthly) Breakdown(points)
    }
  }
}

@Composable
private fun GapPlot(
  points: List<ReadingPoint>, dual: Boolean, metric: (HistoryDayDto) -> Double,
  selected: Int, select: (Int) -> Unit, modifier: Modifier
) {
  val colors = MochiTheme.colorScheme
  val pick by rememberUpdatedState(select)
  fun index(x: Float, width: Int) = (x / width.coerceAtLeast(1) * points.size).toInt().coerceIn(points.indices)
  Canvas(modifier.pointerInput(points.size) { detectTapGestures { pick(index(it.x, size.width)) } }
    .pointerInput(points.size) { detectHorizontalDragGestures { change, _ -> pick(index(change.position.x, size.width)) } }) {
    val step = size.width / points.size
    val x = step * (selected + .5f)
    drawLine(colors.outline, Offset(x, 0f), Offset(x, size.height))
    repeat(if (dual) 2 else 1) { series ->
      val color = if (series == 0) colors.primary else colors.tertiary
      val values = points.map { p -> p.report?.let { if (series == 0) metric(it) else it.cost }?.takeIf { it.isFinite() } }
      val max = values.filterNotNull().maxOrNull()?.takeIf { it > 0 } ?: 1.0
      var previous: Offset? = null
      values.forEachIndexed { i, n ->
        val next = n?.let { Offset(step * (i + .5f), size.height * (1f - (it / max).toFloat())) }
        if (next != null) {
          previous?.let { drawLine(color, it, next, 2.dp.toPx()) }
          drawCircle(color, (if (i == selected) 5 else 3).dp.toPx(), next)
        }
        previous = next
      }
    }
  }
}

@Composable
private fun Breakdown(points: List<ReadingPoint>) {
  var mode by rememberSaveable { mutableIntStateOf(0) }
  MochiSegmentedControl(mode, { mode = it }, persistentListOf("工具构成", "模型构成"))
  if (points.any { it.report == null }) {
    Text("部分日期未上报，无法展示完整构成。")
    return
  }
  val data = buildStackedDailySeries(points.mapNotNull { it.report }, TrendStackMode.entries[mode])
  if (data.keys.isEmpty()) { Text("当前范围暂无拆分"); return }
  MochiBarChart(
    series = data.keys.map { name ->
      MochiChartSeries(if (mode == 0) ClientBranding.label(name) else name,
        data.columns.map { MochiChartPoint(it.date, (it.segments[name] ?: 0.0).toFloat()) }.toImmutableList())
    }.toImmutableList(),
    arrangement = MochiBarArrangement.Stacked, modifier = Modifier.fillMaxWidth().height(164.dp),
    valueFormatter = { formatTokensShort(it.toLong()) }
  )
}

@Composable
private fun Heatmap(reports: List<HistoryDayDto>, today: LocalDate) {
  val points = remember(reports, today) { timeline(reports, 90, today) }
  if (points.isEmpty()) return
  val color = MochiTheme.colorScheme.primary
  val peak = points.maxOf { it.report?.tokens ?: 0.0 }.coerceAtLeast(1.0)
  val summary = "${points.first().date} 至 ${points.last().date}，${points.count { it.report == null }} 天未上报"
  var pinned by rememberSaveable { mutableStateOf<String?>(null) }
  var expanded by rememberSaveable { mutableStateOf(false) }
  val selected = points.indexOfFirst { it.date == pinned }.takeIf { it >= 0 } ?: points.lastIndex
  fun select(i: Int) { pinned = points[i.coerceIn(points.indices)].date }
  fun reading(point: ReadingPoint) = point.report?.let { "${formatTokens(it.tokens.toLong())} Token" } ?: "未上报"
  val value = "${points[selected].date}，${reading(points[selected])}"
  val columns = (points.size + 6) / 7
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Text("${points.size} 天中 ${points.count { (it.report?.tokens ?: 0.0) > 0 }} 天有用量", style = MochiTheme.textStyles.titleLarge)
    Text(summary, style = MochiTheme.textStyles.footnote)
    Text(value)
    Canvas(Modifier.fillMaxWidth().height(148.dp)
      .onKeyEvent {
        if (it.type != KeyEventType.KeyDown) return@onKeyEvent false
        val step = when (it.key) {
          Key.DirectionLeft -> -7
          Key.DirectionRight -> 7
          Key.DirectionUp -> -1
          Key.DirectionDown -> 1
          else -> return@onKeyEvent false
        }
        select(selected + step)
        true
      }.focusable().semantics {
        contentDescription = "每日用量，$summary"
        stateDescription = value
        progressBarRangeInfo = ProgressBarRangeInfo(selected.toFloat(), 0f..points.lastIndex.toFloat())
        setProgress { select(it.roundToInt()); true }
      }.pointerInput(points) {
        detectTapGestures { pos ->
          val index = (pos.x / size.width * columns).toInt() * 7 + (pos.y / size.height * 7).toInt()
          if (index in points.indices) select(index)
        }
      }) {
      val w = size.width / columns
      val h = size.height / 7
      points.forEachIndexed { index, p ->
        if (index == selected) {
          drawRect(color, Offset(w * (index / 7), h * (index % 7)), Size(w * .85f, h * .85f),
            style = androidx.compose.ui.graphics.drawscope.Stroke(2.dp.toPx()))
        }
        val day = p.report ?: return@forEachIndexed
        drawRect(color.copy(alpha = (.1f + .9f * (day.tokens / peak).toFloat()).coerceIn(.1f, 1f)),
          Offset(w * (index / 7), h * (index % 7)), Size(w * .85f, h * .85f))
      }
    }
    MochiListSection {
      MochiListDisclosure("逐日读数", expanded, { expanded = it }) {
        points.forEachIndexed { index, point ->
          MochiListRow(point.date, value = reading(point), checked = index == selected, onClick = { select(index) })
        }
      }
    }
  }
}
