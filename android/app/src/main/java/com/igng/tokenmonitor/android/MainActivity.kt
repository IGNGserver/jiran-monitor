package com.igng.tokenmonitor.android

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.igng.tokenmonitor.android.data.local.UserPreferencesStore
import com.igng.tokenmonitor.android.ui.TokenMonitorApp
import com.igng.tokenmonitor.android.ui.haptics.LocalHapticsMode
import com.igng.tokenmonitor.android.ui.mochi.MochiSurface
import com.igng.tokenmonitor.android.widget.WidgetIntents
import dagger.hilt.android.AndroidEntryPoint
import ui.feice.mochi.utils.mochiEnableEdgeToEdge
import javax.inject.Inject

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
  @Inject lateinit var preferencesStore: UserPreferencesStore

  // A widget's whole-card click carries a destination route. `launchMode` is
  // singleTop so an already-running app receives onNewIntent instead of stacking
  // a second task; the value is consumed once by MochiWorkspace.
  private var widgetDestination by mutableStateOf<String?>(null)

  private fun destination(intent: Intent?): String? {
    val uri = intent?.data
    if (uri?.scheme == "jiran") return when (uri.host) {
      "quota" -> "status"
      "accounts", "fingerprints" -> uri.host
      else -> null
    }
    return intent?.getStringExtra(WidgetIntents.EXTRA_DESTINATION)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    mochiEnableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // A saved null also means consumed. Android may supply the original intent again.
    widgetDestination = if (savedInstanceState?.containsKey("pendingDestination") == true)
      savedInstanceState.getString("pendingDestination") else destination(intent)
    setContent {
      val prefs by preferencesStore.preferences.collectAsStateWithLifecycle()
      MochiSurface(prefs, constrainToPane = false) {
        CompositionLocalProvider(LocalHapticsMode provides prefs.hapticsMode) {
          TokenMonitorApp(
            initialDestination = widgetDestination,
            onDestinationConsumed = {
              widgetDestination = null
              // A rotation recreates the activity from the original intent; without
              // removing the route it would navigate again on every recreation.
              intent?.data = null
              intent?.removeExtra(WidgetIntents.EXTRA_DESTINATION)
            }
          )
        }
      }
    }
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putString("pendingDestination", widgetDestination)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    destination(intent)?.let { widgetDestination = it }
  }
}
