package com.igng.tokenmonitor.android.ui.theme

import com.igng.tokenmonitor.android.data.local.*
import org.junit.Assert.*
import org.junit.Test

class ComponentStyleCatalogTest {
  private val material = Any()
  private val alternate = ComponentStyle("alternate", "Other", Any())
  private val styles = ComponentStyleCatalog(material, listOf(alternate))

  @Test fun missingBlankAndUnknownIdsUseMaterial() {
    assertEquals("m3e", UserPreferences().componentStyleId)
    for (id in listOf(null, "", "  ", "unknown", "Other", "m3e")) {
      assertSame(material, styles.resolve(id).components)
    }
  }

  @Test fun selectionUsesStableIdAndResolvesAgainstTheInstalledBuild() {
    val old = UserPreferences(themeSeed = ThemeSeedId.Teal, themeMode = ThemeMode.Dark, deviceFilter = "studio")
    val selected = old.copy(componentStyleId = alternate.id)
    assertSame(alternate.components, styles.resolve(selected.componentStyleId).components)
    val renamed = ComponentStyleCatalog(material, listOf(alternate.copy(label = "Renamed")))
    assertSame(alternate.components, renamed.resolve(selected.componentStyleId).components)
    val withoutAlternate = ComponentStyleCatalog(material, emptyList())
    assertEquals(listOf("m3e"), withoutAlternate.available.map { it.id })
    assertSame(material, withoutAlternate.resolve(selected.componentStyleId).components)
    assertEquals(old, selected.copy(componentStyleId = MATERIAL_STYLE_ID))
  }

  @Test fun registrationsCannotShadowTheDefault() {
    assertThrows(IllegalArgumentException::class.java) {
      ComponentStyleCatalog(material, listOf(alternate.copy(id = MATERIAL_STYLE_ID)))
    }
  }
}
