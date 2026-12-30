@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package com.igng.tokenmonitor.android.ui.more
import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import com.igng.tokenmonitor.android.R
import androidx.compose.ui.res.stringResource
import androidx.compose.runtime.saveable.rememberSaveable
import com.igng.tokenmonitor.android.ui.SessionSort
import com.igng.tokenmonitor.android.ui.querySessionRows
import com.igng.tokenmonitor.android.ui.ScopePeriod
import com.igng.tokenmonitor.android.ui.ProjectSort
import com.igng.tokenmonitor.android.ui.queryProjects
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.SettingsGroup
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.semantics.Role
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.RowGroup
import com.igng.tokenmonitor.android.ui.components.FormDialog
import com.igng.tokenmonitor.android.ui.components.IconAction
import com.igng.tokenmonitor.android.ui.components.FormField
import com.igng.tokenmonitor.android.ui.components.SwitchRow
import com.igng.tokenmonitor.android.ui.components.focusOutline
import com.igng.tokenmonitor.android.ui.components.DataRow
import com.igng.tokenmonitor.android.ui.components.PageHeading
import com.igng.tokenmonitor.android.ui.components.SectionTabs
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.OptionGroup
import com.igng.tokenmonitor.android.ui.components.ListGroupPosition
import com.igng.tokenmonitor.android.ui.components.StatusDot
import com.igng.tokenmonitor.android.ui.components.deviceCountsAsOnline
import com.igng.tokenmonitor.android.ui.components.fleetOnlineCount
import com.igng.tokenmonitor.android.ui.components.listGroupPosition
import com.igng.tokenmonitor.android.ui.components.rememberScrolledFlag
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.ui.text.font.FontWeight
import com.igng.tokenmonitor.android.ui.components.LimitsSection
import com.igng.tokenmonitor.android.ui.components.LocalQuotaPage
import com.igng.tokenmonitor.android.ui.components.QuotaFilters
import com.igng.tokenmonitor.android.ui.components.rememberQuotaPage
import com.igng.tokenmonitor.android.ui.components.formatRelativeTime
import com.igng.tokenmonitor.android.ui.components.rememberCostFormatter
import com.igng.tokenmonitor.android.ui.components.wslStatusLabel
import com.igng.tokenmonitor.android.ui.components.devicePlatformLabel
import com.igng.tokenmonitor.android.ui.components.agentRuntimeLabel
import com.igng.tokenmonitor.android.ui.components.keyedDevices
import android.net.Uri
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.igng.tokenmonitor.android.data.local.DisplayCurrency
import com.igng.tokenmonitor.android.data.local.HapticsMode
import com.igng.tokenmonitor.android.data.local.ThemeMode
import com.igng.tokenmonitor.android.data.local.ThemeSeedId
import com.igng.tokenmonitor.android.ui.PreferencesViewModel
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.themeSeedSwatch
import com.igng.tokenmonitor.android.ui.theme.coui.CouiGlassCapsuleButton
import com.igng.tokenmonitor.android.ui.theme.coui.CouiKitCircleGlyphButton
import com.igng.tokenmonitor.android.ui.theme.coui.CouiKitSearchBar
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageScaffold
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageSubtitle
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.couiPressScale
import com.igng.tokenmonitor.android.ui.theme.coui.couiScroll
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiContentPadding
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiIndication
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiListOverscroll
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import com.igng.tokenmonitor.android.data.local.ReduceMotionMode
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import com.igng.tokenmonitor.android.ui.components.Meter
import com.igng.tokenmonitor.android.ui.components.Busy
import androidx.compose.ui.Modifier
import androidx.annotation.DrawableRes
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.igng.tokenmonitor.android.data.model.AppUpdateDto
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.data.model.PricingDto
import com.igng.tokenmonitor.android.data.model.PricingRequestDto
import com.igng.tokenmonitor.android.data.model.PricingSuggestionDto
import com.igng.tokenmonitor.android.data.model.StatsDto
import com.igng.tokenmonitor.android.ui.ConnectionUiState
import com.igng.tokenmonitor.android.ui.ConnectionViewModel
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.UpdateUiState
import com.igng.tokenmonitor.android.ui.UpdateViewModel
import com.igng.tokenmonitor.android.ui.update.openInstallPermissionSettings
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.SectionHeader
import com.igng.tokenmonitor.android.ui.components.ClientMonogram
import com.igng.tokenmonitor.android.ui.components.ClientBranding
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.MetricHeroCard
import com.igng.tokenmonitor.android.ui.components.SegmentedTokenBar
import com.igng.tokenmonitor.android.ui.components.formatIsoCompact
import com.igng.tokenmonitor.android.ui.components.formatTokens
import com.igng.tokenmonitor.android.ui.components.formatTokensShort
import java.util.Locale

@Composable
fun MoreHubScreen(
  navController: NavHostController,
  state: HubUiState,
  viewModel: HubViewModel = hiltViewModel()
) = MoreHubContent(navController, state, viewModel::retryManagementCapabilities)

@Composable
internal fun MoreHubContent(
  navController: NavHostController, state: HubUiState, retry: () -> Unit
) {
  val coui = LocalCouiColors.current
  val haptics = rememberAppHaptics()
  val scrollState = rememberScrollState()
  // Keep the fixed actions above the only area whose height depends on the Hub.
  val groupsContent: @Composable () -> Unit = {
    SettingsGroup(title = "系统与配置", subtitle = "小组件与应用设置") {
      RowGroup(modifier = Modifier.padding(horizontal = Space.l)) {
        MoreNavRow(
          title = "小组件",
          subtitle = "桌面卡片、刷新间隔与费用隐私",
          icon = Symbols.BoardSplit,
          dividerAbove = false,
          onClick = {
            haptics.perform(HapticEvent.Tap)
            navController.navigate("widgets")
          }
        )
        MoreNavRow(
          title = "设置",
          subtitle = "外观、触感、币种与 Hub 连接",
          icon = Symbols.Settings,
          dividerAbove = true,
          onClick = {
            haptics.perform(HapticEvent.Tap)
            navController.navigate("settings")
          }
        )
      }
    }
    when (val ready = state.management) {
      ManagementCapabilities.Loading, ManagementCapabilities.Failed ->
        ManagementStatus(ready, retry)
      is ManagementCapabilities.Ready -> if (ready.pricing || (ready.fingerprints && !ready.authorization.capabilities.accountProbes)) {
        Spacer(Modifier.height(Space.l))
        SettingsGroup(title = "Hub 管理") {
          RowGroup(modifier = Modifier.padding(horizontal = Space.l)) {
            if (ready.pricing) {
              MoreNavRow(
                title = "定价",
                subtitle = "管理手动模型单价与作用范围",
                icon = Symbols.ArrowExport,
                dividerAbove = false,
                onClick = {
                  haptics.perform(HapticEvent.Tap)
                  navController.navigate("pricing")
                }
              )
            }
            // Preserve the original launcher for Hubs without unified probes.
            if (!ready.authorization.capabilities.accountProbes) {
              if (ready.fingerprints) {
                val pendingAlerts = state.fingerprints.status?.unacknowledgedCount ?: 0
                val subtitle = stringResource(R.string.fingerprints_subtitle)
                MoreNavRow(
                  title = stringResource(R.string.fingerprints_title),
                  subtitle = if (pendingAlerts > 0) {
                    "$subtitle · $pendingAlerts 条提醒待关注"
                  } else {
                    subtitle
                  },
                  icon = Symbols.Compare,
                  dividerAbove = ready.pricing,
                  onClick = {
                    haptics.perform(HapticEvent.Tap)
                    navController.navigate("fingerprints") { launchSingleTop = true }
                  }
                )
              }
            }
          }
        }
      }
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = "管理",
      scrollState = scrollState,
      isTopLevel = true
    ) { innerPadding ->
      Column(
        Modifier
          .fillMaxSize()
          .couiScroll(scrollState)
          .padding(innerPadding)
          .padding(top = 4.dp, bottom = Space.xxxl)
      ) {
        groupsContent()
      }
    }
  } else {
    Column(
      Modifier
        .fillMaxSize()
        .verticalScroll(scrollState)
        .padding(bottom = Space.xxxl + LocalFloatingNavigationInset.current)
    ) {
      PageHeading(title = "管理")
      groupsContent()
    }
  }
}

@Composable
internal fun ManagementStatus(status: ManagementCapabilities, retry: () -> Unit) {
  Row(
    Modifier.fillMaxWidth().padding(horizontal = Space.l).heightIn(min = 72.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.s)
  ) {
    if (status == ManagementCapabilities.Failed) {
      Text("无法读取 Hub 功能", Modifier.weight(1f))
      ActionButton(stringResource(R.string.retry), retry, variant = ActionStyle.Outline)
    } else {
      Busy(size = 18.dp, strokeWidth = 2.dp)
      Text("正在读取 Hub 功能…")
    }
  }
}

@Composable
private fun MoreNavRow(
  title: String,
  subtitle: String,
  @DrawableRes icon: Int,
  dividerAbove: Boolean = false,
  onClick: () -> Unit
) {
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  DataRow(
    primary = title,
    secondary = subtitle,
    dividerAbove = dividerAbove,
    leading = {
      val pages = LocalComponentStyle.current.presentation.pages
      if (pages != null) {
        pages.ManagementIcon(icon)
      } else if (coui != null) {
        val iconHue = when (icon) {
          Symbols.Wallet -> com.igng.tokenmonitor.android.ui.theme.coui.CouiIconHues.blue(coui.isDark)
          Symbols.Timeline -> com.igng.tokenmonitor.android.ui.theme.coui.CouiIconHues.green(coui.isDark)
          Symbols.ArrowExport -> com.igng.tokenmonitor.android.ui.theme.coui.CouiIconHues.orange(coui.isDark)
          Symbols.BoardSplit -> com.igng.tokenmonitor.android.ui.theme.coui.CouiIconHues.cyan(coui.isDark)
          Symbols.Settings -> com.igng.tokenmonitor.android.ui.theme.coui.CouiIconHues.violet(coui.isDark)
          else -> coui.primary
        }
        Icon(
          painter = painterResource(icon),
          contentDescription = null,
          modifier = Modifier.size(24.dp),
          tint = iconHue
        )
      } else {
        Box(
          Modifier
            .size(32.dp)
            .clip(GroupShapes.controlCorner)
            .background(colors.surfaceContainerHighest),
          contentAlignment = Alignment.Center
        ) {
          Icon(
            painter = painterResource(icon),
            contentDescription = null,
            modifier = Modifier.size(18.dp),
            tint = colors.primary
          )
        }
      }
    },
    disclosure = true,
    onClick = onClick
  )
}

private fun periodNameZh(raw: String): String = when (raw.lowercase(Locale.US)) {
  "today" -> "今日"
  "yesterday" -> "昨日"
  "week" -> "本周"
  "month" -> "本月"
  "alltime", "all" -> "全部"
  else -> raw
}

private fun pricingSourceZh(raw: String): String = when (raw.trim().lowercase(Locale.US)) {
  "manual" -> "手动配置"
  "builtin", "default" -> "内置默认"
  else -> raw.ifBlank { "手动配置" }
}

@Composable
fun SessionsScreen(
  state: HubUiState,
  onOpen: (String) -> Unit,
  onBack: () -> Unit,
  onEnsureSessions: () -> Unit,
  onRetrySessions: () -> Unit,
  onHome: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  val staged = state.authorization?.capabilities?.sessionList == true
  LaunchedEffect(staged, state.analyticsPeriod, state.deviceFilter) { if (staged) onEnsureSessions() }
  var query by rememberSaveable { mutableStateOf("") }
  var sort by rememberSaveable { mutableStateOf(SessionSort.Recent) }
  val cost = rememberCostFormatter()
  val rows = querySessionRows(state.normalizedSessionRows(), query, sort)
  val subtitle = stringResource(
    R.string.loaded_period_cap,
    periodNameZh(state.sessionsPeriod),
    state.sessionsTotal,
    state.sessionsShown
  )

  val coui = LocalCouiColors.current
  val useKitSearch = coui != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
  val renderList: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    val listPadding = if (innerPadding != null) {
      rememberCouiContentPadding(innerPadding, start = Space.l, end = Space.l, top = 2.dp, bottom = Space.xxxl)
    } else {
      PaddingValues(
        start = Space.l,
        end = Space.l,
        top = Space.m,
        bottom = Space.xxxl
      )
    }
    LazyColumn(
      state = listState,
      modifier = Modifier.fillMaxSize(),
      overscrollEffect = rememberCouiListOverscroll(),
      contentPadding = listPadding,
      verticalArrangement = Arrangement.spacedBy(0.dp)
    ) {
      if (innerPadding != null) {
        item(key = "sessions-subtitle") {
          CouiPageSubtitle(subtitle, horizontalPadding = 8.dp)
        }
      }
      item(key = "sessions-controls") {
        val sortOptions = listOf(
          stringResource(R.string.sort_recent),
          stringResource(R.string.sort_tokens),
          stringResource(R.string.sort_cost),
          stringResource(R.string.sort_name)
        )
        if (useKitSearch) {
          OptionGroup(
            options = sortOptions,
            selectedIndex = sort.ordinal,
            onSelect = {
              haptics.perform(HapticEvent.Selection)
              sort = SessionSort.entries[it]
            },
            modifier = Modifier.padding(bottom = Space.m)
          )
        } else {
          AppCard(modifier = Modifier.padding(bottom = Space.m)) {
            FormField(
              value = query,
              onValueChange = { query = it },
              label = "",
              placeholder = stringResource(R.string.search_loaded_sessions),
              clearable = true
            )
            Spacer(Modifier.height(Space.s))
            OptionGroup(
              options = sortOptions,
              selectedIndex = sort.ordinal,
              onSelect = {
                haptics.perform(HapticEvent.Selection)
                sort = SessionSort.entries[it]
              }
            )
          }
        }
      }
      if (state.deviceFilter != null && !staged) {
        item(key = "sessions-device-note") {
          Text(
            stringResource(R.string.device_scope_active),
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant,
            modifier = Modifier.padding(bottom = Space.s)
          )
        }
      }
      if (state.sessionsError != null) {
        item(key = "sessions-error") {
          AppCard(modifier = Modifier.padding(bottom = Space.m)) {
            Text(state.sessionsError, style = MaterialTheme.typography.bodyMedium, color = colors.error)
            Spacer(Modifier.height(Space.s))
            ActionButton(stringResource(R.string.retry), onRetrySessions, variant = ActionStyle.Outline)
          }
        }
      }
      if (state.sessionsLoading && rows.isEmpty()) {
        item(key = "sessions-loading") {
          Row(
            Modifier.padding(vertical = Space.l),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s)
          ) {
            Busy(size = 18.dp, strokeWidth = 2.dp)
            Text(stringResource(R.string.loading), style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
          }
        }
      } else if (rows.isEmpty()) {
        item(key = "sessions-empty") {
          EmptyState(
            title = if (query.isBlank()) "暂无对话记录" else "无匹配结果",
            text = stringResource(if (query.isBlank()) R.string.no_loaded_sessions else R.string.no_search_results),
            icon = Symbols.Chat
          )
        }
      } else {
        itemsIndexed(rows, key = { _, it -> it.key }) { index, row ->
          val session = row.session
          DataRow(
            primary = session.projectLabel?.takeIf { it.isNotBlank() }
              ?: session.sessionId?.takeIf { it.isNotBlank() }
              ?: stringResource(R.string.unnamed_session),
            secondary = stringResource(
              R.string.session_row_subtitle,
              session.client?.takeIf { it.isNotBlank() }?.let { ClientBranding.label(it) }
                ?: stringResource(R.string.unknown),
              session.sessionId ?: stringResource(R.string.no_session_id),
              session.deviceName ?: session.deviceId ?: stringResource(R.string.hub_wide)
            ),
            leading = { ClientMonogram(session.client.orEmpty(), size = 30.dp) },
            onClick = {
              haptics.perform(HapticEvent.Tap)
              onOpen(row.key)
            },
            trailingPrimary = formatTokensShort(session.totalTokens),
            trailingSecondary = cost.format(session.costUsd, compact = true),
            tertiary = listOfNotNull(
              session.models.keys.firstOrNull(),
              session.lastUsedAt?.let { formatRelativeTime(it) }
            ).joinToString(" · ").ifBlank { null },
            disclosure = true,
            dividerAbove = index > 0,
            groupPosition = listGroupPosition(index, rows.size)
          )
        }
      }
      if (state.stats?.sessionDetailsOmitted == true || state.stats?.periodProjectsOmitted == true) {
        item(key = "sessions-cap-note") {
          Text(
            stringResource(R.string.loaded_rows_may_be_capped),
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant,
            modifier = Modifier.padding(top = Space.m)
          )
        }
      }
    }
  }

  if (coui != null) {
    val searchPlaceholder = stringResource(R.string.search_loaded_sessions)
    CouiPageScaffold(
      title = stringResource(R.string.sessions_title),
      scrollState = listState,
      onBack = {
        haptics.perform(HapticEvent.Tap)
        onBack()
      },
      onHome = onHome,
      pinnedSubHeader = if (useKitSearch) {
        { collapsed ->
          CouiKitSearchBar(
            query = query,
            onQueryChange = { query = it },
            placeholder = searchPlaceholder,
            coui = coui,
            shadowProgress = collapsed
          )
        }
      } else null,
      content = renderList
    )
  } else {
    Column(Modifier.fillMaxSize()) {
      DetailBar(
        title = stringResource(R.string.sessions_title),
        subtitle = subtitle,
        onBack = {
          haptics.perform(HapticEvent.Tap)
          onBack()
        },
        onHome = onHome,
        scrolled = scrolled
      )
      renderList(null)
    }
  }
}

@Composable
fun SessionDetailScreen(
  state: HubUiState,
  key: String,
  onBack: () -> Unit,
  onOpenModel: ((String) -> Unit)? = null,
  onHome: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val normalized = state.normalizedSessionRows().firstOrNull { it.key == key }
  val haptics = rememberAppHaptics()
  val scrollState = rememberScrollState()
  val scrolled = rememberScrolledFlag(scrollState)
  val coui = LocalCouiColors.current
  val session = normalized?.session
  val renderDetail: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    if (session == null) {
      Box(
        if (innerPadding != null) Modifier.fillMaxSize().padding(innerPadding) else Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
      ) {
        EmptyState(text = "会话不在当前 Hub 快照中。")
      }
    } else {
      Column(
        if (innerPadding != null) {
          Modifier
            .fillMaxSize()
            .couiScroll(scrollState)
            .padding(innerPadding)
            .padding(start = Space.l, end = Space.l, top = 4.dp, bottom = Space.xxxl)
        } else {
          Modifier
            .fillMaxSize()
            .verticalScroll(scrollState)
            .padding(
              start = Space.l,
              end = Space.l,
              top = Space.m,
              bottom = Space.xxxl
            )
        },
        verticalArrangement = Arrangement.spacedBy(Space.m)
      ) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        val clientId = session.client.orEmpty()
        if (clientId.isNotBlank()) {
          ClientMonogram(clientId, size = 36.dp)
          Spacer(Modifier.width(Space.m))
        }
        Column(Modifier.weight(1f)) {
          Text(
            if (clientId.isBlank()) "未知客户端" else ClientBranding.label(clientId),
            style = MaterialTheme.typography.bodySmall,
            color = colors.primary
          )
          Text(
            session.projectLabel?.takeIf { it.isNotBlank() }
              ?: session.sessionId.orEmpty().ifBlank { key },
            style = MaterialTheme.typography.titleLargeEmphasized,
            color = colors.onSurface,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
          )
          if (!session.projectLabel.isNullOrBlank() && !session.sessionId.isNullOrBlank()) {
            Text(
              session.sessionId,
              style = MaterialTheme.typography.labelSmall,
              color = colors.onSurfaceVariant,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
          }
        }
      }
      MetricHeroCard(
        title = "累计用量",
        period = PeriodDto(totalTokens = session.totalTokens, costUsd = session.costUsd)
      )
      AppCard {
        Text("Token 类型", style = MaterialTheme.typography.titleMediumEmphasized, color = colors.onSurface)
        Spacer(Modifier.height(Space.m))
        val tokenParts = listOfNotNull(
          session.inputTokens?.let { "输入" to it },
          session.outputTokens?.let { "输出" to it },
          session.cacheReadTokens?.let { "缓存读取" to it },
          session.cacheWriteTokens?.let { "缓存写入" to it }
        )
        if (tokenParts.isNotEmpty()) SegmentedTokenBar(tokenParts)
        if (tokenParts.size < 4) {
          if (tokenParts.isNotEmpty()) Spacer(Modifier.height(Space.xs))
          Text(
            stringResource(R.string.token_components_partial),
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant
          )
        }
        session.reasoningTokens?.let {
          Spacer(Modifier.height(Space.xs))
          Text(
            stringResource(R.string.reasoning_tokens_overlap, it),
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant
          )
        }
        Spacer(Modifier.height(Space.m))
        Text(
          buildString {
            append("消息 ${session.messageCount}")
            session.startedAt?.takeIf { it.isNotBlank() }?.let {
              append(" · 开始 ${formatIsoCompact(it)}")
            }
            session.lastUsedAt?.takeIf { it.isNotBlank() }?.let {
              append(" · 最后活动 ${formatRelativeTime(it)}")
            }
          },
          style = MaterialTheme.typography.bodySmall,
          color = colors.onSurfaceVariant
        )
      }
      if (session.models.isNotEmpty()) {
        val sortedModels = session.models.entries.sortedByDescending { it.value }
        RowGroup {
          Column(
            Modifier.padding(
              start = Space.l,
              end = Space.l,
              top = Space.m,
              bottom = Space.s
            )
          ) {
            SectionHeader(title = "使用模型", subtitle = if (onOpenModel != null) "点击查看模型详情" else null)
          }
          sortedModels.forEach { (model, tokens) ->
            DataRow(
              primary = model,
              trailingPrimary = formatTokensShort(tokens),
              trailingSecondary = formatTokens(tokens),
              disclosure = onOpenModel != null,
              dividerAbove = true,
              onClick = onOpenModel?.let { open ->
                {
                  haptics.perform(HapticEvent.Tap)
                  open(model)
                }
              }
            )
          }
        }
      }
      Text(
        "此页展示当前周期已加载的会话快照；列表搜索与排序仅作用于这些行，不代表完整事件流水或逐时历史趋势。",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      }
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = "对话详情",
      scrollState = scrollState,
      onBack = { haptics.perform(HapticEvent.Tap); onBack() },
      onHome = onHome,
      content = renderDetail
    )
  } else {
    Column(Modifier.fillMaxSize()) {
      DetailBar(
        title = "对话详情",
        onBack = { haptics.perform(HapticEvent.Tap); onBack() },
        onHome = onHome,
        scrolled = scrolled
      )
      renderDetail(null)
    }
  }
}

@Composable
fun ProjectsScreen(
  state: HubUiState,
  onBack: () -> Unit,
  onEnsureDevice: (String) -> Unit,
  onEnsureRange: () -> Unit,
  onHome: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  val deviceDetailSupported = state.authorization?.capabilities?.deviceDetail == true
  val rangeSupported = state.authorization?.capabilities?.usageRange == true
  LaunchedEffect(state.deviceFilter, state.analyticsPeriod, deviceDetailSupported, rangeSupported) {
    if (state.analyticsPeriod.needsRange) {
      if (rangeSupported && state.customRangeResult == null && !state.customRangeLoading) onEnsureRange()
    } else {
      val deviceId = state.deviceFilter
      if (deviceId != null && deviceDetailSupported && deviceId !in state.deviceDetails) {
        onEnsureDevice(deviceId)
      }
    }
  }
  var query by rememberSaveable { mutableStateOf("") }
  var sort by rememberSaveable { mutableStateOf(ProjectSort.Tokens) }
  val period = ScopePeriod.resolve(state)
  val projects = queryProjects(period?.projects.orEmpty(), query, sort)
  val cost = rememberCostFormatter()

  val coui = LocalCouiColors.current
  val useKitSearch = coui != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
  val subtitle = stringResource(R.string.loaded_projects_cap, period?.projects.orEmpty().size)

  val renderList: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    val listPadding = if (innerPadding != null) {
      rememberCouiContentPadding(innerPadding, start = Space.l, end = Space.l, top = 2.dp, bottom = Space.xxxl)
    } else {
      PaddingValues(
        start = Space.l,
        end = Space.l,
        top = Space.m,
        bottom = Space.xxxl
      )
    }
    LazyColumn(
      state = listState,
      modifier = Modifier.fillMaxSize(),
      overscrollEffect = rememberCouiListOverscroll(),
      contentPadding = listPadding,
      verticalArrangement = Arrangement.spacedBy(0.dp)
    ) {
      if (innerPadding != null) {
        item(key = "projects-subtitle") {
          CouiPageSubtitle(subtitle, horizontalPadding = 8.dp)
        }
      }
      item(key = "projects-controls") {
        val sortOptions = listOf(
          stringResource(R.string.sort_tokens),
          stringResource(R.string.sort_cost),
          stringResource(R.string.sort_name)
        )
        if (useKitSearch) {
          OptionGroup(
            options = sortOptions,
            selectedIndex = sort.ordinal,
            onSelect = {
              haptics.perform(HapticEvent.Selection)
              sort = ProjectSort.entries[it]
            },
            modifier = Modifier.padding(bottom = Space.m)
          )
        } else {
          AppCard(modifier = Modifier.padding(bottom = Space.m)) {
            FormField(
              value = query,
              onValueChange = { query = it },
              label = "",
              placeholder = stringResource(R.string.search_loaded_projects),
              clearable = true
            )
            Spacer(Modifier.height(Space.s))
            OptionGroup(
              options = sortOptions,
              selectedIndex = sort.ordinal,
              onSelect = {
                haptics.perform(HapticEvent.Selection)
                sort = ProjectSort.entries[it]
              }
            )
          }
        }
      }
      if (projects.isEmpty()) {
        item(key = "projects-empty") {
          if (period == null) {
            Row(
              Modifier.padding(vertical = Space.l),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(Space.s)
            ) {
              Busy(size = 18.dp, strokeWidth = 2.dp)
              Text(stringResource(R.string.loading), style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
            }
          } else {
            EmptyState(
              title = if (query.isBlank()) "暂无项目数据" else "无匹配项目",
              text = stringResource(if (query.isBlank()) R.string.no_loaded_projects else R.string.no_search_results),
              icon = Symbols.Folder
            )
          }
        }
      } else {
        itemsIndexed(projects, key = { _, it -> it.id }) { index, project ->
          val client = project.clients.keys.firstOrNull()
          DataRow(
            primary = project.label.ifBlank { project.id },
            secondary = stringResource(R.string.project_client_count, project.clients.size),
            leading = { ClientMonogram(client.orEmpty(), size = 30.dp) },
            trailingPrimary = formatTokensShort(project.tokens),
            trailingSecondary = cost.format(project.costUsd, compact = true),
            tertiary = project.clients.keys.map { ClientBranding.label(it) }.joinToString(" · ").ifEmpty { project.id },
            dividerAbove = index > 0,
            groupPosition = listGroupPosition(index, projects.size)
          )
        }
      }
      if (state.stats?.periodProjectsOmitted == true || state.stats?.sessionDetailsOmitted == true) {
        item(key = "projects-cap-note") {
          Text(
            stringResource(R.string.loaded_rows_may_be_capped),
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant,
            modifier = Modifier.padding(top = Space.m)
          )
        }
      }
    }
  }

  if (coui != null) {
    val searchPlaceholder = stringResource(R.string.search_loaded_projects)
    CouiPageScaffold(
      title = stringResource(R.string.projects_title),
      scrollState = listState,
      onBack = {
        haptics.perform(HapticEvent.Tap)
        onBack()
      },
      onHome = onHome,
      pinnedSubHeader = if (useKitSearch) {
        { collapsed ->
          CouiKitSearchBar(
            query = query,
            onQueryChange = { query = it },
            placeholder = searchPlaceholder,
            coui = coui,
            shadowProgress = collapsed
          )
        }
      } else null,
      content = renderList
    )
  } else {
    Column(Modifier.fillMaxSize()) {
      DetailBar(
        title = stringResource(R.string.projects_title),
        subtitle = subtitle,
        onBack = {
          haptics.perform(HapticEvent.Tap)
          onBack()
        },
        onHome = onHome,
        scrolled = scrolled
      )
      renderList(null)
    }
  }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PricingScreen(state: HubUiState, viewModel: HubViewModel, onBack: () -> Unit, onHome: (() -> Unit)? = null) {
  // A restored detail route can outlive the connection that opened it.
  val ready = state.management as? ManagementCapabilities.Ready
  if (ready?.pricing != true) {
    Column(Modifier.fillMaxSize()) {
      DetailBar("定价", onBack = onBack, onHome = onHome)
      if (ready == null) ManagementStatus(state.management, viewModel::retryManagementCapabilities)
      else EmptyState(text = "当前连接无法管理手动定价。")
    }
    return
  }
  LaunchedEffect(ready) { viewModel.refreshPricing() }
  val haptics = rememberAppHaptics()
  val colors = MaterialTheme.colorScheme
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  var editingKey by rememberSaveable { mutableStateOf<String?>(null) }
  val editing = state.pricing.firstOrNull { pricingScopeKey(it) == editingKey }
  var showNew by rememberSaveable { mutableStateOf(false) }
  var deletingKey by rememberSaveable { mutableStateOf<String?>(null) }
  val deleting = state.pricing.firstOrNull { pricingScopeKey(it) == deletingKey }

  val receipt = rememberSaveable(editingKey, showNew, deletingKey) { state.pricingReceipt }
  LaunchedEffect(state.pricingReceipt) {
    if (state.pricingReceipt > receipt) {
      editingKey = null
      showNew = false
      deletingKey = null
    }
  }
  val coui = LocalCouiColors.current
  val renderPricingList: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    val listPadding = if (innerPadding != null) {
      rememberCouiContentPadding(innerPadding, start = Space.l, end = Space.l, top = 4.dp, bottom = Space.xxxl)
    } else {
      PaddingValues(
        start = Space.l,
        end = Space.l,
        top = Space.m,
        bottom = Space.xxxl
      )
    }
    LazyColumn(
      state = listState,
      modifier = Modifier.fillMaxSize(),
      overscrollEffect = rememberCouiListOverscroll(),
      contentPadding = listPadding,
      verticalArrangement = Arrangement.spacedBy(0.dp)
    ) {
        item(key = "pricing-note") {
          Text(
            "此处仅管理手动定价，设备、客户端与提供方留空表示任意范围；修改价格只影响未来产生的用量记录，已写入历史事件的费用快照不会重算。",
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant,
            modifier = Modifier.padding(bottom = Space.m)
          )
        }
        state.pricingError?.let { message ->
          item(key = "pricing-error") { Text(message, color = colors.error) }
        }
        item(key = "pricing-actions") {
          FlowRow(
            modifier = Modifier
              .fillMaxWidth()
              .padding(bottom = Space.m),
            horizontalArrangement = Arrangement.spacedBy(Space.s),
            verticalArrangement = Arrangement.spacedBy(Space.s)
          ) {
            ActionButton(
              label = "新增定价",
              onClick = {
                haptics.perform(HapticEvent.Tap)
                showNew = true
              },
              leadingIcon = Symbols.Add
            )
          }
        }
        if (state.pricing.isEmpty()) {
          item(key = "pricing-empty") {
            EmptyState(text = "Hub 尚未配置任何手动定价。可按设备、客户端与提供方限定作用范围。")
          }
        } else {
          itemsIndexed(
            items = state.pricing,
            key = { _, pricing -> pricingScopeKey(pricing) }
          ) { index, pricing ->
            PricingRow(
              pricing = pricing,
              dividerAbove = index > 0,
              groupPosition = listGroupPosition(index, state.pricing.size),
              onEdit = {
                haptics.perform(HapticEvent.Tap)
                editingKey = pricingScopeKey(pricing)
              },
              onDelete = {
                haptics.perform(HapticEvent.Tap)
                deletingKey = pricingScopeKey(pricing)
              }
            )
          }
        }
      }
  }

  Box(Modifier.fillMaxSize()) {
    if (coui != null) {
      CouiPageScaffold(
        title = "定价",
        scrollState = listState,
        onBack = {
          haptics.perform(HapticEvent.Tap)
          onBack()
        },
        onHome = onHome,
        actions = {
          IconAction(
            icon = Symbols.ArrowSync,
            contentDescription = "刷新定价",
            onClick = {
              haptics.perform(HapticEvent.Refresh)
              viewModel.refreshPricing()
            },
            tint = colors.onSurface
          )
        },
        content = renderPricingList
      )
    } else {
      Column(Modifier.fillMaxSize()) {
        DetailBar(
          title = "定价",
          onBack = {
            haptics.perform(HapticEvent.Tap)
            onBack()
          },
          onHome = onHome,
          scrolled = scrolled,
          actions = {
            IconAction(
              icon = Symbols.ArrowSync,
              contentDescription = "刷新定价",
              onClick = {
                haptics.perform(HapticEvent.Refresh)
                viewModel.refreshPricing()
              },
              tint = colors.onSurface
            )
          }
        )
        renderPricingList(null)
      }
    }
  }

  if (showNew || editing != null) {
    val previous = remember(editingKey) { editing }
    PricingEditorDialog(
      existing = previous,
      onDismiss = { if (!state.pricingBusy) { showNew = false; editingKey = null } },
      busy = state.pricingBusy,
      failure = state.pricingError,
      onSave = { copy, request ->
        viewModel.savePricing(request, previous = previous.takeUnless { copy })
      },
      suggestions = state.pricingSuggestions
    )
  }
  if (deleting != null) {
    val target = deleting
    FormDialog(
      onDismissRequest = {
        haptics.perform(HapticEvent.Tap)
        if (!state.pricingBusy) deletingKey = null
      },
      title = "删除模型定价",
      subtitle = "${target.model.ifBlank { "未命名模型" }} · ${pricingScopeLabel(target)}",
      confirmText = "删除",
      onConfirm = {
        haptics.perform(HapticEvent.Confirm)
        viewModel.deletePricing(target)
      },
      dismissText = "取消"
    ) {
      state.pricingError?.let { Text(it, color = colors.error) }
      Text(
        "删除后该范围将回退到其他匹配规则或采集器回退费用。",
        style = MaterialTheme.typography.bodyMedium,
        color = colors.onSurfaceVariant
      )
    }
  }
}

@Composable
private fun PricingRow(
  pricing: PricingDto,
  dividerAbove: Boolean,
  groupPosition: ListGroupPosition,
  onEdit: () -> Unit,
  onDelete: () -> Unit
) {
  val colors = MaterialTheme.colorScheme
  DataRow(
    primary = pricing.model.ifBlank { "未命名模型" },
    secondary = pricingScopeLabel(pricing),
    tertiary = "输入 ${pricing.inputPricePerMillion} · 输出 ${pricing.outputPricePerMillion} · " +
      "缓存读 ${pricing.cacheReadPricePerMillion} · 缓存写 ${pricing.cacheWritePricePerMillion} / 百万 · " +
      "${pricingSourceZh(pricing.source)} · ${pricing.updatedAt?.let { formatRelativeTime(it) } ?: "未知时间"}",
    disclosure = true,
    dividerAbove = dividerAbove,
    groupPosition = groupPosition,
    trailing = {
      IconAction(
        icon = Symbols.Delete,
        contentDescription = "删除 ${pricing.model} 定价",
        onClick = onDelete,
        tint = colors.error,
        targetSize = 40.dp,
        iconSize = 18.dp
      )
    },
    onClick = onEdit
  )
}

private fun pricingScopeKey(pricing: PricingDto): String =
  pricingScopeKey(pricing.model, pricing.deviceId, pricing.client, pricing.provider)

private fun pricingScopeKey(model: String, deviceId: String, client: String, provider: String): String =
  listOf(model, deviceId, client, provider).joinToString("\u0000") { it.trim() }

private fun pricingScopeLabel(pricing: PricingDto): String =
  "设备 ${pricing.deviceId.ifBlank { "任意" }} · 客户端 ${pricing.client.ifBlank { "任意" }} · " +
    "提供方 ${pricing.provider.ifBlank { "任意" }}"

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun PricingEditorDialog(
  existing: PricingDto?,
  onDismiss: () -> Unit,
  onSave: (Boolean, PricingRequestDto) -> Unit,
  busy: Boolean = false,
  failure: String? = null,
  suggestions: List<PricingSuggestionDto> = emptyList()
) {
  val haptics = rememberAppHaptics()
  val existingKey = existing?.let { pricingScopeKey(it) }
  var model by rememberSaveable(existingKey) { mutableStateOf(existing?.model.orEmpty()) }
  var deviceId by rememberSaveable(existingKey) { mutableStateOf(existing?.deviceId.orEmpty()) }
  var client by rememberSaveable(existingKey) { mutableStateOf(existing?.client.orEmpty()) }
  var provider by rememberSaveable(existingKey) { mutableStateOf(existing?.provider.orEmpty()) }
  var input by rememberSaveable(existingKey) { mutableStateOf(existing?.inputPricePerMillion?.toString().orEmpty()) }
  var output by rememberSaveable(existingKey) { mutableStateOf(existing?.outputPricePerMillion?.toString().orEmpty()) }
  var cacheRead by rememberSaveable(existingKey) { mutableStateOf(existing?.cacheReadPricePerMillion?.toString().orEmpty()) }
  var cacheWrite by rememberSaveable(existingKey) { mutableStateOf(existing?.cacheWritePricePerMillion?.toString().orEmpty()) }
  val values = listOf(input, output, cacheRead, cacheWrite).map { it.nonNegativeAmount() }
  var copy by rememberSaveable(existingKey) { mutableStateOf(false) }
  val unlocked = (existing == null || copy) && !busy
  val valid = !busy && model.isNotBlank() && values.all { it != null }
  val trimmedModel = model.trim()
  val matchingSuggestions = suggestions.filter {
    trimmedModel.isBlank() || it.model.trim().equals(trimmedModel, ignoreCase = true)
  }
  // Filter chips by the current model when observed; fall back to every observed
  // tuple so a new model can still pick a known device/client/provider.
  val activeSuggestions = matchingSuggestions.ifEmpty { suggestions }
  val deviceOptions = pricingSuggestionValues(activeSuggestions) { it.deviceId }
  val clientOptions = pricingSuggestionValues(activeSuggestions) { it.client }
  val providerOptions = pricingSuggestionValues(activeSuggestions) { it.provider }
  FormDialog(
    onDismissRequest = {
      haptics.perform(HapticEvent.Tap)
      onDismiss()
    },
    title = if (existing == null) "新增模型定价" else "编辑模型定价",
    subtitle = "仅管理手动单价；设备、客户端与提供方留空表示任意范围。每项以美元计，免费项目填 0。",
    confirmText = if (copy) "另存" else "保存",
    onConfirm = if (valid) {
      {
        haptics.perform(HapticEvent.Confirm)
        onSave(
          copy,
          PricingRequestDto(
            model = trimmedModel,
            deviceId = deviceId.trim(),
            client = client.trim(),
            provider = provider.trim(),
            inputPricePerMillion = values[0]!!,
            outputPricePerMillion = values[1]!!,
            cacheReadPricePerMillion = values[2]!!,
            cacheWritePricePerMillion = values[3]!!
          )
        )
      }
    } else {
      null
    },
    dismissText = "取消"
  ) {
    // Eight fields plus a keyboard is more than a short phone has: the body
    // scrolls inside a capped panel rather than pushing the buttons off-screen.
    Column(
      Modifier.fillMaxWidth(),
      verticalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      failure?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      if (existing != null) {
        ActionButton(if (copy) "取消另存" else "另存为新规则", {
          copy = !copy
          if (!copy) {
            model = existing.model
            deviceId = existing.deviceId
            client = existing.client
            provider = existing.provider
          }
        }, enabled = !busy)
        if (copy) Text("原规则将保留，请选择尚未使用的范围。")
      }
      FormField(
        value = model,
        onValueChange = { model = it },
        label = "模型",
        enabled = unlocked
      )
      FormField(
        value = deviceId,
        onValueChange = { deviceId = it },
        label = "设备（可选）",
        placeholder = "留空表示任意设备",
        enabled = unlocked, clearable = unlocked
      )
      if (deviceOptions.isNotEmpty() && unlocked) {
        SuggestionChips(deviceOptions) { deviceId = it }
      }
      FormField(
        value = client,
        onValueChange = { client = it },
        label = "客户端（可选）",
        placeholder = "留空表示任意客户端",
        enabled = unlocked, clearable = unlocked
      )
      if (clientOptions.isNotEmpty() && unlocked) {
        SuggestionChips(clientOptions) { client = it }
      }
      FormField(
        value = provider,
        onValueChange = { provider = it },
        label = "提供方（可选）",
        placeholder = "留空表示任意提供方",
        enabled = unlocked, clearable = unlocked
      )
      if (providerOptions.isNotEmpty() && unlocked) {
        SuggestionChips(providerOptions) { provider = it }
      }
      PriceField("输入 / 百万", input, { input = it }, enabled = !busy)
      PriceField("输出 / 百万", output, { output = it }, enabled = !busy)
      PriceField("缓存读取 / 百万", cacheRead, { cacheRead = it }, enabled = !busy)
      PriceField("缓存写入 / 百万", cacheWrite, { cacheWrite = it }, enabled = !busy)
    }
  }
}

private fun pricingSuggestionValues(
  suggestions: List<PricingSuggestionDto>,
  extract: (PricingSuggestionDto) -> String
): List<String> = suggestions.map { extract(it).trim() }.filter { it.isNotEmpty() }.distinct()

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SuggestionChips(options: List<String>, onPick: (String) -> Unit) {
  FlowRow(
    modifier = Modifier.fillMaxWidth(),
    horizontalArrangement = Arrangement.spacedBy(Space.xs),
    verticalArrangement = Arrangement.spacedBy(Space.xs)
  ) {
    options.forEach { option ->
      if (LocalComponentStyle.current.presentation.pages != null) {
        ActionButton(option, { onPick(option) }, variant = ActionStyle.Subtle)
      } else AssistChip(
        onClick = { onPick(option) },
        label = { Text(option, maxLines = 1, overflow = TextOverflow.Ellipsis) }
      )
    }
  }
}

@Composable
private fun PriceField(label: String, value: String, onChange: (String) -> Unit, enabled: Boolean) {
  FormField(
    value = value, enabled = enabled,
    onValueChange = onChange,
    label = label,
    keyboardType = KeyboardType.Decimal,
    errorText = if (value.isNotEmpty() && value.nonNegativeAmount() == null) "请输入非负数字。" else null,
    placeholder = "0.00"
  )
}
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(
  state: ConnectionUiState,
  viewModel: ConnectionViewModel,
  restartRealtime: () -> Unit,
  onBack: () -> Unit, onHome: (() -> Unit)? = null,
  hubRates: Map<String, Double> = emptyMap(),
  hubRatesDate: String? = null,
  updateViewModel: UpdateViewModel,
  preferencesViewModel: PreferencesViewModel = hiltViewModel(),
  initialTab: Int = 0
) {
  val coui = LocalCouiColors.current
  if (state.loading) {
    Box(
      Modifier
        .fillMaxSize()
        .background(coui?.pageBackground ?: MaterialTheme.colorScheme.background),
      contentAlignment = Alignment.Center
    ) {
      Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s)
      ) {
        Busy(size = 20.dp, strokeWidth = 2.dp)
        Text("正在读取连接设置…", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
      }
    }
    return
  }
  val colors = MaterialTheme.colorScheme
  val uriHandler = LocalUriHandler.current
  val context = LocalContext.current
  val prefs by preferencesViewModel.preferences.collectAsStateWithLifecycle()
  val updateState by updateViewModel.state.collectAsStateWithLifecycle()
  val haptics = rememberAppHaptics()
  val settingsTabs = listOf("外观", "交互与连接", "版本与更新")
  var settingsTab by rememberSaveable { mutableStateOf(initialTab.coerceIn(0, settingsTabs.lastIndex)) }
  val pageScrolls = listOf(rememberScrollState(), rememberScrollState(), rememberScrollState())
  val scrollState = pageScrolls[settingsTab]
  val scrolled = rememberScrolledFlag(scrollState)
  var confirmingClearConnection by rememberSaveable { mutableStateOf(false) }
  val renderSettingsBody: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    Column(
      if (innerPadding != null) {
        Modifier
          .fillMaxSize()
          .couiScroll(scrollState)
          .padding(innerPadding)
          .padding(top = Space.s, bottom = Space.xxxl)
      } else {
        Modifier
          .fillMaxSize()
          .verticalScroll(scrollState)
          .padding(top = Space.m, bottom = Space.xxxl)
      },
      verticalArrangement = Arrangement.spacedBy(Space.l)
    ) {
      // Group 1: 外观与显示
      if (settingsTab == 0) SettingsGroup(title = "外观与显示") {
        Column(
          Modifier.padding(horizontal = Space.l),
          verticalArrangement = Arrangement.spacedBy(Space.m)
        ) {
          AppCard {
            SectionHeader(
              title = "外观与主题色",
              subtitle = "「系统」在 Android 12+ 下会跟随壁纸取色。"
            )
            Spacer(Modifier.height(Space.m))
            if (coui != null) {
              StyleChooserButton(showDefault = true)
              Spacer(Modifier.height(Space.s))
            }
            val selectStyle = com.igng.tokenmonitor.android.ui.LocalSelectStyle.current
            ComponentStylePicker { id ->
              if (selectStyle == null) preferencesViewModel.setComponentStyle(id) else selectStyle(id)
              haptics.perform(HapticEvent.Selection)
            }
            Spacer(Modifier.height(Space.l))
            Text(
              "外观模式",
              style = MaterialTheme.typography.bodySmall,
              fontWeight = FontWeight.SemiBold,
              color = colors.onSurfaceVariant
            )
            Spacer(Modifier.height(Space.xs))
            val themeModes = ThemeMode.entries
            OptionGroup(
              options = themeModes.map { it.labelZh },
              selectedIndex = themeModes.indexOf(prefs.themeMode).coerceAtLeast(0),
              onSelect = { index ->
                preferencesViewModel.setThemeMode(themeModes[index])
                haptics.perform(HapticEvent.Selection)
              }
            )
            Spacer(Modifier.height(Space.l))
            Text(
              "主题色",
              style = MaterialTheme.typography.bodySmall,
              fontWeight = FontWeight.SemiBold,
              color = colors.onSurfaceVariant
            )
            Spacer(Modifier.height(Space.xs))
            Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
              listOf(
                listOf(ThemeSeedId.System, ThemeSeedId.Blue, ThemeSeedId.Green, ThemeSeedId.Purple),
                listOf(ThemeSeedId.Teal, ThemeSeedId.Orange, ThemeSeedId.Rose)
              ).forEach { rowSeeds ->
                Row(
                  Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.spacedBy(Space.m)
                ) {
                  rowSeeds.forEach { seed ->
                    val selected = prefs.themeSeed == seed
                    val swatch = themeSeedSwatch(seed)
                    val interaction = remember { MutableInteractionSource() }
                    val pressed by interaction.collectIsPressedAsState()
                    Column(
                      horizontalAlignment = Alignment.CenterHorizontally,
                      modifier = Modifier
                        .weight(1f)
                        .clip(GroupShapes.controlCorner)
                        .background(
                          if (pressed) colors.surfaceContainerHighest else Color.Transparent
                        )
                        .selectable(
                          selected = selected,
                          role = Role.RadioButton,
                          interactionSource = interaction,
                          indication = androidx.compose.foundation.LocalIndication.current
                        ) {
                          preferencesViewModel.setThemeSeed(seed)
                          haptics.perform(HapticEvent.Selection)
                        }
                        .then(
                          Modifier.focusOutline(interaction, GroupShapes.controlCorner)
                        )
                        .padding(vertical = Space.xs)
                    ) {
                      val couiSwatch = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
                      if (couiSwatch != null) {
                        Box(
                          modifier = Modifier
                            .size(46.dp)
                            .then(
                              if (selected) Modifier.border(2.dp, swatch, CircleShape) else Modifier
                            )
                            .padding(3.5.dp)
                            .clip(CircleShape)
                            .background(swatch, CircleShape),
                          contentAlignment = Alignment.Center
                        ) {
                          if (selected) {
                            Icon(
                              painter = painterResource(Symbols.Checkmark),
                              contentDescription = null,
                              modifier = Modifier.size(18.dp),
                              tint = Color.White
                            )
                          }
                        }
                      } else {
                        Box(
                          Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .background(swatch)
                            .border(
                              width = if (selected) 2.5.dp else 1.dp,
                              color = if (selected) colors.primary else colors.outline,
                              shape = CircleShape
                            ),
                          contentAlignment = Alignment.Center
                        ) {
                          if (selected) {
                            Icon(
                              painter = painterResource(Symbols.Checkmark),
                              contentDescription = null,
                              modifier = Modifier.size(20.dp),
                              tint = Color.White
                            )
                          }
                        }
                      }
                      Spacer(Modifier.height(Space.xs))
                      Text(
                        seed.labelZh,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (selected) colors.primary else colors.onSurfaceVariant,
                        maxLines = 1
                      )
                    }
                  }
                  if (rowSeeds.size < 4) {
                    repeat(4 - rowSeeds.size) { Spacer(Modifier.weight(1f)) }
                  }
                }
              }
            }
          }

          AppCard {
            SectionHeader(
              title = "显示币种与首页展示",
              subtitle = "费用按 Hub 展示汇率折算；汇率缺失时回退美元。"
            )
            Spacer(Modifier.height(Space.m))
            val currencies = DisplayCurrency.entries
            OptionGroup(
              options = currencies.map { it.code },
              selectedIndex = currencies.indexOf(prefs.currency).coerceAtLeast(0),
              onSelect = { index ->
                preferencesViewModel.setCurrency(currencies[index])
                haptics.perform(HapticEvent.Selection)
              }
            )
            Spacer(Modifier.height(Space.xs))
            Text(
              if (hubRates.isEmpty()) "尚未取得汇率，费用以 US$ 显示。"
              else "汇率日期 ${hubRatesDate ?: "未知"} · 可用币种 ${hubRates.keys.joinToString()}",
              style = MaterialTheme.typography.labelSmall,
              color = colors.onSurfaceVariant
            )
            Spacer(Modifier.height(Space.m))
            DataRow(
              primary = "首页额度账号数",
              secondary = "总览页最多展示 1–12 个账号",
              dividerAbove = true,
              contentPadding = 0.dp,
              trailing = {
                val couiStepper = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
                Row(
                  verticalAlignment = Alignment.CenterVertically,
                  horizontalArrangement = Arrangement.spacedBy(if (couiStepper != null) 4.dp else Space.xs)
                ) {
                  if (couiStepper != null) {
                    CouiStepperCircle(
                      glyph = "−",
                      enabled = prefs.homeLimitAccountCount > 1,
                      description = "减少首页额度账号数",
                      coui = couiStepper,
                      onClick = {
                        preferencesViewModel.setHomeLimitAccountCount(prefs.homeLimitAccountCount - 1)
                        haptics.perform(HapticEvent.Selection)
                      }
                    )
                  } else {
                    ActionButton(
                      label = "−",
                      onClick = {
                        preferencesViewModel.setHomeLimitAccountCount(prefs.homeLimitAccountCount - 1)
                        haptics.perform(HapticEvent.Selection)
                      },
                      variant = ActionStyle.Outline,
                      enabled = prefs.homeLimitAccountCount > 1,
                      contentDescription = "减少首页额度账号数"
                    )
                  }
                  Text(
                    prefs.homeLimitAccountCount.toString(),
                    style = MaterialTheme.typography.titleMediumEmphasized.copy(fontFeatureSettings = "tnum"),
                    fontWeight = FontWeight.SemiBold,
                    color = colors.onSurface,
                    modifier = Modifier.padding(horizontal = Space.xs)
                  )
                  if (couiStepper != null) {
                    CouiStepperCircle(
                      glyph = "+",
                      enabled = prefs.homeLimitAccountCount < 12,
                      description = "增加首页额度账号数",
                      coui = couiStepper,
                      onClick = {
                        preferencesViewModel.setHomeLimitAccountCount(prefs.homeLimitAccountCount + 1)
                        haptics.perform(HapticEvent.Selection)
                      }
                    )
                  } else {
                    ActionButton(
                      label = "+",
                      onClick = {
                        preferencesViewModel.setHomeLimitAccountCount(prefs.homeLimitAccountCount + 1)
                        haptics.perform(HapticEvent.Selection)
                      },
                      variant = ActionStyle.Outline,
                      enabled = prefs.homeLimitAccountCount < 12,
                      contentDescription = "增加首页额度账号数"
                    )
                  }
                }
              }
            )
          }
        }
      }

      // Group 2: 交互与连接
      if (settingsTab == 1) SettingsGroup(title = "交互与连接") {
        Column(
          Modifier.padding(horizontal = Space.l),
          verticalArrangement = Arrangement.spacedBy(Space.m)
        ) {
          AppCard {
            SectionHeader(
              title = "触感反馈",
              subtitle = "开启后，按钮、切换、成功、错误与刷新会提供增强震动反馈。"
            )
            Spacer(Modifier.height(Space.s))
            Text("动态效果", style = MaterialTheme.typography.titleMediumEmphasized)
            if (coui != null) Spacer(Modifier.height(6.dp))
            OptionGroup(
              listOf("系统", "减少", "完整"), prefs.reduceMotionMode.ordinal,
              { preferencesViewModel.setReduceMotionMode(ReduceMotionMode.entries[it]) }
            )
            Spacer(Modifier.height(Space.m))
            val hapticsEnabled = prefs.hapticsMode != HapticsMode.Off
            DataRow(
              primary = "触感震动",
              secondary = "切换、成功、错误等使用增强震动模式。",
              trailing = {
                SwitchRow(
                  checked = hapticsEnabled,
                  onCheckedChange = { enabled ->
                    val mode = if (enabled) HapticsMode.Enhanced else HapticsMode.Off
                    preferencesViewModel.setHapticsMode(mode)
                    if (enabled) {
                      haptics.perform(HapticEvent.Confirm, forceMode = mode)
                    }
                  },
                  label = "触感震动"
                )
              },
              contentPadding = 0.dp
            )
            if (hapticsEnabled) {
              Spacer(Modifier.height(Space.m))
              FlowRow(
                horizontalArrangement = Arrangement.spacedBy(Space.s),
                verticalArrangement = Arrangement.spacedBy(Space.s)
              ) {
                ActionButton(
                  label = "试听成功",
                  onClick = { haptics.perform(HapticEvent.Success) },
                  variant = ActionStyle.Outline
                )
                ActionButton(
                  label = "试听错误",
                  onClick = { haptics.perform(HapticEvent.Error) },
                  variant = ActionStyle.Outline
                )
                ActionButton(
                  label = "试听刷新",
                  onClick = { haptics.perform(HapticEvent.Refresh) },
                  variant = ActionStyle.Outline
                )
              }
            }
          }

          AppCard {
            SectionHeader(
              title = "Hub 连接",
              subtitle = "只读连到一台 Docker Compose Hub；密钥以系统加密存储保存在本机。"
            )
            Spacer(Modifier.height(Space.m))
            FormField(
              value = state.hubUrl,
              onValueChange = viewModel::updateUrl, enabled = !state.saving,
              label = "Hub URL",
              placeholder = "https://hub.example.com",
              keyboardType = KeyboardType.Uri,
              clearable = true
            )
            Spacer(Modifier.height(Space.l))
            FormField(
              value = state.secret,
              onValueChange = viewModel::updateSecret, enabled = !state.saving,
              label = "共享密钥",
              isPassword = true,
              supportingText = if (state.connectedWithSession) {
                "此设备已使用独立会话登录；共享密钥未保存在本机。重新输入可换发新会话。"
              } else {
                "用于换取此设备的独立会话；保存后不会回显。"
              }
            )
            Spacer(Modifier.height(Space.l))
            DataRow(
              primary = "允许远程 HTTP 连接",
              secondary = "用于无 TLS 的外网穿透或局域网；数据在传输中不会加密。",
              trailing = {
                SwitchRow(
                  checked = state.allowInsecureHttp, enabled = !state.saving,
                  onCheckedChange = { checked ->
                    haptics.perform(HapticEvent.Selection)
                    viewModel.updateAllowInsecureHttp(checked)
                  },
                  label = "允许远程 HTTP 连接"
                )
              },
              contentPadding = 0.dp
            )
            Spacer(Modifier.height(Space.l))
            FlowRow(
              horizontalArrangement = Arrangement.spacedBy(Space.s),
              verticalArrangement = Arrangement.spacedBy(Space.s)
            ) {
              ActionButton(
                label = if (state.testing) "测试中" else "测试连接",
                onClick = {
                  haptics.perform(HapticEvent.Confirm)
                  viewModel.testConnection()
                },
                enabled = !state.busy
              )
              ActionButton(
                label = "加密保存", enabled = !state.busy,
                onClick = {
                  haptics.perform(HapticEvent.Success)
                  viewModel.save(onSaved = restartRealtime)
                },
                variant = ActionStyle.Outline
              )
            }
            Spacer(Modifier.height(Space.s))
            ActionButton(
              label = "清除本机连接", enabled = !state.busy,
              onClick = {
                haptics.perform(HapticEvent.Selection)
                confirmingClearConnection = true
              },
              variant = ActionStyle.Quiet
            )
          }
        }
      }

      // Group 3: 应用与更新
      if (settingsTab == 2) SettingsGroup(title = "应用与更新") {
        Column(
          Modifier.padding(horizontal = Space.l),
          verticalArrangement = Arrangement.spacedBy(Space.m)
        ) {
          UpdateCard(
            state = updateState,
            onChannelChange = updateViewModel::setChannel,
            onCheck = {
              haptics.perform(HapticEvent.Refresh)
              updateViewModel.checkForUpdate()
            },
            onDownload = {
              haptics.perform(HapticEvent.Confirm)
              updateViewModel.downloadUpdate()
            },
            onCancelDownload = {
              haptics.perform(HapticEvent.Tap)
              updateViewModel.cancelDownload()
            },
            onInstall = {
              haptics.perform(HapticEvent.Confirm)
              updateViewModel.requestInstall()
            },
            onOpenPermissionSettings = {
              haptics.perform(HapticEvent.Tap)
              if (!openInstallPermissionSettings(context)) {
                updateViewModel.onInstallSettingsUnavailable()
              }
            },
            onOpenRelease = { url ->
              haptics.perform(HapticEvent.Tap)
              uriHandler.openUri(url)
            }
          )
          AppCard {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Icon(
                painter = painterResource(Symbols.Info),
                contentDescription = null,
                tint = colors.primary
              )
              Spacer(Modifier.width(Space.s))
              Text(
                "关于",
                style = MaterialTheme.typography.titleMediumEmphasized,
                color = colors.onSurface
              )
            }
            Spacer(Modifier.height(Space.s))
            Text(
              "本软件遵循 MIT License 开源协议。",
              style = MaterialTheme.typography.bodyMedium,
              color = colors.onSurface
            )
            state.health?.version?.let {
              Spacer(Modifier.height(Space.xs))
              Text(
                "当前连接 Hub 版本：$it",
                style = MaterialTheme.typography.bodySmall,
                color = colors.onSurfaceVariant
              )
            }
          }
        }
      }
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = "设置",
      scrollState = scrollState,
      onBack = { haptics.perform(HapticEvent.Tap); onBack() },
      onHome = onHome,
      pinnedSubHeader = {
        SectionTabs(
          settingsTabs,
          settingsTab,
          onSelect = { settingsTab = it },
          showTrack = true
        )
      },
      content = renderSettingsBody
    )
  } else {
    Column(Modifier.fillMaxSize()) {
      DetailBar(
        title = "设置",
        onBack = { haptics.perform(HapticEvent.Tap); onBack() },
        onHome = onHome,
        scrolled = scrolled
      )
      SectionTabs(
        settingsTabs,
        settingsTab,
        onSelect = { settingsTab = it },
        showTrack = true
      )
      renderSettingsBody(null)
    }
  }

  if (confirmingClearConnection) {
    FormDialog(
      onDismissRequest = { confirmingClearConnection = false },
      title = "清除本机连接",
      subtitle = "将移除本机保存的 Hub 地址与设备会话，清除后需要重新配置连接。",
      confirmText = "确认清除",
      onConfirm = {
        confirmingClearConnection = false
        haptics.perform(HapticEvent.Error)
        viewModel.clear(onCleared = restartRealtime)
      },
      dismissText = "取消"
    ) {
      Text(
        "此操作只清理本机凭据，不会影响 Hub 或其他设备上的历史数据。",
        style = MaterialTheme.typography.bodyMedium,
        color = colors.onSurfaceVariant
      )
    }
  }
}

@Composable
private fun UpdateCard(
  state: UpdateUiState,
  onCheck: () -> Unit,
  onChannelChange: (String) -> Unit,
  onDownload: () -> Unit,
  onCancelDownload: () -> Unit,
  onInstall: () -> Unit,
  onOpenPermissionSettings: () -> Unit,
  onOpenRelease: (String) -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val info = state.info
  AppCard {
    SectionHeader(
      title = "版本与更新",
      subtitle = "本机直接从仓库检查和下载；安装由系统确认。"
    )
    Spacer(Modifier.height(Space.m))
    DataRow(
      primary = "当前版本",
      secondary = buildString {
        append("v")
        append(state.currentVersion)
        info?.currentChannel?.let {
          append(" · ")
          append(channelLabel(it))
        }
      },
      trailing = {
        ActionButton(
          label = if (state.checking) "检查中" else "检查更新",
          onClick = onCheck,
          enabled = !state.checking && !state.downloading,
          variant = ActionStyle.Outline,
          contentDescription = "检查 Android 应用更新"
        )
      },
      contentPadding = 0.dp
    )
    Spacer(Modifier.height(Space.m))
    Text(
      "更新通道",
      style = MaterialTheme.typography.bodySmall,
      fontWeight = FontWeight.SemiBold,
      color = colors.onSurfaceVariant
    )
    Spacer(Modifier.height(Space.xs))
    OptionGroup(
      options = listOf("稳定版", "预发布版"),
      selectedIndex = if (state.channel == "preview") 1 else 0,
      onSelect = { idx ->
        if (!state.checking && !state.downloading) {
          onChannelChange(if (idx == 1) "preview" else "stable")
        }
      }
    )
    Spacer(Modifier.height(Space.xs))
    Text(
      if (state.channel == "preview") "预发布版与正式版；切回稳定版只升级不降级。" else "仅正式版；切换通道不会降级。",
      style = MaterialTheme.typography.labelSmall,
      color = colors.onSurfaceVariant
    )
    if (info?.available == true) {
      Spacer(Modifier.height(Space.l))
      Text(
        "发现新版本 v${info.latestVersion.orEmpty()}",
        style = MaterialTheme.typography.titleMediumEmphasized,
        color = colors.onSurface
      )
      Spacer(Modifier.height(Space.xxs))
      Text(
        updateMetaLine(info),
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      if (!info.installable) {
        Spacer(Modifier.height(Space.s))
        Text(
          when (info.message) {
            "asset_missing" -> "该版本没有 Android 安装包，请打开 Releases 页面查看其他资产。"
            "checksum_missing" -> "该版本缺少 SHA-256 校验信息，无法在应用内安全安装。"
            else -> "该版本暂时无法在应用内安装。"
          },
          style = MaterialTheme.typography.bodyMedium,
          color = colors.error
        )
      }
      if (info.installable) {
        Spacer(Modifier.height(Space.m))
        when {
          state.downloading -> {
            val progress = state.progress
            if (progress != null) {
              Meter(fraction = progress)
            } else {
              Busy(size = 20.dp, strokeWidth = 2.dp)
            }
            Spacer(Modifier.height(Space.xs))
            Text(
              downloadLine(state),
              style = MaterialTheme.typography.bodySmall,
              color = colors.onSurfaceVariant
            )
            Spacer(Modifier.height(Space.s))
            ActionButton(
              label = "取消下载",
              onClick = onCancelDownload,
              variant = ActionStyle.Quiet
            )
          }
          state.downloadedUri != null -> {
            ActionButton(
              label = if (state.needsInstallPermission) "等待安装授权" else "安装已下载版本",
              onClick = onInstall,
              enabled = !state.needsInstallPermission,
              filledWidth = true
            )
          }
          else -> {
            ActionButton(
              label = "下载并安装",
              onClick = onDownload,
              filledWidth = true
            )
          }
        }
      }
      if (state.needsInstallPermission) {
        Spacer(Modifier.height(Space.m))
        Text(
          "系统尚未允许计然安装未知应用。授权后返回即可继续安装，无需重新下载。",
          style = MaterialTheme.typography.bodyMedium,
          color = colors.warning
        )
        Spacer(Modifier.height(Space.xs))
        ActionButton(
          label = "去允许安装",
          onClick = onOpenPermissionSettings,
          variant = ActionStyle.Outline
        )
      }
    }
    state.message?.let { message ->
      Spacer(Modifier.height(Space.m))
      Text(
        message,
        style = MaterialTheme.typography.bodyMedium,
        color = if (state.isError) colors.error else colors.onSurfaceVariant
      )
    }
    // This stays available after a failed repository check, which would
    // otherwise leave the user with a message and no way to reach the APK.
    val releaseUrl = info?.notesUrl
      ?: info?.releaseUrl
      ?: "https://github.com/IGNGserver/jiran-monitor/releases"
    Spacer(Modifier.height(Space.xs))
    ActionButton(
      label = if (info?.available == true) "查看更新说明" else "打开 Releases 页面",
      onClick = { onOpenRelease(releaseUrl) },
      variant = ActionStyle.Quiet
    )
  }
}

private fun updateMetaLine(info: AppUpdateDto): String = buildString {
  info.publishedAt?.takeIf { it.isNotBlank() }?.let {
    append("发布 ")
    append(formatIsoCompact(it))
    append(" · ")
  }
  info.assetSize?.takeIf { it > 0 }?.let {
    append(formatUpdateBytes(it))
    append(" · ")
  }
  append(channelLabel(info.latestChannel))
  append(" · 下载后由系统安装器确认")
}

private fun downloadLine(state: UpdateUiState): String {
  val percent = state.progress?.let { "${(it * 100).toInt()}% · " }.orEmpty()
  val total = state.totalBytes
  return if (total != null && total > 0) {
    "$percent${formatUpdateBytes(state.downloadedBytes)} / ${formatUpdateBytes(total)}"
  } else {
    "$percent${formatUpdateBytes(state.downloadedBytes)}"
  }
}

private fun formatUpdateBytes(bytes: Long): String = when {
  bytes >= 1024L * 1024L -> String.format(Locale.getDefault(), "%.1f MB", bytes / 1024.0 / 1024.0)
  bytes >= 1024L -> String.format(Locale.getDefault(), "%.0f KB", bytes / 1024.0)
  else -> "$bytes B"
}

private fun channelLabel(channel: String?): String = when (channel) {
  "preview", "test" -> "预发布渠道"
  "stable" -> "正式渠道"
  else -> "未知渠道"
}

@Composable
fun StatusScreen(
  stats: StatsDto?,
  onManage: () -> Unit,
  onOpenDevice: ((String) -> Unit)? = null,
  onHome: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  val quotaPage = LocalQuotaPage.current ?: rememberQuotaPage(stats?.limits)
  val providers = quotaPage.projection.rows
  val canManage = providers.isEmpty() || providers.any { it.reporting == null }
  val devices = stats?.devices.orEmpty()
  val keyed = remember(devices) { keyedDevices(devices) }
  val okCount = providers.count { provider ->
    !provider.stale && provider.status.equals("ok", ignoreCase = true) &&
      com.igng.tokenmonitor.android.ui.components.meteredLimitWindows(provider).none {
        (com.igng.tokenmonitor.android.ui.components.windowUsedPercent(it) ?: 0.0) >= 75.0
      }
  }
  val warnCount = providers.size - okCount
  val onlineCount = fleetOnlineCount(devices)
  val offlineCount = (devices.size - onlineCount).coerceAtLeast(0)

  val couiStatus = LocalCouiColors.current
  val renderStatusBody: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    if (providers.isEmpty() && devices.isEmpty()) {
      Box(
        if (innerPadding != null) Modifier.fillMaxSize().padding(innerPadding) else Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center
      ) {
        EmptyState(text = "暂无服务状态数据。")
      }
    } else {
      val listPadding = if (innerPadding != null) {
        rememberCouiContentPadding(innerPadding, start = Space.l, end = Space.l, top = 4.dp, bottom = Space.xxxl)
      } else {
        PaddingValues(
          start = Space.l,
          end = Space.l,
          top = Space.m,
          bottom = Space.xxxl + LocalFloatingNavigationInset.current
        )
      }
      LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        overscrollEffect = rememberCouiListOverscroll(),
        contentPadding = listPadding,
        verticalArrangement = Arrangement.spacedBy(0.dp)
      ) {
        if (quotaPage.projection.sources.isNotEmpty()) {
          item(key = "quota-filters") { QuotaFilters(quotaPage, Modifier.padding(bottom = Space.m)) }
        }
        // Balanced 2×2 health summary
        item(key = "status-summary") {
          AppCard(modifier = Modifier.padding(bottom = Space.m)) {
            Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
              Row(
                horizontalArrangement = Arrangement.spacedBy(Space.s),
                modifier = Modifier.fillMaxWidth()
              ) {
                StatusSummaryTile(
                  label = "正常账号",
                  value = "$okCount / ${providers.size}",
                  modifier = Modifier.weight(1f)
                )
                StatusSummaryTile(
                  label = "需关注",
                  value = warnCount.toString(),
                  emphasized = warnCount > 0,
                  modifier = Modifier.weight(1f)
                )
              }
              Row(
                horizontalArrangement = Arrangement.spacedBy(Space.s),
                modifier = Modifier.fillMaxWidth()
              ) {
                StatusSummaryTile(
                  label = "在线设备",
                  value = "$onlineCount / ${devices.size}",
                  modifier = Modifier.weight(1f)
                )
                StatusSummaryTile(
                  label = "离线或过期",
                  value = offlineCount.toString(),
                  emphasized = offlineCount > 0,
                  modifier = Modifier.weight(1f)
                )
              }
            }
          }
        }

        // Reuse the grouped projection so the counts and companion pane agree.
        if (providers.isNotEmpty()) {
          item(key = "status-limits") {
            LimitsSection(
              limits = stats?.limits?.copy(providers = providers),
              title = "账号额度与状态",
              includeAllProviders = true,
              modifier = Modifier.padding(bottom = Space.m)
            )
          }
        }

        // Secondary: Compact virtualized device health list
        if (keyed.isNotEmpty()) {
          item(key = "status-devices-header") {
            Text(
              "设备健康（${devices.size}）",
              style = MaterialTheme.typography.bodySmall,
              fontWeight = FontWeight.SemiBold,
              color = colors.onSurfaceVariant,
              modifier = Modifier.padding(
                start = if (couiStatus != null) 16.dp else 0.dp,
                bottom = Space.xs
              )
            )
          }
          itemsIndexed(keyed, key = { _, it -> it.key }) { index, item ->
            val device = item.device
            val deviceId = device.deviceId?.trim().orEmpty()
            val isOnline = deviceCountsAsOnline(device.stale, device.clientStatus)
            val bits = buildList {
              devicePlatformLabel(device.platform, device.osName, device.osVersion)
                .takeIf { it.isNotBlank() && it != "—" }
                ?.let { add(it) }
              agentRuntimeLabel(device.agentRuntime).takeIf { it.isNotBlank() }?.let { add(it) }
              if (device.stale) add("已过期")
              device.wslStatus?.state?.takeIf { it.isNotBlank() }?.let { add("WSL " + wslStatusLabel(it)) }
            }
            DataRow(
              primary = device.hostname?.takeIf { it.isNotBlank() } ?: deviceId.ifBlank { "设备" },
              secondary = bits.joinToString(" · ").ifBlank { null },
              tertiary = device.updatedAt?.takeIf { it.isNotBlank() }?.let { "上报 ${formatRelativeTime(it)}" },
              leading = { StatusDot(active = isOnline, size = 8.dp) },
              disclosure = onOpenDevice != null && deviceId.isNotBlank(),
              dividerAbove = index > 0,
              groupPosition = listGroupPosition(index, keyed.size),
              onClick = if (onOpenDevice != null && deviceId.isNotBlank()) {
                {
                  haptics.perform(HapticEvent.Tap)
                  onOpenDevice(deviceId)
                }
              } else null
            )
          }
        }
      }
    }
  }

  if (couiStatus != null) {
    CouiPageScaffold(
      title = "额度",
      scrollState = listState,
      isTopLevel = true,
      actions = {
        if (canManage) CouiGlassCapsuleButton(
          label = "管理账号",
          onClick = onManage,
          coui = couiStatus
        )
      },
      content = renderStatusBody
    )
  } else {
    Column(Modifier.fillMaxSize()) {
      PageHeading(title = "额度", trailing = {
        if (canManage) ActionButton("管理账号", onManage, variant = ActionStyle.Subtle)
      })
      renderStatusBody(null)
    }
  }
}

@Composable
private fun StatusSummaryTile(
  label: String,
  value: String,
  modifier: Modifier = Modifier,
  emphasized: Boolean = false
) {
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  val tileShape = if (coui != null) com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes.InnerTile else GroupShapes.controlCorner
  val tileBg = if (coui != null) {
    if (emphasized) coui.warningContainer else coui.container4
  } else {
    if (emphasized) colors.warningContainer else colors.surfaceContainerHighest
  }
  val labelColor = if (coui != null) {
    if (emphasized) coui.onWarningContainer else coui.labelSecondary
  } else {
    if (emphasized) colors.onWarningContainer else colors.onSurfaceVariant
  }
  val valueColor = if (coui != null) {
    if (emphasized) coui.onWarningContainer else coui.labelPrimary
  } else {
    if (emphasized) colors.onWarningContainer else colors.onSurface
  }
  Column(
    modifier
      .clip(tileShape)
      .background(tileBg)
      .padding(horizontal = if (coui != null) 14.dp else Space.m, vertical = if (coui != null) 12.dp else Space.s)
  ) {
    Text(
      label,
      style = MaterialTheme.typography.labelSmall,
      color = labelColor,
      maxLines = 3,
      overflow = TextOverflow.Ellipsis
    )
    Spacer(Modifier.height(Space.xxs))
    Text(
      value,
      style = MaterialTheme.typography.titleLargeEmphasized.copy(fontFeatureSettings = "tnum"),
      fontWeight = FontWeight.SemiBold,
      color = valueColor,
      maxLines = 3,
      overflow = TextOverflow.Ellipsis
    )
  }
}

@Composable
private fun CouiStepperCircle(
  glyph: String,
  enabled: Boolean,
  description: String,
  coui: com.igng.tokenmonitor.android.ui.theme.coui.CouiColors,
  onClick: () -> Unit
) {
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
    CouiKitCircleGlyphButton(
      glyph = glyph,
      contentDescription = description,
      onClick = onClick,
      coui = coui,
      enabled = enabled,
      size = 36.dp
    )
    return
  }
  val interaction = remember { MutableInteractionSource() }
  val pressed by interaction.collectIsPressedAsState()
  Box(
    modifier = Modifier
      .size(40.dp)
      .clip(CircleShape)
      .semantics { contentDescription = description }
      .clickable(
        interactionSource = interaction,
        indication = rememberCouiIndication(coui),
        enabled = enabled,
        role = Role.Button,
        onClick = onClick
      ),
    contentAlignment = Alignment.Center
  ) {
    Box(
      modifier = Modifier
        .size(34.dp)
        .couiPressScale(pressed = pressed, enabled = enabled, pressedScale = 0.90f)
        .clip(CircleShape)
        .background(if (enabled) coui.container8 else coui.container4, CircleShape),
      contentAlignment = Alignment.Center
    ) {
      Text(
        text = glyph,
        style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Medium),
        color = if (enabled) coui.labelPrimary else coui.labelTertiary
      )
    }
  }
}
