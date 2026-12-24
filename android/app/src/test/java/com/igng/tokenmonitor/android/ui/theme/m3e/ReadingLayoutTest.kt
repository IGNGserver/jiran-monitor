package com.igng.tokenmonitor.android.ui.theme.m3e

import org.junit.Assert.*
import org.junit.Test

class ReadingLayoutTest {
  @Test fun dockPicksTheTallBarUnlessHeightOrTouchTargetsNeedTheCompactLayout() {
    fun dock(width: Int, label: Int = 24, short: Boolean = false) =
      DockLayout(width, listOf(24, 24, label, 24, 24), minimum = 48, gap = 8, shortHeight = short)
    assertFalse(dock(320).short)
    assertFalse(dock(312).short)
    assertTrue(dock(311).short)
    assertTrue(dock(720, short = true).short)
    assertFalse(dock(240).scroll)
    assertTrue(dock(239).scroll)
    assertFalse(dock(320, label = 48).short)
    val narrow = dock(240, label = 48)
    assertTrue(narrow.short && narrow.scroll)
    assertEquals(280, narrow.stripWidth)
    val widths = List(5) { narrow.stripWidth / 5 }
    assertNull(ChoiceStrip.scrollTarget(widths, 2, 0, 240, 0))
    assertEquals(40, ChoiceStrip.scrollTarget(widths, 4, 0, 240, 0))
    assertEquals(0, ChoiceStrip.scrollTarget(widths, 0, 0, 240, 40))
  }

  @Test fun amountMovesBelowTheNameBeforeItCrowdsLargeText() {
    val regular = RowWidths(228, extras = 72, gap = 12, titleSize = 16f)
    assertFalse(regular.stacked)
    assertEquals(144, regular.name)
    for (space in listOf(0, 144, 227, 228, 320)) {
      val large = RowWidths(space, extras = 72, gap = 12, titleSize = 32f)
      assertTrue(large.stacked)
      assertEquals(space, large.name)
    }
    assertEquals(228, RowWidths(228, extras = 0, gap = 12, titleSize = 32f).name)
  }

  @Test fun selectionRevealsOnlyTheClippedPartOfUnequalChoices() {
    val widths = listOf(68, 140, 52, 92)
    fun target(index: Int, offset: Int) = ChoiceStrip.scrollTarget(widths, index, 2, 180, offset)
    assertNull(target(-1, 35))
    assertNull(target(4, 35))
    assertNull(target(1, 35))
    assertEquals(30, target(1, 0))
    assertEquals(70, target(1, 110))
    assertEquals(178, target(3, 0))
    assertEquals(70, ChoiceStrip.scrollTarget(widths, 1, 2, 90, 0))
    assertNull(ChoiceStrip.scrollTarget(widths, 0, 2, 0, 0))
  }

  @Test fun accessibilityCanMoveBothWaysWithOnlyTwoReportingDates() {
    assertEquals(1, TrendAxis.progressIndex(0, 2, .05f))
    assertEquals(0, TrendAxis.progressIndex(1, 2, .95f))
    assertNull(TrendAxis.progressIndex(1, 2, 1.05f))
    assertNull(TrendAxis.progressIndex(0, 1, 0f))
    assertNull(TrendAxis.progressIndex(1, 7, Float.NaN))
    assertEquals(4, TrendAxis.progressIndex(0, 7, 3.9f))
    assertEquals(29, TrendAxis.progressIndex(0, 30, 31f))
  }

  @Test fun touchAndDrawingAgreeFromSmallPhonesToWidePanes() {
    for (width in listOf(128f, 224f, 320f, 600f, 840f, 1200f, 1600f)) {
      for (count in listOf(1, 2, 7, 30)) {
        val axis = TrendAxis(width, count, markerRadius = 12f)
        assertEquals(0, axis.closest(-1f))
        assertEquals(count - 1, axis.closest(width + 1f))
        for (i in 0 until count) {
          val x = axis.x(i)
          assertTrue(x >= 11.99f && x <= width - 11.99f)
          assertEquals(i, axis.closest(x))
          assertEquals(i, axis.closest(x + .49f * axis.step))
          assertEquals(i, axis.closest(x - .49f * axis.step))
        }
      }
    }
    assertEquals(0, TrendAxis(0f, 30, 12f).closest(0f))
  }
}
