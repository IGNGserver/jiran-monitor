@file:OptIn(androidx.compose.material3.adaptive.ExperimentalMaterial3AdaptiveApi::class)
package com.igng.tokenmonitor.android.ui

import android.net.Uri
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.theme.*

import androidx.compose.material3.adaptive.*
import androidx.compose.material3.adaptive.layout.*
import androidx.compose.material3.adaptive.navigationsuite.*
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import com.igng.tokenmonitor.android.ui.core.*
import com.igng.tokenmonitor.android.ui.haptics.*
import com.igng.tokenmonitor.android.ui.more.MoreHubScreen
import com.igng.tokenmonitor.android.ui.devices.DevicesScreen
import com.igng.tokenmonitor.android.ui.analytics.scopePeriodLabel

internal data class Destination(val route: String, val label: String, val icon: Int) {
  fun label(resources: android.content.res.Resources) =
    if (route == "accounts") resources.getString(com.igng.tokenmonitor.android.R.string.probe_accounts) else label

  @Composable fun localizedLabel() = label(androidx.compose.ui.platform.LocalResources.current)
}
internal object Destinations {
  val all = listOf(
    Destination("overview", "总览", Symbols.Home),
    Destination("analytics", "分析", Symbols.Poll),
    Destination("accounts", "账户", Symbols.Wallet),
    Destination("devices", "设备", Symbols.PhoneLaptop),
    Destination("more", "管理", Symbols.Apps)
  )
  val routes = all.map { it.route }
}

internal val LocalQuotaSelection = compositionLocalOf<MutableState<String?>?> { null }
val LocalPaneCount = staticCompositionLocalOf { 1 }
private val LocalPolicy = staticCompositionLocalOf { windowPolicy(360, 800, 1f, false, false) }

@Composable
internal fun AdaptiveNavigation(route: String?, select: (Destination) -> Unit, content: @Composable () -> Unit) {
  val info = currentWindowAdaptiveInfo(supportLargeAndXLargeWidth = true)
  val hinges = info.windowPosture.hingeList.filter { it.isSeparating || it.isOccluding }
  val size = currentWindowDpSize()
  val policy = windowPolicy(size.width.value.toInt(), size.height.value.toInt(), LocalDensity.current.fontScale,
    hinges.any { it.isVertical }, info.windowPosture.isTabletop || hinges.any { !it.isVertical })
  val global = route == "status" || route in Destinations.routes || route?.startsWith("analytics/") == true
  val nav = when {
    !global && policy.panes == 1 -> NavigationSuiteType.None
    policy.navigation == NavigationLayout.Bottom -> NavigationSuiteType.ShortNavigationBarCompact
    policy.navigation == NavigationLayout.ExpandedRail -> NavigationSuiteType.WideNavigationRailExpanded
    else -> NavigationSuiteType.WideNavigationRailCollapsed
  }
  val feedback = rememberAppHaptics()
  val presentation = LocalComponentStyle.current.presentation
  val compact = presentation.compactNavigation
  val wide = presentation.wideNavigation
  val navigationIcon = presentation.navigationIcon
  // The navigation chrome may change while the destination and its drafts stay live.
  val destination = remember { movableContentOf<@Composable () -> Unit> { body -> body() } }
  CompositionLocalProvider(LocalPolicy provides policy) {
    if (compact != null && (nav == NavigationSuiteType.ShortNavigationBarCompact || nav == NavigationSuiteType.None)) {
      compact(route, nav == NavigationSuiteType.ShortNavigationBarCompact, select) { destination(content) }
    } else if (wide != null && (nav == NavigationSuiteType.WideNavigationRailExpanded ||
        nav == NavigationSuiteType.WideNavigationRailCollapsed)) {
      wide(route, nav == NavigationSuiteType.WideNavigationRailExpanded, select) { destination(content) }
    } else {
      NavigationSuiteScaffold(
        navigationSuiteType = nav,
        navigationItems = {
          Destinations.all.forEach { item ->
            NavigationSuiteItem(
              selected = topDestination(route) == item.route, navigationSuiteType = nav,
              onClick = {
                if (item.route != route) {
                  feedback.perform(HapticEvent.Selection)
                  select(item)
                }
              },
              icon = {
                if (navigationIcon != null) navigationIcon(item, topDestination(route) == item.route)
                else Icon(painterResource(item.icon), null)
              }, label = { Text(item.localizedLabel()) }
            )
          }
        }
      ) {
        Box(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) { destination(content) }
      }
    }
  }
}

private val detailRoutes = setOf("client", "model", "device", "session", "models", "account",
  "settings", "widgets", "pricing", "quota", "fingerprints")

/** The primary pane always owns the destination, including when a second pane disappears. */
@Composable
internal fun Workspace(
  route: String, state: HubUiState, nav: NavHostController, vm: HubViewModel,
  content: @Composable () -> Unit
) {
  val kind = route.substringBefore('/')
  val quotas = if (kind == "status" || kind == "quota") rememberQuotaPage(state.stats?.limits) else null
  CompositionLocalProvider(LocalQuotaPage provides quotas) {
    AdaptivePanes(
      kind = kind,
      companion = { CompanionPane(kind, state, nav, vm) },
      extra = { SessionLinks(state, nav) },
      content = content
    )
  }
}

@Composable
internal fun AdaptivePanes(
  kind: String, companion: @Composable () -> Unit,
  extra: @Composable () -> Unit, content: @Composable () -> Unit
) {
  val info = currentWindowAdaptiveInfo(supportLargeAndXLargeWidth = true)
  val policy = LocalPolicy.current
  val detail = kind in detailRoutes
  val panes = if (kind == "model" && !policy.tabletop) policy.panes else minOf(2, policy.panes)
  val directive = calculatePaneScaffoldDirective(info).copy(
    maxHorizontalPartitions = panes, maxVerticalPartitions = 1,
    horizontalPartitionSpacerSize = 12.dp,
    excludedBounds = info.windowPosture.hingeList.filter { it.isVertical && (it.isSeparating || it.isOccluding) }.map { it.bounds }
  )
  val main: @Composable () -> Unit = {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
      Box(Modifier.widthIn(max = 920.dp).fillMaxSize()) { content() }
    }
  }
  // Crossing from a scaffold to tabletop moves the subtree in the same frame.
  // Keep the live composition, including its focus and in-flight effects.
  val primary = remember { movableContentOf<@Composable () -> Unit> { pane -> pane() } }
  val secondary = remember { movableContentOf<@Composable () -> Unit> { pane -> pane() } }
  val selectedAccount = rememberSaveable { mutableStateOf<String?>(null) }
  CompositionLocalProvider(
    LocalQuotaSelection provides selectedAccount.takeIf { kind == "status" },
    LocalPaneCount provides panes
  ) {
    if (policy.tabletop) {
      val hinge = info.windowPosture.hingeList.firstOrNull { !it.isVertical && (it.isSeparating || it.isOccluding) }
      var origin by remember { mutableFloatStateOf(0f) }
      BoxWithConstraints(Modifier.fillMaxSize().onGloballyPositioned { origin = it.positionInWindow().y }) {
        val density = LocalDensity.current
        val top = with(density) { hinge?.let { (it.bounds.top - origin).toDp() } } ?: (maxHeight / 2)
        val gap = with(density) { hinge?.bounds?.height?.toDp() ?: 0.dp }
        Column {
          Box(Modifier.fillMaxWidth().height((top - 6.dp).coerceIn(0.dp, this@BoxWithConstraints.maxHeight)).clipToBounds()) { primary(main) }
          Spacer(Modifier.height(gap + 12.dp))
          Box(Modifier.fillMaxWidth().weight(1f).clipToBounds()) { secondary(companion) }
        }
      }
    } else if (detail) {
      ListDetailPaneScaffold(
        directive, calculateThreePaneScaffoldValue(panes, ListDetailPaneScaffoldDefaults.adaptStrategies(), currentDestination = null),
        listPane = { if (panes > 1) secondary(companion) }, detailPane = { primary(main) },
        extraPane = if (panes > 2) { { extra() } } else null
      )
    } else {
      SupportingPaneScaffold(
        directive, calculateThreePaneScaffoldValue(panes, SupportingPaneScaffoldDefaults.adaptStrategies(), currentDestination = null),
        mainPane = { primary(main) }, supportingPane = { if (panes > 1) secondary(companion) }
      )
    }
  }
}

@Composable
private fun SessionLinks(state: HubUiState, nav: NavHostController) {
  val entry = nav.currentBackStackEntry
  val model = entry?.arguments?.getString("id")?.takeIf { entry.destination.route?.startsWith("model/") == true }
  val rows = state.normalizedSessionRows().filter { model == null || model in it.session.models }
  LazyColumn(
    Modifier.fillMaxSize(),
    overscrollEffect = com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiListOverscroll(),
    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp)
  ) {
    item { PageHeading("会话", subtitle = "已加载 ${rows.size} 条") }
    if (rows.isEmpty()) item {
      Text("当前范围暂无可显示的会话", style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    items(rows, key = { it.key }) { row ->
      DataRow(row.session.projectLabel ?: row.session.sessionId ?: row.key, secondary = row.session.client,
        trailingPrimary = formatTokensShort(row.session.totalTokens), dividerAbove = true,
        onClick = { nav.navigate("session/" + Uri.encode(row.key)) { launchSingleTop = true } })
    }
  }
}

@Composable
private fun CompanionPane(kind: String, state: HubUiState, nav: NavHostController, vm: HubViewModel) {
  when (kind) {
    "device" -> DevicesScreen(state.devices, nav, state.isLoading, nav.currentBackStackEntry?.arguments?.getString("id"))
    "session" -> SessionLinks(state, nav)
    "settings", "widgets", "pricing" ->
      MoreHubScreen(nav, state, vm)
    else -> ContextPanel(kind, state, nav, vm)
  }
}

@Composable
private fun ContextPanel(kind: String, state: HubUiState, nav: NavHostController, vm: HubViewModel) {
  val fromOverview = nav.currentBackStackEntry?.arguments?.getBoolean("fleet") == true
  val account = LocalQuotaSelection.current?.value
  val quotaPage = LocalQuotaPage.current
  val fleet = kind == "overview" || kind == "devices"
  val period = ScopePeriod.resolve(if (fleet) state.copy(deviceFilter = null) else state)
  val history = if (fleet) state.history?.takeIf { state.historyIdentity.isEmpty() } ?: state.stats?.historyPreview
    else state.historyForFilter() ?: state.stats?.historyPreview?.takeIf { state.deviceFilter == null }
  val days = history?.daily.orEmpty().takeRange(TrendRange.Days7)
  val model = kind == "model" || kind == "models"
  val entries = if (model) period?.models.orEmpty() else period?.clients.orEmpty()
  LazyColumn(
    Modifier.fillMaxSize(),
    overscrollEffect = com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiListOverscroll(),
    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp)
  ) {
    when (kind) {
      "accounts", "account", "fingerprints" -> {
        item { PageHeading(androidx.compose.ui.res.stringResource(com.igng.tokenmonitor.android.R.string.probe_health)) }
        itemsIndexed(state.stats?.limits?.providers.orEmpty()) { _, row ->
          AppCard { AccountLimitDetailsBody(row) }
        }
      }
      "status", "quota" -> {
        item { PageHeading("账号详情") }
        val providers = quotaPage?.projection?.rows.orEmpty()
        val index = providers.indices.firstOrNull { limitRowIdentity(providers[it], it) == account } ?: 0
        val provider = providers.getOrNull(index)
        if (provider == null) item { Text("暂未收到账号额度") }
        else item {
          AppCard {
            SectionHeader(providerDisplayName(provider.provider), subtitle = limitAccountDisplayName(provider, providers.filter { it.provider == provider.provider }))
            AccountLimitDetailsBody(provider)
          }
        }
        if (provider?.reporting == null) item { ActionButton("管理账号", { nav.navigate("accounts") }) }
      }
      "client", "model", "models" -> {
        item { PageHeading(if (model) "模型" else "工具", subtitle = scopePeriodLabel(state)) }
        val ranked = entries.entries.sortedByDescending { it.value }
        itemsIndexed(ranked, key = { _, row -> row.key }) { index, row ->
          val selected = row.key in state.comparisonModels
          DataRow(if (model) row.key else ClientBranding.label(row.key),
            groupPosition = listGroupPosition(index, ranked.size),
            selected = if (kind == "models") selected else row.key == nav.currentBackStackEntry?.arguments?.getString("id"),
            trailingPrimary = formatTokensShort(row.value),
            leading = if (kind == "models") { { SelectionCheck(selected) } } else if (!model) { { ClientMonogram(row.key) } } else null,
            onClick = {
              if (kind == "models") vm.toggleModelComparison(row.key)
              else nav.navigate(kind + "/" + Uri.encode(row.key) + "?fleet=$fromOverview") { launchSingleTop = true }
            })
        }
      }
      else -> {
        item { PageHeading(if (kind == "more") "连接与显示" else "用量摘要", subtitle = scopePeriodLabel(state)) }
        if (kind == "more") {
          item { DataRow("Hub 连接", secondary = "查看连接状态和应用偏好", disclosure = true, onClick = { nav.navigate("settings") }) }
        } else {
          if (kind != "overview") item { MetricHeroCard(scopePeriodLabel(state), period) }
          if (kind == "overview" && period != null) item {
            AppCard {
              SectionHeader("用量来源", actionLabel = "全部分析", onAction = { nav.navigate("analytics") })
              ShareBarList(topShareEntries(period.clients, period.clientCosts, period.clientEstimated,
                period.clientCredits, period.clientMeasurements, limit = 5), brandClients = true,
                onEntryClick = { nav.navigate("client/" + Uri.encode(it.key) + "?fleet=true") })
            }
          }
          if (days.isNotEmpty()) item {
            AppCard {
              SectionHeader("近 7 日", actionLabel = "完整趋势", onAction = { nav.navigate("analytics/trends") })
              DailyTrendChart(days, TrendMetric.Tokens, Modifier.fillMaxWidth())
            }
          }
        }
        if (kind == "more" || kind == "overview") item {
          AppCard {
            SectionHeader("今日设备", subtitle = "${fleetOnlineCount(state.devices)} / ${state.devices.size} 台在线")
            DeviceComparisonChart(state.devices, limit = 8, showCost = true)
          }
        }
        if (!fleet && kind != "more") item {
          DataRow("会话", onClick = { nav.navigate("sessions") }, disclosure = true)
          DataRow("项目", onClick = { nav.navigate("projects") }, disclosure = true, dividerAbove = true)
        }
      }
    }
  }
}
