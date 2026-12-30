package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.local.UserPreferences
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.*
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.overview.overviewSecondaryPeriods
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.basic.*
import ui.feice.mochi.icons.MochiLucideIcon
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.picker.MochiDate
import ui.feice.mochi.picker.MochiDatePicker
import ui.feice.mochi.theme.MochiTheme
import java.time.LocalDate

private val periods = listOf("今日", "昨日", "本周", "本月", "全部", "自定义")

@Composable
internal fun PeriodAction(s: HubUiState, vm: HubViewModel) {
  val choices = AnalyticsPeriodKind.entries.filter { !it.needsRange || s.authorization?.capabilities?.usageRange == true }
  val sheet = rememberSaveableMochiSheetState(listOf(MochiSheetDetent.Large))
  var menu by remember { mutableStateOf(false) }
  var editing by rememberSaveable { mutableStateOf(false) }
  MochiBarIconDropdown(
    menu, { menu = it }, choices.map { MochiItem(periods[it.ordinal]) }.toImmutableList(),
    onItemClick = {
      val choice = choices[it]
      if (choice == AnalyticsPeriodKind.Custom) {
        editing = true
        sheet.show()
      } else vm.setAnalyticsPeriod(choice)
    },
    selectedIndex = choices.indexOf(s.analyticsPeriod), navId = "period", contentKey = "calendar"
  ) { MochiLucideIcon("calendar-days", contentDescription = "选择时段") }
  MochiSheet(sheet, MochiSheetPresentation.Adaptive, onDismiss = { editing = false }) {
    if (editing) RangeEditor(s) { from, to, start, end ->
      vm.loadCustomRange(from.toString(), to.toString(), start, end)
      sheet.hide()
    }
  }
}

private fun LocalDate.pickerDate() = MochiDate(year, monthValue, dayOfMonth)

@Composable
internal fun RangeEditor(s: HubUiState, apply: (LocalDate, LocalDate, Int, Int) -> Unit) {
  val today = FleetCalendar.today(s.fleetTimeZone)
  val initial = s.customRange
  var start by rememberSaveable { mutableStateOf(initial?.startDate?.let(LocalDate::parse) ?: today) }
  var end by rememberSaveable { mutableStateOf(initial?.endDate?.let(LocalDate::parse) ?: today) }
  var from by rememberSaveable { mutableIntStateOf(initial?.startHour ?: 0) }
  var to by rememberSaveable { mutableIntStateOf(initial?.endHour ?: 23) }
  var select by rememberSaveable { mutableIntStateOf(0) }
  val valid = start < end || start == end && from <= to
  MochiSheetHeader("自定义时段", actions = {
    MochiBarButton("应用", { apply(start, end, from, to) }, enabled = valid, navId = "apply-range")
  })
  MochiSheetContent {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      MochiSegmentedControl(select, { select = it }, persistentListOf("开始", "结束"))
      Text("$start $from 时至 $end $to 时", style = MochiTheme.textStyles.subhead)
      MochiDatePicker((if (select == 0) start else end).pickerDate(), {
        val date = LocalDate.of(it.year, it.month, it.day)
        if (select == 0) start = date else end = date
      }, max = today.pickerDate())
      MochiListSection(footer = if (valid) FleetCalendar.zoneId(s.fleetTimeZone) else "结束时间不能早于开始时间") {
        MochiListRow("小时", trailing = {
          MochiStepper(if (select == 0) from else to, { if (select == 0) from = it else to = it }, range = 0..23)
        })
      }
    }
  }
}

@Composable
internal fun Readout(
  label: String,
  tokens: Long,
  cost: Double?,
  statusBadge: (@Composable () -> Unit)? = null,
  footer: (@Composable () -> Unit)? = null,
  cardWrapped: Boolean = true
) {
  var precise by rememberSaveable { mutableStateOf(false) }
  MochiHeroMetricCard(
    label = label,
    tokens = tokens,
    cost = cost,
    precise = precise,
    onTogglePrecise = { precise = !precise },
    statusBadge = statusBadge,
    footer = footer,
    cardWrapped = cardWrapped
  )
}

internal fun HubUiState.periodLabel() = if (analyticsPeriod == AnalyticsPeriodKind.Custom)
  customRange?.label ?: "自定义" else periods[analyticsPeriod.ordinal]

internal fun LazyListScope.waiting(s: HubUiState, hub: HubViewModel, overview: Boolean = false) {
  item(key = if (overview) "ov-hero" else "wait-skeleton") {
    val device = ScopePeriod.detailToLoad(s)
    val fetchingDevice = device != null && s.deviceDetailStatusId == device && s.deviceDetailLoading
    if (s.isLoading || s.customRangeLoading || fetchingDevice) {
      if (overview) MochiHeroSkeleton() else MochiOverviewSkeleton()
    } else Failure(
      s.deviceDetailError?.takeIf { device != null && s.deviceDetailStatusId == device }
        ?: "当前时段暂无数据"
    ) {
      when {
        s.analyticsPeriod.needsRange -> hub.retryScopeRange()
        device != null -> hub.refreshDeviceDetail(device)
        else -> hub.refreshAll()
      }
    }
  }
}

internal fun PeriodDto.tools(limit: Int = Int.MAX_VALUE) =
  topShareEntries(clients, clientCosts, clientEstimated, clientCredits, clientMeasurements, limit)

@Composable
internal fun ToolRow(
  row: ShareEntry,
  fleet: Boolean,
  open: (String) -> Unit,
  totalTokens: Long = 0L,
  maxTokens: Long = 0L,
  accentColor: androidx.compose.ui.graphics.Color = MochiTheme.colorScheme.primary
) {
  val other = row.key == "其他"
  MochiShareRow(
    entry = row,
    totalTokens = totalTokens,
    maxTokens = maxTokens,
    brandClient = true,
    accentColor = accentColor,
    onClick = if (other) null else ({ open(routeFor("client", row.key, fleet)) })
  )
}

@Composable
internal fun Overview(s: HubUiState, vm: HubViewModel, prefs: UserPreferences, open: (String) -> Unit) {
  val scheme = MochiTheme.colorScheme
  val p = ScopePeriod.resolve(s.copy(deviceFilter = null))
  val limits = rememberActiveLimits(s.stats?.limits)
  val urgent = findUrgentLimit(limits)?.first
  val accounts = limits?.providers.orEmpty()
  val others = sortLimitProvidersByUrgency(accounts).filter { it !== urgent }
    .take((prefs.homeLimitAccountCount - if (urgent == null) 0 else 1).coerceAtLeast(0))
  val history = s.fleetHistory()
  val money = rememberCostFormatter()
  val sortedDevices = remember(s.devices) { fleetSorted(s.devices) }
  val activeDevices = remember(sortedDevices) {
    sortedDevices.filter { deviceCountsAsOnline(it.stale, it.clientStatus) }
  }

  fun openQuota(provider: LimitProviderDto) {
    val stableKey = stableQuotaKey(provider, accounts)
    open(routeFor("quota", stableKey))
  }

  fun secondaryKindFor(label: String): AnalyticsPeriodKind? = when (label) {
    "今日" -> AnalyticsPeriodKind.Today
    "本月" -> AnalyticsPeriodKind.Month
    "全部" -> AnalyticsPeriodKind.AllTime
    else -> null
  }

  fun LazyListScope.headline() {
    item(key = "ov-periods") {
      MochiPeriodStrip(s, vm)
    }
    val missingRate = prefs.currency.code != "USD" && money.rate == null
    if (p == null) waiting(s.copy(deviceFilter = null), vm, overview = true)
    else item(key = "ov-hero") {
      val (rtLabel, rtTint) = when (s.realtime) {
        RealtimeStatus.Live -> "实时" to MochiSemantic.positive(scheme.isDark)
        RealtimeStatus.Reconnecting -> "重连中" to MochiSemantic.warning(scheme.isDark)
        else -> "已断开" to MochiSemantic.error(scheme.isDark)
      }
      val heroLabel = when (s.analyticsPeriod) {
        AnalyticsPeriodKind.Yesterday,
        AnalyticsPeriodKind.Week,
        AnalyticsPeriodKind.Custom -> s.customRange?.label.orEmpty()
        else -> ""
      }
      Readout(
        label = heroLabel,
        tokens = p.totalTokens,
        cost = p.costUsd,
        statusBadge = {
          MochiStatusPill(
            label = rtLabel,
            tint = rtTint,
            onClick = if (s.realtime == RealtimeStatus.Live) null else ({ open("settings/connection") })
          )
        },
        footer = if (missingRate) {
          {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
              Text(
                "费用暂以美元显示",
                style = MochiTheme.textStyles.footnote,
                color = MochiSemantic.warning(scheme.isDark)
              )
              MochiStatusPill(
                label = "重试",
                tint = scheme.primary,
                dot = false,
                onClick = { vm.refreshRates() }
              )
            }
          }
        } else null,
        cardWrapped = false
      )
    }
    if (urgent != null) item(key = "ov-urgent-quota") {
      MochiListCard(Modifier.fillMaxWidth().animateItem()) {
        Column {
          MochiSectionCardHeader(
            title = "紧急额度提醒",
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp)
          )
          MochiQuotaCardRow(urgent, accounts, onClick = { openQuota(urgent) })
        }
      }
    }
    item(key = "ov-secondary") {
      val slots = overviewSecondaryPeriods(s.analyticsPeriod, s.stats?.periods)
      MochiMetricGrid(
        items = slots.map { slot ->
          val targetKind = secondaryKindFor(slot.label)
          MochiMetricTile(
            label = slot.label,
            value = slot.period?.let { formatTokensShort(it.totalTokens) } ?: "—",
            subtitle = slot.period?.costUsd?.let { money.format(it, compact = true) },
            onClick = targetKind?.let { kind -> { vm.setAnalyticsPeriod(kind) } }
          )
        },
        columns = slots.size.coerceAtLeast(2),
        cardWrapped = false,
        modifier = Modifier.animateItem()
      )
    }
  }

  fun LazyListScope.activityAndDevices() {
    if (history != null) {
      item(key = "ov-activity") { HistorySummary(history.summary, full = false, modifier = Modifier.animateItem()) }
      item(key = "ov-trend") {
        TrendPlot(
          reports = history.daily,
          title = "近 7 天",
          today = FleetCalendar.today(s.fleetTimeZone),
          actionLabel = "完整趋势",
          onAction = { open("drill/trends") },
          modifier = Modifier.animateItem()
        )
      }
    }
    if (sortedDevices.isNotEmpty()) {
      item(key = "ov-devices") {
        val online = fleetOnlineCount(sortedDevices)
        val badge = "$online/${sortedDevices.size} 在线"
        if (activeDevices.size >= 2) {
          MochiDeviceComparisonCard(
            devices = activeDevices,
            title = "设备概览",
            badge = badge,
            actionLabel = "全部设备",
            onAction = { open("drill/devices") },
            limit = 4,
            modifier = Modifier.animateItem()
          )
        } else {
          MochiListCard(Modifier.fillMaxWidth().animateItem()) {
            Column {
              MochiSectionCardHeader(
                title = "设备概览",
                badge = badge,
                actionLabel = "全部设备",
                onAction = { open("drill/devices") },
                modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 6.dp)
              )
              sortedDevices.take(3).forEachIndexed { idx, device ->
                if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 64.dp))
                MochiDeviceRow(
                  device = device,
                  onClick = device.deviceId?.takeIf { it.isNotBlank() }?.let { id ->
                    { open(routeFor("device", id)) }
                  }
                )
              }
            }
          }
        }
      }
    }
  }

  fun LazyListScope.supporting(wide: Boolean) {
    if (p != null) {
      val tools = p.tools(5)
      if (tools.isNotEmpty()) item(key = "ov-tools") {
        val maxTool = tools.maxOfOrNull { if (it.creditsOnly) 0L else it.tokens } ?: 0L
        MochiListCard(Modifier.fillMaxWidth().animateItem()) {
          Column {
            MochiSectionCardHeader(
              title = "主要来源",
              actionLabel = "全部工具",
              onAction = { open("drill/tools") },
              modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)
            )
            tools.forEachIndexed { idx, entry ->
              if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 48.dp))
              ToolRow(
                row = entry,
                fleet = true,
                open = open,
                totalTokens = p.totalTokens,
                maxTokens = maxTool,
                accentColor = mochiSeriesColor(idx, scheme)
              )
            }
            Spacer(Modifier.height(6.dp))
          }
        }
      }
      val models = topShareEntries(p.models, p.modelCosts, limit = 5)
      if (models.isNotEmpty()) item(key = "ov-models") {
        val maxModel = models.maxOfOrNull { it.tokens } ?: 0L
        MochiListCard(Modifier.fillMaxWidth().animateItem()) {
          Column {
            MochiSectionCardHeader(
              title = "热门模型",
              actionLabel = "全部模型",
              onAction = { open("drill/models") },
              modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)
            )
            models.forEachIndexed { idx, entry ->
              if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 36.dp))
              MochiShareRow(
                entry = entry,
                totalTokens = p.totalTokens,
                maxTokens = maxModel,
                brandClient = false,
                accentColor = mochiSeriesColor(idx, scheme),
                onClick = if (entry.key == "其他") null else ({ open(routeFor("model", entry.key, true)) })
              )
            }
            Spacer(Modifier.height(6.dp))
          }
        }
      }
    }
    if (others.isNotEmpty()) item(key = "ov-quotas") {
      MochiListCard(Modifier.fillMaxWidth().animateItem()) {
        Column {
          MochiSectionCardHeader(
            title = "账户额度",
            badge = "${accounts.size}",
            actionLabel = "全部额度",
            onAction = { open("drill/status") },
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp)
          )
          others.forEachIndexed { idx, provider ->
            if (idx > 0) MochiHorizontalDivider(Modifier.padding(start = 16.dp))
            MochiQuotaCardRow(provider, accounts, onClick = { openQuota(provider) })
          }
        }
      }
    }
    if (!wide) activityAndDevices()
  }

  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = canSplit()
    val main: @Composable () -> Unit = {
      MochiLazyLargeTitleScaffold(
        title = "总览",
        onRefresh = vm::refreshAndAwaitSummary,
        contentSpacing = 16.dp
      ) {
        headline()
        if (wide) activityAndDevices() else supporting(false)
      }
    }
    if (wide) {
      MochiListDetailScaffold(false, main, listWidth = 400.dp) {
        MochiLazyCompactTitleScaffold("用量明细", contentSpacing = 16.dp) { supporting(true) }
      }
    } else main()
  }
}
