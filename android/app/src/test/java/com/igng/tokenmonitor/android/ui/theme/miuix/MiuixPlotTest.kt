package com.igng.tokenmonitor.android.ui.theme.miuix

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MiuixPlotTest {
  private val days = listOf("2026-11-30", "2026-12-01", "2026-12-02")
  private val cursor = MiuixCursor(days)

  @Test fun followsLatestUntilPinnedAndTracksCalendarIdentityAcrossRefreshes() {
    assertEquals(2, cursor.index(null))
    val pinned = cursor.tap(null, 1)
    val next = MiuixCursor(days.drop(1) + "2026-12-03")
    assertEquals(0, next.index(pinned))
    assertNull(next.tap(pinned, 0))
    assertEquals(2, next.index(days.first()))
    assertEquals(2, next.index(null))
  }

  @Test fun pointerAndAccessibilityBoundsSelectTheSameDays() {
    listOf(-1f, 0f, 49f, 99f, 100f, 149f, 199f, 200f, 299f, 300f, 401f).forEach { x ->
      val expected = when { x < 100 -> 0; x < 200 -> 1; else -> 2 }
      assertEquals(expected, cursor.point(x, 300))
      assertEquals(days[expected], cursor.dateAt(expected.toFloat()))
    }
    assertEquals(days.first(), cursor.dateAt(-1f))
    assertEquals(days.last(), cursor.dateAt(10f))
    assertEquals(days[1], cursor.dateAt(0.6f))
    assertNull(cursor.dateAt(Float.NaN))
    assertEquals(0, MiuixCursor(days.take(1)).point(99f, 0))
  }

  @Test fun valuesKeepZeroGapsAndSeparateScales() {
    val tokens = MiuixPlot(listOf(0.0, 2e9, 4e9, Double.NaN, -1.0, Double.POSITIVE_INFINITY))
    val cost = MiuixPlot(listOf(0.01, 0.04, 0.03))
    assertEquals(0f, tokens.fraction(0))
    assertEquals(.5f, tokens.fraction(1))
    assertEquals(1f, tokens.fraction(2))
    for (index in 3..5) assertNull(tokens.fraction(index))
    assertEquals(.25f, cost.fraction(0))
    assertEquals(1f, cost.fraction(1))
    assertEquals(0f, MiuixPlot(listOf(0.0)).fraction(0))
    assertNull(MiuixPlot(listOf(Double.NaN)).fraction(0))
  }
}
