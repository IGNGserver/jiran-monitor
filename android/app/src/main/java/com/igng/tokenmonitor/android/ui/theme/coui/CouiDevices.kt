package com.igng.tokenmonitor.android.ui.theme.coui

import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.DataRow
import com.igng.tokenmonitor.android.ui.components.DevicesSkeleton
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.Meter
import com.igng.tokenmonitor.android.ui.components.PlatformOsIcon
import com.igng.tokenmonitor.android.ui.components.StatusDot
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.agentRuntimeLabel
import com.igng.tokenmonitor.android.ui.components.animateGrowFraction
import com.igng.tokenmonitor.android.ui.components.deviceConnectionLabel
import com.igng.tokenmonitor.android.ui.components.deviceCountsAsOnline
import com.igng.tokenmonitor.android.ui.components.devicePlatformLabel
import com.igng.tokenmonitor.android.ui.components.devicesToShares
import com.igng.tokenmonitor.android.ui.components.formatRelativeTime
import com.igng.tokenmonitor.android.ui.components.formatTokens
import com.igng.tokenmonitor.android.ui.components.formatTokensShort
import com.igng.tokenmonitor.android.ui.components.keyedDevices
import com.igng.tokenmonitor.android.ui.components.listGroupPosition
import com.igng.tokenmonitor.android.ui.components.rememberCostFormatter
import com.igng.tokenmonitor.android.ui.theme.DevicesPage
import com.itos.coui.layout.Group as KitGroup

@Composable
internal fun CouiDevices(page: DevicesPage) {
  val list = rememberLazyListState()
  val devices = remember(page.devices) { keyedDevices(page.devices) }
  val formatter = rememberCostFormatter()
  val colors = checkNotNull(LocalCouiColors.current)
  CouiPageScaffold(title = "设备", scrollState = list) { padding ->
    // Keep one scroll owner for the collapsing bar, including loading and empty states.
    LazyColumn(
      state = list,
      modifier = Modifier.fillMaxSize(),
      contentPadding = rememberCouiContentPadding(padding, bottom = 24.dp),
      overscrollEffect = rememberCouiListOverscroll()
    ) {
      if (devices.isEmpty()) {
        item(key = "empty") {
          if (page.isLoading) DevicesSkeleton()
          else EmptyState("还没有设备上报到 Hub。", title = "无设备", icon = Symbols.PhoneLaptop)
        }
      } else {
        item(key = "summary") {
          Text(
            "${page.online.size} 台在线 · 共 ${devices.size} 台",
            modifier = Modifier.padding(horizontal = 24.dp, vertical = 4.dp),
            style = MaterialTheme.typography.bodyMedium,
            color = colors.labelSecondary
          )
        }
        if (page.online.size >= 2) {
          item(key = "comparison") {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
              KitGroup(title = "今日对比") { OnlineComparison(page) }
            } else {
              DeviceGroupLabel("今日对比")
              AppCard(Modifier.padding(horizontal = 16.dp), contentPadding = 0.dp) { OnlineComparison(page) }
            }
          }
        }
        item(key = "fleet") { DeviceGroupLabel("全部设备") }
        itemsIndexed(devices, key = { _, item -> item.key }) { index, item ->
          val device = item.device
          val id = device.deviceId?.trim().orEmpty()
          val today = device.periods.today
          val summary = listOf(
            devicePlatformLabel(device.platform, device.osName, device.osVersion),
            deviceConnectionLabel(device.stale, device.clientStatus),
            agentRuntimeLabel(device.agentRuntime)
          ).filter { it.isNotBlank() }.joinToString(" · ")
          DataRow(
            modifier = Modifier.padding(horizontal = 16.dp),
            primary = device.hostname?.takeIf { it.isNotBlank() } ?: id.ifBlank { "未命名设备" },
            secondary = summary,
            tertiary = "上次上报 ${formatRelativeTime(device.receivedAt)}",
            leading = {
              Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                StatusDot(active = deviceCountsAsOnline(device.stale, device.clientStatus), size = 7.dp)
                PlatformOsIcon(platform = device.platform ?: device.osName, size = 20.dp)
              }
            },
            trailingPrimary = formatTokensShort(today.totalTokens) + " token",
            trailingSecondary = if (today.costUsd.isFinite()) formatter.format(today.costUsd, compact = true) else "—",
            selected = id.isNotEmpty() && id == page.selectedDevice,
            disclosure = id.isNotEmpty(),
            onClick = if (id.isEmpty()) null else ({ page.openDevice(id) }),
            dividerAbove = index != 0,
            groupPosition = listGroupPosition(index, devices.size)
          )
        }
      }
    }
  }
}

@Composable
private fun DeviceGroupLabel(title: String) {
  Text(
    title, Modifier.padding(start = 32.dp, end = 32.dp, top = 20.dp, bottom = 8.dp).semantics { heading() },
    color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall
  )
}

@Composable
private fun OnlineComparison(page: DevicesPage) {
  val shares = remember(page.online) { devicesToShares(page.online, limit = 10) }
  val maximum = shares.maxOfOrNull { it.tokens } ?: return
  val formatter = rememberCostFormatter()
  val colors = checkNotNull(LocalCouiColors.current)
  var expanded by rememberSaveable { mutableStateOf(false) }
  Column(
    Modifier.fillMaxWidth().padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp)
  ) {
    if (maximum == 0L) {
      Text("在线设备今日用量均为 0", style = MaterialTheme.typography.bodyMedium, color = colors.labelSecondary)
    }
    shares.take(if (expanded) shares.size else 3).forEach { share ->
      key(share.id, share.name) {
        val fraction = if (share.tokens > 0L && maximum > 0L) {
          animateGrowFraction(share.tokens.toFloat() / maximum)
        } else 0f
        Column(
          Modifier.fillMaxWidth().semantics(mergeDescendants = true) {},
          verticalArrangement = Arrangement.spacedBy(5.dp)
        ) {
          FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalArrangement = Arrangement.spacedBy(2.dp)
          ) {
            Text(
              share.name, Modifier.padding(end = 12.dp),
              style = MaterialTheme.typography.titleMedium, color = colors.labelPrimary
            )
            val cost = if (share.costUsd.isFinite()) formatter.format(share.costUsd, compact = true) else "—"
            Text(
              formatTokens(share.tokens, compact = true) + " · " + cost,
              style = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = "tnum", fontWeight = FontWeight.Medium),
              color = colors.labelSecondary
            )
          }
          // The track shows a ratio to the leader. Read the actual usage and currency to TalkBack.
          Meter(fraction, Modifier.clearAndSetSemantics {})
        }
      }
    }
    if (shares.size > 3) {
      ActionButton(
        label = if (expanded) "收起对比" else "查看前 ${shares.size} 台",
        onClick = { expanded = !expanded },
        variant = ActionStyle.Quiet,
        filledWidth = true
      )
    }
  }
}
