package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.*
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.basic.*
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.theme.MochiTheme

import android.Manifest
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.core.app.NotificationManagerCompat
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.components.formatRelativeTime
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import com.igng.tokenmonitor.android.ui.more.displayTitle
import com.igng.tokenmonitor.android.ui.more.probeStatus

@Composable
internal fun AccountAlerts(id: String, state: HubUiState, vm: HubViewModel) {
  val context = LocalContext.current.applicationContext
  state.accountAlerts.filter { it.accountId == id }.forEach { alert ->
    MochiListRow(stringResource(R.string.probe_ack), subtitle = stringResource(R.string.probe_warning),
      enabled = alert.alertId !in state.acknowledgingAlerts,
      onClick = {
        vm.acknowledgeAccountAlert(alert.alertId) { NotificationManagerCompat.from(context).cancel(alert.alertId, 1) }
      })
  }
}

@Composable
private fun NotificationPermission() {
  val context = LocalContext.current
  var needed by remember { mutableStateOf(AccountNotifications.needsPermission(context)) }
  val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { needed = !it }
  if (needed) MochiListRow(stringResource(R.string.probe_notify_enable),
    onClick = { permission.launch(Manifest.permission.POST_NOTIFICATIONS) })
}

@Composable
internal fun AccountDetail(
  id: String, s: HubUiState, vm: HubViewModel, back: Boolean = true, onUnavailable: (() -> Unit)? = null
) {
  val owner = s.canManageAccounts && validAccountId(id)
  val probes = s.authorization.supportsAccountProbes
  val account = s.accounts.firstOrNull { it.id == id && owner }
  val editing = s.accountEditorTarget == id
  fun reload() {
    if (owner) {
      vm.refreshAccounts()
      if (probes && account != null) vm.refreshAccountRuns(id)
    }
  }
  LaunchedEffect(id, owner) { if (owner) vm.refreshAccounts() }
  LaunchedEffect(id, probes, account != null) {
    if (probes && account != null) vm.refreshAccountRuns(id)
  }
  if (account == null) {
    LaunchedEffect(s.management, s.accountsLoaded, s.accountsLoading, s.accountsError, id) {
      if (s.management is ManagementCapabilities.Ready &&
        (!owner || (s.accountsLoaded && !s.accountsLoading))) onUnavailable?.invoke()
    }
    Page(stringResource(R.string.probe_configure), back = back) {
      item {
        when {
          s.accountsLoading -> MochiActivityIndicator()
          s.accountsError != null -> Failure(s.accountsError, ::reload)
          else -> AccountUnavailable(s, vm)
        }
      }
    }
    return
  }
  if (editing) {
    val close = vm::closeAccountEditor
    BackHandler { if (!s.accountBusy) close() }
    AccountEditor(account, s, vm, close)
    return
  }
  Page(account.displayTitle(), back = back, actions = {
    MochiBarButton("刷新", ::reload, enabled = !s.accountBusy, navId = "reload")
  }) {
    if (s.accountsLoading || s.accountBusy) item { MochiActivityIndicator() }
    s.accountsError?.let { item { Failure(it, ::reload) } }
    item {
      MochiListSection {
        if (probes) AccountAlerts(id, s, vm)
        SwitchSetting(stringResource(R.string.probe_enabled), account.enabled, enabled = !s.accountBusy) {
          vm.saveAccount(id, account.provider, account.name, account.label, it, null)
        }
        MochiListRow(stringResource(R.string.probe_credentials), enabled = !s.accountBusy && s.accountEditorTarget == null, chevron = true,
          onClick = { vm.openAccountEditor(id) })
        if (probes) NotificationPermission()
      }
    }
    if (probes) item(key = "probes/$id") { ProbeSettings(account, s, vm) }
    else item { MochiListSection { QuotaPreview(account, s, vm) } }
  }
}

@Composable
private fun QuotaPreview(a: HubAccountDto, s: HubUiState, vm: HubViewModel) {
  a.limits?.let { QuotaDetails(it) } ?: MochiListRow(stringResource(R.string.probe_no_quota))
  MochiListRow(stringResource(R.string.probe_refresh), enabled = a.enabled && !s.accountBusy,
    onClick = { vm.refreshAccountQuota(a.id) })
}

private enum class Consent { Quota, Fingerprint, Save }

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun ProbeSettings(account: HubAccountDto, state: HubUiState, vm: HubViewModel) {
  val version = state.authorization?.capabilities?.disclaimerVersion
  val initial = remember(account) { ProbeDraft(account) }
  val edit = state.probeEdits[account.id] ?: ProbeEdit(initial)
  fun set(next: ProbeEdit?) = vm.updateProbeEdit(account.id, next)
  val draft = edit.draft
  var pending by remember(account.id, version, initial) { mutableStateOf<Consent?>(null) }
  var confirmRun by remember(account.id, initial) { mutableStateOf(false) }
  val unadded = edit.unadded
  val config = draft.config
  val dirty = edit.dirty
  val valid = edit.valid && edit.baseline == initial
  val canRun = valid && !state.accountsLoading && !dirty && account.enabled && draft.fingerprint && draft.patch(version) != null && !state.accountBusy
  fun change(action: Consent, enabled: Boolean, current: ProbeDraft = draft) {
    if (enabled && current.needsConsent(version) && !(action == Consent.Save && edit.stopping)) {
      pending = action
      return
    }
    when (action) {
      Consent.Quota -> set(edit.copy(draft = current.copy(quota = enabled)))
      Consent.Fingerprint -> set(edit.copy(draft = current.copy(fingerprint = enabled)))
      Consent.Save -> vm.saveProbes(account.id, edit.copy(draft = current))
    }
  }
  fun update(next: ProbeConfig) = set(edit.copy(draft = draft.copy(config = next)))
  val feedback = state.probeFeedback[account.id]
  val status = when {
    state.accountBusy -> "正在提交，请等待 Hub 确认。"
    edit.baseline != initial -> "Hub 配置已变化，请放弃草稿并核对最新设置。"
    edit.stopping -> "停用尚未提交。保存时仅停用所选功能，其他未保存的更改将放弃。"
    dirty -> "更改尚未保存。"
    else -> null
  }
  val actual = when {
    !account.fingerprintProbeEnabled -> "指纹探测已关闭"
    !account.enabled -> "账户已停用"
    initial.config.schedule.enabled -> "自动探测已开启"
    else -> "自动探测已关闭"
  }
  Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
    Text("Hub 上次确认的状态，$actual")
    feedback?.let { Text(it) }
    status?.let { Text(it) }
    MochiListSection {
      SwitchSetting(stringResource(R.string.probe_quota), draft.quota) { change(Consent.Quota, it) }
      QuotaPreview(account, state, vm)
    }
    MochiListSection {
      SwitchSetting(stringResource(R.string.probe_fingerprint), draft.fingerprint) { change(Consent.Fingerprint, it) }
      if (draft.fingerprint) {
        if (draft.provider == "codex") MochiListRow(stringResource(R.string.probe_protocol), value = "codex_cli")
        else {
          val protocols = ProbeDraft.protocols
          MochiListPickerRow(stringResource(R.string.probe_protocol), protocols.toImmutableList(),
            protocols.indexOf(config.protocol), { update(config.copy(protocol = protocols[it])) })
          MochiTextField(config.baseUrl, { update(config.copy(baseUrl = it.trim())) },
            placeholder = stringResource(R.string.probe_base))
          SwitchSetting(stringResource(R.string.probe_private), config.allowPrivateNetwork) {
            update(config.copy(allowPrivateNetwork = it))
          }
        }
      }
    }
    if (draft.fingerprint) {
      MochiListSection(header = stringResource(R.string.probe_models) + " (" + config.models.size + "/10)") {
        config.models.forEach { model ->
          MochiListRow(model.requestedModel, subtitle = (listOf(model.expectedModel) + model.acceptedAliases).joinToString(", "),
            trailing = { MochiButton(onClick = { update(config.copy(models = config.models - model)) }) {
              Text(stringResource(R.string.probe_delete))
            } })
        }
        if (config.models.size < 10) {
          if (account.provider == "codex") ProbeDraft.presets.forEach { preset ->
            MochiListRow("+ $preset", enabled = !unadded && config.models.none { it.requestedModel == preset },
              onClick = { draft.add(preset)?.let { set(edit.copy(draft = it)) } })
          }
          MochiTextField(edit.name, { set(edit.copy(name = it, invalid = false)) }, placeholder = stringResource(R.string.probe_model))
          MochiTextField(edit.expected, { set(edit.copy(expected = it, invalid = false)) }, placeholder = stringResource(R.string.probe_expected_model))
          MochiTextField(edit.aliases, { set(edit.copy(aliases = it, invalid = false)) }, placeholder = stringResource(R.string.probe_aliases))
          MochiListRow(stringResource(R.string.probe_add_model), onClick = {
            val next = draft.add(edit.name, edit.expected, edit.aliases)
            set(if (next == null) edit.copy(invalid = true) else ProbeEdit(initial, next))
          })
        }
      }
      Schedule(config.schedule) { update(config.copy(schedule = it)) }
    }
    if (!edit.stopping && (edit.invalid || !valid)) Text(stringResource(R.string.probe_invalid), style = MochiTheme.textStyles.subhead)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      MochiButton(onClick = { change(Consent.Save, draft.quota || draft.fingerprint) },
        enabled = valid && !state.accountBusy && !state.accountsLoading) { Text(stringResource(R.string.probe_save)) }
      if (dirty) MochiButton(onClick = { set(null) }, style = MochiButtonStyle.Tonal) {
        Text(stringResource(R.string.probe_discard))
      }
    }
    MochiListSection(header = stringResource(R.string.probe_history)) {
      MochiListRow(stringResource(R.string.probe_run), enabled = canRun, onClick = { confirmRun = true })
      val runs = state.accountRuns[account.id].orEmpty()
      if (runs.isEmpty()) MochiListRow(stringResource(R.string.probe_unknown))
      runs.forEach { run ->
        MochiListRow(run.requestedModel, value = probeStatus(run.status),
          subtitle = listOf(run.reportedModel, formatRelativeTime(run.startedAt)).filter { it.isNotBlank() }.joinToString("，"))
      }
    }
  }
  pending?.let { action ->
    if (version.isNullOrBlank()) {
      MochiDialog(visible = true, title = stringResource(R.string.probe_disclaimer),
        message = stringResource(R.string.probe_error), onDismissRequest = { pending = null },
        actions = persistentListOf(MochiDialogAction(stringResource(R.string.probe_cancel),
          MochiDialogActionRole.Cancel, onClick = { pending = null })))
    } else Confirm(stringResource(R.string.probe_disclaimer), stringResource(R.string.probe_risk) + "\n" + version,
      stringResource(R.string.probe_accept), { pending = null }, destructive = false) {
      change(action, true, draft.copy(accepted = version))
    }
  }
  if (confirmRun && canRun) {
    val models = config.models.map { it.requestedModel }
    Confirm(stringResource(R.string.probe_run), stringResource(R.string.probe_confirm) + "\n" + models.joinToString(", "),
      stringResource(R.string.probe_run), { confirmRun = false }) { vm.runConfirmedProbe(account.id, models) }
  }
}

@Composable
private fun Schedule(schedule: ProbeSchedule, update: (ProbeSchedule) -> Unit) {
  MochiListSection(footer = if (schedule.enabled) stringResource(R.string.probe_confirm) else null) {
    SwitchSetting(stringResource(R.string.probe_schedule), schedule.enabled) { update(schedule.copy(enabled = it)) }
    if (schedule.enabled) {
      val daily = schedule.mode == "daily_time"
      MochiSegmentedControl(if (daily) 1 else 0, {
        update(schedule.copy(mode = if (it == 1) "daily_time" else "interval", timeOfDay = schedule.timeOfDay ?: "09:00"))
      }, persistentListOf(stringResource(R.string.probe_interval), stringResource(R.string.probe_daily)))
      if (daily) {
        MochiTextField(schedule.timeOfDay.orEmpty(), { update(schedule.copy(timeOfDay = it)) }, placeholder = "HH:MM")
        MochiTextField(schedule.timeZone, { update(schedule.copy(timeZone = it)) }, placeholder = stringResource(R.string.probe_zone))
      } else {
        val options = listOf(R.string.probe_every_360, R.string.probe_every_720, R.string.probe_every_1440,
          R.string.probe_every_10080).map { stringResource(it) }.toImmutableList()
        MochiListPickerRow(stringResource(R.string.probe_interval), options, ProbeDraft.intervals.indexOf(schedule.intervalMinutes),
          { update(schedule.copy(intervalMinutes = ProbeDraft.intervals[it])) })
      }
    }
  }
}
