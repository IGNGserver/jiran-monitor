@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.igng.tokenmonitor.android.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.animation.*
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import com.igng.tokenmonitor.android.ui.theme.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.compose.currentStateAsState
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import android.net.Uri
import com.igng.tokenmonitor.android.ui.analytics.AnalyticsScreen
import com.igng.tokenmonitor.android.ui.analytics.ClientDetailScreen
import com.igng.tokenmonitor.android.ui.analytics.ModelCompareScreen
import com.igng.tokenmonitor.android.ui.analytics.ModelDetailScreen
import com.igng.tokenmonitor.android.ui.components.LocalDisplayFx
import com.igng.tokenmonitor.android.ui.components.DisplayFx
import com.igng.tokenmonitor.android.ui.devices.DeviceDetailScreen
import com.igng.tokenmonitor.android.ui.devices.DevicesScreen
import com.igng.tokenmonitor.android.ui.more.AccountsScreen
import com.igng.tokenmonitor.android.ui.more.SubscriptionsScreen
import com.igng.tokenmonitor.android.ui.more.MoreHubScreen
import com.igng.tokenmonitor.android.ui.more.PricingScreen
import com.igng.tokenmonitor.android.ui.more.ProjectsScreen
import com.igng.tokenmonitor.android.ui.more.SessionDetailScreen
import com.igng.tokenmonitor.android.ui.more.SessionsScreen
import com.igng.tokenmonitor.android.ui.more.SettingsScreen
import com.igng.tokenmonitor.android.ui.more.StatusScreen
import com.igng.tokenmonitor.android.ui.overview.OverviewScreen
import com.igng.tokenmonitor.android.ui.update.canInstallPackages
import com.igng.tokenmonitor.android.ui.update.launchApkInstaller
import com.igng.tokenmonitor.android.ui.widgets.WidgetsScreen
import com.igng.tokenmonitor.android.widget.WidgetRefreshScheduler
import com.igng.tokenmonitor.android.widget.WidgetRenderer
import androidx.compose.animation.AnimatedContentTransitionScope.SlideDirection
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import com.igng.tokenmonitor.android.ui.core.LateralArrival
import com.igng.tokenmonitor.android.ui.core.NavMotion
import com.igng.tokenmonitor.android.ui.theme.motionEnabled

@Composable
fun TokenMonitorApp(
  hubViewModel: HubViewModel = hiltViewModel(),
  connectionViewModel: ConnectionViewModel = hiltViewModel(),
  preferencesViewModel: PreferencesViewModel = hiltViewModel(),
  updateViewModel: UpdateViewModel = hiltViewModel(),
  initialDestination: String? = null,
  onDestinationConsumed: () -> Unit = {}
) {
  val navController = rememberNavController()
  val hubState by hubViewModel.state.collectAsStateWithLifecycle()
  // Pause the live stream while the app is backgrounded.
  ActivityForegroundEffect { foreground -> hubViewModel.setForeground(foreground) }
  val connectionState by connectionViewModel.state.collectAsStateWithLifecycle()
  val prefs by preferencesViewModel.preferences.collectAsStateWithLifecycle()
  val context = LocalContext.current
  val updateState by updateViewModel.state.collectAsStateWithLifecycle()
  val lifecycleState by LocalLifecycleOwner.current.lifecycle.currentStateAsState()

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
    prefs.couiPaletteId,
    prefs.themeMode,
    prefs.currency,
    prefs.componentStyleId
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
  val snackbarHost = remember { SnackbarHostState() }
  val navBackStack by navController.currentBackStackEntryAsState()
  val destinationRoute = navBackStack?.destination?.route
  val currentRoute = destinationRoute
  val colors = MaterialTheme.colorScheme

  // A live stream retries on its own every few seconds, so the same transient
  // failure is re-reported on every frame while a screen the user is reading sits
  // under the toast. Remember the last message shown and skip an immediate repeat;
  // a *different* failure still surfaces, and the ViewModel still clears the state.
  var lastShownError by remember { mutableStateOf<String?>(null) }
  LaunchedEffect(hubState.error) {
    val message = hubState.error ?: return@LaunchedEffect
    hubViewModel.dismissError()
    if (message != lastShownError) {
      lastShownError = message
      snackbarHost.showSnackbar(message)
    }
  }
  LaunchedEffect(connectionState.message) {
    connectionState.message?.let { snackbarHost.showSnackbar(it) }
  }

  val navigateHome: () -> Unit = {
    navController.navigate("overview") {
      popUpTo(navController.graph.findStartDestination().id) { saveState = true }
      launchSingleTop = true
      restoreState = true
    }
  }

  val selectDestination: (Destination) -> Unit = { destination ->
    navController.navigate(destination.route) {
      popUpTo(navController.graph.findStartDestination().id) { saveState = true }
      launchSingleTop = true
      restoreState = true
    }
  }

  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val displayFx = remember(prefs.currency, hubState.rates) {
    DisplayFx(currency = prefs.currency.code, rates = hubState.rates)
  }
  CompositionLocalProvider(LocalDisplayFx provides displayFx) {
    val screen: @Composable (@Composable () -> Unit) -> Unit = { body ->
      Scaffold(
        containerColor = coui?.pageBackground ?: colors.surface,
        contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0),
        snackbarHost = {
          if (coui != null) {
            val bottomClearance = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiBottomClearance.current
            val navInset = if (bottomClearance <= 0.dp) Modifier.navigationBarsPadding() else Modifier
            SnackbarHost(
              hostState = snackbarHost,
              modifier = Modifier
                .then(navInset)
                .padding(start = 16.dp, end = 16.dp, bottom = bottomClearance + 12.dp)
            ) { data ->
              Snackbar(
                snackbarData = data,
                shape = CircleShape,
                containerColor = if (coui.isDark) Color(0xFF2C2C2E) else Color(0xFF242426),
                contentColor = Color.White,
                actionColor = coui.primaryText,
                dismissActionContentColor = Color.White.copy(alpha = 0.72f)
              )
            }
          } else {
            SnackbarHost(snackbarHost)
          }
        }
      ) { padding -> Box(Modifier.fillMaxSize().padding(padding)) { body() } }
    }
    when {
      connectionState.loading -> Box(
        Modifier.fillMaxSize().background(coui?.pageBackground ?: colors.background),
        contentAlignment = Alignment.Center
      ) {
        com.igng.tokenmonitor.android.ui.components.Busy()
      }
      !connectionState.configured -> screen {
        WelcomeScreen(connectionState, connectionViewModel, hubViewModel::onConnectionChanged)
      }
      else -> AdaptiveNavigation(currentRoute, selectDestination) {
        screen {
          AppNavHost(navController, hubState, connectionState, hubViewModel, connectionViewModel,
            updateViewModel, navigateHome, selectDestination, initialDestination, onDestinationConsumed,
            Modifier.fillMaxSize())
        }
      }
    }
  }
}

@Composable
private fun AppNavHost(
  navController: NavHostController,
  hubState: HubUiState,
  connectionState: ConnectionUiState,
  hubViewModel: HubViewModel,
  connectionViewModel: ConnectionViewModel,
  updateViewModel: UpdateViewModel,
  navigateHome: () -> Unit,
  selectDestination: (Destination) -> Unit,
  initialDestination: String?,
  onDestinationConsumed: () -> Unit,
  modifier: Modifier = Modifier
) {
  // Read the flag here: the transition lambdas below are not composable scope,
  // so a CompositionLocal cannot be read from inside them.
  val motion = motionEnabled()
  val isCoui = com.igng.tokenmonitor.android.ui.theme.coui.LocalIsCouiStyle.current
  val couiEase = remember { CubicBezierEasing(0.2f, 0f, 0f, 1f) }
  val scheme = MaterialTheme.motionScheme
  val effect = scheme.fastEffectsSpec<Float>()
  val move = scheme.defaultSpatialSpec<androidx.compose.ui.unit.IntOffset>()
  // The bar's order is the direction policy's input, so it is taken from the one
  // place that declares the bar rather than from a Set whose iteration order is
  // not part of its contract.
  val tabRoutes = remember { Destinations.all.map { it.route } }
  NavHost(
    navController = navController,
    startDestination = "overview",
    modifier = modifier,
    enterTransition = {
      val from = initialState.destination.route
      val to = targetState.destination.route
      when {
        !motion -> EnterTransition.None
        isCoui && NavMotion.isTabSwitch(from, to, tabRoutes) -> fadeIn(tween(180))
        isCoui -> slideInHorizontally(tween(340, easing = couiEase)) { it }
        NavMotion.isTabSwitch(from, to, tabRoutes) ->
          slideIntoContainer(NavMotion.tabArrival(from, to, tabRoutes).toSlideDirection(), move, initialOffset = { it / 10 }) + fadeIn(effect)
        else -> fadeIn(effect) + slideInVertically(move) { it / 14 }
      }
    },
    exitTransition = {
      val from = initialState.destination.route
      val to = targetState.destination.route
      when {
        !motion -> ExitTransition.None
        isCoui && NavMotion.isTabSwitch(from, to, tabRoutes) -> fadeOut(tween(140))
        isCoui -> slideOutHorizontally(tween(340, easing = couiEase)) { -it / 4 } +
          fadeOut(tween(260, easing = couiEase), targetAlpha = 0.85f)
        else -> fadeOut(effect)
      }
    },
    popEnterTransition = {
      val from = initialState.destination.route
      val to = targetState.destination.route
      when {
        !motion -> EnterTransition.None
        isCoui && NavMotion.isTabSwitch(from, to, tabRoutes) -> fadeIn(tween(180))
        isCoui -> slideInHorizontally(tween(320, easing = couiEase)) { -it / 4 } +
          fadeIn(tween(240, easing = couiEase), initialAlpha = 0.85f)
        NavMotion.isTabSwitch(from, to, tabRoutes) ->
          slideIntoContainer(NavMotion.tabArrival(from, to, tabRoutes).toSlideDirection(), move, initialOffset = { it / 10 }) + fadeIn(effect)
        else -> fadeIn(effect)
      }
    },
    popExitTransition = {
      val from = initialState.destination.route
      val to = targetState.destination.route
      when {
        !motion -> ExitTransition.None
        isCoui && NavMotion.isTabSwitch(from, to, tabRoutes) -> fadeOut(tween(140))
        isCoui -> slideOutHorizontally(tween(320, easing = couiEase)) { it }
        else -> fadeOut(effect)
      }
    }
  ) {
    composable("overview") {
      Workspace("overview", hubState, navController, hubViewModel) {
        OverviewScreen(
          state = hubState,
          onRefresh = hubViewModel::refreshAll,
          onOpenAnalytics = { selectDestination(Destinations.all.first { it.route == "analytics" }) },
          onOpenTrends = { navController.navigate("analytics/trends") },
          onOpenDevices = { selectDestination(Destinations.all.first { it.route == "devices" }) },
          onOpenSettings = { navController.navigate("settings") },
          onSelectPeriod = hubViewModel::setAnalyticsPeriod,
          onOpenLimits = { navController.navigate("status") },
          onOpenClient = { id -> navController.navigate("client/${Uri.encode(id)}?fleet=true") },
          onOpenModel = { id -> navController.navigate("model/${Uri.encode(id)}?fleet=true") },
          hubViewModel = hubViewModel
        )
      }
    }
    composable("analytics") {
      Workspace("analytics", hubState, navController, hubViewModel) {
        AnalyticsScreen(state = hubState, viewModel = hubViewModel, navController = navController)
      }
    }
    composable("analytics/trends") {
      Workspace("analytics/trends", hubState, navController, hubViewModel) {
        AnalyticsScreen(state = hubState, viewModel = hubViewModel, navController = navController, initialTab = 2)
      }
    }
    composable("analytics/models") {
      Workspace("analytics/models", hubState, navController, hubViewModel) {
        AnalyticsScreen(state = hubState, viewModel = hubViewModel, navController = navController, initialTab = 1)
      }
    }
    composable("models/compare") {
      Workspace("models/compare", hubState, navController, hubViewModel) {
        ModelCompareScreen(
          state = hubState,
          onBack = { navController.popBackStack() },
          onRemoveModel = hubViewModel::toggleModelComparison,
          onClearAll = hubViewModel::clearModelComparison,
          onOpenModel = { id -> navController.navigate("model/${Uri.encode(id)}") },
          onHome = navigateHome
        )
      }
    }
    composable("devices") {
      Workspace("devices", hubState, navController, hubViewModel) {
        DevicesScreen(hubState.devices, navController, isLoading = hubState.isLoading)
      }
    }
    composable("more") {
      Workspace("more", hubState, navController, hubViewModel) {
        MoreHubScreen(navController, hubState, hubViewModel)
      }
    }
    composable("sessions") {
      Workspace("sessions", hubState, navController, hubViewModel) {
        SessionsScreen(
          state = hubState,
          onOpen = { key -> navController.navigate("session/${Uri.encode(key)}") },
          onBack = { navController.popBackStack() },
          onHome = navigateHome,
          onEnsureSessions = { hubViewModel.refreshSessions() },
          onRetrySessions = { hubViewModel.refreshSessions() }
        )
      }
    }
    composable("status") {
      Workspace("status", hubState, navController, hubViewModel) {
        StatusScreen(
          stats = hubState.stats,
          onManage = { navController.navigate("accounts") },
          onOpenDevice = { id -> navController.navigate("device/${Uri.encode(id)}") },
          onHome = navigateHome
        )
      }
    }
    composable("projects") {
      Workspace("projects", hubState, navController, hubViewModel) {
        ProjectsScreen(
          state = hubState,
          onBack = { navController.popBackStack() },
          onEnsureDevice = hubViewModel::refreshDeviceDetail,
          onEnsureRange = hubViewModel::retryScopeRange,
          onHome = navigateHome
        )
      }
    }
    composable("accounts") {
      Workspace("accounts", hubState, navController, hubViewModel) {
        AccountsScreen(
          state = hubState,
          viewModel = hubViewModel,
          onBack = { navController.popBackStack() },
          onHome = navigateHome
        )
      }
    }
    composable("subscriptions") {
      Workspace("subscriptions", hubState, navController, hubViewModel) {
        SubscriptionsScreen(
          state = hubState,
          viewModel = hubViewModel,
          onBack = { navController.popBackStack() },
          onHome = navigateHome
        )
      }
    }
    composable("pricing") {
      Workspace("pricing", hubState, navController, hubViewModel) {
        PricingScreen(
          state = hubState,
          viewModel = hubViewModel,
          onBack = { navController.popBackStack() },
          onHome = navigateHome
        )
      }
    }
    composable("settings") {
      Workspace("settings", hubState, navController, hubViewModel) {
        SettingsScreen(
          state = connectionState,
          viewModel = connectionViewModel,
          // Saving a connection must reset Hub-derived state: restartRealtime
          // alone kept the previous Hub's stats/devices/history on screen.
          restartRealtime = hubViewModel::onConnectionChanged,
          hubRates = hubState.rates,
          hubRatesDate = hubState.ratesDate,
          updateViewModel = updateViewModel,
          onHome = navigateHome,
          onBack = {
            if (!navController.popBackStack()) {
              navController.navigate("overview") { launchSingleTop = true }
            }
          }
        )
      }
    }
    composable("widgets") {
      Workspace("widgets", hubState, navController, hubViewModel) {
        WidgetsScreen(
          onBack = {
            if (!navController.popBackStack()) {
              navController.navigate("overview") { launchSingleTop = true }
            }
          },
          onHome = navigateHome
        )
      }
    }
    composable("session/{key}") { backStack ->
      Workspace("session/{key}", hubState, navController, hubViewModel) {
        SessionDetailScreen(
          state = hubState,
          key = backStack.arguments?.getString("key").orEmpty(),
          onBack = { navController.popBackStack() },
          onOpenModel = { id -> navController.navigate("model/${Uri.encode(id)}") },
          onHome = navigateHome
        )
      }
    }
    composable("device/{id}") { backStack ->
      Workspace("device/{id}", hubState, navController, hubViewModel) {
        val id = backStack.arguments?.getString("id").orEmpty()
        DeviceDetailScreen(
          device = hubState.devices.firstOrNull { it.deviceId == id },
          onBack = { navController.popBackStack() },
          onHome = navigateHome,
          hubState = hubState,
          canManage = hubState.authorization?.authenticated == true,
          onRenameDevice = hubViewModel::renameDevice,
          onDeleteDevice = hubViewModel::deleteDevice,
          detail = hubState.deviceDetails[id],
          detailLoading = hubState.deviceDetailLoading && hubState.deviceDetailStatusId == id,
          detailError = hubState.deviceDetailError.takeIf { hubState.deviceDetailStatusId == id },
          detailSupported = hubState.authorization?.capabilities?.deviceDetail == true,
          onRetryDetail = { hubViewModel.refreshDeviceDetail(id) }
        )
        // Ask for the device's own history once, when the page opens.
        LaunchedEffect(id) {
          if (hubState.authorization?.authenticated == true) {
            hubViewModel.refreshDeviceHistory(id)
          }
        }
        // And its full periods (session archive + client×model grain), which the
        // first-paint summary omits.
        LaunchedEffect(id) {
          if (hubState.authorization?.capabilities?.deviceDetail == true) {
            hubViewModel.refreshDeviceDetail(id)
          }
        }
      }
    }
    composable(
      "client/{id}?fleet={fleet}",
      arguments = listOf(androidx.navigation.navArgument("fleet") {
        type = androidx.navigation.NavType.BoolType
        defaultValue = false
      })
    ) { backStack ->
      val fleet = backStack.arguments?.getBoolean("fleet") == true
      val detailState = if (fleet) hubState.copy(deviceFilter = null) else hubState
      Workspace("client/{id}", detailState, navController, hubViewModel) {
        val id = backStack.arguments?.getString("id").orEmpty()
        ClientDetailScreen(
          clientId = id,
          state = detailState,
          onBack = { navController.popBackStack() },
          onOpenModel = { modelId -> navController.navigate("model/${Uri.encode(modelId)}?fleet=$fleet") },
          onHome = navigateHome
        )
      }
    }
    composable(
      "model/{id}?fleet={fleet}",
      arguments = listOf(androidx.navigation.navArgument("fleet") {
        type = androidx.navigation.NavType.BoolType
        defaultValue = false
      })
    ) { backStack ->
      val fleet = backStack.arguments?.getBoolean("fleet") == true
      val detailState = if (fleet) hubState.copy(deviceFilter = null) else hubState
      Workspace("model/{id}", detailState, navController, hubViewModel) {
        val id = backStack.arguments?.getString("id").orEmpty()
        ModelDetailScreen(
          modelId = id,
          state = detailState,
          onBack = { navController.popBackStack() },
          onOpenSession = { key -> navController.navigate("session/${Uri.encode(key)}") },
          onOpenClient = { clientId -> navController.navigate("client/${Uri.encode(clientId)}?fleet=$fleet") },
          onToggleComparison = hubViewModel::toggleModelComparison,
          onOpenCompare = { navController.navigate("models/compare") },
          onHome = navigateHome
        )
      }
    }
  }

  // A widget tap carries a route, not a deep link URI. Apply it only once the
  // NavHost has installed its graph; before that there is no destination table.
  LaunchedEffect(initialDestination) {
    val route = initialDestination ?: return@LaunchedEffect
    if (route in WIDGET_DESTINATIONS) {
      navController.navigate(route) { launchSingleTop = true }
    }
    onDestinationConsumed()
  }
}

private val WIDGET_DESTINATIONS = setOf(
  "overview",
  "analytics",
  "analytics/models",
  "analytics/trends",
  "status",
  "settings",
  "widgets"
)

/**
 * Maps the bar's direction policy onto the transition's own side vocabulary.  The
 * policy is plain Kotlin (and JVM-tested) in `ui/core/NavMotion.kt`; this is the one
 * place it becomes a Compose slide direction, so the two cannot drift apart.
 */
private fun LateralArrival.toSlideDirection(): SlideDirection = when (this) {
  LateralArrival.FromStart -> SlideDirection.Start
  LateralArrival.FromEnd -> SlideDirection.End
}
