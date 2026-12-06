package com.igng.tokenmonitor.android.ui.components

import com.igng.tokenmonitor.android.data.model.HistoryBreakdownDto
import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import com.igng.tokenmonitor.android.data.model.LimitProviderDto
import com.igng.tokenmonitor.android.data.model.LimitWindowDto
import org.junit.Assert.assertEquals
import org.junit.Test

class StackedSeriesAndUrgencyTest {
  @Test
  fun stackedSeriesAggregatesTailIntoOtherWithoutDroppingTokens() {
    val days = listOf(
      HistoryDayDto(
        date = "2026-12-01",
        tokens = 150.0,
        perModel = mapOf(
          "m1" to HistoryBreakdownDto(tokens = 60.0),
          "m2" to HistoryBreakdownDto(tokens = 40.0),
          "m3" to HistoryBreakdownDto(tokens = 30.0),
          "m4" to HistoryBreakdownDto(tokens = 20.0)
        )
      ),
      HistoryDayDto(
        date = "2026-12-02",
        tokens = 50.0,
        perModel = mapOf(
          "m1" to HistoryBreakdownDto(tokens = 20.0),
          "m4" to HistoryBreakdownDto(tokens = 30.0)
        )
      )
    )

    val series = buildStackedDailySeries(days, TrendStackMode.Model, maxKeys = 2)

    assertEquals(listOf("m1", "m4", STACK_OTHER_KEY), series.keys)
    assertEquals(80.0, series.totalsByKey["m1"]!!, 0.001)
    assertEquals(50.0, series.totalsByKey["m4"]!!, 0.001)
    assertEquals(70.0, series.totalsByKey[STACK_OTHER_KEY]!!, 0.001)
    assertEquals(70.0, series.columns[0].segments[STACK_OTHER_KEY]!!, 0.001)
    assertEquals(150.0, series.columns[0].segments.values.sum(), 0.001)
    assertEquals(150.0, series.maxDayTotal, 0.001)
  }

  @Test
  fun urgencySortPlacesBrokenAndCriticalAccountsAheadOfHealthyOnes() {
    val providers = listOf(
      LimitProviderDto(
        provider = "healthy",
        status = "ok",
        windows = listOf(LimitWindowDto(kind = "session", usedPercent = 20.0, showMeter = true))
      ),
      LimitProviderDto(
        provider = "unconfigured",
        status = "notconfigured"
      ),
      LimitProviderDto(
        provider = "warn",
        status = "ok",
        windows = listOf(LimitWindowDto(kind = "session", usedPercent = 65.0, showMeter = true))
      ),
      LimitProviderDto(
        provider = "exhausted",
        status = "ok",
        windows = listOf(LimitWindowDto(kind = "session", usedPercent = 100.0, showMeter = true))
      ),
      LimitProviderDto(
        provider = "expired",
        status = "unauthorized"
      ),
      LimitProviderDto(
        provider = "ratelimited",
        status = "ratelimited"
      ),
      LimitProviderDto(
        provider = "critical",
        status = "ok",
        windows = listOf(LimitWindowDto(kind = "session", usedPercent = 90.0, showMeter = true))
      )
    )

    val ordered = sortLimitProvidersByUrgency(providers).map { it.provider }

    assertEquals(
      listOf("expired", "ratelimited", "exhausted", "critical", "warn", "healthy", "unconfigured"),
      ordered
    )
  }
}
