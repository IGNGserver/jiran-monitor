package com.igng.tokenmonitor.android.ui

import android.content.Context
import android.content.ContextWrapper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.window.layout.FoldingFeature.Orientation
import androidx.window.testing.layout.FoldingFeature
import androidx.window.testing.layout.TestWindowLayoutInfo
import androidx.window.testing.layout.WindowLayoutInfoPublisherRule
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.more.ComponentStylePicker
import com.igng.tokenmonitor.android.ui.theme.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class ComponentStyleTest {
  @get:Rule(order = 0) val posture = WindowLayoutInfoPublisherRule()
  @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

  @Test fun changingStyleWhileFoldedKeepsTheSelectionThroughBothHingeOrientations() {
    compose.setContent {
      var style by remember { mutableStateOf(MATERIAL_STYLE_ID) }
      JiranTheme(ThemeSeedId.Indigo, ThemeMode.Light, ReduceMotionMode.Reduced, style) {
        AdaptiveNavigation("settings", {}) {
          AdaptivePanes("settings", companion = { Text("Support") }, extra = {}) {
            var selection by remember { mutableIntStateOf(0) }
            Column(Modifier.verticalScroll(rememberScrollState())) {
              OptionGroup(listOf("A", "B"), selection, { selection = it })
              Text("selection=$selection")
              ComponentStylePicker { style = it }
            }
          }
        }
      }
    }
    compose.onNodeWithText("B").performClick()
    for (orientation in listOf(Orientation.VERTICAL, Orientation.HORIZONTAL)) {
      val fold = compose.runOnIdle { FoldingFeature(compose.activity, size = 20, orientation = orientation) }
      posture.overrideWindowLayoutInfo(TestWindowLayoutInfo(listOf(fold)))
      compose.waitUntil(8000) {
        val support = compose.onAllNodesWithText("Support").fetchSemanticsNodes().singleOrNull()
        val bounds = support?.boundsInWindow ?: return@waitUntil false
        if (orientation == Orientation.VERTICAL) bounds.right <= fold.bounds.left
        else bounds.top >= fold.bounds.bottom
      }
      compose.onNodeWithText("selection=1").performScrollTo().assertIsDisplayed()
      if (orientation == Orientation.VERTICAL) {
        compose.onNodeWithText("调试 · 标签与列表").performScrollTo().performClick()
      }
      compose.onNodeWithTag("debug-chips").performScrollTo().assertIsDisplayed()
      compose.onNodeWithText("selection=1").assertExists()
    }
    posture.overrideWindowLayoutInfo(TestWindowLayoutInfo())
    compose.waitForIdle()
    compose.onNodeWithText("A").performScrollTo().performClick()
    compose.onNodeWithText("selection=0").assertExists()
    compose.onNodeWithText("Material 3 Expressive").performScrollTo().performClick()
    compose.onNodeWithTag("debug-chips").assertDoesNotExist()
    compose.onNodeWithText("selection=0").assertExists()
  }

  @Test fun switchingReplacesControlsAndRetainsRouteDraftAndStoredPreferences() {
    val file = compose.activity.getSharedPreferences("style_test", Context.MODE_PRIVATE)
    val isolated = object : ContextWrapper(compose.activity) {
      override fun getSharedPreferences(name: String?, mode: Int) = file
    }
    file.edit().clear().putString("theme_mode", "dark").putString("theme_seed", "teal")
      .putString("analytics_device_filter", "studio").commit()
    val vm = PreferencesViewModel(UserPreferencesStore(isolated))
    val original = vm.preferences.value
    assertEquals(MATERIAL_STYLE_ID, original.componentStyleId)
    assertEquals(ThemeMode.Dark, original.themeMode)
    assertEquals(ThemeSeedId.Teal, original.themeSeed)
    assertEquals("studio", original.deviceFilter)

    compose.setContent {
      val prefs by vm.preferences.collectAsState()
      JiranTheme(prefs.themeSeed, prefs.themeMode, ReduceMotionMode.Reduced, prefs.componentStyleId) {
        val nav = rememberNavController()
        NavHost(nav, startDestination = "home") {
          composable("home") { ActionButton("设置", { nav.navigate("settings") }) }
          composable("settings") {
            var draft by remember { mutableStateOf(0) }
            Column(Modifier.verticalScroll(rememberScrollState())) {
              AppCard {
                ComponentStylePicker(vm::setComponentStyle)
                OptionGroup(listOf("A", "B"), draft, { draft = it })
                Text("draft=$draft dark=${LocalDarkTheme.current}")
              }
            }
          }
        }
      }
    }
    compose.onNodeWithText("设置").performClick()
    compose.onNodeWithText("Material 3 Expressive").assertIsSelected()
    compose.onNodeWithTag("debug-chips").assertDoesNotExist()
    compose.onNodeWithText("B").performClick()
    compose.onNodeWithText("调试 · 标签与列表").performClick()
    compose.onNodeWithText("调试 · 标签与列表").assertIsSelected()
    compose.onNodeWithTag("debug-chips").assertIsDisplayed()
    compose.onNodeWithText("draft=1 dark=true").assertExists()
    assertEquals(original.copy(componentStyleId = "debug-chips"), UserPreferencesStore(isolated).preferences.value)
    compose.onNodeWithText("A").performClick()
    compose.onNodeWithText("Material 3 Expressive").performClick()
    compose.onNodeWithTag("debug-chips").assertDoesNotExist()
    compose.onNodeWithText("draft=0 dark=true").assertExists()
    assertEquals(original, UserPreferencesStore(isolated).preferences.value)
    compose.runOnIdle { vm.setComponentStyle("unavailable") }
    compose.onNodeWithText("Material 3 Expressive").assertIsSelected()
    compose.onNodeWithTag("debug-chips").assertDoesNotExist()
    file.edit().clear().apply()
  }
}
