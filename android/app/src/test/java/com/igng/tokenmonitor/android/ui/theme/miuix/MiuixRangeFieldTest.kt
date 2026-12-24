package com.igng.tokenmonitor.android.ui.theme.miuix

import java.time.LocalDateTime
import org.junit.Assert.assertEquals
import org.junit.Test

class MiuixRangeFieldTest {
  @Test fun changingMonthOrYearClampsOnlyTheInvalidDay() {
    val lastJanuary = LocalDateTime.of(2024, 1, 31, 23, 0)
    val leap = MiuixRangeField.Month.update(lastJanuary, 2)
    assertEquals(LocalDateTime.of(2024, 2, 29, 23, 0), leap)
    assertEquals(1..29, MiuixRangeField.Day.range(leap))
    val ordinary = MiuixRangeField.Year.update(leap, 2025)
    assertEquals(LocalDateTime.of(2025, 2, 28, 23, 0), ordinary)
    assertEquals(1..28, MiuixRangeField.Day.range(ordinary))
    assertEquals(ordinary, MiuixRangeField.Day.update(ordinary, 31))
    assertEquals(30, MiuixRangeField.Month.update(lastJanuary, 4).dayOfMonth)
  }

  @Test fun hourBoundsNeverRollOverTheReportingDate() {
    val date = LocalDateTime.of(2026, 3, 8, 2, 0)
    assertEquals(date.withHour(0), MiuixRangeField.Hour.update(date, -1))
    assertEquals(date.withHour(23), MiuixRangeField.Hour.update(date, 24))
    assertEquals(listOf(2026, 3, 8, 2), MiuixRangeField.entries.map { it.read(date) })
    for (field in MiuixRangeField.entries) assertEquals(date, field.update(date, field.read(date)))
  }
}
