package com.igng.tokenmonitor.android.ui

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.components.formatRelativeTime
import com.igng.tokenmonitor.android.ui.more.AccountCredentials
import com.igng.tokenmonitor.android.ui.more.probeStatus

/** One editor for every Android presentation. The active toolkit owns every control. */
internal interface AccountPanelControls {
  @Composable fun Section(header: String? = null, footer: String? = null, content: @Composable () -> Unit)
  @Composable fun Line(label: String, detail: String?)
  @Composable fun Button(label: String, enabled: Boolean, primary: Boolean, click: () -> Unit)
  @Composable fun Field(label: String, value: String, secure: Boolean, change: (String) -> Unit)
  @Composable fun Toggle(label: String, checked: Boolean, enabled: Boolean, change: (Boolean) -> Unit)
  @Composable fun Picker(label: String, choices: List<String>, index: Int, change: (Int) -> Unit)
  @Composable fun Confirm(title: String, detail: String, accept: String, cancel: () -> Unit, confirm: () -> Unit)
  @Composable fun Quota(limits: LimitProviderDto)
  @Composable fun Alerts(id: String, state: HubUiState, vm: HubViewModel)
}

@Composable
internal fun accountNotice(code: String): String = stringResource(when (code) {
  "stale" -> R.string.directory_stale
  "low_quota" -> R.string.directory_low
  "degraded" -> R.string.directory_degraded
  else -> R.string.probe_unexpected
})

@Composable
private fun AccountPanelControls.Reported(checks: List<ReportedCheck>) {
  if (checks.isEmpty()) Line(stringResource(R.string.probe_unknown), null)
  for (check in checks) {
    val sample = check.samples?.let { stringResource(R.string.directory_samples, it) }
    val confidence = check.confidence?.let { stringResource(R.string.directory_confidence, (it * 100).toInt()) }
    Line(check.requestedModel + " · " + probeStatus(check.status),
      listOfNotNull(check.reportedModel?.takeIf { it.isNotBlank() }, check.checkedAt?.let { formatRelativeTime(it) },
        sample, confidence).joinToString(" · "))
  }
}

private enum class Consent { Quota, Fingerprint, Save }

@Composable
internal fun AccountPanelControls.AccountPanel(
  a: HubAccountDto,
  state: HubUiState,
  vm: HubViewModel,
  close: () -> Unit,
  headerContent: (@Composable () -> Unit)? = null,
  footerContent: (@Composable () -> Unit)? = null
) {
  if (state.accountEditorTarget != a.id || !state.authorization.canOpenAccounts) return
  val directory = state.authorization?.capabilities?.accountDirectory == true
  val probes = state.authorization.supportsAccountProbes
  val version = state.authorization?.capabilities?.disclaimerVersion
  val saved = remember(a) { ProbeDraft(a) }
  val edit = state.probeEdits[a.id] ?: ProbeEdit(saved)
  val draft = edit.draft
  val buffer = vm.accountDraft
  val initialPrefs = if (directory) a.preferences else AccountPreferences(alias = a.label.orEmpty())
  var prefs by remember(a.id) { mutableStateOf(buffer.preferences ?: initialPrefs) }
  var enabled by remember(a.id) { mutableStateOf(buffer.enabled ?: a.enabled) }
  var credentials by remember(a.id) { mutableStateOf(buffer.values) }
  var pending by remember(a.id, version, saved) { mutableStateOf<Consent?>(null) }
  var confirmRun by remember(a.id, saved) { mutableStateOf(false) }
  val busy = state.accountBusy
  val dirty = edit.dirty || prefs != initialPrefs || enabled != a.enabled || credentials.values.any { it.isNotBlank() }
  val valid = edit.baseline == saved && (edit.stopping || prefs.valid()) && (!edit.dirty || edit.valid)
  val canRun = valid && !dirty && !state.accountsLoading && !busy && a.enabled && a.canRun &&
    draft.fingerprint && draft.patch(version) != null
  fun preference(next: AccountPreferences) {
    if (busy) return
    prefs = next
    buffer.preferences = next
  }
  fun set(next: ProbeEdit) = vm.updateProbeEdit(a.id, next)
  fun change(action: Consent, value: Boolean, current: ProbeDraft = draft) {
    if (value && current.needsConsent(version) && !(action == Consent.Save && edit.stopping)) {
      pending = action
      return
    }
    when (action) {
      Consent.Quota -> set(edit.copy(draft = current.copy(quota = value)))
      Consent.Fingerprint -> set(edit.copy(draft = current.copy(fingerprint = value)))
      Consent.Save -> vm.saveAccountConfiguration(a.id, edit.copy(draft = current), prefs, enabled)
    }
  }

  Column(Modifier.fillMaxWidth().imePadding().verticalScroll(rememberScrollState()).padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(16.dp)) {
    headerContent?.invoke()
    if (busy) Line(stringResource(R.string.directory_saving), null)
    state.accountsError?.let { Line(it, null) }
    Section(header = "基本信息与偏好") {
      Alerts(a.id, state, vm)
      for (notice in a.alerts) Line(accountNotice(notice), null)
      Field(stringResource(R.string.directory_alias), prefs.alias, false) {
        if (it.length <= 64) preference(prefs.copy(alias = it))
      }
      if (directory) {
        Field(stringResource(R.string.directory_group), prefs.group, false) {
          if (it.length <= 64) preference(prefs.copy(group = it))
        }
        Field(stringResource(R.string.directory_note), prefs.note, false) {
          if (it.length <= 256) preference(prefs.copy(note = it))
        }
      }
      if (a.managed) {
        Toggle(stringResource(R.string.probe_enabled), enabled, !busy) {
          enabled = it
          buffer.enabled = it
        }
      } else Line(a.sourceName ?: stringResource(R.string.directory_source), stringResource(R.string.directory_external))
    }
    if (a.canEditCredential) Credentials(a, state, vm, credentials, dirty) {
      credentials = it
      buffer.values = it
    }
    Section(header = "额度与探测") {
      if (a.managed && probes) {
        Toggle(stringResource(R.string.probe_quota), draft.quota, !busy) { change(Consent.Quota, it) }
        if (draft.quota && directory) {
          Field(stringResource(R.string.directory_quota_frequency),
            prefs.quotaIntervalMinutes.takeIf { it > 0 }?.toString().orEmpty(), false) {
            if (it.isEmpty() || (it.length <= 5 && it.all(Char::isDigit))) {
              preference(prefs.copy(quotaIntervalMinutes = it.toIntOrNull() ?: 0))
            }
          }
        }
      }
      a.limits?.let { Quota(it) } ?: Line(stringResource(R.string.probe_no_quota), null)
      if (a.managed) Button(stringResource(R.string.probe_refresh), a.enabled && !busy, false) {
        vm.refreshAccountQuota(a.id)
      }
    }
    if (a.managed && probes && (a.canRun || saved.fingerprint)) {
      Section(header = "模型指纹探测") {
        Toggle(stringResource(R.string.probe_fingerprint), draft.fingerprint,
          !busy && (draft.fingerprint || a.canRun)) { change(Consent.Fingerprint, it) }
      }
      if (draft.fingerprint && a.canRun) {
        ProbeModels(a, edit, state, vm, ::set)
        if (a.capabilities?.editSchedule != false) Section(header = "定时检查") {
          Schedule(draft.config.schedule, draft.config.models.size) {
            set(edit.copy(draft = draft.copy(config = draft.config.copy(schedule = it))))
          }
        }
      }
    } else if (!a.managed) Section(header = "模型指纹") {
      Line(stringResource(R.string.probe_fingerprint), stringResource(R.string.directory_external))
      Reported(a.modelChecks)
    }
    if (directory) Section(header = "通知偏好") {
      Toggle(stringResource(R.string.directory_mismatch), prefs.notifyMismatch, !busy) { preference(prefs.copy(notifyMismatch = it)) }
      Toggle(stringResource(R.string.directory_low), prefs.notifyLowQuota, !busy) { preference(prefs.copy(notifyLowQuota = it)) }
      Toggle(stringResource(R.string.directory_stale), prefs.notifyStale, !busy) { preference(prefs.copy(notifyStale = it)) }
      if (a.managed && probes && prefs.notifyMismatch) NotificationPermission()
    }
    if (!directory && probes) NotificationPermission()
    if (pending != null && version.isNullOrBlank()) Line(stringResource(R.string.probe_error), null)
    when {
      edit.baseline != saved -> Line(stringResource(R.string.directory_changed), null)
      edit.stopping -> Line(stringResource(R.string.directory_stop_only), null)
      !prefs.valid() -> Line(stringResource(R.string.directory_quota_frequency), null)
      edit.invalid || !valid -> Line(stringResource(R.string.probe_invalid), null)
    }
    Button(stringResource(R.string.probe_save), valid && dirty && !busy && !state.accountsLoading, true) {
      change(Consent.Save, edit.dirty && (draft.quota || draft.fingerprint))
    }
    Button(stringResource(if (dirty) R.string.probe_discard else R.string.directory_close), !busy, false, close)
    if (probes || !a.managed) Section(header = "检查记录") {
      Line(stringResource(R.string.probe_history), null)
      if (!a.managed) Reported(state.reportedHistory)
      else {
        if (a.canRun && draft.fingerprint) Button(stringResource(R.string.probe_run), canRun, false) { confirmRun = true }
        val runs = state.accountRuns[a.id].orEmpty()
        if (runs.isEmpty()) Line(stringResource(R.string.probe_unknown), null)
        runs.forEach { run ->
          Line(run.requestedModel + " · " + probeStatus(run.status),
            listOf(run.reportedModel, formatRelativeTime(run.startedAt)).filter { it.isNotBlank() }.joinToString(" · "))
        }
      }
    }
    footerContent?.invoke()
  }
  pending?.let { action ->
    if (!version.isNullOrBlank()) Confirm(stringResource(R.string.probe_disclaimer), stringResource(R.string.probe_risk) + "\n" + version,
      stringResource(R.string.probe_accept), { pending = null }) {
      change(action, true, draft.copy(accepted = version))
    }
  }
  if (confirmRun && canRun) {
    val models = draft.config.models.map { it.requestedModel }
    Confirm(stringResource(R.string.probe_run), stringResource(R.string.probe_confirm) + "\n" + models.joinToString(", "),
      stringResource(R.string.probe_run), { confirmRun = false }) { vm.runConfirmedProbe(a.id, models) }
  }
}

@Composable
private fun AccountPanelControls.NotificationPermission() {
  val context = LocalContext.current
  var needed by remember { mutableStateOf(AccountNotifications.needsPermission(context)) }
  val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { needed = !it }
  if (needed) Button(stringResource(R.string.probe_notify_enable), true, false) {
    permission.launch(Manifest.permission.POST_NOTIFICATIONS)
  }
}

@Composable
private fun AccountPanelControls.Credentials(
  account: HubAccountDto, state: HubUiState, vm: HubViewModel, fields: Map<String, String>, dirty: Boolean, update: (Map<String, String>) -> Unit
) {
  val oauth = account.provider in AccountCredentials.oauthProviders
  val uri = LocalUriHandler.current
  val session = state.oauthSession?.takeIf { it.provider == null || it.provider == account.provider }
  var paste by remember(session?.sessionId) { mutableStateOf(vm.accountDraft.paste) }
  var clear by remember { mutableStateOf(false) }
  var replacing by remember { mutableStateOf(fields.isNotEmpty()) }
  val enabled = !state.accountBusy && !dirty
  Section(header = stringResource(R.string.probe_credentials)) {
    Line(stringResource(R.string.probe_credentials), stringResource(when (account.credentialConfigured) {
      true -> R.string.probe_configured
      false -> R.string.probe_missing
      null -> R.string.probe_unverified
    }))
    if (oauth) {
      if (dirty) Line(stringResource(R.string.directory_save_first), null)
      Button(stringResource(if (session == null) R.string.directory_reauthorize else R.string.probe_restart), enabled, false) {
        paste = ""
        vm.clearAccountDraft()
        vm.startOAuth(account.provider)
      }
      session?.authUrl?.takeIf { it.startsWith("https://") }?.let { url ->
        Button(stringResource(R.string.probe_authorize), enabled, false) { uri.openUri(url) }
      }
      session?.sessionId?.takeIf { it.isNotBlank() }?.let { sid ->
        Field(stringResource(R.string.probe_callback), paste, true) { paste = it; vm.accountDraft.paste = it }
        Button(stringResource(R.string.probe_finish), enabled && paste.isNotBlank(), false) {
          vm.exchangeOAuth(sid, paste, null, null, account.id)
        }
      }
    } else if (!replacing) {
      Button(stringResource(R.string.directory_replace), !state.accountBusy, false) { replacing = true }
    } else {
      Line(stringResource(R.string.probe_secret_help), null)
      AccountCredentials.fieldsFor(account.provider).ifEmpty { AccountCredentials.fallbackFieldsFor(account.provider) }
        .forEach { option ->
          Field(option.resource?.let { stringResource(it) } ?: option.label, fields[option.key].orEmpty(),
            option.key !in setOf("adapter", "baseUrl", "endpoint", "region", "org", "project", "site", "enterpriseHost")) {
            if (!state.accountBusy) update(fields + (option.key to it))
          }
        }
    }
    if (account.credentialConfigured == true) Button(stringResource(R.string.probe_clear), enabled, false) { clear = true }
  }
  if (clear) Confirm(stringResource(R.string.probe_clear), stringResource(R.string.probe_reauth),
    stringResource(R.string.probe_clear), { clear = false }) { vm.clearAccountCredential(account.id) }
}

@Composable
private fun AccountPanelControls.ProbeModels(
  account: HubAccountDto, edit: ProbeEdit, state: HubUiState, vm: HubViewModel, set: (ProbeEdit) -> Unit
) {
  val draft = edit.draft
  val config = draft.config
  val canDiscover = account.canDiscover && state.authorization?.capabilities?.accountDirectory == true
  val available = state.accountCatalog?.models.orEmpty()
  val busy = state.accountBusy || state.catalogLoading
  var search by remember { mutableStateOf("") }
  var advanced by remember { mutableStateOf(false) }
  fun update(next: ProbeConfig) = set(edit.copy(draft = draft.copy(config = next)))
  fun add(model: String) {
    val next = draft.add(model)
    set(if (next == null) edit.copy(invalid = true) else ProbeEdit(edit.baseline, next))
  }
  LaunchedEffect(account.id, canDiscover) {
    if (canDiscover && state.accountCatalog == null && !state.catalogLoading) vm.refreshAccountModels(account.id)
  }
  Section(header = "探测模型") {
    Line(stringResource(R.string.probe_models), config.models.size.toString() + "/10")
    config.models.forEach { model ->
      val missing = available.isNotEmpty() && state.accountCatalog?.stale == false && model.requestedModel !in available
      Toggle(model.requestedModel + if (missing) " · " + stringResource(R.string.directory_not_listed) else "", true,
        !state.accountBusy) { update(config.copy(models = config.models - model)) }
    }
    if (canDiscover) {
      Button(stringResource(if (state.catalogLoading) R.string.directory_loading else R.string.directory_refresh_models),
        !busy, false) { vm.refreshAccountModels(account.id, force = true) }
      if (state.accountCatalog?.stale == true) Line(stringResource(R.string.directory_cached), null)
      else if (state.catalogUnavailable) Line(stringResource(R.string.directory_no_models), null)
    }
    if (config.models.size < 10) {
      if (available.isNotEmpty()) {
        Field(stringResource(R.string.directory_search), search, false) { search = it }
        val choices = available.filter { model ->
          model.contains(search.trim(), ignoreCase = true) && config.models.none { it.requestedModel == model }
        }
        var shown by remember(search, available) { mutableIntStateOf(8) }
        choices.take(shown).forEach { model ->
          Toggle(model, false, !busy && !edit.unadded) { add(model) }
        }
        if (shown < choices.size) Button(stringResource(R.string.directory_more), !busy, false) { shown += 16 }
      }
      if (account.canTypeModel && (!canDiscover || state.catalogUnavailable || edit.unadded ||
          (search.isNotBlank() && available.none { it.contains(search.trim(), ignoreCase = true) }))) {
        Field(stringResource(R.string.probe_model), edit.name, false) { set(edit.copy(name = it, invalid = false)) }
        Button(stringResource(R.string.probe_add_model), edit.name.isNotBlank() && !busy, false) { add(edit.name) }
      }
    }
    if (account.provider !in AccountCredentials.oauthProviders) {
      Button(stringResource(R.string.directory_advanced), !busy, false) { advanced = !advanced }
      if (advanced) {
        Picker(stringResource(R.string.probe_protocol), ProbeDraft.protocols,
          ProbeDraft.protocols.indexOf(config.protocol).coerceAtLeast(0)) { update(config.copy(protocol = ProbeDraft.protocols[it])) }
        Field(stringResource(R.string.probe_base), config.baseUrl, false) { update(config.copy(baseUrl = it.trim())) }
        Toggle(stringResource(R.string.probe_private), config.allowPrivateNetwork, !busy) {
          update(config.copy(allowPrivateNetwork = it))
        }
      }
    }
  }
}

@Composable
private fun AccountPanelControls.Schedule(schedule: ProbeSchedule, count: Int, update: (ProbeSchedule) -> Unit) {
  Toggle(stringResource(R.string.probe_schedule), schedule.enabled, true) { update(schedule.copy(enabled = it)) }
  if (!schedule.enabled) return
  val daily = schedule.mode == "daily_time"
  Picker(stringResource(R.string.probe_schedule),
    listOf(stringResource(R.string.probe_interval), stringResource(R.string.probe_daily)), if (daily) 1 else 0) {
    update(schedule.copy(mode = if (it == 1) "daily_time" else "interval", timeOfDay = schedule.timeOfDay ?: "09:00"))
  }
  if (daily) {
    Field("HH:MM", schedule.timeOfDay.orEmpty(), false) { update(schedule.copy(timeOfDay = it)) }
    Field(stringResource(R.string.probe_zone), schedule.timeZone, false) { update(schedule.copy(timeZone = it)) }
  } else {
    val presets = ProbeDraft.intervals
    var custom by rememberSaveable { mutableStateOf(schedule.intervalMinutes !in presets) }
    val options = listOf(R.string.probe_every_360, R.string.probe_every_720, R.string.probe_every_1440,
      R.string.probe_every_10080, R.string.directory_custom).map { stringResource(it) }
    Picker(stringResource(R.string.probe_interval), options,
      if (custom) presets.size else presets.indexOf(schedule.intervalMinutes).coerceAtLeast(0)) {
      custom = it == presets.size
      if (!custom) update(schedule.copy(intervalMinutes = presets[it]))
    }
    if (custom) {
      val units = listOf(1, 60, 1440)
      var unit by rememberSaveable { mutableIntStateOf(0) }
      val amount = schedule.intervalMinutes.takeIf { it > 0 }?.let { (it / units[unit]).toString() }.orEmpty()
      Field(stringResource(R.string.directory_interval), amount, false) { input ->
        if (input.length <= 5 && input.all(Char::isDigit)) {
          update(schedule.copy(intervalMinutes = (input.toIntOrNull() ?: 0) * units[unit]))
        }
      }
      Picker(stringResource(R.string.directory_units), listOf(R.string.directory_minutes, R.string.directory_hours,
        R.string.directory_days).map { stringResource(it) }, unit) { next ->
        val old = amount.toIntOrNull() ?: 0
        unit = next
        update(schedule.copy(intervalMinutes = old * units[next]))
      }
    }
  }
  val minutes = if (daily) 1440 else schedule.intervalMinutes
  if (minutes in 30..10080) Line(stringResource(R.string.directory_cost, count * 10080.0 / minutes),
    stringResource(R.string.probe_confirm))
}

/** Notification and style-handoff links can arrive before the first authenticated directory read. */
@Composable
internal fun AccountLink(id: String, state: HubUiState, vm: HubViewModel, backToList: () -> Unit) {
  val owner = state.authorization.canOpenAccounts
  val found = state.accounts.any { it.id == id }
  LaunchedEffect(id, owner, found) {
    if (owner && !found && !state.accountsLoading && !state.accountsLoaded) vm.refreshAccounts()
  }
  LaunchedEffect(id, state.management, owner, found, state.accountsLoaded, state.accountsError, state.accountBusy) {
    if (state.accountBusy) return@LaunchedEffect
    if (owner && validAccountId(id) && found) {
      vm.openAccountEditor(id)
      backToList()
    } else if (state.management !is com.igng.tokenmonitor.android.ui.core.ManagementCapabilities.Loading &&
      (!owner || state.accountsLoaded || state.accountsError != null)) {
      backToList()
    }
  }
}
