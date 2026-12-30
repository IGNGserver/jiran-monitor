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
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import ui.feice.mochi.effect.glow.mochiPressIndication
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import com.igng.tokenmonitor.android.data.local.UserPreferences
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.overview.overviewSecondaryPeriods
import ui.feice.mochi.basic.Text
import ui.feice.mochi.effect.content.MochiCounterText
import ui.feice.mochi.icons.MochiLucideIcon
import ui.feice.mochi.picker.MochiDate
import ui.feice.mochi.picker.MochiDatePicker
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
private fun RangeEditor(s: HubUiState, apply: (LocalDate, LocalDate, Int, Int) -> Unit) {
  val today = FleetCalendar.today(s.fleetTimeZone)
  val initial = s.customRange
  var start by rememberSaveable { mutableStateOf(initial?.startDate?.let(LocalDate::parse) ?: today) }
  var end by rememberSaveable { mutableStateOf(initial?.endDate?.let(LocalDate::parse) ?: today) }
  var from by rememberSaveable { mutableIntStateOf(initial?.startHour ?: 0) }
  var to by rememberSaveable { mutableIntStateOf(initial?.endHour ?: 23) }
  var select by rememberSaveable { mutableIntStateOf(0) }
  val valid = start < end || start == end && from <= to
  MochiSheetHeader("自定义时段", actions = {
    MochiBarButton("应用", { apply(start, end, from, to) }, enabled = valid)
  })
  Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
    MochiSegmentedControl(select, { select = it }, persistentListOf("开始", "结束"))
    Text("$start $from 时至 $end $to 时")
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

@Composable
internal fun Readout(label: String, tokens: Long, cost: Double?) {
  var precise by rememberSaveable { mutableStateOf(false) }
  val money = rememberCostFormatter()
  Column(Modifier.fillMaxWidth().clickable(
    interactionSource = null, indication = mochiPressIndication(), role = Role.Button, onClickLabel = "切换精度"
  ) { precise = !precise }) {
    Text(label, color = MochiTheme.colorScheme.onSurfaceVariant, style = MochiTheme.textStyles.subhead)
    MochiCounterText(value = tokens, style = MochiTheme.textStyles.largeTitle.copy(fontFeatureSettings = "tnum"),
      format = { formatTokens(it, compact = !precise) })
    Text(cost?.let { money.format(it) } ?: "费用未知", style = MochiTheme.textStyles.body)
  }
}

internal fun HubUiState.periodLabel() = if (analyticsPeriod == AnalyticsPeriodKind.Custom)
  customRange?.label ?: "自定义" else periods[analyticsPeriod.ordinal]

internal fun LazyListScope.waiting(s: HubUiState, hub: HubViewModel) {
  item {
    val device = ScopePeriod.detailToLoad(s)
    val fetchingDevice = device != null && s.deviceDetailStatusId == device && s.deviceDetailLoading
    if (s.isLoading || s.customRangeLoading || fetchingDevice) {
      MochiSkeleton(true) { Spacer(Modifier.fillMaxWidth().height(116.dp)) }
    } else Failure(s.deviceDetailError?.takeIf { device != null && s.deviceDetailStatusId == device }
      ?: "当前时段暂无数据") {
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
internal fun ToolRow(row: ShareEntry, fleet: Boolean, open: (String) -> Unit) {
  val money = rememberCostFormatter()
  val icon = ClientIcons.drawable(row.key)
  val extras = listOfNotNull(
    if (row.estimated) "估算" else null,
    row.credits?.let(::formatCredits),
    row.costUsd?.let { money.format(it) }
  )
  val other = row.key == "其他"
  MochiListRow(
    if (other) row.key else ClientBranding.label(row.key),
    subtitle = extras.takeIf { it.isNotEmpty() }?.joinToString("，"),
    value = if (row.creditsOnly) null else formatTokensShort(row.tokens),
    leading = if (icon == 0) null else ({
      Image(painterResource(icon), null, Modifier.size(24.dp),
        colorFilter = if (ClientIcons.isMulticolor(row.key)) null else ColorFilter.tint(MochiTheme.colorScheme.onSurface))
    }),
    chevron = !other,
    onClick = if (other) null else ({ open(routeFor("client", row.key, fleet)) })
  )
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
internal fun Overview(s: HubUiState, vm: HubViewModel, prefs: UserPreferences, open: (String) -> Unit) {
  val p = ScopePeriod.resolve(s.copy(deviceFilter = null))
  val limits = rememberActiveLimits(s.stats?.limits)
  val urgent = findUrgentLimit(limits)?.first
  val accounts = limits?.providers.orEmpty()
  val others = sortLimitProvidersByUrgency(accounts).filter { it !== urgent }
    .take((prefs.homeLimitAccountCount - if (urgent == null) 0 else 1).coerceAtLeast(0))
  val history = s.fleetHistory()
  fun showQuota(p: LimitProviderDto) {
    val key = quotaIdentity(p)
    open(if (accounts.count { quotaIdentity(it) == key } == 1) routeFor("quota", key) else "status")
  }
  val money = rememberCostFormatter()
  fun LazyListScope.headline() {
    if (p == null) waiting(s.copy(deviceFilter = null), vm)
    else item { Readout("${s.periodLabel()}，全部设备", p.totalTokens, p.costUsd) }
    val missingRate = prefs.currency.code != "USD" && money.rate == null
    if (s.realtime != RealtimeStatus.Live || missingRate || urgent != null) item {
      MochiListSection(header = "需要关注") {
        if (s.realtime != RealtimeStatus.Live) {
          Link(if (s.realtime == RealtimeStatus.Reconnecting) "正在重新连接" else "连接已断开",
            subtitle = if (s.stats != null) "当前显示上次收到的数据" else null) { open("settings/connection") }
        }
        if (missingRate) MochiListRow("费用暂以美元显示", value = "重试", onClick = { vm.refreshRates() })
        if (urgent != null) QuotaSummary(urgent, accounts) { showQuota(urgent) }
      }
    }
    item {
      Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        overviewSecondaryPeriods(s.analyticsPeriod, s.stats?.periods).forEach { period ->
          Column(Modifier.weight(1f)) {
            Text(period.label, style = MochiTheme.textStyles.subhead, color = MochiTheme.colorScheme.onSurfaceVariant)
            Text(period.period?.let { formatTokensShort(it.totalTokens) } ?: "—", style = MochiTheme.textStyles.titleLarge)
          }
        }
      }
    }
  }
  fun LazyListScope.activitySummary() {
    if (history != null) {
      item { HistorySummary(history.summary) }
      item { TrendPlot(history.daily, title = "近 7 天", today = FleetCalendar.today(s.fleetTimeZone)) }
    }
  }
  fun LazyListScope.supporting(wide: Boolean) {
    if (p != null) {
      val tools = p.tools(5)
      val models = p.models.entries.sortedByDescending { it.value }.take(5)
      if (tools.isNotEmpty()) item {
        MochiListSection(header = "主要来源") {
          tools.forEach { ToolRow(it, true, open) }
          Link("全部工具") { open("analytics/tools") }
        }
      }
      if (models.isNotEmpty()) item {
        MochiListSection(header = "热门模型") {
          models.forEach { (name, count) ->
            Link(name, formatTokensShort(count), p.modelCosts[name]?.let { money.format(it) }) {
              open(routeFor("model", name, true))
            }
          }
          Link("查看模型") { open("analytics/models") }
        }
      }
    }
    if (others.isNotEmpty()) item {
      MochiListSection(header = "账户额度") { others.forEach { QuotaSummary(it, accounts) { showQuota(it) } } }
    }
    if (!wide) activitySummary()
    item {
      FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        MochiButton(onClick = { open("analytics/trends") }, style = MochiButtonStyle.Tonal) { Text("查看趋势") }
        MochiButton(onClick = { open("devices") }, style = MochiButtonStyle.Tonal) {
          Text("在线设备 ${fleetOnlineCount(s.devices)} / ${s.devices.size}")
        }
      }
    }
  }
  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = canSplit()
    val main: @Composable () -> Unit = {
      Page("总览", back = false, refresh = vm::refreshAndAwaitSummary, actions = { PeriodAction(s, vm) }) {
        headline()
        if (wide) activitySummary() else supporting(false)
      }
    }
    if (wide) {
      MochiListDetailScaffold(false, main, listWidth = 380.dp) {
        Page("用量明细", back = false) { supporting(true) }
      }
    } else main()
  }
}
