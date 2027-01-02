package com.igng.tokenmonitor.android.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.compose.currentStateAsState
import androidx.lifecycle.viewmodel.compose.viewModel
import com.igng.tokenmonitor.android.data.model.supportsAccountProbes
import com.igng.tokenmonitor.android.ui.mochi.MochiWorkspace
import com.igng.tokenmonitor.android.ui.mochi.TabletopSummary
import com.igng.tokenmonitor.android.ui.update.canInstallPackages
import com.igng.tokenmonitor.android.ui.update.launchApkInstaller
import com.igng.tokenmonitor.android.widget.WidgetRefreshScheduler
import com.igng.tokenmonitor.android.widget.WidgetRenderer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext

@Composable
fun TokenMonitorApp(
  hubViewModel: HubViewModel = viewModel(),
  connectionViewModel: ConnectionViewModel = viewModel(),
  preferencesViewModel: PreferencesViewModel = viewModel(),
  updateViewModel: UpdateViewModel = viewModel(),
  initialDestination: String? = null,
  onDestinationConsumed: () -> Unit = {}
) {
  val hubState by hubViewModel.state.collectAsStateWithLifecycle()
  // Pause the live stream while the app is backgrounded.
  ActivityForegroundEffect { foreground -> hubViewModel.setForeground(foreground) }
  val connectionState by connectionViewModel.state.collectAsStateWithLifecycle()
  val prefs by preferencesViewModel.preferences.collectAsStateWithLifecycle()
  val context = LocalContext.current
  val updateState by updateViewModel.state.collectAsStateWithLifecycle()
  val lifecycleState by LocalLifecycleOwner.current.lifecycle.currentStateAsState()

  val watchAccounts = connectionState.configured && !connectionState.loading &&
    lifecycleState == Lifecycle.State.RESUMED && hubState.authorization.supportsAccountProbes
  LaunchedEffect(watchAccounts) {
    if (!watchAccounts) return@LaunchedEffect
    while (isActive) {
      hubViewModel.pollAccountAlerts()
      delay(30_000)
    }
  }
  LaunchedEffect(watchAccounts, hubState.accountAlerts) {
    if (watchAccounts) withContext(Dispatchers.IO) {
      AccountNotifications.publish(context, hubState.accountAlerts)
    }
  }

  // The installer is launched here, at the app root, so navigating away from
  // Settings does not strand a finished download. Background launches are
  // blocked by the platform, so an update that finishes in the background waits
  // for the next RESUMED state instead of being reported as "up to date".
  LaunchedEffect(updateState.installUri, lifecycleState) {
    val pending = updateState.installUri ?: return@LaunchedEffect
    if (!lifecycleState.isAtLeast(Lifecycle.State.RESUMED)) return@LaunchedEffect
    if (!canInstallPackages(context)) {
      updateViewModel.onInstallPermissionRequired()
    } else if (launchApkInstaller(context, pending)) {
      updateViewModel.onInstallerLaunched()
    } else {
      updateViewModel.onInstallerLaunchFailed()
    }
  }
  LaunchedEffect(updateState.needsInstallPermission, lifecycleState) {
    if (!updateState.needsInstallPermission) return@LaunchedEffect
    if (!lifecycleState.isAtLeast(Lifecycle.State.RESUMED)) return@LaunchedEffect
    if (canInstallPackages(context)) updateViewModel.onInstallPermissionGranted()
  }
  // Widget work is scheduled only while at least one card exists. Doing this on
  // every relevant preference change also repaints the cards when the user picks
  // a new accent / dark mode / currency, instead of waiting for the next poll.
  LaunchedEffect(
    prefs.widgetRefreshMinutes,
    prefs.widgetHideCost,
    prefs.themeSeed,
    prefs.themeMode,
    prefs.currency
  ) {
    withContext(Dispatchers.IO) {
      runCatching {
        WidgetRefreshScheduler.ensureScheduled(context)
        WidgetRenderer.updateAll(context)
      }
    }
  }
  // A currency change needs a new rate in the snapshot, not just a repaint;
  // otherwise the card would keep printing the previous symbol until the poll.
  LaunchedEffect(prefs.currency) {
    hubViewModel.publishWidgetsNow()
  }

  FoldSafeArea(
    content = {
      MochiWorkspace(
        hubState,
        hubViewModel,
        connectionState,
        connectionViewModel,
        prefs,
        preferencesViewModel,
        updateViewModel,
        initialDestination,
        onDestinationConsumed
      )
    },
    supporting = {
      if (connectionState.configured) {
        TabletopSummary(hubState, prefs)
      }
    }
  )
}

internal val WIDGET_DESTINATIONS = setOf(
  "accounts",
  "overview",
  "analytics",
  "analytics/models",
  "analytics/trends",
  "status",
  "settings",
  "widgets"
)
