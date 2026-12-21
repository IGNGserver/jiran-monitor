package com.igng.tokenmonitor.android.ui.theme.m3e

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.theme.DevicesPage
import com.igng.tokenmonitor.android.ui.theme.Space

/** Put today's comparison on the device it describes. The host owns order and navigation. */
@Composable
internal fun DeviceUsage(page: DevicesPage) {
  val rows = remember(page.devices) { keyedDevices(page.devices) }
  val peak = remember(page.online) { comparisonPeak(page.online) }
  val cost = rememberCostFormatter()
  LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = Space.xxxl)) {
    item(key = "devices-heading") {
      PageHeading(
        title = "设备",
        subtitle = when {
          rows.isEmpty() && page.isLoading -> null
          rows.isEmpty() -> "暂无上报设备"
          else -> "${page.online.size} 在线 · 共 ${rows.size} 台 · 今日 Token" + if (peak != null) " 对比" else ""
        }
      )
    }
    if (rows.isEmpty()) {
      item(key = "devices-empty") {
        if (page.isLoading) DevicesSkeleton()
        else EmptyState(title = "无设备", text = "还没有设备上报到 Hub。", icon = Symbols.PhoneLaptop)
      }
    }
    itemsIndexed(rows, key = { _, item -> item.key }) { index, item ->
      val device = item.device
      val reading = remember(device, cost, peak) { DeviceReading(device, cost, peak) }
      val id = reading.id
      val selected = id != null && id == page.selectedDevice
      ReadingRow(
        primary = reading.name,
        modifier = Modifier.padding(horizontal = Space.l),
        secondary = reading.status,
        tertiary = "上次上报 ${formatRelativeTime(device.receivedAt)}",
        leading = {
          Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.xs)) {
            StatusDot(active = reading.online, size = 8.dp)
            PlatformOsIcon(platform = device.platform ?: device.osName, size = 16.dp)
          }
        },
        trailing = null,
        trailingPrimary = reading.tokens,
        trailingSecondary = reading.amount,
        disclosure = id != null,
        onClick = if (id == null) null else ({ page.openDevice(id) }),
        onLongClick = null,
        selected = selected,
        contentPadding = Space.l,
        dividerAbove = index > 0,
        groupPosition = listGroupPosition(index, rows.size),
        footer = if (reading.fraction != null) {
          {
            val share = animateGrowFraction(reading.fraction)
            val colors = MaterialTheme.colorScheme
            // The row already announces the usage. Avoid a second announcement as task progress.
            LinearProgressIndicator(
              progress = { share },
              modifier = Modifier.fillMaxWidth().clearAndSetSemantics { },
              color = if (selected) colors.onSecondaryContainer else colors.primary,
              trackColor = colors.outlineVariant,
              drawStopIndicator = {}
            )
          }
        } else null
      )
    }
  }
}
