package com.igng.tokenmonitor.android.ui.mochi

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.*
import com.igng.tokenmonitor.android.ui.fingerprints.*
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.basic.*
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.theme.MochiTheme

@Composable
internal fun Fingerprints(s: HubUiState, vm: HubViewModel) {
  val f = s.fingerprints
  val supported = fingerprintCapabilitySupported(s.authorization)
  DisposableEffect(vm, supported) {
    vm.setFingerprintFeatureVisible(supported)
    onDispose {
      vm.setFingerprintFeatureVisible(false)
      vm.clearFingerprintSecretState()
    }
  }
  if (!supported) {
    Page("模型指纹") { item { MochiEmptyState("当前连接无法管理模型指纹") } }
    return
  }
  var tab by rememberSaveable { mutableIntStateOf(0) }
  val scheduleSheet = rememberSaveableMochiSheetState(listOf(MochiSheetDetent.Medium, MochiSheetDetent.Large))
  LaunchedEffect(f.scheduleDialog != null) {
    if (f.scheduleDialog != null) scheduleSheet.show() else scheduleSheet.hide()
  }

  f.editor?.let { Editor(it, f, vm); return }
  f.selectedRunId?.let { RunDetail(it, f, vm); return }

  MochiLazyCompactTitleScaffold(
    "模型指纹",
    navigationIcon = { MochiBackButton() },
    actions = {
      MochiBarButton("刷新", { vm.setFingerprintFeatureVisible(true) }, navId = "refresh")
      if (tab == 0) MochiBarButton("添加", { vm.openFingerprintEditor() }, enabled = f.options != null, navId = "add")
    },
    contentSpacing = 16.dp
  ) {
    item { MochiSegmentedControl(tab, { tab = it }, persistentListOf("配置", "历史", "提醒")) }
    f.error?.let { item { Failure(it) { vm.setFingerprintFeatureVisible(true) } } }
    f.message?.let { item { MochiListRow(it, onClick = vm::dismissFingerprintMessage) } }
    if (f.statusStale || f.stale) item {
      MochiStatusPill("数据可能已过期，请刷新", MochiSemantic.warning(MochiTheme.colorScheme.isDark))
    }
    when (tab) {
      0 -> {
        f.options?.limits?.let { limits ->
          item {
            var expanded by rememberSaveable { mutableStateOf(false) }
            MochiListSection {
              MochiListDisclosure(
                "运行限额",
                expanded,
                { expanded = it },
                subtitle = f.status?.blockedReason?.let(::fingerprintExecutionBlockedReasonLabel),
                value = "滚动 ${limits.windowHours} 小时"
              ) {
                MochiListRow("Hub 总请求", value = "${limits.requestsPerHub} 次")
                MochiListRow("Hub 总输出", value = "${limits.outputUnitsPerHub} 单位")
                MochiListRow("每个来源", value = "${limits.requestsPerOrigin} 次")
                MochiListRow("每条线路", value = "${limits.requestsPerRoute} 次")
                MochiListRow("定时配置上限", value = limits.maxEnabledSchedules.toString())
              }
            }
          }
        }
        if (f.profiles.isEmpty()) item {
          if (f.profilesLoading) MochiActivityIndicator() else MochiEmptyState("暂无配置")
        }
        mochiListSection("profiles", header = if (f.executionReady) "Hub 已就绪" else "暂时无法执行检查") {
          rows(f.profiles, key = { it.id }) { p ->
            Profile(p, f, vm) {
              vm.setFingerprintRunFilter(FingerprintRunFilter(profileId = p.id))
              tab = 1
            }
          }
        }
      }
      1 -> history(f, vm)
      2 -> alerts(f, vm)
    }
  }

  MochiSheet(scheduleSheet, MochiSheetPresentation.Adaptive, onDismiss = {
    if (f.scheduleDialog?.busy != true) vm.closeFingerprintScheduleDialog()
  }) {
    f.scheduleDialog?.let { Schedule(it, f, vm) }
  }

  f.runConfirmation?.let { c ->
    val p = f.profile(c.profileId)
    val ready = p != null && f.executionReady && p.configRevision == c.baseRevision &&
      p.planVersion == c.acceptedPlanVersion && p.credentialConfigured && p.activeRunId == null
    MochiDialog(
      true,
      vm::dismissFingerprintRunConfirmation,
      "立即检查？",
      persistentListOf(
        MochiDialogAction("取消", MochiDialogActionRole.Cancel, enabled = !c.busy, onClick = vm::dismissFingerprintRunConfirmation),
        MochiDialogAction("确认执行", MochiDialogActionRole.Primary, enabled = ready && !c.busy, onClick = vm::confirmFingerprintRun)
      ),
      message = listOfNotNull(
        p?.name, p?.baseUrl, p?.requestedModel, c.planSummary(),
        "配置版本 ${c.baseRevision}，计划版本 ${c.acceptedPlanVersion.take(16)}",
        "操作 ID ${c.operationId}", "仅授权本次检查。已发出的请求即使取消也可能计费。",
        c.error, if (!ready) "配置已变化或当前无法执行，请刷新" else null
      ).joinToString("\n")
    )
  }
}

@Composable
private fun Profile(p: FingerprintProfileDto, f: FingerprintUiState, vm: HubViewModel, history: () -> Unit) {
  val scheme = MochiTheme.colorScheme
  var expanded by rememberSaveable { mutableStateOf(false) }
  var destructive by remember(p.configRevision) { mutableStateOf<String?>(null) }
  val idle = p.id !in f.mutatingProfileIds && !f.busy
  MochiListDisclosure(
    p.name,
    expanded,
    { expanded = it },
    subtitle = p.requestedModel,
    value = if (p.credentialConfigured) fingerprintReportedLabel(p) else "缺少密钥",
    leadingStyle = MochiListLeadingStyle.Tile,
    leading = {
      MochiTileIcon(
        "shield-check",
        if (p.credentialConfigured) MochiSemantic.violet(scheme.isDark) else scheme.onSurfaceVariant
      )
    }
  ) {
    MochiListRow(p.baseUrl, subtitle = fingerprintProtocolLabel(p.protocol))
    MochiListRow(
      "立即检查",
      enabled = idle && p.activeRunId == null && p.credentialConfigured && f.executionReady,
      subtitle = fingerprintPlanText(f.options, p.recipe),
      onClick = { vm.openFingerprintRunConfirmation(p.id) }
    )
    p.activeRunId?.let { Link("正在运行") { vm.loadFingerprintRun(it) } }
    Link(
      "定时检查",
      if (p.schedule.enabled) fingerprintIntervalLabel(p.schedule.intervalMinutes) else "未开启",
      p.schedule.pauseReason?.let(::fingerprintOutcomeLabel) ?: p.schedule.nextSlotAt?.let(::fingerprintNextSlotText)
    ) { vm.openFingerprintScheduleDialog(p.id) }
    Link("查看历史", onClick = history)
    Link("编辑配置") { vm.openFingerprintEditor(p.id) }
    if (p.credentialConfigured) MochiListRow("清除密钥", destructive = true, enabled = idle, onClick = { destructive = "清除密钥" })
    MochiListRow("删除配置", destructive = true, enabled = idle, onClick = { destructive = "删除配置" })
  }
  destructive?.let { action ->
    Confirm("$action？", p.name, action, { destructive = null }) {
      if (action == "删除配置") vm.deleteFingerprintProfile(p.id, p.configRevision)
      else vm.clearFingerprintCredential(p.id, p.configRevision)
    }
  }
}

private fun LazyListScope.history(f: FingerprintUiState, vm: HubViewModel) {
  val p = f.profile(f.runFilter.profileId)
  item {
    MochiListPickerRow(
      "配置",
      (listOf("全部") + f.profiles.map { it.name }).toImmutableList(),
      f.profiles.indexOfFirst { it.id == p?.id } + 1,
      { vm.setFingerprintRunFilter(FingerprintRunFilter(profileId = f.profiles.getOrNull(it - 1)?.id)) }
    )
  }
  if (p?.recipe?.id == "comparison_v1") item {
    val candidates = fingerprintEligibleReferenceRuns(f.runs, p)
    var selected by remember(p.id, p.configRevision) { mutableStateOf(emptyList<String>()) }
    var expanded by rememberSaveable { mutableStateOf(false) }
    val idle = !f.busy && p.id !in f.mutatingProfileIds
    MochiListDisclosure("参考样本", expanded, { expanded = it }, subtitle = "选择两次符合条件的手动检查") {
      candidates.forEach { r ->
        SwitchSetting(r.finishedAt ?: r.id, r.id in selected) {
          selected = if (it) selected.takeLast(1) + r.id else selected - r.id
        }
      }
      MochiListRow(
        "设为参考",
        enabled = idle && fingerprintReferenceSelectionReady(selected, candidates),
        onClick = { vm.pinFingerprintReference(p.id, p.configRevision, selected) }
      )
      if (p.referenceId != null) MochiListRow(
        "取消参考",
        enabled = idle,
        onClick = { vm.pinFingerprintReference(p.id, p.configRevision, emptyList()) }
      )
    }
  }
  if (f.runs.isEmpty()) item {
    if (f.runsLoading) MochiActivityIndicator() else MochiEmptyState("暂无运行记录")
  }
  mochiListSection("runs", header = "检查记录") {
    rows(f.runs, key = { it.id }) { r ->
      Link(
        f.profile(r.profileId)?.name ?: r.requestedModel,
        fingerprintRunStateLabel(r.state),
        listOfNotNull(r.queuedAt, fingerprintIdentityLabel(r.identity), fingerprintBehaviorLabel(r.behavior))
          .joinToString(" · ")
      ) { vm.loadFingerprintRun(r.id) }
    }
  }
  if (f.runsNextCursor != null) item {
    MochiListRow("加载更多", enabled = !f.runsLoading, onClick = { vm.loadFingerprintRuns(append = true) })
  }
}

private fun LazyListScope.alerts(f: FingerprintUiState, vm: HubViewModel) {
  item {
    MochiChipGroup(contentPadding = PaddingValues(0.dp), bleed = 16.dp) {
      FingerprintAlertTab.entries.forEach { tab ->
        key(tab) {
          MochiChip(
            label = tab.label,
            selected = f.alertQuery.tab == tab,
            onClick = { vm.setFingerprintAlertQuery(FingerprintAlertQuery(tab)) }
          )
        }
      }
    }
  }
  if (f.alerts.isEmpty()) item {
    if (f.alertsLoading) MochiActivityIndicator() else MochiEmptyState("暂无提醒")
  }
  mochiListSection("alerts", header = "事件") {
    rows(f.alerts, key = { it.id }) { a ->
      val scheme = MochiTheme.colorScheme
      var expanded by rememberSaveable { mutableStateOf(false) }
      MochiListDisclosure(
        a.profileName ?: fingerprintAlertFamilyLabel(a.family),
        expanded,
        { expanded = it },
        subtitle = fingerprintAlertCauseLabel(a.cause),
        value = fingerprintSeverityLabel(a.severity),
        leadingStyle = MochiListLeadingStyle.Tile,
        leading = {
          MochiTileIcon(
            "triangle-alert",
            if (a.state == "open") scheme.error else scheme.onSurfaceVariant
          )
        }
      ) {
        MochiListRow(fingerprintAlertSummaryText(a), subtitle = a.lastSeen)
        MochiListRow(fingerprintSuggestedActionLabel(a.suggestedAction))
        a.lastRunId?.let { Link("查看检查结果") { vm.loadFingerprintRun(it) } }
        if (a.state == "open") MochiListRow(
          "确认已读",
          enabled = a.id !in f.mutatingAlertIds,
          onClick = { vm.ackFingerprintAlert(a.id, a.revision) }
        )
      }
    }
  }
  if (f.alertsNextCursor != null) item {
    MochiListRow("加载更多", enabled = !f.alertsLoading, onClick = { vm.loadFingerprintAlerts(append = true) })
  }
}

@Composable
private fun RunDetail(id: String, f: FingerprintUiState, vm: HubViewModel) {
  fun close() = vm.selectFingerprintRun(null)
  BackHandler { close() }
  MochiLazyCompactTitleScaffold(
    "检查详情",
    navigationIcon = { MochiBackButton(onClick = ::close) },
    actions = { MochiBarButton("刷新", { vm.loadFingerprintRun(id) }, navId = "refresh") },
    contentSpacing = 16.dp
  ) {
    f.error?.let { item { Failure(it) { vm.loadFingerprintRun(id) } } }
    val r = f.selectedRun()
    if (r != null && r.id == id) {
      item {
        MochiMetricGrid(
          items = listOf(
            MochiMetricTile("状态", fingerprintRunStateLabel(r.state)),
            MochiMetricTile("发送/有效/计划", "${r.sent} / ${r.valid} / ${r.planned}"),
            MochiMetricTile("身份", fingerprintIdentityLabel(r.identity)),
            MochiMetricTile("行为", fingerprintBehaviorLabel(r.behavior))
          ),
          columns = 2,
          header = r.requestedModel,
          subtitle = fingerprintSourceLabel(r.source)
        )
      }
      if (fingerprintRunIsActive(r.state)) item {
        MochiListSection {
          MochiListButton(
            "取消运行",
            onClick = { if (id !in f.cancellingRunIds) vm.cancelFingerprintRun(id) },
            destructive = true,
            centered = true
          )
        }
      }
    }
    if (f.runDetailLoading) item { MochiActivityIndicator() }
    f.selectedRunDetail?.takeIf { it.run?.id == id }?.let { detail ->
      if (detail.samplesExpired) item { Text("样本已过期") }
      mochiListSection("samples", header = "样本") {
        rows(detail.samples, key = { it.ordinal }) { sample ->
          MochiListRow(
            sample.taskId ?: "#${sample.ordinal}",
            value = sample.model,
            subtitle = listOfNotNull(sample.choice, sample.errorCode, sample.finishReason, sample.elapsedMs?.let { "$it ms" }).joinToString(" · ")
          )
        }
      }
    }
  }
}

@Composable
private fun Editor(e: FingerprintEditorState, f: FingerprintUiState, vm: HubViewModel) {
  val d = e.draft
  val options = f.options
  val p = f.profile(e.profileId)
  var secret by remember(e.pendingProfileId, f.inputClearEpoch) { mutableStateOf("") }
  val issue = validateFingerprintDraft(d, options, p, secret)
  val current = e.profileId == null || (p != null && p.configRevision == e.baseRevision)
  BackHandler { if (!e.busy) vm.closeFingerprintEditor() }
  MochiLazyCompactTitleScaffold(
    if (e.profileId == null) "新建配置" else "编辑配置",
    navigationIcon = { MochiBackButton(onClick = { if (!e.busy) vm.closeFingerprintEditor() }) },
    actions = {
      MochiBarButton(
        "保存",
        {
          if (e.profileId == null) vm.createFingerprintProfile(d, secret, e.pendingProfileId)
          else if (e.baseRevision != null) vm.updateFingerprintProfile(e.profileId, e.baseRevision, d, secret.ifBlank { null })
        },
        enabled = issue == null && current && !e.busy && options != null,
        navId = "save"
      )
    },
    contentSpacing = 14.dp
  ) {
    item { MochiTextField(d.name, { v -> vm.updateFingerprintDraft { it.withName(v) } }, placeholder = "名称") }
    item { MochiTextField(d.baseUrl, { v -> vm.updateFingerprintDraft { it.withBaseUrl(v) } }, placeholder = "服务地址") }
    item { MochiTextField(d.requestedModel, { v -> vm.updateFingerprintDraft { it.withRequestedModel(v) } }, placeholder = "请求模型") }
    item { MochiTextField(d.expectedModel, { v -> vm.updateFingerprintDraft { it.withExpectedModel(v) } }, placeholder = "预期模型") }
    item { MochiTextField(d.aliasesText, { v -> vm.updateFingerprintDraft { it.withAliasesText(v) } }, placeholder = "认可的别名（逗号分隔）") }
    item {
      MochiTextField(
        secret,
        { secret = it },
        placeholder = if (p?.credentialConfigured == true) "API 密钥（留空保留现有密钥）" else "API 密钥",
        secure = true
      )
    }
    if (options != null) item {
      MochiListSection(
        header = "检查方案",
        footer = "保存不会发起模型请求。允许内网访问后，Hub 可连接该地址的私有网络服务。"
      ) {
        Option("协议", options.protocols, d.protocol, ::fingerprintProtocolLabel) { v -> vm.updateFingerprintDraft { it.withProtocol(v) } }
        Option("方案", options.recipes, d.recipeId, ::fingerprintRecipeLabel) { v -> vm.updateFingerprintDraft { it.withRecipeId(v) } }
        Option("预设", options.presets, d.preset, ::fingerprintPresetLabel) { v -> vm.updateFingerprintDraft { it.withPreset(v) } }
        Option("输出上限", options.outputCaps, d.outputCap, { it.toString() }) { v -> vm.updateFingerprintDraft { it.withOutputCap(v) } }
        SwitchSetting("允许私有网络", d.allowPrivateNetwork) { v -> vm.updateFingerprintDraft { it.withAllowPrivateNetwork(v) } }
      }
    }
    val warning = e.error ?: if (!current) "配置已变更，请重新打开" else issue
    if (warning != null) item { Text(warning, color = MochiTheme.colorScheme.error) }
  }
}

@Composable
private fun <T> Option(title: String, values: List<T>, value: T, label: (T) -> String, pick: (T) -> Unit) {
  if (values.isNotEmpty()) MochiListPickerRow(
    title,
    values.map(label).toImmutableList(),
    values.indexOf(value).coerceAtLeast(0),
    { pick(values[it]) }
  )
}

@Composable
private fun Schedule(d: FingerprintScheduleDialogState, f: FingerprintUiState, vm: HubViewModel) {
  val p = f.profile(d.profileId)
  val enableReady = p != null && p.manualCheckReady && p.credentialConfigured && p.activeRunId == null &&
    p.scheduleBlockedReason == null && !p.schedulePlans[d.intervalMinutes.toString()].isNullOrBlank() && f.executionReady
  MochiSheetHeader(
    title = "定时检查",
    actions = {
      MochiBarButton(
        if (d.enabled) "授权定时检查" else "关闭定时检查",
        vm::confirmFingerprintSchedule,
        enabled = !d.busy && p?.configRevision == d.baseRevision && (!d.enabled || enableReady),
        navId = "save"
      )
    }
  )
  MochiSheetContent {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      if (p != null) {
        MochiListSection(header = p.name, footer = p.baseUrl) {
          SwitchSetting("定时检查", d.enabled, change = vm::setFingerprintScheduleDialogEnabled)
          if (d.enabled) {
            Option("间隔", f.options?.intervalsMinutes.orEmpty(), d.intervalMinutes, ::fingerprintIntervalLabel, vm::selectFingerprintScheduleInterval)
            MochiListRow("可能持续产生费用", subtitle = fingerprintScheduleCost(f.options, p.recipe, d.intervalMinutes).summary())
            if (!enableReady) MochiListRow(
              if (!p.manualCheckReady) "请先手动检查" else fingerprintScheduleBlockedReasonLabel(p.scheduleBlockedReason)
            )
          }
          if (p.schedule.blockedUntil != null) MochiListRow("复核暂停状态", onClick = {
            vm.reviewFingerprintHold(p.id, p.configRevision)
          })
        }
      }
      d.error?.let { Text(it, color = MochiTheme.colorScheme.error) }
    }
  }
}
