package com.igng.tokenmonitor.android.ui.devices

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import android.net.Uri
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.ClientBranding
import com.igng.tokenmonitor.android.ui.components.ClientMonogram
import com.igng.tokenmonitor.android.ui.components.CompactMetricCard
import com.igng.tokenmonitor.android.ui.components.DailyTrendChart
import com.igng.tokenmonitor.android.ui.components.DeviceComparisonChart
import com.igng.tokenmonitor.android.ui.components.DevicesSkeleton
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.RowGroup
import com.igng.tokenmonitor.android.ui.components.FormDialog
import com.igng.tokenmonitor.android.ui.components.IconAction
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.DataRow
import com.igng.tokenmonitor.android.ui.components.PageHeading
import com.igng.tokenmonitor.android.ui.components.Busy
import com.igng.tokenmonitor.android.ui.components.OptionGroup
import com.igng.tokenmonitor.android.ui.components.FormField
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.ListGroupPosition
import com.igng.tokenmonitor.android.ui.components.MetricHeroCard
import com.igng.tokenmonitor.android.ui.components.PlatformOsIcon
import com.igng.tokenmonitor.android.ui.components.SectionHeader
import com.igng.tokenmonitor.android.ui.components.ShareBarList
import com.igng.tokenmonitor.android.ui.components.ShareBarRow
import com.igng.tokenmonitor.android.ui.components.StatusDot
import com.igng.tokenmonitor.android.ui.components.TrendMetric
import com.igng.tokenmonitor.android.ui.components.agentRuntimeLabel
import com.igng.tokenmonitor.android.ui.components.clientStatusLabel
import com.igng.tokenmonitor.android.ui.components.deviceConnectionLabel
import com.igng.tokenmonitor.android.ui.components.deviceCountsAsOnline
import com.igng.tokenmonitor.android.ui.components.devicePlatformLabel
import com.igng.tokenmonitor.android.ui.components.fleetOnlineCount
import com.igng.tokenmonitor.android.ui.components.fleetSorted
import com.igng.tokenmonitor.android.ui.components.formatRelativeTime
import com.igng.tokenmonitor.android.ui.components.formatTokensShort
import com.igng.tokenmonitor.android.ui.components.keyedDevices
import com.igng.tokenmonitor.android.ui.components.listGroupPosition
import com.igng.tokenmonitor.android.ui.components.rememberCostFormatter
import com.igng.tokenmonitor.android.ui.components.rememberScrolledFlag
import com.igng.tokenmonitor.android.ui.components.topShareEntries
import com.igng.tokenmonitor.android.ui.components.wslStatusLabel
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.overview.deviceSecondaryPeriods
import com.igng.tokenmonitor.android.ui.theme.DevicesPage
import com.igng.tokenmonitor.android.ui.theme.LocalComponentStyle
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageScaffold
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageSubtitle
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.couiScroll
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiContentPadding
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiListOverscroll

private val periodOptions = listOf("今日", "本月", "全部")

@Composable
fun DevicesScreen(
  devices: List<DeviceDto>,
  navController: NavHostController,
  isLoading: Boolean = false,
  selectedDevice: String? = null
) {
  val haptics = rememberAppHaptics()
  val sorted = fleetSorted(devices)
  // Use the single online predicate everywhere so chart, dot and header count always agree.
  val activeDevices = sorted.filter { deviceCountsAsOnline(it.stale, it.clientStatus) }
  val openDevice: (String) -> Unit = { id ->
    if (id.isNotBlank()) {
      haptics.perform(HapticEvent.Tap)
      navController.navigate("device/${Uri.encode(id.trim())}") { launchSingleTop = true }
    }
  }
  val render = LocalComponentStyle.current.presentation.devices
  if (render != null) {
    render(DevicesPage(sorted, activeDevices, isLoading, selectedDevice, openDevice))
    return
  }
  val listState = rememberLazyListState()
  val keyed = remember(sorted) { keyedDevices(sorted) }
  val onlineCount = fleetOnlineCount(devices)

  val coui = LocalCouiColors.current
  val subtitle = if (devices.isEmpty()) "暂无上报设备" else "$onlineCount 在线 · ${devices.size} 台合计"

  val renderBody: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    when {
      isLoading && devices.isEmpty() -> {
        if (innerPadding != null) {
          Column(Modifier.fillMaxSize().couiScroll(rememberScrollState()).padding(innerPadding)) {
            CouiPageSubtitle(subtitle)
            DevicesSkeleton()
          }
        } else {
          DevicesSkeleton()
        }
      }
      sorted.isEmpty() -> {
        if (innerPadding != null) {
          Column(Modifier.fillMaxSize().padding(innerPadding)) {
            CouiPageSubtitle(subtitle)
            Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
              EmptyState(
                title = "无设备",
                text = "还没有设备上报到 Hub。",
                icon = Symbols.PhoneLaptop
              )
            }
          }
        } else {
          EmptyState(
            title = "无设备",
            text = "还没有设备上报到 Hub。",
            icon = Symbols.PhoneLaptop
          )
        }
      }
      else -> {
        val listPadding = if (innerPadding != null) {
          rememberCouiContentPadding(innerPadding, start = Space.l, end = Space.l, top = 2.dp, bottom = Space.xxxl)
        } else {
          PaddingValues(
            start = Space.l,
            end = Space.l,
            top = Space.xs,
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
            item(key = "devices-subtitle") {
              CouiPageSubtitle(subtitle, horizontalPadding = 8.dp)
            }
          }
          if (activeDevices.size >= 2) {
            item(key = "devices-comparison") {
              AppCard(modifier = Modifier.padding(bottom = Space.m)) {
                SectionHeader(
                  title = "今日对比",
                  subtitle = "按设备 Token 用量"
                )
                Spacer(Modifier.height(Space.m))
                DeviceComparisonChart(devices = activeDevices, limit = 10, showCost = true)
              }
            }
          }

          itemsIndexed(
            items = keyed,
            key = { _, item -> item.key }
          ) { index, item ->
            val device = item.device
            val deviceId = device.deviceId?.trim().orEmpty()
            DeviceRow(
              selected = selectedDevice == deviceId,
              device = device,
              dividerAbove = index > 0,
              groupPosition = listGroupPosition(index, keyed.size),
              onClick = deviceId.takeIf { it.isNotBlank() }?.let { id -> { openDevice(id) } }
            )
          }
        }
      }
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = "设备",
      scrollState = listState,
      isTopLevel = true
    ) { innerPadding ->
      renderBody(innerPadding)
    }
  } else {
    Column(Modifier.fillMaxSize()) {
      PageHeading(
        title = "设备",
        subtitle = subtitle
      )
      renderBody(null)
    }
  }
}

@Composable
private fun DeviceRow(
  selected: Boolean,
  device: DeviceDto,
  dividerAbove: Boolean,
  groupPosition: ListGroupPosition,
  onClick: (() -> Unit)?
) {
  val costFormatter = rememberCostFormatter()
  val isOnline = deviceCountsAsOnline(device.stale, device.clientStatus)
  DataRow(
    selected = selected,
    primary = device.hostname ?: device.deviceId.orEmpty(),
    secondary = buildString {
      append(devicePlatformLabel(device.platform, device.osName, device.osVersion))
      append(" · ")
      append(deviceConnectionLabel(device.stale, device.clientStatus))
      agentRuntimeLabel(device.agentRuntime).takeIf { it.isNotBlank() }?.let {
        append(" · ")
        append(it)
      }
    },
    tertiary = "上次上报 ${formatRelativeTime(device.receivedAt)}",
    leading = {
      Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.xs)
      ) {
        StatusDot(active = isOnline, size = 8.dp)
        PlatformOsIcon(platform = device.platform ?: device.osName, size = 16.dp)
      }
    },
    trailingPrimary = formatTokensShort(device.periods.today.totalTokens),
    trailingSecondary = costFormatter.format(device.periods.today.costUsd, compact = true),
    disclosure = onClick != null,
    dividerAbove = dividerAbove,
    groupPosition = groupPosition,
    onClick = onClick
  )
}

@Composable
fun DeviceDetailScreen(
  device: DeviceDto?,
  onBack: () -> Unit,
  onHome: (() -> Unit)? = null,
  hubState: HubUiState? = null,
  canManage: Boolean = false,
  onRenameDevice: (String, String) -> Unit = { _, _ -> },
  onDeleteDevice: (String) -> Unit = {},
  detail: DeviceDto? = null,
  detailLoading: Boolean = false,
  detailError: String? = null,
  detailSupported: Boolean = false,
  onRetryDetail: () -> Unit = {}
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  var periodIndex by rememberSaveable { mutableIntStateOf(0) }
  var trendMetricIndex by rememberSaveable { mutableIntStateOf(0) }
  var diagnosticsExpanded by rememberSaveable { mutableStateOf(false) }
  var showManageDialog by rememberSaveable { mutableStateOf(false) }
  val expandedClientsSaver = remember {
    listSaver<Set<String>, String>(save = { it.toList() }, restore = { it.toSet() })
  }
  var expandedClients by rememberSaveable(stateSaver = expandedClientsSaver) {
    mutableStateOf(emptySet())
  }
  val safePeriodIndex = periodIndex.coerceIn(periodOptions.indices)
  val scrollState = rememberScrollState()
  val scrolled = rememberScrolledFlag(scrollState)
  val resolved = detail ?: device
  val shown = resolved
  val canRename = canManage && hubState?.authorization?.capabilities?.deviceRename != false
  val canDelete = canManage && hubState?.authorization?.capabilities?.deviceDelete != false
  val hasAdminActions = shown != null && (canRename || canDelete)

  val coui = LocalCouiColors.current
  val platformSubtitle = resolved?.let {
    devicePlatformLabel(it.platform, it.osName, it.osVersion)
  }

  val renderDetailBody: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    if (shown == null) {
      if (detailLoading) {
        Row(
          (if (innerPadding != null) Modifier.padding(innerPadding) else Modifier).padding(Space.l),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(Space.s)
        ) {
          Busy(size = 16.dp, strokeWidth = 2.dp)
          Text("正在获取本设备明细…", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
        }
      } else if (detailError != null) {
        Column((if (innerPadding != null) Modifier.padding(innerPadding) else Modifier).padding(Space.l)) {
          Text(detailError, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
          Spacer(Modifier.height(Space.s))
          ActionButton(label = "重试", onClick = onRetryDetail, variant = ActionStyle.Outline)
        }
      } else {
        Box(
          if (innerPadding != null) Modifier.fillMaxSize().padding(innerPadding) else Modifier.fillMaxSize(),
          contentAlignment = Alignment.Center
        ) {
          EmptyState(text = "设备已从当前 Hub 快照中移除。")
        }
      }
    } else {
      val selectedPeriod: PeriodDto = when (safePeriodIndex) {
        1 -> shown.periods.month
        2 -> shown.periods.allTime
        else -> shown.periods.today
      }
      val periodLabel = periodOptions[safePeriodIndex]
      val secondarySlots = deviceSecondaryPeriods(safePeriodIndex, shown.periods)
      val isOnline = deviceCountsAsOnline(shown.stale, shown.clientStatus)

      Column(
        if (innerPadding != null) {
          Modifier
            .fillMaxSize()
            .couiScroll(scrollState)
            .padding(innerPadding)
            .padding(start = Space.l, end = Space.l, top = 2.dp, bottom = Space.xxxl)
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
        if (innerPadding != null && !platformSubtitle.isNullOrBlank()) {
          CouiPageSubtitle(platformSubtitle, horizontalPadding = 8.dp)
        }
      // 1. Identity block
      Row(verticalAlignment = Alignment.CenterVertically) {
        StatusDot(active = isOnline, size = 10.dp)
        Spacer(Modifier.width(Space.m))
        Column {
          Text(
            shown.hostname ?: shown.deviceId.orEmpty(),
            style = MaterialTheme.typography.headlineSmallEmphasized,
            color = colors.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
          Text(
            buildString {
              append(devicePlatformLabel(shown.platform, shown.osName, shown.osVersion))
              append(" · ")
              append(deviceConnectionLabel(shown.stale, shown.clientStatus))
              agentRuntimeLabel(shown.agentRuntime).takeIf { it.isNotBlank() }?.let {
                append(" · ")
                append(it)
              }
            },
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant
          )
          Text(
            "上次上报 ${formatRelativeTime(shown.receivedAt)}",
            style = MaterialTheme.typography.labelSmall,
            color = colors.onSurfaceVariant
          )
        }
      }

      // 2. Period switcher + Hero metric (primary content above the fold)
      OptionGroup(
        options = periodOptions,
        selectedIndex = safePeriodIndex,
        onSelect = {
          haptics.perform(HapticEvent.Selection)
          periodIndex = it
        }
      )

      MetricHeroCard(title = "${periodLabel}用量", period = selectedPeriod)

      if (detail == null && detailLoading) {
        Row(
          Modifier.fillMaxWidth(),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(Space.s)
        ) {
          Busy(size = 16.dp, strokeWidth = 2.dp)
          Text("正在获取本设备明细…", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
        }
      } else if (detail == null && detailError != null) {
        AppCard {
          Text(detailError, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
          Spacer(Modifier.height(Space.s))
          ActionButton(label = "重试", onClick = onRetryDetail, variant = ActionStyle.Outline)
        }
      } else if (detail == null && detailSupported) {
        ActionButton(
          label = "加载本设备明细",
          onClick = onRetryDetail,
          variant = ActionStyle.Outline
        )
      }

      // 3. Deduplicated reference periods
      Row(horizontalArrangement = Arrangement.spacedBy(Space.s)) {
        secondarySlots.forEach { slot ->
          CompactMetricCard(
            title = slot.label,
            period = slot.period,
            modifier = Modifier.weight(1f)
          )
        }
      }

      // 4. Client breakdown with real expand/collapse and proportional bars
      val clients = topShareEntries(
        selectedPeriod.clients,
        selectedPeriod.clientCosts,
        selectedPeriod.clientEstimated,
        selectedPeriod.clientCredits,
        selectedPeriod.clientMeasurements,
        limit = 8
      )
      if (clients.isNotEmpty()) {
        val totalClientTokens = clients.sumOf { it.tokens }.coerceAtLeast(1L)
        AppCard {
          SectionHeader(title = "${periodLabel}客户端", subtitle = "点击客户端展开模型明细")
          Spacer(Modifier.height(Space.m))
          Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
            clients.forEach { entry ->
              val nested = if (entry.key != "其他") {
                selectedPeriod.clientModels[entry.key].orEmpty()
              } else emptyMap()
              val nestedCosts = if (entry.key != "其他") {
                selectedPeriod.clientModelCosts[entry.key].orEmpty()
              } else emptyMap()
              val modelEntries = topShareEntries(nested, nestedCosts, limit = 6)
              val expandable = modelEntries.isNotEmpty()
              val isExpanded = entry.key in expandedClients
              val chevronRotation by animateFloatAsState(
                targetValue = if (isExpanded) 180f else 0f,
                animationSpec = contentMotion(),
                label = "clientExpand"
              )
              Column(Modifier.fillMaxWidth()) {
                ShareBarRow(
                  name = ClientBranding.label(entry.key),
                  tokens = entry.tokens,
                  costUsd = entry.costUsd,
                  credits = entry.credits,
                  fraction = (entry.tokens.toFloat() / totalClientTokens.toFloat()).coerceIn(0f, 1f),
                  color = ClientBranding.color(entry.key),
                  leading = { ClientMonogram(entry.key, size = 22.dp) },
                  trailingAccessory = if (expandable) {
                    {
                      Icon(
                        painter = painterResource(Symbols.ChevronDown),
                        contentDescription = if (isExpanded) "收起模型" else "展开模型",
                        tint = colors.onSurfaceVariant,
                        modifier = Modifier
                          .size(16.dp)
                          .rotate(chevronRotation)
                      )
                    }
                  } else null,
                  onClick = if (expandable) {
                    {
                      haptics.perform(HapticEvent.Selection)
                      expandedClients = if (isExpanded) {
                        expandedClients - entry.key
                      } else {
                        expandedClients + entry.key
                      }
                    }
                  } else null
                )
                AnimatedVisibility(
                  visible = expandable && isExpanded,
                  enter = expandVertically(spatialMotion()) +
                    fadeIn(contentMotion()),
                  exit = shrinkVertically(spatialMotion()) +
                    fadeOut(contentMotion())
                ) {
                  Column(
                    Modifier
                      .fillMaxWidth()
                      .padding(top = Space.xs)
                      .clip(GroupShapes.controlCorner)
                      .background(colors.surfaceContainerHighest)
                      .padding(Space.m)
                  ) {
                    Text(
                      "${ClientBranding.label(entry.key)} · ${modelEntries.size} 个模型",
                      style = MaterialTheme.typography.labelSmall,
                      fontWeight = FontWeight.SemiBold,
                      color = colors.onSurfaceVariant
                    )
                    Spacer(Modifier.height(Space.s))
                    ShareBarList(modelEntries, brandClients = false)
                  }
                }
              }
            }
          }
        }
      }

      // 5. Device models summary
      val models = topShareEntries(
        selectedPeriod.models,
        selectedPeriod.modelCosts,
        limit = 6
      )
      if (models.isNotEmpty()) {
        AppCard {
          SectionHeader(title = "${periodLabel}模型", subtitle = "本设备汇总")
          Spacer(Modifier.height(Space.m))
          ShareBarList(models, brandClients = false)
        }
      }

      // 6. Device own trend
      hubState?.let { snapshot ->
        val own = snapshot.deviceHistories[shown.deviceId]
        if (own != null && own.daily.isNotEmpty()) {
          AppCard {
            SectionHeader(
              title = "本机历史",
              subtitle = "近 ${own.daily.takeLast(30).size} 天，按本机上报聚合"
            )
            Spacer(Modifier.height(Space.s))
            OptionGroup(
              options = listOf("Token", "费用"),
              selectedIndex = trendMetricIndex,
              onSelect = {
                haptics.perform(HapticEvent.Selection)
                trendMetricIndex = it
              }
            )
            Spacer(Modifier.height(Space.m))
            DailyTrendChart(
              days = own.daily.takeLast(30),
              metric = if (trendMetricIndex == 1) TrendMetric.Cost else TrendMetric.Tokens
            )
          }
        }
      }

      // 7. Diagnostics (tool status & WSL) collapsed by default so usage wins the screen
      val hasClientStatus = shown.clientStatus.isNotEmpty()
      val wslState = shown.wslStatus?.state?.takeIf { it.isNotBlank() }
      if (hasClientStatus || wslState != null) {
        val activeToolCount = shown.clientStatus.values.count { it.equals("active", ignoreCase = true) }
        val diagSummary = buildList {
          if (hasClientStatus) add("$activeToolCount/${shown.clientStatus.size} 工具活跃")
          if (wslState != null) add("WSL ${wslStatusLabel(wslState)}")
        }.joinToString(" · ")
        val diagRotation by animateFloatAsState(
          targetValue = if (diagnosticsExpanded) 180f else 0f,
          animationSpec = contentMotion(),
          label = "diagExpand"
        )
        RowGroup {
          DataRow(
            primary = "采集诊断",
            secondary = diagSummary,
            trailing = {
              Icon(
                painter = painterResource(Symbols.ChevronDown),
                contentDescription = if (diagnosticsExpanded) "收起采集诊断" else "展开采集诊断",
                tint = colors.onSurfaceVariant,
                modifier = Modifier
                  .size(20.dp)
                  .rotate(diagRotation)
              )
            },
            onClick = {
              haptics.perform(HapticEvent.Selection)
              diagnosticsExpanded = !diagnosticsExpanded
            }
          )
          AnimatedVisibility(
            visible = diagnosticsExpanded,
            enter = expandVertically(spatialMotion()) +
              fadeIn(contentMotion()),
            exit = shrinkVertically(spatialMotion()) +
              fadeOut(contentMotion())
          ) {
            Column(
              Modifier
                .fillMaxWidth()
                .background(colors.surfaceContainerHighest)
                .padding(Space.l),
              verticalArrangement = Arrangement.spacedBy(Space.s)
            ) {
              if (hasClientStatus) {
                Text(
                  "工具采集状态",
                  style = MaterialTheme.typography.bodySmall,
                  fontWeight = FontWeight.SemiBold,
                  color = colors.onSurfaceVariant
                )
                shown.clientStatus.entries
                  .sortedBy { it.key }
                  .forEach { (client, state) ->
                    Row(
                      Modifier
                        .fillMaxWidth()
                        .semantics {
                          contentDescription =
                            "${ClientBranding.label(client)} ${clientStatusLabel(state)}"
                        }
                        .padding(vertical = Space.xxs),
                      horizontalArrangement = Arrangement.SpaceBetween,
                      verticalAlignment = Alignment.CenterVertically
                    ) {
                      Text(
                        ClientBranding.label(client),
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.onSurface
                      )
                      Text(
                        clientStatusLabel(state),
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.onSurfaceVariant
                      )
                    }
                  }
              }
              if (wslState != null) {
                if (hasClientStatus) Spacer(Modifier.height(Space.xs))
                Text(
                  "WSL：${wslStatusLabel(wslState)}",
                  style = MaterialTheme.typography.bodySmall,
                  fontWeight = FontWeight.SemiBold,
                  color = colors.onSurfaceVariant
                )
                val detected = shown.wslStatus?.detected.orEmpty()
                val withData = shown.wslStatus?.withData.orEmpty()
                if (detected.isNotEmpty()) {
                  Text(
                    "已检测：" + detected.joinToString { ClientBranding.label(it) },
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.onSurfaceVariant
                  )
                }
                if (withData.isNotEmpty()) {
                  Text(
                    "有数据：" + withData.joinToString { ClientBranding.label(it) },
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.onSurfaceVariant
                  )
                }
              }
            }
          }
        }
      }

      // 8. Compact entry to device management dialog (rename / remove)
      if (hasAdminActions) {
        RowGroup {
          DataRow(
            primary = "管理此设备",
            secondary = "重命名或从 Hub 移除历史与快照",
            disclosure = true,
            onClick = {
              haptics.perform(HapticEvent.Tap)
              showManageDialog = true
            }
          )
        }
      }
      }
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = resolved?.hostname ?: "设备详情",
      scrollState = scrollState,
      onBack = {
        haptics.perform(HapticEvent.Tap)
        onBack()
      },
      onHome = onHome,
      actions = {
        if (hasAdminActions) {
          IconAction(
            icon = Symbols.Settings,
            contentDescription = "管理设备",
            onClick = {
              haptics.perform(HapticEvent.Tap)
              showManageDialog = true
            },
            tint = colors.onSurface
          )
        }
      },
      content = renderDetailBody
    )
  } else {
    Column(Modifier.fillMaxSize()) {
      DetailBar(
        title = resolved?.hostname ?: "设备详情",
        onBack = {
          haptics.perform(HapticEvent.Tap)
          onBack()
        },
        onHome = onHome,
        scrolled = scrolled,
        subtitle = platformSubtitle,
        actions = {
          if (hasAdminActions) {
            IconAction(
              icon = Symbols.Settings,
              contentDescription = "管理设备",
              onClick = {
                haptics.perform(HapticEvent.Tap)
                showManageDialog = true
              },
              tint = colors.onSurface
            )
          }
        }
      )
      renderDetailBody(null)
    }
  }

  if (showManageDialog && shown != null) {
    DeviceManageDialog(
      device = shown,
      canRename = canRename,
      canDelete = canDelete,
      onDismiss = { showManageDialog = false },
      onRename = { name ->
        showManageDialog = false
        shown.deviceId?.let { onRenameDevice(it, name) }
      },
      onDelete = {
        showManageDialog = false
        shown.deviceId?.let { onDeleteDevice(it) }
      }
    )
  }
}

@Composable
private fun DeviceManageDialog(
  device: DeviceDto,
  canRename: Boolean,
  canDelete: Boolean,
  onDismiss: () -> Unit,
  onRename: (String) -> Unit,
  onDelete: () -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  var hostname by rememberSaveable(device.deviceId) { mutableStateOf(device.hostname.orEmpty()) }
  var confirmingDelete by rememberSaveable(device.deviceId) { mutableStateOf(false) }

  FormDialog(
    onDismissRequest = onDismiss,
    title = "管理设备",
    subtitle = "重命名只影响展示；移除设备会一并清除它的历史与当前快照。",
    confirmText = if (canRename) "保存名称" else null,
    onConfirm = if (canRename && hostname.isNotBlank()) {
      {
        haptics.perform(HapticEvent.Confirm)
        onRename(hostname.trim())
      }
    } else null,
    dismissText = "取消"
  ) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
      if (canRename) {
        FormField(
          value = hostname,
          onValueChange = { hostname = it },
          label = "显示名称",
          supportingText = "只影响展示，不影响设备 ID。",
          clearable = true
        )
      }
      if (canDelete) {
        ActionButton(
          label = if (confirmingDelete) "确认删除「${device.hostname ?: device.deviceId.orEmpty()}」" else "从 Hub 删除此设备",
          onClick = {
            if (confirmingDelete) {
              haptics.perform(HapticEvent.Error)
              onDelete()
            } else {
              haptics.perform(HapticEvent.Selection)
              confirmingDelete = true
            }
          },
          variant = if (confirmingDelete) ActionStyle.Filled else ActionStyle.Outline,
          filledWidth = true
        )
        if (confirmingDelete) {
          Text(
            "删除不可撤销：这台设备的历史记录会一并移除，需要它重新上报才会回来。",
            style = MaterialTheme.typography.labelSmall,
            color = colors.error
          )
        }
      }
    }
  }
}
