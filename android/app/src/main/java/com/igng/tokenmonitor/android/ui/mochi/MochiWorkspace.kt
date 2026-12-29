package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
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
    Box(Modifier.fillMaxSize()) {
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
                    "accounts" -> if (health) Quotas(state, hub, ::open) else Accounts(state, hub, ::open)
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
                "device" -> DeviceDetail(id, state, hub, ::open)
                "settings", "appearance", "updates" -> BoxWithConstraints(Modifier.fillMaxSize()) {
                  val wide = canSplit()
                  val section = if (route == "settings" && wide) "appearance" else route
                  val directory: @Composable () -> Unit = {
                    SettingsPage(prefs, preferences, ::open, back = !wide || route == "settings")
                  }
                  val detail: @Composable () -> Unit = {
                    when (section) {
                      "settings/connection" -> ConnectionPage(connection, connect, hub, true)
                      "updates" -> Updates(updates)
                      "appearance" -> Appearance(prefs, preferences, back = route != "settings")
                      else -> Unit
                    }
                  }
                  when {
                    wide -> MochiListDetailScaffold(true, directory, detailPane = detail)
                    section == "settings" -> directory()
                    else -> detail()
                  }
                }
                "widgets" -> Widgets(prefs, preferences)
                "account" -> AccountDetail(id, state, hub)
                "pricing" -> Pricing(state, hub)
                "fingerprints" -> Fingerprints(state, hub)
              }
            }
          }
          LaunchedEffect(initial) {
            if (initial == null) return@LaunchedEffect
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
internal fun BoxWithConstraintsScope.canSplit() =
  maxWidth >= 840.dp && LocalDensity.current.fontScale <= 1.6f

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
