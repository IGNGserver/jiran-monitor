package com.igng.tokenmonitor.android.ui.theme.coui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import com.igng.tokenmonitor.android.data.model.parseHistoryDate
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.IconAction
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.TrendMetric
import com.igng.tokenmonitor.android.ui.components.animateGrowFraction
import com.igng.tokenmonitor.android.ui.components.focusOutline
import com.igng.tokenmonitor.android.ui.components.formatActiveTimeMs
import com.igng.tokenmonitor.android.ui.components.formatHistoryDayLabel
import com.igng.tokenmonitor.android.ui.components.formatTokens
import com.igng.tokenmonitor.android.ui.components.rememberCostFormatter
import com.igng.tokenmonitor.android.ui.theme.chartPalette

/** Jiran's daily inspection view. One cursor drives both plots, each with its own zero and peak. */
@Composable
internal fun CouiDailyTrend(days: List<HistoryDayDto>, metric: TrendMetric, modifier: Modifier) {
  val colors = checkNotNull(LocalCouiColors.current)
  val dates = remember(days) { days.map { it.date } }
  var pinned by rememberSaveable { mutableStateOf<String?>(null) }
  if (dates.isEmpty()) {
    Text("暂无日度数据", modifier.padding(vertical = 16.dp), color = colors.labelSecondary)
    return
  }

  LaunchedEffect(dates) {
    if (dates.size == 1 || pinned !in dates) pinned = null
  }
  val selected = selectedDay(dates, pinned)
  val isPinned = dates.size > 1 && dates[selected] == pinned
  val formatter = rememberCostFormatter()
  val series = remember(days, metric) {
    val metrics = if (metric == TrendMetric.Dual) listOf(TrendMetric.Tokens, TrendMetric.Cost) else listOf(metric)
    metrics.map { kind ->
      val readings = days.map { day ->
        when (kind) {
          TrendMetric.Cost -> day.cost
          TrendMetric.ActiveTime -> day.activeTimeMs
          else -> day.tokens
        }
      }
      kind to CouiTrendScale(readings, signed = kind == TrendMetric.Cost)
    }
  }
  val labels = series.map { (kind, scale) ->
    val name = when (kind) {
      TrendMetric.Cost -> "费用"
      TrendMetric.ActiveTime -> "活跃时间"
      else -> "Token"
    }
    fun reading(n: Double) = when (kind) {
      TrendMetric.Cost -> formatter.format(n)
      TrendMetric.ActiveTime -> formatActiveTimeMs(n)
      else -> formatTokens(n.toLong())
    }
    val summary = when {
      scale.peak == null -> "暂无有效读数"
      scale.allZero -> if (null in scale.values) "有效读数均为零" else "全部为零"
      dates.size == 1 -> null
      else -> "峰值 ${reading(scale.peak)}"
    }
    val heading = if (summary == null) name else "$name · $summary"
    heading to scale.values[selected]?.let(::reading)
  }
  val description = labels.joinToString("，") { (heading, value) -> "$heading，${value ?: "当日暂无读数"}" }
  val interaction = remember { MutableInteractionSource() }
  // A rolling data frame must not restart a gesture that still owns the pointer.
  val liveDates by rememberUpdatedState(dates)
  fun select(index: Int) { pinned = liveDates.getOrNull(index) }
  fun inspect(x: Float, width: Int, toggle: Boolean = false) {
    val index = dayFromPosition(x, width, liveDates.size) ?: return
    val date = liveDates[index]
    pinned = if (toggle && date == pinned) null else date
  }
  Column(modifier.fillMaxWidth()) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
      val compact = maxWidth < (224 * LocalDensity.current.fontScale).dp
      Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        Text(
          dates[selected], Modifier.weight(1f),
          style = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = "tnum"),
          color = colors.labelPrimary
        )
        when {
          !isPinned -> Text("最新", style = MaterialTheme.typography.bodySmall, color = colors.labelSecondary)
          compact -> IconAction(Symbols.ChevronRight, "回到最新", onClick = { pinned = null })
          else -> ActionButton("回到最新", onClick = { pinned = null }, variant = ActionStyle.Quiet)
        }
      }
    }

    Column(
      Modifier.fillMaxWidth()
        .focusOutline(interaction, CouiShapes.InnerTile)
        .semantics {
          contentDescription = if (dates.size > 1) "日趋势，左右滑动查看日期" else "日趋势"
          stateDescription = "${dates[selected]}，$description"
          if (dates.size > 1) {
            progressBarRangeInfo = ProgressBarRangeInfo(selected.toFloat(), 0f..dates.lastIndex.toFloat(), dates.size - 2)
            setProgress { value ->
              val index = dayFromProgress(value, dates.size) ?: return@setProgress false
              if (index == selected) return@setProgress false
              select(index)
              true
            }
          }
        }
        .onKeyEvent { event ->
          if (dates.size == 1 || event.type != KeyEventType.KeyDown) return@onKeyEvent false
          when (event.key) {
            Key.DirectionLeft -> if (selected > 0) select(selected - 1) else return@onKeyEvent false
            Key.DirectionRight -> if (selected < dates.lastIndex) select(selected + 1) else return@onKeyEvent false
            Key.MoveHome -> select(0)
            Key.MoveEnd -> pinned = null
            else -> return@onKeyEvent false
          }
          true
        }
        .focusable(interactionSource = interaction)
        .pointerInput(dates.size > 1) {
          if (liveDates.size < 2) return@pointerInput
          detectTapGestures { point -> inspect(point.x, size.width, toggle = true) }
        }
        .pointerInput(dates.size > 1) {
          if (liveDates.size < 2) return@pointerInput
          detectHorizontalDragGestures(
            onDragStart = { point -> inspect(point.x, size.width) }
          ) { change, _ ->
            change.consume()
            inspect(change.position.x, size.width)
          }
        },
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      series.forEachIndexed { index, (kind, scale) ->
        val ink = when (kind) {
          TrendMetric.Cost -> chartPalette[1]
          TrendMetric.ActiveTime -> chartPalette[2]
          else -> colors.primaryText
        }
        val (heading, value) = labels[index]
        key(kind) {
          Column(Modifier.fillMaxWidth().clearAndSetSemantics {}) {
            Text(heading, style = MaterialTheme.typography.bodySmall, color = colors.labelSecondary)
            Text(
              value ?: "—",
              style = MaterialTheme.typography.headlineSmall.copy(fontFeatureSettings = "tnum"),
              color = ink
            )
            if (scale.peak != null) {
              CouiPlot(
                dates, scale, selected, ink, colors,
                line = kind != TrendMetric.Tokens || dates.size > 14,
                compact = series.size > 1
              )
            }
          }
        }
      }
    }
    Row(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalArrangement = Arrangement.SpaceBetween) {
      listOf(dates.first(), dates.last()).distinct().forEach {
        Text(formatHistoryDayLabel(it), style = MaterialTheme.typography.labelMedium, color = colors.labelSecondary)
      }
    }
  }
}

@Composable
private fun CouiPlot(
  dates: List<String>, scale: CouiTrendScale, selected: Int, ink: Color, colors: CouiColors,
  line: Boolean, compact: Boolean
) {
  val days = remember(dates) { dates.map { parseHistoryDate(it)?.toEpochDay() } }
  val heights = scale.fractions.mapIndexed { index, fraction ->
    key(dates[index]) {
      fraction?.let { target ->
        val height = animateGrowFraction(target)
        if (target == scale.zero) scale.zero else height.coerceIn(0f, 1f)
      }
    }
  }
  Canvas(Modifier.fillMaxWidth().height(if (compact) 86.dp else 130.dp)) {
    if (size.width <= 0f || size.height <= 0f) return@Canvas
    val step = size.width / dates.size
    val bar = minOf(step * .62f, 26.dp.toPx())
    val margin = minOf(size.height / 3f, 10.dp.toPx())
    val bottom = size.height - margin
    val span = bottom - margin
    fun center(i: Int) = (i + .5f) * step
    fun point(i: Int, h: Float) = Offset(center(i), bottom - span * h)
    repeat(3) { i ->
      val y = bottom - span * i / 2
      drawLine(colors.divider, Offset(0f, y), Offset(size.width, y), 1f)
    }
    if (scale.zero > 0f) {
      val axis = bottom - span * scale.zero
      drawLine(colors.labelSecondary, Offset(0f, axis), Offset(size.width, axis), 1.dp.toPx())
    }
    val cursor = center(selected)
    drawLine(ink.copy(alpha = .38f), Offset(cursor, margin), Offset(cursor, bottom), 1.dp.toPx())
    heights.forEachIndexed { i, height ->
      if (height == null) return@forEachIndexed
      val p = point(i, height)
      if (line) {
        val previous = heights.getOrNull(i - 1)
        if (previous != null && scale.connectsPrevious(i, days)) {
          drawLine(ink, point(i - 1, previous), p, 2.5.dp.toPx(), cap = StrokeCap.Round)
        }
        drawCircle(ink, minOf(2.dp.toPx(), step / 3), p)
      } else if (height > 0f) {
        drawRoundRect(
          if (i == selected) ink else ink.copy(alpha = .55f),
          Offset(p.x - bar / 2, p.y), Size(bar, bottom - p.y), CornerRadius(bar / 2)
        )
      }
    }
    heights[selected]?.let { height ->
      val p = point(selected, height)
      val radius = minOf(5.dp.toPx(), maxOf(3.dp.toPx(), step * .47f))
      drawCircle(colors.cardBackground, radius, p)
      drawCircle(ink, radius * .7f, p)
    }
  }
}
