package com.igng.tokenmonitor.android.ui.mochi

import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.*
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import java.time.LocalDate
import java.time.YearMonth
import org.junit.Assert.*
import org.junit.Test

class ReadingDataTest {
  private val staged = ManagementCapabilities.Ready(HubAuthorizationDto(
    capabilities = HubCapabilitiesDto(deviceDetail = true, sessionList = true, sessionQuery = true)
  ))

  @Test fun restoredDeviceWaitsForInventoryAndCapabilityAndNeverBorrowsAnotherDetail() {
    val a = DeviceDto(deviceId = "A", periods = PeriodsDto(today = PeriodDto(totalTokens = 10)))
    val b = DeviceDto(deviceId = "B", periods = PeriodsDto(today = PeriodDto(totalTokens = 90)))
    val cold = HubUiState(deviceFilter = "A", devices = listOf(a, b),
      stats = StatsDto(periods = PeriodsDto(today = PeriodDto(totalTokens = 100))))
    assertNull(ScopePeriod.detailToLoad(cold))
    val ready = cold.copy(management = staged)
    assertNull(ScopePeriod.detailToLoad(ready.copy(devices = emptyList())))
    assertEquals("A", ScopePeriod.detailToLoad(ready))
    assertNull(ScopePeriod.resolve(ready))
    val loaded = ready.copy(deviceDetails = mapOf("A" to a))
    assertEquals(10L, ScopePeriod.resolve(loaded)?.totalTokens)
    assertNull(ScopePeriod.resolve(loaded.copy(deviceFilter = "B")))
    val range = loaded.copy(analyticsPeriod = AnalyticsPeriodKind.Custom,
      customRange = CustomRangeSelection("2026-11-02", "2026-11-02", 0, 23, "全天"),
      customRangeResult = UsageRangeDto(totalTokens = 100))
    assertEquals(100L, ScopePeriod.resolve(range)?.totalTokens)
    for (period in AnalyticsPeriodKind.entries.filter { it.needsRange }) {
      assertNull(ScopePeriod.deviceId(range.copy(analyticsPeriod = period)))
      assertNull(ScopePeriod.detailToLoad(range.copy(analyticsPeriod = period)))
    }
    assertEquals("A", ScopePeriod.deviceId(range.copy(analyticsPeriod = AnalyticsPeriodKind.Today)))
  }

  @Test fun authoritativeInventoryWinsOverLateDetailAndRemovedDevicesAreNotActionable() {
    val old = DeviceDto(deviceId = "A", hostname = "Old",
      periods = PeriodsDto(today = PeriodDto(totalTokens = 10)))
    val renamed = DeviceDto(deviceId = "A", hostname = "New", stale = true)
    val state = HubUiState(devices = listOf(renamed), deviceDetails = mapOf("A" to old))
    assertEquals("New", state.visibleDevice("A")?.hostname)
    assertTrue(state.visibleDevice("A")!!.stale)
    assertEquals(10L, state.visibleDevice("A")?.periods?.today?.totalTokens)
    assertNull(state.copy(devices = emptyList()).visibleDevice("A"))
  }

  @Test fun widgetAndOverviewOnlyConsumeFleetHistoryFromTheSameCalendar() {
    val preview = HistoryDto(daily = listOf(HistoryDayDto("2026-12-01", 100.0)))
    val history = HistoryDto(daily = listOf(HistoryDayDto("2026-12-01", 10.0)))
    val scoped = HubUiState(fleetTimeZone = "UTC", stats = StatsDto(historyPreview = preview),
      historyIdentity = "A", history = history, historyZoneId = "UTC")
    assertSame(preview, scoped.fleetHistory())
    assertNull(scoped.copy(stats = StatsDto()).fleetHistory())
    assertSame(preview, scoped.copy(historyIdentity = "", historyZoneId = "Asia/Shanghai").fleetHistory())
    assertSame(history, scoped.copy(historyIdentity = "").fleetHistory())
  }

  @Test fun percentageAndResetUseOneMeterAndAccountIdentitySurvivesReordering() {
    val weekly = LimitWindowDto(kind = "weekly", usedPercent = 98.0, resetsAt = "2026-12-06T00:00:00Z")
    val hourly = LimitWindowDto(kind = "session", usedPercent = 20.0, resetsAt = "2026-12-02T01:00:00Z")
    val a = LimitProviderDto(provider = "p", accountLabel = "Work", accountKey = "a",
      windows = listOf(hourly, weekly, weekly.copy(showMeter = false, usedPercent = 100.0)))
    assertEquals(weekly, limitingWindow(a))
    assertNull(limitingWindow(a.copy(windows = listOf(weekly.copy(resetsAt = null), hourly)))?.resetsAt)
    assertEquals(quotaIdentity(a), quotaIdentity(a.copy(stale = true, accountLabel = "Renamed")))
    assertNotEquals(quotaIdentity(a), quotaIdentity(a.copy(accountKey = "b")))
    assertEquals(2, keyedQuotas(listOf(a, a)).map { it.first }.distinct().size)
    assertNotEquals(quotaIdentity(a), quotaIdentity(a.copy(reporting = QuotaReportingDto("src", "Work"))))
  }

  @Test fun coverageEndsTodayWithMissingReportsAndMeasuredZerosKeptDistinct() {
    val today = LocalDate.of(2026, 12, 31)
    val reports = (1L..30L).map { HistoryDayDto(today.minusDays(it).toString(), 0.0) }
    val points = timeline(reports, 90, today)
    assertEquals(31, points.size)
    assertNull(points.last().report)
    assertEquals(0.0, points.first().report!!.tokens, 0.0)
    assertEquals(7, timeline(reports, 7, today).size)
    assertTrue(timeline(reports, 7, today.minusYears(1)).isEmpty())
    val months = monthlyTimeline(listOf(HistoryDayDto("2026-11")), YearMonth.from(today))
    assertEquals("2026-12", months.last().date)
    assertNull(months.last().report)
  }

  @Test fun sessionCountsRequireCompleteMatchingEvidence() {
    val s = HubUiState(management = staged)
    assertNull(s.sessionCoverage().countLabel(0))
    val loaded = s.copy(sessionsLoaded = true)
    assertEquals("0", loaded.sessionCoverage().countLabel(0))
    assertNull(loaded.copy(sessionsPeriod = "month").sessionCoverage().countLabel(0))
    assertNull(loaded.copy(sessionsError = "offline").sessionCoverage().countLabel(0))
    val partial = loaded.copy(sessionsTotal = 100, sessionsShown = 80).sessionCoverage()
    assertEquals("未完整载入", partial.countLabel(0))
    assertEquals("至少 2", partial.countLabel(2))
    assertEquals(SessionCoverage.Partial, loaded.copy(stats = StatsDto(sessionDetailsOmitted = true)).sessionCoverage())
  }

  @Test fun compactQuotaResetLabelCondensesEnglishProseAndPreservesShortChinese() {
    assertNull(compactQuotaResetLabel(null))
    assertNull(compactQuotaResetLabel("   "))
    assertEquals(
      "2 天 8 小时后重置",
      compactQuotaResetLabel("You have hit your weekly limit, it refreshes in 2 days, 8 hours. On a supported paid plan, you can use AI credits.")
    )
    assertEquals(
      "3 小时 13 分后重置",
      compactQuotaResetLabel("You have used some of your 5-hour limit, it will fully refresh in 3 hours, 13 minutes.")
    )
    assertEquals(
      "5 天后重置",
      compactQuotaResetLabel("It refreshes in 5 days.")
    )
    assertEquals(
      "12-30 14:11 重置",
      compactQuotaResetLabel("12-30 14:11 重置")
    )
    assertEquals(
      "更新 12-30 14:11",
      compactQuotaResetLabel("更新 12-30 14:11")
    )
  }

  @Test fun shortDeviceAxisLabelStripsLocalSuffixAndTrailingSeparators() {
    assertEquals("nas", shortDeviceAxisLabel("nas"))
    assertEquals("iMac", shortDeviceAxisLabel("iMac.local"))
    assertEquals("macos26…", shortDeviceAxisLabel("macos26-dev"))
    assertEquals("ubuntu…", shortDeviceAxisLabel("ubuntu_dev_box"))
    assertEquals("win11", shortDeviceAxisLabel("win11.LOCAL"))
  }
}
