package com.igng.tokenmonitor.android.ui.theme.coui

import com.igng.tokenmonitor.android.data.local.ThemeSeedId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class CouiLayoutTest {
  @Test fun reserveATouchTargetForEveryDestinationAfterInsets() {
    assertFalse(canUseFloatingBar(320f, 5, 1f))
    assertFalse(canUseFloatingBar(327.99f, 5, 1f))
    assertTrue(canUseFloatingBar(328f, 5, 1f))
    assertTrue(canUseFloatingBar(360f, 5, 1.2f))
    assertFalse(canUseFloatingBar(390f, 5, 2f))
    assertFalse(canUseFloatingBar(360f, 6, 1f))
    assertFalse(canUseFloatingBar(1280f, 0, 1f))
  }

  @Test fun stackDetailsWhenIconsOrLargeTypeConsumeTheTextColumn() {
    assertTrue(stackRowDetails(256f, 1f, hasLeading = true, hasDisclosure = true))
    assertFalse(stackRowDetails(256f, 1f, hasLeading = false, hasDisclosure = false))
    assertFalse(stackRowDetails(440f, 1f, hasLeading = true, hasDisclosure = true))
    assertTrue(stackRowDetails(440f, 1.5f, hasLeading = true, hasDisclosure = true))
  }

  @Test fun compactCalendarRetainsLeapDaysAndHonoursBothBoundaries() {
    assertFalse(canFitCalendar(248f, 1f))
    assertTrue(canFitCalendar(288f, 1f))
    assertFalse(canFitCalendar(420f, 1.8f))
    val min = LocalDate.of(2023, 4, 8)
    val max = LocalDate.of(2025, 8, 14)
    val leap = LocalDate.of(2024, 2, 29)
    val leapOptions = CouiDateOptions(leap, min, max)
    assertEquals(1..29, leapOptions.days)
    assertEquals(LocalDate.of(2025, 2, 28), leapOptions.year(2025))
    assertEquals(4..12, CouiDateOptions(min, min, max).months)
    assertEquals(8..30, CouiDateOptions(min, min, max).days)
    assertEquals(1..14, CouiDateOptions(max, min, max).days)
    val lastDay = CouiDateOptions(LocalDate.of(2024, 12, 31), min, max)
    assertEquals(leap, lastDay.month(2))
    assertEquals(max, lastDay.year(2025))
  }

  @Test fun seedAndWallpaperColoursStayLegible() {
    assertEquals(21.0, CouiReadability.contrast(-1, 0xff000000.toInt()), .0001)
    val seeds = ThemeSeedId.entries.map { CouiSpecs.accentForSeed(it) }.flatMap {
      listOf(it.lightPrimary, it.lightText, it.darkPrimary, it.darkText)
    }.map { it.toInt() }
    val extra = listOf(-1, 0xff000000.toInt(), 0xff777777.toInt(), 0xffffff00.toInt(), 0xff00ffff.toInt())
    for (seed in seeds + extra) {
      assertTrue(CouiReadability.contrast(seed, CouiReadability.onFill(seed)) >= 4.5)
      for (dark in listOf(true, false)) {
        val surfaces = if (dark) listOf(0xff000000, 0xff1a1a1a, 0xff393939, 0xff4e4e50)
          else listOf(0xffffffff, 0xfff0f1f2, 0xffdadada, 0xffdbedff)
        val ink = CouiReadability.textAccent(seed, surfaces.last().toInt(), dark)
        surfaces.forEach { bg ->
          assertTrue("ink $ink on $bg", CouiReadability.contrast(ink, bg.toInt()) >= 4.5)
        }
      }
    }
  }
}
