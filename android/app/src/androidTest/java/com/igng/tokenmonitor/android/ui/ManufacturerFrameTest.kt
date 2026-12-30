package com.igng.tokenmonitor.android.ui

import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.navigation.compose.rememberNavController
import com.igng.tokenmonitor.android.MainActivity
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.analytics.AnalyticsScreen
import com.igng.tokenmonitor.android.ui.devices.DevicesScreen
import com.igng.tokenmonitor.android.ui.more.*
import com.igng.tokenmonitor.android.ui.overview.OverviewScreen
import com.igng.tokenmonitor.android.ui.theme.JiranTheme
import java.io.DataOutputStream
import java.io.File
import org.junit.Rule
import org.junit.Test

/** Also compiled against the PR base. All rendered values are synthetic. */
class ManufacturerFrameTest {
  @get:Rule val compose = createAndroidComposeRule<MainActivity>()

  @Test fun recordFrames() {
    org.junit.Assume.assumeTrue(
      androidx.test.platform.app.InstrumentationRegistry.getArguments().getString("frameComparison") == "true"
    )
    val state = presentationFixture()
    var frame by mutableStateOf(ThemeMode.Light to "overview")
    val output = File(compose.activity.filesDir, "manufacturer-frames").apply { mkdirs() }
    val activity = compose.activity
    compose.runOnIdle {
      val hub = ViewModelProvider(activity)[HubViewModel::class.java]
      check(activity.preferencesStore.read().componentStyleId == COUI_STYLE_ID) {
        "The comparison requires ColorOS at activity startup"
      }
      activity.setContent {
        val (mode, route) = frame
        key(mode, route) {
          JiranTheme(ThemeSeedId.Indigo, mode, ReduceMotionMode.Reduced, COUI_STYLE_ID) {
            val nav = rememberNavController()
            Box(Modifier.fillMaxSize().testTag("fixture")) {
              AdaptiveNavigation(route, {}) {
                when (route) {
                  "overview" -> OverviewScreen(state, {}, {}, {}, {}, {}, hubViewModel = hub)
                  "analytics" -> AnalyticsScreen(state, hub, nav)
                  "accounts" -> AccountsScreen(state, hub, {}, {}, {})
                  "status" -> Column {
                    AccountSegments(true, {})
                    StatusScreen(state.stats, {}, {}, {})
                  }
                  "devices" -> DevicesScreen(state.devices, nav)
                  "more" -> MoreHubContent(nav, state, {})
                  "settings" -> Column { ComponentStylePicker {} }
                  else -> error("Unknown fixture")
                }
              }
            }
          }
        }
      }
    }
    for (mode in listOf(ThemeMode.Light, ThemeMode.Dark)) {
      for (route in listOf("overview", "analytics", "accounts", "status", "devices", "more", "settings")) {
        compose.runOnIdle { frame = mode to route }
        compose.waitForIdle()
        val bitmap = compose.onNodeWithTag("fixture").captureToImage().asAndroidBitmap()
        val pixels = IntArray(bitmap.width * bitmap.height)
        bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
        check(pixels.any { it != pixels[0] }) { "Empty frame: $frame" }
        val file = File(output, "$mode-$route.argb")
        DataOutputStream(file.outputStream().buffered()).use { stream ->
          stream.writeInt(bitmap.width)
          stream.writeInt(bitmap.height)
          pixels.forEach { stream.writeInt(it) }
        }
      }
    }
  }
}

internal fun presentationFixture(): HubUiState {
  val periods = PeriodsDto(today = PeriodDto(
    totalTokens = 24576, costUsd = 1.25, clients = mapOf("codex" to 24576L),
    models = mapOf("example" to 24576L)
  ))
  val devices = listOf(DeviceDto(deviceId = "fixture", hostname = "Studio", periods = periods))
  val limits = LimitsDto(providers = listOf(LimitProviderDto(
    provider = "codex", status = "ok", accountKey = "demo", accountLabel = "Demo",
    windows = listOf(LimitWindowDto(kind = "weekly", usedPercent = 62.0))
  )))
  return HubUiState(stats = StatsDto(periods = periods, devices = devices, limits = limits),
    management = com.igng.tokenmonitor.android.ui.core.ManagementCapabilities.Ready(
      HubAuthorizationDto(authenticated = true, capabilities = HubCapabilitiesDto(
        hubAccounts = true, accountProbes = true, disclaimerVersion = "fixture-v1"
      ))
    ),
    accounts = listOf(HubAccountDto(id = "demo", provider = "codex", name = "Demo", limits = limits.providers.first())),
    devices = devices, realtime = RealtimeStatus.Live)
}
