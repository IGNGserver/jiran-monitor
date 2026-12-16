package com.igng.tokenmonitor.android.ui.components

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.theme.chartPalette
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space

@Composable
fun DonutChart(
  entries: List<ShareEntry>,
  modifier: Modifier = Modifier,
  chartSize: Dp = 148.dp,
  strokeWidth: Dp = 18.dp,
  centerPrimary: String? = null,
  centerSecondary: String? = null,
  showLegend: Boolean = true,
  brandClients: Boolean = true
) {
  val colors = MaterialTheme.colorScheme
  val total = entries.sumOf { it.tokens }.coerceAtLeast(1L)
  val palette = chartPalette
  val track = colors.outlineVariant
  // The reveal is keyed on which slices exist, never on their magnitudes: an SSE
  // frame that only moves a number must interpolate, not replay 0→1 (which read as
  // the chart blinking on every refresh).
  val resetKey = shareSeriesKey(entries)
  val grow = animateGrowProgress(resetKey = resetKey)

  fun sliceColor(index: Int, key: String): Color =
    if (brandClients) ClientBranding.color(key) else palette[index % palette.size]

  androidx.compose.foundation.layout.BoxWithConstraints(modifier.fillMaxWidth()) {
    val scale = androidx.compose.ui.platform.LocalDensity.current.fontScale
    val stack = maxWidth < chartSize + 184.dp * scale
    val donut: @Composable () -> Unit = {
      Box(contentAlignment = Alignment.Center, modifier = Modifier.size(chartSize)) {
        Canvas(Modifier.size(chartSize)) {
          val stroke = strokeWidth.toPx()
          val diameter = this.size.minDimension - stroke
          val topLeft = Offset(stroke / 2f, stroke / 2f)
          val arcSize = Size(diameter, diameter)
          drawArc(
            color = track,
            startAngle = -90f,
            sweepAngle = 360f,
            useCenter = false,
            topLeft = topLeft,
            size = arcSize,
            style = Stroke(width = stroke, cap = StrokeCap.Butt)
          )
          if (entries.isEmpty() || grow <= 0f) return@Canvas
          // One gap per boundary, expressed in degrees and clamped so a slice can
          // never be eaten entirely on a many-way split.
          val gap = if (entries.size > 1) 2f else 0f
          var start = -90f
          entries.forEachIndexed { index, entry ->
            val fullSweep = (entry.tokens.toFloat() / total.toFloat()) * 360f
            val sweep = (fullSweep - gap).coerceAtLeast(0.6f) * grow
            if (sweep > 0f) {
              drawArc(
                color = sliceColor(index, entry.key),
                startAngle = start + gap / 2f,
                sweepAngle = sweep,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = stroke, cap = StrokeCap.Butt)
              )
            }
            start += fullSweep * grow
          }
        }
        val innerHole = (chartSize - strokeWidth * 2 - Space.m).coerceAtLeast(48.dp)
        Column(
          modifier = Modifier.widthIn(max = innerHole),
          horizontalAlignment = Alignment.CenterHorizontally
        ) {
          if (centerPrimary != null && scale < 1.5f) {
            Text(
              centerPrimary,
              style = MaterialTheme.typography.titleLargeEmphasized,
              color = colors.onSurface,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
          }
          if (centerSecondary != null && scale < 1.5f) {
            Spacer(Modifier.height(Space.xxs))
            Text(
              centerSecondary,
              style = MaterialTheme.typography.labelSmall,
              color = colors.onSurfaceVariant,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
          }
        }
      }
    }
    val legend: @Composable (Modifier) -> Unit = { layout ->
      Column(
        modifier = layout,
        verticalArrangement = Arrangement.spacedBy(Space.xs)
      ) {
        entries.forEachIndexed { index, entry ->
          Row(verticalAlignment = Alignment.CenterVertically) {
            if (brandClients) {
              ClientMonogram(entry.key, size = 18.dp)
            } else {
              Box(
                Modifier
                  .size(10.dp)
                  .clip(GroupShapes.smallCorner)
                  .background(sliceColor(index, entry.key))
              )
            }
            Spacer(Modifier.width(Space.s))
            Text(
              if (brandClients) ClientBranding.label(entry.key) else entry.key,
              style = MaterialTheme.typography.bodySmall,
              color = colors.onSurface,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
              modifier = Modifier.weight(1f)
            )
            Text(
              formatPercent(entry.tokens, total),
              style = MaterialTheme.typography.bodySmall,
              fontWeight = FontWeight.SemiBold,
              color = colors.onSurfaceVariant
            )
          }
        }
      }
    }
    if (stack || !showLegend) {
      Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        donut()
        if (showLegend) legend(Modifier.fillMaxWidth())
      }
    } else Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
      donut()
      legend(Modifier.weight(1f))
    }
  }
}

@Composable
fun ShareBarList(
  entries: List<ShareEntry>,
  modifier: Modifier = Modifier,
  showCost: Boolean = true,
  brandClients: Boolean = true,
  totalOverride: Long? = null,
  onEntryClick: ((ShareEntry) -> Unit)? = null
) {
  val total = (totalOverride ?: entries.sumOf { it.tokens }).coerceAtLeast(1L)
  val palette = chartPalette
  Column(
    modifier = modifier.fillMaxWidth(),
    verticalArrangement = Arrangement.spacedBy(Space.m)
  ) {
    entries.forEachIndexed { index, entry ->
      val color =
        if (brandClients) ClientBranding.color(entry.key) else palette[index % palette.size]
      val clickable = onEntryClick != null && entry.key != "其他"
      ShareBarRow(
        name = if (brandClients) ClientBranding.label(entry.key) else entry.key,
        tokens = entry.tokens,
        costUsd = entry.costUsd,
        credits = entry.credits,
        fraction = (entry.tokens.toFloat() / total.toFloat()).coerceIn(0f, 1f),
        color = color,
        showCost = showCost,
        leading = if (brandClients) {
          { ClientMonogram(entry.key, size = 22.dp) }
        } else {
          null
        },
        onClick = if (clickable) ({ onEntryClick?.invoke(entry) }) else null
      )
    }
  }
}

@Composable
fun ShareBarRow(
  name: String,
  tokens: Long,
  costUsd: Double?,
  fraction: Float,
  color: Color,
  credits: Double? = null,
  showCost: Boolean = true,
  leading: (@Composable () -> Unit)? = null,
  trailingAccessory: (@Composable () -> Unit)? = null,
  onClick: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val cost = rememberCostFormatter()
  val interaction = remember { MutableInteractionSource() }
  val pressed by interaction.collectIsPressedAsState()
  val hovered = onClick != null && rememberHover(interaction)

  val body: @Composable () -> Unit = {
    Column(
      Modifier
        .fillMaxWidth()
        .background(
          when {
            onClick != null && pressed -> colors.surfaceContainerHighest
            hovered -> colors.surfaceContainerHigh
            else -> Color.Transparent
          }
        )
        .padding(
          horizontal = if (onClick != null) Space.xs else 0.dp,
          vertical = Space.xs
        ),
      verticalArrangement = Arrangement.spacedBy(Space.xs)
    ) {
      val stack = androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.2f
      val heading: @Composable (Modifier) -> Unit = { layout ->
        Row(
          verticalAlignment = Alignment.CenterVertically,
          modifier = layout
        ) {
          if (leading != null) {
            leading()
            Spacer(Modifier.width(Space.s))
          } else {
            Box(
              Modifier
                .size(8.dp)
                .clip(GroupShapes.smallCorner)
                .background(color)
            )
            Spacer(Modifier.width(Space.s))
          }
          Text(
            name,
            style = MaterialTheme.typography.bodyMedium,
            color = colors.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false)
          )
        }
      }
      val amount: @Composable () -> Unit = {
        Spacer(Modifier.width(Space.s))
        // A credits-only row (Qoder) has no token figure to show, and printing `0`
        // there states a falsehood.  The unit is named in the text itself, never by
        // a symbol borrowed from currency.
        Text(
          if (credits != null && credits > 0.0 && tokens == 0L) {
            formatCredits(credits)
          } else {
            formatTokensShort(tokens)
          },
          style = MaterialTheme.typography.bodyMedium,
          fontWeight = FontWeight.SemiBold,
          color = colors.onSurface
        )
        if (showCost && !(credits != null && credits > 0.0 && tokens == 0L)) {
          Spacer(Modifier.width(Space.s))
          Text(
            costUsd?.let { cost.format(it, compact = true) } ?: "—",
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant
          )
        }
        if (trailingAccessory != null) {
          Spacer(Modifier.width(Space.xs))
          trailingAccessory()
        } else if (onClick != null) {
          Spacer(Modifier.width(Space.xxs))
          DisclosureChevron()
        }
      }
      if (stack) {
        heading(Modifier.fillMaxWidth())
        androidx.compose.foundation.layout.FlowRow { amount() }
      } else {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
          heading(Modifier.weight(1f))
          amount()
        }
      }
      ShareProgressBar(fraction = fraction, color = color)
    }
  }

  Box(
    if (onClick != null) {
      Modifier
        .fillMaxWidth()
        .heightIn(min = TouchMin)
        .clip(GroupShapes.controlCorner)
        .actionable(
          interaction = interaction,
          onClick = onClick,
          role = Role.Button,
          focusShape = GroupShapes.controlCorner
        )
    } else {
      Modifier.fillMaxWidth()
    },
    contentAlignment = Alignment.CenterStart
  ) { body() }
}

@Composable
fun ShareProgressBar(
  fraction: Float,
  color: Color,
  modifier: Modifier = Modifier,
  height: Dp = 4.dp
) {
  val colors = MaterialTheme.colorScheme
  val track = colors.onSurfaceVariant.copy(alpha = 0.18f)
  val animated = animateGrowFraction(fraction)
  Canvas(
    modifier
      .fillMaxWidth()
      .height(height)
  ) {
    val h = size.height
    val r = CornerRadius(2.dp.toPx(), 2.dp.toPx())
    drawRoundRect(color = track, cornerRadius = r)
    if (animated > 0f) {
      drawRoundRect(
        color = color,
        size = Size((size.width * animated).coerceAtLeast(h), h),
        cornerRadius = r
      )
    }
  }
}

@Composable
fun SegmentedTokenBar(
  segments: List<Pair<String, Long>>,
  modifier: Modifier = Modifier,
  height: Dp = 10.dp
) {
  val colors = MaterialTheme.colorScheme
  val total = segments.sumOf { it.second }.coerceAtLeast(1L)
  val palette = chartPalette
  // Same rule as the donut: the set identifies the reveal, the counts do not.
  val resetKey = segments.joinToString("|") { it.first }
  val grow = animateGrowProgress(resetKey = resetKey)
  Column(
    modifier = modifier.fillMaxWidth(),
    verticalArrangement = Arrangement.spacedBy(Space.s)
  ) {
    Canvas(Modifier.fillMaxWidth().height(height)) {
      val r = CornerRadius(2.dp.toPx(), 2.dp.toPx())
      val gap = if (segments.count { it.second > 0L } > 1) 2f else 0f
      var x = 0f
      segments.forEachIndexed { index, (_, value) ->
        val fraction = value.toFloat() / total.toFloat()
        val w: Float = (size.width * fraction * grow) - gap
        if (w > 0f) {
          drawRoundRect(
            color = palette[index % palette.size],
            topLeft = Offset(x, 0f),
            size = Size(w, size.height),
            cornerRadius = r
          )
        }
        x += size.width * fraction * grow
      }
    }
    Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
      segments.forEachIndexed { index, (name, value) ->
        if (value <= 0L) return@forEachIndexed
        Row(
          Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically
        ) {
          Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
              Modifier
                .size(8.dp)
                .clip(GroupShapes.smallCorner)
                .background(palette[index % palette.size])
            )
            Spacer(Modifier.width(Space.s))
            Text(
              name,
              style = MaterialTheme.typography.bodySmall,
              color = colors.onSurfaceVariant
            )
          }
          Text(
            formatTokensShort(value),
            style = MaterialTheme.typography.bodySmall,
            fontWeight = FontWeight.SemiBold,
            color = colors.onSurface
          )
        }
      }
    }
  }
}
