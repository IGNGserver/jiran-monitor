package com.igng.tokenmonitor.android.ui.mochi

import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import org.junit.Assert.*
import org.junit.Test

class TrendSeriesTest {
  @Test fun leapDayIsAGapAndMeasuredZeroIsKept() {
    val end = HistoryDayDto("2024-03-01")
    val start = HistoryDayDto("2024-02-28", 8.0)
    val points = timeline(listOf(end, HistoryDayDto("invalid"), start), 7)
    assertEquals(listOf(start, null, end), points.map { it.report })
    assertEquals("2024-02-29", points[1].date)
  }

  @Test fun sparseReportsUseCalendarWindowsAndLatestRevision() {
    val reports = listOf(HistoryDayDto("2020-01-01"), HistoryDayDto("2026-01-05"),
      HistoryDayDto("2026-01-05", 2.0))
    val points = timeline(reports, 7)
    assertEquals("2025-12-30", points.first().date)
    assertEquals(2.0, points.last().report!!.tokens, 0.0)
    assertTrue(timeline(emptyList(), 7).isEmpty())
  }

  @Test fun monthsCrossTheYearWithoutInventingTotals() {
    val points = monthlyTimeline(listOf(HistoryDayDto("2025-12"), HistoryDayDto("2026-02")))
    assertEquals(listOf("2025-12", "2026-01", "2026-02"), points.map { it.date })
    assertNull(points[1].report)
  }
}
