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
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.sp
import com.igng.tokenmonitor.android.ui.theme.coui.couiPressScale
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiIndication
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
import com.igng.tokenmonitor.android.ui.theme.coui.CouiIndicatorGlyph
import com.igng.tokenmonitor.android.ui.theme.coui.CouiIndicatorIcon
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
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
import com.igng.tokenmonitor.android.data.model.BatchPricingResultDto
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.data.model.PricingDto
import com.igng.tokenmonitor.android.data.model.PricingRequestDto
import com.igng.tokenmonitor.android.data.model.StatsDto
import com.igng.tokenmonitor.android.ui.ConnectionUiState
import com.igng.tokenmonitor.android.ui.ConnectionViewModel
import com.igng.tokenmonitor.android.ui.HubUiState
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
) {
  val coui = LocalCouiColors.current
  val haptics = rememberAppHaptics()
  val scrollState = rememberScrollState()

  val groupsContent: @Composable () -> Unit = {
    // Group 2: 资产与订购 (Assets & Subscriptions)
    SettingsGroup(
      title = "资产与订购",
      subtitle = "托管凭据与手工订阅账本"
    ) {
      RowGroup(modifier = Modifier.padding(horizontal = Space.l)) {
        MoreNavRow(
          title = "配额账号",
          subtitle = "Hub 托管的凭据、启用状态与立即刷新",
          icon = Symbols.Wallet,
          dividerAbove = false,
          onClick = {
            haptics.perform(HapticEvent.Tap)
            navController.navigate("accounts")
          }
        )
        if (state.authorization?.capabilities?.subscriptions != false) {
          MoreNavRow(
            title = "订阅",
            subtitle = "手工记账的计划价与月度折算",
            icon = Symbols.Timeline,
            dividerAbove = true,
            onClick = {
              haptics.perform(HapticEvent.Tap)
              viewModel.refreshSubscriptions()
              navController.navigate("subscriptions")
            }
          )
        }
      }
    }

    Spacer(Modifier.height(Space.l))

    // Group 3: 系统与配置 (System & Configuration)
    SettingsGroup(
      title = "系统与配置",
      subtitle = "定价同步、小组件与应用设置"
    ) {
      RowGroup(modifier = Modifier.padding(horizontal = Space.l)) {
        // `dividerAbove` is decided from what is actually above the row, not from a
        // counter mutated during composition: that counter re-initialised on every
        // recomposition, so the hairlines depended on evaluation order rather than on
        // the list they separate.
        val showPricing = state.authorization?.capabilities?.pricing == true &&
          state.authorization.authenticated
        if (showPricing) {
          MoreNavRow(
            title = "定价",
            subtitle = "管理模型单价与上游同步",
            icon = Symbols.ArrowExport,
            dividerAbove = false,
            onClick = {
              haptics.perform(HapticEvent.Tap)
              navController.navigate("pricing")
            }
          )
        }
        MoreNavRow(
          title = "小组件",
          subtitle = "桌面卡片、刷新间隔与费用隐私",
          icon = Symbols.BoardSplit,
          dividerAbove = showPricing,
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
        .padding(bottom = Space.xxxl)
    ) {
      PageHeading(title = "管理")
      groupsContent()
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
      if (coui != null) {
        val glyph = when (icon) {
          Symbols.Wallet -> CouiIndicatorGlyph.WalletCard
          Symbols.Timeline -> CouiIndicatorGlyph.SubscriptionCalendar
          Symbols.ArrowExport -> CouiIndicatorGlyph.PricingCoins
          Symbols.BoardSplit -> CouiIndicatorGlyph.WidgetsGrid
          Symbols.Settings -> CouiIndicatorGlyph.SettingsGear
          else -> CouiIndicatorGlyph.SettingsGear
        }
        CouiIndicatorIcon(
          glyph = glyph,
          size = 26.dp,
          dark = coui.isDark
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
  "upstream" -> "上游同步"
  "manual" -> "手动配置"
  "builtin", "default" -> "内置默认"
  else -> raw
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
  LaunchedEffect(state.authorization?.capabilities?.pricing) {
    if (state.authorization?.capabilities?.pricing == true) viewModel.refreshPricing()
  }
  val haptics = rememberAppHaptics()
  val colors = MaterialTheme.colorScheme
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  var editingId by rememberSaveable { mutableStateOf<String?>(null) }
  val editing = state.pricing.firstOrNull { it.model == editingId }
  var showNew by rememberSaveable { mutableStateOf(false) }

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
            "修改价格只影响未来产生的用量记录；已写入历史事件的费用快照不会重算。",
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant,
            modifier = Modifier.padding(bottom = Space.m)
          )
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
              label = "新增模型",
              onClick = {
                haptics.perform(HapticEvent.Tap)
                showNew = true
              },
              leadingIcon = Symbols.Add
            )
            ActionButton(
              label = "上游拉取全部",
              onClick = {
                haptics.perform(HapticEvent.Confirm)
                viewModel.fetchAllUpstream()
              },
              variant = ActionStyle.Outline
            )
          }
        }
        if (state.pricing.isEmpty()) {
          item(key = "pricing-empty") {
            EmptyState(text = "Hub 尚未配置任何模型定价。可手动新增，或在设备有模型记录后批量拉取。")
          }
        } else {
          itemsIndexed(
            items = state.pricing,
            key = { _, pricing -> pricing.model }
          ) { index, pricing ->
            PricingRow(
              pricing = pricing,
              dividerAbove = index > 0,
              groupPosition = listGroupPosition(index, state.pricing.size),
              onEdit = {
                haptics.perform(HapticEvent.Tap)
                editingId = pricing.model
              },
              onFetch = {
                haptics.perform(HapticEvent.Refresh)
                viewModel.fetchUpstream(pricing.model)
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
    PricingEditorDialog(
      existing = editing,
      onDismiss = { showNew = false; editingId = null },
      onSave = { model, request ->
        viewModel.savePricing(model, request)
        showNew = false
        editingId = null
      }
    )
  }
  state.batchResult?.let { result ->
    BatchResultDialog(result.results) { viewModel.clearBatchResult() }
  }
}

@Composable
private fun PricingRow(
  pricing: PricingDto,
  dividerAbove: Boolean,
  groupPosition: ListGroupPosition,
  onEdit: () -> Unit,
  onFetch: () -> Unit
) {
  val coui = LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  DataRow(
    primary = pricing.model,
    secondary = "${pricingSourceZh(pricing.source)} · ${pricing.updatedAt?.let { formatRelativeTime(it) } ?: "未知时间"}",
    tertiary = "输入 ${pricing.inputPricePerMillion} · 输出 ${pricing.outputPricePerMillion} · " +
      "缓存读 ${pricing.cacheReadPricePerMillion} · 缓存写 ${pricing.cacheWritePricePerMillion} / 百万 token",
    leading = if (coui != null) {
      { CouiIndicatorIcon(glyph = CouiIndicatorGlyph.PricingCoins, size = 24.dp, dark = coui.isDark) }
    } else null,
    disclosure = true,
    dividerAbove = dividerAbove,
    groupPosition = groupPosition,
    trailing = {
      IconAction(
        icon = Symbols.ArrowSync,
        contentDescription = "从上游拉取 ${pricing.model}",
        onClick = onFetch,
        tint = colors.primary,
        targetSize = 40.dp,
        iconSize = 18.dp
      )
    },
    onClick = onEdit
  )
}

@Composable
internal fun PricingEditorDialog(
  existing: PricingDto?,
  onDismiss: () -> Unit,
  onSave: (String, PricingRequestDto) -> Unit
) {
  val haptics = rememberAppHaptics()
  var model by rememberSaveable(existing?.model) { mutableStateOf(existing?.model.orEmpty()) }
  var input by rememberSaveable(existing?.model) { mutableStateOf(existing?.inputPricePerMillion?.toString().orEmpty()) }
  var output by rememberSaveable(existing?.model) { mutableStateOf(existing?.outputPricePerMillion?.toString().orEmpty()) }
  var cacheRead by rememberSaveable(existing?.model) { mutableStateOf(existing?.cacheReadPricePerMillion?.toString().orEmpty()) }
  var cacheWrite by rememberSaveable(existing?.model) { mutableStateOf(existing?.cacheWritePricePerMillion?.toString().orEmpty()) }
  val values = listOf(input, output, cacheRead, cacheWrite).map { it.nonNegativeAmount() }
  val valid = model.isNotBlank() && values.all { it != null }
  FormDialog(
    onDismissRequest = {
      haptics.perform(HapticEvent.Tap)
      onDismiss()
    },
    title = if (existing == null) "新增模型定价" else "编辑模型定价",
    subtitle = "请填写模型名和全部四项单价。每项以美元计，免费项目填 0。",
    confirmText = "保存",
    onConfirm = if (valid) {
      {
        haptics.perform(HapticEvent.Confirm)
        onSave(
          model.trim(),
          PricingRequestDto(values[0]!!, values[1]!!, values[2]!!, values[3]!!)
        )
      }
    } else {
      null
    },
    dismissText = "取消"
  ) {
    // Five fields plus a keyboard is more than a short phone has: the body
    // scrolls inside a capped panel rather than pushing the buttons off-screen.
    Column(
      Modifier.fillMaxWidth(),
      verticalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      FormField(
        value = model,
        onValueChange = { model = it },
        label = "模型",
        enabled = existing == null
      )
      PriceField("输入 / 百万", input, { input = it })
      PriceField("输出 / 百万", output, { output = it })
      PriceField("缓存读取 / 百万", cacheRead, { cacheRead = it })
      PriceField("缓存写入 / 百万", cacheWrite, { cacheWrite = it })
    }
  }
}

@Composable
private fun PriceField(label: String, value: String, onChange: (String) -> Unit) {
  FormField(
    value = value,
    onValueChange = onChange,
    label = label,
    keyboardType = KeyboardType.Decimal,
    errorText = if (value.isNotEmpty() && value.nonNegativeAmount() == null) "请输入非负数字。" else null,
    placeholder = "0.00"
  )
}

@Composable
private fun BatchResultDialog(results: List<BatchPricingResultDto>, dismiss: () -> Unit) {
  val haptics = rememberAppHaptics()
  FormDialog(
    onDismissRequest = {
      haptics.perform(HapticEvent.Tap)
      dismiss()
    },
    title = "批量拉取结果",
    subtitle = "${results.count { it.ok }} / ${results.size} 个模型更新成功",
    dismissText = "关闭"
  ) {
    Column(
      Modifier.fillMaxWidth(),
      verticalArrangement = Arrangement.spacedBy(Space.xs)
    ) {
      results.forEach { result ->
        // ok / failure is carried by a word, not only by the row's colour.
        val outcome = if (result.ok) "成功" else result.message ?: result.error ?: "失败"
        DataRow(
          primary = result.model,
          secondary = outcome,
          dividerAbove = result != results.first(),
          contentPadding = 0.dp
        )
      }
    }
  }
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
  preferencesViewModel: PreferencesViewModel = hiltViewModel()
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
  var settingsTab by rememberSaveable { mutableStateOf(0) }
  val pageScrolls = listOf(rememberScrollState(), rememberScrollState(), rememberScrollState())
  val scrollState = pageScrolls[settingsTab]
  val scrolled = rememberScrolledFlag(scrollState)
  var confirmingClearConnection by rememberSaveable { mutableStateOf(false) }

  val settingsTabs = listOf("外观", "交互与连接", "版本与更新")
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
              subtitle = if (coui != null) {
                "「跟随壁纸」在 Android 12+ 下自动提亮壁纸色；也可从 12 套多彩配色中自由挑选。"
              } else {
                "「系统」在 Android 12+ 下会跟随壁纸取色。"
              },
              leading = if (coui != null) {
                { CouiIndicatorIcon(glyph = CouiIndicatorGlyph.PersonalizeCards, size = 26.dp, dark = coui.isDark) }
              } else null
            )
            Spacer(Modifier.height(Space.m))
            ComponentStylePicker { id ->
              preferencesViewModel.setComponentStyle(id)
              haptics.perform(HapticEvent.Selection)
            }
            Spacer(Modifier.height(Space.l))
            Row(
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
              if (coui != null) {
                CouiIndicatorIcon(glyph = CouiIndicatorGlyph.DisplaySun, size = 18.dp, dark = coui.isDark)
              }
              Text(
                "外观模式",
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.SemiBold,
                color = colors.onSurfaceVariant
              )
            }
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
            val couiSwatches = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
            Row(
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
              if (couiSwatches != null) {
                CouiIndicatorIcon(glyph = CouiIndicatorGlyph.ColorPalette, size = 18.dp, dark = couiSwatches.isDark)
              }
              Text(
                if (couiSwatches != null) "主题色 · 精选 12 套配色" else "主题色",
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.SemiBold,
                color = colors.onSurfaceVariant
              )
            }
            Spacer(Modifier.height(Space.xs))
            if (couiSwatches != null) {
              // Authentic ColorOS 17 Personalization → Colors multi-hue swatch cards
              // (`86×82.dp` G2 squircle cards with 4 distinct cascading palette dots,
              // `2.dp` accent ring + airy tint when selected, zero Material ink ripple).
              val activePalette = com.igng.tokenmonitor.android.ui.theme.coui.CouiSpecs.resolvePalette(
                prefs.themeSeed,
                prefs.couiPaletteId
              )
              val liveWallpaperColor = themeSeedSwatch(ThemeSeedId.System)
              Row(
                modifier = Modifier
                  .fillMaxWidth()
                  .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
              ) {
                com.igng.tokenmonitor.android.ui.theme.coui.CouiSpecs.curatedPalettes.forEach { spec ->
                  val selected = activePalette.id == spec.id
                  val dots = spec.previewDots.mapIndexed { idx, argb ->
                    if (idx == 0 && spec.dynamicWallpaper && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                      liveWallpaperColor
                    } else {
                      Color(argb)
                    }
                  }
                  val leadColor = dots.firstOrNull() ?: couiSwatches.primary
                  val interaction = remember { MutableInteractionSource() }
                  val pressed by interaction.collectIsPressedAsState()
                  val cardShape = com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes.InnerTile
                  val baseBg = if (couiSwatches.isDark) Color(0xFF232325) else Color.White
                  val cardBg = if (selected) {
                    androidx.compose.ui.graphics.lerp(baseBg, leadColor, if (couiSwatches.isDark) 0.16f else 0.08f)
                  } else {
                    baseBg
                  }
                  val borderColor = when {
                    selected -> leadColor
                    couiSwatches.isDark -> Color(0x22FFFFFF)
                    else -> Color(0x14000000)
                  }
                  Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                    modifier = Modifier
                      .width(86.dp)
                      .height(82.dp)
                      .couiPressScale(pressed = pressed, pressedScale = 0.95f)
                      .clip(cardShape)
                      .background(cardBg, cardShape)
                      .border(if (selected) 2.dp else 0.75.dp, borderColor, cardShape)
                      .selectable(
                        selected = selected,
                        role = Role.RadioButton,
                        interactionSource = interaction,
                        indication = rememberCouiIndication(couiSwatches)
                      ) {
                        preferencesViewModel.setCouiPalette(spec.id)
                        preferencesViewModel.setThemeSeed(spec.mappedSeed)
                        haptics.perform(HapticEvent.Selection)
                      }
                      .focusOutline(interaction, cardShape)
                      .padding(horizontal = 8.dp, vertical = 10.dp)
                  ) {
                    // 4 overlapping cascading palette dots (matching ColorOS 17 `color_group_thumbnail`)
                    Box(Modifier.width(58.dp).height(20.dp), contentAlignment = Alignment.CenterStart) {
                      val ordered = listOf(
                        dots.getOrElse(3) { leadColor } to 36.dp,
                        dots.getOrElse(2) { leadColor } to 24.dp,
                        dots.getOrElse(1) { leadColor } to 12.dp,
                        leadColor to 0.dp
                      )
                      ordered.forEach { (c, x) ->
                        Box(
                          Modifier
                            .offset(x = x)
                            .size(19.dp)
                            .clip(CircleShape)
                            .background(c, CircleShape)
                            .border(1.2.dp, cardBg, CircleShape)
                        )
                      }
                    }
                    Spacer(Modifier.height(10.dp))
                    Text(
                      spec.labelZh,
                      style = MaterialTheme.typography.labelMedium.copy(
                        fontSize = 12.5.sp,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal
                      ),
                      color = if (selected) couiSwatches.labelPrimary else couiSwatches.labelSecondary,
                      maxLines = 1,
                      overflow = TextOverflow.Ellipsis
                    )
                  }
                }
              }
            } else {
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
                            indication = androidx.compose.material3.ripple()
                          ) {
                            preferencesViewModel.setThemeSeed(seed)
                            haptics.perform(HapticEvent.Selection)
                          }
                          .then(
                            Modifier.focusOutline(interaction, GroupShapes.controlCorner)
                          )
                          .padding(vertical = Space.xs)
                      ) {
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
          }

          AppCard {
            SectionHeader(
              title = "显示币种与首页展示",
              subtitle = "费用按 Hub 展示汇率折算；汇率缺失时回退美元。",
              leading = if (coui != null) {
                { CouiIndicatorIcon(glyph = CouiIndicatorGlyph.CurrencyDisplay, size = 26.dp, dark = coui.isDark) }
              } else null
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
            val couiSlider = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
            if (couiSlider != null && android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
              Spacer(Modifier.height(Space.m))
              HorizontalDivider(thickness = 0.5.dp, color = couiSlider.hairlineDivider)
              Spacer(Modifier.height(12.dp))
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically
              ) {
                CouiIndicatorIcon(glyph = CouiIndicatorGlyph.QuotaGauge, size = 22.dp, dark = couiSlider.isDark)
                Column(Modifier.weight(1f)) {
                  Text(
                    "首页额度账号数",
                    style = MaterialTheme.typography.titleMedium.copy(fontSize = 15.5.sp, fontWeight = FontWeight.Medium),
                    color = couiSlider.labelPrimary
                  )
                  Text(
                    "总览页最多展示 1–12 个账号",
                    style = MaterialTheme.typography.bodySmall,
                    color = couiSlider.labelSecondary
                  )
                }
                Text(
                  "${prefs.homeLimitAccountCount} 个",
                  style = MaterialTheme.typography.titleMedium.copy(
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFeatureSettings = "tnum"
                  ),
                  color = couiSlider.primaryText
                )
              }
              Spacer(Modifier.height(6.dp))
              com.igng.tokenmonitor.android.ui.theme.coui.CouiKitSlider(
                value = prefs.homeLimitAccountCount.toFloat(),
                onValueChange = { raw ->
                  val next = raw.toInt().coerceIn(1, 12)
                  if (next != prefs.homeLimitAccountCount) {
                    preferencesViewModel.setHomeLimitAccountCount(next)
                  }
                },
                valueRange = 1f..12f,
                steps = 10,
                dark = couiSlider.isDark,
                showTickMarks = true
              )
            } else {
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
              subtitle = "标准：按钮轻触；增强：切换、成功、错误等使用不同震动模式。",
              leading = if (coui != null) {
                { CouiIndicatorIcon(glyph = CouiIndicatorGlyph.HapticsWave, size = 26.dp, dark = coui.isDark) }
              } else null
            )
            Spacer(Modifier.height(Space.s))
            Row(
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
              if (coui != null) {
                CouiIndicatorIcon(glyph = CouiIndicatorGlyph.MotionSpark, size = 18.dp, dark = coui.isDark)
              }
              Text(
                "动态效果",
                style = if (coui != null) {
                  MaterialTheme.typography.titleSmall.copy(fontSize = 14.sp, fontWeight = FontWeight.Medium)
                } else {
                  MaterialTheme.typography.titleMediumEmphasized
                },
                color = coui?.labelPrimary ?: colors.onSurface
              )
            }
            if (coui != null) Spacer(Modifier.height(6.dp))
            OptionGroup(
              listOf("系统", "减少", "完整"), prefs.reduceMotionMode.ordinal,
              { preferencesViewModel.setReduceMotionMode(ReduceMotionMode.entries[it]) }
            )
            Spacer(Modifier.height(Space.m))
            val hapticsModes = HapticsMode.entries
            OptionGroup(
              options = hapticsModes.map { it.labelZh },
              selectedIndex = hapticsModes.indexOf(prefs.hapticsMode).coerceAtLeast(0),
              onSelect = { index ->
                val mode = hapticsModes[index]
                preferencesViewModel.setHapticsMode(mode)
                if (mode != HapticsMode.Off) {
                  haptics.perform(
                    if (mode == HapticsMode.Enhanced) HapticEvent.Confirm else HapticEvent.Tap,
                    forceMode = mode
                  )
                }
              }
            )
            if (prefs.hapticsMode == HapticsMode.Enhanced) {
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
              subtitle = "只读连到一台 Docker Compose Hub；密钥以系统加密存储保存在本机。",
              leading = if (coui != null) {
                { CouiIndicatorIcon(glyph = CouiIndicatorGlyph.HubInterconnect, size = 26.dp, dark = coui.isDark) }
              } else null
            )
            Spacer(Modifier.height(Space.m))
            FormField(
              value = state.hubUrl,
              onValueChange = viewModel::updateUrl,
              label = "Hub URL",
              placeholder = "https://hub.example.com",
              keyboardType = KeyboardType.Uri,
              clearable = true
            )
            Spacer(Modifier.height(Space.l))
            FormField(
              value = state.secret,
              onValueChange = viewModel::updateSecret,
              label = "共享密钥",
              isPassword = state.secret.isNotEmpty(),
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
              leading = if (coui != null) {
                { CouiIndicatorIcon(glyph = CouiIndicatorGlyph.SecurityLock, size = 24.dp, dark = coui.isDark) }
              } else null,
              trailing = {
                SwitchRow(
                  checked = state.allowInsecureHttp,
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
                enabled = !state.testing
              )
              ActionButton(
                label = "加密保存",
                onClick = {
                  haptics.perform(HapticEvent.Success)
                  viewModel.save(onSaved = restartRealtime)
                },
                variant = ActionStyle.Outline
              )
            }
            Spacer(Modifier.height(Space.s))
            ActionButton(
              label = "清除本机连接",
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
              if (coui != null) {
                CouiIndicatorIcon(glyph = CouiIndicatorGlyph.AboutShield, size = 26.dp, dark = coui.isDark)
                Spacer(Modifier.width(12.dp))
              } else {
                Icon(
                  painter = painterResource(Symbols.Info),
                  contentDescription = null,
                  tint = colors.primary
                )
                Spacer(Modifier.width(Space.s))
              }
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
  val coui = LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  val info = state.info
  AppCard {
    SectionHeader(
      title = "版本与更新",
      subtitle = "本机直接从仓库检查和下载；安装由系统确认。",
      leading = if (coui != null) {
        { CouiIndicatorIcon(glyph = CouiIndicatorGlyph.SystemUpdate, size = 26.dp, dark = coui.isDark) }
      } else null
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
    Row(
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      if (coui != null) {
        CouiIndicatorIcon(glyph = CouiIndicatorGlyph.ChannelBranch, size = 18.dp, dark = coui.isDark)
      }
      Text(
        "更新通道",
        style = MaterialTheme.typography.bodySmall,
        fontWeight = FontWeight.SemiBold,
        color = colors.onSurfaceVariant
      )
    }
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
  val providers = stats?.limits?.providers.orEmpty()
  val devices = stats?.devices.orEmpty()
  val keyed = remember(devices) { keyedDevices(devices) }
  val okCount = providers.count { provider ->
    provider.status.equals("ok", ignoreCase = true) &&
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
                  accentIndex = 0,
                  modifier = Modifier.weight(1f)
                )
                StatusSummaryTile(
                  label = "需关注",
                  value = warnCount.toString(),
                  emphasized = warnCount > 0,
                  accentIndex = 1,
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
                  accentIndex = 2,
                  modifier = Modifier.weight(1f)
                )
                StatusSummaryTile(
                  label = "离线或过期",
                  value = offlineCount.toString(),
                  emphasized = offlineCount > 0,
                  accentIndex = 3,
                  modifier = Modifier.weight(1f)
                )
              }
            }
          }
        }

        // Primary: Quota accounts first (sorted by urgency so clicking UrgentLimitAlertBar lands right on the issue)
        if (providers.isNotEmpty()) {
          item(key = "status-limits") {
            LimitsSection(
              limits = stats?.limits,
              title = "账号额度与状态",
              includeAllProviders = true,
              prioritizeUrgent = true,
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
        CouiGlassCapsuleButton(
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
        ActionButton("管理账号", onManage, variant = ActionStyle.Subtle)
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
  emphasized: Boolean = false,
  accentIndex: Int = 0
) {
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  val tileShape = if (coui != null) com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes.InnerTile else GroupShapes.controlCorner
  val couiPair = coui?.let {
    when {
      emphasized -> it.warningContainer to it.warning
      accentIndex == 0 -> it.tileMintBg to it.tileMintAccent
      accentIndex == 1 -> it.tileOrangeBg to it.tileOrangeAccent
      accentIndex == 2 -> it.tileBlueBg to it.tileBlueAccent
      else -> it.tileVioletBg to it.tileVioletAccent
    }
  }
  val tileBg = if (couiPair != null) {
    couiPair.first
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
    Row(
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(6.dp)
    ) {
      if (couiPair != null) {
        Box(Modifier.size(6.dp).background(couiPair.second, CircleShape))
      }
      Text(
        label,
        style = MaterialTheme.typography.labelSmall,
        color = labelColor,
        maxLines = 3,
        overflow = TextOverflow.Ellipsis
      )
    }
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
