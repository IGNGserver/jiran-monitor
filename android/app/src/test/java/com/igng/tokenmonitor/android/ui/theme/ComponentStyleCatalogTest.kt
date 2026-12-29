package com.igng.tokenmonitor.android.ui.theme

import com.igng.tokenmonitor.android.data.local.*
import org.junit.Assert.*
import org.junit.Test

class ComponentStyleCatalogTest {
  private val material = ComponentStyle(MATERIAL_STYLE_ID, "Material", Any())
  private val alternate = ComponentStyle("alternate", "Other", Any())
  private val styles = ComponentStyleCatalog(material, listOf(alternate))

  @Test fun missingBlankAndUnknownIdsUseMaterial() {
    assertEquals("mochi", UserPreferences().componentStyleId)
    for (id in listOf(null, "", "  ", "unknown", "Other", "m3e")) {
      assertSame(material, styles.resolve(id))
    }
  }

  @Test fun selectionUsesStableIdAndResolvesAgainstTheInstalledBuild() {
    val old = UserPreferences(componentStyleId = MATERIAL_STYLE_ID, themeSeed = ThemeSeedId.Teal, themeMode = ThemeMode.Dark, deviceFilter = "studio")
    val selected = old.copy(componentStyleId = alternate.id)
    assertSame(alternate.presentation, styles.resolve(selected.componentStyleId).presentation)
    val renamed = ComponentStyleCatalog(material, listOf(alternate.copy(label = "Renamed")))
    assertSame(alternate.presentation, renamed.resolve(selected.componentStyleId).presentation)
    val withoutAlternate = ComponentStyleCatalog(material, emptyList())
    assertEquals(listOf("m3e"), withoutAlternate.available.map { it.id })
    assertSame(material, withoutAlternate.resolve(selected.componentStyleId))
    assertEquals(old, selected.copy(componentStyleId = MATERIAL_STYLE_ID))
  }

  @Test fun upgradingOrDowngradingOnlyChangesTheEffectivePresentation() {
    val coui = ComponentStyle(COUI_STYLE_ID, "ColorOS", Any())
    val next = ComponentStyle("miuix", "MIUIX", Any())
    val installed = ComponentStyleCatalog(material, listOf(coui))
    val upgraded = ComponentStyleCatalog(material, listOf(coui, next))
    val stored = UserPreferences(componentStyleId = next.id, deviceFilter = "studio")
    assertEquals(listOf("m3e", "coui17"), installed.available.map { it.id })
    assertSame(material, installed.resolve(stored.componentStyleId))
    assertSame(next, upgraded.resolve(stored.componentStyleId))
    assertSame(coui, upgraded.resolve("coui17"))
    assertEquals("studio", stored.deviceFilter)
  }

  @Test fun registrationsMustHaveAnUnambiguousIdentityAndLabel() {
    for (invalid in listOf(alternate.copy(id = MATERIAL_STYLE_ID), alternate.copy(id = " "),
      alternate.copy(label = ""), alternate)) {
      assertThrows(IllegalArgumentException::class.java) {
        ComponentStyleCatalog(material, listOf(alternate, invalid))
      }
    }
    assertThrows(IllegalArgumentException::class.java) {
      ComponentStyleCatalog(alternate, listOf(material))
    }
  }
}
