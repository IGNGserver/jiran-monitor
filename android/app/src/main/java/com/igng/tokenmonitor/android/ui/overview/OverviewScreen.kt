package com.igng.tokenmonitor.android.ui.overview

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.parseHistoryDate
import com.igng.tokenmonitor.android.ui.AnalyticsPeriodKind
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.PreferencesViewModel
import com.igng.tokenmonitor.android.ui.ScopePeriod
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.CompactMetricCard
import com.igng.tokenmonitor.android.ui.components.CouiGroupTitleBar
import com.igng.tokenmonitor.android.ui.components.DailyTrendChart
import com.igng.tokenmonitor.android.ui.components.DateTimeRangePickerDialog
import com.igng.tokenmonitor.android.ui.components.DeviceComparisonChart
import com.igng.tokenmonitor.android.ui.theme.coui.couiFloatingChromeShadow
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.PageHeading
import com.igng.tokenmonitor.android.ui.components.Busy
import com.igng.tokenmonitor.android.ui.components.OptionGroup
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
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageScaffold
import com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.couiScroll
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiContentPadding
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiListOverscroll

@Composable
@OptIn(ExperimentalMaterial3Api::class)
fun OverviewScreen(
  state: HubUiState,
  onRefresh: () -> Unit,
  onOpenAnalytics: () -> Unit,
  onOpenDevices: () -> Unit,
  onOpenTrends: () -> Unit,
  onOpenSettings: () -> Unit,
  onSelectPeriod: (AnalyticsPeriodKind) -> Unit = {},
  onOpenLimits: (() -> Unit)? = null,
  onOpenClient: ((String) -> Unit)? = null,
  onOpenModel: ((String) -> Unit)? = null,
  preferencesViewModel: PreferencesViewModel = hiltViewModel(),
  hubViewModel: HubViewModel = hiltViewModel()
) {
  val prefs by preferencesViewModel.preferences.collectAsStateWithLifecycle()
  val colors = MaterialTheme.colorScheme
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
  val split = com.igng.tokenmonitor.android.ui.LocalPaneCount.current > 1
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
    animationSpec = contentMotion(),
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

  val coui = LocalCouiColors.current
  val listState = rememberLazyListState()
  val contentBody: @Composable (PaddingValues) -> Unit = { innerPadding ->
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
      if (coui != null) {
        val pull = refreshState.distanceFraction.coerceIn(0f, 1.25f)
        val showOrb = (state.stats != null && state.isRefreshing) || pull > 0.04f
        if (showOrb) {
          val scale = if (state.isRefreshing) 1f else (0.65f + 0.35f * pull.coerceAtMost(1f))
          val alpha = if (state.isRefreshing) 1f else pull.coerceIn(0f, 1f)
          val offsetY = if (state.isRefreshing) 10.dp else (pull.coerceAtMost(1.1f) * 20f).dp
          Box(
            modifier = Modifier
              .align(Alignment.TopCenter)
              .statusBarsPadding()
              .padding(top = 56.dp + offsetY)
              .zIndex(1f)
              .graphicsLayer {
                scaleX = scale
                scaleY = scale
                this.alpha = alpha
              }
              .size(40.dp)
              .couiFloatingChromeShadow(
                isDark = coui.isDark,
                prominent = false
              )
              .clip(CircleShape)
              .background(coui.glassButtonSurface, CircleShape),
            contentAlignment = Alignment.Center
          ) {
            Busy(size = 20.dp, strokeWidth = 2.2.dp, color = coui.primary)
          }
        }
      } else {
        PullToRefreshDefaults.Indicator(
          state = refreshState,
          isRefreshing = state.isRefreshing,
          modifier = Modifier
            .align(Alignment.TopCenter)
            .statusBarsPadding()
            .zIndex(1f)
        )
      }
      when {
        state.isLoading && state.stats == null -> Column(
          if (coui != null) Modifier.fillMaxSize().couiScroll(rememberScrollState()).padding(innerPadding)
          else Modifier.statusBarsPadding()
        ) {
          Row(
            Modifier.padding(horizontal = Space.l, vertical = Space.s),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s)
          ) {
            Busy(size = 18.dp, strokeWidth = 2.dp)
            Text("正在获取 Hub 数据…", style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
          }
          OverviewSkeleton()
        }
        state.stats == null && !state.isLoading -> {
          Box(
            if (coui != null) Modifier.fillMaxSize().padding(innerPadding)
            else Modifier.fillMaxSize().statusBarsPadding(),
            contentAlignment = Alignment.Center
          ) {
            EmptyState(
              title = "暂无数据",
              text = "尚未连接到 Hub 或暂无数据。",
              icon = Symbols.LinkDismiss,
              actionLabel = "打开设置",
              onAction = onOpenSettings
            )
          }
        }
        else -> {
          val listPadding = if (coui != null) {
            rememberCouiContentPadding(innerPadding, top = 4.dp, bottom = Space.xxxl)
          } else {
            PaddingValues(bottom = Space.xxxl)
          }
          LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize(),
            overscrollEffect = rememberCouiListOverscroll(),
            contentPadding = listPadding,
            verticalArrangement = Arrangement.spacedBy(Space.m)
          ) {
            if (coui == null) {
              item(key = "ov-header") {
                PageHeading(
                  title = stringResource(R.string.app_name),
                  trailing = {
                    if (state.isRefreshing) Busy() else RealtimeStatusChip(state.realtime)
                  }
                )
              }
            }
          item(key = "ov-period-tabs") {
            com.igng.tokenmonitor.android.ui.components.PeriodSelector(
              state.analyticsPeriod, customSupported, { kind ->
                if (kind == AnalyticsPeriodKind.Custom) showPicker = true else onSelectPeriod(kind)
              }, Modifier.padding(horizontal = Space.l)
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
            Column(entranceLayer.padding(horizontal = Space.l)) {
              MetricHeroCard(
                title = periodTitle,
                subtitle = periodSubtitle ?: "全部设备",
                period = activePeriod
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

          if (urgentLimit != null) {
            item(key = "ov-urgent-limit") {
              UrgentLimitAlertBar(
                provider = urgentLimit.first, remainingPercent = urgentLimit.second,
                onClick = { onOpenLimits?.invoke() ?: onOpenSettings() },
                modifier = Modifier.padding(horizontal = Space.l)
              )
            }
          }
          if ((!split && clientShares.isNotEmpty()) || modelShares.isNotEmpty()) {
            item(key = "ov-composition") {
              Column(entranceLayer) {
                if (coui != null) {
                  CouiGroupTitleBar(
                    title = if (split) "热门模型" else "用量来源",
                    trailingLabel = "全部分析",
                    onTrailingClick = onOpenAnalytics
                  )
                }
                AppCard(modifier = Modifier.padding(horizontal = Space.l)) {
                  if (coui == null) {
                    SectionHeader(
                      title = if (split) "热门模型" else "用量来源",
                      actionLabel = "全部分析",
                      onAction = onOpenAnalytics
                    )
                  }
                  if (!split && clientShares.isNotEmpty()) {
                    if (coui == null) Spacer(Modifier.height(Space.m))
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
                    if (!split) {
                      Spacer(Modifier.height(Space.l))
                      Text(
                        "热门模型",
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.SemiBold,
                        color = colors.onSurfaceVariant
                      )
                      Spacer(Modifier.height(Space.xs))
                    }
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
          }

          item(key = "ov-limits") {
            LimitsSection(
              state.stats?.limits,
              maxAccounts = prefs.homeLimitAccountCount,
              prioritizeUrgent = true,
              onFooterAction = onOpenLimits,
              modifier = entranceLayer.padding(horizontal = Space.l)
            )
          }

          item(key = "ov-secondary") {
            AppCard(modifier = entranceLayer.padding(horizontal = Space.l)) {
              Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(Space.s)
              ) {
                secondarySlots.forEachIndexed { index, slot ->
                  CompactMetricCard(
                    title = slot.label,
                    period = slot.period,
                    accentIndex = index,
                    modifier = Modifier.weight(1f)
                  )
                }
              }
              if (summary != null) {
                Spacer(Modifier.height(Space.m))
                Row(
                  Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.spacedBy(Space.s)
                ) {
                  SummaryStat(
                    label = "活跃天",
                    value = activeDaysValue,
                    tileBg = coui?.tileCyanBg,
                    accentColor = coui?.tileCyanAccent,
                    modifier = Modifier.weight(1f)
                  )
                  SummaryStat(
                    label = "连胜",
                    value = "${summary.currentStreak.toLong()} 天",
                    tileBg = coui?.tileOrangeBg,
                    accentColor = coui?.tileOrangeAccent,
                    modifier = Modifier.weight(1f)
                  )
                  SummaryStat(
                    label = "峰值日",
                    value = formatTokensShort(summary.peakDayTokens.toLong()),
                    tileBg = coui?.tileVioletBg,
                    accentColor = coui?.tileVioletAccent,
                    modifier = Modifier.weight(1f)
                  )
                }
              }
            }
          }

          if (!split && historyDays.isNotEmpty()) {
            item(key = "ov-trend") {
              Column(entranceLayer) {
                if (coui != null) {
                  CouiGroupTitleBar(
                    title = "近 7 日趋势",
                    trailingLabel = "完整趋势",
                    onTrailingClick = onOpenTrends
                  )
                }
                AppCard(modifier = Modifier.padding(horizontal = Space.l)) {
                  if (coui == null) {
                    SectionHeader(
                      title = "近 7 日趋势",
                      subtitle = if (trendMetric == TrendMetric.Cost) "按日费用" else "按日 Token 用量",
                      actionLabel = "完整趋势",
                      onAction = onOpenTrends
                    )
                    Spacer(Modifier.height(Space.s))
                  }
                  OptionGroup(
                    options = listOf("Token", "费用"),
                    selectedIndex = trendMetricIndex,
                    onSelect = { index ->
                      haptics.perform(HapticEvent.Selection)
                      trendMetricIndex = index
                    }
                  )
                  Spacer(Modifier.height(if (coui != null) 14.dp else Space.s))
                  DailyTrendChart(days = historyDays, metric = trendMetric)
                }
              }
            }
          }

          if (!split && activeDevices.isNotEmpty()) {
            item(key = "ov-devices") {
              Column(entranceLayer) {
                if (coui != null) {
                  CouiGroupTitleBar(
                    title = "设备概览 · ${fleetOnlineCount(devices)}/${devices.size} 在线",
                    trailingLabel = "全部",
                    onTrailingClick = onOpenDevices
                  )
                }
                AppCard(
                  modifier = Modifier.padding(horizontal = Space.l),
                  onClick = onOpenDevices
                ) {
                  if (coui == null) {
                    SectionHeader(
                      title = "设备概览",
                      subtitle = "${fleetOnlineCount(devices)}/${devices.size} 在线 · 今日 Token",
                      actionLabel = "全部",
                      onAction = onOpenDevices
                    )
                    Spacer(Modifier.height(Space.m))
                  }
                  DeviceComparisonChart(devices = activeDevices, limit = 4, showCost = true)
                }
              }
            }
          }
        }
      }
    }
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = stringResource(R.string.app_name),
      scrollState = listState,
      isTopLevel = true,
      actions = {
        if (state.isRefreshing) {
          Busy(size = 20.dp, modifier = Modifier.padding(end = 10.dp))
        } else {
          RealtimeStatusChip(state.realtime, modifier = Modifier.padding(end = 4.dp))
        }
      },
      content = contentBody
    )
  } else {
    contentBody(PaddingValues(0.dp))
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
  modifier: Modifier = Modifier,
  tileBg: androidx.compose.ui.graphics.Color? = null,
  accentColor: androidx.compose.ui.graphics.Color? = null
) {
  val coui = LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  val tint by animateColorAsState(
    targetValue = when {
      tileBg != null -> tileBg
      coui != null && coui.isDark -> androidx.compose.ui.graphics.Color(0x14FFFFFF)
      coui != null -> androidx.compose.ui.graphics.Color(0xFFF5F5F5)
      else -> colors.surfaceContainerHighest
    },
    animationSpec = contentMotion(),
    label = "statTint"
  )
  val tileShape = if (coui != null) CouiShapes.InnerTile else GroupShapes.controlCorner
  Column(
    modifier
      .semantics { contentDescription = "$label $value" }
      .clip(tileShape)
      .background(tint)
      .padding(horizontal = Space.xs, vertical = Space.m),
    horizontalAlignment = Alignment.CenterHorizontally
  ) {
    Row(
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(5.dp)
    ) {
      if (coui != null && accentColor != null) {
        Box(Modifier.size(5.5.dp).background(accentColor, CircleShape))
      }
      Text(
        if (coui != null) label else label.uppercase(),
        style = if (coui != null) {
          MaterialTheme.typography.labelSmall.copy(fontSize = 12.sp, fontWeight = FontWeight.Medium)
        } else {
          MaterialTheme.typography.labelSmall.copy(letterSpacing = 0.5.sp)
        },
        color = coui?.labelSecondary ?: colors.onSurfaceVariant,
        maxLines = 1
      )
    }
    Spacer(Modifier.height(Space.xxs))
    Text(
      value,
      style = if (coui != null) {
        MaterialTheme.typography.titleMedium.copy(
          fontSize = 16.sp,
          fontWeight = FontWeight.SemiBold,
          fontFeatureSettings = "tnum"
        )
      } else {
        MaterialTheme.typography.titleMediumEmphasized
      },
      color = coui?.labelPrimary ?: colors.onSurface,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
}
