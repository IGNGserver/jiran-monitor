package com.igng.tokenmonitor.android.ui

import android.content.Context
import android.content.ContextWrapper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.platform.testTag
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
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
import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import com.igng.tokenmonitor.android.ui.devices.DevicesScreen
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.more.ComponentStylePicker
import com.igng.tokenmonitor.android.ui.mochi.Appearance
import com.igng.tokenmonitor.android.ui.mochi.MochiSurface
import com.igng.tokenmonitor.android.ui.theme.*
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.widget.WidgetPalettes
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class ComponentStyleTest {
  @get:Rule(order = 0) val posture = WindowLayoutInfoPublisherRule()
  @get:Rule(order = 1) val compose = createAndroidComposeRule<ComponentActivity>()

  @Test fun mochiToManufacturerAndBackKeepsTheOriginalChoiceAndOtherSettings() {
    val file = compose.activity.getSharedPreferences("mochi_style_test", Context.MODE_PRIVATE)
    val isolated = object : ContextWrapper(compose.activity) {
      override fun getSharedPreferences(name: String?, mode: Int) = file
    }
    file.edit().clear().putString("theme_seed", "teal").commit()
    val vm = PreferencesViewModel(UserPreferencesStore(isolated))
    val original = vm.preferences.value
    assertTrue(installedFrontends.resolve(UserPreferencesStore.startupStyle(isolated)).isMochi)
    compose.setContent {
      val prefs by vm.preferences.collectAsState()
      if (installedFrontends.resolve(prefs.componentStyleId).isMochi) {
        MochiSurface(prefs.copy(reduceMotionMode = ReduceMotionMode.Reduced)) { Appearance(prefs, vm) }
      } else {
        JiranTheme(prefs.themeSeed, prefs.themeMode, ReduceMotionMode.Reduced, prefs.componentStyleId) {
          Column(Modifier.verticalScroll(rememberScrollState())) { ComponentStylePicker(vm::setComponentStyle) }
        }
      }
    }
    compose.onNodeWithText("手机厂商原生模式").assertExists()
    compose.onNodeWithText("ColorOS 17").performScrollTo().performClick()
    assertEquals(original.copy(componentStyleId = COUI_STYLE_ID), UserPreferencesStore(isolated).read())
    compose.onNodeWithText("ColorOS 17 · COUI").assertIsSelected().performClick()
    compose.onNodeWithText("使用 Mochi").performClick()
    compose.onNodeWithText("Mochi").assertExists()
    assertEquals(original, UserPreferencesStore(isolated).read())
    file.edit().clear().apply()
  }

  @Test fun classicOffersMochiWithoutReselectingTheActiveStyle() {
    var picked = ""
    compose.setContent {
      JiranTheme(ThemeSeedId.Indigo, ThemeMode.Light, ReduceMotionMode.Reduced, MATERIAL_STYLE_ID) {
        Column(Modifier.verticalScroll(rememberScrollState())) { ComponentStylePicker { picked = it } }
      }
    }
    compose.onNodeWithText("Mochi").performScrollTo().performClick()
    assertEquals("mochi", picked)
  }

  @Test fun mochiKeepsOneReaderClearOfBothHingesAndAddsOnlyTabletopSupport() {
    compose.setContent {
      MochiSurface(UserPreferences(), constrainToPane = false) {
        FoldSafeArea(
          content = { Box(Modifier.fillMaxSize().testTag("reader")) },
          supporting = { Box(Modifier.fillMaxSize().testTag("summary")) }
        )
      }
    }
    for (orientation in listOf(Orientation.HORIZONTAL, Orientation.VERTICAL)) {
      val fold = compose.runOnIdle { FoldingFeature(compose.activity, size = 20, orientation = orientation) }
      posture.overrideWindowLayoutInfo(TestWindowLayoutInfo(listOf(fold)))
      compose.waitUntil(10000) {
        val reader = compose.onNodeWithTag("reader").fetchSemanticsNode().boundsInWindow
        val support = compose.onAllNodesWithTag("summary").fetchSemanticsNodes()
        if (orientation == Orientation.VERTICAL) {
          support.isEmpty() && (reader.right <= fold.bounds.left || reader.left >= fold.bounds.right)
        } else {
          reader.bottom <= fold.bounds.top && support.singleOrNull()?.boundsInWindow?.top?.let {
            it >= fold.bounds.bottom
          } == true
        }
      }
    }
    posture.overrideWindowLayoutInfo(TestWindowLayoutInfo())
  }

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
    compose.onNodeWithText("B").performScrollTo().performClick()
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

  @Test fun pageAndChartOverridesReceiveLiveFactsAndUseTheHostRoute() {
    val days = mutableStateOf(listOf(HistoryDayDto(date = "2026-12-18", tokens = 10.0)))
    val devices = listOf(DeviceDto(deviceId = "a/b"), DeviceDto(deviceId = "old", stale = true))
    val base = componentStyles.default
    val custom = base.copy(presentation = base.presentation.copy(
      devices = { page ->
        Text("selected=${page.selectedDevice} total=${page.devices.size}")
        ActionButton("Open online device", { page.openDevice(page.online.single().deviceId.orEmpty()) })
      },
      dailyTrend = { values, metric, modifier -> Text("$metric=${values.single().tokens}", modifier) }
    ))
    compose.setContent {
      JiranTheme(ThemeSeedId.Blue, ThemeMode.Light, ReduceMotionMode.Reduced) {
        val nav = rememberNavController()
        CompositionLocalProvider(LocalComponentStyle provides custom) {
          NavHost(nav, startDestination = "devices") {
            composable("devices") {
              Column {
                DevicesScreen(devices, nav, selectedDevice = "old")
                DailyTrendChart(days.value, TrendMetric.Tokens)
              }
            }
            composable("device/{id}") { entry -> Text("detail=${entry.arguments?.getString("id")}") }
          }
        }
      }
    }
    compose.onNodeWithText("selected=old total=2").assertExists()
    compose.onNodeWithText("Tokens=10.0").assertExists()
    compose.runOnIdle { days.value = listOf(days.value.single().copy(tokens = 15.0)) }
    compose.onNodeWithText("Tokens=15.0").assertExists()
    compose.onNodeWithText("Open online device").performClick()
    compose.onNodeWithText("detail=a/b").assertExists()
  }

  @Test fun switchingReplacesControlsAndRetainsRouteDraftAndStoredPreferences() {
    val file = compose.activity.getSharedPreferences("style_test", Context.MODE_PRIVATE)
    val isolated = object : ContextWrapper(compose.activity) {
      override fun getSharedPreferences(name: String?, mode: Int) = file
    }
    file.edit().clear().putString("component_style", MATERIAL_STYLE_ID).putString("theme_mode", "dark").putString("theme_seed", "teal")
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
        AdaptiveNavigation("settings", {}) {
          NavHost(nav, startDestination = "home") {
            composable("home") { ActionButton("设置", { nav.navigate("settings") }) }
            composable("settings") {
              var draft by remember { mutableStateOf(0) }
              val preview = themeSeedSwatch(prefs.themeSeed).toArgb()
              Column(Modifier.verticalScroll(rememberScrollState())) {
                AppCard {
                  ComponentStylePicker(vm::setComponentStyle)
                  OptionGroup(listOf("A", "B"), draft, { draft = it })
                  Text("draft=$draft dark=${LocalDarkTheme.current}")
                  Text("coui=${LocalCouiColors.current != null} preview=$preview")
                }
              }
            }
          }
        }
      }
    }
    compose.onNodeWithText("设置").performClick()
    compose.onNodeWithText("Material 3 Expressive").assertIsSelected()
    compose.onNodeWithTag("debug-chips").assertDoesNotExist()
    compose.onNodeWithText("B").performScrollTo().performClick()
    for ((label, id) in listOf("ColorOS 17 · COUI" to COUI_STYLE_ID, "Material 3 Expressive" to MATERIAL_STYLE_ID)) {
      compose.onNodeWithText(label).performScrollTo().performClick()
      compose.onNodeWithText(label).assertIsSelected()
      compose.onNodeWithText("draft=1 dark=true").assertExists()
      val reloaded = UserPreferencesStore(isolated).read()
      assertEquals(original.copy(componentStyleId = id), reloaded)
      val widgetBrand = WidgetPalettes.resolve(isolated, reloaded).brand
      compose.onNodeWithText("coui=${id == COUI_STYLE_ID} preview=$widgetBrand").assertExists()
    }
    compose.onNodeWithText("调试 · 标签与列表").performScrollTo().performClick()
    compose.onNodeWithText("调试 · 标签与列表").assertIsSelected()
    compose.onNodeWithTag("debug-chips").performScrollTo().assertIsDisplayed()
    compose.onNodeWithText("draft=1 dark=true").assertExists()
    assertEquals(original.copy(componentStyleId = "debug-chips"), UserPreferencesStore(isolated).preferences.value)
    compose.onNodeWithText("A").performClick()
    compose.onNodeWithText("Material 3 Expressive").performScrollTo().performClick()
    compose.onNodeWithTag("debug-chips").assertDoesNotExist()
    compose.onNodeWithText("draft=0 dark=true").assertExists()
    assertEquals(original, UserPreferencesStore(isolated).preferences.value)
    compose.runOnIdle { vm.setComponentStyle("unavailable") }
    compose.onNodeWithText("Material 3 Expressive").assertIsSelected()
    compose.onNodeWithTag("debug-chips").assertDoesNotExist()
    assertEquals(original.copy(componentStyleId = "unavailable"), UserPreferencesStore(isolated).read())
    assertEquals(WidgetPalettes.resolve(isolated, original.copy(componentStyleId = "mochi")), WidgetPalettes.resolve(isolated, vm.preferences.value))
    file.edit().clear().apply()
  }

  @Test fun switchingFromMaterialToCouiWithFullMotionPreservesRouteAndPalette() {
    compose.setContent {
      var style by remember { mutableStateOf(MATERIAL_STYLE_ID) }
      JiranTheme(ThemeSeedId.Indigo, ThemeMode.Light, ReduceMotionMode.Full, style) {
        val nav = rememberNavController()
        AdaptiveNavigation("settings", {}) {
          NavHost(nav, startDestination = "settings") {
            composable("settings") {
              var draft by remember { mutableIntStateOf(0) }
              Column(Modifier.verticalScroll(rememberScrollState())) {
                AppCard {
                  ComponentStylePicker { style = it }
                  OptionGroup(listOf("A", "B"), draft, { draft = it })
                  Text("draft=$draft coui=${LocalCouiColors.current != null}")
                }
              }
            }
          }
        }
      }
    }
    compose.onNodeWithText("B").performScrollTo().performClick()
    compose.onNodeWithText("draft=1 coui=false").assertExists()
    compose.onNodeWithText("ColorOS 17 · COUI").performScrollTo().performClick()
    compose.onNodeWithText("ColorOS 17 · COUI").assertIsSelected()
    compose.onNodeWithText("draft=1 coui=true").assertExists()
    compose.onNodeWithText("Material 3 Expressive").performScrollTo().performClick()
    compose.onNodeWithText("Material 3 Expressive").assertIsSelected()
    compose.onNodeWithText("draft=1 coui=false").assertExists()
  }
}
