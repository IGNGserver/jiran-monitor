package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.theme.LocalFloatingNavigationInset
import com.igng.tokenmonitor.android.ui.theme.DevicesPage

/** Both the full destination and the companion pane receive the same ordered snapshot. */
@Composable
internal fun MiuixDevices(page: DevicesPage) {
  val rows = remember(page.devices) { keyedDevices(page.devices) }
  val scheme = MaterialTheme.colorScheme
  val cost = rememberCostFormatter()
  LazyColumn(
    Modifier.fillMaxSize(),
    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 36.dp + LocalFloatingNavigationInset.current)
  ) {
    item("heading") {
      Column(Modifier.padding(start = 8.dp, bottom = 18.dp)) {
        Text("设备", Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineLarge)
        val summary = when {
          rows.isNotEmpty() -> "${page.online.size} 在线 · ${rows.size} 台合计"
          page.isLoading -> "正在加载设备…"
          else -> "暂无上报设备"
        }
        Text(summary, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
      }
    }
    when {
      rows.isEmpty() && page.isLoading -> item("loading") { DevicesSkeleton() }
      rows.isEmpty() -> item("empty") {
        EmptyState(title = "无设备", text = "还没有设备上报到 Hub。", icon = Symbols.PhoneLaptop)
      }
      page.online.size >= 2 -> item("comparison") { TodayComparison(page.online) }
    }
    itemsIndexed(rows, key = { _, row -> row.key }) { index, row ->
      val device = row.device
      val id = device.deviceId?.trim()?.takeIf { it.isNotEmpty() }
      val platform = devicePlatformLabel(device.platform, device.osName, device.osVersion)
      val status = deviceConnectionLabel(device.stale, device.clientStatus)
      val runtime = agentRuntimeLabel(device.agentRuntime)
      val today = device.periods.today
      DataRow(
        primary = device.hostname?.takeIf { it.isNotBlank() } ?: id ?: "未命名设备",
        secondary = listOf(status, platform, runtime).filter { it.isNotBlank() }.joinToString(" · "),
        tertiary = "上次上报 " + formatRelativeTime(device.receivedAt),
        leading = {
          Box(Modifier.size(36.dp).background(scheme.surfaceContainerHighest, CircleShape),
            contentAlignment = Alignment.Center) {
            PlatformOsIcon(device.platform ?: device.osName, size = 20.dp)
            StatusDot(active = deviceCountsAsOnline(device.stale, device.clientStatus),
              modifier = Modifier.align(Alignment.BottomEnd), size = 10.dp)
          }
        },
        trailingPrimary = formatTokensShort(today.totalTokens),
        trailingSecondary = cost.format(today.costUsd, compact = true),
        selected = id != null && id == page.selectedDevice,
        disclosure = id != null,
        onClick = id?.let { { page.openDevice(it) } },
        dividerAbove = index > 0,
        groupPosition = listGroupPosition(index, rows.size)
      )
    }
  }
}

@Composable
private fun TodayComparison(online: List<DeviceDto>) {
  val shares = remember(online) { devicesToShares(online, limit = 10) }
  val peak = shares.maxOf { it.tokens }.coerceAtLeast(1L)
  val scheme = MaterialTheme.colorScheme
  val cost = rememberCostFormatter()
  AppCard(Modifier.padding(bottom = 16.dp)) {
    Text("今日对比", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
    Text(if (online.size > shares.size) "在线设备 · 按 Token 用量列出前 10 台" else "在线设备 · 按 Token 用量",
      style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
    shares.forEach { share ->
      val fraction = (share.tokens.toDouble() / peak).toFloat().coerceIn(0f, 1f)
      val figures = formatTokensShort(share.tokens) + "  ·  " + cost.format(share.costUsd, compact = true)
      Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { }.padding(top = 14.dp)) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
          if (maxWidth < 280.dp || LocalDensity.current.fontScale > 1.2f) {
            Column {
              Text(share.name, style = MaterialTheme.typography.bodyMedium)
              Text(figures, style = MaterialTheme.typography.labelLarge)
            }
          } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
              Text(share.name, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
              Text(figures, Modifier.widthIn(max = this@BoxWithConstraints.maxWidth * .55f),
                style = MaterialTheme.typography.labelLarge)
            }
          }
        }
        Spacer(Modifier.height(6.dp))
        Meter(fraction)
      }
    }
  }
}
