package com.igng.tokenmonitor.android.ui.components

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import com.igng.tokenmonitor.android.data.model.HistoryMonthDto
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.key.*
import androidx.compose.ui.semantics.*
import kotlin.math.roundToInt
import com.igng.tokenmonitor.android.ui.theme.chartPalette
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space
import kotlin.math.max

enum class TrendMetric { Tokens, Cost, ActiveTime, Dual }
enum class TrendRange { Days7, Days30, Months12 }

fun List<HistoryDayDto>.takeRange(range: TrendRange): List<HistoryDayDto> {
  val sorted = sortedBy { it.date }
  return when (range) {
    TrendRange.Days7 -> sorted.takeLast(7)
    TrendRange.Days30 -> sorted.takeLast(30)
    TrendRange.Months12 -> sorted.takeLast(30)
  }
}

fun List<HistoryMonthDto>.takeMonths(limit: Int = 12): List<HistoryMonthDto> =
  sortedBy { it.month }.takeLast(limit)

@Composable
private fun seriesColor(metric: TrendMetric): Color {
  val colors = MaterialTheme.colorScheme
  return when (metric) {
    TrendMetric.Cost -> chartPalette[1]
    TrendMetric.ActiveTime -> chartPalette[2]
    else -> colors.primary
  }
}

@Composable
private fun DailyTrendChartInner(
  days: List<HistoryDayDto>,
  metric: TrendMetric,
  modifier: Modifier,
  useLine: Boolean
) {
  InspectableSeries(days.map { it.date }, days.map {
    when (metric) {
      TrendMetric.Cost -> it.cost
      TrendMetric.ActiveTime -> it.activeTimeMs / 3_600_000.0
      else -> it.tokens
    }
  }, metric, modifier, useLine)
}

@Composable
fun DailyTrendChart(
  days: List<HistoryDayDto>,
  metric: TrendMetric,
  modifier: Modifier = Modifier,
  useLine: Boolean = false
) {
  if (days.isEmpty()) return
  val render = LocalComponentStyle.current.presentation.dailyTrend
  if (render != null) {
    render(days, metric, modifier)
    return
  }
  when (metric) {
    TrendMetric.Dual -> DualMetricDailyChart(days, modifier)
    TrendMetric.ActiveTime -> SingleMetricDailyChart(days, TrendMetric.ActiveTime, modifier, useLine = true)
    else -> SingleMetricDailyChart(days, metric, modifier, useLine)
  }
}

@Composable
private fun SingleMetricDailyChart(
  days: List<HistoryDayDto>,
  metric: TrendMetric,
  modifier: Modifier,
  useLine: Boolean
) {
  DailyTrendChartInner(days, metric, modifier, useLine)
}

/** Dual metric: stacked single-axis charts (clearer than dual-axis scale tricks). */
@Composable
fun DualMetricDailyChart(
  days: List<HistoryDayDto>,
  modifier: Modifier = Modifier
) {
  val colors = MaterialTheme.colorScheme
  Column(modifier.fillMaxWidth()) {
    Text(
      "Token",
      style = MaterialTheme.typography.bodySmall,
      fontWeight = FontWeight.SemiBold,
      color = colors.onSurfaceVariant
    )
    Spacer(Modifier.height(Space.xs))
    SingleMetricDailyChart(days, TrendMetric.Tokens, Modifier, useLine = false)
    Spacer(Modifier.height(Space.m))
    Text(
      "费用",
      style = MaterialTheme.typography.bodySmall,
      fontWeight = FontWeight.SemiBold,
      color = colors.onSurfaceVariant
    )
    Spacer(Modifier.height(Space.xs))
    SingleMetricDailyChart(days, TrendMetric.Cost, Modifier, useLine = true)
  }
}

@Composable
fun ActiveTimeDailyChart(
  days: List<HistoryDayDto>,
  modifier: Modifier = Modifier,
  useLine: Boolean = true
) {
  SingleMetricDailyChart(days, TrendMetric.ActiveTime, modifier, useLine)
}

@Composable
fun MonthlyTrendChart(
  months: List<HistoryMonthDto>,
  metric: TrendMetric,
  modifier: Modifier = Modifier
) {
  val colors = MaterialTheme.colorScheme
  if (months.isEmpty()) return
  if (metric == TrendMetric.Dual) {
    Column(modifier.fillMaxWidth()) {
      Text(
        "Token",
        style = MaterialTheme.typography.bodySmall,
        fontWeight = FontWeight.SemiBold,
        color = colors.onSurfaceVariant
      )
      Spacer(Modifier.height(Space.xs))
      MonthlySingle(months, TrendMetric.Tokens, Modifier)
      Spacer(Modifier.height(Space.m))
      Text(
        "费用",
        style = MaterialTheme.typography.bodySmall,
        fontWeight = FontWeight.SemiBold,
        color = colors.onSurfaceVariant
      )
      Spacer(Modifier.height(Space.xs))
      MonthlySingle(months, TrendMetric.Cost, Modifier)
    }
    return
  }
  MonthlySingle(months, metric, modifier)
}

@Composable
private fun MonthlySingle(
  months: List<HistoryMonthDto>,
  metric: TrendMetric,
  modifier: Modifier
) {
  InspectableSeries(months.map { it.month }, months.map {
    when (metric) {
      TrendMetric.Cost -> it.cost
      TrendMetric.ActiveTime -> it.activeTimeMs / 3_600_000.0
      else -> it.tokens
    }
  }, metric, modifier, metric == TrendMetric.ActiveTime)
}

/** A date stays pinned across rolling history updates. With no selection, follow the latest. */
@Composable
private fun InspectableSeries(
  dates: List<String>, values: List<Double>, metric: TrendMetric, modifier: Modifier, line: Boolean
) {
  if (dates.isEmpty()) return
  var pinned by rememberSaveable { mutableStateOf<String?>(null) }
  val selected = dates.indexOf(pinned).takeIf { it >= 0 } ?: dates.lastIndex
  val peak = values.maxOrNull()?.takeIf { it > 0 } ?: 1.0
  val ink = seriesColor(metric)
  val colors = MaterialTheme.colorScheme
  val formatter = rememberCostFormatter()
  val label = when (metric) {
    TrendMetric.Cost -> formatter.format(values[selected])
    TrendMetric.ActiveTime -> formatActiveHours(values[selected])
    else -> formatTokens(values[selected].toLong())
  }
  val description = dates[selected] + "  " + label
  fun select(index: Int) { pinned = dates[index.coerceIn(dates.indices)] }
  fun point(x: Float, width: Int) = (x / width.coerceAtLeast(1) * dates.size).toInt().coerceIn(dates.indices)
  Column(modifier.fillMaxWidth()) {
    Text(description, style = MaterialTheme.typography.titleSmall, color = colors.onSurface)
    Canvas(Modifier.fillMaxWidth().heightIn(min = 72.dp, max = 156.dp).height(150.dp)
      .semantics {
        contentDescription = "趋势，左右滑动查看各期数据"
        stateDescription = description
        if (dates.size > 1) {
          progressBarRangeInfo = ProgressBarRangeInfo(selected.toFloat(), 0f..dates.lastIndex.toFloat(), dates.size - 2)
          setProgress { select(it.roundToInt()); true }
        }
      }
      .onKeyEvent {
        if (it.type != KeyEventType.KeyDown) false
        else when (it.key) {
          Key.DirectionLeft -> { select(selected - 1); true }
          Key.DirectionRight -> { select(selected + 1); true }
          else -> false
        }
      }
      .focusable()
      .pointerInput(dates) {
        detectTapGestures {
          val next = point(it.x, size.width)
          pinned = dates[next].takeUnless { date -> pinned == date }
        }
      }
      .pointerInput(dates) {
        detectHorizontalDragGestures(onDragStart = { select(point(it.x, size.width)) }) { change, _ ->
          change.consume()
          select(point(change.position.x, size.width))
        }
      }) {
      val step = size.width / dates.size
      val width = (step * .72f).coerceAtMost(36.dp.toPx())
      val bottom = size.height - 8.dp.toPx()
      val height = bottom - 10.dp.toPx()
      fun position(i: Int) = Offset(step * (i + .5f), bottom - height * (values[i] / peak).toFloat().coerceIn(0f, 1f))
      repeat(3) { tick ->
        val y = bottom - height * tick / 2f
        drawLine(colors.outlineVariant, Offset(0f, y), Offset(size.width, y), 1.dp.toPx())
      }
      val marker = position(selected)
      drawLine(ink.copy(alpha = .55f), Offset(marker.x, 0f), Offset(marker.x, bottom), 1.dp.toPx())
      for (i in dates.indices) {
        val pt = position(i)
        if (line) {
          if (i > 0) drawLine(ink, position(i - 1), pt, 2.5.dp.toPx())
          drawCircle(ink, 2.dp.toPx(), pt)
        } else if (values[i] > 0) {
          drawRoundRect(if (i == selected) ink else ink.copy(alpha = .65f),
            Offset(pt.x - width / 2, pt.y), Size(width, bottom - pt.y), CornerRadius(width / 2))
        }
      }
      drawCircle(colors.surface, 6.dp.toPx(), marker)
      drawCircle(ink, 4.dp.toPx(), marker)
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
      listOf(dates.first(), dates.last()).distinct().forEach {
        Text(if (it.length == 7) shortMonthLabel(it) else shortDayLabel(it),
          style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
      }
    }
  }
}

fun formatActiveHours(hours: Double): String {
  return when {
    hours >= 10 -> String.format(java.util.Locale.US, "%.0fh", hours)
    hours >= 1 -> String.format(java.util.Locale.US, "%.1fh", hours)
    hours > 0 -> String.format(java.util.Locale.US, "%.0fm", hours * 60)
    else -> "0"
  }
}

fun formatActiveTimeMs(ms: Double): String {
  if (ms <= 0) return "0"
  return formatActiveHours(ms / 3_600_000.0)
}

private fun shortDayLabel(date: String): String {
  return formatHistoryDayLabel(date)
}

private fun shortMonthLabel(month: String): String {
  return formatHistoryMonthLabel(month)
}

enum class TrendStackMode { Client, Model }

internal const val STACK_OTHER_KEY = "其他"

internal data class StackedDayColumn(
  val date: String,
  val segments: Map<String, Double>,
  val total: Double
)

internal data class StackedSeriesData(
  val keys: List<String>,
  val totalsByKey: Map<String, Double>,
  val columns: List<StackedDayColumn>,
  val maxDayTotal: Double
)

/**
 * Pure Top-N + Other aggregation for stacked daily trends so the tail is never
 * silently dropped and stacked column heights agree with true daily totals.
 */
internal fun buildStackedDailySeries(
  days: List<HistoryDayDto>,
  stackMode: TrendStackMode,
  maxKeys: Int = 6
): StackedSeriesData {
  val safeMax = maxKeys.coerceAtLeast(1)
  val totals = linkedMapOf<String, Double>()
  for (day in days) {
    val map = if (stackMode == TrendStackMode.Model) day.perModel else day.perClient
    for ((key, value) in map) {
      if (value.tokens > 0.0) {
        totals[key] = (totals[key] ?: 0.0) + value.tokens
      }
    }
  }
  val ranked = totals.entries.sortedByDescending { it.value }.map { it.key }
  val hasOther = ranked.size > safeMax
  val headKeys = if (hasOther) ranked.take(safeMax) else ranked
  val headSet = headKeys.toSet()
  val finalKeys = if (hasOther) headKeys + STACK_OTHER_KEY else headKeys
  val totalsByKey = linkedMapOf<String, Double>()
  headKeys.forEach { key -> totalsByKey[key] = totals[key] ?: 0.0 }
  if (hasOther) {
    totalsByKey[STACK_OTHER_KEY] = ranked.drop(safeMax).sumOf { totals[it] ?: 0.0 }
  }
  val columns = days.map { day ->
    val map = if (stackMode == TrendStackMode.Model) day.perModel else day.perClient
    val segments = linkedMapOf<String, Double>()
    var otherDay = 0.0
    for ((key, value) in map) {
      val v = value.tokens.coerceAtLeast(0.0)
      if (v <= 0.0) continue
      if (key in headSet) {
        segments[key] = (segments[key] ?: 0.0) + v
      } else {
        otherDay += v
      }
    }
    if (otherDay > 0.0) segments[STACK_OTHER_KEY] = otherDay
    val stackedSum = segments.values.sum()
    StackedDayColumn(
      date = day.date,
      segments = segments,
      total = max(stackedSum, day.tokens)
    )
  }
  val maxDayTotal = columns.maxOfOrNull { it.total }?.coerceAtLeast(1.0) ?: 1.0
  return StackedSeriesData(
    keys = finalKeys,
    totalsByKey = totalsByKey,
    columns = columns,
    maxDayTotal = maxDayTotal
  )
}

@Composable
fun StackedDailyTrendChart(
  days: List<HistoryDayDto>,
  stackMode: TrendStackMode,
  modifier: Modifier = Modifier,
  maxKeys: Int = 6
) {
  val colors = MaterialTheme.colorScheme
  if (days.isEmpty()) return
  val hasBreakdown = days.any {
    if (stackMode == TrendStackMode.Model) it.perModel.isNotEmpty() else it.perClient.isNotEmpty()
  }
  if (!hasBreakdown) {
    Text(
      "完整历史尚未包含客户端 / 模型堆叠数据。连接 Hub 拉取 /api/history 后会自动展示。",
      style = MaterialTheme.typography.bodySmall,
      color = colors.onSurfaceVariant,
      modifier = modifier
    )
    return
  }

  val series = remember(days, stackMode, maxKeys) {
    buildStackedDailySeries(days, stackMode, maxKeys)
  }
  if (series.keys.isEmpty()) return
  val stackPalette = chartPalette
  val otherColor = colors.outlineVariant
  val colorMap = series.keys.mapIndexed { index, key ->
    val resolved = when {
      key == STACK_OTHER_KEY -> otherColor
      stackMode == TrendStackMode.Client -> ClientBranding.color(key)
      else -> stackPalette[index % stackPalette.size]
    }
    key to resolved
  }.toMap()
  val grow = animateGrowProgress(
    // The reveal answers "did the set of stacked series change", so it is keyed on the
    // series identity — a refresh that only moves a number must interpolate in place.
    resetKey = "${stackMode}:${series.keys.joinToString(",")}"
  )

  Column(
    modifier = modifier.fillMaxWidth(),
    verticalArrangement = Arrangement.spacedBy(Space.s)
  ) {
    Row(
      Modifier.fillMaxWidth(),
      horizontalArrangement = Arrangement.SpaceBetween,
      verticalAlignment = Alignment.CenterVertically
    ) {
      Text(
        "日峰值 ${formatTokensShort(series.maxDayTotal.toLong())}",
        style = MaterialTheme.typography.labelSmall,
        color = colors.onSurfaceVariant
      )
      Text(
        "${shortDayLabel(days.first().date)} – ${shortDayLabel(days.last().date)}",
        style = MaterialTheme.typography.labelSmall,
        color = colors.onSurfaceVariant
      )
    }
    Canvas(
      modifier = Modifier
        .fillMaxWidth()
        .height(160.dp)
    ) {
      val barCount = series.columns.size.coerceAtLeast(1)
      val slot = size.width / barCount
      val barW = (slot * 0.62f).coerceAtLeast(2f)
      val gap = if (series.keys.size > 1) 1f else 0f
      // Subtle baseline & midpoint guide so column height reads cleanly.
      drawLine(
        color = colors.outlineVariant,
        start = Offset(0f, size.height),
        end = Offset(size.width, size.height),
        strokeWidth = 1f
      )
      drawLine(
        color = colors.outlineVariant.copy(alpha = 0.5f),
        start = Offset(0f, size.height / 2f),
        end = Offset(size.width, size.height / 2f),
        strokeWidth = 1f
      )
      series.columns.forEachIndexed { index, column ->
        var y = size.height
        val x = index * slot + (slot - barW) / 2f
        for (key in series.keys) {
          val tokens = column.segments[key] ?: 0.0
          if (tokens <= 0.0) continue
          val h = (((tokens / series.maxDayTotal) * size.height).toFloat() * grow - gap)
            .coerceAtLeast(0f)
          if (h <= 0f) continue
          y -= h + gap
          drawRoundRect(
            color = colorMap.getValue(key),
            topLeft = Offset(x, y),
            size = Size(barW, h),
            cornerRadius = androidx.compose.ui.geometry.CornerRadius(1.5f, 1.5f)
          )
        }
      }
    }
    if (days.size >= 2) {
      Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween
      ) {
        Text(shortDayLabel(days.first().date), style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
        if (days.size >= 5) {
          Text(shortDayLabel(days[days.size / 2].date), style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
        }
        Text(shortDayLabel(days.last().date), style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
      }
    }
    Spacer(Modifier.height(Space.xs))
    Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
      series.keys.forEach { key ->
        val displayLabel = if (stackMode == TrendStackMode.Client && key != STACK_OTHER_KEY) {
          ClientBranding.label(key)
        } else {
          key
        }
        Row(
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(Space.s)
        ) {
          Box(
            Modifier
              .size(10.dp)
              .clip(GroupShapes.smallCorner)
              .background(colorMap.getValue(key))
          )
          Text(
            displayLabel,
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f)
          )
          Text(
            formatTokensShort((series.totalsByKey[key] ?: 0.0).toLong()),
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant
          )
        }
      }
    }
  }
}
