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
      // Today's compact hero has no period label; wait for its live status pill instead.
      for ((page, text) in listOf("overview" to "实时", "analytics/trends" to "7 日",
        "settings" to "外观", "appearance" to "明暗")) {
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
        if (page == "settings" && mode == ThemeMode.Dark) checkDarkGutters(bitmap)
      }
    }
  }

  /** A light window showing through a transparent gutter spans the whole column. */
  private fun checkDarkGutters(frame: Bitmap) {
    val pixels = IntArray(frame.width)
    val brightRows = IntArray(frame.width)
    for (row in 1..15) {
      frame.getPixels(pixels, 0, frame.width, 0, frame.height * row / 16, frame.width, 1)
      pixels.forEachIndexed { x, color ->
        if (android.graphics.Color.green(color) > 200) brightRows[x]++
      }
    }
    var run = 0
    brightRows.forEachIndexed { x, count ->
      run = if (count >= 14) run + 1 else 0
      check(run < 8) { "Light gutter on dark settings at x=$x of ${frame.width}" }
    }
  }
}
