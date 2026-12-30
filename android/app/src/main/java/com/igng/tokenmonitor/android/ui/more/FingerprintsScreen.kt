@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package com.igng.tokenmonitor.android.ui.more

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.FingerprintAlertDto
import com.igng.tokenmonitor.android.data.model.FingerprintOptionsDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfileDto
import com.igng.tokenmonitor.android.data.model.FingerprintRecipeDto
import com.igng.tokenmonitor.android.data.model.FingerprintRunDto
import com.igng.tokenmonitor.android.data.model.FingerprintSampleDto
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.Busy
import com.igng.tokenmonitor.android.ui.components.DataRow
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.EmptyState
import com.igng.tokenmonitor.android.ui.components.FormDialog
import com.igng.tokenmonitor.android.ui.components.FormField
import com.igng.tokenmonitor.android.ui.components.IconAction
import com.igng.tokenmonitor.android.ui.components.OptionGroup
import com.igng.tokenmonitor.android.ui.components.SectionHeader
import com.igng.tokenmonitor.android.ui.components.SelectionCheck
import com.igng.tokenmonitor.android.ui.components.SwitchRow
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.formatIsoCompact
import com.igng.tokenmonitor.android.ui.components.formatRelativeTime
import com.igng.tokenmonitor.android.ui.components.listGroupPosition
import com.igng.tokenmonitor.android.ui.components.rememberScrolledFlag
import com.igng.tokenmonitor.android.ui.fingerprints.*
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageScaffold
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageSubtitle
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiContentPadding
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiListOverscroll
import com.igng.tokenmonitor.android.ui.theme.warning

@Composable
fun FingerprintsScreen(
  state: HubUiState,
  viewModel: HubViewModel,
  onBack: () -> Unit,
  onHome: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  val fingerprint = state.fingerprints
  val supported = fingerprintCapabilitySupported(state.authorization)
  LaunchedEffect(supported) {
    viewModel.setFingerprintFeatureVisible(supported)
  }
  DisposableEffect(Unit) {
    onDispose {
      viewModel.setFingerprintFeatureVisible(false)
      viewModel.clearFingerprintSecretState()
    }
  }
  var tab by rememberSaveable { mutableStateOf(0) }
  var referenceProfileId by rememberSaveable { mutableStateOf<String?>(null) }
  val viewingRun = fingerprint.selectedRunId != null
  val tabs = listOf(
    stringResource(R.string.fingerprints_tab_profiles),
    stringResource(R.string.fingerprints_tab_runs),
    stringResource(R.string.fingerprints_tab_alerts)
  ) + if (fingerprint.options?.insightsVersion == 1) listOf("渠道对比") else emptyList()
  var selectedPin by remember { mutableStateOf<String?>(null) }
  val currentPin = selectedPin?.takeIf { ref -> fingerprint.profiles.any { it.referenceId == ref } }
  val comparing = supported && tab == 3 && tabs.size == 4 && !viewingRun
  LaunchedEffect(comparing, currentPin, fingerprint.status?.revision, fingerprint.statusStale) {
    if (comparing && !fingerprint.statusStale) viewModel.loadFingerprintInsights(currentPin)
    else viewModel.closeFingerprintInsights()
  }
  DisposableEffect(viewModel) {
    onDispose { viewModel.closeFingerprintInsights() }
  }
  val subtitle = when {
    state.management == ManagementCapabilities.Loading -> "正在读取 Hub 功能…"
    state.management == ManagementCapabilities.Failed -> "无法读取 Hub 功能"
    !supported -> "当前 Hub 未启用 v1 模型指纹"
    fingerprint.stale || fingerprint.statusStale -> "数据可能已过期 · ${fingerprint.status?.let { fingerprintExecutionStateLabel(it.executionState) } ?: "等待状态"}"
    else -> stringResource(R.string.fingerprints_subtitle)
  }
  val title = if (viewingRun) "检查详情" else stringResource(R.string.fingerprints_title)
  val handleBack: () -> Unit = {
    if (viewingRun) viewModel.selectFingerprintRun(null) else onBack()
  }
  BackHandler(enabled = viewingRun, onBack = handleBack)
  val refreshAllFingerprintViews: () -> Unit = {
    haptics.perform(HapticEvent.Refresh)
    if (supported) refreshFingerprintViews(viewModel, fingerprint.selectedRunId)
    if (comparing) viewModel.loadFingerprintInsights(currentPin)
  }
  val renderBody: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    val listPadding = if (innerPadding != null) {
      rememberCouiContentPadding(innerPadding, start = Space.l, end = Space.l, top = 2.dp, bottom = Space.xxxl)
    } else {
      PaddingValues(start = Space.l, end = Space.l, top = Space.m, bottom = Space.xxxl)
    }
    LazyColumn(
      state = listState,
      modifier = Modifier.fillMaxSize(),
      overscrollEffect = rememberCouiListOverscroll(),
      contentPadding = listPadding,
      verticalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      if (innerPadding != null) {
        item(key = "fingerprints-subtitle") {
          CouiPageSubtitle(subtitle, horizontalPadding = 8.dp)
        }
      }
      if (state.management !is ManagementCapabilities.Ready) {
        item(key = "fingerprints-loading") {
          ManagementStatus(state.management, viewModel::retryManagementCapabilities)
        }
      } else if (!supported) {
        item(key = "fingerprints-unsupported") {
          EmptyState(
            title = "当前 Hub 不支持模型指纹",
            text = "需要已登录并声明 hubModelFingerprints 与 modelFingerprintVersion=1 的 Hub。旧版 Hub 的其他功能不受影响。",
            icon = Symbols.Compare
          )
        }
      } else if (viewingRun) {
        item(key = "fingerprints-run-detail") {
          FingerprintRunDetail(
            fingerprint = fingerprint,
            viewModel = viewModel,
            onOpenHistory = { tab = 1; viewModel.selectFingerprintRun(null) },
            onOpenAlerts = { tab = 2; viewModel.selectFingerprintRun(null) },
            onOpenReference = { referenceProfileId = it }
          )
        }
      } else {
        item(key = "fingerprints-status") {
          FingerprintStatusCard(fingerprint)
        }
        fingerprint.error?.let { errorMessage ->
          item(key = "fingerprints-error") {
            FingerprintErrorCard(
              message = errorMessage,
              code = fingerprint.errorCode,
              retryAfterSeconds = fingerprint.retryAfterSeconds,
              onRetry = refreshAllFingerprintViews,
              onDismiss = viewModel::clearFingerprintError
            )
          }
        }
        fingerprint.message?.let { infoMessage ->
          item(key = "fingerprints-message") {
            AppCard {
              Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                  infoMessage,
                  modifier = Modifier.weight(1f),
                  style = MaterialTheme.typography.bodyMedium,
                  color = colors.onSurface
                )
                IconAction(
                  icon = Symbols.Dismiss,
                  contentDescription = "关闭提示",
                  onClick = viewModel::dismissFingerprintMessage,
                  targetSize = 40.dp,
                  iconSize = 18.dp
                )
              }
            }
          }
        }
        if (
          (fingerprint.loading || fingerprint.optionsLoading || fingerprint.profilesLoading) &&
          fingerprint.profiles.isEmpty() && fingerprint.options == null && fingerprint.status == null
        ) {
          item(key = "fingerprints-loading") {
            Row(
              Modifier.padding(vertical = Space.l),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(Space.s)
            ) {
              Busy(size = 18.dp, strokeWidth = 2.dp)
              Text(
                stringResource(R.string.fingerprints_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = colors.onSurfaceVariant
              )
            }
          }
        }
        item(key = "fingerprints-tabs") {
          OptionGroup(
            options = tabs,
            selectedIndex = tab.coerceIn(0, tabs.lastIndex),
            scrollable = tabs.size > 3,
            onSelect = {
              haptics.perform(HapticEvent.Selection)
              tab = it
            }
          )
        }
        when (tab.coerceIn(0, tabs.lastIndex)) {
          3 -> fingerprintInsightItems(fingerprint, currentPin, viewModel) { selectedPin = it }
          0 -> fingerprintProfileItems(
            fingerprint = fingerprint,
            viewModel = viewModel,
            onOpenTab = { tab = it },
            onOpenReference = { referenceProfileId = it },
            onOpenRunsForProfile = { profile ->
              tab = 1
              viewModel.setFingerprintRunFilter(FingerprintRunFilter(profileId = profile.id))
            }
          )
          1 -> fingerprintRunItems(
            fingerprint = fingerprint,
            viewModel = viewModel
          )
          else -> fingerprintAlertItems(
            fingerprint = fingerprint,
            viewModel = viewModel
          )
        }
      }
    }
  }
  Box(Modifier.fillMaxSize()) {
    val coui = LocalCouiColors.current
    if (coui != null) {
      CouiPageScaffold(
        title = title,
        scrollState = listState,
        onBack = {
          haptics.perform(HapticEvent.Tap)
          handleBack()
        },
        onHome = onHome,
        actions = {
          IconAction(
            icon = Symbols.ArrowSync,
            contentDescription = "刷新模型指纹",
            onClick = refreshAllFingerprintViews,
            tint = colors.onSurface
          )
        },
        content = renderBody
      )
    } else {
      Column(Modifier.fillMaxSize()) {
        DetailBar(
          title = title,
          subtitle = subtitle,
          onBack = {
            haptics.perform(HapticEvent.Tap)
            handleBack()
          },
          onHome = onHome,
          scrolled = scrolled,
          actions = {
            IconAction(
              icon = Symbols.ArrowSync,
              contentDescription = "刷新模型指纹",
              onClick = refreshAllFingerprintViews,
              tint = colors.onSurface
            )
          }
        )
        renderBody(null)
      }
    }
  }

  fingerprint.editor?.let { editor ->
    val editingProfile = editor.profileId?.let { id ->
      fingerprint.profile(id) ?: fingerprint.selectedProfile?.takeIf { it.id == id }
    }
    FingerprintEditorDialog(
      editor = editor,
      options = fingerprint.options,
      editingProfile = editingProfile,
      inputClearEpoch = fingerprint.inputClearEpoch,
      onDismiss = viewModel::closeFingerprintEditor,
      onUpdateDraft = viewModel::updateFingerprintDraft,
      onClearCredential = editingProfile?.takeIf { it.credentialConfigured && it.configRevision == editor.baseRevision }
        ?.let { profile ->
          { viewModel.clearFingerprintCredential(profile.id, profile.configRevision) }
        },
      onSave = { draft, apiKey ->
        val editingId = editor.profileId
        if (editingId == null) {
          viewModel.createFingerprintProfile(
            draft = draft,
            apiKey = apiKey,
            profileId = editor.pendingProfileId
          )
        } else {
          val baseRevision = editor.baseRevision ?: editingProfile?.configRevision
          if (baseRevision != null) {
            viewModel.updateFingerprintProfile(
              profileId = editingId,
              baseRevision = baseRevision,
              draft = draft,
              apiKey = apiKey.takeIf { it.isNotBlank() }
            )
          }
        }
      },
      onClearSecretState = viewModel::clearFingerprintSecretState
    )
  }

  fingerprint.runConfirmation?.let { confirmation ->
    val profile = fingerprint.profile(confirmation.profileId)
      ?: fingerprint.selectedProfile?.takeIf { it.id == confirmation.profileId }
    FingerprintRunConfirmationDialog(
      confirmation = confirmation,
      profile = profile,
      ready = fingerprint.executionReady,
      onDismiss = viewModel::dismissFingerprintRunConfirmation,
      onConfirm = viewModel::confirmFingerprintRun
    )
  }

  fingerprint.scheduleDialog?.let { dialog ->
    val profile = fingerprint.profile(dialog.profileId)
      ?: fingerprint.selectedProfile?.takeIf { it.id == dialog.profileId }
    FingerprintScheduleDialog(
      dialog = dialog,
      profile = profile,
      ready = fingerprint.executionReady,
      options = fingerprint.options,
      onDismiss = viewModel::closeFingerprintScheduleDialog,
      onToggle = viewModel::setFingerprintScheduleDialogEnabled,
      onSelectInterval = viewModel::selectFingerprintScheduleInterval,
      onConfirm = viewModel::confirmFingerprintSchedule,
      onReviewHold = profile?.let { target ->
        if (target.schedule.blockedUntil != null) {
          {
            viewModel.reviewFingerprintHold(target.id, target.configRevision)
          }
        } else null
      },
      onQuickRun = profile?.let { target ->
        if (target.activeRunId == null && target.credentialConfigured && fingerprint.executionReady) {
          {
            viewModel.closeFingerprintScheduleDialog()
            viewModel.openFingerprintRunConfirmation(target.id)
          }
        } else null
      }
    )
  }

  val referenceProfile = referenceProfileId?.let { id ->
    fingerprint.profile(id) ?: fingerprint.selectedProfile?.takeIf { it.id == id }
  }
  if (referenceProfile != null) {
    val targetProfile = referenceProfile
    val candidateFilter = FingerprintRunFilter(
      profileId = targetProfile.id,
      source = "manual",
      state = "completed"
    )
    val filtered = fingerprint.runFilter == candidateFilter
    FingerprintReferenceDialog(
      profile = targetProfile,
      runs = fingerprint.runs,
      runsLoading = fingerprint.runsLoading,
      busy = targetProfile.id in fingerprint.mutatingProfileIds,
      onDismiss = { referenceProfileId = null },
      onLoadCandidates = if (filtered && fingerprint.runsNextCursor == null) null else ({
        if (filtered) viewModel.loadFingerprintRuns(append = true)
        else viewModel.setFingerprintRunFilter(candidateFilter)
      }),
      onPin = { runIds ->
        viewModel.pinFingerprintReference(
          targetProfile.id,
          targetProfile.configRevision,
          runIds
        )
        referenceProfileId = null
      }
    )
  }
}

private fun refreshFingerprintViews(viewModel: HubViewModel, selectedRunId: String?) {
  viewModel.refreshFingerprintStatus()
  viewModel.loadFingerprintOptions()
  viewModel.loadFingerprintProfiles()
  viewModel.loadFingerprintRuns(append = false)
  viewModel.loadFingerprintAlerts(append = false)
  if (selectedRunId != null) viewModel.loadFingerprintRun(selectedRunId)
}

@Composable
private fun FingerprintStatusCard(fingerprint: FingerprintUiState) {
  val colors = MaterialTheme.colorScheme
  val status = fingerprint.status
  AppCard {
    SectionHeader(
      title = "Hub 状态",
      subtitle = status?.let { "执行：${fingerprintExecutionStateLabel(it.executionState)}" } ?: "等待读取状态",
      actionLabel = if (fingerprint.statusLoading) "读取中" else null,
      onAction = null
    )
    if (status == null) {
      Spacer(Modifier.height(Space.s))
      Text(
        if (fingerprint.statusLoading) "正在读取 Hub 状态…" else "尚未读取状态；下拉或点击刷新重试。",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
    } else {
      Spacer(Modifier.height(Space.s))
      val blockedReason = status.blockedReason
      if (!blockedReason.isNullOrBlank()) {
        Text(
          fingerprintExecutionBlockedReasonLabel(blockedReason),
          style = MaterialTheme.typography.bodySmall,
          color = colors.warning
        )
      }
      if (!status.ready) {
        Text(
          "Hub 当前不能发起新的检查；阅读、删除与清除凭据仍可用。",
          style = MaterialTheme.typography.bodySmall,
          color = colors.warning
        )
      }
      Spacer(Modifier.height(Space.xs))
      FingerprintFieldRow(
        "就绪",
        "${if (status.ready) "是" else "否"} · 工作进程 ${if (status.workerReady) "就绪" else "未就绪"} · 派发 ${if (status.dispatchEnabled) "开" else "关"} · 密钥环 ${if (status.keyringReady) "就绪" else "未就绪"}"
      )
      FingerprintFieldRow(
        "提醒",
        "待关注 ${status.unacknowledgedCount} · 已确认 ${status.acknowledgedCount}"
      )
      if (status.activeRunCount > 0) {
        FingerprintFieldRow("活动检查", "${status.activeRunCount} 个")
      }
      status.nextDueAt?.let { FingerprintFieldRow("下次定时", fingerprintNextSlotText(it)) }
      status.highestSeverity?.let { FingerprintFieldRow("最高级别", fingerprintSeverityLabel(it)) }
      val loadedAt = status.asOf ?: fingerprint.lastLoadedAt
      if (fingerprint.stale || fingerprint.statusStale) {
        Text(
          "数据可能已过期${loadedAt?.let { "（上次读取 ${formatIsoCompact(it)}）" } ?: ""}",
          style = MaterialTheme.typography.labelSmall,
          color = colors.warning
        )
      } else if (loadedAt != null) {
        Text(
          "更新于 ${formatRelativeTime(loadedAt)}",
          style = MaterialTheme.typography.labelSmall,
          color = colors.onSurfaceVariant
        )
      }
    }
  }
}

@Composable
private fun FingerprintErrorCard(
  message: String,
  code: String?,
  retryAfterSeconds: Int?,
  onRetry: () -> Unit,
  onDismiss: () -> Unit
) {
  AppCard {
    Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
    val details = listOfNotNull(
      code?.let { "错误代码：$it" },
      retryAfterSeconds?.takeIf { it > 0 }?.let { "建议等待：$it 秒" }
    ).joinToString(" · ")
    if (details.isNotBlank()) {
      Spacer(Modifier.height(Space.xs))
      Text(details, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    Spacer(Modifier.height(Space.s))
    Row(horizontalArrangement = Arrangement.spacedBy(Space.s)) {
      ActionButton(label = "重试", onClick = onRetry, variant = ActionStyle.Outline)
      ActionButton(label = "关闭", onClick = onDismiss, variant = ActionStyle.Quiet)
    }
  }
}

@Composable
private fun FingerprintFieldRow(label: String, value: String) {
  Row(
    Modifier.fillMaxWidth().padding(vertical = 2.dp),
    verticalAlignment = Alignment.Top
  ) {
    Text(
      label,
      modifier = Modifier.width(76.dp),
      style = MaterialTheme.typography.labelMedium,
      color = MaterialTheme.colorScheme.onSurfaceVariant
    )
    Text(
      value.ifBlank { "—" },
      modifier = Modifier.weight(1f),
      style = MaterialTheme.typography.bodyMedium,
      color = MaterialTheme.colorScheme.onSurface
    )
  }
}

private fun LazyListScope.fingerprintProfileItems(
  fingerprint: FingerprintUiState,
  viewModel: HubViewModel,
  onOpenTab: (Int) -> Unit,
  onOpenReference: (String) -> Unit,
  onOpenRunsForProfile: (FingerprintProfileDto) -> Unit
) {
  val alertsToReview = fingerprint.status?.unacknowledgedCount ?: 0
  item(key = "profiles-actions") {
    Row(
      Modifier.fillMaxWidth(),
      horizontalArrangement = Arrangement.spacedBy(Space.s),
      verticalAlignment = Alignment.CenterVertically
    ) {
      ActionButton(
        label = stringResource(R.string.fingerprints_new_profile),
        onClick = { viewModel.openFingerprintEditor(null) },
        leadingIcon = Symbols.Add
      )
      if (alertsToReview > 0) {
        ActionButton(
          label = "查看 $alertsToReview 条提醒",
          onClick = {
            viewModel.setFingerprintAlertQuery(FingerprintAlertQuery())
            onOpenTab(2)
          },
          variant = ActionStyle.Outline
        )
      }
    }
  }
  if (fingerprint.profilesLoading && fingerprint.profiles.isEmpty()) {
    item(key = "profiles-loading") {
      Row(
        Modifier.padding(vertical = Space.l),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s)
      ) {
        Busy(size = 18.dp, strokeWidth = 2.dp)
        Text(
          "正在读取配置…",
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant
        )
      }
    }
  } else if (fingerprint.profiles.isEmpty()) {
    item(key = "profiles-empty") {
      EmptyState(
        title = "还没有模型指纹配置",
        text = "创建配置来检查服务实际返回的模型身份与行为。保存不会发起生成请求；手动检查与定时授权彼此独立。",
        icon = Symbols.Compare,
        actionLabel = stringResource(R.string.fingerprints_new_profile),
        onAction = { viewModel.openFingerprintEditor(null) }
      )
    }
  } else {
    itemsIndexed(fingerprint.profiles, key = { _, profile -> profile.id }) { _, profile ->
      FingerprintProfileCard(
        profile = profile,
        ready = fingerprint.executionReady,
        openAlertCount = fingerprint.alerts.count { alert ->
          alert.profileId == profile.id && alert.state == "open"
        },
        busy = profile.id in fingerprint.mutatingProfileIds,
        onEdit = { viewModel.openFingerprintEditor(profile.id) },
        onRunNow = { viewModel.openFingerprintRunConfirmation(profile.id) },
        onSchedule = { viewModel.openFingerprintScheduleDialog(profile.id) },
        onReference = { onOpenReference(profile.id) },
        onHistory = { onOpenRunsForProfile(profile) },
        onClearCredential = { viewModel.clearFingerprintCredential(profile.id, profile.configRevision) },
        onDelete = { viewModel.deleteFingerprintProfile(profile.id, profile.configRevision) },
        onReviewHold = { viewModel.reviewFingerprintHold(profile.id, profile.configRevision) },
        onOpenRun = { runId -> viewModel.loadFingerprintRun(runId) }
      )
    }
  }
}

@Composable
private fun FingerprintProfileCard(
  profile: FingerprintProfileDto,
  ready: Boolean,
  openAlertCount: Int,
  busy: Boolean,
  onEdit: () -> Unit,
  onRunNow: () -> Unit,
  onSchedule: () -> Unit,
  onReference: () -> Unit,
  onHistory: () -> Unit,
  onClearCredential: () -> Unit,
  onDelete: () -> Unit,
  onReviewHold: () -> Unit,
  onOpenRun: (String) -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  var confirmAction by remember(profile.id, profile.configRevision) { mutableStateOf<String?>(null) }
  Column {
    AppCard {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
          Text(
            profile.name.ifBlank { "未命名配置" },
            style = MaterialTheme.typography.titleMediumEmphasized,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis
          )
          Text(
            "${fingerprintHost(profile.baseUrl)} · ${fingerprintProtocolLabel(profile.protocol)} · ${fingerprintRecipeLabel(profile.recipe.id)} / ${fingerprintPresetLabel(profile.recipe.preset)}",
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant
          )
        }
        if (busy) {
          Busy(size = 18.dp, strokeWidth = 2.dp)
        } else if (profile.activeRunId != null) {
          Text("进行中", style = MaterialTheme.typography.labelMedium, color = colors.primary)
        }
      }
      Spacer(Modifier.height(Space.s))
      FingerprintFieldRow(
        stringResource(R.string.fingerprints_label_requested),
        profile.requestedModel
      )
      FingerprintFieldRow(
        stringResource(R.string.fingerprints_label_expected),
        profile.expectedModel + if (profile.acceptedAliases.isNotEmpty()) {
          " · 别名 ${profile.acceptedAliases.joinToString(", ")}"
        } else {
          ""
        }
      )
      FingerprintFieldRow(
        stringResource(R.string.fingerprints_label_reported),
        fingerprintReportedLabel(profile)
      )
      FingerprintFieldRow(
        stringResource(R.string.fingerprints_label_identity),
        fingerprintIdentityLabel(profile.last?.identity)
      )
      FingerprintFieldRow(
        stringResource(R.string.fingerprints_label_behavior),
        fingerprintBehaviorLabel(profile.last?.behavior)
      )
      FingerprintFieldRow(
        "最近检查",
        profile.last?.at?.let { "${formatRelativeTime(it)} · ${fingerprintOutcomeLabel(profile.last?.outcome)}" } ?: "暂无检查"
      )
      FingerprintFieldRow(
        "定时",
        if (profile.schedule.enabled) {
          "${fingerprintIntervalLabel(profile.schedule.intervalMinutes)} · 下次 ${fingerprintNextSlotText(profile.schedule.dueAt ?: profile.schedule.nextSlotAt)}"
        } else {
          "未开启"
        }
      )
      if (!profile.schedule.pauseReason.isNullOrBlank()) {
        Text(
          "定时已暂停：${fingerprintOutcomeLabel(profile.schedule.pauseReason)}",
          style = MaterialTheme.typography.labelSmall,
          color = colors.warning
        )
      }
      if (!profile.schedule.lastSkip.isNullOrBlank()) {
        Text(
          "上次跳过：${fingerprintOutcomeLabel(profile.schedule.lastSkip)}",
          style = MaterialTheme.typography.labelSmall,
          color = colors.onSurfaceVariant
        )
      }
      if (profile.scheduleBlockedReason != null) {
        Text(
          "启用条件：${fingerprintScheduleBlockedReasonLabel(profile.scheduleBlockedReason)}",
          style = MaterialTheme.typography.labelSmall,
          color = colors.warning
        )
      }
      if (profile.failureStreak > 0) {
        Text(
          "连续失败 ${profile.failureStreak} 次",
          style = MaterialTheme.typography.labelSmall,
          color = colors.warning
        )
      }
      if (openAlertCount > 0) {
        Text(
          "已读取的提醒中有 $openAlertCount 条待关注",
          style = MaterialTheme.typography.labelSmall,
          color = colors.error
        )
      }
      if (!profile.credentialConfigured) {
        Text(
          "尚未配置 API Key；请编辑配置并重新输入凭据。",
          style = MaterialTheme.typography.labelSmall,
          color = colors.warning
        )
      }
      profile.referenceId?.let { referenceId ->
        Text(
          "已固定引用 ${referenceId.take(8)}…",
          style = MaterialTheme.typography.labelSmall,
          color = colors.onSurfaceVariant
        )
      }
      Spacer(Modifier.height(Space.s))
      profile.activeRunId?.let { activeRunId ->
        ActionButton(
          label = "查看进行中的检查",
          onClick = {
            haptics.perform(HapticEvent.Tap)
            onOpenRun(activeRunId)
          },
          variant = ActionStyle.Subtle,
          enabled = !busy
        )
        Spacer(Modifier.height(Space.xs))
      }
      FlowRow(
        horizontalArrangement = Arrangement.spacedBy(Space.s),
        verticalArrangement = Arrangement.spacedBy(Space.xs)
      ) {
        val activeRunId = profile.activeRunId
        ActionButton(
          label = if (activeRunId != null) "查看进度" else stringResource(R.string.fingerprints_run_now),
          onClick = {
            haptics.perform(HapticEvent.Confirm)
            if (activeRunId != null) onOpenRun(activeRunId) else onRunNow()
          },
          enabled = !busy && (activeRunId != null || (ready && profile.credentialConfigured)),
          variant = ActionStyle.Filled
        )
        ActionButton(
          label = "编辑",
          onClick = {
            haptics.perform(HapticEvent.Tap)
            onEdit()
          },
          variant = ActionStyle.Outline,
          enabled = !busy
        )
        ActionButton(
          label = "定时",
          onClick = {
            haptics.perform(HapticEvent.Tap)
            onSchedule()
          },
          variant = ActionStyle.Subtle,
          enabled = !busy
        )
        ActionButton(
          label = "引用",
          onClick = {
            haptics.perform(HapticEvent.Tap)
            onReference()
          },
          variant = ActionStyle.Subtle,
          enabled = !busy
        )
        ActionButton(
          label = "历史",
          onClick = {
            haptics.perform(HapticEvent.Tap)
            onHistory()
          },
          variant = ActionStyle.Quiet,
          enabled = !busy
        )
        if (profile.credentialConfigured) {
          ActionButton(
            label = "清除凭据",
            onClick = {
              haptics.perform(HapticEvent.Error)
              confirmAction = "clear"
            },
            variant = ActionStyle.Quiet,
            enabled = !busy
          )
        }
        ActionButton(
          label = "删除",
          onClick = {
            haptics.perform(HapticEvent.Error)
            confirmAction = "delete"
          },
          variant = ActionStyle.Quiet,
          enabled = !busy
        )
        if (profile.schedule.blockedUntil != null) {
          ActionButton(
            label = "复核来源冷却",
            onClick = {
              haptics.perform(HapticEvent.Tap)
              onReviewHold()
            },
            variant = ActionStyle.Quiet,
            enabled = !busy
          )
        }
      }
    }
    val confirm = confirmAction
    if (confirm != null) {
      FormDialog(
        onDismissRequest = { confirmAction = null },
        title = if (confirm == "delete") "删除模型指纹配置" else "清除已保存的 API Key",
        subtitle = profile.name.ifBlank { "未命名配置" },
        confirmText = if (confirm == "delete") "确认删除" else "确认清除",
        onConfirm = {
          val action = confirmAction
          confirmAction = null
          if (action == "delete") onDelete() else if (action == "clear") onClearCredential()
        },
        dismissText = "取消"
      ) {
        Text(
          if (confirm == "delete") {
            "删除会立即停止新工作并取消剩余请求，但已经接受的服务端请求仍可能计费；历史记录与提醒会按保留期过期。"
          } else {
            "清除后 Hub 会删除已保存的凭据、暂停定时检查并取消剩余请求；修复需要重新输入 API Key 并重新启用定时。"
          },
          style = MaterialTheme.typography.bodyMedium
        )
      }
    }
  }
}

private fun LazyListScope.fingerprintInsightItems(
  state: FingerprintUiState,
  pin: String?,
  viewModel: HubViewModel,
  select: (String?) -> Unit
) {
  val pins = state.profiles.filter { !it.referenceId.isNullOrBlank() }
  val report = state.insights?.takeIf { it.reference?.id == pin }
  item(key = "insights-reference") {
    AppCard {
      SectionHeader(title = "渠道质量 · 近 ${report?.days ?: 14} 天")
      Text("只分析已有记录，不会发起新的付费检测。", style = MaterialTheme.typography.bodySmall)
      if (pins.isEmpty()) {
        Text("在配置中选择可信渠道，完成两次稳定的手动行为对比，再固定基准。")
      } else {
        OptionGroup(
          options = listOf("仅查看质量") + pins.map { it.name + " · " + it.expectedModel },
          selectedIndex = pins.indexOfFirst { it.referenceId == pin } + 1,
          onSelect = { index -> select(pins.getOrNull(index - 1)?.referenceId) },
          scrollable = true
        )
      }
      report?.reference?.let { ref ->
        FingerprintFieldRow("参考渠道", "${ref.host} · ${ref.expectedModel} · ${formatIsoCompact(ref.createdAt)}")
        FingerprintFieldRow("基准输入", "${ref.inputTotal ?: "—"} Token")
        fingerprintReview(ref.review)?.let { review ->
          val time = ref.reviewAt?.let { " · " + formatIsoCompact(it) }.orEmpty()
          val warning = ref.review == "drift_candidate" || ref.review == "label_mismatch"
          Text(review + time, color = if (warning) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
        }
      }
      when {
        state.insightsError != null -> {
          Text(state.insightsError, color = MaterialTheme.colorScheme.error)
          ActionButton(label = "重试", onClick = { viewModel.loadFingerprintInsights(pin) })
        }
        report == null && !state.statusStale -> Busy(size = 18.dp, strokeWidth = 2.dp)
      }
    }
  }
  itemsIndexed(report?.items.orEmpty(), key = { _, row -> "channel-" + row.profileId }) { _, row ->
    AppCard {
      SectionHeader(title = row.name)
      val meta = listOf(row.expectedModel, fingerprintProtocolLabel(row.protocol), fingerprintRecipeLabel(row.recipe),
        fingerprintPresetLabel(row.preset), row.outputCap.toString())
      Text(meta.joinToString(" · "), style = MaterialTheme.typography.bodySmall)
      if (row.alternating == true) Text("答案反复交替，建议复核路由", color = MaterialTheme.colorScheme.error)
      if (row.mixedLabels > 0) Text("${row.mixedLabels} 批返回名称混杂")
      if (row.unexpectedLabels > 0) Text("${row.unexpectedLabels} 批名称不符")
      if (row.comparison == "incompatible") Text("对比条件不同")
      if (row.runs == 0) {
        Text("当前配置暂无已结束的检测记录。")
      } else {
        FingerprintFieldRow("批次成功率", fingerprintRate(row.successful, row.runs))
        FingerprintFieldRow("请求耗时中位数", row.medianMs?.let { "${kotlin.math.round(it).toLong()} ms" } ?: "—")
        if (row.recipe != "identity_v1") {
          FingerprintFieldRow("每批输入中位数", row.inputMedian?.let { "$it Token" } ?: "—")
        }
        if (row.comparison == "compatible") {
          FingerprintFieldRow("答案一致率", fingerprintRate(row.matching, row.comparable))
          FingerprintFieldRow("输入差异", fingerprintPercent(row.inputDelta, signed = true))
        }
        val evidence = fingerprintEvidence(row)
        val scores = row.taskAgreement.filter { it.comparable > 0 }
        if (evidence.isNotEmpty() || scores.isNotEmpty()) {
          var showingEvidence by remember { mutableStateOf(false) }
          ActionButton(label = if (showingEvidence) "收起依据" else "对比依据", variant = ActionStyle.Quiet,
            onClick = { showingEvidence = !showingEvidence })
          if (showingEvidence) {
            evidence.forEach { Text(it, style = MaterialTheme.typography.bodySmall) }
            if (scores.isNotEmpty()) Text("各稳定题的答案一致次数", style = MaterialTheme.typography.bodySmall)
            scores.forEach { task ->
              FingerprintFieldRow("第 ${task.task} 题", fingerprintRate(task.matching, task.comparable))
            }
          }
        }
        var expanded by remember { mutableStateOf(false) }
        ActionButton(label = if (expanded) "收起记录" else "最近检测", variant = ActionStyle.Quiet,
          onClick = { expanded = !expanded })
        if (expanded) row.recent.asReversed().forEach { step ->
          val result = step.behavior?.let(::fingerprintBehaviorLabel) ?: if (step.ok) "完成" else "失败"
          ActionButton(label = formatIsoCompact(step.at) + " · " + result, variant = ActionStyle.Quiet,
            onClick = { viewModel.selectFingerprintRun(step.id) })
          val note = fingerprintDifferences(step.changedTasks) ?: fingerprintExclusion(step.exclusion)
          if (step.ok && note != null) Text(note, style = MaterialTheme.typography.bodySmall)
        }
      }
    }
  }
  item(key = "insights-notes") {
    AppCard {
      Text("仅对比期望模型、协议、题组、预设和输出上限一致的渠道。输入差异按每批输入中位数相对基准计算。")
      Text("两组稳定答案至少相差四题，各出现两次以上且来回切换才提示复核。结果无法证明模型身份、替换或实际计费。")
    }
  }
}

private fun LazyListScope.fingerprintRunItems(
  fingerprint: FingerprintUiState,
  viewModel: HubViewModel
) {
  val filter = fingerprint.runFilter
  item(key = "runs-filters") {
    AppCard {
      SectionHeader(title = "筛选运行历史")
      Spacer(Modifier.height(Space.s))
      val profiles = fingerprint.profiles
      val profileOptions = listOf("全部配置") + profiles.map { it.name.ifBlank { it.id.take(8) } }
      val profileIndex = profiles.indexOfFirst { it.id == filter.profileId }.let { if (it < 0) 0 else it + 1 }
      OptionGroup(
        options = profileOptions,
        selectedIndex = profileIndex,
        onSelect = { index ->
          val profileId = if (index <= 0) null else profiles.getOrNull(index - 1)?.id
          viewModel.setFingerprintRunFilter(filter.copy(profileId = profileId))
        },
        scrollable = profileOptions.size > 4
      )
      Spacer(Modifier.height(Space.s))
      val sources = listOf("全部来源", "手动", "定时")
      val sourceValues = listOf<String?>(null, "manual", "scheduled")
      OptionGroup(
        options = sources,
        selectedIndex = sourceValues.indexOf(filter.source).coerceAtLeast(0),
        onSelect = { index ->
          viewModel.setFingerprintRunFilter(filter.copy(source = sourceValues.getOrNull(index)))
        }
      )
      Spacer(Modifier.height(Space.s))
      val states = listOf("全部状态", "已完成", "失败", "已取消", "已中断", "排队中", "运行中")
      val stateValues = listOf<String?>(null, "completed", "failed", "cancelled", "interrupted", "queued", "running")
      OptionGroup(
        options = states,
        selectedIndex = stateValues.indexOf(filter.state).coerceAtLeast(0),
        onSelect = { index ->
          viewModel.setFingerprintRunFilter(filter.copy(state = stateValues.getOrNull(index)))
        },
        scrollable = true
      )
      if (filter != FingerprintRunFilter()) {
        Spacer(Modifier.height(Space.s))
        ActionButton(
          label = "清除筛选",
          onClick = { viewModel.setFingerprintRunFilter(FingerprintRunFilter()) },
          variant = ActionStyle.Quiet
        )
      }
    }
  }
  if (fingerprint.runsLoading && fingerprint.runs.isEmpty()) {
    item(key = "runs-loading") {
      Row(
        Modifier.padding(vertical = Space.l),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s)
      ) {
        Busy(size = 18.dp, strokeWidth = 2.dp)
        Text(
          "正在读取运行历史…",
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant
        )
      }
    }
  } else if (fingerprint.runs.isEmpty()) {
    item(key = "runs-empty") {
      EmptyState(
        title = "暂无运行记录",
        text = "手动检查与 Hub 定时检查都会出现在这里，包括失败、取消与中断的记录。",
        icon = Symbols.History
      )
    }
  } else {
    itemsIndexed(fingerprint.runs, key = { _, run -> run.id }) { index, run ->
      val profileName = fingerprint.profiles.firstOrNull { it.id == run.profileId }?.name
        ?: run.profileId.take(8)
      FingerprintRunRow(
        run = run,
        profileName = profileName,
        dividerAbove = index > 0,
        groupPosition = listGroupPosition(index, fingerprint.runs.size),
        onClick = { viewModel.loadFingerprintRun(run.id) }
      )
    }
  }
  if (fingerprint.runsNextCursor != null) {
    item(key = "runs-more") {
      ActionButton(
        label = if (fingerprint.runsLoading) "正在加载…" else "加载更多",
        onClick = { viewModel.loadFingerprintRuns(append = true) },
        enabled = !fingerprint.runsLoading,
        variant = ActionStyle.Outline,
        filledWidth = true
      )
    }
  }
}

@Composable
private fun FingerprintRunRow(
  run: FingerprintRunDto,
  profileName: String,
  dividerAbove: Boolean,
  groupPosition: com.igng.tokenmonitor.android.ui.components.ListGroupPosition,
  onClick: () -> Unit
) {
  DataRow(
    primary = "${run.queuedAt?.let { formatIsoCompact(it) } ?: "未知时间"} · $profileName",
    secondary = "${fingerprintSourceLabel(run.source)} · ${run.sent}/${run.planned} 次已发送 · ${fingerprintOutcomeLabel(run.outcome)}",
    tertiary = "名称：${fingerprintIdentityLabel(run.identity)} · 行为：${fingerprintBehaviorLabel(run.behavior)} · 报告：${fingerprintObservedLabel(run.observed)}",
    trailingPrimary = fingerprintRunStateLabel(run.state),
    trailingSecondary = "${fingerprintRecipeLabel(run.recipe.id)}",
    disclosure = true,
    onClick = onClick,
    dividerAbove = dividerAbove,
    groupPosition = groupPosition,
    contentPadding = Space.l
  )
}

@Composable
private fun FingerprintRunDetail(
  fingerprint: FingerprintUiState,
  viewModel: HubViewModel,
  onOpenHistory: () -> Unit,
  onOpenAlerts: () -> Unit,
  onOpenReference: (String) -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val detail = fingerprint.selectedRunDetail
  val loadedRun = detail?.run ?: fingerprint.selectedRun()
  val selectedRunId = fingerprint.selectedRunId
  if (loadedRun == null) {
    AppCard {
      if (fingerprint.runDetailLoading) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s)) {
          Busy(size = 18.dp, strokeWidth = 2.dp)
          Text("正在读取检查详情…", style = MaterialTheme.typography.bodyMedium)
        }
      } else {
        Text("检查详情不可用。", style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
        Spacer(Modifier.height(Space.s))
        if (selectedRunId != null) {
          ActionButton(
            label = "重试",
            onClick = { viewModel.loadFingerprintRun(selectedRunId) },
            variant = ActionStyle.Outline
          )
        }
      }
    }
    return
  }
  val run: FingerprintRunDto = loadedRun
  val profile = fingerprint.profile(run.profileId)
  val profileName = profile?.name ?: run.profileId.take(8)
  val active = fingerprintRunIsActive(run.state)
  val cancelling = run.id in fingerprint.cancellingRunIds
  val errorMessage = fingerprint.error
  var confirmCancel by remember(run.id) { mutableStateOf(false) }
  Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
    AppCard {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
          Text(
            "检查 ${run.id.take(8)}… · $profileName",
            style = MaterialTheme.typography.titleMediumEmphasized
          )
          Text(
            "${fingerprintSourceLabel(run.source)} · ${run.queuedAt?.let { formatIsoCompact(it) } ?: "未知时间"} · ${fingerprintRunStateLabel(run.state)}",
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant
          )
        }
        if (fingerprint.runDetailLoading) Busy(size = 18.dp, strokeWidth = 2.dp)
      }
      Spacer(Modifier.height(Space.s))
      FingerprintFieldRow("进度", "已发送 ${run.sent}/${run.planned} · 有效 ${run.valid}")
      FingerprintFieldRow("调用", fingerprintOutcomeLabel(run.outcome))
      FingerprintFieldRow(
        "名称",
        "${fingerprintIdentityLabel(run.identity)} · 请求 ${run.requestedModel} · 预期 ${run.expectedModel} · 报告 ${fingerprintObservedLabel(run.observed)}"
      )
      FingerprintFieldRow(
        "行为",
        buildString {
          append(fingerprintBehaviorLabel(run.behavior))
          run.changed?.let { changed ->
            append(" · 变更 $changed")
            run.comparable?.let { comparable -> append("/$comparable") }
            append(" 个稳定答案")
          }
        }
      )
      if (run.reasonCodes.isNotEmpty()) {
        FingerprintFieldRow("原因", run.reasonCodes.joinToString(", "))
      }
      FingerprintFieldRow("错误代码", run.errorCode ?: "无")
      FingerprintFieldRow("协议与预设", "${fingerprintProtocolLabel(run.protocol)} · ${fingerprintRecipeLabel(run.recipe.id)} / ${fingerprintPresetLabel(run.recipe.preset)} · 上限 ${run.recipe.outputCap}")
      FingerprintFieldRow("目标主机", run.host.ifBlank { "—" })
      FingerprintFieldRow(
        "请求上限",
        "${run.costBounds.requests} 次请求 · 最多 ${run.costBounds.maxOutputUnits} 输出单位"
      )
      val usage = run.usage
      FingerprintFieldRow(
        "服务端用量",
        if (usage == null) "未报告（不代表为零）"
        else "输入 ${usage.input ?: "未知"} · 输出 ${usage.output ?: "未知"} · 推理 ${usage.reasoning ?: "未知"}"
      )
      FingerprintFieldRow(
        "引用",
        run.referenceId?.let { "固定引用 ${it.take(8)}…" } ?: "未使用引用"
      )
      FingerprintFieldRow(
        "时间",
        listOfNotNull(
          run.queuedAt?.let { "排队 ${formatIsoCompact(it)}" },
          run.startedAt?.let { "开始 ${formatIsoCompact(it)}" },
          run.finishedAt?.let { "结束 ${formatIsoCompact(it)}" }
        ).joinToString(" · ").ifBlank { "—" }
      )
      if (active) {
        Spacer(Modifier.height(Space.s))
        Text(
          "取消只尽力停止尚未发送的请求；已发出的请求仍可能计费。关闭页面不会取消 Hub 任务。",
          style = MaterialTheme.typography.labelSmall,
          color = colors.warning
        )
        Spacer(Modifier.height(Space.xs))
        Row(horizontalArrangement = Arrangement.spacedBy(Space.s)) {
          ActionButton(
            label = if (cancelling) "正在取消…" else if (confirmCancel) "确认取消检查" else "取消检查",
            onClick = {
              if (confirmCancel) {
                confirmCancel = false
                viewModel.cancelFingerprintRun(run.id)
              } else {
                confirmCancel = true
              }
            },
            enabled = !cancelling,
            variant = if (confirmCancel) ActionStyle.Filled else ActionStyle.Outline
          )
        }
      }
      Spacer(Modifier.height(Space.s))
      FlowRow(
        horizontalArrangement = Arrangement.spacedBy(Space.s),
        verticalArrangement = Arrangement.spacedBy(Space.xs)
      ) {
        ActionButton(
          label = "返回运行历史",
          onClick = onOpenHistory,
          variant = ActionStyle.Quiet
        )
        ActionButton(
          label = "编辑配置",
          onClick = { viewModel.openFingerprintEditor(run.profileId) },
          enabled = profile != null,
          variant = ActionStyle.Outline
        )
        ActionButton(
          label = "查看提醒",
          onClick = onOpenAlerts,
          variant = ActionStyle.Quiet
        )
        if (profile != null && run.recipe.id == "comparison_v1") {
          ActionButton(
            label = "管理引用",
            onClick = { onOpenReference(run.profileId) },
            variant = ActionStyle.Quiet
          )
        }
      }
      if (errorMessage != null) {
        Spacer(Modifier.height(Space.s))
        Text(errorMessage, style = MaterialTheme.typography.bodySmall, color = colors.error)
      }
    }
    AppCard {
      SectionHeader(
        title = "样本摘要",
        subtitle = if (detail?.samplesExpired == true) "明细已过期" else "共 ${detail?.samples?.size ?: 0} 条"
      )
      Spacer(Modifier.height(Space.s))
      if (detail == null && !fingerprint.runDetailLoading) {
        ActionButton(label = "重新读取样本", onClick = { viewModel.loadFingerprintRun(run.id) })
      } else if (detail == null) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s)) {
          Busy(size = 16.dp, strokeWidth = 2.dp)
          Text("正在读取样本…", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
        }
      } else if (detail.samplesExpired) {
        Text(
          "样本明细已过期（保留 14 天）；运行结果与原因代码仍保留。",
          style = MaterialTheme.typography.bodySmall,
          color = colors.warning
        )
      } else if (detail.samples.isEmpty()) {
        Text(
          "尚无已发送样本。",
          style = MaterialTheme.typography.bodySmall,
          color = colors.onSurfaceVariant
        )
      } else {
        detail.samples.forEachIndexed { index, sample ->
          if (index > 0) Spacer(Modifier.height(Space.s))
          FingerprintSampleRow(sample)
        }
      }
    }
  }
}

@Composable
private fun FingerprintSampleRow(sample: FingerprintSampleDto) {
  val colors = MaterialTheme.colorScheme
  Column(Modifier.fillMaxWidth()) {
    Text(
      "#${sample.ordinal + 1} · ${fingerprintRunStateLabel(sample.state ?: "completed")} · ${fingerprintOutcomeLabel(sample.outcome)}",
      style = MaterialTheme.typography.labelMedium,
      color = colors.onSurface
    )
    Text(
      listOfNotNull(
        sample.taskId?.takeIf { it.isNotBlank() }?.let { "任务 $it" },
        sample.model?.takeIf { it.isNotBlank() }?.let { "报告 $it" },
        sample.choice?.takeIf { it.isNotBlank() }?.let { "选择 $it" },
        sample.finishReason?.takeIf { it.isNotBlank() }?.let { "结束 $it" },
        sample.errorCode?.takeIf { it.isNotBlank() }?.let { "错误 $it" }
      ).joinToString(" · ").ifBlank { "无安全摘要字段" },
      style = MaterialTheme.typography.bodySmall,
      color = colors.onSurfaceVariant
    )
    Text(
      listOfNotNull(
        sample.inputUnits?.let { "输入 $it" },
        sample.outputUnits?.let { "输出 $it" },
        sample.reasoningUnits?.let { "推理 $it" },
        sample.elapsedMs?.let { "耗时 ${it}ms" },
        sample.sentAt?.let { formatIsoCompact(it) }
      ).joinToString(" · "),
      style = MaterialTheme.typography.labelSmall,
      color = colors.onSurfaceVariant
    )
  }
}

private fun LazyListScope.fingerprintAlertItems(
  fingerprint: FingerprintUiState,
  viewModel: HubViewModel
) {
  val query = fingerprint.alertQuery
  item(key = "alerts-filters") {
    AppCard {
      SectionHeader(
        title = "提醒收件箱",
        subtitle = "应用内提醒；不发送系统通知、邮件或外部推送。进入页面或刷新不会自动确认提醒。"
      )
      Spacer(Modifier.height(Space.s))
      val tabOptions = FingerprintAlertTab.entries.map { it.label }
      OptionGroup(
        options = tabOptions,
        selectedIndex = query.tab.ordinal.coerceIn(0, tabOptions.lastIndex),
        onSelect = { index ->
          FingerprintAlertTab.entries.getOrNull(index)?.let { nextTab ->
            viewModel.setFingerprintAlertQuery(query.copy(tab = nextTab))
          }
        }
      )
      Spacer(Modifier.height(Space.s))
      val severityOptions = listOf("全部级别", "警告", "高")
      val severityValues = listOf<String?>(null, "warning", "high")
      OptionGroup(
        options = severityOptions,
        selectedIndex = severityValues.indexOf(query.severity).coerceAtLeast(0),
        onSelect = { index ->
          viewModel.setFingerprintAlertQuery(query.copy(severity = severityValues.getOrNull(index)))
        }
      )
    }
  }
  if (fingerprint.alertsLoading && fingerprint.alerts.isEmpty()) {
    item(key = "alerts-loading") {
      Row(
        Modifier.padding(vertical = Space.l),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s)
      ) {
        Busy(size = 18.dp, strokeWidth = 2.dp)
        Text(
          "正在读取提醒…",
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant
        )
      }
    }
  } else if (fingerprint.alerts.isEmpty()) {
    item(key = "alerts-empty") {
      EmptyState(
        title = when (query.tab) {
          FingerprintAlertTab.NeedsAttention -> "没有待关注的提醒"
          FingerprintAlertTab.Acknowledged -> "没有已确认的提醒"
          FingerprintAlertTab.Resolved -> "没有已解决的提醒"
        },
        text = "提醒只在 Hub 前台读取时出现；状态过期不等同于没有提醒。",
        icon = Symbols.AlertBadge
      )
    }
  } else {
    itemsIndexed(fingerprint.alerts, key = { _, alert -> alert.id }) { _, alert ->
      val profileName = alert.profileName?.takeIf { it.isNotBlank() }
        ?: fingerprint.profiles.firstOrNull { it.id == alert.profileId }?.name
        ?: alert.profileId.take(8)
      FingerprintAlertCard(
        alert = alert,
        profileName = profileName,
        busy = alert.id in fingerprint.mutatingAlertIds,
        selected = fingerprint.selectedAlertId == alert.id,
        selectedAlert = fingerprint.selectedAlert?.takeIf { it.id == alert.id },
        loadingDetail = fingerprint.alertLoadingId == alert.id,
        onAck = { viewModel.ackFingerprintAlert(alert.id, alert.revision) },
        onLoadDetail = { viewModel.loadFingerprintAlert(alert.id) },
        onOpenRun = { runId -> viewModel.loadFingerprintRun(runId) }
      )
    }
  }
  if (fingerprint.alertsNextCursor != null) {
    item(key = "alerts-more") {
      ActionButton(
        label = if (fingerprint.alertsLoading) "正在加载…" else "加载更多",
        onClick = { viewModel.loadFingerprintAlerts(append = true) },
        enabled = !fingerprint.alertsLoading,
        variant = ActionStyle.Outline,
        filledWidth = true
      )
    }
  }
}

@Composable
private fun FingerprintAlertCard(
  alert: FingerprintAlertDto,
  profileName: String,
  busy: Boolean,
  selected: Boolean,
  selectedAlert: FingerprintAlertDto?,
  loadingDetail: Boolean,
  onAck: () -> Unit,
  onLoadDetail: () -> Unit,
  onOpenRun: (String) -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val haptics = rememberAppHaptics()
  val severityColor = when (alert.severity) {
    "high" -> colors.error
    "warning" -> colors.warning
    else -> colors.primary
  }
  AppCard {
    Row(verticalAlignment = Alignment.CenterVertically) {
      Text(
        fingerprintSeverityLabel(alert.severity),
        style = MaterialTheme.typography.labelMedium,
        fontWeight = FontWeight.SemiBold,
        color = severityColor
      )
      Spacer(Modifier.width(Space.s))
      Text(
        "${fingerprintAlertFamilyLabel(alert.family)} · ${fingerprintAlertStateLabel(alert.state)}",
        style = MaterialTheme.typography.labelMedium,
        color = colors.onSurfaceVariant,
        modifier = Modifier.weight(1f)
      )
      Text(
        "修订 ${alert.revision}",
        style = MaterialTheme.typography.labelSmall,
        color = colors.onSurfaceVariant
      )
    }
    Spacer(Modifier.height(Space.xs))
    Text(
      fingerprintAlertCauseLabel(alert.cause),
      style = MaterialTheme.typography.titleMedium,
      color = colors.onSurface
    )
    Text(
      "$profileName · 发生 ${alert.occurrences} 次",
      style = MaterialTheme.typography.bodySmall,
      color = colors.onSurfaceVariant
    )
    Text(
      "首次 ${alert.firstSeen?.let { formatIsoCompact(it) } ?: "—"} · 最近 ${alert.lastSeen?.let { formatIsoCompact(it) } ?: "—"}",
      style = MaterialTheme.typography.bodySmall,
      color = colors.onSurfaceVariant
    )
    val summaryText = fingerprintAlertSummaryText(alert)
    if (summaryText.isNotBlank()) {
      Text(summaryText, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
    }
    Text(
      "建议操作：${fingerprintSuggestedActionLabel(alert.suggestedAction)}",
      style = MaterialTheme.typography.bodySmall,
      color = colors.onSurface
    )
    Spacer(Modifier.height(Space.s))
    FlowRow(
      horizontalArrangement = Arrangement.spacedBy(Space.s),
      verticalArrangement = Arrangement.spacedBy(Space.xs)
    ) {
      if (alert.state == "open") {
        ActionButton(
          label = if (busy) "确认中…" else "确认提醒",
          onClick = {
            haptics.perform(HapticEvent.Confirm)
            onAck()
          },
          enabled = !busy,
          variant = ActionStyle.Filled
        )
      }
      val lastRunId = alert.lastRunId
      if (lastRunId != null) {
        ActionButton(
          label = "查看关联运行",
          onClick = {
            haptics.perform(HapticEvent.Tap)
            onOpenRun(lastRunId)
          },
          variant = ActionStyle.Subtle
        )
      }
      ActionButton(
        label = if (selected) "刷新详情" else "提醒详情",
        onClick = {
          haptics.perform(HapticEvent.Tap)
          onLoadDetail()
        },
        variant = ActionStyle.Quiet,
        enabled = !loadingDetail
      )
    }
    if (selected || loadingDetail) {
      Spacer(Modifier.height(Space.s))
      if (loadingDetail && selectedAlert == null) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s)) {
          Busy(size = 14.dp, strokeWidth = 2.dp)
          Text("正在读取提醒详情…", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
        }
      }
      selectedAlert?.let { detail ->
        FingerprintFieldRow("ID", detail.id)
        FingerprintFieldRow("配置", "${detail.profileName ?: profileName} · ${detail.profileId.take(8)}…")
        FingerprintFieldRow("确认时间", detail.acknowledgedAt?.let { formatIsoCompact(it) } ?: "未确认")
        FingerprintFieldRow("解决时间", detail.resolvedAt?.let { formatIsoCompact(it) } ?: "未解决")
        FingerprintFieldRow("解决原因", detail.resolution ?: "—")
        FingerprintFieldRow(
          "关联运行",
          detail.runIds.take(6).joinToString(", ") { it.take(8) + "…" }.ifBlank {
            detail.lastRunId?.take(8)?.plus("…") ?: "无"
          }
        )
      }
    }
  }
}

@Composable
private fun FingerprintSecretInput(
  value: String,
  onValueChange: (String) -> Unit,
  label: String,
  supportingText: String,
  enabled: Boolean = true
) {
  FormField(
    value = value, onValueChange = onValueChange, label = label,
    enabled = enabled, supportingText = supportingText, isPassword = true
  )
}

@Composable
private fun FingerprintEditorDialog(
  editor: FingerprintEditorState,
  options: FingerprintOptionsDto?,
  editingProfile: FingerprintProfileDto?,
  inputClearEpoch: Int,
  onDismiss: () -> Unit,
  onUpdateDraft: ((FingerprintProfileDraft) -> FingerprintProfileDraft) -> Unit,
  onClearCredential: (() -> Unit)?,
  onSave: (FingerprintProfileDraft, String) -> Unit,
  onClearSecretState: () -> Unit
) {
  val colors = MaterialTheme.colorScheme
  // The API key lives only in a non-saveable `remember` slot, never in saved
  // instance state, ViewModel state, or a serialized draft.
  var apiKey by remember(editor.profileId, editor.pendingProfileId) { mutableStateOf("") }
  var localError by remember(editor.profileId, editor.pendingProfileId) { mutableStateOf<String?>(null) }
  var confirmClear by remember(editor.pendingProfileId, editor.baseRevision) { mutableStateOf(false) }
  LaunchedEffect(inputClearEpoch) {
    apiKey = ""
    localError = null
  }
  DisposableEffect(editor.profileId, editor.pendingProfileId) {
    onDispose {
      apiKey = ""
      onClearSecretState()
    }
  }
  val draft = editor.draft
  val outdated = editor.profileId != null && editor.baseRevision != editingProfile?.configRevision
  val destinationChanged = editingProfile?.let { fingerprintDestinationChanged(it, draft) } ?: false
  val secretRequired = editingProfile == null || destinationChanged
  val recipe = fingerprintRecipeFromDraft(draft)
  val planText = fingerprintPlanText(options, recipe)
  val protocols = options?.protocols.orEmpty()
    .ifEmpty { listOf("openai_chat", "openai_responses", "anthropic_messages") }
  val recipes = options?.recipes.orEmpty().ifEmpty { listOf("identity_v1", "comparison_v1") }
  val presets = options?.presets.orEmpty().ifEmpty { listOf("standard", "reasoning", "legacy") }
    .filter { it != "legacy" || draft.protocol == "openai_chat" }
    .ifEmpty { listOf("standard") }
  val outputCaps = options?.outputCaps.orEmpty().ifEmpty { listOf(128, 512, 2048) }
  val protocolIndex = protocols.indexOf(draft.protocol).coerceIn(0, protocols.lastIndex)
  val recipeIndex = recipes.indexOf(draft.recipeId).coerceIn(0, recipes.lastIndex)
  val presetIndex = presets.indexOf(draft.preset).coerceIn(0, presets.lastIndex)
  val capIndex = outputCaps.indexOf(draft.outputCap).coerceIn(0, outputCaps.lastIndex)
  val aliases = parseFingerprintAliases(draft.aliasesText)
  val message = editor.error ?: localError
  FormDialog(
    onDismissRequest = onDismiss,
    title = if (editor.profileId == null) "新建模型指纹配置" else "编辑模型指纹配置",
    subtitle = "保存不会发起生成请求；只有手动确认或单独启用定时才会产生请求。",
    confirmText = if (editor.busy) "正在保存…" else if (editor.profileId == null) "保存" else "保存修改",
    onConfirm = if (editor.busy || outdated) {
      null
    } else {
      {
        val error = validateFingerprintDraft(draft, options, editingProfile, apiKey)
        if (error != null) {
          apiKey = ""
          localError = error
        } else {
          localError = null
          val key = apiKey
          apiKey = ""
          onSave(draft, key)
        }
      }
    },
    dismissText = "取消"
  ) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.m)) {
      if (outdated) {
        Text("配置已更新或删除，请关闭后重新打开。", color = colors.error)
      }
      if (message != null) {
        Text(message, style = MaterialTheme.typography.bodySmall, color = colors.error)
      }
      Text("连接", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
      FormField(
        value = draft.name,
        onValueChange = { value -> onUpdateDraft { it.withName(value) } },
        label = "配置名称",
        enabled = !editor.busy
      )
      Text("协议", style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
      OptionGroup(
        options = protocols.map { fingerprintProtocolLabel(it) },
        selectedIndex = protocolIndex,
        onSelect = { index ->
          protocols.getOrNull(index)?.let { next ->
            if (next != draft.protocol) apiKey = ""
            onUpdateDraft { it.withProtocol(next) }
          }
        },
        scrollable = true
      )
      FormField(
        value = draft.baseUrl,
        onValueChange = { value ->
          if (value != draft.baseUrl) apiKey = ""
          onUpdateDraft { it.withBaseUrl(value) }
        },
        label = "API 基址（包含路径前缀）",
        placeholder = "https://gateway.example/v1",
        keyboardType = KeyboardType.Uri,
        enabled = !editor.busy
      )
      Text(
        "完整请求地址：${fingerprintResolvedUrl(draft.baseUrl, draft.protocol, options)}",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      SwitchRow(
        checked = draft.allowPrivateNetwork,
        onCheckedChange = { value -> onUpdateDraft { it.withAllowPrivateNetwork(value) } },
        label = "允许私有网络目标（HTTP、自定义端口、私网/LAN）",
        showLabel = true,
        enabled = !editor.busy && options?.destinations?.allowPrivateNetworkOptIn != false
      )
      if (draft.allowPrivateNetwork) {
        Text(
          "警告：勾选后 Hub 可向私网或 HTTP 网关发送凭据。未勾选时，仅允许 Hub 白名单中的私网目标。云元数据地址始终被拒绝。",
          style = MaterialTheme.typography.labelSmall,
          color = colors.warning
        )
      }
      Spacer(Modifier.height(Space.xs))
      Text("身份", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
      FormField(
        value = draft.requestedModel,
        onValueChange = { value -> onUpdateDraft { it.withRequestedModel(value) } },
        label = "请求模型名称",
        enabled = !editor.busy
      )
      FormField(
        value = draft.expectedModel,
        onValueChange = { value -> onUpdateDraft { it.withExpectedModel(value) } },
        label = stringResource(R.string.fingerprints_label_expected),
        supportingText = if (!draft.expectedTouched) "在编辑预期名称之前，会跟随请求模型名称。" else null,
        enabled = !editor.busy
      )
      FormField(
        value = draft.aliasesText,
        onValueChange = { value -> onUpdateDraft { it.withAliasesText(value) } },
        label = "接受的别名（可选）",
        supportingText = "已解析 ${aliases.size} 个 · 逗号或换行分隔，最多 10 个精确标识。",
        singleLine = false,
        enabled = !editor.busy
      )
      Spacer(Modifier.height(Space.xs))
      Text("凭据", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
      editingProfile?.let { existing ->
        Text(
          if (existing.credentialConfigured) "Hub 已保存该配置的 API Key（不会被回显）。" else "该配置尚未保存 API Key。",
          style = MaterialTheme.typography.bodySmall,
          color = if (existing.credentialConfigured) colors.onSurface else colors.warning
        )
        if (destinationChanged) {
          Text(
            "地址或协议已更改：必须重新输入 API Key；Hub 不会把旧密钥转发到新地址。",
            style = MaterialTheme.typography.labelSmall,
            color = colors.warning
          )
        }
        if (onClearCredential != null) {
          ActionButton(
            label = if (confirmClear) "确认清除凭据并暂停定时" else "清除已保存凭据",
            onClick = {
              if (confirmClear) {
                apiKey = ""
                onClearCredential()
              }
              confirmClear = !confirmClear
            },
            variant = ActionStyle.Quiet,
            enabled = !editor.busy
          )
        }
      }
      FingerprintSecretInput(
        value = apiKey,
        onValueChange = {
          apiKey = it
          localError = null
        },
        label = if (secretRequired) stringResource(R.string.fingerprints_secret_label) else "替换 API Key（可选）",
        supportingText = if (secretRequired) {
          "密钥只发送给 Hub 加密保存；不会回显、保存到本机或写入日志。"
        } else {
          "留空表示保留当前同一目标下的凭据绑定。"
        },
        enabled = !editor.busy
      )
      Text(
        if (secretRequired) "请填写 API Key。" else "留空时保持现有凭据不变。",
        style = MaterialTheme.typography.labelSmall,
        color = colors.onSurfaceVariant
      )
      Spacer(Modifier.height(Space.xs))
      Text("测试", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
      Text("测试类型", style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
      OptionGroup(
        options = recipes.map { fingerprintRecipeLabel(it) },
        selectedIndex = recipeIndex,
        onSelect = { index ->
          recipes.getOrNull(index)?.let { next ->
            onUpdateDraft { it.withRecipeId(next) }
          }
        },
        scrollable = true
      )
      Text("参数预设", style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
      OptionGroup(
        options = presets.map { fingerprintPresetLabel(it) },
        selectedIndex = presetIndex,
        onSelect = { index ->
          presets.getOrNull(index)?.let { next ->
            onUpdateDraft { it.withPreset(next) }
          }
        }
      )
      Text("输出上限", style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
      OptionGroup(
        options = outputCaps.map { "$it 输出单位" },
        selectedIndex = capIndex,
        onSelect = { index ->
          outputCaps.getOrNull(index)?.let { next ->
            onUpdateDraft { it.withOutputCap(next) }
          }
        }
      )
      Text(
        "发送 ${draft.requestedModel.ifBlank { "模型名" }}。预期返回 ${draft.expectedModel.ifBlank { "模型名" }}。",
        style = MaterialTheme.typography.bodyMedium,
        color = colors.onSurface
      )
      Text(
        "目标：${fingerprintHost(draft.baseUrl)} ⇒ ${fingerprintResolvedUrl(draft.baseUrl, draft.protocol, options)}",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      Text(
        "$planText · ${stringResource(R.string.fingerprints_save_no_requests)}",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
    }
  }
}

@Composable
private fun FingerprintRunConfirmationDialog(
  confirmation: FingerprintRunConfirmationState,
  profile: FingerprintProfileDto?,
  ready: Boolean,
  onDismiss: () -> Unit,
  onConfirm: () -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val errorMessage = confirmation.error
  val errorDetails = listOfNotNull(
    confirmation.errorCode?.let { "错误代码：$it" },
    confirmation.retryAfterSeconds?.takeIf { it > 0 }?.let { "建议等待：$it 秒" }
  ).joinToString(" · ")
  val activeRun = profile?.activeRunId
  val outdated = profile == null || profile.configRevision != confirmation.baseRevision ||
    profile.planVersion != confirmation.acceptedPlanVersion
  FormDialog(
    onDismissRequest = onDismiss,
    title = "确认立即检查",
    subtitle = profile?.let { "${it.name} · ${fingerprintHost(it.baseUrl)}" } ?: confirmation.profileId,
    confirmText = if (confirmation.busy) "正在提交…" else "确认发起",
    onConfirm = if (confirmation.busy || outdated || !ready || activeRun != null) null else onConfirm,
    dismissText = "取消"
  ) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
      Text(confirmation.planSummary(), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
      if (outdated) Text("配置已更新或删除，请关闭后重新确认。", color = colors.error)
      else if (!ready) Text("Hub 状态未就绪，请刷新后重试。", color = colors.warning)
      Text(
        "可能产生费用：确认后 Hub 才会创建本次检查，取消或关闭窗口不会发起请求。",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      Text(
        "${fingerprintProtocolLabel(profile?.protocol.orEmpty())} · ${fingerprintRecipeLabel(profile?.recipe?.id.orEmpty())} · ${fingerprintPresetLabel(profile?.recipe?.preset.orEmpty())} · 上限 ${profile?.recipe?.outputCap ?: 0}",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      FingerprintFieldRow("基础版本", confirmation.baseRevision.toString())
      FingerprintFieldRow("计划版本", "${confirmation.acceptedPlanVersion.take(16)}…")
      FingerprintFieldRow("操作 ID", confirmation.operationId)
      Text(
        "一次确认只授权本次计划；已发出的请求即使取消也可能计费。关闭此确认不会发起请求。",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      if (activeRun != null) {
        Text(
          "该配置已有检查正在进行，请关闭此窗口并查看进度（不会重复提交）。",
          style = MaterialTheme.typography.bodySmall,
          color = colors.warning
        )
      }
      if (confirmation.duplicate) {
        Text(
          "Hub 报告已有活动检查，请关闭此窗口并查看进度。",
          style = MaterialTheme.typography.bodySmall,
          color = colors.warning
        )
      }
      if (errorMessage != null) {
        Text(errorMessage, style = MaterialTheme.typography.bodySmall, color = colors.error)
        if (errorDetails.isNotBlank()) {
          Text(errorDetails, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
        }
      }
    }
  }
}

@Composable
private fun FingerprintScheduleDialog(
  dialog: FingerprintScheduleDialogState,
  profile: FingerprintProfileDto?,
  ready: Boolean,
  options: FingerprintOptionsDto?,
  onDismiss: () -> Unit,
  onToggle: (Boolean) -> Unit,
  onSelectInterval: (Int) -> Unit,
  onConfirm: () -> Unit,
  onReviewHold: (() -> Unit)?,
  onQuickRun: (() -> Unit)?
) {
  val colors = MaterialTheme.colorScheme
  val intervals = options?.intervalsMinutes.orEmpty().ifEmpty { listOf(360, 720, 1440, 10080) }
  val intervalIndex = intervals.indexOf(dialog.intervalMinutes).coerceAtLeast(0)
  val recipe = profile?.recipe ?: FingerprintRecipeDto()
  val cost = fingerprintScheduleCost(options, recipe, dialog.intervalMinutes)
  val currentlyEnabled = profile?.schedule?.enabled == true
  val blockedReason = profile?.scheduleBlockedReason
  val outdated = profile?.configRevision != dialog.baseRevision
  val cannotEnable = dialog.enabled && (!ready || blockedReason != null || profile == null ||
    profile.activeRunId != null || !profile.manualCheckReady ||
    profile.schedulePlans[dialog.intervalMinutes.toString()].isNullOrBlank())
  val errorMessage = dialog.error
  val errorDetails = listOfNotNull(
    dialog.errorCode?.let { "错误代码：$it" },
    dialog.retryAfterSeconds?.takeIf { it > 0 }?.let { "建议等待：$it 秒" }
  ).joinToString(" · ")
  val confirmLabel = when {
    dialog.busy -> "正在保存…"
    dialog.enabled -> "保存并启用"
    currentlyEnabled -> "保存并暂停"
    else -> "保存（保持关闭）"
  }
  FormDialog(
    onDismissRequest = onDismiss,
    title = "定时检查",
    subtitle = profile?.let { "${it.name} · ${fingerprintHost(it.baseUrl)}" } ?: dialog.profileId,
    confirmText = confirmLabel,
    onConfirm = if (dialog.busy || outdated || cannotEnable) null else onConfirm,
    dismissText = "关闭"
  ) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
      if (outdated) Text("配置已更新或删除，请关闭后重新确认。", color = colors.error)
      else if (dialog.enabled && !ready) Text("Hub 状态未就绪，请刷新后重试。", color = colors.warning)
      else if (dialog.enabled && profile?.activeRunId != null) Text("请等待当前检查结束再启用定时。", color = colors.warning)
      SwitchRow(
        checked = dialog.enabled,
        onCheckedChange = onToggle,
        label = "启用定时检查（独立授权）",
        showLabel = true,
        enabled = !dialog.busy
      )
      Text("间隔", style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
      OptionGroup(
        options = intervals.map { fingerprintIntervalLabel(it) },
        selectedIndex = intervalIndex,
        onSelect = { index ->
          intervals.getOrNull(index)?.let(onSelectInterval)
        },
        scrollable = intervals.size > 4
      )
      FingerprintFieldRow(
        "当前计划下次运行",
        fingerprintNextSlotText(profile?.schedule?.dueAt ?: profile?.schedule?.nextSlotAt)
      )
      Text(
        "最坏情况：${cost.summary()}",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      Text(
        "可能产生费用。应用关闭后 Hub 仍会按计划运行，定时与手动检查共用 24 小时预算。",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      Text(
        "提醒只在应用内的提醒收件箱显示，不发送系统通知、邮件或外部推送。",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      profile?.schedule?.pauseReason?.takeIf { it.isNotBlank() }?.let { reason ->
        Text(
          "当前暂停原因：${fingerprintOutcomeLabel(reason)}",
          style = MaterialTheme.typography.bodySmall,
          color = colors.warning
        )
      }
      profile?.schedule?.lastSkip?.takeIf { it.isNotBlank() }?.let { skip ->
        Text(
          "上次跳过原因：${fingerprintOutcomeLabel(skip)}",
          style = MaterialTheme.typography.bodySmall,
          color = colors.warning
        )
      }
      if (blockedReason != null) {
        Text(
          "启用前提：${fingerprintScheduleBlockedReasonLabel(blockedReason)}",
          style = MaterialTheme.typography.bodySmall,
          color = colors.warning
        )
      } else if (profile != null && !profile.manualCheckReady) {
        Text(
          "启用前需要在当前配置下完成一次成功的手动检查。",
          style = MaterialTheme.typography.bodySmall,
          color = colors.warning
        )
      }
      if (errorMessage != null) {
        Text(errorMessage, style = MaterialTheme.typography.bodySmall, color = colors.error)
        if (errorDetails.isNotBlank()) {
          Text(errorDetails, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
        }
      }
      if (onQuickRun != null) {
        val quickRun = onQuickRun
        ActionButton(
          label = "先完成一次手动检查",
          onClick = { quickRun.invoke() },
          variant = ActionStyle.Subtle,
          enabled = !dialog.busy && profile?.activeRunId == null
        )
      }
      if (onReviewHold != null) {
        val reviewHold = onReviewHold
        ActionButton(
          label = "复核来源冷却限制",
          onClick = { reviewHold.invoke() },
          variant = ActionStyle.Outline,
          enabled = !dialog.busy
        )
      }
    }
  }
}

@Composable
private fun FingerprintReferenceDialog(
  profile: FingerprintProfileDto,
  runs: List<FingerprintRunDto>,
  runsLoading: Boolean,
  busy: Boolean,
  onDismiss: () -> Unit,
  onLoadCandidates: (() -> Unit)?,
  onPin: (List<String>) -> Unit
) {
  val colors = MaterialTheme.colorScheme
  var firstId by rememberSaveable(profile.id, profile.evidenceRevision) { mutableStateOf<String?>(null) }
  var secondId by rememberSaveable(profile.id, profile.evidenceRevision) { mutableStateOf<String?>(null) }
  val candidates = fingerprintEligibleReferenceRuns(runs, profile)
  val selectedIds = listOfNotNull(firstId, secondId).filter { id ->
    candidates.any { it.id == id }
  }
  val ready = fingerprintReferenceSelectionReady(selectedIds, candidates)
  FormDialog(
    onDismissRequest = onDismiss,
    title = "固定行为引用",
    subtitle = "${profile.name} · 当前引用：${profile.referenceId?.take(8)?.plus("…") ?: "未固定"}",
    confirmText = if (busy) "正在保存…" else if (selectedIds.size == 2) "固定引用" else "选择两次运行",
    onConfirm = if (busy || !ready) null else {
      {
        onPin(selectedIds)
      }
    },
    dismissText = "关闭"
  ) {
    Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
      Text(
        "引用只比较两次符合条件的已完成手动对比检查中稳定的选择答案，不发起任何网络请求；固定引用不会自动确认名称差异。",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
      if (profile.referenceId != null) {
        ActionButton(
          label = "解除当前引用",
          onClick = { onPin(emptyList()) },
          variant = ActionStyle.Outline,
          enabled = !busy
        )
      }
      Text(
        "已选择 ${selectedIds.size}/2 · 候选 ${candidates.size} 条（需同配置、手动、已完成、对比测试、名称可接受）",
        style = MaterialTheme.typography.labelSmall,
        color = colors.onSurfaceVariant
      )
      if (runsLoading) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s)) {
          Busy(size = 14.dp, strokeWidth = 2.dp)
          Text("正在读取运行历史…", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
        }
      } else if (candidates.isEmpty()) {
        Text(
          "历史中还没有足够的候选运行。需要两次已完成的当前计划手动对比检查。",
          style = MaterialTheme.typography.bodySmall,
          color = colors.warning
        )
      } else {
        candidates.forEachIndexed { index, run ->
          val checked = run.id == firstId || run.id == secondId
          DataRow(
            primary = "${run.queuedAt?.let { formatIsoCompact(it) } ?: "未知时间"} · 有效 ${run.valid}/${run.planned}",
            secondary = "名称 ${fingerprintIdentityLabel(run.identity)} · ${fingerprintRecipeLabel(run.recipe.id)} · ${run.id.take(8)}…",
            leading = { SelectionCheck(checked = checked) },
            selected = checked,
            dividerAbove = index > 0,
            onClick = {
              if (run.id == firstId) {
                firstId = null
              } else if (run.id == secondId) {
                secondId = null
              } else if (firstId !in selectedIds) {
                firstId = run.id
              } else {
                secondId = run.id
              }
            }
          )
        }
      }
      if (!runsLoading && onLoadCandidates != null) {
        ActionButton(
          label = "加载该配置的已完成手动历史",
          onClick = onLoadCandidates,
          variant = ActionStyle.Subtle,
          enabled = !busy
        )
      }
    }
  }
}
