package com.igng.tokenmonitor.android.ui

import android.content.Intent
import android.content.pm.ShortcutManager
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import com.igng.tokenmonitor.android.MainActivity
import com.igng.tokenmonitor.android.data.local.COUI_STYLE_ID
import com.igng.tokenmonitor.android.data.local.MOCHI_STYLE_ID
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

/** Exercise both Activity recreations without a Hub or a live account. */
class StyleShortcutTest {
  @get:Rule val compose = createAndroidComposeRule<MainActivity>()

  @Test fun launcherChoiceBeforeConnection() {
    val context = compose.activity.applicationContext
    val shortcut = checkNotNull(context.getSystemService(ShortcutManager::class.java))
      .manifestShortcuts.single { it.id == "interface_style" }
    val store = compose.activity.preferencesStore
    val initial = store.read()
    assertEquals(MOCHI_STYLE_ID, initial.componentStyleId)
    fun choose(label: String, from: String, to: String) {
      val activity = compose.activity
      compose.runOnIdle {
        // Keep the test scenario task while delivering the actual manifest intent.
        activity.startActivity(Intent(checkNotNull(shortcut.intent)).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP))
      }
      compose.waitUntil(12000) {
        compose.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty()
      }
      assertEquals(from, store.read().componentStyleId)
      compose.onNodeWithText(label).performClick()
      compose.waitUntil(12000) { activity.isDestroyed && store.read().componentStyleId == to }
      compose.waitForIdle()
    }
    compose.onNodeWithText(context.getString(com.igng.tokenmonitor.android.R.string.style_shortcut))
      .performScrollTo().performClick()
    compose.onNodeWithText("ColorOS 17").assertExists()
    compose.onNodeWithText("取消").performClick()
    assertEquals(initial, store.read())
    choose("ColorOS 17", MOCHI_STYLE_ID, COUI_STYLE_ID)
    choose("Mochi", COUI_STYLE_ID, MOCHI_STYLE_ID)
    assertEquals(initial, store.read())
  }
}
