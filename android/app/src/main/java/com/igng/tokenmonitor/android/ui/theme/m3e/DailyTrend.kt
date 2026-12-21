package com.igng.tokenmonitor.android.ui.theme.m3e

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.key.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.components.TrendMetric
import com.igng.tokenmonitor.android.ui.components.focusOutline
import com.igng.tokenmonitor.android.ui.components.formatActiveTimeMs
import com.igng.tokenmonitor.android.ui.components.formatHistoryDayLabel
import com.igng.tokenmonitor.android.ui.components.formatTokens
import com.igng.tokenmonitor.android.ui.components.rememberCostFormatter
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.chartPalette

// Leave contrast for unselected days even on elevated surfaces in dark mode.
internal fun unselectedBarColor(ink: Color, surface: Color): Color = lerp(ink, surface, .18f)

/** Both plots follow one reporting date, even as the window rolls. */
@Composable
internal fun DailyTrend(days: List<HistoryDayDto>, metric: TrendMetric, modifier: Modifier) {
  if (days.isEmpty()) return
  val dates = remember(days) { days.map { it.date } }
  var pinned by rememberSaveable { mutableStateOf<String?>(null) }
  val pin = dates.indexOf(pinned)
  val index = if (pin >= 0) pin else dates.lastIndex
  val cost = rememberCostFormatter()
  val colors = MaterialTheme.colorScheme
  val dual = metric == TrendMetric.Dual
  val select: (Int?) -> Unit = { pinned = it?.let(dates::get) }
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.s)) {
    if (metric == TrendMetric.Tokens || dual) {
      TrendPlot(dates, remember(days) { days.map { it.tokens } }, index, pin >= 0, select,
        "Token", colors.primary, line = days.size > 7) { formatTokens(it.toLong()) }
    }
    if (metric == TrendMetric.Cost || dual) {
      TrendPlot(dates, remember(days) { days.map { it.cost } }, index, pin >= 0, select,
        "费用", chartPalette[1], line = dual || days.size > 7, showDate = !dual) { cost.format(it) }
    }
    if (metric == TrendMetric.ActiveTime) {
      TrendPlot(dates, remember(days) { days.map { it.activeTimeMs } }, index, pin >= 0, select,
        "活跃时长", chartPalette[2], line = true, format = ::formatActiveTimeMs)
    }
    // Keep the endpoints in place as the user scrubs, including at 200% type.
    Row(Modifier.fillMaxWidth().heightIn(min = TouchMin), verticalAlignment = Alignment.CenterVertically) {
      val label = MaterialTheme.typography.labelMedium
      Text(formatHistoryDayLabel(dates.first()), Modifier.weight(1f), style = label, color = colors.onSurfaceVariant)
      if (pin >= 0) {
        ActionButton("最新", { select(null) }, variant = ActionStyle.Quiet, contentDescription = "跟随最新日期")
      }
      if (dates.size > 1) {
        Text(formatHistoryDayLabel(dates.last()), Modifier.weight(1f), style = label,
          textAlign = TextAlign.End, color = colors.onSurfaceVariant)
      }
    }
  }
}

@Composable
private fun TrendReading(label: String, readings: List<String>, index: Int) {
  val colors = MaterialTheme.colorScheme
  val title = MaterialTheme.typography.titleMediumEmphasized
  val caption = MaterialTheme.typography.bodyMedium.toSpanStyle().copy(
    color = colors.onSurfaceVariant, fontFeatureSettings = "tnum"
  )
  val measurer = rememberTextMeasurer()
  // Reserve a whole line for the value if necessary. A change of day must not
  // shift the plot under the pointer. Dates and readings use tabular digits.
  val longest = remember(readings) { readings.maxBy { it.length } }
  fun reading(value: String, split: Boolean) = buildAnnotatedString {
    withStyle(caption) { append(label) }
    append(if (split) "\n" else "  ")
    append(value)
  }
  val width = remember(measurer, label, longest, title, caption) {
    measurer.measure(reading(longest, false), style = title, softWrap = false).size.width
  }
  BoxWithConstraints(Modifier.fillMaxWidth()) {
    Text(
      reading(readings[index], split = width > constraints.maxWidth),
      // The adjustable plot announces this reading together with its metric.
      modifier = Modifier.semantics { hideFromAccessibility() },
      style = title, color = colors.onSurface
    )
  }
}

@Composable
private fun TrendPlot(
  dates: List<String>, values: List<Double>, index: Int, pinned: Boolean, select: (Int?) -> Unit,
  name: String, ink: Color, line: Boolean, showDate: Boolean = true, format: (Double) -> String
) {
  val colors = MaterialTheme.colorScheme
  val readings = remember(values, format) { values.map(format) }
  val interaction = remember { MutableInteractionSource() }
  val feedback by rememberUpdatedState(rememberAppHaptics())
  val activePin by rememberUpdatedState(index.takeIf { pinned })
  val peak = remember(values) { values.maxOrNull()?.takeIf { it > 0 } ?: 1.0 }
  val description = dates[index] + "  " + readings[index]
  var dragging by remember(dates) { mutableStateOf(false) }
  val emphasis by animateFloatAsState(
    when { dragging -> 1f; pinned -> .7f; else -> 0f },
    MaterialTheme.motionScheme.fastEffectsSpec(), label = "trendPin"
  )
  TrendReading(if (showDate) dates[index] else name, readings, index)

  val radius = with(LocalDensity.current) { 12.dp.toPx() }
  val quiet = unselectedBarColor(ink, colors.surfaceContainerLow)
  fun axis(width: Float) = TrendAxis(width, dates.size, radius)

  Canvas(
    Modifier.fillMaxWidth().height(128.dp)
      .focusOutline(interaction, MaterialTheme.shapes.small)
      .semantics {
        contentDescription = "$name 趋势，左右滑动查看各期数据"
        stateDescription = description
        if (dates.size > 1) {
          progressBarRangeInfo = ProgressBarRangeInfo(index.toFloat(), 0f..dates.lastIndex.toFloat(), dates.size - 2)
          setProgress { target ->
            val next = TrendAxis.progressIndex(index, dates.size, target) ?: return@setProgress false
            select(next)
            true
          }
        }
        if (pinned) customActions = listOf(CustomAccessibilityAction("跟随最新日期") { select(null); true })
      }
      .onKeyEvent { key ->
        if (key.type != KeyEventType.KeyDown) false else when (key.key) {
          Key.DirectionLeft -> if (index == 0) false else { select(index - 1); true }
          Key.DirectionRight -> if (index == dates.lastIndex) false else { select(index + 1); true }
          Key.MoveHome -> { select(0); true }
          Key.MoveEnd -> { select(dates.lastIndex); true }
          Key.Escape -> { if (pinned) select(null); pinned }
          else -> false
        }
      }
      .focusable(interactionSource = interaction)
      .pointerInput(dates, radius) {
        detectTapGestures {
          val next = axis(size.width.toFloat()).closest(it.x)
          select(next.takeUnless { it == activePin })
          feedback.perform(HapticEvent.Selection)
        }
      }
      .pointerInput(dates, radius) {
        detectHorizontalDragGestures(
          onDragStart = { dragging = true; select(axis(size.width.toFloat()).closest(it.x)) },
          onDragEnd = { dragging = false; feedback.perform(HapticEvent.Selection) },
          onDragCancel = { dragging = false }
        ) { change, _ ->
          change.consume()
          select(axis(size.width.toFloat()).closest(change.position.x))
        }
      }
  ) {
    val plot = axis(size.width)
    val inset = radius
    val bottom = size.height - inset
    val height = bottom - inset
    val bar = if (values.size == 1) 32.dp.toPx() else (plot.step * .68f).coerceAtMost(32.dp.toPx())
    fun position(i: Int) = Offset(
      plot.x(i),
      bottom - height * (values[i] / peak).toFloat().coerceIn(0f, 1f)
    )
    val marker = position(index)
    drawLine(colors.outlineVariant, Offset(0f, bottom), Offset(size.width, bottom), 1.dp.toPx())
    if (emphasis > 0f) {
      drawLine(ink.copy(alpha = .6f * emphasis), Offset(marker.x, inset), Offset(marker.x, bottom), 1.dp.toPx())
    }
    for (i in values.indices) {
      val p = position(i)
      if (line) {
        if (i > 0) drawLine(ink, position(i - 1), p, 2.5.dp.toPx(), StrokeCap.Round)
        if (values.size <= 7) drawCircle(ink, 2.dp.toPx(), p)
      } else if (values[i] > 0) {
        drawRoundRect(if (i == index) ink else quiet, Offset(p.x - bar / 2, p.y),
          Size(bar, bottom - p.y), CornerRadius(bar / 2))
      }
    }
    drawCircle(ink.copy(alpha = .22f * emphasis), radius, marker)
    drawCircle(colors.surface, 6.dp.toPx(), marker)
    drawCircle(ink, 4.dp.toPx(), marker)
  }
}
