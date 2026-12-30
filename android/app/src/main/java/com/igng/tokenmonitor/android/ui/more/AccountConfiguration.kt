package com.igng.tokenmonitor.android.ui.more

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.AccountPanel
import com.igng.tokenmonitor.android.ui.AccountPanelControls
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.theme.*

@Composable
internal fun probeStatus(value: String?) = stringResource(when (value) {
  "degraded" -> R.string.directory_degraded
  "disabled" -> R.string.directory_disabled
  "expired" -> R.string.directory_expired
  "match", "expected" -> R.string.probe_expected
  "mismatch", "unexpected" -> R.string.probe_unexpected
  "accepted_alias" -> R.string.probe_accepted_alias
  "running" -> R.string.probe_running
  "failed" -> R.string.probe_failed
  else -> R.string.probe_unknown
})

@Composable
internal fun FingerprintSummary(account: HubAccountDto) {
  if (!account.managed) {
    if (account.modelChecks.isEmpty()) Text(stringResource(R.string.probe_unknown))
    account.modelChecks.forEach { check -> DataRow(check.requestedModel, trailingPrimary = probeStatus(check.status)) }
    return
  }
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

private object NativeAccountControls : AccountPanelControls {
  @Composable override fun Section(content: @Composable () -> Unit) {
    AppCard { content() }
  }

  @Composable override fun Line(label: String, detail: String?) {
    DataRow(label, secondary = detail)
  }

  @Composable override fun Button(label: String, enabled: Boolean, primary: Boolean, click: () -> Unit) {
    ActionButton(label, click, enabled = enabled, filledWidth = primary,
      variant = if (primary) ActionStyle.Filled else ActionStyle.Quiet)
  }

  @Composable override fun Field(label: String, value: String, secure: Boolean, change: (String) -> Unit) {
    FormField(value, change, label, isPassword = secure)
  }

  @Composable override fun Toggle(label: String, checked: Boolean, enabled: Boolean, change: (Boolean) -> Unit) {
    SwitchRow(checked, change, enabled = enabled, label = label, showLabel = true)
  }

  @Composable override fun Picker(label: String, choices: List<String>, index: Int, change: (Int) -> Unit) {
    Text(label)
    OptionGroup(choices, index, change)
  }

  @Composable override fun Confirm(title: String, detail: String, accept: String, cancel: () -> Unit, confirm: () -> Unit) {
    FormDialog(onDismissRequest = cancel, title = title, confirmText = accept, dismissText = stringResource(R.string.probe_cancel),
      onConfirm = { cancel(); confirm() }) { Text(detail) }
  }

  @Composable override fun Quota(limits: LimitProviderDto) = AccountLimitDetailsBody(limits)

  @Composable override fun Alerts(id: String, state: HubUiState, vm: HubViewModel) = AccountWarnings(id, state, vm)
}

@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@Composable
internal fun AccountSheet(account: HubAccountDto, state: HubUiState, vm: HubViewModel) {
  val busy by rememberUpdatedState(state.accountBusy)
  val sheet = androidx.compose.material3.rememberModalBottomSheetState(skipPartiallyExpanded = true,
    confirmValueChange = { !busy || it != androidx.compose.material3.SheetValue.Hidden })
  androidx.compose.material3.ModalBottomSheet(onDismissRequest = vm::closeAccountEditor, sheetState = sheet) {
    Text(account.displayTitle(), Modifier.padding(horizontal = Space.l), style = MaterialTheme.typography.titleLarge)
    NativeAccountControls.AccountPanel(account, state, vm, vm::closeAccountEditor)
  }
}
