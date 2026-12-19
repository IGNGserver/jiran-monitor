package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.input.key.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.theme.success
import com.igng.tokenmonitor.android.ui.theme.warning

/** One inspection target even in the two-lane view. A refresh can change values under the cursor. */
@Composable
internal fun MiuixDailyTrend(days: List<HistoryDayDto>, metric: TrendMetric, modifier: Modifier) {
  if (days.isEmpty()) return
  val dates = remember(days) { days.map { it.date } }
  val cursor = remember(dates) { MiuixCursor(dates) }
  val liveCursor by rememberUpdatedState(cursor)
  var pinned by rememberSaveable { mutableStateOf<String?>(null) }
  val index = cursor.index(pinned)
  val adjustable = dates.size > 1
  val fixed = adjustable && dates[index] == pinned
  val scheme = MaterialTheme.colorScheme
  val money = rememberCostFormatter()
  val primary = remember(days, metric) {
    MiuixPlot(days.map {
      when (metric) {
        TrendMetric.ActiveTime -> it.activeTimeMs
        TrendMetric.Cost -> it.cost
        else -> it.tokens
      }
    })
  }
  val cost = remember(days, metric) {
    if (metric == TrendMetric.Dual) MiuixPlot(days.map { it.cost }) else null
  }
  val ink = when (metric) {
    TrendMetric.Cost -> scheme.warning
    TrendMetric.ActiveTime -> scheme.success
    else -> scheme.primary
  }
  val label = when (metric) {
    TrendMetric.Cost -> "费用"
    TrendMetric.ActiveTime -> "活跃时长"
    else -> "用量"
  }
  val amount = primary.values[index]?.let {
    when (metric) {
      TrendMetric.Cost -> money.format(it)
      TrendMetric.ActiveTime -> formatActiveTimeMs(it)
      else -> formatTokens(it.toLong())
    }
  } ?: "—"
  val second = cost?.let { it.values[index]?.let { value -> money.format(value) } ?: "—" }
  val summary = listOfNotNull(dates[index].ifBlank { "—" }, "$label $amount", second?.let { "费用 $it" },
    if (!adjustable) null else if (fixed) "已固定" else "跟随最新").joinToString("，")
  val interaction = remember { MutableInteractionSource() }
  val toggle = { pinned = cursor.tap(pinned, index) }
  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
    // The adjustable node announces both values and the date. Keep the visible labels skippable.
    Column(Modifier.clearAndSetSemantics { }) {
      Text(dates[index].ifBlank { "—" } + if (fixed) "  ·  已固定" else "", style = MaterialTheme.typography.bodySmall,
        color = scheme.onSurfaceVariant)
      FlowRow(horizontalArrangement = Arrangement.spacedBy(18.dp)) {
        Reading("$label  $amount", ink, bars = metric == TrendMetric.Tokens || metric == TrendMetric.Dual)
        if (second != null) Reading("费用  $second", scheme.warning, bars = false)
      }
    }
    Canvas(Modifier
      .fillMaxWidth().height(if (cost != null) 208.dp else 144.dp)
      .focusOutline(interaction, RoundedCornerShape(12.dp))
      .semantics {
        contentDescription = if (adjustable) "趋势，左右滑动查看各期数据" else "单日趋势"
        stateDescription = summary
        if (adjustable) {
          progressBarRangeInfo = ProgressBarRangeInfo(index.toFloat(), 0f..dates.lastIndex.toFloat(), dates.size - 2)
          setProgress { progress ->
            val date = cursor.dateAt(progress) ?: return@setProgress false
            pinned = date
            true
          }
          onClick(if (fixed) "跟随最新" else "固定日期") { toggle(); true }
        }
      }
      .onKeyEvent {
        if (it.type != KeyEventType.KeyDown || !adjustable) return@onKeyEvent false
        when (it.key) {
          Key.DirectionLeft -> pinned = dates[(index - 1).coerceAtLeast(0)]
          Key.DirectionRight -> pinned = dates[(index + 1).coerceAtMost(dates.lastIndex)]
          Key.MoveHome -> pinned = dates.first()
          Key.MoveEnd -> pinned = null
          Key.Enter, Key.DirectionCenter, Key.Spacebar -> toggle()
          else -> return@onKeyEvent false
        }
        true
      }
      .focusable(interactionSource = interaction)
      .pointerInput(adjustable) {
        if (adjustable) detectTapGestures {
          pinned = liveCursor.tap(pinned, liveCursor.point(it.x, size.width))
        }
      }
      .pointerInput(adjustable) {
        if (adjustable) detectHorizontalDragGestures(
          onDragStart = { pinned = liveCursor.dates[liveCursor.point(it.x, size.width)] }
        ) { change, _ ->
          change.consume()
          pinned = liveCursor.dates[liveCursor.point(change.position.x, size.width)]
        }
      }) {
      val lane = if (cost != null) size.height / 2 else size.height
      val step = size.width / dates.size
      val cursorX = step * (index + .5f)
      // A year can fit in less than a pixel per day. Keep a visible locator for both lanes.
      if (adjustable) {
        val band = step.coerceIn(12.dp.toPx(), 40.dp.toPx()).coerceAtMost(size.width)
        val left = (cursorX - band / 2).coerceIn(0f, size.width - band)
        drawRoundRect(ink.copy(alpha = .10f), Offset(left, 0f),
          Size(band, size.height), CornerRadius(band / 2))
        drawLine(ink.copy(alpha = .64f), Offset(cursorX, 0f), Offset(cursorX, size.height), 1.5.dp.toPx())
      }
      drawLane(primary, index, ink, scheme.outlineVariant, 0f, lane,
        bars = metric == TrendMetric.Tokens || metric == TrendMetric.Dual)
      if (cost != null) drawLane(cost, index, scheme.warning, scheme.outlineVariant, lane, lane, bars = false)
    }
    if (adjustable) Row(Modifier.fillMaxWidth().clearAndSetSemantics { },
      horizontalArrangement = Arrangement.Absolute.SpaceBetween) {
      Text(formatHistoryDayLabel(dates.first()), Modifier.weight(1f), textAlign = TextAlign.Left,
        style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant)
      Text(formatHistoryDayLabel(dates.last()), Modifier.weight(1f), textAlign = TextAlign.Right,
        style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant)
    }
  }
}

@Composable
private fun Reading(text: String, ink: Color, bars: Boolean) {
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    Canvas(Modifier.size(14.dp)) {
      if (bars) {
        val unit = size.width / 5
        for (i in 0..2) {
          val height = size.height * (i + 2) / 4
          drawRoundRect(ink, Offset(i * 2 * unit, size.height - height), Size(unit, height), CornerRadius(unit / 2))
        }
      } else {
        drawLine(ink, Offset(0f, center.y), Offset(size.width, center.y), 2.dp.toPx())
        drawCircle(ink, 3.dp.toPx())
      }
    }
    Text(text, style = MaterialTheme.typography.titleMedium, color = ink)
  }
}

private fun DrawScope.drawLane(
  plot: MiuixPlot, selected: Int, ink: Color, guide: Color, top: Float, height: Float, bars: Boolean
) {
  val step = size.width / plot.values.size
  val width = minOf(20.dp.toPx(), step * .56f)
  val baseline = top + height - 10.dp.toPx()
  val span = (height - 20.dp.toPx()).coerceAtLeast(0f)
  for (i in 0..2) {
    val y = baseline - span * i / 2
    drawLine(guide, Offset(0f, y), Offset(size.width, y), 1.dp.toPx())
  }
  var previous: Offset? = null
  var marker: Offset? = null
  for (i in plot.values.indices) {
    val x = (i + .5f) * step
    val fraction = plot.fraction(i)
    if (fraction == null) {
      previous = null
      continue
    }
    val y = baseline - fraction * span
    val point = Offset(x, y)
    if (bars) {
      if (fraction > 0f) {
        drawRoundRect(if (i == selected) ink else ink.copy(alpha = .68f),
          Offset(x - width / 2, y), Size(width, baseline - y), CornerRadius(width / 2))
      } else {
        // Mark a reported zero at the baseline. A missing reading leaves the slot empty.
        drawCircle(ink, minOf(2.5.dp.toPx(), step * .24f), point)
      }
    } else {
      previous?.let { drawLine(ink, it, point, 2.5.dp.toPx(), StrokeCap.Round) }
      drawCircle(ink, minOf(2.dp.toPx(), step * .24f), point)
    }
    if (i == selected) marker = point
    previous = point
  }
  marker?.let {
    drawCircle(ink.copy(alpha = .2f), minOf(8.dp.toPx(), step / 2), it)
    drawCircle(ink, minOf(4.dp.toPx(), step / 2), it)
  }
}
