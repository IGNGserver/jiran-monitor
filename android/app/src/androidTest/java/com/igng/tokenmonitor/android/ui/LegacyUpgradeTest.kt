package com.igng.tokenmonitor.android.ui

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import com.igng.tokenmonitor.android.MainActivity
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.ui.theme.installedFrontends
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

/** Only run after installing over the seeded pre-Mochi APK in android-presentation.sh. */
class LegacyUpgradeTest {
  @get:Rule val compose = createAndroidComposeRule<MainActivity>()

  @Test fun unset() = checkUpgrade(null)
  @Test fun m3e() = checkUpgrade(MATERIAL_STYLE_ID)
  @Test fun coui17() = checkUpgrade(COUI_STYLE_ID)
  @Test fun miuix() = checkUpgrade("miuix")
  @Test fun unknown() = checkUpgrade("unknown")

  private fun checkUpgrade(requested: String?) {
    org.junit.Assume.assumeTrue(
      androidx.test.platform.app.InstrumentationRegistry.getArguments().getString("frameComparison") == "true"
    )
    val activity = compose.activity
    val prefs = activity.preferencesStore.read()
    assertEquals(ThemeSeedId.Teal, prefs.themeSeed)
    assertEquals(requested, UserPreferencesStore.startupStyle(activity))
    assertEquals(requested ?: MOCHI_STYLE_ID, prefs.componentStyleId)
    val mochi = requested == null || requested == "unknown"
    assertEquals(mochi, installedFrontends.resolve(prefs.componentStyleId).isMochi)
    if (!mochi) {
      assertTrue(activity.preferencesStore.claimStyleHint())
      assertFalse(activity.preferencesStore.claimStyleHint())
      assertEquals(prefs, activity.preferencesStore.read())
    }
    val label = activity.getString(R.string.style_shortcut)
    compose.waitUntil(15000) { compose.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithText(label).performScrollTo().performClick()
    val alternative = if (mochi) "ColorOS 17" else "Mochi"
    compose.waitUntil(10000) { compose.onAllNodesWithText(alternative).fetchSemanticsNodes().isNotEmpty() }
  }
}
