package com.igng.tokenmonitor.android.ui.theme

import com.igng.tokenmonitor.android.data.local.COUI_STYLE_ID
import com.igng.tokenmonitor.android.data.local.MATERIAL_STYLE_ID
import com.igng.tokenmonitor.android.data.local.ThemeSeedId
import com.igng.tokenmonitor.android.ui.theme.coui.CouiSpecs
import com.igng.tokenmonitor.android.ui.theme.coui.CouiSuperellipseMath
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CouiThemeTest {
  @Test fun coui17StyleIsRegisteredAlongSideMaterialDefault() {
    val catalog = ComponentStyleCatalog(
      ComponentStyle(MATERIAL_STYLE_ID, "Material", "m3e-impl"),
      listOf(ComponentStyle(COUI_STYLE_ID, "ColorOS 17 · COUI", "coui17-impl"))
    )
    assertEquals(MATERIAL_STYLE_ID, catalog.default.id)
    assertEquals(listOf(MATERIAL_STYLE_ID, COUI_STYLE_ID), catalog.available.map { it.id })
    assertEquals("coui17-impl", catalog.resolve(COUI_STYLE_ID).presentation)
    assertEquals("m3e-impl", catalog.resolve(null).presentation)
  }

  @Test fun coui17OfficialSurfaceAndBlueAccentTokensMatchSpec() {
    assertEquals(0xFFF0F1F2L, CouiSpecs.LIGHT_PAGE_BG)
    assertEquals(3.0f, CouiSpecs.CardSquircleWeight, 1e-4f)
    assertEquals(0xFFFFFFFFL, CouiSpecs.LIGHT_CARD_BG)
    assertEquals(0xFF000000L, CouiSpecs.DARK_PAGE_BG)
    assertEquals(0x1AFFFFFFL, CouiSpecs.DARK_CARD_BG)
    val blue = CouiSpecs.accentForSeed(ThemeSeedId.Blue)
    assertEquals(0xFF0080FFL, blue.lightPrimary)
    assertEquals(0xFF1A8CFFL, blue.darkPrimary)
    assertEquals(0xFF5C9DFFL, blue.darkText)
    for (seed in ThemeSeedId.entries) {
      val palette = CouiSpecs.accentForSeed(seed)
      assertTrue("Light primary opaque for $seed", (palette.lightPrimary ushr 24) == 0xFFL)
      assertTrue("Dark primary opaque for $seed", (palette.darkPrimary ushr 24) == 0xFFL)
    }
  }

  @Test fun superellipseQuarterEndsOnUnitTangentPoints() {
    val quarter = CouiSuperellipseMath.unitQuarter(CouiSpecs.NormalSquircleWeight)
    assertEquals(CouiSuperellipseMath.SEGMENTS * 6, quarter.size)
    assertEquals(1f, quarter[quarter.size - 2], 1e-5f)
    assertEquals(0f, quarter[quarter.size - 1], 1e-5f)
    val midIdx = (CouiSuperellipseMath.SEGMENTS_PER_HALF - 1) * 6 + 4
    val midA = quarter[midIdx]
    val midB = quarter[midIdx + 1]
    assertEquals(midA, midB, 1e-4f)
    assertTrue("Superellipse n=2.5 midpoint > circular 0.7071", midA > 0.72f)
  }

  @Test fun couiSwitchThumbStretchPeaksAtOnePointThree() {
    assertEquals(1.0f, CouiSpecs.switchThumbStretch(0f), 1e-4f)
    assertEquals(1.3f, CouiSpecs.switchThumbStretch(0.34725848f), 1e-4f)
    assertEquals(1.0f, CouiSpecs.switchThumbStretch(1f), 1e-4f)
  }
}
