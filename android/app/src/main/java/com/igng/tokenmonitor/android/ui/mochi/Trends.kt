package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.input.key.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.*
import com.igng.tokenmonitor.android.ui.components.*
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.anim.mochiReduceMotion
import ui.feice.mochi.basic.*
import ui.feice.mochi.chart.*
import ui.feice.mochi.effect.content.MochiBlurText
import ui.feice.mochi.list.*
import ui.feice.mochi.shape.MochiRoundedRectangle
import ui.feice.mochi.theme.MochiTheme
import java.time.LocalDate
import java.time.YearMonth
import kotlin.math.roundToInt

@Composable
internal fun HistorySummary(
  summary: HistorySummaryDto,
  full: Boolean = false,
  modifier: Modifier = Modifier
) {
  val money = rememberCostFormatter()
  val scheme = MochiTheme.colorScheme
  val tiles = if (full) {
    listOf(
      MochiMetricTile("活跃天数", "${summary.activeDays.toInt()} 天", accent = MochiSemantic.positive(scheme.isDark)),
      MochiMetricTile("连续活跃", "${summary.currentStreak.toInt()} 天", accent = scheme.primary),
      MochiMetricTile("最长连胜", "${summary.longestStreak.toInt()} 天", accent = MochiSemantic.violet(scheme.isDark)),
      MochiMetricTile("单日峰值", formatTokensShort(summary.peakDayTokens.toLong()), accent = MochiSemantic.orange(scheme.isDark)),
      MochiMetricTile("累计 Token", formatTokensShort(summary.totalTokens.toLong()), accent = MochiSemantic.info(scheme.isDark)),
      MochiMetricTile("累计费用", money.format(summary.totalCost), accent = MochiSemantic.teal(scheme.isDark))
    )
  } else {
    listOf(
      MochiMetricTile("活跃天数", "${summary.activeDays.toInt()} 天", accent = MochiSemantic.positive(scheme.isDark)),
      MochiMetricTile("连续活跃", "${summary.currentStreak.toInt()} 天", accent = scheme.primary),
      MochiMetricTile("单日峰值", formatTokensShort(summary.peakDayTokens.toLong()), accent = MochiSemantic.orange(scheme.isDark))
    )
  }
  val fav = summary.favoriteModel?.takeIf { full && it.isNotBlank() }
  MochiMetricGrid(
    items = tiles,
    modifier = modifier,
    columns = if (full) 2 else 3,
    header = "活跃度",
    subtitle = if (full) "全量历史窗口统计" else null,
    cardWrapped = full,
    footer = fav?.let { model ->
      {
        Text(
          "常用模型：$model",
          style = MochiTheme.textStyles.footnote,
          color = scheme.onSurfaceVariant,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
      }
    }
  )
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
      TrendPlot(
        reports = period,
        title = when (range) {
          0 -> "近 7 日趋势"
          1 -> "近 30 日趋势"
          else -> "近 12 月趋势"
        },
        days = if (range == 0) 7 else 30,
        monthly = range == 2,
        full = true,
        today = today
      )
    }
  }
  item { HistorySummary(history.summary, full = true) }
  item { Heatmap(history.daily, today) }
}

@Composable
internal fun TrendPlot(
  reports: List<HistoryDayDto>,
  title: String,
  days: Int = 7,
  monthly: Boolean = false,
  full: Boolean = false,
  today: LocalDate,
  actionLabel: String? = null,
  onAction: (() -> Unit)? = null,
  modifier: Modifier = Modifier
) {
  val points = remember(reports, days, monthly, today) {
    if (monthly) monthlyTimeline(reports, YearMonth.from(today)) else timeline(reports, days, today)
  }
  if (points.isEmpty()) {
    MochiListCard(modifier = modifier.fillMaxWidth()) {
      Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        MochiSectionCardHeader(title, actionLabel = actionLabel, onAction = onAction)
        MochiEmptyState("暂无趋势数据")
      }
    }
    return
  }
  val scheme = MochiTheme.colorScheme
  var metric by rememberSaveable { mutableIntStateOf(0) }
  var pinned by rememberSaveable { mutableStateOf<String?>(null) }
  val money = rememberCostFormatter()
  val selected = points.indexOfFirst { it.date == pinned }.takeIf { it >= 0 } ?: points.lastIndex
  val point = points[selected]
  val missingCount = points.count { it.report == null }

  fun value(day: HistoryDayDto): Double = when (metric) {
    1 -> day.cost
    2 -> day.activeTimeMs
    else -> day.tokens
  }
  fun format(n: Double) = when (metric) {
    1 -> money.format(n)
    2 -> formatActiveTimeMs(n)
    else -> formatTokensShort(n.toLong())
  }
  fun formatAxis(n: Double) = when (metric) {
    1 -> money.format(n, compact = true)
    2 -> formatActiveTimeMs(n)
    else -> formatTokensShort(n.toLong())
  }
  val reading = point.report?.let {
    if (metric == 3) "${formatTokensShort(it.tokens.toLong())} Token，${money.format(it.cost)}" else format(value(it))
  } ?: "未上报"
  fun select(i: Int) { pinned = points[i.coerceIn(points.indices)].date }

  val hasGaps = points.any { it.report == null || !value(it.report).isFinite() }
  val inspect = Modifier
    .fillMaxWidth()
    .height(196.dp)
    .onKeyEvent {
      when {
        it.type != KeyEventType.KeyDown -> false
        it.key == Key.DirectionLeft -> { select(selected - 1); true }
        it.key == Key.DirectionRight -> { select(selected + 1); true }
        else -> false
      }
    }
    .focusable()
    .semantics {
      contentDescription = title
      stateDescription = "${point.date}，$reading"
      progressBarRangeInfo = ProgressBarRangeInfo(selected.toFloat(), 0f..points.lastIndex.toFloat())
      setProgress { select(it.roundToInt()); true }
    }

  val costColor = MochiSemantic.cost(scheme.isDark)
  val reduce = mochiReduceMotion()

  Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
    MochiListCard(Modifier.fillMaxWidth()) {
      Column(
        modifier = Modifier.fillMaxWidth().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
      ) {
        MochiSectionCardHeader(
          title = title,
          badge = if (missingCount > 0) "${missingCount} 期未上报" else null,
          actionLabel = actionLabel,
          onAction = onAction
        )
        MochiSegmentedControl(
          metric,
          { metric = it },
          if (full) persistentListOf("Token", "费用", "时长", "对比") else persistentListOf("Token", "费用")
        )
        Row(
          modifier = Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.SpaceBetween
        ) {
          AnimatedContent(
            targetState = "${point.date}   $reading" to (point.report == null),
            transitionSpec = {
              if (reduce) EnterTransition.None togetherWith ExitTransition.None
              else fadeIn(tween(160)) togetherWith fadeOut(tween(100))
            },
            label = "trendReadout",
            modifier = Modifier.weight(1f)
          ) { (text, isMissing) ->
            Text(
              text = text,
              style = MochiTheme.textStyles.subhead.copy(
                fontWeight = FontWeight.SemiBold,
                fontFeatureSettings = "tnum"
              ),
              color = if (isMissing) scheme.onSurfaceVariant else scheme.onSurface,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
          }
          if (point.report == null) {
            MochiStatusPill("留空", scheme.onSurfaceVariant, dot = false)
          }
        }
        when {
          metric == 3 || hasGaps -> {
            MochiGapTrendChart(
              points = points,
              dual = metric == 3,
              metric = ::value,
              formatAxis = ::formatAxis,
              selected = selected,
              select = ::select,
              modifier = inspect
            )
            if (metric == 3) {
              Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                LegendDot("Token", scheme.primary)
                LegendDot("费用", costColor)
              }
            }
          }
          days <= 10 && !monthly -> {
            MochiBarChart(
              points = points.map {
                val shortLabel = if (it.date.length >= 10) it.date.substring(5) else it.date
                MochiChartPoint(shortLabel, value(requireNotNull(it.report)).toFloat())
              }.toImmutableList(),
              modifier = inspect,
              color = if (metric == 1) costColor else scheme.primary,
              valueFormatter = { formatAxis(it.toDouble()) },
              colors = mochiChartColors(scheme),
              behavior = MochiChartDefaults.behavior(keepSelection = true, hapticProfile = LocalFeedback.current),
              onSelectionChange = { index -> pinned = index?.let { points.getOrNull(it)?.date } }
            )
          }
          else -> {
            MochiLineChart(
              points = points.map {
                val shortLabel = if (it.date.length >= 10) it.date.substring(5) else it.date
                MochiChartPoint(shortLabel, value(requireNotNull(it.report)).toFloat())
              }.toImmutableList(),
              modifier = inspect,
              color = if (metric == 1) costColor else scheme.primary,
              smooth = true,
              showArea = true,
              showPoints = points.size < 10,
              includeZero = true,
              valueFormatter = { formatAxis(it.toDouble()) },
              colors = mochiChartColors(scheme),
              behavior = MochiChartDefaults.behavior(keepSelection = true, hapticProfile = LocalFeedback.current),
              onSelectionChange = { index -> pinned = index?.let { points.getOrNull(it)?.date } }
            )
          }
        }
        if (full) {
          var table by rememberSaveable { mutableStateOf(false) }
          MochiHorizontalDivider()
          MochiListDisclosure("逐期读数", table, { table = it }, value = "${points.size} 期") {
            points.forEachIndexed { index, entry ->
              val day = entry.report
              MochiListRow(
                entry.date,
                value = day?.let { format(value(it)) } ?: "未上报",
                subtitle = if (metric == 3 && day != null) money.format(day.cost) else null,
                checked = index == selected,
                onClick = { select(index) }
              )
            }
          }
        }
      }
    }
    if (full && !monthly) Breakdown(points)
  }
}

@Composable
private fun LegendDot(label: String, color: Color) {
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
    Canvas(Modifier.size(8.dp)) { drawCircle(color) }
    Text(label, style = MochiTheme.textStyles.footnote, color = MochiTheme.colorScheme.onSurfaceVariant)
  }
}

/**
 * Polished gap-preserving trend chart for dual-axis or sparse reports.
 * Never bridges or fabricates zero values over null report days.
 */
@Composable
private fun MochiGapTrendChart(
  points: List<ReadingPoint>,
  dual: Boolean,
  metric: (HistoryDayDto) -> Double,
  formatAxis: (Double) -> String,
  selected: Int,
  select: (Int) -> Unit,
  modifier: Modifier
) {
  val scheme = MochiTheme.colorScheme
  val secondaryColor = MochiSemantic.cost(scheme.isDark)
  val pick by rememberUpdatedState(select)
  val primaryValues = remember(points, metric) {
    points.map { p -> p.report?.let(metric)?.takeIf { it.isFinite() } }
  }
  val maxPrimary = primaryValues.filterNotNull().maxOrNull()?.takeIf { it > 0 } ?: 1.0
  val surfaceBg = MochiListDefaults.colors().container

  Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Box(modifier) {
      // Subtle Y-axis labels on left edge
      Column(
        Modifier.fillMaxHeight().padding(vertical = 8.dp),
        verticalArrangement = Arrangement.SpaceBetween
      ) {
        if (!dual) {
          Text(formatAxis(maxPrimary), style = MochiTheme.textStyles.footnote.copy(fontSize = 10.sp, fontFeatureSettings = "tnum"), color = scheme.onSurfaceVariant)
          Text(formatAxis(maxPrimary / 2.0), style = MochiTheme.textStyles.footnote.copy(fontSize = 10.sp, fontFeatureSettings = "tnum"), color = scheme.onSurfaceVariant)
          Text("0", style = MochiTheme.textStyles.footnote.copy(fontSize = 10.sp, fontFeatureSettings = "tnum"), color = scheme.onSurfaceVariant)
        }
      }
      val leftPad = if (dual) 0.dp else 46.dp
      Canvas(
        Modifier
          .fillMaxSize()
          .padding(start = leftPad, top = 12.dp, bottom = 12.dp, end = 6.dp)
          .pointerInput(points.size) {
            detectTapGestures { pos ->
              val idx = (pos.x / size.width.coerceAtLeast(1) * points.size).toInt().coerceIn(points.indices)
              pick(idx)
            }
          }
          .pointerInput(points.size) {
            detectHorizontalDragGestures { change, _ ->
              val idx = (change.position.x / size.width.coerceAtLeast(1) * points.size).toInt().coerceIn(points.indices)
              pick(idx)
            }
          }
      ) {
        val gridDash = PathEffect.dashPathEffect(floatArrayOf(6f, 6f), 0f)
        val gridColor = scheme.outlineVariant.copy(alpha = 0.5f)
        listOf(0f, 0.5f, 1f).forEach { frac ->
          val y = size.height * frac
          drawLine(gridColor, Offset(0f, y), Offset(size.width, y), strokeWidth = 1.dp.toPx(), pathEffect = gridDash)
        }
        val step = size.width / points.size.coerceAtLeast(1)
        val selX = step * (selected + 0.5f)
        drawLine(scheme.onSurface.copy(alpha = 0.25f), Offset(selX, 0f), Offset(selX, size.height), strokeWidth = 1.5.dp.toPx())

        repeat(if (dual) 2 else 1) { series ->
          val color = if (series == 0) scheme.primary else secondaryColor
          val values = points.map { p ->
            p.report?.let { if (series == 0) metric(it) else it.cost }?.takeIf { it.isFinite() }
          }
          val peak = values.filterNotNull().maxOrNull()?.takeIf { it > 0 } ?: 1.0
          val segments = mutableListOf<MutableList<Pair<Int, Offset>>>()
          var current = mutableListOf<Pair<Int, Offset>>()
          values.forEachIndexed { i, n ->
            if (n != null) {
              val pt = Offset(step * (i + 0.5f), size.height * (1f - (n / peak).toFloat().coerceIn(0f, 1f)))
              current.add(i to pt)
            } else if (current.isNotEmpty()) {
              segments.add(current)
              current = mutableListOf()
            }
          }
          if (current.isNotEmpty()) segments.add(current)

          segments.forEach { seg ->
            if (seg.size >= 2) {
              val strokePath = Path().apply {
                moveTo(seg.first().second.x, seg.first().second.y)
                for (k in 1 until seg.size) {
                  val p0 = seg[k - 1].second
                  val p1 = seg[k].second
                  val midX = (p0.x + p1.x) / 2f
                  cubicTo(midX, p0.y, midX, p1.y, p1.x, p1.y)
                }
              }
              if (series == 0) {
                val areaPath = Path().apply {
                  addPath(strokePath)
                  lineTo(seg.last().second.x, size.height)
                  lineTo(seg.first().second.x, size.height)
                  close()
                }
                drawPath(
                  path = areaPath,
                  brush = Brush.verticalGradient(listOf(color.copy(alpha = 0.24f), color.copy(alpha = 0.01f)))
                )
              }
              drawPath(
                path = strokePath,
                color = color,
                style = Stroke(width = 2.25.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
              )
            }
            seg.forEach { (i, pt) ->
              val isSel = i == selected
              if (isSel || points.size <= 12 || seg.size == 1) {
                drawCircle(surfaceBg, if (isSel) 6.dp.toPx() else 3.5.dp.toPx(), pt)
                drawCircle(color, if (isSel) 4.5.dp.toPx() else 2.5.dp.toPx(), pt)
              }
            }
          }
          // Subtle hollow markers on missing dates (baseline) so gaps are unmistakably distinct from 0
          if (series == 0) {
            values.forEachIndexed { i, n ->
              if (n == null) {
                val cx = step * (i + 0.5f)
                val cy = size.height
                drawCircle(surfaceBg, 3.dp.toPx(), Offset(cx, cy))
                drawCircle(
                  color = if (i == selected) scheme.error else scheme.onSurfaceVariant.copy(alpha = 0.5f),
                  radius = (if (i == selected) 4f else 2.5f).dp.toPx(),
                  center = Offset(cx, cy),
                  style = Stroke(width = 1.25.dp.toPx())
                )
              }
            }
          }
        }
      }
    }
    // Start / middle / end X-axis labels
    val first = points.first().date.let { if (it.length >= 10) it.substring(5) else it }
    val last = points.last().date.let { if (it.length >= 10) it.substring(5) else it }
    val mid = points[points.size / 2].date.let { if (it.length >= 10) it.substring(5) else it }
    Row(
      Modifier.fillMaxWidth().padding(start = if (dual) 0.dp else 46.dp, end = 6.dp),
      horizontalArrangement = Arrangement.SpaceBetween
    ) {
      Text(first, style = MochiTheme.textStyles.footnote.copy(fontSize = 10.sp), color = scheme.onSurfaceVariant)
      if (points.size >= 5) {
        Text(mid, style = MochiTheme.textStyles.footnote.copy(fontSize = 10.sp), color = scheme.onSurfaceVariant)
      }
      Text(last, style = MochiTheme.textStyles.footnote.copy(fontSize = 10.sp), color = scheme.onSurfaceVariant)
    }
  }
}

@Composable
private fun Breakdown(points: List<ReadingPoint>) {
  val scheme = MochiTheme.colorScheme
  var mode by rememberSaveable { mutableIntStateOf(0) }
  val missing = points.count { it.report == null }
  // Preserve every calendar date column even if a day is unreported (empty 0-height slot + explicit note).
  val filledDays = remember(points) { points.map { it.report ?: HistoryDayDto(it.date) } }
  val data = remember(filledDays, mode) {
    buildStackedDailySeries(filledDays, TrendStackMode.entries[mode])
  }
  val palette = mochiSeriesPalette(scheme)
  MochiListCard(Modifier.fillMaxWidth()) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      MochiSectionCardHeader(
        title = "每日构成",
        subtitle = buildString {
          append(if (mode == 0) "按工具堆叠" else "按模型堆叠")
          if (missing > 0) append("，其中 $missing 天未上报，图中留空")
        }
      )
      MochiSegmentedControl(mode, { mode = it }, persistentListOf("工具构成", "模型构成"))
      if (data.keys.isEmpty()) {
        MochiEmptyState("当前范围暂无拆分")
      } else {
        MochiBarChart(
          series = data.keys.mapIndexed { idx, name ->
            MochiChartSeries(
              name = if (mode == 0) ClientBranding.label(name) else name,
              points = data.columns.map { col ->
                val shortLabel = if (col.date.length >= 10) col.date.substring(5) else col.date
                MochiChartPoint(shortLabel, (col.segments[name] ?: 0.0).toFloat())
              }.toImmutableList(),
              color = palette[idx.mod(palette.size)]
            )
          }.toImmutableList(),
          arrangement = MochiBarArrangement.Stacked,
          modifier = Modifier.fillMaxWidth().height(190.dp),
          valueFormatter = { formatTokensShort(it.toLong()) },
          colors = mochiChartColors(scheme),
          behavior = MochiChartDefaults.behavior(hapticProfile = LocalFeedback.current)
        )
        // Compact legend chips
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          data.keys.take(4).forEachIndexed { idx, key ->
            Row(
              modifier = Modifier.weight(1f, fill = false),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
              Canvas(Modifier.size(7.dp)) { drawCircle(palette[idx.mod(palette.size)]) }
              Text(
                if (mode == 0) ClientBranding.label(key) else key,
                style = MochiTheme.textStyles.footnote.copy(fontSize = 11.sp),
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
            }
          }
        }
      }
    }
  }
}

@Composable
private fun Heatmap(reports: List<HistoryDayDto>, today: LocalDate) {
  val points = remember(reports, today) { timeline(reports, 90, today) }
  if (points.isEmpty()) return
  val scheme = MochiTheme.colorScheme
  val money = rememberCostFormatter()
  var metric by rememberSaveable { mutableIntStateOf(0) }
  val activeColor = if (metric == 1) MochiSemantic.info(scheme.isDark) else scheme.primary
  fun valueOf(day: HistoryDayDto) = if (metric == 1) day.cost else day.tokens
  val peak = points.maxOf { it.report?.let(::valueOf) ?: 0.0 }.coerceAtLeast(1e-6)
  val activeCount = points.count { (it.report?.let(::valueOf) ?: 0.0) > 0.0 }
  val summary = "${points.first().date} 至 ${points.last().date}，${points.count { it.report == null }} 天未上报"
  var pinned by rememberSaveable { mutableStateOf<String?>(null) }
  var expanded by rememberSaveable { mutableStateOf(false) }
  val selected = points.indexOfFirst { it.date == pinned }.takeIf { it >= 0 } ?: points.lastIndex
  fun select(i: Int) { pinned = points[i.coerceIn(points.indices)].date }
  fun reading(point: ReadingPoint) = point.report?.let {
    if (metric == 1) money.format(it.cost) else formatTokens(it.tokens.toLong())
  } ?: "未上报"
  val valueText = "${points[selected].date}   ${reading(points[selected])}"
  val columns = (points.size + 6) / 7
  val zeroFill = if (scheme.isDark) Color.White.copy(alpha = 0.06f) else Color.Black.copy(alpha = 0.05f)

  MochiListCard(Modifier.fillMaxWidth()) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      MochiSectionCardHeader(
        title = "${points.size} 天中 $activeCount 天有用量",
        subtitle = summary
      )
      MochiSegmentedControl(metric, { metric = it }, persistentListOf("Token", "费用"))
      MochiBlurText(
        text = valueText,
        style = MochiTheme.textStyles.subhead.copy(fontWeight = FontWeight.Medium, fontFeatureSettings = "tnum"),
        color = if (points[selected].report == null) scheme.onSurfaceVariant else scheme.onSurface
      )
      Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Column(
          Modifier.height(136.dp).padding(vertical = 2.dp),
          verticalArrangement = Arrangement.SpaceBetween,
          horizontalAlignment = Alignment.CenterHorizontally
        ) {
          listOf("一", "", "三", "", "五", "", "日").forEach { lbl ->
            Text(
              lbl,
              style = MochiTheme.textStyles.footnote.copy(fontSize = 10.sp),
              color = scheme.onSurfaceVariant
            )
          }
        }
        Canvas(
          Modifier
            .weight(1f)
            .height(136.dp)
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
            }
            .focusable()
            .semantics {
              contentDescription = "每日用量，$summary"
              stateDescription = valueText
              progressBarRangeInfo = ProgressBarRangeInfo(selected.toFloat(), 0f..points.lastIndex.toFloat())
              setProgress { select(it.roundToInt()); true }
            }
            .pointerInput(points) {
              detectTapGestures { pos ->
                val index = (pos.x / size.width * columns).toInt() * 7 + (pos.y / size.height * 7).toInt()
                if (index in points.indices) select(index)
              }
            }
        ) {
          val w = size.width / columns
          val h = size.height / 7
          val gap = 2.5.dp.toPx()
          val cellW = (w - gap).coerceAtLeast(2f)
          val cellH = (h - gap).coerceAtLeast(2f)
          val cellShape = MochiRoundedRectangle(3.5.dp)
          val outline = cellShape.createOutline(Size(cellW, cellH), layoutDirection, this)
          points.forEachIndexed { index, p ->
            val topLeft = Offset(w * (index / 7), h * (index % 7))
            val day = p.report
            translate(left = topLeft.x, top = topLeft.y) {
              if (day == null) {
                drawOutline(
                  outline = outline,
                  color = scheme.outlineVariant.copy(alpha = 0.4f),
                  style = Stroke(width = 1.dp.toPx())
                )
              } else {
                val v = valueOf(day)
                val fill = when {
                  v <= 0.0 -> zeroFill
                  else -> activeColor.copy(alpha = (0.22f + 0.78f * (v / peak).toFloat()).coerceIn(0.22f, 1f))
                }
                drawOutline(outline = outline, color = fill)
              }
              if (index == selected) {
                drawOutline(
                  outline = outline,
                  color = scheme.onSurface,
                  style = Stroke(width = 1.75.dp.toPx())
                )
              }
            }
          }
        }
      }
      // Color legend
      Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.End
      ) {
        Text("少", style = MochiTheme.textStyles.footnote.copy(fontSize = 10.sp), color = scheme.onSurfaceVariant)
        Spacer(Modifier.width(5.dp))
        listOf(0f, 0.28f, 0.52f, 0.76f, 1f).forEach { lvl ->
          Box(
            Modifier
              .padding(horizontal = 2.dp)
              .size(10.dp)
              .clip(MochiRoundedRectangle(2.5.dp))
              .background(if (lvl == 0f) zeroFill else activeColor.copy(alpha = lvl))
          )
        }
        Spacer(Modifier.width(5.dp))
        Text("多", style = MochiTheme.textStyles.footnote.copy(fontSize = 10.sp), color = scheme.onSurfaceVariant)
      }
      MochiHorizontalDivider()
      MochiListDisclosure("逐日读数", expanded, { expanded = it }, value = "${points.size} 天") {
        points.forEachIndexed { index, point ->
          MochiListRow(point.date, value = reading(point), checked = index == selected, onClick = { select(index) })
        }
      }
    }
  }
}
