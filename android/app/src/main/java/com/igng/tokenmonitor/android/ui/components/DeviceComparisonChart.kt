package com.igng.tokenmonitor.android.ui.components

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.ui.theme.chartPalette
import com.igng.tokenmonitor.android.ui.theme.Space

data class DeviceShare(
  val id: String,
  val name: String,
  val tokens: Long,
  val costUsd: Double,
  val stale: Boolean
)

fun devicesToShares(devices: List<DeviceDto>, limit: Int = 8): List<DeviceShare> {
  return devices
    .sortedWith(compareByDescending<DeviceDto> { it.periods.today.totalTokens }.thenBy { it.stale })
    .take(limit)
    .map {
      DeviceShare(
        id = it.deviceId.orEmpty(),
        name = it.hostname?.takeIf { n -> n.isNotBlank() } ?: it.deviceId.orEmpty().ifBlank { "设备" },
        tokens = it.periods.today.totalTokens,
        costUsd = it.periods.today.costUsd,
        stale = it.stale
      )
    }
}

@Composable
fun DeviceComparisonChart(
  devices: List<DeviceDto>,
  modifier: Modifier = Modifier,
  limit: Int = 8,
  showCost: Boolean = true
) {
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  val costFormatter = rememberCostFormatter()
  val shares = devicesToShares(devices, limit)
  if (shares.isEmpty()) return
  val maxTokens = shares.maxOf { it.tokens }.coerceAtLeast(1L)
  val leaderColor = coui?.primary ?: colors.primary
  val followerColor = when {
    coui != null && coui.isDark -> androidx.compose.ui.graphics.Color(0xFF6EB8E1)
    coui != null -> androidx.compose.ui.graphics.Color(0xFF76C8F4)
    else -> chartPalette[0].copy(alpha = 0.55f)
  }
  val staleColor = colors.outlineVariant
  val barTrack = when {
    coui != null && coui.isDark -> androidx.compose.ui.graphics.Color(0x1FFFFFFF)
    coui != null -> androidx.compose.ui.graphics.Color(0xFFF0F1F2)
    else -> colors.onSurfaceVariant.copy(alpha = 0.18f)
  }

  Column(
    modifier = modifier.fillMaxWidth(),
    verticalArrangement = Arrangement.spacedBy(Space.m)
  ) {
    shares.forEachIndexed { index, share ->
      val targetFraction = (share.tokens.toFloat() / maxTokens.toFloat()).coerceIn(0.02f, 1f)
      val fraction = animateGrowFraction(targetFraction)
      val isLeader = index == 0 && !share.stale
      val barColor = when {
        share.stale -> staleColor
        coui != null -> coui.chartColors[index % coui.chartColors.size]
        isLeader -> leaderColor
        else -> followerColor
      }
      Column(
        Modifier
          .fillMaxWidth()
          .semantics {
            contentDescription =
              "${share.name}，今日 ${formatTokensShort(share.tokens)} token" +
                if (share.stale) "，已离线" else ""
          }
      ) {
        Row(
          Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically
        ) {
          Row(
            modifier = Modifier.weight(1f),
            verticalAlignment = Alignment.CenterVertically
          ) {
            StatusDot(active = !share.stale, size = 6.dp)
            Spacer(Modifier.width(Space.s))
            Text(
              share.name,
              style = if (isLeader) MaterialTheme.typography.bodyLarge else MaterialTheme.typography.bodyMedium,
              fontWeight = if (isLeader) FontWeight.SemiBold else FontWeight.Normal,
              color = if (share.stale) colors.onSurfaceVariant else colors.onSurface,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis,
              modifier = Modifier.weight(1f, fill = false)
            )
          }
          Spacer(Modifier.width(Space.s))
          Text(
            formatTokensShort(share.tokens),
            style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
            fontWeight = FontWeight.SemiBold,
            color = if (coui != null && !share.stale) coui.labelPrimary else colors.onSurfaceVariant
          )
          if (showCost) {
            Spacer(Modifier.width(Space.s))
            Text(
              costFormatter.format(share.costUsd, compact = true),
              style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
              color = colors.onSurfaceVariant
            )
          }
        }
        Spacer(Modifier.height(if (coui != null) 6.dp else Space.xs))
        // Inline track so the comparison bar is directly under its label.
        androidx.compose.foundation.Canvas(
          Modifier
            .fillMaxWidth()
            .height(if (coui != null) 6.dp else 4.dp)
        ) {
          val h = size.height
          val r = if (coui != null) {
            androidx.compose.ui.geometry.CornerRadius(h / 2f, h / 2f)
          } else {
            androidx.compose.ui.geometry.CornerRadius(2.dp.toPx(), 2.dp.toPx())
          }
          drawRoundRect(color = barTrack, cornerRadius = r)
          val fillW = (size.width * fraction).coerceAtLeast(h)
          if (coui != null && !share.stale) {
            val end = androidx.compose.ui.graphics.lerp(
              barColor,
              if (coui.isDark) androidx.compose.ui.graphics.Color(0xFFB5ECFF) else androidx.compose.ui.graphics.Color.White,
              if (coui.isDark) 0.24f else 0.30f
            )
            drawRoundRect(
              brush = androidx.compose.ui.graphics.Brush.horizontalGradient(listOf(barColor, end), 0f, fillW),
              size = androidx.compose.ui.geometry.Size(fillW, h),
              cornerRadius = r
            )
          } else {
            drawRoundRect(
              color = barColor,
              size = androidx.compose.ui.geometry.Size(fillW, h),
              cornerRadius = r
            )
          }
        }
      }
    }
  }
}

@Composable
fun MiniDeviceBars(
  devices: List<DeviceDto>,
  modifier: Modifier = Modifier,
  limit: Int = 5
) {
  DeviceComparisonChart(devices = devices, modifier = modifier, limit = limit, showCost = false)
}
