package com.igng.tokenmonitor.android.widget

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import android.appwidget.AppWidgetManager
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.res.stringResource
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.theme.installedFrontends
import com.igng.tokenmonitor.android.ui.mochi.MochiSurface
import ui.feice.mochi.utils.mochiEnableEdgeToEdge
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.igng.tokenmonitor.android.data.local.ThemeMode
import com.igng.tokenmonitor.android.data.local.UserPreferencesStore
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.RowGroup
import com.igng.tokenmonitor.android.ui.components.ChoiceRow
import com.igng.tokenmonitor.android.ui.components.SettingsGroup
import com.igng.tokenmonitor.android.ui.components.SwitchRow
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.providerDisplayName
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.JiranTheme
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageScaffold
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageSubtitle
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.couiScroll
import dagger.hilt.android.AndroidEntryPoint
import java.time.ZoneId
import javax.inject.Inject

/**
 * Shared configure screen for all five providers. The launcher launches it
 * explicitly on first placement and (on Android 12+) from "Edit"; it must return
 * the appWidgetId in RESULT_OK or the host discards the card.
 */
@AndroidEntryPoint
class WidgetConfigActivity : ComponentActivity() {
  @Inject lateinit var preferences: UserPreferencesStore
  @Inject lateinit var widgetPreferences: WidgetPreferencesStore
  @Inject lateinit var snapshotStore: WidgetSnapshotStore

  override fun onCreate(savedInstanceState: Bundle?) {
    val mochi = installedFrontends.resolve(UserPreferencesStore.startupStyle(this)).isMochi
    if (mochi) mochiEnableEdgeToEdge()
    super.onCreate(savedInstanceState)
    if (!mochi) enableEdgeToEdge()
    val widgetId = intent?.extras?.getInt(
      AppWidgetManager.EXTRA_APPWIDGET_ID,
      AppWidgetManager.INVALID_APPWIDGET_ID
    ) ?: AppWidgetManager.INVALID_APPWIDGET_ID
    val kind = if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
      null
    } else {
      WidgetRegistry.kindForWidget(this, widgetId)
    }
    if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID || kind == null) {
      android.widget.Toast.makeText(this, R.string.widget_config_missing_id, android.widget.Toast.LENGTH_SHORT).show()
      setResult(RESULT_CANCELED)
      finish()
      return
    }

    // Android's contract: until the user presses 完成, a back/cancel must not
    // leave an unconfigured card behind.
    setResult(RESULT_CANCELED)

    setContent {
      val prefs by preferences.preferences.collectAsStateWithLifecycle()
      if (mochi) {
        MochiSurface(prefs) {
          com.igng.tokenmonitor.android.ui.mochi.WidgetSetup(
            kind, prefs, remember { snapshotStore.read() },
            remember { widgetPreferences.trendMetric(widgetId) },
            remember { widgetPreferences.selectedAccountIds(widgetId) },
            onCancel = { finish() },
            onSave = { metric, accounts, hide ->
              widgetPreferences.setTrendMetric(widgetId, metric)
              widgetPreferences.setSelectedAccountIds(widgetId, accounts)
              preferences.setWidgetHideCost(hide)
              runCatching { WidgetRenderer.updateAll(this) }
              complete(widgetId)
            }
          )
        }
        return@setContent
      }
      val dark = when (prefs.themeMode) {
        ThemeMode.Light -> false
        ThemeMode.Dark -> true
        ThemeMode.System -> isSystemInDarkTheme()
      }
      LaunchedEffect(dark) {
        enableEdgeToEdge(
          statusBarStyle = if (dark) SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
          else SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT),
          navigationBarStyle = if (dark) SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
          else SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT)
        )
      }
      JiranTheme(prefs.themeSeed, prefs.themeMode, prefs.reduceMotionMode, prefs.componentStyleId) {
        WidgetConfigContent(
          kind = kind,
          prefs = prefs,
          snapshot = remember { snapshotStore.read() },
          initialMetric = remember(widgetId) { widgetPreferences.trendMetric(widgetId) },
          initialAccounts = remember(widgetId) { widgetPreferences.selectedAccountIds(widgetId) },
          onSaveMetric = { widgetPreferences.setTrendMetric(widgetId, it) },
          onSaveAccounts = { widgetPreferences.setSelectedAccountIds(widgetId, it) },
          onHideCost = {
            preferences.setWidgetHideCost(it)
            runCatching { WidgetRenderer.updateAll(this) }
          },
          onCancel = { finish() },
          onDone = { complete(widgetId) }
        )
      }
    }
  }

  private fun complete(widgetId: Int) {
    runCatching { WidgetRenderer.updateWidget(this, widgetId) }
    // The host normally follows configure with onUpdate, but a launcher is
    // not required to; scheduling here is what guarantees the first poll.
    WidgetRefreshScheduler.ensureScheduled(this)
    WidgetRefreshScheduler.refreshNow(this)
    setResult(
      RESULT_OK,
      Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
    )
    finish()
  }
}

@Composable
private fun WidgetConfigContent(
  kind: WidgetKind,
  prefs: com.igng.tokenmonitor.android.data.local.UserPreferences,
  snapshot: WidgetSnapshot?,
  initialMetric: WidgetTrendMetric,
  initialAccounts: Set<String>,
  onSaveMetric: (WidgetTrendMetric) -> Unit,
  onSaveAccounts: (Set<String>) -> Unit,
  onHideCost: (Boolean) -> Unit,
  onCancel: () -> Unit,
  onDone: () -> Unit
) {
  val coui = LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  var metric by remember { mutableStateOf(initialMetric) }
  var accounts by remember { mutableStateOf(initialAccounts) }
  val scroll = rememberScrollState()
  val kindLabel = when (kind) {
    WidgetKind.Today -> "今日"
    WidgetKind.Quota -> "额度"
    WidgetKind.Trend -> "趋势"
    WidgetKind.Dashboard -> "仪表盘"
    WidgetKind.Models -> "热门模型"
  }

  val renderConfigBody: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    Column(
      if (innerPadding != null) {
        Modifier
          .fillMaxSize()
          .couiScroll(scroll)
          .padding(innerPadding)
          .padding(start = Space.l, end = Space.l, top = 2.dp, bottom = Space.xxxl)
      } else {
        Modifier
          .fillMaxSize()
          .verticalScroll(scroll)
          .navigationBarsPadding()
          .padding(
            start = Space.l,
            end = Space.l,
            top = Space.s,
            bottom = Space.xxxl
          )
      },
      verticalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      if (innerPadding != null) {
        CouiPageSubtitle(kindLabel, horizontalPadding = 8.dp)
      }
      if (kind == WidgetKind.Trend || kind == WidgetKind.Dashboard) {
        SettingsGroup(
          title = stringResource(R.string.widget_config_trend_metric),
          subtitle = if (prefs.widgetHideCost) {
            "隐藏费用时仅显示 Token"
          } else if (kind == WidgetKind.Trend) {
            "点按组件上的两个标签也可以随时切换"
          } else {
            "仪表盘的趋势图使用这个指标"
          },
          insetParent = true
        ) {
          RowGroup {
            ChoiceRow(
              selected = metric.visibleWhen(prefs.widgetHideCost) == WidgetTrendMetric.Tokens,
              onSelect = {
                if (!prefs.widgetHideCost) {
                  metric = WidgetTrendMetric.Tokens
                  onSaveMetric(metric)
                }
              },
              label = stringResource(R.string.widget_config_trend_tokens),
              role = androidx.compose.ui.semantics.Role.RadioButton
            )
            if (!prefs.widgetHideCost) ChoiceRow(
              selected = metric == WidgetTrendMetric.Cost,
              onSelect = {
                metric = WidgetTrendMetric.Cost
                onSaveMetric(metric)
              },
              label = stringResource(R.string.widget_config_trend_cost),
              role = androidx.compose.ui.semantics.Role.RadioButton
            )
          }
        }
      }

      if (kind == WidgetKind.Quota || kind == WidgetKind.Dashboard) {
        SettingsGroup(
          title = stringResource(R.string.widget_config_accounts),
          subtitle = stringResource(R.string.widget_config_accounts_hint),
          insetParent = true
        ) {
          val now = System.currentTimeMillis()
          val available = snapshot?.accounts.orEmpty().filter { it.visibleAt(now) }
          if (available.isEmpty()) {
            AppCard {
              Text(
                stringResource(R.string.widget_config_unavailable),
                style = MaterialTheme.typography.bodyMedium,
                color = colors.onSurfaceVariant
              )
            }
          } else {
            RowGroup {
              available.forEach { account ->
                val row = WidgetCopy.row(account, now, ZoneId.systemDefault(), prefs.widgetHideCost)
                ChoiceRow(
                  selected = account.id in accounts,
                  onSelect = {
                    accounts = if (account.id in accounts) {
                      accounts - account.id
                    } else {
                      accounts + account.id
                    }
                    onSaveAccounts(accounts)
                  },
                  label = buildString {
                    append(providerDisplayName(account.provider))
                    account.accountLabel?.takeIf { it.isNotBlank() }?.let {
                      append(" · ")
                      append(it)
                    }
                  },
                  description = "${row.planLine} · ${row.remainingText}",
                  role = androidx.compose.ui.semantics.Role.Checkbox
                )
              }
            }

          }
        }
      }

      SettingsGroup(
        title = "隐私",
        subtitle = "对所有计然小组件生效",
        insetParent = true
      ) {
        AppCard {
          Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
          ) {
            Column(Modifier.weight(1f)) {
              Text(
                stringResource(R.string.widget_config_hide_cost),
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = FontWeight.SemiBold,
                color = colors.onSurface
              )
              Text(
                stringResource(R.string.widget_config_hide_cost_hint),
                style = MaterialTheme.typography.labelSmall,
                color = colors.onSurfaceVariant
              )
            }
            SwitchRow(
              checked = prefs.widgetHideCost,
              onCheckedChange = onHideCost,
              label = stringResource(R.string.widget_config_hide_cost)
            )
          }
        }
      }

      Text(
        "桌面上的卡片可以拖动改变尺寸；尺寸变化后内容会自动调整。",
        style = MaterialTheme.typography.labelSmall,
        color = colors.onSurfaceVariant
      )
      Spacer(Modifier.height(Space.s))
      ActionButton(
        label = stringResource(R.string.widget_config_done),
        filledWidth = true,
        onClick = onDone
      )
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = stringResource(R.string.widget_config_title),
      scrollState = scroll,
      onBack = onCancel,
      content = renderConfigBody
    )
  } else {
    Column(Modifier.fillMaxSize().background(colors.surface).safeDrawingPadding()) {
      DetailBar(
        title = stringResource(R.string.widget_config_title),
        subtitle = kindLabel,
        onBack = onCancel
      )
      renderConfigBody(null)
    }
  }
}
