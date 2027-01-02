package com.igng.tokenmonitor.android.ui

import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import com.igng.tokenmonitor.android.MainActivity
import com.igng.tokenmonitor.android.data.local.ThemeSeedId
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

/** Only run after installing over the seeded pre-Mochi APK in android-presentation.sh. */
class LegacyUpgradeTest {
  @get:Rule val compose = createAndroidComposeRule<MainActivity>()

  @Test fun unset() = checkUpgrade()
  @Test fun m3e() = checkUpgrade()
  @Test fun coui17() = checkUpgrade()
  @Test fun miuix() = checkUpgrade()
  @Test fun unknown() = checkUpgrade()

  private fun checkUpgrade() {
    org.junit.Assume.assumeTrue(
      androidx.test.platform.app.InstrumentationRegistry.getArguments().getString("frameComparison") == "true"
    )
    val activity = compose.activity
    val prefs = activity.preferencesStore.read()
    assertEquals(ThemeSeedId.Teal, prefs.themeSeed)
    compose.waitUntil(15000) {
      compose.onAllNodesWithText("连接密钥").fetchSemanticsNodes().isNotEmpty()
    }
  }
}
