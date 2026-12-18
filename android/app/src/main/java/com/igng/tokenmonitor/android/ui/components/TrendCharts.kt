package com.igng.tokenmonitor.android.ui.components

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
import com.igng.tokenmonitor.android.ui.theme.coui.CouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.couiSoftCapsuleShadow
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
  val coui = LocalCouiColors.current
  if (coui != null) {
    CouiInspectableSeries(dates, values, metric, modifier, line, coui)
    return
  }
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

/**
 * Real ColorOS 17 Battery-calibrated trend chart:
 * - Vertical gradient pill-top bars (Light `#408DFE→#76C8F4`, Dark `#3F87E9→#6EB8E1`;
 *   Cost green Light `#30D240→#9CE6A3`, Dark `#2CC23B→#8FD497`).
 * - Authentic selection rule: on <=7 day charts or when inspecting a bar, unselected bars
 *   transition to soft gray vertical gradient (`#B1B1B3→#C8C7CD` light / `#3E3E42→#2A2A2D` dark)
 *   while ONLY the selected bar stays full vibrant gradient, topped with a white-core ring dot
 *   and elevated floating tooltip card.
 * - Right-aligned Y-axis ticks (`max / mid / 0`) over hairline horizontal guides (`161.dp` canvas).
 */
@Composable
private fun CouiInspectableSeries(
  dates: List<String>,
  values: List<Double>,
  metric: TrendMetric,
  modifier: Modifier,
  line: Boolean,
  coui: CouiColors
) {
  var pinned by rememberSaveable { mutableStateOf<String?>(null) }
  val selected = dates.indexOf(pinned).takeIf { it >= 0 } ?: dates.lastIndex
  val peak = values.maxOrNull()?.takeIf { it > 0 } ?: 1.0
  val formatter = rememberCostFormatter()
  fun formatValue(v: Double, compact: Boolean = false): String = when (metric) {
    TrendMetric.Cost -> formatter.format(v, compact = compact)
    TrendMetric.ActiveTime -> formatActiveHours(v)
    else -> if (compact) formatTokensShort(v.toLong()) else formatTokens(v.toLong())
  }
  val selectedValueText = formatValue(values[selected], compact = true)
  val selectedExactText = formatValue(values[selected], compact = false)
  val selectedDateText = dates[selected].let { if (it.length == 7) shortMonthLabel(it) else shortDayLabel(it) }
  val description = "${dates[selected]}  $selectedExactText"
  fun select(index: Int) { pinned = dates[index.coerceIn(dates.indices)] }
  fun point(x: Float, width: Int) = (x / width.coerceAtLeast(1) * dates.size).toInt().coerceIn(dates.indices)

  // Calibrated ColorOS 17 bar vertical gradient stops (driven by active COUI curated palette)
  val barTop: Color
  val barMid: Color
  val barBottom: Color
  val legendDotColor: Color
  val metricLegend: String
  when (metric) {
    TrendMetric.Cost -> {
      barTop = coui.costBarTop
      barMid = coui.costBarMid
      barBottom = coui.costBarBottom
      legendDotColor = barTop
      metricLegend = "估算费用"
    }
    TrendMetric.ActiveTime -> {
      barTop = if (coui.isDark) Color(0xFF3AB0FF) else Color(0xFF18A0FB)
      barMid = if (coui.isDark) Color(0xFF69C6FF) else Color(0xFF52C2FF)
      barBottom = if (coui.isDark) Color(0xFF9BDFFF) else Color(0xFF9CE0FF)
      legendDotColor = barTop
      metricLegend = "活跃时长"
    }
    else -> {
      barTop = coui.barTop
      barMid = coui.barMid
      barBottom = coui.barBottom
      legendDotColor = barTop
      metricLegend = "Token 用量"
    }
  }
  val grayTop = if (coui.isDark) Color(0xFF484A52) else Color(0xFFC5C9D1)
  val grayMid = if (coui.isDark) Color(0xFF3E4047) else Color(0xFFD2D6DE)
  val grayBottom = if (coui.isDark) Color(0xFF32343B) else Color(0xFFE0E3EA)
  val gridColor = if (coui.isDark) Color(0x1AFFFFFF) else Color(0x14000000)
  val guideColor = if (coui.isDark) Color(0x38FFFFFF) else Color(0x26000000)
  val isolateSelected = !line && (pinned != null || dates.size <= 7)
  val yAxisWidth = 48.dp
  val yAxisGap = 6.dp
  val maxTickLabel = formatValue(peak, compact = true)
  val midTickLabel = formatValue(peak / 2.0, compact = true)

  Column(modifier.fillMaxWidth()) {
    // Header row matching ColorOS 17 Battery: bold readout left + circular dot legend right.
    Row(
      modifier = Modifier.fillMaxWidth(),
      horizontalArrangement = Arrangement.SpaceBetween,
      verticalAlignment = Alignment.CenterVertically
    ) {
      Row(
        verticalAlignment = Alignment.Bottom,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier
          .weight(1f)
          .padding(end = 8.dp)
      ) {
        Text(
          text = selectedValueText,
          style = MaterialTheme.typography.headlineSmall.copy(
            fontSize = 20.sp,
            lineHeight = 25.sp,
            fontWeight = FontWeight.SemiBold,
            fontFeatureSettings = "tnum"
          ),
          color = coui.labelPrimary,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
        Text(
          text = selectedDateText,
          style = MaterialTheme.typography.labelMedium.copy(
            fontSize = 12.sp,
            fontFeatureSettings = "tnum"
          ),
          color = coui.labelSecondary,
          modifier = Modifier.padding(bottom = 2.dp),
          maxLines = 1
        )
      }
      Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp)
      ) {
        Box(Modifier.size(6.dp).background(legendDotColor, CircleShape))
        Text(
          text = metricLegend,
          style = MaterialTheme.typography.labelMedium.copy(fontSize = 12.sp),
          color = coui.labelSecondary,
          maxLines = 1
        )
      }
    }

    Spacer(Modifier.height(10.dp))

    // Floating inspection tooltip card when a bar is explicitly tapped/pinned (ColorOS 17 Battery style).
    if (pinned != null) {
      BoxWithConstraints(
        Modifier
          .fillMaxWidth()
          .padding(end = yAxisWidth + yAxisGap, bottom = 6.dp)
      ) {
        val frac = (selected + 0.5f) / dates.size.coerceAtLeast(1)
        val pillWidth = 112.dp
        val rawX = (maxWidth * frac) - (pillWidth / 2)
        val clampedX = rawX.coerceIn(0.dp, (maxWidth - pillWidth).coerceAtLeast(0.dp))
        val tooltipBg = if (coui.isDark) Color(0xFF2C2C2E) else Color.White
        Column(
          modifier = Modifier
            .offset(x = clampedX)
            .width(pillWidth)
            .couiSoftCapsuleShadow(
              color = Color.Black.copy(alpha = if (coui.isDark) 0.42f else 0.10f),
              blurRadius = 10.dp,
              offsetY = 3.dp
            )
            .clip(RoundedCornerShape(12.dp))
            .background(tooltipBg)
            .padding(horizontal = 10.dp, vertical = 6.dp),
          horizontalAlignment = Alignment.CenterHorizontally
        ) {
          Text(
            text = formatValue(values[selected], compact = true),
            style = MaterialTheme.typography.titleSmall.copy(
              fontSize = 14.sp,
              fontWeight = FontWeight.SemiBold,
              fontFeatureSettings = "tnum"
            ),
            color = coui.labelPrimary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
          Text(
            text = dates[selected],
            style = MaterialTheme.typography.labelSmall.copy(
              fontSize = 10.5.sp,
              fontFeatureSettings = "tnum"
            ),
            color = coui.labelSecondary,
            maxLines = 1
          )
        }
      }
    }

    // Chart canvas + right-aligned Y-axis (`161.dp` matching ColorOS 17 Battery `bar_graph`).
    Row(
      modifier = Modifier
        .fillMaxWidth()
        .height(161.dp),
      verticalAlignment = Alignment.Top
    ) {
      Canvas(
        Modifier
          .weight(1f)
          .fillMaxHeight()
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
          }
      ) {
        val topPad = 10.dp.toPx()
        val bottom = size.height - 4.dp.toPx()
        val plotH = (bottom - topPad).coerceAtLeast(1f)
        val step = size.width / dates.size.coerceAtLeast(1)
        val barW = if (dates.size <= 7) {
          (step * 0.44f).coerceIn(8.dp.toPx(), 22.dp.toPx())
        } else {
          (step * 0.62f).coerceIn(3.dp.toPx(), 12.dp.toPx())
        }
        val topRadius = minOf(barW * 0.45f, 6.dp.toPx())
        val botRadius = minOf(barW * 0.20f, 2.dp.toPx())
        fun pointAt(i: Int): Offset {
          val ratio = (values[i] / peak).toFloat().coerceIn(0f, 1f)
          return Offset(step * (i + 0.5f), bottom - plotH * ratio)
        }

        // 3 hairline horizontal gridlines (`max / mid / 0`)
        val hairline = 0.6.dp.toPx().coerceAtLeast(1f)
        repeat(3) { tick ->
          val y = bottom - plotH * tick / 2f
          drawLine(gridColor, Offset(0f, y), Offset(size.width, y), strokeWidth = hairline)
        }

        if (line) {
          val pts = dates.indices.map { pointAt(it) }
          if (pts.size > 1) {
            val linePath = Path().apply {
              moveTo(pts.first().x, pts.first().y)
              for (i in 1 until pts.size) {
                val prev = pts[i - 1]
                val curr = pts[i]
                val midX = (prev.x + curr.x) / 2f
                cubicTo(midX, prev.y, midX, curr.y, curr.x, curr.y)
              }
            }
            val areaPath = Path().apply {
              addPath(linePath)
              lineTo(pts.last().x, bottom)
              lineTo(pts.first().x, bottom)
              close()
            }
            drawPath(
              path = areaPath,
              brush = Brush.verticalGradient(
                colors = listOf(barTop.copy(alpha = if (coui.isDark) 0.28f else 0.22f), Color.Transparent),
                startY = topPad,
                endY = bottom
              )
            )
            drawPath(
              path = linePath,
              color = barTop,
              style = Stroke(width = 2.4.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
            )
          }
          val marker = pts[selected]
          drawLine(guideColor, Offset(marker.x, 0f), Offset(marker.x, bottom), strokeWidth = 0.9.dp.toPx())
          drawCircle(if (coui.isDark) Color(0xFF1A1A1A) else Color.White, 5.dp.toPx(), marker)
          drawCircle(barTop, 3.4.dp.toPx(), marker)
        } else {
          // Vertical guide stem from top down to selected bar when pinned
          if (pinned != null) {
            val selPt = pointAt(selected)
            drawLine(guideColor, Offset(selPt.x, 0f), Offset(selPt.x, selPt.y), strokeWidth = 0.9.dp.toPx())
          }
          for (i in dates.indices) {
            if (values[i] <= 0.0) continue
            val pt = pointAt(i)
            val barH = (bottom - pt.y).coerceAtLeast(topRadius)
            val topY = bottom - barH
            val isHighlighted = !isolateSelected || i == selected
            val brush = if (isHighlighted) {
              Brush.verticalGradient(
                0.0f to barTop,
                0.5f to barMid,
                1.0f to barBottom,
                startY = topY,
                endY = bottom
              )
            } else {
              Brush.verticalGradient(
                0.0f to grayTop,
                0.5f to grayMid,
                1.0f to grayBottom,
                startY = topY,
                endY = bottom
              )
            }
            val barPath = Path().apply {
              addRoundRect(
                RoundRect(
                  left = pt.x - barW / 2f,
                  top = topY,
                  right = pt.x + barW / 2f,
                  bottom = bottom,
                  topLeftCornerRadius = CornerRadius(topRadius, topRadius),
                  topRightCornerRadius = CornerRadius(topRadius, topRadius),
                  bottomRightCornerRadius = CornerRadius(botRadius, botRadius),
                  bottomLeftCornerRadius = CornerRadius(botRadius, botRadius)
                )
              )
            }
            drawPath(path = barPath, brush = brush)
          }
          // Crisp white-centered ring dot on top of pinned bar (matching `05_battery_7day_selected_light`)
          if (pinned != null && values[selected] > 0.0) {
            val selPt = pointAt(selected)
            val dotCenter = Offset(selPt.x, selPt.y.coerceAtMost(bottom - topRadius))
            drawCircle(barTop, 3.6.dp.toPx(), dotCenter)
            drawCircle(if (coui.isDark) Color(0xFF1A1A1A) else Color.White, 1.8.dp.toPx(), dotCenter)
          }
        }
      }

      Spacer(Modifier.width(yAxisGap))

      // Right-aligned Y-axis tick labels (`max / mid / 0`)
      Column(
        modifier = Modifier
          .width(yAxisWidth)
          .fillMaxHeight()
          .padding(top = 3.dp, bottom = 0.dp),
        verticalArrangement = Arrangement.SpaceBetween,
        horizontalAlignment = Alignment.End
      ) {
        listOf(maxTickLabel, midTickLabel, "0").forEach { tickText ->
          Text(
            text = tickText,
            style = MaterialTheme.typography.labelSmall.copy(
              fontSize = 10.5.sp,
              lineHeight = 13.sp,
              fontFeatureSettings = "tnum"
            ),
            color = coui.labelTertiary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.End
          )
        }
      }
    }

    Spacer(Modifier.height(4.dp))

    // X-axis tick row aligned strictly with the chart canvas width
    if (dates.size <= 7) {
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .padding(end = yAxisWidth + yAxisGap),
        horizontalArrangement = Arrangement.SpaceEvenly
      ) {
        dates.forEachIndexed { index, raw ->
          val txt = if (raw.length == 7) shortMonthLabel(raw) else shortDayLabel(raw)
          val active = isolateSelected && index == selected
          Text(
            text = txt,
            modifier = Modifier.weight(1f),
            textAlign = TextAlign.Center,
            style = MaterialTheme.typography.labelSmall.copy(
              fontSize = 10.5.sp,
              fontWeight = if (active) FontWeight.Medium else FontWeight.Normal,
              fontFeatureSettings = "tnum"
            ),
            color = if (active) coui.labelPrimary else coui.labelTertiary,
            maxLines = 1,
            overflow = TextOverflow.Clip
          )
        }
      }
    } else {
      val tickIndices = remember(dates.size) {
        val last = dates.lastIndex
        listOf(0, last / 3, (last * 2) / 3, last).distinct()
      }
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .padding(end = yAxisWidth + yAxisGap),
        horizontalArrangement = Arrangement.SpaceBetween
      ) {
        tickIndices.forEach { idx ->
          val raw = dates[idx]
          Text(
            text = if (raw.length == 7) shortMonthLabel(raw) else shortDayLabel(raw),
            style = MaterialTheme.typography.labelSmall.copy(
              fontSize = 10.5.sp,
              fontFeatureSettings = "tnum"
            ),
            color = coui.labelTertiary,
            maxLines = 1
          )
        }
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
  val coui = LocalCouiColors.current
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
  val otherColor = when {
    coui != null && coui.isDark -> Color(0xFF6E6E73)
    coui != null -> Color(0xFFC4C6CA)
    else -> colors.outlineVariant
  }
  val colorMap = series.keys.mapIndexed { index, key ->
    val resolved = when {
      key == STACK_OTHER_KEY -> otherColor
      stackMode == TrendStackMode.Client -> ClientBranding.colorForCurrentStyle(key)
      else -> stackPalette[index % stackPalette.size]
    }
    key to resolved
  }.toMap()
  val grow = animateGrowProgress(
    // The reveal answers "did the set of stacked series change", so it is keyed on the
    // series identity — a refresh that only moves a number must interpolate in place.
    resetKey = "${stackMode}:${series.keys.joinToString(",")}"
  )

  if (coui != null) {
    // Real ColorOS 17 Digital Wellbeing stacked chart: full-height `#F5F5F5` track pillars,
    // zero-gap stacked bars with rounded top cap, right-aligned Y-axis, and 2-column KPI legend.
    val trackPillar = if (coui.isDark) Color(0x14FFFFFF) else Color(0xFFF5F5F5)
    val gridColor = if (coui.isDark) Color(0x1AFFFFFF) else Color(0x14000000)
    val yAxisWidth = 48.dp
    val yAxisGap = 6.dp
    Column(
      modifier = modifier.fillMaxWidth(),
      verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .height(161.dp),
        verticalAlignment = Alignment.Top
      ) {
        Canvas(
          modifier = Modifier
            .weight(1f)
            .fillMaxHeight()
        ) {
          val barCount = series.columns.size.coerceAtLeast(1)
          val slot = size.width / barCount
          val barW = if (barCount <= 7) {
            (slot * 0.44f).coerceIn(8.dp.toPx(), 20.dp.toPx())
          } else {
            (slot * 0.60f).coerceIn(3.dp.toPx(), 11.dp.toPx())
          }
          val topPad = 8.dp.toPx()
          val bottom = size.height - 4.dp.toPx()
          val plotH = (bottom - topPad).coerceAtLeast(1f)
          val pillarRadius = minOf(barW * 0.45f, 5.dp.toPx())
          val hairline = 0.6.dp.toPx().coerceAtLeast(1f)

          repeat(3) { tick ->
            val y = bottom - plotH * tick / 2f
            drawLine(gridColor, Offset(0f, y), Offset(size.width, y), strokeWidth = hairline)
          }

          series.columns.forEachIndexed { index, column ->
            val x = index * slot + (slot - barW) / 2f
            // Full-height soft neutral background track pillar (Digital Wellbeing style).
            drawRoundRect(
              color = trackPillar,
              topLeft = Offset(x, topPad),
              size = Size(barW, plotH),
              cornerRadius = CornerRadius(pillarRadius, pillarRadius)
            )
            val activeKeys = series.keys.filter { (column.segments[it] ?: 0.0) > 0.0 }
            var y = bottom
            activeKeys.forEachIndexed { segIdx, key ->
              val tokens = column.segments[key] ?: 0.0
              val h = ((tokens / series.maxDayTotal) * plotH).toFloat() * grow
              if (h <= 0.5f) return@forEachIndexed
              val segTop = (y - h).coerceAtLeast(topPad)
              val segH = (y - segTop).coerceAtLeast(0f)
              val isTop = segIdx == activeKeys.lastIndex
              val isBottom = segIdx == 0
              val topR = if (isTop) minOf(pillarRadius, segH / 2f) else 0f
              val botR = if (isBottom) minOf(pillarRadius * 0.45f, segH / 2f) else 0f
              val path = Path().apply {
                addRoundRect(
                  RoundRect(
                    left = x,
                    top = segTop,
                    right = x + barW,
                    bottom = y,
                    topLeftCornerRadius = CornerRadius(topR, topR),
                    topRightCornerRadius = CornerRadius(topR, topR),
                    bottomRightCornerRadius = CornerRadius(botR, botR),
                    bottomLeftCornerRadius = CornerRadius(botR, botR)
                  )
                )
              }
              drawPath(path = path, color = colorMap.getValue(key))
              y = segTop
            }
          }
        }
        Spacer(Modifier.width(yAxisGap))
        Column(
          modifier = Modifier
            .width(yAxisWidth)
            .fillMaxHeight()
            .padding(top = 2.dp),
          verticalArrangement = Arrangement.SpaceBetween,
          horizontalAlignment = Alignment.End
        ) {
          listOf(
            formatTokensShort(series.maxDayTotal.toLong()),
            formatTokensShort((series.maxDayTotal / 2.0).toLong()),
            "0"
          ).forEach { tick ->
            Text(
              text = tick,
              style = MaterialTheme.typography.labelSmall.copy(
                fontSize = 10.5.sp,
                lineHeight = 13.sp,
                fontFeatureSettings = "tnum"
              ),
              color = coui.labelTertiary,
              maxLines = 1,
              textAlign = TextAlign.End
            )
          }
        }
      }

      if (days.size >= 2) {
        Row(
          Modifier
            .fillMaxWidth()
            .padding(end = yAxisWidth + yAxisGap),
          horizontalArrangement = Arrangement.SpaceBetween
        ) {
          Text(shortDayLabel(days.first().date), style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp), color = coui.labelTertiary)
          if (days.size >= 5) {
            Text(shortDayLabel(days[days.size / 2].date), style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp), color = coui.labelTertiary)
          }
          Text(shortDayLabel(days.last().date), style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.5.sp), color = coui.labelTertiary)
        }
      }

      // 2-column KPI legend grid (matching ColorOS 17 Digital Wellbeing stacked chart footer).
      Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        series.keys.chunked(2).forEach { pair ->
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(16.dp)
          ) {
            pair.forEach { key ->
              val displayLabel = if (stackMode == TrendStackMode.Client && key != STACK_OTHER_KEY) {
                ClientBranding.label(key)
              } else {
                key
              }
              val swatch = colorMap.getValue(key)
              Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp)
              ) {
                Row(
                  verticalAlignment = Alignment.CenterVertically,
                  horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                  Box(Modifier.size(6.dp).background(swatch, CircleShape))
                  Text(
                    text = displayLabel,
                    style = MaterialTheme.typography.bodySmall.copy(
                      fontSize = 12.5.sp,
                      fontWeight = FontWeight.Medium
                    ),
                    color = coui.labelSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                  )
                }
                Text(
                  text = formatTokensShort((series.totalsByKey[key] ?: 0.0).toLong()),
                  style = MaterialTheme.typography.titleMedium.copy(
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFeatureSettings = "tnum"
                  ),
                  color = coui.labelPrimary,
                  maxLines = 1,
                  overflow = TextOverflow.Ellipsis
                )
              }
            }
            if (pair.size == 1) Spacer(Modifier.weight(1f))
          }
        }
      }
    }
    return
  }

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
