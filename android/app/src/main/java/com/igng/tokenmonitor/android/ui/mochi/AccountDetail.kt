package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.*
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.basic.*
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.theme.MochiTheme

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.core.app.NotificationManagerCompat
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.*
import com.igng.tokenmonitor.android.ui.more.displayTitle

@Composable
internal fun AccountAlerts(id: String, state: HubUiState, vm: HubViewModel) {
  val context = LocalContext.current.applicationContext
  state.accountAlerts.filter { it.accountId == id }.forEach { alert ->
    MochiListRow(
      stringResource(R.string.probe_ack),
      subtitle = stringResource(R.string.probe_warning),
      leadingStyle = MochiListLeadingStyle.Tile,
      leading = { MochiTileIcon("bell", MochiTheme.colorScheme.error) },
      enabled = alert.alertId !in state.acknowledgingAlerts,
      onClick = {
        vm.acknowledgeAccountAlert(alert.alertId) {
          NotificationManagerCompat.from(context).cancel(alert.alertId, 1)
        }
      }
    )
  }
}

private object MochiAccountControls : AccountPanelControls {
  @Composable override fun Section(content: @Composable () -> Unit) {
    MochiListSection { content() }
  }

  @Composable override fun Line(label: String, detail: String?) {
    MochiListRow(label, subtitle = detail)
  }

  @Composable override fun Button(label: String, enabled: Boolean, primary: Boolean, click: () -> Unit) {
    if (primary) MochiButton(onClick = click, enabled = enabled, modifier = Modifier.fillMaxWidth()) { Text(label) }
    else MochiListRow(label, enabled = enabled, onClick = click)
  }

  @Composable override fun Field(label: String, value: String, secure: Boolean, change: (String) -> Unit) {
    Column(Modifier.padding(horizontal = 12.dp, vertical = 6.dp)) {
      Text(label, style = MochiTheme.textStyles.subhead)
      MochiTextField(value, change, secure = secure, placeholder = label)
    }
  }

  @Composable override fun Toggle(label: String, checked: Boolean, enabled: Boolean, change: (Boolean) -> Unit) {
    SwitchSetting(label, checked, enabled, change)
  }

  @Composable override fun Picker(label: String, choices: List<String>, index: Int, change: (Int) -> Unit) {
    MochiListPickerRow(label, choices.toImmutableList(), index, change)
  }

  @Composable override fun Confirm(title: String, detail: String, accept: String, cancel: () -> Unit, confirm: () -> Unit) {
    com.igng.tokenmonitor.android.ui.mochi.Confirm(title, detail, accept, cancel, destructive = false, accept = confirm)
  }

  @Composable override fun Quota(limits: LimitProviderDto) = QuotaDetails(limits)

  @Composable override fun Alerts(id: String, state: HubUiState, vm: HubViewModel) = AccountAlerts(id, state, vm)
}

@Composable
internal fun AccountSheet(account: HubAccountDto, state: HubUiState, vm: HubViewModel) {
  val sheet = rememberSaveableMochiSheetState(listOf(MochiSheetDetent.Large))
  LaunchedEffect(account.id) { sheet.show() }
  MochiSheet(sheet, MochiSheetPresentation.Adaptive, onDismiss = {
    if (!state.accountBusy) vm.closeAccountEditor() else sheet.show()
  }) {
    MochiSheetHeader(account.displayTitle())
    MochiAccountControls.AccountPanel(account, state, vm, vm::closeAccountEditor)
  }
}
