package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.HubAccountDto
import com.igng.tokenmonitor.android.data.model.LimitProviderDto
import com.igng.tokenmonitor.android.data.model.canEditAccounts
import com.igng.tokenmonitor.android.ui.AccountPanel
import com.igng.tokenmonitor.android.ui.AccountPanelControls
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.HubViewModel
import com.igng.tokenmonitor.android.ui.more.displayTitle
import com.igng.tokenmonitor.android.ui.more.subtitle
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.basic.*
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.theme.MochiTheme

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
  @Composable override fun Section(header: String?, footer: String?, content: @Composable () -> Unit) {
    MochiListSection(header = header, footer = footer) { content() }
  }

  @Composable override fun Line(label: String, detail: String?) {
    MochiListRow(label, subtitle = detail)
  }

  @Composable override fun Button(label: String, enabled: Boolean, primary: Boolean, click: () -> Unit) {
    if (primary) {
      MochiButton(onClick = click, enabled = enabled, modifier = Modifier.fillMaxWidth()) { Text(label) }
    } else {
      MochiListRow(label, enabled = enabled, onClick = click)
    }
  }

  @Composable override fun Field(label: String, value: String, secure: Boolean, change: (String) -> Unit) {
    Column(Modifier.padding(horizontal = 12.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
      Text(label, style = MochiTheme.textStyles.footnote, color = MochiTheme.colorScheme.onSurfaceVariant)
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
internal fun AccountDetailBody(
  account: HubAccountDto,
  state: HubUiState,
  vm: HubViewModel,
  onClose: () -> Unit
) {
  val scheme = MochiTheme.colorScheme
  var confirmDelete by remember(account.id) { mutableStateOf(false) }
  val alertCount = state.accountAlerts.count { it.accountId == account.id }
  val statusTint = when {
    account.archived || !account.enabled -> scheme.onSurfaceVariant
    alertCount > 0 || account.lastError != null -> scheme.error
    else -> MochiSemantic.positive(scheme.isDark)
  }
  val statusText = when {
    alertCount > 0 -> "$alertCount 告警"
    account.archived -> stringResource(R.string.directory_archived_status)
    !account.enabled -> "已停用"
    account.lastError != null -> "异常"
    else -> account.status ?: "正常"
  }

  MochiAccountControls.AccountPanel(
    a = account,
    state = state,
    vm = vm,
    close = onClose,
    headerContent = {
      MochiListCard(modifier = Modifier.fillMaxWidth()) {
        Row(
          modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 14.dp),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
          MochiProviderBadge(providerId = account.provider, size = 42.dp)
          Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
              account.displayTitle(),
              style = MochiTheme.textStyles.titleMedium.copy(fontWeight = FontWeight.SemiBold),
              color = scheme.onSurface,
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
            Text(
              listOfNotNull(account.subtitle(), account.lastError).joinToString(" · "),
              style = MochiTheme.textStyles.footnote,
              color = if (account.lastError != null) scheme.error else scheme.onSurfaceVariant,
              maxLines = 2,
              overflow = TextOverflow.Ellipsis
            )
          }
          MochiStatusPill(statusText, statusTint)
        }
      }
    },
    footerContent = if (account.managed && state.authorization.canEditAccounts) {
      {
        MochiListSection(header = "危险操作") {
          MochiListButton(
            stringResource(R.string.probe_delete),
            onClick = { if (!state.accountBusy) confirmDelete = true },
            destructive = true,
            centered = true
          )
        }
      }
    } else null
  )

  if (confirmDelete) {
    Confirm(
      title = "删除账户？",
      message = account.displayTitle(),
      action = stringResource(R.string.probe_delete),
      cancel = { confirmDelete = false }
    ) {
      vm.deleteAccount(account.id)
      onClose()
    }
  }
}

@Composable
internal fun AccountSheet(account: HubAccountDto, state: HubUiState, vm: HubViewModel) {
  val sheet = rememberSaveableMochiSheetState(listOf(MochiSheetDetent.Large))
  LaunchedEffect(account.id) { sheet.show() }
  MochiSheet(sheet, MochiSheetPresentation.Adaptive, onDismiss = {
    if (!state.accountBusy) vm.closeAccountEditor() else sheet.show()
  }) {
    MochiSheetHeader(account.displayTitle())
    AccountDetailBody(account, state, vm, vm::closeAccountEditor)
  }
}

@Composable
internal fun AccountDetailPane(account: HubAccountDto?, state: HubUiState, vm: HubViewModel) {
  if (account == null) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
      MochiEmptyState("选择一个账户查看或编辑")
    }
  } else {
    key(account.id) {
      Column(Modifier.fillMaxSize()) {
        MochiSheetHeader(account.displayTitle())
        AccountDetailBody(account, state, vm, vm::closeAccountEditor)
      }
    }
  }
}
