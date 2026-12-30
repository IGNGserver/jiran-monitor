package com.igng.tokenmonitor.android.ui

import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import com.igng.tokenmonitor.android.MainActivity
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.ui.mochi.MochiSurface
import com.igng.tokenmonitor.android.ui.mochi.MochiWorkspace
import org.junit.Rule
import org.junit.Test

class MochiWorkspaceTest {
  @get:Rule val compose = createAndroidComposeRule<MainActivity>()

  @Test fun widgetRoutesReachTheWorkspace() {
    val activity = compose.activity
    var state by mutableStateOf(presentationFixture())
    val prefs = UserPreferences(reduceMotionMode = ReduceMotionMode.Reduced)
    var destination by mutableStateOf<String?>(null)
    compose.runOnIdle {
      val models = ViewModelProvider(activity)
      activity.setContent {
        MochiSurface(prefs) {
          MochiWorkspace(state, models[HubViewModel::class.java],
            ConnectionUiState(configured = true, loading = false), models[ConnectionViewModel::class.java],
            prefs, models[PreferencesViewModel::class.java], models[UpdateViewModel::class.java],
            destination, { destination = null })
        }
      }
    }
    // The compact overview hero omits the period label for Today/Month/Total;
    // its live status pill is the stable marker that the hero has rendered.
    for ((route, text) in listOf(
      "overview" to "实时", "analytics/models" to "选择模型",
      "analytics/trends" to "暂无历史数据", "status" to "设备健康",
      "accounts" to activity.getString(com.igng.tokenmonitor.android.R.string.probe_alerts), "account/demo" to activity.getString(com.igng.tokenmonitor.android.R.string.probe_credentials),
      "settings" to "显示货币", "widgets" to "固定到桌面"
    )) {
      compose.runOnIdle {
        // This fixture is independent of the live VM. Project its selected account just as the deep link does.
        state = state.copy(accountEditorTarget = route.takeIf { it.startsWith("account/") }?.substringAfter('/'))
        destination = route
      }
      compose.waitUntil(12000) {
        destination == null && compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
      }
    }
  }
}
