package com.igng.tokenmonitor.android

import com.igng.tokenmonitor.android.ui.theme.installedFrontends
import com.igng.tokenmonitor.android.ui.more.StyleShortcutDialog
import com.igng.tokenmonitor.android.ui.mochi.MochiStyleShortcutDialog
import com.igng.tokenmonitor.android.ui.mochi.MochiSurface
import ui.feice.mochi.utils.mochiEnableEdgeToEdge
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.igng.tokenmonitor.android.data.local.ThemeMode
import com.igng.tokenmonitor.android.data.local.UserPreferencesStore
import com.igng.tokenmonitor.android.ui.TokenMonitorApp
import com.igng.tokenmonitor.android.ui.LocalChooseStyle
import com.igng.tokenmonitor.android.ui.LocalSelectStyle
import com.igng.tokenmonitor.android.ui.LocalStyleHandoff
import com.igng.tokenmonitor.android.ui.StyleHandoff
import com.igng.tokenmonitor.android.ui.handoffAfterSave
import com.igng.tokenmonitor.android.ui.haptics.LocalHapticsMode
import com.igng.tokenmonitor.android.ui.theme.JiranTheme
import com.igng.tokenmonitor.android.widget.WidgetIntents
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

private const val CHOOSE_STYLE = "com.igng.tokenmonitor.android.CHOOSE_STYLE"

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
  @Inject lateinit var preferencesStore: UserPreferencesStore

  // A widget's whole-card click carries a destination route. `launchMode` is
  // singleTop so an already-running app receives onNewIntent instead of stacking
  // a second task; the value is consumed once by the NavHost.
  private var choosingStyle by mutableStateOf(false)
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
    val mochi = installedFrontends.resolve(UserPreferencesStore.startupStyle(this)).isMochi
    if (mochi) mochiEnableEdgeToEdge()
    super.onCreate(savedInstanceState)
    choosingStyle = savedInstanceState?.getBoolean("choosingStyle") ?: (intent?.action == CHOOSE_STYLE)
    // A saved null also means consumed. Android may supply the original intent again.
    widgetDestination = if (savedInstanceState?.containsKey("pendingDestination") == true)
      savedInstanceState.getString("pendingDestination") else destination(intent)
    handoff = StyleHandoff(savedInstanceState?.getString("styleHandoff"))
    setContent {
      val prefs by preferencesStore.preferences.collectAsStateWithLifecycle()
      if (installedFrontends.resolve(prefs.componentStyleId).isMochi != mochi) {
        LaunchedEffect(Unit) {
          changingFrontend = true
          recreate()
        }
        return@setContent
      }
      // Launcher shortcuts may open before the user has ever connected a Hub.
      // No style ID is accepted from another process. Selection requires a tap.
      val select: (String) -> Unit = {
        choosingStyle = false
        if (handoff.editingCredentials && installedFrontends.resolve(it).isMochi != mochi) {
          android.widget.Toast.makeText(this, "请先保存或取消账户编辑，再切换界面。", android.widget.Toast.LENGTH_LONG).show()
        } else preferencesStore.setComponentStyle(it)
      }
      val workspace: @androidx.compose.runtime.Composable () -> Unit = {
        CompositionLocalProvider(
          LocalHapticsMode provides prefs.hapticsMode,
          LocalSelectStyle provides select,
          LocalChooseStyle provides { choosingStyle = true },
          LocalStyleHandoff provides handoff
        ) {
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
      if (mochi) {
        MochiSurface(prefs, constrainToPane = false) {
          workspace()
          if (choosingStyle) MochiStyleShortcutDialog(select) { choosingStyle = false }
        }
        return@setContent
      }
      // Edge-to-edge is re-asserted rather than set once in onCreate, because the
      // client can now pin dark-on-a-light-system (or the reverse) independently of
      // the platform.  `enableEdgeToEdge()` defaults to *auto*, which follows the
      // system, so a pinned mode would have left light status-bar glyphs on a dark
      // page.  The resolved value comes from the same rule `JiranTheme` uses.
      val dark = when (prefs.themeMode) {
        ThemeMode.Light -> false
        ThemeMode.Dark -> true
        // The same source of truth `JiranTheme` uses, so the glyphs can
        // never disagree with the surface they sit on.
        ThemeMode.System -> isSystemInDarkTheme()
      }
      LaunchedEffect(dark) {
        enableEdgeToEdge(
          statusBarStyle = if (dark) SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
          else SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT),
          navigationBarStyle = if (dark) SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
          else SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT)
        )
      }
      JiranTheme(prefs.themeSeed, prefs.themeMode, prefs.reduceMotionMode, prefs.componentStyleId) {
        workspace()
        if (choosingStyle) StyleShortcutDialog(select) { choosingStyle = false }
      }
    }
  }

  private var changingFrontend = false
  private lateinit var handoff: StyleHandoff

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putBoolean("choosingStyle", choosingStyle)
    outState.putString("pendingDestination", widgetDestination)
    outState.putString("styleHandoff",
      handoffAfterSave(widgetDestination, changingFrontend, handoff.current, handoff.resume))
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    choosingStyle = intent.action == CHOOSE_STYLE
    // A one-shot chooser is not a navigation destination. Keep the original
    // launch identity and any pending widget or notification across recreation.
    if (choosingStyle) return
    setIntent(intent)
    destination(intent)?.let {
      handoff.resume = null
      widgetDestination = it
    }
  }
}
