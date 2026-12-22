package com.igng.tokenmonitor.android.ui.theme.coui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CouiTrendScaleTest {
  @Test fun missingValuesNeverBecomeZeroOrAnInvalidHeight() {
    val missing = listOf(Double.NaN, Double.NEGATIVE_INFINITY, Double.POSITIVE_INFINITY, -1.0)
    assertNull(CouiTrendScale(emptyList()).peak)
    assertNull(CouiTrendScale(missing).peak)
    val entries = CouiTrendScale(missing + listOf(0.0, 3.0, 12.0))
    assertEquals(listOf(null, null, null, null, 0f, .25f, 1f), entries.fractions)
    assertEquals(12.0, entries.peak!!, 0.0)
    assertEquals(listOf(0f, 0f), CouiTrendScale(listOf(0.0, 0.0)).fractions)
    assertEquals(listOf(1f), CouiTrendScale(listOf(Double.MAX_VALUE)).fractions)
    assertEquals(listOf(.5f, 1f), CouiTrendScale(listOf(.01, .02)).fractions)
  }

  @Test fun costAdjustmentsKeepTheirSignAndZeroBaseline() {
    val costs = CouiTrendScale(listOf(-2.0, 0.0, 6.0), signed = true)
    assertEquals(.25f, costs.zero, 0f)
    assertEquals(listOf(0f, .25f, 1f), costs.fractions)
    assertFalse(CouiTrendScale(listOf(-2.0, 0.0), signed = true).allZero)
    assertTrue(CouiTrendScale(listOf(Double.NaN, 0.0)).allZero)
    assertFalse(CouiTrendScale(listOf(Double.NaN)).allZero)
    val wide = CouiTrendScale(listOf(-Double.MAX_VALUE, 0.0, Double.MAX_VALUE), signed = true)
    assertEquals(listOf(0f, .5f, 1f), wide.fractions)
  }

  @Test fun neverDrawALineAcrossMissingOrInvalidDays() {
    val series = CouiTrendScale(listOf(2.0, 0.0, 6.0, Double.NaN, 8.0, 9.0, 1.0))
    val days = listOf(2L, 3L, 5L, 6L, 7L, null, 9L)
    assertTrue(series.connectsPrevious(1, days))
    for (i in listOf(0, 2, 3, 4, 5, 6)) assertFalse(series.connectsPrevious(i, days))
  }

  @Test fun rollingWindowFollowsLatestOrThePinnedDate() {
    val old = listOf("2026-11-29", "2026-11-30", "2026-12-01")
    val next = old.drop(1) + "2026-12-02"
    assertEquals(-1, selectedDay(emptyList(), null))
    assertEquals(2, selectedDay(next, null))
    assertEquals(0, selectedDay(next, old[1]))
    assertEquals(2, selectedDay(next, old[0]))
    assertEquals(0, selectedDay(next.take(1), old[1]))
  }

  @Test fun cursorCentersAndProgressMatchOnNarrowAndWideCharts() {
    for (count in listOf(1, 7, 30, 366)) {
      for (width in listOf(1, 144, 256, 320, 600, 1200)) {
        for (i in 0 until count) {
          val center = width * (i + .5f) / count
          assertEquals(i, dayFromPosition(center, width, count))
          assertEquals(i, dayFromProgress(i.toFloat(), count))
        }
        assertEquals(0, dayFromPosition(-20f, width, count))
        assertEquals(count - 1, dayFromPosition(width.toFloat(), width, count))
      }
    }
    assertNull(dayFromPosition(1f, 0, 7))
    assertNull(dayFromPosition(Float.NaN, 320, 7))
    assertNull(dayFromProgress(Float.POSITIVE_INFINITY, 7))
    assertNull(dayFromProgress(1f, 0))
    assertEquals(2, dayFromProgress(1.7f, 4))
    assertTrue(dayFromProgress(7f, 4) == 3)
  }
}
