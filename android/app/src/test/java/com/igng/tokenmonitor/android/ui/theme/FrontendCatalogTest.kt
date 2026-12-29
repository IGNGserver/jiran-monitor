package com.igng.tokenmonitor.android.ui.theme

import com.igng.tokenmonitor.android.data.local.*
import org.junit.Assert.*
import org.junit.Test

class FrontendCatalogTest {
  private val base = listOf("m3e" to "M3E", "coui17" to "COUI")
  private val catalog = FrontendCatalog(base)

  @Test fun defaultDoesNotChangeExplicitSelections() {
    for (id in listOf(null, " ", "future", UserPreferences().componentStyleId)) {
      assertTrue(catalog.resolve(id).isMochi)
    }
    assertEquals(StyleFamily.Classic, catalog.resolve("m3e").family)
    assertEquals(StyleFamily.Manufacturer, catalog.resolve("coui17").family)
    assertEquals("coui17", catalog.resolve("coui17").id)
    assertEquals(listOf("mochi", "coui17", "m3e"), catalog.available.map { it.id })
  }

  @Test fun unavailableProviderOnlyChangesEffectiveStyle() {
    val saved = UserPreferences(componentStyleId = "miuix", mochiGlass = true)
    assertTrue(catalog.resolve(saved.componentStyleId).isMochi)
    val restored = FrontendCatalog(base + ("miuix" to "MIUIX"))
    assertEquals(StyleFamily.Manufacturer, restored.resolve(saved.componentStyleId).family)
    assertEquals("miuix", restored.resolve(saved.componentStyleId).id)
    assertTrue(saved.mochiGlass)
  }

  @Test(expected = IllegalArgumentException::class)
  fun reservedIdCannotBeShadowed() {
    FrontendCatalog(base + ("mochi" to "Other"))
  }
}
