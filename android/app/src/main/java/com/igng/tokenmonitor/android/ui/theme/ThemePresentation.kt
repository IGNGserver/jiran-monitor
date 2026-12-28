package com.igng.tokenmonitor.android.ui.theme

import android.content.Context
import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.navigation.NavBackStackEntry
import com.igng.tokenmonitor.android.data.local.ThemeSeedId
import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import com.igng.tokenmonitor.android.ui.Destination
import com.igng.tokenmonitor.android.ui.components.MaterialComponents
import com.igng.tokenmonitor.android.ui.components.TrendMetric
import com.igng.tokenmonitor.android.ui.core.LateralArrival

/** Extra scroll padding for a floating bar. A rail or a measured sibling consumes its own space. */
internal val LocalFloatingNavigationInset = compositionLocalOf { 0.dp }

/** The widget worker and seed previews only read [scheme]. Providers run in composition. */
internal class ThemeEnvironment(
  val scheme: ColorScheme,
  val provide: @Composable (motionEnabled: Boolean, content: @Composable () -> Unit) -> Unit
)

/** A page receives the same facts and action in the main pane and the detail companion. */
internal class DevicesPage(
  val devices: List<DeviceDto>,
  val online: List<DeviceDto>,
  val isLoading: Boolean,
  val selectedDevice: String?,
  val openDevice: (String) -> Unit
)

/** A null arrival means a drill-down or return. The host enforces reduced motion. */
internal class RouteTransitions(
  val enter: AnimatedContentTransitionScope<NavBackStackEntry>.(arrival: LateralArrival?, pop: Boolean) -> EnterTransition,
  val exit: (tabSwitch: Boolean, pop: Boolean) -> ExitTransition
)

/** Optional renderers leave the existing screen or chart in place when omitted. */
internal data class ThemePresentation(
  val components: MaterialComponents,
  val environment: (Context, ThemeSeedId, Boolean) -> ThemeEnvironment,
  val transitions: @Composable () -> RouteTransitions,
  val snackbar: @Composable (SnackbarHostState) -> Unit = { SnackbarHost(it) },
  val compactNavigation: (@Composable (
    route: String?, showBar: Boolean, select: (Destination) -> Unit, content: @Composable () -> Unit
  ) -> Unit)? = null,
  val devices: (@Composable (DevicesPage) -> Unit)? = null,
  val dailyTrend: (@Composable (List<HistoryDayDto>, TrendMetric, Modifier) -> Unit)? = null,
  val navigationIcon: (@Composable (Destination, Boolean) -> Unit)? = null,
  val wideNavigation: (@Composable (
    route: String?, expanded: Boolean, select: (Destination) -> Unit, content: @Composable () -> Unit
  ) -> Unit)? = null,
  val pages: ThemePages? = null
)
