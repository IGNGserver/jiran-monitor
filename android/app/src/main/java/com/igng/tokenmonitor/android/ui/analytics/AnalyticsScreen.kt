package com.igng.tokenmonitor.android.ui.analytics

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import android.net.Uri
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.data.model.parseHistoryDate
import com.igng.tokenmonitor.android.ui.AnalyticsPeriodKind
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.ScopePeriod
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.ClientBranding
import com.igng.tokenmonitor.android.ui.components.ClientMonogram
import com.igng.tokenmonitor.android.ui.components.ContributionHeatmap
import com.igng.tokenmonitor.android.ui.components.DailyTrendChart
import com.igng.tokenmonitor.android.ui.components.DateTimeRangePickerDialog
import com.igng.tokenmonitor.android.ui.components.DonutChart
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.RowGroup
import com.igng.tokenmonitor.android.ui.components.FormDialog
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.DataRow
import com.igng.tokenmonitor.android.ui.components.PageHeading
import com.igng.tokenmonitor.android.ui.components.Busy
import com.igng.tokenmonitor.android.ui.components.RadioRow
import com.igng.tokenmonitor.android.ui.components.OptionGroup
import com.igng.tokenmonitor.android.ui.components.SectionTabs
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.components.HeatmapMetric
import com.igng.tokenmonitor.android.ui.components.MonthlyTrendChart
import com.igng.tokenmonitor.android.ui.components.ScopeRangeNotice
import com.igng.tokenmonitor.android.ui.components.SectionHeader
import com.igng.tokenmonitor.android.ui.components.ShareBarList
import com.igng.tokenmonitor.android.ui.components.ShareEntry
import com.igng.tokenmonitor.android.ui.components.StackedDailyTrendChart
import com.igng.tokenmonitor.android.ui.components.TrendMetric
import com.igng.tokenmonitor.android.ui.components.TrendRange
import com.igng.tokenmonitor.android.ui.components.TrendStackMode
import com.igng.tokenmonitor.android.ui.components.countActiveDays
import com.igng.tokenmonitor.android.ui.components.fleetSorted
import com.igng.tokenmonitor.android.ui.components.actionable
import com.igng.tokenmonitor.android.ui.components.formatTokensShort
import com.igng.tokenmonitor.android.ui.components.rememberCostFormatter
import com.igng.tokenmonitor.android.ui.components.rememberHover
import com.igng.tokenmonitor.android.ui.components.rememberScrolledFlag
import com.igng.tokenmonitor.android.ui.components.takeMonths
import com.igng.tokenmonitor.android.ui.components.takeRange
import com.igng.tokenmonitor.android.ui.components.topShareEntries
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space

private val analyticsTabLabels = listOf("工具", "模型", "趋势", "会话", "项目")

@Composable
fun AnalyticsScreen(
  state: HubUiState,
  viewModel: HubViewModel,
  navController: NavHostController,
  initialTab: Int = 0
) {
  var tabIndex by rememberSaveable(initialTab) {
    mutableIntStateOf(initialTab.coerceIn(0, 2))
  }
  var showDevicePicker by rememberSaveable { mutableStateOf(false) }
  val haptics = rememberAppHaptics()
  var entrancePlayed by rememberSaveable(tabIndex) { mutableStateOf(false) }
  LaunchedEffect(tabIndex) { entrancePlayed = true }
  val entrance by animateFloatAsState(
    targetValue = if (entrancePlayed) 1f else 0f,
    animationSpec = contentMotion(),
    label = "analyticsEntrance"
  )
  val entranceLayer = Modifier.graphicsLayer { alpha = entrance }
  val showDeviceFilter = (state.devices.size >= 2 || state.deviceFilter != null) && (tabIndex == 2 || !state.analyticsPeriod.needsRange)

  Column(Modifier.fillMaxSize()) {
    PageHeading(
      title = "分析",
      subtitle = if (tabIndex != 2 && state.analyticsPeriod.needsRange) "此范围按全部设备汇总" else null,
      trailing = if (showDeviceFilter) {
        {
          DeviceFilterButton(
            devices = state.devices,
            selectedDeviceId = state.deviceFilter,
            onClick = {
              haptics.perform(HapticEvent.Tap)
              showDevicePicker = true
            }
          )
        }
      } else null
    )
    SectionTabs(
      options = analyticsTabLabels,
      selectedIndex = tabIndex,
      onSelect = { index ->
        haptics.perform(HapticEvent.Selection)
        when (index) {
          3 -> navController.navigate("sessions")
          4 -> navController.navigate("projects")
          else -> tabIndex = index
        }
      },
      contentPadding = Space.l,
      showTrack = true
    )

    val tabState = androidx.compose.runtime.saveable.rememberSaveableStateHolder()
    Box(entranceLayer.fillMaxSize()) {
      tabState.SaveableStateProvider(tabIndex) {
      when (tabIndex) {
        0 -> ShareAnalyticsTab(
          state = state,
          viewModel = viewModel,
          clients = true,
          onOpenDetail = { id ->
            navController.navigate("client/${Uri.encode(id)}")
          },
          onOpenCompare = { navController.navigate("models/compare") }
        )
        1 -> ShareAnalyticsTab(
          state = state,
          viewModel = viewModel,
          clients = false,
          onOpenDetail = { id ->
            navController.navigate("model/${Uri.encode(id)}")
          },
          onOpenCompare = { navController.navigate("models/compare") }
        )
        else -> TrendAnalyticsTab(state, onEnsureHistory = { viewModel.refreshHistory() })
      }
      }
    }
  }

  if (showDevicePicker) {
    DeviceFilterDialog(
      devices = fleetSorted(state.devices),
      selectedDeviceId = state.deviceFilter,
      onDismiss = { showDevicePicker = false },
      onSelect = { nextId ->
        showDevicePicker = false
        haptics.perform(HapticEvent.Selection)
        viewModel.setDeviceFilter(nextId)
      }
    )
  }
}

@Composable
private fun DeviceFilterButton(
  devices: List<DeviceDto>,
  selectedDeviceId: String?,
  onClick: () -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val interaction = remember { MutableInteractionSource() }
  val pressed by interaction.collectIsPressedAsState()
  val hovered = rememberHover(interaction)
  val active = selectedDeviceId != null
  val label = if (selectedDeviceId == null) {
    stringResource(R.string.device_filter_all)
  } else {
    devices.firstOrNull { it.deviceId == selectedDeviceId }?.hostname?.takeIf { it.isNotBlank() }
      ?: selectedDeviceId
  }
  val shape = GroupShapes.controlCorner
  Row(
    Modifier
      .defaultMinSize(minHeight = TouchMin)
      .clip(shape)
      .background(
        when {
          pressed -> colors.surfaceContainerHighest
          hovered -> colors.surfaceContainerHigh
          active -> colors.primaryContainer
          else -> colors.surfaceContainerHighest
        }
      )
      .border(
        0.5.dp,
        if (active) colors.primary else colors.outlineVariant,
        shape
      )
      .actionable(
        interaction = interaction,
        onClick = onClick,
        role = Role.Button,
        focusShape = shape
      )
      .padding(horizontal = Space.m, vertical = Space.xs),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.xs)
  ) {
    Icon(
      painter = painterResource(Symbols.PhoneLaptop),
      contentDescription = null,
      tint = if (active) colors.onPrimaryContainer else colors.onSurfaceVariant,
      modifier = Modifier.size(16.dp)
    )
    Text(
      label,
      style = MaterialTheme.typography.bodySmall,
      fontWeight = FontWeight.SemiBold,
      color = if (active) colors.onPrimaryContainer else colors.onSurface,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis,
      modifier = Modifier.padding(end = Space.xxs)
    )
    Icon(
      painter = painterResource(Symbols.ChevronDown),
      contentDescription = null,
      tint = if (active) colors.onPrimaryContainer else colors.onSurfaceVariant,
      modifier = Modifier.size(14.dp)
    )
  }
}

@Composable
private fun DeviceFilterDialog(
  devices: List<DeviceDto>,
  selectedDeviceId: String?,
  onDismiss: () -> Unit,
  onSelect: (String?) -> Unit
) {
  FormDialog(
    onDismissRequest = onDismiss,
    title = stringResource(R.string.device_filter_title),
    subtitle = stringResource(R.string.device_filter_subtitle),
    dismissText = "关闭"
  ) {
    Column(
      Modifier
        .heightIn(max = 360.dp)
        .verticalScroll(rememberScrollState()),
      verticalArrangement = Arrangement.spacedBy(Space.xs)
    ) {
      RadioRow(
        selected = selectedDeviceId == null,
        onSelect = { onSelect(null) },
        label = stringResource(R.string.device_filter_all),
        description = "汇总全部 ${devices.size} 台设备"
      )
      devices.forEach { device ->
        val id = device.deviceId?.takeIf { it.isNotBlank() } ?: return@forEach
        val name = device.hostname?.takeIf { it.isNotBlank() } ?: id
        RadioRow(
          selected = selectedDeviceId == id,
          onSelect = { onSelect(id) },
          label = name,
          description = if (device.stale) "当前离线" else "在线"
        )
      }
    }
  }
}

@Composable
private fun ShareAnalyticsTab(
  state: HubUiState,
  viewModel: HubViewModel,
  clients: Boolean,
  onOpenDetail: (String) -> Unit,
  onOpenCompare: () -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val costFormatter = rememberCostFormatter()
  val haptics = rememberAppHaptics()
  var showPicker by rememberSaveable { mutableStateOf(false) }
  var modelQuery by rememberSaveable { mutableStateOf("") }
  var modelSort by rememberSaveable { mutableStateOf(ModelSort.Tokens) }
  var compareMode by rememberSaveable { mutableStateOf(false) }

  val customSupported = state.authorization?.capabilities?.usageRange == true
  LaunchedEffect(clients, state.analyticsPeriod, state.deviceFilter) {
    if (!clients && !state.analyticsPeriod.needsRange) viewModel.refreshSessions()
  }
  val period: PeriodDto? = resolvePeriod(state)
  val shares = if (clients) {
    topShareEntries(
      period?.clients.orEmpty(),
      period?.clientCosts.orEmpty(),
      period?.clientEstimated.orEmpty(),
      period?.clientCredits.orEmpty(),
      period?.clientMeasurements.orEmpty(),
      limit = 8
    )
  } else {
    topShareEntries(period?.models.orEmpty(), period?.modelCosts.orEmpty(), limit = 8)
  }

  val devicePeriods = remember(state.devices, state.deviceDetails, state.analyticsPeriod, state.deviceFilter) {
    devicePeriodsForKind(
      devices = state.devices,
      deviceDetails = state.deviceDetails,
      kind = state.analyticsPeriod,
      deviceFilter = state.deviceFilter
    )
  }
  val allModelRows = if (!clients) {
    buildModelRows(period, modelSessionsFor(state), devicePeriods)
  } else {
    emptyList()
  }
  val filteredModelRows = if (!clients) {
    queryModelRows(allModelRows, modelQuery, modelSort)
  } else {
    emptyList()
  }
  val matchedCompareCount = if (!clients) {
    state.comparisonModels.count { name -> allModelRows.any { it.name == name } }
  } else {
    0
  }
  val showCompareDock = !clients && (compareMode || state.comparisonModels.isNotEmpty()) && shares.isNotEmpty()

  val emptyText = when {
    state.analyticsPeriod.needsRange && state.customRangeLoading -> "正在加载所选范围…"
    state.analyticsPeriod == AnalyticsPeriodKind.Custom && state.customRange == null -> "点「自定义」选择起止时间。"
    state.analyticsPeriod.needsRange && period == null -> "该范围目前没有可用数据，可在上方重试。"
    clients -> "这个周期没有客户端用量。"
    else -> "这个周期没有模型用量。"
  }

  Column(Modifier.fillMaxSize()) {
    Box(
      Modifier
        .fillMaxWidth()
        .padding(
          start = Space.l,
          end = Space.l,
          top = Space.s,
          bottom = Space.xs
        )
    ) {
      com.igng.tokenmonitor.android.ui.components.PeriodSelector(state.analyticsPeriod, customSupported, { kind ->
        if (kind == AnalyticsPeriodKind.Custom) showPicker = true else viewModel.setAnalyticsPeriod(kind)
      })
    }

    if (state.analyticsPeriod.needsRange) {
      Row(
        Modifier
          .fillMaxWidth()
          .padding(
            horizontal = Space.l,
            vertical = Space.xs
          ),
        horizontalArrangement = Arrangement.spacedBy(Space.s),
        verticalAlignment = Alignment.CenterVertically
      ) {
        ScopeRangeNotice(
          windowLabel = state.customRange?.label ?: "未选择范围",
          sourceLabel = ScopePeriod.rangeSourceLabel(state.customRangeResult?.source),
          loading = state.customRangeLoading,
          unavailable = !state.customRangeLoading && resolvePeriod(state) == null,
          onRetry = { viewModel.retryScopeRange() },
          modifier = Modifier.weight(1f)
        )
        if (state.analyticsPeriod == AnalyticsPeriodKind.Custom) {
          ActionButton(
            label = "调整",
            onClick = { showPicker = true },
            variant = ActionStyle.Quiet
          )
        }
      }
    }

    Spacer(Modifier.height(Space.xs))

    when {
      state.analyticsPeriod.needsRange && state.customRangeLoading -> {
        Column(
          Modifier.fillMaxSize(),
          verticalArrangement = Arrangement.Center,
          horizontalAlignment = Alignment.CenterHorizontally
        ) {
          Busy(color = colors.primary)
          Spacer(Modifier.height(Space.m))
          Text(
            "正在加载所选范围…",
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant
          )
        }
      }
      shares.isEmpty() -> EmptyState(
        title = "暂无图表",
        text = emptyText,
        icon = Symbols.ChartMultiple
      )
      else -> Column(Modifier.weight(1f).fillMaxWidth()) {
        LazyColumn(
          modifier = Modifier.weight(1f).fillMaxWidth(),
          contentPadding = PaddingValues(
            start = Space.l,
            end = Space.l,
            top = Space.xs,
            bottom = if (showCompareDock) Space.s else Space.xxxl
          ),
          verticalArrangement = Arrangement.spacedBy(0.dp)
        ) {
          item(key = "share-donut") {
            AppCard(modifier = Modifier.padding(bottom = Space.m)) {
              Text(
                if (clients) "客户端份额" else "模型份额",
                style = MaterialTheme.typography.titleMediumEmphasized,
                color = colors.onSurface
              )
              Spacer(Modifier.height(Space.xxs))
              Text(
                "${formatTokensShort(period?.totalTokens ?: 0L)} · ${costFormatter.format(period?.costUsd ?: 0.0)}",
                style = MaterialTheme.typography.bodySmall,
                color = colors.onSurfaceVariant
              )
              Spacer(Modifier.height(Space.m))
              DonutChart(
                entries = shares,
                brandClients = clients,
                centerPrimary = formatTokensShort(period?.totalTokens ?: 0L),
                centerSecondary = costFormatter.format(period?.costUsd ?: 0.0, compact = true)
              )
            }
          }
          if (clients) {
            item(key = "share-detail") {
              AppCard {
                SectionHeader(title = "明细", subtitle = "点击客户端查看详情")
                Spacer(Modifier.height(Space.m))
                ShareBarList(
                  shares,
                  brandClients = true,
                  onEntryClick = { entry ->
                    haptics.perform(HapticEvent.Tap)
                    onOpenDetail(entry.key)
                  }
                )
              }
            }
          } else {
            modelWorkspaceItems(
              rows = filteredModelRows,
              query = modelQuery,
              onQueryChange = { modelQuery = it },
              sort = modelSort,
              onSortChange = { modelSort = it },
              compareMode = compareMode,
              onToggleCompareMode = { compareMode = !compareMode },
              selectedModels = state.comparisonModels,
              onToggleComparison = viewModel::toggleModelComparison,
              onOpenDetail = onOpenDetail
            )
          }
        }

        if (showCompareDock) {
          ModelCompareDockBar(
            selectedCount = state.comparisonModels.size,
            matchedCount = matchedCompareCount,
            onClear = {
              viewModel.clearModelComparison()
              compareMode = false
            },
            onStartCompare = onOpenCompare
          )
        }
      }
    }
  }

  if (showPicker && customSupported) {
    DateTimeRangePickerDialog(
      onDismiss = { showPicker = false },
      onConfirm = { startDate, endDate, startHour, endHour ->
        showPicker = false
        viewModel.loadCustomRange(startDate.toString(), endDate.toString(), startHour, endHour)
      },
      initialStartDate = state.customRange?.startDate?.let { parseHistoryDate(it) },
      initialEndDate = state.customRange?.endDate?.let { parseHistoryDate(it) },
      initialStartHour = state.customRange?.startHour,
      initialEndHour = state.customRange?.endHour,
      fleetTimeZone = state.fleetTimeZone
    )
  }
}

private fun modelsFromSessions(period: PeriodDto?, clientId: String?): Pair<Map<String, Long>, Map<String, Double>> {
  val tokens = linkedMapOf<String, Long>()
  val costs = linkedMapOf<String, Double>()
  val unknownCosts = mutableSetOf<String>()
  val sessions = period?.sessions.orEmpty().values
  for (session in sessions) {
    if (clientId != null && session.client != clientId) continue
    if (session.models.isEmpty()) continue
    for ((model, modelTokens) in session.models) {
      val t = modelTokens.coerceAtLeast(0L)
      tokens[model] = (tokens[model] ?: 0L) + t
      val exact = session.modelCosts[model]
      val allocated = if (exact == null && session.modelCosts.isEmpty() && session.totalTokens > 0L) {
        session.costUsd * t.toDouble() / session.totalTokens.toDouble()
      } else null
      val attributed = exact ?: allocated
      if (attributed != null && model !in unknownCosts) costs[model] = (costs[model] ?: 0.0) + attributed
      else if (attributed == null) unknownCosts += model
    }
  }
  unknownCosts.forEach(costs::remove)
  return tokens to costs
}

/** Inverse of `period.clientModels` — the client split of one model, as attributed. */
private fun clientsFromPeriod(period: PeriodDto?, modelId: String): Pair<Map<String, Long>, Map<String, Double>> {
  val tokens = linkedMapOf<String, Long>()
  val costs = linkedMapOf<String, Double>()
  for ((client, models) in period?.clientModels.orEmpty()) {
    val value = models[modelId] ?: continue
    tokens[client] = value
    period?.clientModelCosts?.get(client)?.get(modelId)?.let { costs[client] = it }
  }
  return tokens to costs
}

private fun clientsFromSessions(period: PeriodDto?, modelId: String): Pair<Map<String, Long>, Map<String, Double>> {
  val tokens = linkedMapOf<String, Long>()
  val costs = linkedMapOf<String, Double>()
  val unknownCosts = mutableSetOf<String>()
  for (session in period?.sessions.orEmpty().values) {
    val modelTokens = session.models[modelId] ?: continue
    val client = session.client?.takeIf { it.isNotBlank() } ?: "unknown"
    val tokensForModel = modelTokens.coerceAtLeast(0L)
    tokens[client] = (tokens[client] ?: 0L) + tokensForModel
    val exact = session.modelCosts[modelId]
    val allocated = if (exact == null && session.modelCosts.isEmpty() && session.totalTokens > 0L) {
      session.costUsd * tokensForModel.toDouble() / session.totalTokens.toDouble()
    } else null
    val attributed = exact ?: allocated
    if (attributed != null && client !in unknownCosts) costs[client] = (costs[client] ?: 0.0) + attributed
    else if (attributed == null) unknownCosts += client
  }
  unknownCosts.forEach(costs::remove)
  return tokens to costs
}

@Composable
fun ClientDetailScreen(
  clientId: String,
  state: HubUiState,
  onBack: () -> Unit,
  onOpenModel: ((String) -> Unit)? = null,
  onHome: (() -> Unit)? = null
) {
  val periodLabel = scopePeriodLabel(state)
  val period = resolvePeriod(state)
  val tokens = period?.clients?.get(clientId) ?: 0L
  val cost = period?.clientCosts?.get(clientId)
  val attributed = period?.clientModels?.get(clientId).orEmpty()
  val (modelTokens, modelCosts) = if (attributed.isNotEmpty()) {
    attributed to period?.clientModelCosts?.get(clientId).orEmpty()
  } else {
    modelsFromSessions(period, clientId)
  }
  val shares = topShareEntries(modelTokens, modelCosts, limit = 12)
  val sessionCostAllocated = attributed.isEmpty() && period?.sessions.orEmpty().values.any { session ->
    session.client == clientId && session.models.isNotEmpty() &&
      session.modelCosts.isEmpty() && session.totalTokens > 0L
  }
  val title = ClientBranding.label(clientId)

  DetailScaffold(
    title = title,
    subtitle = periodLabel,
    onBack = onBack,
    heroTokens = tokens,
    heroCost = cost,
    leading = { ClientMonogram(clientId, size = 36.dp) },
    emptyText = when {
      period == null && state.analyticsPeriod.needsRange -> "该范围目前没有可用数据。"
      ScopePeriod.rangeLacksModelSplit(state) -> "该范围由每日历史答复，它按天汇总客户端与模型，不含客户端×模型拆分。"
      else -> "该客户端在此范围内没有模型拆分。"
    },
    shares = shares,
    brandClients = false,
    sessionCostAllocated = sessionCostAllocated,
    onShareEntryClick = onOpenModel?.let { open -> { entry -> open(entry.key) } },
    onHome = onHome
  )
}

@Composable
fun ModelDetailScreen(
  modelId: String,
  state: HubUiState,
  onBack: () -> Unit,
  onOpenSession: (String) -> Unit,
  onOpenClient: ((String) -> Unit)? = null,
  onToggleComparison: ((String) -> Unit)? = null,
  onOpenCompare: (() -> Unit)? = null,
  onHome: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  val periodLabel = scopePeriodLabel(state)
  val period = resolvePeriod(state)
  val tokens = period?.models?.get(modelId) ?: 0L
  val cost = period?.modelCosts?.get(modelId)
  val attributed = clientsFromPeriod(period, modelId)
  val (clientTokens, clientCosts) = if (attributed.first.isNotEmpty()) {
    attributed
  } else {
    clientsFromSessions(period, modelId)
  }
  val shares = topShareEntries(clientTokens, clientCosts, limit = 12)
  val sessionCostAllocated = attributed.first.isEmpty() && period?.sessions.orEmpty().values.any { session ->
    modelId in session.models && session.modelCosts.isEmpty() && session.totalTokens > 0L
  }
  val devicePeriods = remember(state.devices, state.deviceDetails, state.analyticsPeriod, state.deviceFilter) {
    devicePeriodsForKind(
      devices = state.devices,
      deviceDetails = state.deviceDetails,
      kind = state.analyticsPeriod,
      deviceFilter = state.deviceFilter
    )
  }
  val modelRow = buildModelRows(period, modelSessionsFor(state), devicePeriods)
    .firstOrNull { it.name == modelId }
  val costFormatter = rememberCostFormatter()
  val isCompared = modelId in state.comparisonModels
  val canAddCompare = isCompared || state.comparisonModels.size < 4

  DetailScaffold(
    title = modelId,
    subtitle = periodLabel,
    onBack = onBack,
    heroTokens = tokens,
    heroCost = cost,
    leading = null,
    emptyText = when {
      period == null && state.analyticsPeriod.needsRange -> "该范围目前没有可用数据。"
      ScopePeriod.rangeLacksModelSplit(state) -> "该范围由每日历史答复，它按天汇总客户端与模型，不含模型×客户端拆分。"
      else -> "该模型在此范围内没有客户端拆分。"
    },
    shares = shares,
    brandClients = true,
    sessionCostAllocated = sessionCostAllocated,
    onShareEntryClick = onOpenClient?.let { open -> { entry -> open(entry.key) } },
    heroFooter = if (onToggleComparison != null) {
      {
        Spacer(Modifier.height(Space.m))
        Row(horizontalArrangement = Arrangement.spacedBy(Space.s)) {
          ActionButton(
            label = stringResource(if (isCompared) R.string.model_compare_remove else R.string.model_compare_add),
            onClick = {
              haptics.perform(HapticEvent.Selection)
              onToggleComparison(modelId)
            },
            variant = if (isCompared) ActionStyle.Outline else ActionStyle.Subtle,
            enabled = canAddCompare
          )
          if (state.comparisonModels.size >= 2 && onOpenCompare != null) {
            ActionButton(
              label = stringResource(R.string.model_compare_start, state.comparisonModels.size),
              onClick = {
                haptics.perform(HapticEvent.Tap)
                onOpenCompare()
              },
              variant = ActionStyle.Quiet
            )
          }
        }
      }
    } else null,
    additionalContent = {
      if (modelRow != null) {
        item(key = "model-token-mix") {
          AppCard {
            Text("Token 类型", style = MaterialTheme.typography.titleMediumEmphasized, color = colors.onSurface)
            Spacer(Modifier.height(Space.s))
            ModelTokenMix(modelRow)
            if (modelRow.sessionCostEstimated) {
              Spacer(Modifier.height(Space.xs))
              Text(
                "会话成本按 Token 比例分摊，非模型精确计价。",
                style = MaterialTheme.typography.bodySmall,
                color = colors.onSurfaceVariant
              )
            }
          }
        }
        if (modelRow.projects.isNotEmpty()) {
          item(key = "model-projects") {
            RowGroup {
              Column(
                Modifier.padding(
                  start = Space.l,
                  end = Space.l,
                  top = Space.m,
                  bottom = Space.s
                )
              ) {
                SectionHeader(title = "关联项目", subtitle = "共 ${modelRow.projects.size} 个")
              }
              modelRow.projects.take(20).forEach { project ->
                DataRow(
                  primary = project.label,
                  secondary = project.id.takeIf { it != project.label && it != ":" },
                  trailingPrimary = formatTokensShort(project.tokens),
                  dividerAbove = true
                )
              }
            }
          }
        }
        if (modelRow.sessions.isNotEmpty()) {
          item(key = "model-sessions") {
            RowGroup {
              Column(
                Modifier.padding(
                  start = Space.l,
                  end = Space.l,
                  top = Space.m,
                  bottom = Space.s
                )
              ) {
                SectionHeader(title = "关联会话", subtitle = "已加载 ${modelRow.sessions.size} 条")
              }
              modelRow.sessions.take(20).forEach { session ->
                DataRow(
                  primary = session.label,
                  secondary = session.key,
                  trailingPrimary = formatTokensShort(session.tokens),
                  trailingSecondary = session.costUsd?.let {
                    "${if (session.costEstimated) "~" else ""}${costFormatter.format(it, compact = true)}"
                  } ?: "—",
                  onClick = { onOpenSession(session.key) },
                  disclosure = true,
                  dividerAbove = true
                )
              }
            }
          }
        }
      }
    },
    onHome = onHome
  )
}

@Composable
private fun DetailScaffold(
  title: String,
  subtitle: String,
  onBack: () -> Unit,
  heroTokens: Long,
  heroCost: Double?,
  leading: (@Composable () -> Unit)?,
  emptyText: String,
  shares: List<ShareEntry>,
  brandClients: Boolean,
  sessionCostAllocated: Boolean = false,
  onShareEntryClick: ((ShareEntry) -> Unit)? = null,
  heroFooter: (@Composable () -> Unit)? = null,
  additionalContent: LazyListScope.() -> Unit = {},
  onHome: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val costFormatter = rememberCostFormatter()
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)

  Column(Modifier.fillMaxSize()) {
    DetailBar(title = title, onBack = onBack, onHome = onHome, scrolled = scrolled)
    LazyColumn(
      state = listState,
      contentPadding = PaddingValues(
        start = Space.l,
        end = Space.l,
        top = Space.m,
        bottom = Space.xxxl
      ),
      verticalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      item(key = "detail-hero") {
        AppCard(contentPadding = Space.xl) {
          Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.m)
          ) {
            leading?.invoke()
            Column(Modifier.weight(1f)) {
              Text(
                title,
                style = MaterialTheme.typography.headlineSmallEmphasized,
                color = colors.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis
              )
              Spacer(Modifier.height(Space.xxs))
              Text(
                subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = colors.onSurfaceVariant
              )
            }
          }
          Spacer(Modifier.height(Space.l))
          Text(
            formatTokensShort(heroTokens),
            style = MaterialTheme.typography.displayMediumEmphasized,
            color = colors.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
          Text(
            heroCost?.let { costFormatter.format(it) } ?: "费用未知",
            style = MaterialTheme.typography.bodyMedium,
            color = colors.onSurfaceVariant
          )
          heroFooter?.invoke()
        }
      }
      additionalContent()
      item(key = "detail-shares") {
        AppCard {
          Text(
            if (brandClients) "客户端拆分" else "模型拆分",
            style = MaterialTheme.typography.titleMediumEmphasized,
            color = colors.onSurface
          )
          Spacer(Modifier.height(Space.m))
          if (shares.isEmpty()) {
            Text(
              emptyText,
              style = MaterialTheme.typography.bodySmall,
              color = colors.onSurfaceVariant
            )
          } else {
            ShareBarList(
              entries = shares,
              brandClients = brandClients,
              onEntryClick = onShareEntryClick
            )
            if (sessionCostAllocated) {
              Spacer(Modifier.height(Space.s))
              Text(
                "会话来源成本按 Token 比例分摊，非精确模型账单；无法归因的成本显示为 —。",
                style = MaterialTheme.typography.bodySmall,
                color = colors.onSurfaceVariant
              )
            }
            if (shares.size >= 2) {
              Spacer(Modifier.height(Space.xl))
              DonutChart(
                entries = shares,
                brandClients = brandClients,
                centerPrimary = formatTokensShort(shares.sumOf { it.tokens }),
                centerSecondary = shares.map { it.costUsd }.takeIf { values -> values.all { it != null } }
                  ?.sumOf { it ?: 0.0 }?.let { costFormatter.format(it, compact = true) } ?: "费用未知"
              )
            }
          }
        }
      }
    }
  }
}

private fun resolvePeriod(state: HubUiState): PeriodDto? = ScopePeriod.resolve(state)

internal fun scopePeriodLabel(state: HubUiState): String = when (state.analyticsPeriod) {
  AnalyticsPeriodKind.Today -> "周期：今日"
  AnalyticsPeriodKind.Month -> "周期：本月"
  AnalyticsPeriodKind.AllTime -> "周期：全部"
  AnalyticsPeriodKind.Yesterday,
  AnalyticsPeriodKind.Week,
  AnalyticsPeriodKind.Custom -> "周期：${state.customRange?.label ?: "未选择"}"
}

@Composable
private fun TrendAnalyticsTab(state: HubUiState, onEnsureHistory: () -> Unit) {
  val colors = MaterialTheme.colorScheme
  val costFormatter = rememberCostFormatter()
  val haptics = rememberAppHaptics()
  var rangeIndex by rememberSaveable { mutableIntStateOf(1) }
  var metricIndex by rememberSaveable { mutableIntStateOf(0) }
  var trendsStack by rememberSaveable { mutableStateOf("client") }
  var activeDaysWindow by rememberSaveable { mutableStateOf("all") }
  var heatmapMetric by rememberSaveable { mutableStateOf("cost") }
  LaunchedEffect(state.deviceFilter) { onEnsureHistory() }
  val rangeLabels = listOf("7 日", "30 日", "12 月")
  val metricLabels = listOf("Token", "费用", "对比", "活跃")
  val history = state.historyForFilter()
    ?: state.stats?.historyPreview.takeIf { state.deviceFilter == null }
  val metric = when (metricIndex) {
    1 -> TrendMetric.Cost
    2 -> TrendMetric.Dual
    3 -> TrendMetric.ActiveTime
    else -> TrendMetric.Tokens
  }
  val heatMetric = if (heatmapMetric == "tokens") HeatmapMetric.Tokens else HeatmapMetric.Cost
  val summary = history?.summary
  val daily = history?.daily.orEmpty()
  val monthly = history?.monthly.orEmpty().takeMonths(12)
  val displayActiveDays = countActiveDays(daily, activeDaysWindow)
  val activeDaysValue = if (activeDaysWindow == "year") {
    displayActiveDays.toString()
  } else if (summary != null) {
    summary.activeDays.toLong().toString()
  } else {
    displayActiveDays.toString()
  }

  if (history == null || (daily.isEmpty() && monthly.isEmpty())) {
    EmptyState(
      title = if (state.historyError != null) "历史加载失败" else "暂无历史趋势",
      text = state.historyError?.let { "无法加载历史数据（$it）。" }
        ?: "Hub 暂无历史记录。设备上报历史后，这里会显示 7/30 日与 12 月趋势。",
      icon = Symbols.Timeline,
      actionLabel = if (state.historyError != null) "重试" else null,
      onAction = if (state.historyError != null) onEnsureHistory else null
    )
    return
  }

  LazyColumn(
    modifier = Modifier.fillMaxSize(),
    contentPadding = PaddingValues(
      start = Space.l,
      end = Space.l,
      top = Space.m,
      bottom = Space.xxxl
    ),
    verticalArrangement = Arrangement.spacedBy(Space.m)
  ) {
    if (summary != null) {
      item(key = "trend-summary") {
        AppCard {
          SectionHeader(title = "历史摘要", subtitle = "全量上报窗口")
          Spacer(Modifier.height(Space.s))
          OptionGroup(
            options = listOf("全部活跃天", "近一年"),
            selectedIndex = if (activeDaysWindow == "year") 1 else 0,
            onSelect = { index ->
              haptics.perform(HapticEvent.Selection)
              activeDaysWindow = if (index == 1) "year" else "all"
            }
          )
          Spacer(Modifier.height(Space.m))
          SummaryGrid(
            listOf(
              "活跃天" to activeDaysValue,
              "连胜" to "${summary.currentStreak.toLong()} 天",
              "最长连胜" to "${summary.longestStreak.toLong()} 天",
              "峰值日" to formatTokensShort(summary.peakDayTokens.toLong()),
              "累计" to formatTokensShort(summary.totalTokens.toLong()),
              "费用" to costFormatter.format(summary.totalCost, compact = true)
            )
          )
          summary.favoriteModel?.takeIf { it.isNotBlank() }?.let {
            Spacer(Modifier.height(Space.s))
            Text(
              "常用模型：$it",
              style = MaterialTheme.typography.bodySmall,
              color = colors.onSurfaceVariant,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
          }
        }
      }
    }

    item(key = "trend-charts") {
      AppCard {
        val windowTitle = when (rangeIndex) {
          0 -> "近 7 日"
          1 -> "近 30 日"
          else -> "近 12 月"
        }
        SectionHeader(
          title = "${windowTitle}趋势",
          subtitle = when (metric) {
            TrendMetric.Cost -> "费用"
            TrendMetric.Dual -> "Token + 费用"
            TrendMetric.ActiveTime -> "活跃时长"
            else -> "Token"
          }
        )
        Spacer(Modifier.height(Space.s))
        OptionGroup(
          options = rangeLabels,
          selectedIndex = rangeIndex,
          onSelect = {
            haptics.perform(HapticEvent.Selection)
            rangeIndex = it
          }
        )
        Spacer(Modifier.height(Space.xs))
        OptionGroup(
          options = metricLabels,
          selectedIndex = metricIndex,
          onSelect = {
            haptics.perform(HapticEvent.Selection)
            metricIndex = it
          }
        )
        Spacer(Modifier.height(Space.m))
        if (rangeIndex == 2) {
          if (monthly.isEmpty()) {
            Text(
              "暂无月度数据",
              style = MaterialTheme.typography.bodySmall,
              color = colors.onSurfaceVariant
            )
          } else {
            MonthlyTrendChart(months = monthly, metric = metric)
          }
        } else {
          val range = if (rangeIndex == 0) TrendRange.Days7 else TrendRange.Days30
          val days = daily.takeRange(range)
          if (days.isEmpty()) {
            Text(
              "暂无日度数据",
              style = MaterialTheme.typography.bodySmall,
              color = colors.onSurfaceVariant
            )
          } else {
            DailyTrendChart(days = days, metric = metric, useLine = rangeIndex == 1)
            Spacer(Modifier.height(Space.l))
            SectionHeader(
              title = "堆叠构成",
              subtitle = if (trendsStack == "model") "按模型（Top 6 + 其他）" else "按客户端（Top 6 + 其他）"
            )
            Spacer(Modifier.height(Space.s))
            OptionGroup(
              options = listOf("按客户端", "按模型"),
              selectedIndex = if (trendsStack == "model") 1 else 0,
              onSelect = { index ->
                haptics.perform(HapticEvent.Selection)
                trendsStack = if (index == 1) "model" else "client"
              }
            )
            Spacer(Modifier.height(Space.m))
            StackedDailyTrendChart(
              days = days,
              stackMode = if (trendsStack == "model") TrendStackMode.Model else TrendStackMode.Client
            )
          }
        }
      }
    }

    if (daily.isNotEmpty()) {
      item(key = "trend-heatmap") {
        AppCard {
          SectionHeader(title = "贡献热力图", subtitle = "近 90 天")
          Spacer(Modifier.height(Space.s))
          ContributionHeatmap(
            daily = daily,
            metric = heatMetric,
            fleetTimeZone = state.fleetTimeZone,
            onMetricChange = { next ->
              haptics.perform(HapticEvent.Selection)
              heatmapMetric = if (next == HeatmapMetric.Tokens) "tokens" else "cost"
            }
          )
        }
      }
    }
  }
}

@Composable
private fun SummaryGrid(items: List<Pair<String, String>>) {
  val colors = MaterialTheme.colorScheme
  Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
    items.chunked(2).forEach { row ->
      Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(Space.s)
      ) {
        row.forEach { (label, value) ->
          Column(
            Modifier
              .weight(1f)
              .clip(GroupShapes.controlCorner)
              .background(colors.surfaceContainerHighest)
              .padding(
                horizontal = Space.m,
                vertical = Space.s
              )
          ) {
            Text(
              label.uppercase(),
              style = MaterialTheme.typography.labelSmall,
              color = colors.onSurfaceVariant,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(Space.xxs))
            Text(
              value,
              style = MaterialTheme.typography.titleMediumEmphasized,
              color = colors.onSurface,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
          }
        }
        if (row.size == 1) Spacer(Modifier.weight(1f))
      }
    }
  }
}
