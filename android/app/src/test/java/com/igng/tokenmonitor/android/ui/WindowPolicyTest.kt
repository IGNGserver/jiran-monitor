package com.igng.tokenmonitor.android.ui

import com.igng.tokenmonitor.android.ui.core.*
import org.junit.Assert.*
import org.junit.Test

class WindowPolicyTest {
  private fun window(width: Int, height: Int = 820, scale: Float = 1f) =
    windowPolicy(width, height, scale, book = false, tabletop = false)

  @Test fun liveResizeInBothDirections() {
    val widths = listOf(360, 599, 600, 839, 840, 1200, 1600, 901, 400)
    assertEquals(listOf(1,1,1,1,2,2,3,2,1), widths.map { window(it).panes })
    assertEquals(NavigationLayout.Bottom, window(599).navigation)
    assertEquals(NavigationLayout.Rail, window(600).navigation)
    assertEquals(NavigationLayout.ExpandedRail, window(1200).navigation)
    assertEquals(1, window(920, 420).panes)
    assertEquals(1, window(920, scale = 2f).panes)
    assertEquals(2, window(1600, scale = 2f).panes)
  }

  @Test fun foldOverridesNormalWidthPolicy() {
    val book = windowPolicy(750, 880, 1f, book = true, tabletop = false)
    assertEquals(2, book.panes)
    assertFalse(book.tabletop)
    assertEquals(NavigationLayout.Bottom, book.navigation)
    val table = windowPolicy(600, 720, 1.5f, book = false, tabletop = true)
    assertTrue(table.tabletop)
    assertEquals(2, table.panes)
  }

  @Test fun highlightRootWhenBrowsingDetails() {
    for (route in listOf("analytics/trends", "models/compare", "model/{id}", "session/{key}", "projects"))
      assertEquals("analytics", topDestination(route))
    assertEquals("devices", topDestination("device/{id}"))
    for (route in listOf("accounts", "account/abc", "quota", "status", "fingerprints")) {
      assertEquals("accounts", topDestination(route))
    }
    assertEquals("overview", topDestination("overview"))
  }
}
