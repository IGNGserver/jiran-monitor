package com.igng.tokenmonitor.android.ui.overview

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.pullToRefresh
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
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
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.igng.tokenmonitor.android.data.model.parseHistoryDate
import com.igng.tokenmonitor.android.ui.AnalyticsPeriodKind
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.PreferencesViewModel
import com.igng.tokenmonitor.android.ui.ScopePeriod
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.CompactMetricCard
import com.igng.tokenmonitor.android.ui.components.DailyTrendChart
import com.igng.tokenmonitor.android.ui.components.DateTimeRangePickerDialog
import com.igng.tokenmonitor.android.ui.components.DeviceComparisonChart
import com.igng.tokenmonitor.android.ui.components.DonutChart
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.FluentIcons
import com.igng.tokenmonitor.android.ui.components.FluentPageHeader
import com.igng.tokenmonitor.android.ui.components.FluentProgressRing
import com.igng.tokenmonitor.android.ui.components.FluentSegmentedControl
import com.igng.tokenmonitor.android.ui.components.FluentTabStrip
import com.igng.tokenmonitor.android.ui.components.LimitsSection
import com.igng.tokenmonitor.android.ui.components.MetricHeroCard
import com.igng.tokenmonitor.android.ui.components.OverviewSkeleton
import com.igng.tokenmonitor.android.ui.components.RealtimeStatusChip
import com.igng.tokenmonitor.android.ui.components.ScopeRangeNotice
import com.igng.tokenmonitor.android.ui.components.SectionHeader
import com.igng.tokenmonitor.android.ui.components.ShareBarList
import com.igng.tokenmonitor.android.ui.components.TrendMetric
import com.igng.tokenmonitor.android.ui.components.TrendRange
import com.igng.tokenmonitor.android.ui.components.UrgentLimitAlertBar
import com.igng.tokenmonitor.android.ui.components.countActiveDays
import com.igng.tokenmonitor.android.ui.components.deviceCountsAsOnline
import com.igng.tokenmonitor.android.ui.components.findUrgentLimit
import com.igng.tokenmonitor.android.ui.components.fleetOnlineCount
import com.igng.tokenmonitor.android.ui.components.fleetSorted
import com.igng.tokenmonitor.android.ui.components.formatTokensShort
import com.igng.tokenmonitor.android.ui.components.takeRange
import com.igng.tokenmonitor.android.ui.components.topShareEntries
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.FluentElevationDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentMotion
import com.igng.tokenmonitor.android.ui.theme.FluentShapeDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentSpacingDefaults
import com.igng.tokenmonitor.android.ui.theme.FluentTypeRamp
import com.igng.tokenmonitor.android.ui.theme.LocalFluentColors
import com.igng.tokenmonitor.android.ui.theme.fluentMotionEnabled

@Composable
@OptIn(ExperimentalMaterial3Api::class)
fun OverviewScreen(
  state: HubUiState,
  onRefresh: () -> Unit,
  onOpenAnalytics: () -> Unit,
  onOpenDevices: () -> Unit,
  onOpenSettings: () -> Unit,
  onSelectPeriod: (AnalyticsPeriodKind) -> Unit = {},
  onOpenLimits: (() -> Unit)? = null,
  onOpenClient: ((String) -> Unit)? = null,
  onOpenModel: ((String) -> Unit)? = null,
  preferencesViewModel: PreferencesViewModel = hiltViewModel(),
  hubViewModel: HubViewModel = hiltViewModel()
) {
  val prefs by preferencesViewModel.preferences.collectAsStateWithLifecycle()
  val colors = LocalFluentColors.current
  val haptics = rememberAppHaptics()
  val refreshState = rememberPullToRefreshState()

  // Overview always reflects the full fleet summary; single-device filtering lives on Analytics.
  val fleetScopeState = remember(state) {
    if (state.deviceFilter != null) state.copy(deviceFilter = null) else state
  }
  val periods = state.stats?.periods
  val activePeriod = ScopePeriod.resolve(fleetScopeState)
  val scopeIsRange = state.analyticsPeriod.needsRange
  val scopeIsLoading = scopeIsRange && state.customRangeLoading
  val scopeIsUnavailable = scopeIsRange && !state.customRangeLoading && activePeriod == null
  val scopeSourceLabel = if (scopeIsRange) ScopePeriod.rangeSourceLabel(state.customRangeResult?.source) else null
  val customSupported = state.authorization?.capabilities?.usageRange == true
  val periodOptions = if (customSupported) {
    listOf("今日", "昨日", "本周", "本月", "全部", "自定义")
  } else {
    listOf("今日", "本月", "全部")
  }
  val periodKinds = if (customSupported) {
    listOf(
      AnalyticsPeriodKind.Today,
      AnalyticsPeriodKind.Yesterday,
      AnalyticsPeriodKind.Week,
      AnalyticsPeriodKind.Month,
      AnalyticsPeriodKind.AllTime,
      AnalyticsPeriodKind.Custom
    )
  } else {
    listOf(AnalyticsPeriodKind.Today, AnalyticsPeriodKind.Month, AnalyticsPeriodKind.AllTime)
  }
  val selectedPeriodIndex = periodKinds.indexOf(state.analyticsPeriod).coerceAtLeast(0)
  var showPicker by rememberSaveable { mutableStateOf(false) }

  val clientShares = topShareEntries(
    activePeriod?.clients.orEmpty(),
    activePeriod?.clientCosts.orEmpty(),
    activePeriod?.clientEstimated.orEmpty(),
    activePeriod?.clientCredits.orEmpty(),
    activePeriod?.clientMeasurements.orEmpty(),
    limit = 4
  )
  val modelShares = topShareEntries(activePeriod?.models.orEmpty(), activePeriod?.modelCosts.orEmpty(), limit = 3)
  val secondarySlots = overviewSecondaryPeriods(state.analyticsPeriod, periods)
  val devices = fleetSorted(state.devices)
  val activeDevices = devices.filter { deviceCountsAsOnline(it.stale, it.clientStatus) }
  val fleetHistory = state.history.takeIf { state.historyIdentity.isEmpty() } ?: state.stats?.historyPreview
  val historyDays = fleetHistory?.daily.orEmpty().takeRange(TrendRange.Days7)
  val historyDailyAll = fleetHistory?.daily.orEmpty()
  val summary = fleetHistory?.summary
  val urgentLimit = remember(state.stats?.limits) { findUrgentLimit(state.stats?.limits) }

  var revealed by rememberSaveable { mutableStateOf(false) }
  LaunchedEffect(state.stats != null) {
    if (state.stats != null) revealed = true
  }
  val entrance by animateFloatAsState(
    targetValue = if (revealed) 1f else 0f,
    animationSpec = tween(
      FluentMotion.normal,
      easing = FluentMotion.decelerate
    ),
    label = "overviewEntrance"
  )
  val entranceLayer = Modifier.graphicsLayer { alpha = entrance }

  var trendMetricIndex by rememberSaveable { mutableIntStateOf(0) }
  val trendMetric = if (trendMetricIndex == 1) TrendMetric.Cost else TrendMetric.Tokens
  val summaryActiveDays = summary?.activeDays
  val activeDaysValue = if (summaryActiveDays != null && summaryActiveDays.isFinite()) {
    summaryActiveDays.toLong().toString()
  } else {
    countActiveDays(historyDailyAll, "all").toString()
  }

  Box(
    Modifier
      .fillMaxSize()
      .pullToRefresh(
        isRefreshing = state.isRefreshing,
        state = refreshState,
        onRefresh = {
          haptics.perform(HapticEvent.Refresh)
          onRefresh()
        }
      )
  ) {
    FluentRefreshIndicator(
      state = refreshState,
      refreshing = state.isRefreshing,
      modifier = Modifier
        .align(Alignment.TopCenter)
        .statusBarsPadding()
        .zIndex(1f)
    )
    when {
      state.isLoading && state.stats == null -> Column(Modifier.statusBarsPadding()) {
        Row(
          Modifier.padding(horizontal = FluentSpacingDefaults.l, vertical = FluentSpacingDefaults.s),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)
        ) {
          FluentProgressRing(size = 18.dp, strokeWidth = 2.dp)
          Text("正在获取 Hub 数据…", style = FluentTypeRamp.body2, color = colors.neutralForeground2)
        }
        OverviewSkeleton()
      }
      state.stats == null && !state.isLoading -> {
        Box(Modifier.fillMaxSize().statusBarsPadding(), contentAlignment = Alignment.Center) {
          EmptyState(
            title = "暂无数据",
            text = "尚未连接到 Hub 或暂无数据。",
            icon = FluentIcons.LinkDismiss,
            actionLabel = "打开设置",
            onAction = onOpenSettings
          )
        }
      }
      else -> {
        LazyColumn(
          modifier = Modifier.fillMaxSize(),
          contentPadding = PaddingValues(bottom = FluentSpacingDefaults.xxxl),
          verticalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.m)
        ) {
          item(key = "ov-header") {
            FluentPageHeader(
              title = "总览",
              subtitle = "多设备 Token 汇总与健康度",
              modifier = entranceLayer,
              trailing = {
                Row(
                  verticalAlignment = Alignment.CenterVertically,
                  horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)
                ) {
                  val syncingAlpha by animateFloatAsState(
                    targetValue = if (state.isRefreshing) 1f else 0f,
                    animationSpec = tween(FluentMotion.fast),
                    label = "overviewSyncing"
                  )
                  Row(
                    Modifier
                      .graphicsLayer { alpha = syncingAlpha }
                      .then(if (state.isRefreshing) Modifier else Modifier.clearAndSetSemantics {}),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.xs)
                  ) {
                    FluentProgressRing(size = 14.dp, strokeWidth = 2.dp)
                    Text(
                      "同步中",
                      style = FluentTypeRamp.caption2,
                      color = colors.neutralForeground2
                    )
                  }
                  RealtimeStatusChip(state.realtime)
                }
              }
            )
          }

          if (urgentLimit != null) {
            item(key = "ov-urgent-limit") {
              UrgentLimitAlertBar(
                provider = urgentLimit.first,
                remainingPercent = urgentLimit.second,
                onClick = { onOpenLimits?.invoke() ?: onOpenSettings() },
                modifier = entranceLayer.padding(horizontal = FluentSpacingDefaults.l)
              )
            }
          }

          item(key = "ov-period-tabs") {
            FluentTabStrip(
              options = periodOptions,
              selectedIndex = selectedPeriodIndex,
              onSelect = { index ->
                haptics.perform(HapticEvent.Selection)
                val kind = periodKinds.getOrElse(index) { AnalyticsPeriodKind.Today }
                if (kind == AnalyticsPeriodKind.Custom) showPicker = true
                onSelectPeriod(kind)
              },
              modifier = entranceLayer,
              contentPadding = FluentSpacingDefaults.l,
              showTrack = true
            )
          }

          item(key = "ov-hero") {
            val periodTitle = when (state.analyticsPeriod) {
              AnalyticsPeriodKind.Today -> "今日用量"
              AnalyticsPeriodKind.Yesterday -> "昨日用量"
              AnalyticsPeriodKind.Week -> "本周用量"
              AnalyticsPeriodKind.Month -> "本月用量"
              AnalyticsPeriodKind.AllTime -> "历史全部用量"
              AnalyticsPeriodKind.Custom -> "自定义范围"
            }
            val periodSubtitle = when (state.analyticsPeriod) {
              AnalyticsPeriodKind.Custom -> state.customRange?.label ?: "自定义区间"
              AnalyticsPeriodKind.Week -> state.customRange?.label ?: "本周累计"
              AnalyticsPeriodKind.Yesterday -> state.customRange?.label ?: "昨日"
              else -> null
            }
            Column(entranceLayer.padding(horizontal = FluentSpacingDefaults.l)) {
              MetricHeroCard(
                title = periodTitle,
                subtitle = periodSubtitle,
                period = activePeriod,
                trailing = if (clientShares.isNotEmpty()) {
                  {
                    DonutChart(
                      entries = clientShares,
                      chartSize = 108.dp,
                      strokeWidth = 14.dp,
                      showLegend = false,
                      centerPrimary = null,
                      centerSecondary = null
                    )
                  }
                } else null
              )
              ScopeRangeNotice(
                windowLabel = null,
                sourceLabel = scopeSourceLabel,
                loading = scopeIsLoading,
                unavailable = scopeIsUnavailable,
                onRetry = { hubViewModel.retryScopeRange() }
              )
            }
          }

          item(key = "ov-limits") {
            LimitsSection(
              state.stats?.limits,
              maxAccounts = prefs.homeLimitAccountCount,
              prioritizeUrgent = true,
              onFooterAction = onOpenLimits,
              modifier = entranceLayer.padding(horizontal = FluentSpacingDefaults.l)
            )
          }

          item(key = "ov-secondary") {
            AppCard(modifier = entranceLayer.padding(horizontal = FluentSpacingDefaults.l)) {
              Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)
              ) {
                secondarySlots.forEach { slot ->
                  CompactMetricCard(
                    title = slot.label,
                    period = slot.period,
                    modifier = Modifier.weight(1f)
                  )
                }
              }
              if (summary != null) {
                Spacer(Modifier.height(FluentSpacingDefaults.m))
                Row(
                  Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.spacedBy(FluentSpacingDefaults.s)
                ) {
                  SummaryStat("活跃天", activeDaysValue, Modifier.weight(1f))
                  SummaryStat("连胜", "${summary.currentStreak.toLong()} 天", Modifier.weight(1f))
                  SummaryStat("峰值日", formatTokensShort(summary.peakDayTokens.toLong()), Modifier.weight(1f))
                }
              }
            }
          }

          if (clientShares.isNotEmpty() || modelShares.isNotEmpty()) {
            item(key = "ov-composition") {
              AppCard(modifier = entranceLayer.padding(horizontal = FluentSpacingDefaults.l)) {
                SectionHeader(
                  title = "周期构成",
                  subtitle = "热门客户端与模型 · 点击查看详情",
                  actionLabel = "全部分析",
                  onAction = onOpenAnalytics
                )
                if (clientShares.isNotEmpty()) {
                  Spacer(Modifier.height(FluentSpacingDefaults.m))
                  ShareBarList(
                    entries = clientShares,
                    brandClients = true,
                    onEntryClick = onOpenClient?.let { open ->
                      { entry ->
                        haptics.perform(HapticEvent.Tap)
                        open(entry.key)
                      }
                    }
                  )
                }
                if (modelShares.isNotEmpty()) {
                  Spacer(Modifier.height(FluentSpacingDefaults.l))
                  Text(
                    "Top 模型",
                    style = FluentTypeRamp.caption1,
                    fontWeight = FontWeight.SemiBold,
                    color = colors.neutralForeground3
                  )
                  Spacer(Modifier.height(FluentSpacingDefaults.xs))
                  ShareBarList(
                    entries = modelShares,
                    brandClients = false,
                    onEntryClick = onOpenModel?.let { open ->
                      { entry ->
                        haptics.perform(HapticEvent.Tap)
                        open(entry.key)
                      }
                    }
                  )
                }
              }
            }
          }

          if (historyDays.isNotEmpty()) {
            item(key = "ov-trend") {
              AppCard(modifier = entranceLayer.padding(horizontal = FluentSpacingDefaults.l)) {
                SectionHeader(
                  title = "近 7 日趋势",
                  subtitle = if (trendMetric == TrendMetric.Cost) "按日费用" else "按日 Token 用量",
                  actionLabel = "完整趋势",
                  onAction = onOpenAnalytics
                )
                Spacer(Modifier.height(FluentSpacingDefaults.s))
                FluentSegmentedControl(
                  options = listOf("Token", "费用"),
                  selectedIndex = trendMetricIndex,
                  onSelect = { index ->
                    haptics.perform(HapticEvent.Selection)
                    trendMetricIndex = index
                  }
                )
                Spacer(Modifier.height(FluentSpacingDefaults.s))
                DailyTrendChart(days = historyDays, metric = trendMetric)
              }
            }
          }

          if (activeDevices.isNotEmpty()) {
            item(key = "ov-devices") {
              AppCard(
                modifier = entranceLayer.padding(horizontal = FluentSpacingDefaults.l),
                onClick = onOpenDevices
              ) {
                SectionHeader(
                  title = "设备概览",
                  subtitle = "${fleetOnlineCount(devices)}/${devices.size} 在线 · 今日 Token",
                  actionLabel = "全部",
                  onAction = onOpenDevices
                )
                Spacer(Modifier.height(FluentSpacingDefaults.m))
                DeviceComparisonChart(devices = activeDevices, limit = 4, showCost = true)
              }
            }
          }
        }
      }
    }
  }

  if (showPicker && customSupported) {
    DateTimeRangePickerDialog(
      onDismiss = { showPicker = false },
      onConfirm = { startDate, endDate, startHour, endHour ->
        showPicker = false
        hubViewModel.loadCustomRange(startDate.toString(), endDate.toString(), startHour, endHour)
      },
      initialStartDate = state.customRange?.startDate?.let { parseHistoryDate(it) },
      initialEndDate = state.customRange?.endDate?.let { parseHistoryDate(it) },
      initialStartHour = state.customRange?.startHour,
      initialEndHour = state.customRange?.endHour,
      fleetTimeZone = state.fleetTimeZone
    )
  }
}

@Composable
private fun SummaryStat(
  label: String,
  value: String,
  modifier: Modifier = Modifier
) {
  val colors = LocalFluentColors.current
  val tint by animateColorAsState(
    targetValue = colors.neutralLayerInner,
    animationSpec = tween(FluentMotion.normal),
    label = "statTint"
  )
  Column(
    modifier
      .semantics { contentDescription = "$label $value" }
      .clip(FluentShapeDefaults.controlCorner)
      .background(tint)
      .padding(horizontal = FluentSpacingDefaults.xs, vertical = FluentSpacingDefaults.m),
    horizontalAlignment = Alignment.CenterHorizontally
  ) {
    Text(
      label.uppercase(),
      style = FluentTypeRamp.caption2,
      letterSpacing = 0.5.sp,
      color = colors.neutralForeground3,
      maxLines = 1
    )
    Spacer(Modifier.height(FluentSpacingDefaults.xxs))
    Text(
      value,
      style = FluentTypeRamp.title3,
      color = colors.neutralForeground1,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FluentRefreshIndicator(
  state: androidx.compose.material3.pulltorefresh.PullToRefreshState,
  refreshing: Boolean,
  modifier: Modifier = Modifier
) {
  val colors = LocalFluentColors.current
  val motion = fluentMotionEnabled()
  val travel = 64.dp
  val revealed = if (motion) state.distanceFraction else 0f
  val offsetY by animateFloatAsState(
    targetValue = if (refreshing) 1f else revealed,
    animationSpec = tween(if (refreshing) FluentMotion.fast else FluentMotion.ultraFast),
    label = "refreshOffset"
  )
  val visible = refreshing || revealed > 0.01f
  Box(
    modifier
      .padding(top = FluentSpacingDefaults.xs)
      .graphicsLayer {
        translationY = (offsetY - 1f) * travel.toPx()
        alpha = if (visible) 1f else 0f
      }
      .width(52.dp)
      .height(28.dp)
      .shadow(FluentElevationDefaults.level8, FluentShapeDefaults.controlCorner, clip = false)
      .clip(FluentShapeDefaults.controlCorner)
      .background(colors.surfaceFlyout)
      .border(0.5.dp, colors.neutralStroke3, FluentShapeDefaults.controlCorner),
    contentAlignment = Alignment.Center
  ) {
    if (visible) {
      FluentProgressRing(size = 18.dp, strokeWidth = 2.dp, color = colors.brandForeground1)
    }
  }
}
