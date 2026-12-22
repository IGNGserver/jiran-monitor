package com.igng.tokenmonitor.android.ui.theme.m3e

import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.ui.components.CostFormatter
import com.igng.tokenmonitor.android.ui.components.agentRuntimeLabel
import com.igng.tokenmonitor.android.ui.components.deviceConnectionLabel
import com.igng.tokenmonitor.android.ui.components.deviceCountsAsOnline
import com.igng.tokenmonitor.android.ui.components.devicePlatformLabel
import com.igng.tokenmonitor.android.ui.components.formatTokensShort

/** Only compare active devices, against the busiest device today. A zero should leave the track empty. */
internal fun comparisonPeak(online: List<DeviceDto>): Long? =
  if (online.size < 2) null else online.maxOf { it.periods.today.totalTokens }.takeIf { it > 0 }

internal class DeviceReading(device: DeviceDto, cost: CostFormatter, peak: Long?) {
  val id = device.deviceId?.trim()?.takeIf { it.isNotEmpty() }
  val name = device.hostname?.takeIf { it.isNotBlank() } ?: id ?: "设备"
  val online = deviceCountsAsOnline(device.stale, device.clientStatus)
  val status = listOf(
    devicePlatformLabel(device.platform, device.osName, device.osVersion),
    deviceConnectionLabel(device.stale, device.clientStatus),
    agentRuntimeLabel(device.agentRuntime)
  ).filter { it.isNotBlank() }.joinToString(" · ")
  val tokens = formatTokensShort(device.periods.today.totalTokens)
  val amount = cost.format(device.periods.today.costUsd, compact = true)
  val fraction = if (online && peak != null) {
    (device.periods.today.totalTokens.toDouble() / peak).toFloat().coerceIn(0f, 1f)
  } else null
}
