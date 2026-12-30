package com.igng.tokenmonitor.android.ui

import android.graphics.Bitmap
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import com.igng.tokenmonitor.android.MainActivity
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.mochi.*
import java.io.File
import org.junit.Rule
import org.junit.Test

/** Only synthetic content. No account, secret, or device usage data in captures. */
class MochiDisplayTest {
  @get:Rule val compose = createAndroidComposeRule<MainActivity>()

  @Test fun recordReadingSurfaces() {
    val activity = compose.activity
    val models = ViewModelProvider(activity)
    val today = FleetCalendar.today(presentationFixture().fleetTimeZone)
    val days = (6 downTo 0).filter { it != 3 }.map { HistoryDayDto(today.minusDays(it.toLong()).toString(), it * 2050.0) }
    val fixture = presentationFixture().copy(history = HistoryDto(daily = days),
      historyZoneId = FleetCalendar.zoneId(presentationFixture().fleetTimeZone))
    val output = File(activity.filesDir, "mochi-frames").apply { mkdirs() }
    var screen by mutableStateOf(ThemeMode.Light to "overview")
    compose.runOnIdle {
      activity.setContent {
        val (mode, route) = screen
        val prefs = UserPreferences(themeMode = mode, reduceMotionMode = ReduceMotionMode.Reduced)
        key(mode, route) {
          MochiSurface(prefs) {
            Box(Modifier.fillMaxSize().testTag("reading")) {
              if (route == "appearance") Appearance(prefs, models[PreferencesViewModel::class.java], back = false)
              else {
                var destination by remember { mutableStateOf<String?>(route) }
                MochiWorkspace(fixture, models[HubViewModel::class.java],
                  ConnectionUiState(configured = true, loading = false), models[ConnectionViewModel::class.java],
                  prefs, models[PreferencesViewModel::class.java], models[UpdateViewModel::class.java],
                  destination, { destination = null })
              }
            }
          }
        }
      }
    }
    for (mode in listOf(ThemeMode.Light, ThemeMode.Dark)) {
      for ((page, text) in listOf("overview" to "今日，全部设备", "analytics/trends" to "7 日",
        "settings" to "外观", "appearance" to "默认")) {
        compose.runOnIdle { screen = mode to page }
        compose.waitUntil(15000) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }
        compose.waitForIdle()
        if (page == "settings" && activity.resources.configuration.fontScale >= 1.3f) {
          compose.onNodeWithText("账户数").assertExists()
        }
        val bitmap = compose.onNodeWithTag("reading").captureToImage().asAndroidBitmap()
        check(bitmap.width > 0 && bitmap.height > 0)
        val file = File(output, "$mode-${page.substringAfter('/')}.png")
        file.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
      }
    }
  }
}
