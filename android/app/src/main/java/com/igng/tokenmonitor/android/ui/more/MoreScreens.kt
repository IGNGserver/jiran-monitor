package com.igng.tokenmonitor.android.ui.more
import com.igng.tokenmonitor.android.R
import androidx.compose.ui.res.stringResource
import androidx.compose.runtime.saveable.rememberSaveable
import com.igng.tokenmonitor.android.ui.SessionSort
import com.igng.tokenmonitor.android.ui.querySessionRows
import com.igng.tokenmonitor.android.ui.ScopePeriod
import com.igng.tokenmonitor.android.ui.ProjectSort
import com.igng.tokenmonitor.android.ui.queryProjects
import com.igng.tokenmonitor.android.ui.components.FluentIcons
import com.igng.tokenmonitor.android.ui.components.FluentSection
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.semantics.Role
import com.igng.tokenmonitor.android.ui.components.FluentButton
import com.igng.tokenmonitor.android.ui.components.FluentButtonVariant
import com.igng.tokenmonitor.android.ui.components.FluentCardList
import com.igng.tokenmonitor.android.ui.components.FluentDialog
import com.igng.tokenmonitor.android.ui.components.FluentIconButton
import com.igng.tokenmonitor.android.ui.components.FluentTextField
import com.igng.tokenmonitor.android.ui.components.FluentToggle
import com.igng.tokenmonitor.android.ui.components.fluentFocusRing
import com.igng.tokenmonitor.android.ui.components.FluentListRow
import com.igng.tokenmonitor.android.ui.components.FluentPageHeader
import com.igng.tokenmonitor.android.ui.components.FluentTabStrip
import com.igng.tokenmonitor.android.ui.components.FluentTopBar
import com.igng.tokenmonitor.android.ui.components.FluentSegmentedControl
import com.igng.tokenmonitor.android.ui.components.ListGroupPosition
import com.igng.tokenmonitor.android.ui.components.StatusDot
import com.igng.tokenmonitor.android.ui.components.deviceCountsAsOnline
import com.igng.tokenmonitor.android.ui.components.fleetOnlineCount
import com.igng.tokenmonitor.android.ui.components.listGroupPosition
import com.igng.tokenmonitor.android.ui.components.listGroupShape
import com.igng.tokenmonitor.android.ui.components.rememberScrolledFlag
import com.igng.tokenmonitor.android.ui.theme.FluentElevationDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentMotion
import com.igng.tokenmonitor.android.ui.theme.FluentShapeDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentSpacingDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentTypeRamp
import com.igng.tokenmonitor.android.ui.theme.LocalFluentColors
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.text.font.FontWeight
import com.igng.tokenmonitor.android.ui.components.LimitsSection
import com.igng.tokenmonitor.android.ui.components.formatRelativeTime
import com.igng.tokenmonitor.android.ui.components.rememberCostFormatter
import com.igng.tokenmonitor.android.ui.components.wslStatusLabel
import com.igng.tokenmonitor.android.ui.components.devicePlatformLabel
import com.igng.tokenmonitor.android.ui.components.agentRuntimeLabel
import com.igng.tokenmonitor.android.ui.components.keyedDevices
import android.net.Uri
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import com.igng.tokenmonitor.android.ui.components.FluentProgressBar
import com.igng.tokenmonitor.android.ui.components.FluentProgressRing
import androidx.compose.ui.Modifier
import androidx.annotation.DrawableRes
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.igng.tokenmonitor.android.BuildConfig
import com.igng.tokenmonitor.android.data.model.AppUpdateDto
import com.igng.tokenmonitor.android.data.model.BatchPricingResultDto
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.data.model.ProjectDto
import com.igng.tokenmonitor.android.data.model.PricingDto
import com.igng.tokenmonitor.android.data.model.PricingRequestDto
import com.igng.tokenmonitor.android.data.model.SessionDto
import com.igng.tokenmonitor.android.data.model.SessionRowDto
import com.igng.tokenmonitor.android.data.model.StatsDto
import com.igng.tokenmonitor.android.ui.ConnectionUiState
import com.igng.tokenmonitor.android.ui.ConnectionViewModel
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.UpdateUiState
import com.igng.tokenmonitor.android.ui.UpdateViewModel
import com.igng.tokenmonitor.android.ui.update.openInstallPermissionSettings
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.ShareEntry
import com.igng.tokenmonitor.android.ui.components.ShareBarList
import com.igng.tokenmonitor.android.ui.components.SectionHeader
import com.igng.tokenmonitor.android.ui.components.ClientMonogram
import com.igng.tokenmonitor.android.ui.components.ClientBranding
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.MetricHeroCard
import com.igng.tokenmonitor.android.ui.components.SegmentedTokenBar
import com.igng.tokenmonitor.android.ui.components.formatIsoCompact
import com.igng.tokenmonitor.android.ui.components.formatTokens
import com.igng.tokenmonitor.android.ui.components.formatTokensShort
import com.igng.tokenmonitor.android.ui.components.formatUsd
import java.util.Locale

@Composable
fun MoreHubScreen(
  navController: NavHostController,
  state: HubUiState,
  viewModel: HubViewModel = hiltViewModel()
) {
  val haptics = rememberAppHaptics()
  val scrollState = rememberScrollState()

  Column(
    Modifier
      .fillMaxSize()
      .verticalScroll(scrollState)
      .padding(bottom = FluentSpacingDefaults.xxxl)
  ) {
    FluentPageHeader(
      title = "更多",
      subtitle = "会话、项目、配额账号、订阅、定价、小组件与连接设置"
    )

    Spacer(Modifier.height(FluentSpacingDefaults.s))

    // Group 1: 监控与分析 (Monitoring & Analytics)
    FluentSection(
      title = "监控与分析",
      subtitle = "会话详情、工作区项目与配额健康"
    ) {
      FluentCardList(modifier = Modifier.padding(horizontal = FluentSpacingDefaults.l)) {
        MoreNavRow(
          title = "服务状态",
          subtitle = "各账号额度与健康状态",
          icon = FluentIcons.Heart,
          dividerAbove = false,
          onClick = {
            haptics.perform(HapticEvent.Tap)
            navController.navigate("status")
          }
        )
        MoreNavRow(
          title = "对话",
          subtitle = "查看会话快照与 token 拆解",
          icon = FluentIcons.Chat,
          dividerAbove = true,
          onClick = {
            haptics.perform(HapticEvent.Tap)
            navController.navigate("sessions")
          }
        )
        MoreNavRow(
          title = "项目",
          subtitle = "按工作区汇总 token / 费用",
          icon = FluentIcons.Folder,
          dividerAbove = true,
          onClick = {
            haptics.perform(HapticEvent.Tap)
            navController.navigate("projects")
          }
        )
      }
    }

    Spacer(Modifier.height(FluentSpacingDefaults.l))

    // Group 2: 资产与订购 (Assets & Subscriptions)
    FluentSection(
      title = "资产与订购",
      subtitle = "托管凭据与手工订阅账本"
    ) {
      FluentCardList(modifier = Modifier.padding(horizontal = FluentSpacingDefaults.l)) {
        MoreNavRow(
          title = "配额账号",
          subtitle = "Hub 托管的凭据、启用状态与立即刷新",
          icon = FluentIcons.Wallet,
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
            icon = FluentIcons.Timeline,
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

    Spacer(Modifier.height(FluentSpacingDefaults.l))

    // Group 3: 系统与配置 (System & Configuration)
    FluentSection(
      title = "系统与配置",
      subtitle = "定价同步、小组件与应用设置"
    ) {
      FluentCardList(modifier = Modifier.padding(horizontal = FluentSpacingDefaults.l)) {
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
            icon = FluentIcons.ArrowExport,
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
          icon = FluentIcons.BoardSplit,
          dividerAbove = showPricing,
          onClick = {
            haptics.perform(HapticEvent.Tap)
            navController.navigate("widgets")
          }
        )
        MoreNavRow(
          title = "设置",
          subtitle = "外观、触感、币种与 Hub 连接",
          icon = FluentIcons.Settings,
          dividerAbove = true,
          onClick = {
            haptics.perform(HapticEvent.Tap)
            navController.navigate("settings")
          }
        )
      }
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
  val colors = LocalFluentColors.current
  FluentListRow(
    primary = title,
    secondary = subtitle,
    dividerAbove = dividerAbove,
    leading = {
      Box(
        Modifier
          .size(32.dp)
          .clip(FluentShapeDefaults.controlCorner)
          .background(colors.neutralLayerInner),
        contentAlignment = Alignment.Center
      ) {
        Icon(
          painter = painterResource(icon),
          contentDescription = null,
          modifier = Modifier.size(18.dp),
          tint = colors.brandForeground1
        )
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
  val colors = LocalFluentColors.current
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

  Column(Modifier.fillMaxSize()) {
    FluentTopBar(
      title = stringResource(R.string.sessions_title),
      subtitle = subtitle,
      onBack = {
        haptics.perform(HapticEvent.Tap)
        onBack()
      },
      onHome = onHome,
      scrolled = scrolled
    )
    LazyColumn(
      state = listState,
      modifier = Modifier.fillMaxSize(),
      contentPadding = PaddingValues(
        start = FluentSpacingDefaults.l,
        end = FluentSpacingDefaults.l,
        top = FluentSpacingDefaults.m,
        bottom = FluentSpacingDefaults.xxxl
      ),
      verticalArrangement = Arrangement.spacedBy(0.dp)
    ) {
      item(key = "sessions-controls") {
        AppCard(modifier = Modifier.padding(bottom = FluentSpacingDefaults.m)) {
          FluentTextField(
            value = query,
            onValueChange = { query = it },
            label = "",
            placeholder = stringResource(R.string.search_loaded_sessions),
            clearable = true
          )
          Spacer(Modifier.height(FluentSpacingDefaults.s))
          FluentSegmentedControl(
            options = listOf(
              stringResource(R.string.sort_recent),
              stringResource(R.string.sort_tokens),
              stringResource(R.string.sort_cost),
              stringResource(R.string.sort_name)
            ),
            selectedIndex = sort.ordinal,
            onSelect = {
              haptics.perform(HapticEvent.Selection)
              sort = SessionSort.entries[it]
            }
          )
        }
      }
      if (state.deviceFilter != null && !staged) {
        item(key = "sessions-device-note") {
          Text(
            stringResource(R.string.device_scope_active),
            style = FluentTypeRamp.caption1,
            color = colors.neutralForeground2,
            modifier = Modifier.padding(bottom = FluentSpacingDefaults.s)
          )
        }
      }
      if (state.sessionsError != null) {
        item(key = "sessions-error") {
          AppCard(modifier = Modifier.padding(bottom = FluentSpacingDefaults.m)) {
            Text(state.sessionsError, style = FluentTypeRamp.body2, color = colors.errorForeground)
            Spacer(Modifier.height(FluentSpacingDefaults.s))
            FluentButton(stringResource(R.string.retry), onRetrySessions, variant = FluentButtonVariant.Outline)
          }
        }
      }
      if (state.sessionsLoading && rows.isEmpty()) {
        item(key = "sessions-loading") {
          Row(
            Modifier.padding(vertical = FluentSpacingDefaults.l),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)
          ) {
            FluentProgressRing(size = 18.dp, strokeWidth = 2.dp)
            Text(stringResource(R.string.loading), style = FluentTypeRamp.body2, color = colors.neutralForeground2)
          }
        }
      } else if (rows.isEmpty()) {
        item(key = "sessions-empty") {
          EmptyState(
            title = if (query.isBlank()) "暂无对话记录" else "无匹配结果",
            text = stringResource(if (query.isBlank()) R.string.no_loaded_sessions else R.string.no_search_results),
            icon = FluentIcons.Chat
          )
        }
      } else {
        itemsIndexed(rows, key = { _, it -> it.key }) { index, row ->
          val session = row.session
          FluentListRow(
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
            style = FluentTypeRamp.caption1,
            color = colors.neutralForeground3,
            modifier = Modifier.padding(top = FluentSpacingDefaults.m)
          )
        }
      }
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
  val colors = LocalFluentColors.current
  val normalized = state.normalizedSessionRows().firstOrNull { it.key == key }
  val haptics = rememberAppHaptics()
  val scrollState = rememberScrollState()
  val scrolled = rememberScrolledFlag(scrollState)
  val session = normalized?.session
  Column(Modifier.fillMaxSize()) {
    FluentTopBar(
      title = "对话详情",
      onBack = { haptics.perform(HapticEvent.Tap); onBack() },
      onHome = onHome,
      scrolled = scrolled
    )
    if (session == null) {
      EmptyState(text = "会话不在当前 Hub 快照中。")
      return
    }
    Column(
      Modifier
        .fillMaxSize()
        .verticalScroll(scrollState)
        .padding(
          start = FluentSpacingDefaults.l,
          end = FluentSpacingDefaults.l,
          top = FluentSpacingDefaults.m,
          bottom = FluentSpacingDefaults.xxxl
        ),
      verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.m)
    ) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        val clientId = session.client.orEmpty()
        if (clientId.isNotBlank()) {
          ClientMonogram(clientId, size = 36.dp)
          Spacer(Modifier.width(FluentSpacingDefaults.m))
        }
        Column(Modifier.weight(1f)) {
          Text(
            if (clientId.isBlank()) "未知客户端" else ClientBranding.label(clientId),
            style = FluentTypeRamp.caption1,
            color = colors.brandForeground1
          )
          Text(
            session.projectLabel?.takeIf { it.isNotBlank() }
              ?: session.sessionId.orEmpty().ifBlank { key },
            style = FluentTypeRamp.title2,
            color = colors.neutralForeground1,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
          )
          if (!session.projectLabel.isNullOrBlank() && !session.sessionId.isNullOrBlank()) {
            Text(
              session.sessionId,
              style = FluentTypeRamp.caption2,
              color = colors.neutralForeground3,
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
        Text("Token 类型", style = FluentTypeRamp.title3, color = colors.neutralForeground1)
        Spacer(Modifier.height(FluentSpacingDefaults.m))
        val tokenParts = listOfNotNull(
          session.inputTokens?.let { "输入" to it },
          session.outputTokens?.let { "输出" to it },
          session.cacheReadTokens?.let { "缓存读取" to it },
          session.cacheWriteTokens?.let { "缓存写入" to it }
        )
        if (tokenParts.isNotEmpty()) SegmentedTokenBar(tokenParts)
        if (tokenParts.size < 4) {
          if (tokenParts.isNotEmpty()) Spacer(Modifier.height(FluentSpacingDefaults.xs))
          Text(
            stringResource(R.string.token_components_partial),
            style = FluentTypeRamp.caption1,
            color = colors.neutralForeground3
          )
        }
        session.reasoningTokens?.let {
          Spacer(Modifier.height(FluentSpacingDefaults.xs))
          Text(
            stringResource(R.string.reasoning_tokens_overlap, it),
            style = FluentTypeRamp.caption1,
            color = colors.neutralForeground2
          )
        }
        Spacer(Modifier.height(FluentSpacingDefaults.m))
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
          style = FluentTypeRamp.caption1,
          color = colors.neutralForeground2
        )
      }
      if (session.models.isNotEmpty()) {
        val sortedModels = session.models.entries.sortedByDescending { it.value }
        FluentCardList {
          Column(
            Modifier.padding(
              start = FluentSpacingDefaults.l,
              end = FluentSpacingDefaults.l,
              top = FluentSpacingDefaults.m,
              bottom = FluentSpacingDefaults.s
            )
          ) {
            SectionHeader(title = "使用模型", subtitle = if (onOpenModel != null) "点击查看模型详情" else null)
          }
          sortedModels.forEach { (model, tokens) ->
            FluentListRow(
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
        style = FluentTypeRamp.caption1,
        color = colors.neutralForeground3
      )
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
  val colors = LocalFluentColors.current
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

  Column(Modifier.fillMaxSize()) {
    FluentTopBar(
      title = stringResource(R.string.projects_title),
      subtitle = stringResource(R.string.loaded_projects_cap, period?.projects.orEmpty().size),
      onBack = {
        haptics.perform(HapticEvent.Tap)
        onBack()
      },
      onHome = onHome,
      scrolled = scrolled
    )
    LazyColumn(
      state = listState,
      modifier = Modifier.fillMaxSize(),
      contentPadding = PaddingValues(
        start = FluentSpacingDefaults.l,
        end = FluentSpacingDefaults.l,
        top = FluentSpacingDefaults.m,
        bottom = FluentSpacingDefaults.xxxl
      ),
      verticalArrangement = Arrangement.spacedBy(0.dp)
    ) {
      item(key = "projects-controls") {
        AppCard(modifier = Modifier.padding(bottom = FluentSpacingDefaults.m)) {
          FluentTextField(
            value = query,
            onValueChange = { query = it },
            label = "",
            placeholder = stringResource(R.string.search_loaded_projects),
            clearable = true
          )
          Spacer(Modifier.height(FluentSpacingDefaults.s))
          FluentSegmentedControl(
            options = listOf(
              stringResource(R.string.sort_tokens),
              stringResource(R.string.sort_cost),
              stringResource(R.string.sort_name)
            ),
            selectedIndex = sort.ordinal,
            onSelect = {
              haptics.perform(HapticEvent.Selection)
              sort = ProjectSort.entries[it]
            }
          )
        }
      }
      if (projects.isEmpty()) {
        item(key = "projects-empty") {
          if (period == null) {
            Row(
              Modifier.padding(vertical = FluentSpacingDefaults.l),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)
            ) {
              FluentProgressRing(size = 18.dp, strokeWidth = 2.dp)
              Text(stringResource(R.string.loading), style = FluentTypeRamp.body2, color = colors.neutralForeground2)
            }
          } else {
            EmptyState(
              title = if (query.isBlank()) "暂无项目数据" else "无匹配项目",
              text = stringResource(if (query.isBlank()) R.string.no_loaded_projects else R.string.no_search_results),
              icon = FluentIcons.Folder
            )
          }
        }
      } else {
        itemsIndexed(projects, key = { _, it -> it.id }) { index, project ->
          val client = project.clients.keys.firstOrNull()
          FluentListRow(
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
            style = FluentTypeRamp.caption1,
            color = colors.neutralForeground3,
            modifier = Modifier.padding(top = FluentSpacingDefaults.m)
          )
        }
      }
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
  val colors = LocalFluentColors.current
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  var editing by remember { mutableStateOf<PricingDto?>(null) }
  var showNew by remember { mutableStateOf(false) }

  Box(Modifier.fillMaxSize()) {
    Column(Modifier.fillMaxSize()) {
      FluentTopBar(
        title = "定价",
        onBack = {
          haptics.perform(HapticEvent.Tap)
          onBack()
        },
        onHome = onHome,
        scrolled = scrolled,
        actions = {
          FluentIconButton(
            icon = FluentIcons.ArrowSync,
            contentDescription = "刷新定价",
            onClick = {
              haptics.perform(HapticEvent.Refresh)
              viewModel.refreshPricing()
            },
            tint = colors.neutralForeground1
          )
        }
      )
      LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(
          start = FluentSpacingDefaults.l,
          end = FluentSpacingDefaults.l,
          top = FluentSpacingDefaults.m,
          bottom = FluentSpacingDefaults.xxxl
        ),
        verticalArrangement = Arrangement.spacedBy(0.dp)
      ) {
        item(key = "pricing-note") {
          Text(
            "修改价格只影响未来产生的用量记录；已写入历史事件的费用快照不会重算。",
            style = FluentTypeRamp.caption1,
            color = colors.neutralForeground2,
            modifier = Modifier.padding(bottom = FluentSpacingDefaults.m)
          )
        }
        item(key = "pricing-actions") {
          FlowRow(
            modifier = Modifier
              .fillMaxWidth()
              .padding(bottom = FluentSpacingDefaults.m),
            horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s),
            verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)
          ) {
            FluentButton(
              label = "新增模型",
              onClick = {
                haptics.perform(HapticEvent.Tap)
                showNew = true
              },
              leadingIcon = FluentIcons.Add
            )
            FluentButton(
              label = "上游拉取全部",
              onClick = {
                haptics.perform(HapticEvent.Confirm)
                viewModel.fetchAllUpstream()
              },
              variant = FluentButtonVariant.Outline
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
                editing = pricing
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
  }

  if (showNew || editing != null) {
    PricingEditorDialog(
      existing = editing,
      onDismiss = { showNew = false; editing = null },
      onSave = { model, request ->
        viewModel.savePricing(model, request)
        showNew = false
        editing = null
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
  val colors = LocalFluentColors.current
  FluentListRow(
    primary = pricing.model,
    secondary = "${pricingSourceZh(pricing.source)} · ${pricing.updatedAt?.let { formatRelativeTime(it) } ?: "未知时间"}",
    tertiary = "输入 ${pricing.inputPricePerMillion} · 输出 ${pricing.outputPricePerMillion} · " +
      "缓存读 ${pricing.cacheReadPricePerMillion} · 缓存写 ${pricing.cacheWritePricePerMillion} / 百万 token",
    disclosure = true,
    dividerAbove = dividerAbove,
    groupPosition = groupPosition,
    trailing = {
      FluentIconButton(
        icon = FluentIcons.ArrowSync,
        contentDescription = "从上游拉取 ${pricing.model}",
        onClick = onFetch,
        tint = colors.brandForeground1,
        targetSize = 40.dp,
        iconSize = 18.dp
      )
    },
    onClick = onEdit
  )
}



@Composable
private fun PricingEditorDialog(
  existing: PricingDto?,
  onDismiss: () -> Unit,
  onSave: (String, PricingRequestDto) -> Unit
) {
  val haptics = rememberAppHaptics()
  var model by remember(existing) { mutableStateOf(existing?.model.orEmpty()) }
  var input by remember(existing) { mutableStateOf(existing?.inputPricePerMillion?.toString().orEmpty()) }
  var output by remember(existing) { mutableStateOf(existing?.outputPricePerMillion?.toString().orEmpty()) }
  var cacheRead by remember(existing) { mutableStateOf(existing?.cacheReadPricePerMillion?.toString().orEmpty()) }
  var cacheWrite by remember(existing) { mutableStateOf(existing?.cacheWritePricePerMillion?.toString().orEmpty()) }
  val values = listOf(input, output, cacheRead, cacheWrite).map { it.toDoubleOrNull() }
  val valid = model.isNotBlank() && values.all { it != null && it >= 0.0 }
  val error = if (valid) null else "模型不能为空，四项价格必须是非负数字。"
  FluentDialog(
    onDismissRequest = {
      haptics.perform(HapticEvent.Tap)
      onDismiss()
    },
    title = if (existing == null) "新增模型定价" else "编辑模型定价",
    subtitle = "价格单位：美元 / 百万 token。",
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
      Modifier
        .heightIn(max = 420.dp)
        .verticalScroll(rememberScrollState()),
      verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.m)
    ) {
      FluentTextField(
        value = model,
        onValueChange = { model = it },
        label = "模型",
        enabled = existing == null,
        errorText = error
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
  FluentTextField(
    value = value,
    onValueChange = onChange,
    label = label,
    keyboardType = KeyboardType.Decimal,
    placeholder = "0.00"
  )
}

@Composable
private fun BatchResultDialog(results: List<BatchPricingResultDto>, dismiss: () -> Unit) {
  val haptics = rememberAppHaptics()
  FluentDialog(
    onDismissRequest = {
      haptics.perform(HapticEvent.Tap)
      dismiss()
    },
    title = "批量拉取结果",
    subtitle = "${results.count { it.ok }} / ${results.size} 个模型更新成功",
    dismissText = "关闭"
  ) {
    Column(
      Modifier
        .heightIn(max = 420.dp)
        .verticalScroll(rememberScrollState()),
      verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.xs)
    ) {
      results.forEach { result ->
        // ok / failure is carried by a word, not only by the row's colour.
        val outcome = if (result.ok) "成功" else result.message ?: result.error ?: "失败"
        FluentListRow(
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
  if (state.loading) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
      Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)
      ) {
        FluentProgressRing(size = 20.dp, strokeWidth = 2.dp)
        Text("正在读取连接设置…", style = FluentTypeRamp.body2, color = LocalFluentColors.current.neutralForeground2)
      }
    }
    return
  }
  val colors = LocalFluentColors.current
  val uriHandler = LocalUriHandler.current
  val context = LocalContext.current
  val prefs by preferencesViewModel.preferences.collectAsStateWithLifecycle()
  val updateState by updateViewModel.state.collectAsStateWithLifecycle()
  val haptics = rememberAppHaptics()
  val scrollState = rememberScrollState()
  val scrolled = rememberScrolledFlag(scrollState)
  var confirmingClearConnection by remember { mutableStateOf(false) }

  Column(Modifier.fillMaxSize()) {
    FluentTopBar(
      title = "设置",
      onBack = { haptics.perform(HapticEvent.Tap); onBack() },
      onHome = onHome,
      scrolled = scrolled
    )
    Column(
      Modifier
        .fillMaxSize()
        .verticalScroll(scrollState)
        .padding(top = FluentSpacingDefaults.m, bottom = FluentSpacingDefaults.xxxl),
      verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.l)
    ) {
      // Group 1: 外观与显示
      FluentSection(title = "外观与显示") {
        Column(
          Modifier.padding(horizontal = FluentSpacingDefaults.l),
          verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.m)
        ) {
          AppCard {
            SectionHeader(
              title = "外观与主题色",
              subtitle = "「系统」在 Android 12+ 下会跟随壁纸取色。"
            )
            Spacer(Modifier.height(FluentSpacingDefaults.m))
            Text(
              "外观模式",
              style = FluentTypeRamp.caption1,
              fontWeight = FontWeight.SemiBold,
              color = colors.neutralForeground2
            )
            Spacer(Modifier.height(FluentSpacingDefaults.xs))
            val themeModes = ThemeMode.entries
            FluentSegmentedControl(
              options = themeModes.map { it.labelZh },
              selectedIndex = themeModes.indexOf(prefs.themeMode).coerceAtLeast(0),
              onSelect = { index ->
                preferencesViewModel.setThemeMode(themeModes[index])
                haptics.perform(HapticEvent.Selection)
              }
            )
            Spacer(Modifier.height(FluentSpacingDefaults.l))
            Text(
              "主题色",
              style = FluentTypeRamp.caption1,
              fontWeight = FontWeight.SemiBold,
              color = colors.neutralForeground2
            )
            Spacer(Modifier.height(FluentSpacingDefaults.xs))
            Column(verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)) {
              listOf(
                listOf(ThemeSeedId.System, ThemeSeedId.Blue, ThemeSeedId.Green, ThemeSeedId.Purple),
                listOf(ThemeSeedId.Teal, ThemeSeedId.Orange, ThemeSeedId.Rose)
              ).forEach { rowSeeds ->
                Row(
                  Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.m)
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
                        .clip(FluentShapeDefaults.controlCorner)
                        .background(
                          if (pressed) colors.subtleBackgroundPressed else Color.Transparent
                        )
                        .selectable(
                          selected = selected,
                          role = Role.RadioButton,
                          interactionSource = interaction,
                          indication = null
                        ) {
                          preferencesViewModel.setThemeSeed(seed)
                          haptics.perform(HapticEvent.Selection)
                        }
                        .then(
                          Modifier.fluentFocusRing(interaction, FluentShapeDefaults.controlCorner)
                        )
                        .padding(vertical = FluentSpacingDefaults.xs)
                    ) {
                      Box(
                        Modifier
                          .size(44.dp)
                          .clip(CircleShape)
                          .background(swatch)
                          .border(
                            width = if (selected) 2.5.dp else 1.dp,
                            color = if (selected) colors.brandForeground1 else colors.neutralStroke1,
                            shape = CircleShape
                          ),
                        contentAlignment = Alignment.Center
                      ) {
                        if (selected) {
                          Icon(
                            painter = painterResource(FluentIcons.Checkmark),
                            contentDescription = null,
                            modifier = Modifier.size(20.dp),
                            tint = Color.White
                          )
                        }
                      }
                      Spacer(Modifier.height(FluentSpacingDefaults.xs))
                      Text(
                        seed.labelZh,
                        style = FluentTypeRamp.caption2,
                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (selected) colors.brandForeground1 else colors.neutralForeground2,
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
            Spacer(Modifier.height(FluentSpacingDefaults.m))
            val currencies = DisplayCurrency.entries
            FluentSegmentedControl(
              options = currencies.map { it.code },
              selectedIndex = currencies.indexOf(prefs.currency).coerceAtLeast(0),
              onSelect = { index ->
                preferencesViewModel.setCurrency(currencies[index])
                haptics.perform(HapticEvent.Selection)
              }
            )
            Spacer(Modifier.height(FluentSpacingDefaults.xs))
            Text(
              if (hubRates.isEmpty()) "尚未取得汇率，费用以 US$ 显示。"
              else "汇率日期 ${hubRatesDate ?: "未知"} · 可用币种 ${hubRates.keys.joinToString()}",
              style = FluentTypeRamp.caption2,
              color = colors.neutralForeground3
            )
            Spacer(Modifier.height(FluentSpacingDefaults.m))
            FluentListRow(
              primary = "首页额度账号数",
              secondary = "总览页最多展示 1–12 个账号",
              dividerAbove = true,
              contentPadding = 0.dp,
              trailing = {
                Row(
                  verticalAlignment = Alignment.CenterVertically,
                  horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.xs)
                ) {
                  FluentButton(
                    label = "−",
                    onClick = {
                      preferencesViewModel.setHomeLimitAccountCount(prefs.homeLimitAccountCount - 1)
                      haptics.perform(HapticEvent.Selection)
                    },
                    variant = FluentButtonVariant.Outline,
                    enabled = prefs.homeLimitAccountCount > 1,
                    contentDescription = "减少首页额度账号数"
                  )
                  Text(
                    prefs.homeLimitAccountCount.toString(),
                    style = FluentTypeRamp.title3,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.neutralForeground1,
                    modifier = Modifier.padding(horizontal = FluentSpacingDefaults.xs)
                  )
                  FluentButton(
                    label = "+",
                    onClick = {
                      preferencesViewModel.setHomeLimitAccountCount(prefs.homeLimitAccountCount + 1)
                      haptics.perform(HapticEvent.Selection)
                    },
                    variant = FluentButtonVariant.Outline,
                    enabled = prefs.homeLimitAccountCount < 12,
                    contentDescription = "增加首页额度账号数"
                  )
                }
              }
            )
          }
        }
      }

      // Group 2: 交互与连接
      FluentSection(title = "交互与连接") {
        Column(
          Modifier.padding(horizontal = FluentSpacingDefaults.l),
          verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.m)
        ) {
          AppCard {
            SectionHeader(
              title = "触感反馈",
              subtitle = "标准：按钮轻触；增强：切换、成功、错误等使用不同震动模式。"
            )
            Spacer(Modifier.height(FluentSpacingDefaults.s))
            val hapticsModes = HapticsMode.entries
            FluentSegmentedControl(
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
              Spacer(Modifier.height(FluentSpacingDefaults.m))
              FlowRow(
                horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s),
                verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)
              ) {
                FluentButton(
                  label = "试听成功",
                  onClick = { haptics.perform(HapticEvent.Success) },
                  variant = FluentButtonVariant.Outline
                )
                FluentButton(
                  label = "试听错误",
                  onClick = { haptics.perform(HapticEvent.Error) },
                  variant = FluentButtonVariant.Outline
                )
                FluentButton(
                  label = "试听刷新",
                  onClick = { haptics.perform(HapticEvent.Refresh) },
                  variant = FluentButtonVariant.Outline
                )
              }
            }
          }

          AppCard {
            SectionHeader(
              title = "Hub 连接",
              subtitle = "只读连到一台 Docker Compose Hub；密钥以系统加密存储保存在本机。"
            )
            Spacer(Modifier.height(FluentSpacingDefaults.m))
            FluentTextField(
              value = state.hubUrl,
              onValueChange = viewModel::updateUrl,
              label = "Hub URL",
              placeholder = "https://hub.example.com",
              keyboardType = KeyboardType.Uri,
              clearable = true
            )
            Spacer(Modifier.height(FluentSpacingDefaults.l))
            FluentTextField(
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
            Spacer(Modifier.height(FluentSpacingDefaults.l))
            FluentListRow(
              primary = "允许远程 HTTP 连接",
              secondary = "用于无 TLS 的外网穿透或局域网；数据在传输中不会加密。",
              trailing = {
                FluentToggle(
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
            Spacer(Modifier.height(FluentSpacingDefaults.l))
            FlowRow(
              horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s),
              verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)
            ) {
              FluentButton(
                label = if (state.testing) "测试中" else "测试连接",
                onClick = {
                  haptics.perform(HapticEvent.Confirm)
                  viewModel.testConnection()
                },
                enabled = !state.testing
              )
              FluentButton(
                label = "加密保存",
                onClick = {
                  haptics.perform(HapticEvent.Success)
                  viewModel.save(onSaved = restartRealtime)
                },
                variant = FluentButtonVariant.Outline
              )
            }
            Spacer(Modifier.height(FluentSpacingDefaults.s))
            FluentButton(
              label = "清除本机连接",
              onClick = {
                haptics.perform(HapticEvent.Selection)
                confirmingClearConnection = true
              },
              variant = FluentButtonVariant.Quiet
            )
          }
        }
      }

      // Group 3: 应用与更新
      FluentSection(title = "应用与更新") {
        Column(
          Modifier.padding(horizontal = FluentSpacingDefaults.l),
          verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.m)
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
                painter = painterResource(FluentIcons.Info),
                contentDescription = null,
                tint = colors.brandForeground1
              )
              Spacer(Modifier.width(FluentSpacingDefaults.s))
              Text(
                "关于",
                style = FluentTypeRamp.title3,
                color = colors.neutralForeground1
              )
            }
            Spacer(Modifier.height(FluentSpacingDefaults.s))
            Text(
              "本软件遵循 MIT License 开源协议。",
              style = FluentTypeRamp.body2,
              color = colors.neutralForeground1
            )
            state.health?.version?.let {
              Spacer(Modifier.height(FluentSpacingDefaults.xs))
              Text(
                "当前连接 Hub 版本：$it",
                style = FluentTypeRamp.caption1,
                color = colors.neutralForeground2
              )
            }
          }
        }
      }
    }
  }

  if (confirmingClearConnection) {
    FluentDialog(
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
        style = FluentTypeRamp.body2,
        color = colors.neutralForeground2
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
  val colors = LocalFluentColors.current
  val info = state.info
  AppCard {
    SectionHeader(
      title = "版本与更新",
      subtitle = "本机直接从仓库检查和下载；安装由系统确认。"
    )
    Spacer(Modifier.height(FluentSpacingDefaults.m))
    FluentListRow(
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
        FluentButton(
          label = if (state.checking) "检查中" else "检查更新",
          onClick = onCheck,
          enabled = !state.checking && !state.downloading,
          variant = FluentButtonVariant.Outline,
          contentDescription = "检查 Android 应用更新"
        )
      },
      contentPadding = 0.dp
    )
    Spacer(Modifier.height(FluentSpacingDefaults.m))
    Text(
      "更新通道",
      style = FluentTypeRamp.caption1,
      fontWeight = FontWeight.SemiBold,
      color = colors.neutralForeground2
    )
    Spacer(Modifier.height(FluentSpacingDefaults.xs))
    FluentSegmentedControl(
      options = listOf("稳定版", "预发布版"),
      selectedIndex = if (state.channel == "preview") 1 else 0,
      onSelect = { idx ->
        if (!state.checking && !state.downloading) {
          onChannelChange(if (idx == 1) "preview" else "stable")
        }
      }
    )
    Spacer(Modifier.height(FluentSpacingDefaults.xs))
    Text(
      if (state.channel == "preview") "预发布版与正式版；切回稳定版只升级不降级。" else "仅正式版；切换通道不会降级。",
      style = FluentTypeRamp.caption2,
      color = colors.neutralForeground3
    )
    if (info?.available == true) {
      Spacer(Modifier.height(FluentSpacingDefaults.l))
      Text(
        "发现新版本 v${info.latestVersion.orEmpty()}",
        style = FluentTypeRamp.title3,
        color = colors.neutralForeground1
      )
      Spacer(Modifier.height(FluentSpacingDefaults.xxs))
      Text(
        updateMetaLine(info),
        style = FluentTypeRamp.caption1,
        color = colors.neutralForeground2
      )
      if (!info.installable) {
        Spacer(Modifier.height(FluentSpacingDefaults.s))
        Text(
          when (info.message) {
            "asset_missing" -> "该版本没有 Android 安装包，请打开 Releases 页面查看其他资产。"
            "checksum_missing" -> "该版本缺少 SHA-256 校验信息，无法在应用内安全安装。"
            else -> "该版本暂时无法在应用内安装。"
          },
          style = FluentTypeRamp.body2,
          color = colors.errorForeground
        )
      }
      if (info.installable) {
        Spacer(Modifier.height(FluentSpacingDefaults.m))
        when {
          state.downloading -> {
            val progress = state.progress
            if (progress != null) {
              FluentProgressBar(fraction = progress)
            } else {
              FluentProgressRing(size = 20.dp, strokeWidth = 2.dp)
            }
            Spacer(Modifier.height(FluentSpacingDefaults.xs))
            Text(
              downloadLine(state),
              style = FluentTypeRamp.caption1,
              color = colors.neutralForeground2
            )
            Spacer(Modifier.height(FluentSpacingDefaults.s))
            FluentButton(
              label = "取消下载",
              onClick = onCancelDownload,
              variant = FluentButtonVariant.Quiet
            )
          }
          state.downloadedUri != null -> {
            FluentButton(
              label = if (state.needsInstallPermission) "等待安装授权" else "安装已下载版本",
              onClick = onInstall,
              enabled = !state.needsInstallPermission,
              filledWidth = true
            )
          }
          else -> {
            FluentButton(
              label = "下载并安装",
              onClick = onDownload,
              filledWidth = true
            )
          }
        }
      }
      if (state.needsInstallPermission) {
        Spacer(Modifier.height(FluentSpacingDefaults.m))
        Text(
          "系统尚未允许计然安装未知应用。授权后返回即可继续安装，无需重新下载。",
          style = FluentTypeRamp.body2,
          color = colors.warningForeground
        )
        Spacer(Modifier.height(FluentSpacingDefaults.xs))
        FluentButton(
          label = "去允许安装",
          onClick = onOpenPermissionSettings,
          variant = FluentButtonVariant.Outline
        )
      }
    }
    state.message?.let { message ->
      Spacer(Modifier.height(FluentSpacingDefaults.m))
      Text(
        message,
        style = FluentTypeRamp.body2,
        color = if (state.isError) colors.errorForeground else colors.neutralForeground2
      )
    }
    // This stays available after a failed repository check, which would
    // otherwise leave the user with a message and no way to reach the APK.
    val releaseUrl = info?.notesUrl
      ?: info?.releaseUrl
      ?: "https://github.com/IGNGserver/jiran-monitor/releases"
    Spacer(Modifier.height(FluentSpacingDefaults.xs))
    FluentButton(
      label = if (info?.available == true) "查看更新说明" else "打开 Releases 页面",
      onClick = { onOpenRelease(releaseUrl) },
      variant = FluentButtonVariant.Quiet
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
  onBack: () -> Unit,
  onOpenDevice: ((String) -> Unit)? = null,
  onHome: (() -> Unit)? = null
) {
  val colors = LocalFluentColors.current
  val haptics = rememberAppHaptics()
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  val providers = stats?.limits?.providers.orEmpty()
  val devices = stats?.devices.orEmpty()
  val keyed = remember(devices) { keyedDevices(devices) }
  val okCount = providers.count { !it.status.isNullOrBlank() && it.status.equals("ok", ignoreCase = true) }
  val warnCount = providers.size - okCount
  val onlineCount = fleetOnlineCount(devices)
  val offlineCount = (devices.size - onlineCount).coerceAtLeast(0)

  Column(Modifier.fillMaxSize()) {
    FluentTopBar(
      title = "服务状态",
      onBack = { haptics.perform(HapticEvent.Tap); onBack() },
      onHome = onHome,
      scrolled = scrolled
    )
    if (providers.isEmpty() && devices.isEmpty()) {
      EmptyState(text = "暂无服务状态数据。")
      return
    }
    LazyColumn(
      state = listState,
      modifier = Modifier.fillMaxSize(),
      contentPadding = PaddingValues(
        start = FluentSpacingDefaults.l,
        end = FluentSpacingDefaults.l,
        top = FluentSpacingDefaults.m,
        bottom = FluentSpacingDefaults.xxxl
      ),
      verticalArrangement = Arrangement.spacedBy(0.dp)
    ) {
      // Balanced 2×2 health summary
      item(key = "status-summary") {
        AppCard(modifier = Modifier.padding(bottom = FluentSpacingDefaults.m)) {
          Column(verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)) {
            Row(
              horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s),
              modifier = Modifier.fillMaxWidth()
            ) {
              StatusSummaryTile(
                label = "正常账户",
                value = "$okCount / ${providers.size}",
                modifier = Modifier.weight(1f)
              )
              StatusSummaryTile(
                label = "需关注账户",
                value = warnCount.toString(),
                emphasized = warnCount > 0,
                modifier = Modifier.weight(1f)
              )
            }
            Row(
              horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s),
              modifier = Modifier.fillMaxWidth()
            ) {
              StatusSummaryTile(
                label = "在线设备",
                value = "$onlineCount / ${devices.size}",
                modifier = Modifier.weight(1f)
              )
              StatusSummaryTile(
                label = "离线 / 过期",
                value = offlineCount.toString(),
                emphasized = offlineCount > 0,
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
            title = "账户额度与状态",
            includeAllProviders = true,
            prioritizeUrgent = true,
            modifier = Modifier.padding(bottom = FluentSpacingDefaults.m)
          )
        }
      }

      // Secondary: Compact virtualized device health list
      if (keyed.isNotEmpty()) {
        item(key = "status-devices-header") {
          Text(
            "设备健康（${devices.size}）",
            style = FluentTypeRamp.caption1,
            fontWeight = FontWeight.SemiBold,
            color = colors.neutralForeground3,
            modifier = Modifier.padding(bottom = FluentSpacingDefaults.xs)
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
          FluentListRow(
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

@Composable
private fun StatusSummaryTile(
  label: String,
  value: String,
  modifier: Modifier = Modifier,
  emphasized: Boolean = false
) {
  val colors = LocalFluentColors.current
  Column(
    modifier
      .clip(FluentShapeDefaults.controlCorner)
      .background(if (emphasized) colors.warningBackground else colors.neutralLayerInner)
      .padding(horizontal = FluentSpacingDefaults.m, vertical = FluentSpacingDefaults.s)
  ) {
    Text(
      label,
      style = FluentTypeRamp.caption2,
      color = if (emphasized) colors.warningForegroundOnSubtle else colors.neutralForeground3,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
    Spacer(Modifier.height(FluentSpacingDefaults.xxs))
    Text(
      value,
      style = FluentTypeRamp.title2,
      fontWeight = FontWeight.SemiBold,
      color = if (emphasized) colors.warningForegroundOnSubtle else colors.neutralForeground1,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
}
