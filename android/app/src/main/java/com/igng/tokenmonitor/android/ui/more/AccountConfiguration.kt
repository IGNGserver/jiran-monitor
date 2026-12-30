package com.igng.tokenmonitor.android.ui.more

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.AccountNotifications
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import com.igng.tokenmonitor.android.ui.theme.*

@Composable
internal fun probeStatus(value: String?) = stringResource(when (value) {
  "expected" -> R.string.probe_expected
  "unexpected" -> R.string.probe_unexpected
  "accepted_alias" -> R.string.probe_accepted_alias
  "running" -> R.string.probe_running
  "failed" -> R.string.probe_failed
  else -> R.string.probe_unknown
})

@Composable
internal fun FingerprintSummary(account: HubAccountDto) {
  val summary = account.fingerprint
  val result = if (account.fingerprintProbeEnabled) probeStatus(summary?.lastStatus) else stringResource(R.string.probe_off)
  Text(listOfNotNull(stringResource(R.string.probe_fingerprint), result,
    summary?.lastRunAt?.let { formatRelativeTime(it) }).joinToString(" · "))
  account.fingerprintConfig?.models.orEmpty().forEach { model ->
    val status = summary?.models?.firstOrNull { it.requestedModel == model.requestedModel }?.status
    Row(Modifier.fillMaxWidth().padding(vertical = Space.xs)) {
      Text(model.requestedModel, Modifier.weight(1f))
      val colors = MaterialTheme.colorScheme
      Text(probeStatus(status), Modifier.background(
        if (status == "unexpected") colors.errorContainer else colors.secondaryContainer, CircleShape
      ).padding(horizontal = Space.s, vertical = Space.xs),
        color = if (status == "unexpected") colors.onErrorContainer else colors.onSecondaryContainer,
        style = MaterialTheme.typography.labelMedium)
    }
  }
}

@Composable
internal fun AccountWarnings(id: String, state: HubUiState, vm: HubViewModel) {
  val context = LocalContext.current.applicationContext
  state.accountAlerts.filter { it.accountId == id }.forEach { alert ->
    Text(stringResource(R.string.probe_warning), color = MaterialTheme.colorScheme.error)
    ActionButton(stringResource(R.string.probe_ack), {
      vm.acknowledgeAccountAlert(alert.alertId) {
        androidx.core.app.NotificationManagerCompat.from(context).cancel(alert.alertId, 1)
      }
    }, enabled = alert.alertId !in state.acknowledgingAlerts, variant = ActionStyle.Outline)
  }
}

@Composable
internal fun AccountConfiguration(
  id: String, state: HubUiState, vm: HubViewModel, back: () -> Unit, home: () -> Unit
) {
  val owner = state.authorization?.let { it.authenticated && it.capabilities.hubAccounts != false } == true
  val supported = state.authorization.supportsAccountProbes
  val account = state.accounts.firstOrNull { it.id == id }
  val scroll = rememberScrollState()
  val editing = state.accountEditorTarget == id
  fun reload() {
    if (owner && validAccountId(id)) {
      vm.refreshAccounts()
      if (supported) vm.refreshAccountRuns(id)
    }
  }
  LaunchedEffect(id, owner, supported) { reload() }
  Column(Modifier.fillMaxSize()) {
    DetailBar(account?.displayTitle() ?: stringResource(R.string.probe_configure), onBack = back,
      onHome = home, scrolled = rememberScrolledFlag(scroll), actions = {
        IconAction(Symbols.ArrowSync, stringResource(R.string.probe_reload), ::reload)
      })
    Column(Modifier.fillMaxSize().verticalScroll(scroll).padding(Space.l),
      verticalArrangement = Arrangement.spacedBy(Space.m)) content@{
      if (state.accountsLoading || state.accountBusy) Busy()
      state.accountsError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      if (state.management == ManagementCapabilities.Failed) {
        ManagementStatus(state.management, vm::retryManagementCapabilities)
      }
      if (!owner || account == null) {
        if (!state.accountsLoading && state.management is ManagementCapabilities.Ready) {
          Text(stringResource(if (owner) R.string.probe_empty else R.string.probe_signin))
        }
        return@content
      }
      AppCard {
        AccountWarnings(id, state, vm)
        SwitchRow(account.enabled, {
          vm.saveAccount(id, account.provider, account.name, account.label, it, null)
        }, enabled = !state.accountBusy, label = stringResource(R.string.probe_enabled), showLabel = true)
        ActionButton(stringResource(R.string.probe_credentials), { vm.openAccountEditor(id) }, enabled = !state.accountBusy)
        if (supported) NotificationPermission()
      }
      if (supported) ProbeEditor(account, state, vm)
      else AppCard { QuotaPreview(account, state, vm) }
    }
  }
  if (editing && owner && account != null) CredentialEditor(account, state, vm)
}

@Composable
private fun NotificationPermission() {
  val context = LocalContext.current
  var needed by remember { mutableStateOf(AccountNotifications.needsPermission(context)) }
  val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { needed = !it }
  if (needed) ActionButton(stringResource(R.string.probe_notify_enable), {
    permission.launch(Manifest.permission.POST_NOTIFICATIONS)
  }, variant = ActionStyle.Quiet)
}

@Composable
private fun QuotaPreview(account: HubAccountDto, state: HubUiState, vm: HubViewModel) {
  account.limits?.let { AccountLimitDetailsBody(it) } ?: Text(stringResource(R.string.probe_no_quota))
  ActionButton(stringResource(R.string.probe_refresh), { vm.refreshAccountQuota(account.id) },
    enabled = account.enabled && !state.accountBusy, variant = ActionStyle.Subtle)
}

private enum class Consent { Quota, Fingerprint, Save }

@Composable
private fun ProbeEditor(account: HubAccountDto, state: HubUiState, vm: HubViewModel) {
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
  AppCard {
    Text("Hub 上次确认的状态，$actual")
    feedback?.let { Text(it) }
    status?.let { Text(it) }
    SwitchRow(draft.quota, { change(Consent.Quota, it) }, label = stringResource(R.string.probe_quota), showLabel = true)
    QuotaPreview(account, state, vm)
  }
  AppCard {
    SwitchRow(draft.fingerprint, { change(Consent.Fingerprint, it) },
      label = stringResource(R.string.probe_fingerprint), showLabel = true)
    if (draft.fingerprint) {
      if (draft.provider == "codex") {
        Text(stringResource(R.string.probe_protocol) + " · codex_cli")
      } else {
        Text(stringResource(R.string.probe_protocol))
        ProbeDraft.protocols.forEach { protocol ->
          ChoiceRow(protocol == config.protocol, { update(config.copy(protocol = protocol)) }, protocol)
        }
        FormField(config.baseUrl, { update(config.copy(baseUrl = it.trim())) },
          stringResource(R.string.probe_base))
        SwitchRow(config.allowPrivateNetwork, { update(config.copy(allowPrivateNetwork = it)) },
          label = stringResource(R.string.probe_private), showLabel = true)
      }
    }
  }
  if (draft.fingerprint) {
    AppCard {
      Text(stringResource(R.string.probe_models) + " · " + config.models.size + "/10")
      config.models.forEach { model ->
        DataRow(model.requestedModel, secondary = (listOf(model.expectedModel) + model.acceptedAliases).joinToString(", "),
          trailing = {
            ActionButton(stringResource(R.string.probe_delete), {
              update(config.copy(models = config.models - model))
            }, variant = ActionStyle.Quiet)
          })
      }
      if (config.models.size < 10) {
        if (account.provider == "codex") ProbeDraft.presets.forEach { preset ->
          ActionButton("+ $preset", { draft.add(preset)?.let { set(edit.copy(draft = it)) } }, variant = ActionStyle.Subtle,
            enabled = !unadded && config.models.none { it.requestedModel == preset })
        }
        FormField(edit.name, { set(edit.copy(name = it, invalid = false)) }, stringResource(R.string.probe_model))
        FormField(edit.expected, { set(edit.copy(expected = it, invalid = false)) }, stringResource(R.string.probe_expected_model))
        FormField(edit.aliases, { set(edit.copy(aliases = it, invalid = false)) }, stringResource(R.string.probe_aliases))
        ActionButton(stringResource(R.string.probe_add_model), {
          val updated = draft.add(edit.name, edit.expected, edit.aliases)
          set(if (updated == null) edit.copy(invalid = true) else ProbeEdit(initial, updated))
        })
      }
    }
    AppCard {
      ProbeScheduleEditor(config.schedule) { update(config.copy(schedule = it)) }
    }
  }
  AppCard {
    if (!edit.stopping && (!valid || edit.invalid)) Text(stringResource(R.string.probe_invalid), color = MaterialTheme.colorScheme.error)
    ActionButton(stringResource(R.string.probe_save), { change(Consent.Save, draft.quota || draft.fingerprint) },
      enabled = valid && !state.accountBusy && !state.accountsLoading)
    if (dirty) ActionButton(stringResource(R.string.probe_discard), { set(null) }, variant = ActionStyle.Quiet)
    ActionButton(stringResource(R.string.probe_run), { confirmRun = true }, enabled = canRun)
  }
  AppCard {
    Text(stringResource(R.string.probe_history), style = MaterialTheme.typography.titleMedium)
    val runs = state.accountRuns[account.id].orEmpty()
    if (runs.isEmpty()) Text(stringResource(R.string.probe_unknown))
    runs.forEach { run ->
      DataRow(run.requestedModel, secondary = listOf(run.reportedModel, formatRelativeTime(run.startedAt))
        .filter { it.isNotBlank() }.joinToString(" · "), trailingPrimary = probeStatus(run.status))
    }
  }
  pending?.let { action ->
    FormDialog(onDismissRequest = { pending = null }, title = stringResource(R.string.probe_disclaimer),
      confirmText = if (!version.isNullOrBlank()) stringResource(R.string.probe_accept) else null,
      dismissText = stringResource(R.string.probe_cancel), onConfirm = {
        if (!version.isNullOrBlank()) {
          change(action, true, draft.copy(accepted = version))
        }
        pending = null
      }) {
      Text(if (version.isNullOrBlank()) stringResource(R.string.probe_error)
        else stringResource(R.string.probe_risk) + "\n" + version)
    }
  }
  if (confirmRun && canRun) {
    val models = config.models.map { it.requestedModel }
    FormDialog(onDismissRequest = { confirmRun = false }, title = stringResource(R.string.probe_run),
      confirmText = stringResource(R.string.probe_run), dismissText = stringResource(R.string.probe_cancel),
      onConfirm = { confirmRun = false; vm.runConfirmedProbe(account.id, models) }) {
      Text(stringResource(R.string.probe_confirm) + "\n" + models.joinToString(", "))
    }
  }
}

@Composable
private fun ProbeScheduleEditor(schedule: ProbeSchedule, update: (ProbeSchedule) -> Unit) {
  SwitchRow(schedule.enabled, { update(schedule.copy(enabled = it)) },
    label = stringResource(R.string.probe_schedule), showLabel = true)
  if (!schedule.enabled) return
  val daily = schedule.mode == "daily_time"
  OptionGroup(listOf(stringResource(R.string.probe_interval), stringResource(R.string.probe_daily)),
    if (daily) 1 else 0, { update(schedule.copy(mode = if (it == 1) "daily_time" else "interval",
      timeOfDay = schedule.timeOfDay ?: "09:00")) })
  if (daily) {
    FormField(schedule.timeOfDay.orEmpty(), { update(schedule.copy(timeOfDay = it)) }, "HH:MM")
    FormField(schedule.timeZone, { update(schedule.copy(timeZone = it)) }, stringResource(R.string.probe_zone))
  } else {
    OptionGroup(listOf(R.string.probe_every_360, R.string.probe_every_720, R.string.probe_every_1440,
      R.string.probe_every_10080).map { stringResource(it) }, ProbeDraft.intervals.indexOf(schedule.intervalMinutes),
      { update(schedule.copy(intervalMinutes = ProbeDraft.intervals[it])) }, scrollable = true)
  }
  Text(stringResource(R.string.probe_confirm), style = MaterialTheme.typography.bodySmall)
}
