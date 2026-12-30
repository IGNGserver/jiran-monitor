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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.local.UserPreferences
import com.igng.tokenmonitor.android.ui.components.providerDisplayName
import com.igng.tokenmonitor.android.ui.widgets.requestPin
import com.igng.tokenmonitor.android.widget.*
import java.time.ZoneId

private val names = mapOf(
  WidgetKind.Today to "今日", WidgetKind.Quota to "额度", WidgetKind.Trend to "趋势",
  WidgetKind.Dashboard to "仪表盘", WidgetKind.Models to "热门模型"
)

@Composable
internal fun Widgets(prefs: UserPreferences, vm: PreferencesViewModel) {
  val context = LocalContext.current
  val brand = stringResource(R.string.app_name)
  val supported = remember(context) { android.appwidget.AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported }
  var message by remember(supported, brand) { mutableStateOf(if (supported) null else "请长按桌面，在小组件中选择 $brand。") }
  Page("桌面小组件") {
    item {
      MochiListSection(header = "固定到桌面", footer = message) {
        names.forEach { (kind, label) ->
          val size = when (kind) {
            WidgetKind.Today, WidgetKind.Quota -> "2×2 或 4×2"
            WidgetKind.Trend -> "4×2"
            WidgetKind.Dashboard -> "4×4"
            WidgetKind.Models -> "4×2 或 4×3"
          }
          MochiListRow(label, value = size, enabled = supported, onClick = { message = requestPin(context, kind) })
        }
      }
    }
    item {
      MochiListSection(header = "全部小组件") {
        val options = (listOf(15, 30, 60, 180) + prefs.widgetRefreshMinutes).distinct().sorted()
        MochiListPickerRow("刷新间隔", options.map { "$it 分钟" }.toImmutableList(),
          options.indexOf(prefs.widgetRefreshMinutes), { vm.setWidgetRefreshMinutes(options[it]) })
        SwitchSetting("隐藏费用", prefs.widgetHideCost, change = vm::setWidgetHideCost)
      }
    }
  }
}

@Composable
internal fun WidgetSetup(
  kind: WidgetKind, prefs: UserPreferences, snapshot: WidgetSnapshot?, initialMetric: WidgetTrendMetric,
  initialAccounts: Set<String>, onCancel: () -> Unit, onSave: (WidgetTrendMetric, Set<String>, Boolean) -> Unit
) {
  var metric by rememberSaveable { mutableStateOf(initialMetric) }
  var accounts by rememberSaveable { mutableStateOf(ArrayList(initialAccounts)) }
  var hide by rememberSaveable { mutableStateOf(prefs.widgetHideCost) }
  val now = remember { System.currentTimeMillis() }
  val available = snapshot?.accounts.orEmpty().filter { it.visibleAt(now) }
  val nav = rememberMochiNavigator("configure")
  MochiNavHost(nav) {
    MochiLazyCompactTitleScaffold(names.getValue(kind),
      navigationIcon = { MochiBackButton(onClick = onCancel) },
      actions = { MochiBarButton("完成", { onSave(metric, accounts.toSet(), hide) }, navId = "save") }) {
      if (kind == WidgetKind.Trend || kind == WidgetKind.Dashboard) item {
        MochiListSection(header = "趋势") {
          if (hide) MochiListRow("指标", value = "Token", subtitle = "隐藏费用时仅显示 Token")
          else MochiListPickerRow("指标", persistentListOf("Token", "费用"), metric.ordinal,
            { metric = WidgetTrendMetric.entries[it] })
        }
      }
      if (kind == WidgetKind.Quota || kind == WidgetKind.Dashboard) {
        if (available.isEmpty()) item { MochiEmptyState("暂无可选账户") }
        else mochiListSection("accounts", header = "账户", footer = "未选择时自动显示最紧急的账户") {
          rows(available, key = { it.id }) { account ->
            val summary = WidgetCopy.row(account, now, ZoneId.systemDefault(), hide)
            val checked = account.id in accounts
            MochiListRow(account.accountLabel ?: providerDisplayName(account.provider),
              subtitle = summary.planLine, value = summary.remainingText, checked = checked,
              onClick = { accounts = ArrayList(if (checked) accounts - account.id else accounts + account.id) })
          }
        }
      }
      item {
        MochiListSection(header = "全部小组件") { SwitchSetting("隐藏费用", hide) { hide = it } }
      }
    }
  }
}
