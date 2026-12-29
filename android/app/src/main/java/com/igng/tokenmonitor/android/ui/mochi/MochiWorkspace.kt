package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.Dp
import com.igng.tokenmonitor.android.ui.*
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.basic.*
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.theme.MochiTheme
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.ui.res.stringResource
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.validAccountId
import com.igng.tokenmonitor.android.data.model.supportsAccountProbes
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.igng.tokenmonitor.android.data.local.UserPreferences
import com.igng.tokenmonitor.android.ui.components.DisplayFx
import com.igng.tokenmonitor.android.ui.components.LocalDisplayFx
import ui.feice.mochi.icons.MochiLucideIcon

private val tabs = listOf(
  Triple("overview", "总览", "house"),
  Triple("analytics", "分析", "chart-no-axes-combined"),
  Triple("accounts", "账户", "wallet"),
  Triple("devices", "设备", "monitor-smartphone"),
  Triple("more", "管理", "layout-grid")
)

internal fun routeFor(kind: String, id: String, fleet: Boolean = false) =
  "$kind/${Uri.encode(id)}" + if (fleet) "?fleet=true" else ""

@Composable
internal fun MochiWorkspace(
  state: HubUiState, hub: HubViewModel, connection: ConnectionUiState, connect: ConnectionViewModel,
  prefs: UserPreferences, preferences: PreferencesViewModel, updates: UpdateViewModel,
  initial: String?, consumed: () -> Unit
) {
  val toast = rememberMochiToastState()
  var previous by remember { mutableStateOf<String?>(null) }
  LaunchedEffect(connection.configured, connection.message) {
    if (connection.configured && !connection.message.isNullOrBlank()) toast.show(connection.message)
  }
  LaunchedEffect(state.error) {
    val error = state.error ?: return@LaunchedEffect
    if (error != previous) toast.show(error)
    previous = error
    hub.dismissError()
  }
  val fx = remember(prefs.currency, state.rates) { DisplayFx(prefs.currency.code, state.rates) }
  CompositionLocalProvider(LocalDisplayFx provides fx) {
    // Consume the same horizontal insets as MochiListDetailScaffold before any split decision.
    Box(Modifier.fillMaxSize().windowInsetsPadding(
      WindowInsets.safeDrawing.union(WindowInsets.mandatorySystemGestures).only(WindowInsetsSides.Horizontal)
    )) {
      when {
        connection.loading -> Box(Modifier.align(Alignment.Center)) { MochiActivityIndicator() }
        !connection.configured -> ConnectionPage(connection, connect, hub, false)
        else -> {
          val nav = rememberMochiNavigator("root")
          val tabState = rememberMochiTabScaffoldState()
          var health by rememberSaveable { mutableStateOf(false) }
          var analysis by rememberSaveable { mutableIntStateOf(0) }
          val items = remember {
            tabs.map { (_, label, icon) ->
              MochiTabItem(label) { tint -> MochiLucideIcon(icon, tint = tint) }
            }.toImmutableList()
          }
          fun open(target: String) {
            val tab = if (target == "status") "accounts" else target.substringBefore('/')
            val root = tabs.indexOfFirst { it.first == tab }
            if (root >= 0) {
              if (nav.canPop) nav.popToRootImmediately()
              if (tab == "accounts") health = target == "status"
              when (target) {
                "analytics/tools" -> analysis = 0
                "analytics/models" -> analysis = 1
                "analytics/trends" -> analysis = 2
              }
              tabState.select(root)
            } else if (target != nav.current) nav.push(target)
          }
          val handoff = LocalStyleHandoff.current
          val activeTab = tabs[tabState.selectedIndex].first
          SideEffect {
            handoff?.current = when {
              nav.current != "root" -> sharedDestination(nav.current)
              activeTab == "accounts" && health -> "status"
              activeTab == "analytics" && analysis == 1 -> "analytics/models"
              activeTab == "analytics" && analysis == 2 -> "analytics/trends"
              else -> activeTab
            }
          }
          fun unavailable() {
            toast.show("账户已删除或无权查看，已返回账户列表。")
          }
          val accountsVisible = nav.current == "root" && tabs[tabState.selectedIndex].first == "accounts"
          BackHandler(enabled = accountsVisible && health) { health = false }
          fun accountRoute(route: String) {
            open("accounts")
            open(route)
          }
          Column(Modifier.fillMaxSize()) {
            val warning = state.accountAlerts.firstOrNull()
            if (warning != null && state.authorization.supportsAccountProbes &&
              (!accountsVisible || health) && !nav.current.startsWith("account/")) {
              Box(Modifier.statusBarsPadding()) {
                MochiListRow(stringResource(R.string.probe_warning), destructive = true,
                  onClick = { accountRoute("account/" + warning.accountId) }, chevron = true)
              }
            }
            MochiNavHost(nav) { route ->
              val id = Uri.decode(route.substringAfter('/').substringBefore('?'))
              val fleet = route.endsWith("?fleet=true")
              val scoped = if (fleet && state.deviceFilter != null) {
                // Paged rows belong to the analysis filter until a matching request completes.
                state.copy(deviceFilter = null, sessions = emptyList(), sessionsPeriod = "")
              } else state
              when (route.substringBefore('/')) {
                "root" -> MochiTabScaffold(items, state = tabState, swipeBetweenTabs = false) { index ->
                  when (tabs[index].first) {
                    "overview" -> Overview(state, hub, prefs, ::open)
                    "analytics" -> Analysis(state, hub, analysis, { analysis = it }, ::open)
                    "accounts" -> if (health) Quotas(state, hub, ::open) else AccountPanes(state, hub, ::open, ::unavailable)
                    "devices" -> Devices(state, hub, ::open)
                    "more" -> Management(state, hub, ::open)
                  }
                }
                "client" -> ClientDetail(id, scoped, fleet, ::open)
                "model" -> ModelDetail(id, scoped, hub, fleet, ::open)
                "models" -> Compare(scoped, hub, fleet, ::open)
                "sessions" -> Records(state, hub, false, ::open)
                "projects" -> Records(state, hub, true, ::open)
                "session" -> SessionDetail(id, scoped, fleet, ::open)
                "device" -> DeviceDetail(id, state, hub, ::open, close = { if (nav.current == route) nav.pop() })
                "quota" -> QuotaDetail(id, state)
                "settings", "appearance", "updates" -> SettingsPanes(
                  route, prefs, preferences, connection, connect, hub, updates, ::open
                )
                "widgets" -> Widgets(prefs, preferences)
                "account" -> AccountDetail(id, state, hub, onUnavailable = {
                  if (nav.current == route) {
                    unavailable()
                    nav.pop()
                  }
                })
                "pricing" -> Pricing(state, hub)
                "fingerprints" -> Fingerprints(state, hub)
              }
            }
          }
          LaunchedEffect(initial) {
            val resume = handoff?.resume
            handoff?.resume = null
            if (initial == null) {
              if (resume != null) {
                val route = sharedDestination(resume)
                open(com.igng.tokenmonitor.android.ui.core.topDestination(route))
                open(route)
              }
              return@LaunchedEffect
            }
            if (initial == "fingerprints" ||
              (initial.startsWith("account/") && validAccountId(initial.removePrefix("account/")))) {
              accountRoute(initial)
            } else if (initial in WIDGET_DESTINATIONS) {
              if (initial == "settings" || initial == "widgets") tabState.select(tabs.lastIndex)
              open(initial)
            }
            consumed()
          }
        }
      }
      MochiToastHost(toast)
    }
  }
}

@Composable
internal fun BoxWithConstraintsScope.canSplit(minWidth: Dp = 840.dp): Boolean {
  val scale = LocalDensity.current.fontScale
  return maxWidth >= minWidth && scale <= 1.6f &&
    (minWidth < 1600.dp || maxWidth >= 1260.dp * scale.coerceAtLeast(1f))
}

@Composable
private fun AccountPanes(
  state: HubUiState, hub: HubViewModel, open: (String) -> Unit, unavailable: () -> Unit
) {
  var selected by rememberSaveable { mutableStateOf<String?>(null) }
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = canSplit()
    val account = selected
    val list: @Composable () -> Unit = {
      Accounts(state, hub) { target ->
        if (wide && target.startsWith("account/")) {
          val next = target.substringAfter('/')
          if (next != selected && !state.accountBusy) {
            if (state.accountEditorTarget != null) hub.closeAccountEditor()
            selected = next
          }
        } else open(target)
      }
    }
    if (!wide && account == null) list()
    else {
      BackHandler(account != null && !wide) { selected = null }
      MochiListDetailScaffold(account != null, list) {
        if (account == null) Page("账户详情", back = false) { item { MochiEmptyState("选择账户") } }
        else key(account) {
          AccountDetail(account, state, hub, back = false, onUnavailable = { selected = null; unavailable() })
        }
      }
    }
  }
}

@Composable
private fun SettingsPanes(
  route: String, prefs: UserPreferences, preferences: PreferencesViewModel,
  connection: ConnectionUiState, connect: ConnectionViewModel, hub: HubViewModel,
  updates: UpdateViewModel, open: (String) -> Unit
) {
  var selected by rememberSaveable(route) { mutableStateOf(route) }
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = canSplit()
    val section = if (wide && selected == "settings") "appearance" else selected
    val directory: @Composable () -> Unit = {
      SettingsPage(prefs, preferences, { if (wide) selected = it else open(it) })
    }
    val detail: @Composable () -> Unit = {
      key(section) {
        when (section) {
          "settings/connection" -> ConnectionPage(connection, connect, hub, true, back = !wide)
          "updates" -> Updates(updates, back = !wide)
          "appearance" -> Appearance(prefs, preferences, back = !wide)
        }
      }
    }
    when {
      wide -> MochiListDetailScaffold(false, directory, detailPane = detail)
      selected == route && route == "settings" -> directory()
      selected != route -> {
        // After a resize the compact page needs a real back target.
        LaunchedEffect(selected) {
          val target = selected
          selected = route
          open(target)
        }
        directory()
      }
      else -> detail()
    }
  }
}

@Composable
internal fun Page(
  title: String, back: Boolean = true,
  refresh: (suspend () -> Unit)? = null,
  actions: (@Composable RowScope.() -> Unit)? = null,
  search: (@Composable () -> Unit)? = null,
  content: LazyListScope.() -> Unit
) {
  MochiLazyCompactTitleScaffold(
    title, navigationIcon = if (back) ({ MochiBackButton() }) else null,
    onRefresh = refresh, actions = actions, searchBar = search, content = content
  )
}

@Composable
internal fun Link(title: String, value: String? = null, subtitle: String? = null, onClick: () -> Unit) =
  MochiListRow(title, value = value, subtitle = subtitle, chevron = true, onClick = onClick)

@Composable
internal fun SwitchSetting(label: String, checked: Boolean, enabled: Boolean = true, change: (Boolean) -> Unit) {
  MochiListRow(label, trailing = {
    MochiSwitch(checked, change, enabled = enabled, hapticProfile = LocalFeedback.current,
      modifier = Modifier.semantics { contentDescription = label })
  })
}

@Composable
internal fun Confirm(
  title: String, message: String, action: String, cancel: () -> Unit,
  destructive: Boolean = true, accept: () -> Unit
) {
  MochiConfirmationDialog(
    visible = true, title = title, message = message, onDismissRequest = cancel,
    actions = persistentListOf(
      MochiDialogAction("取消", MochiDialogActionRole.Cancel, onClick = cancel),
      MochiDialogAction(action, if (destructive) MochiDialogActionRole.Destructive else MochiDialogActionRole.Primary,
        onClick = { cancel(); accept() })
    )
  )
}

@Composable
internal fun Failure(message: String, retry: () -> Unit) {
  MochiEmptyState(title = message, action = { MochiButton(onClick = retry) { Text("重试") } })
}

/** The lower half has no second navigator, collector or editable controls. */
@Composable
internal fun TabletopSummary(state: HubUiState, prefs: UserPreferences) {
  val fx = remember(prefs.currency, state.rates) { DisplayFx(prefs.currency.code, state.rates) }
  CompositionLocalProvider(LocalDisplayFx provides fx) {
    Page("全部设备", back = false) {
      val totals = ScopePeriod.resolve(state.copy(deviceFilter = null))
      if (totals != null) item { Readout(state.periodLabel(), totals.totalTokens, totals.costUsd) }
      val history = state.fleetHistory()
      if (history != null) item { HistorySummary(history.summary) }
    }
  }
}
