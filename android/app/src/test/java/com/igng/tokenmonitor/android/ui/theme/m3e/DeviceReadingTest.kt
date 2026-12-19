package com.igng.tokenmonitor.android.ui.theme.m3e

import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.data.model.PeriodsDto
import com.igng.tokenmonitor.android.ui.components.CostFormatter
import com.igng.tokenmonitor.android.ui.components.deviceCountsAsOnline
import com.igng.tokenmonitor.android.ui.components.fleetSorted
import com.igng.tokenmonitor.android.ui.components.keyedDevices
import org.junit.Assert.*
import org.junit.Test

class DeviceReadingTest {
  private val usd = CostFormatter("USD", 1.0)
  private fun device(id: String?, name: String, n: Int) = DeviceDto(
    deviceId = id, hostname = name, platform = "linux",
    periods = PeriodsDto(today = PeriodDto(totalTokens = 1_245_000L * n, costUsd = 6.41 * n))
  )

  @Test fun onlyOnlineDevicesSetTheScaleAndZeroStaysZero() {
    val fleet = fleetSorted(listOf(
      device("s", "Studio", 1), device("n", "Notebook", 2), device("idle", "Idle", 0),
      device("a", "Archive", 3).copy(stale = true),
      device("b", "Waiting", 4).copy(clientStatus = mapOf("codex" to "waiting"))
    ))
    val peak = comparisonPeak(fleet.filter { deviceCountsAsOnline(it.stale, it.clientStatus) })
    assertEquals(2_490_000L, peak)
    val rows = fleet.map { DeviceReading(it, usd, peak) }
    assertEquals(listOf("Waiting", "Notebook", "Studio", "Idle", "Archive"), rows.map { it.name })
    assertEquals(listOf(null, 1f, .5f, 0f, null), rows.map { it.fraction })
    assertEquals("Linux · 等待活动", rows.first().status)
    assertEquals("Linux · 离线", rows.last().status)
    assertEquals("3.7M", rows.last().tokens)
    assertNull(comparisonPeak(fleet.takeLast(1)))
    assertNull(comparisonPeak(listOf(device("1", "", 0), device("2", "", 0))))
  }

  @Test fun currencyChangesLeaveTheDeviceAndItsReadingIntact() {
    val source = device(" lab/a ", " ", 3)
    val pending = DeviceReading(source, CostFormatter("CNY", null), null)
    val converted = DeviceReading(source, CostFormatter("CNY", 7.1), null)
    assertEquals("lab/a", pending.name)
    assertEquals("lab/a", converted.id)
    assertEquals("US$19.230", pending.amount)
    assertEquals("¥136.53", converted.amount)
    assertEquals(pending.tokens, converted.tokens)
    assertNull(converted.fraction)
  }

  @Test fun missingAndRepeatedIdsKeepSeparateRowsWithoutInventingRoutes() {
    val source = listOf(null, "  ", "a", "a").map { device(it, "Studio", 1) }
    val rows = keyedDevices(source)
    assertEquals(source.size, rows.map { it.key }.distinct().size)
    assertEquals(listOf(null, null, "a", "a"), rows.map { DeviceReading(it.device, usd, null).id })
  }
}
