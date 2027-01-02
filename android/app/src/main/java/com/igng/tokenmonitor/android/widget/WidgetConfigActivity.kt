package com.igng.tokenmonitor.android.widget

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.local.UserPreferencesStore
import com.igng.tokenmonitor.android.ui.mochi.MochiSurface
import com.igng.tokenmonitor.android.ui.mochi.WidgetSetup
import dagger.hilt.android.AndroidEntryPoint
import ui.feice.mochi.utils.mochiEnableEdgeToEdge
import javax.inject.Inject

/**
 * Shared configure screen for all five providers. The launcher launches it
 * explicitly on first placement and (on Android 12+) from "Edit"; it must return
 * the appWidgetId in RESULT_OK or the host discards the card.
 */
@AndroidEntryPoint
class WidgetConfigActivity : ComponentActivity() {
  @Inject lateinit var preferences: UserPreferencesStore
  @Inject lateinit var widgetPreferences: WidgetPreferencesStore
  @Inject lateinit var snapshotStore: WidgetSnapshotStore

  override fun onCreate(savedInstanceState: Bundle?) {
    mochiEnableEdgeToEdge()
    super.onCreate(savedInstanceState)
    val widgetId = intent?.extras?.getInt(
      AppWidgetManager.EXTRA_APPWIDGET_ID,
      AppWidgetManager.INVALID_APPWIDGET_ID
    ) ?: AppWidgetManager.INVALID_APPWIDGET_ID
    val kind = if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
      null
    } else {
      WidgetRegistry.kindForWidget(this, widgetId)
    }
    if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID || kind == null) {
      android.widget.Toast.makeText(this, R.string.widget_config_missing_id, android.widget.Toast.LENGTH_SHORT).show()
      setResult(RESULT_CANCELED)
      finish()
      return
    }

    // Android's contract: until the user presses 完成, a back/cancel must not
    // leave an unconfigured card behind.
    setResult(RESULT_CANCELED)

    setContent {
      val prefs by preferences.preferences.collectAsStateWithLifecycle()
      MochiSurface(prefs) {
        WidgetSetup(
          kind,
          prefs,
          remember { snapshotStore.read() },
          remember { widgetPreferences.trendMetric(widgetId) },
          remember { widgetPreferences.selectedAccountIds(widgetId) },
          onCancel = { finish() },
          onSave = { metric, accounts, hide ->
            widgetPreferences.setTrendMetric(widgetId, metric)
            widgetPreferences.setSelectedAccountIds(widgetId, accounts)
            preferences.setWidgetHideCost(hide)
            runCatching { WidgetRenderer.updateAll(this) }
            complete(widgetId)
          }
        )
      }
    }
  }

  private fun complete(widgetId: Int) {
    runCatching { WidgetRenderer.updateWidget(this, widgetId) }
    // The host normally follows configure with onUpdate, but a launcher is
    // not required to; scheduling here is what guarantees the first poll.
    WidgetRefreshScheduler.ensureScheduled(this)
    WidgetRefreshScheduler.refreshNow(this)
    setResult(
      RESULT_OK,
      Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
    )
    finish()
  }
}
