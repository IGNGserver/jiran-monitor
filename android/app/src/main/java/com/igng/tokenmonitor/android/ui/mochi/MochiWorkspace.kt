package com.igng.tokenmonitor.android.ui.mochi

import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.local.UserPreferences
import com.igng.tokenmonitor.android.data.model.supportsAccountProbes
import com.igng.tokenmonitor.android.data.model.validAccountId
import com.igng.tokenmonitor.android.ui.*
import com.igng.tokenmonitor.android.ui.components.DisplayFx
import com.igng.tokenmonitor.android.ui.components.LocalDisplayFx
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.anim.mochiReduceMotion
import ui.feice.mochi.basic.*
import ui.feice.mochi.effect.content.MochiBlurVisibility
import ui.feice.mochi.icons.MochiIconStyle
import ui.feice.mochi.icons.MochiLucideIcon
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.theme.MochiTheme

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
    Box(
      Modifier.fillMaxSize().windowInsetsPadding(
        WindowInsets.safeDrawing.union(WindowInsets.mandatorySystemGestures).only(WindowInsetsSides.Horizontal)
      )
    ) {
      when {
        connection.loading -> Box(Modifier.align(Alignment.Center)) { MochiActivityIndicator() }
        !connection.configured -> ConnectionPage(connection, connect, hub, false)
        else -> {
          val nav = rememberMochiNavigator("root")
          val tabState = rememberMochiTabScaffoldState()
          var health by rememberSaveable { mutableStateOf(false) }
          var analysis by rememberSaveable { mutableIntStateOf(0) }
          val alertCount = state.accountAlerts.size
          val showAlertsBadge = state.authorization.supportsAccountProbes && alertCount > 0
          val items = remember(showAlertsBadge, alertCount) {
            tabs.map { (key, label, icon) ->
              MochiTabItem(
                label = label,
                selectedIcon = { tint -> MochiLucideIcon(icon, tint = tint, style = MochiIconStyle.Filled) },
                badge = if (key == "accounts" && showAlertsBadge) alertCount.toString() else null,
                icon = { tint -> MochiLucideIcon(icon, tint = tint) }
              )
            }.toImmutableList()
          }

          fun open(target: String, from: String? = null) {
            val prefix = target.substringBefore('/')
            val isExplicitRoot = target == "status" ||
              target in listOf("overview", "analytics", "analytics/tools", "analytics/models", "analytics/trends", "accounts", "devices", "more")
            if (isExplicitRoot) {
              val tab = if (target == "status") "accounts" else prefix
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
              }
            } else if (target != nav.current) {
              nav.push(target, from = from)
            }
          }

          val handoff = LocalStyleHandoff.current
          val activeTab = tabs[tabState.selectedIndex].first
          SideEffect {
            handoff?.current = when {
              nav.current.startsWith("drill/") -> when (nav.current.removePrefix("drill/")) {
                "tools" -> "analytics"
                "models" -> "analytics/models"
                "trends" -> "analytics/trends"
                "devices" -> "devices"
                "status" -> "status"
                else -> activeTab
              }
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
            val showBanner = warning != null && state.authorization.supportsAccountProbes &&
              (!accountsVisible || health) && !nav.current.startsWith("account/")
            MochiBlurVisibility(visible = showBanner) {
              if (warning != null) {
                Box(
                  Modifier
                    .statusBarsPadding()
                    .padding(horizontal = 16.dp, vertical = 6.dp)
                ) {
                  MochiListCard(Modifier.fillMaxWidth()) {
                    MochiListRow(
                      stringResource(R.string.probe_warning),
                      destructive = true,
                      leadingStyle = MochiListLeadingStyle.Tile,
                      leading = { MochiTileIcon("triangle-alert", MochiTheme.colorScheme.error) },
                      chevron = true,
                      onClick = { accountRoute("account/" + warning.accountId) }
                    )
                  }
                }
              }
            }

            MochiNavHost(nav) { route ->
              val id = Uri.decode(route.substringAfter('/').substringBefore('?'))
              val fleet = route.endsWith("?fleet=true")
              val scoped = if (fleet && state.deviceFilter != null) {
                state.copy(deviceFilter = null, sessions = emptyList(), sessionsPeriod = "")
              } else state
              when (route.substringBefore('/')) {
                "root" -> MochiTabScaffold(items, state = tabState, swipeBetweenTabs = false) { index ->
                  val reduce = mochiReduceMotion()
                  AnimatedContent(
                    targetState = index,
                    transitionSpec = {
                      if (reduce) EnterTransition.None togetherWith ExitTransition.None
                      else (fadeIn(tween(200)) + slideInVertically(tween(200)) { it / 48 }) togetherWith fadeOut(tween(130))
                    },
                    label = "mochiTabSwitch"
                  ) { activeIndex ->
                    when (tabs[activeIndex].first) {
                      "overview" -> Overview(state, hub, prefs) { target -> open(target) }
                      "analytics" -> Analysis(state, hub, analysis, { analysis = it }, { target -> open(target) })
                      "accounts" -> if (health) Quotas(state, hub, { target -> open(target) })
                      else AccountPanes(state, hub, { target -> open(target, if (target.startsWith("account/") && target != "account/create") target else null) }, ::unavailable)
                      "devices" -> Devices(state, hub, { target -> open(target) })
                      "more" -> Management(state, hub, prefs, preferences, connection, connect, updates) { target -> open(target) }
                    }
                  }
                }
                "drill" -> {
                  val sub = route.removePrefix("drill/")
                  when (sub) {
                    "tools" -> {
                      var drillTab by rememberSaveable { mutableIntStateOf(0) }
                      Analysis(state, hub, drillTab, { drillTab = it }, { target -> open(target) }, back = true)
                    }
                    "models" -> {
                      var drillTab by rememberSaveable { mutableIntStateOf(1) }
                      Analysis(state, hub, drillTab, { drillTab = it }, { target -> open(target) }, back = true)
                    }
                    "trends" -> {
                      var drillTab by rememberSaveable { mutableIntStateOf(2) }
                      Analysis(state, hub, drillTab, { drillTab = it }, { target -> open(target) }, back = true)
                    }
                    "devices" -> Devices(state, hub, { target -> open(target) }, back = true)
                    "status" -> Quotas(state, hub, { target -> open(target) }, back = true)
                  }
                }
                "client" -> ClientDetail(id, scoped, fleet) { target -> open(target) }
                "model" -> ModelDetail(id, scoped, hub, fleet) { target -> open(target) }
                "models" -> Compare(scoped, hub, fleet) { target -> open(target) }
                "sessions" -> Records(state, hub, false) { target -> open(target) }
                "projects" -> Records(state, hub, true) { target -> open(target) }
                "session" -> SessionDetail(id, scoped, fleet, open = { target -> open(target) })
                "device" -> DeviceDetail(id, state, hub, { target -> open(target) }, close = { if (nav.current == route) nav.pop() })
                "quota" -> QuotaDetail(id, state)
                "settings", "appearance", "updates" -> SettingsPanes(
                  route, prefs, preferences, connection, connect, hub, updates
                ) { target -> open(target) }
                "widgets" -> Widgets(prefs, preferences)
                "account" -> when {
                  route == "account/create" -> {
                    LaunchedEffect(state.accountEditorTarget) {
                      if (state.accountEditorTarget == null && nav.current == route && nav.canPop) nav.pop()
                    }
                    AccountEditor(null, state, hub) {
                      hub.closeAccountEditor()
                      if (nav.current == route && nav.canPop) nav.pop()
                    }
                  }
                  route.startsWith("account/edit/") -> {
                    val editId = route.removePrefix("account/edit/")
                    val target = state.accounts.firstOrNull { it.id == editId }
                    LaunchedEffect(state.accountEditorTarget) {
                      if (state.accountEditorTarget == null && nav.current == route && nav.canPop) nav.pop()
                    }
                    AccountEditor(target, state, hub) {
                      hub.closeAccountEditor()
                      if (nav.current == route && nav.canPop) nav.pop()
                    }
                  }
                  else -> AccountDetail(
                    id, state, hub,
                    open = { target -> open(target) },
                    onUnavailable = {
                      if (nav.current == route) {
                        unavailable()
                        nav.pop()
                      }
                    }
                  )
                }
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
        if (wide && target.startsWith("account/") && target != "account/create" && !target.startsWith("account/edit/")) {
          val next = target.substringAfter('/')
          if (!state.accountBusy && (state.accountEditorTarget == null || state.accountEditorTarget == next)) selected = next
        } else open(target)
      }
    }
    if (!wide && account == null) list()
    else {
      BackHandler(account != null && !wide) { selected = null }
      MochiListDetailScaffold(account != null, list) {
        if (account == null) Page("账户详情", back = false) { item { MochiEmptyState("选择账户") } }
        else key(account) {
          AccountDetail(account, state, hub, back = false, open = open, onUnavailable = { selected = null; unavailable() })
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
    MochiSwitch(
      checked, change, enabled = enabled, hapticProfile = LocalFeedback.current,
      modifier = Modifier.semantics { contentDescription = label }
    )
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
      MochiDialogAction(
        action,
        if (destructive) MochiDialogActionRole.Destructive else MochiDialogActionRole.Primary,
        onClick = { cancel(); accept() }
      )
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
    MochiLazyCompactTitleScaffold("全部设备", contentSpacing = 16.dp) {
      val totals = ScopePeriod.resolve(state.copy(deviceFilter = null))
      if (totals != null) item { Readout(state.periodLabel(), totals.totalTokens, totals.costUsd) }
      val history = state.fleetHistory()
      if (history != null) item { HistorySummary(history.summary, full = false) }
    }
  }
}
