package com.igng.tokenmonitor.android.ui.widgets

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.igng.tokenmonitor.android.ui.PreferencesViewModel
import com.igng.tokenmonitor.android.ui.components.AppCard
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.ChoiceRow
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.DataRow
import com.igng.tokenmonitor.android.ui.components.SettingsGroup
import com.igng.tokenmonitor.android.ui.components.SwitchRow
import com.igng.tokenmonitor.android.ui.components.DetailBar
import com.igng.tokenmonitor.android.ui.components.rememberScrolledFlag
import com.igng.tokenmonitor.android.ui.haptics.HapticEvent
import com.igng.tokenmonitor.android.ui.haptics.rememberAppHaptics
import com.igng.tokenmonitor.android.ui.theme.Space
import com.igng.tokenmonitor.android.ui.theme.coui.CouiIndicatorGlyph
import com.igng.tokenmonitor.android.ui.theme.coui.CouiIndicatorIcon
import com.igng.tokenmonitor.android.ui.theme.coui.CouiPageScaffold
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiContentPadding
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiListOverscroll
import com.igng.tokenmonitor.android.widget.WidgetKind
import com.igng.tokenmonitor.android.widget.WidgetRegistry

private data class WidgetCard(
  val kind: WidgetKind,
  val title: String,
  val subtitle: String,
  val sizes: String,
  val icon: Int
)

private val widgetCards = listOf(
  WidgetCard(
    WidgetKind.Today,
    "今日",
    "今日 token、费用与最近七日迷你趋势。",
    "2×2 / 4×2",
    Symbols.Home
  ),
  WidgetCard(
    WidgetKind.Quota,
    "额度",
    "按紧迫度排列的账号额度、重置时间与异常状态。",
    "2×2 / 4×2",
    Symbols.Wallet
  ),
  WidgetCard(
    WidgetKind.Trend,
    "趋势",
    "最近七日的 token 或费用走势，点按切换指标。",
    "4×2",
    Symbols.Poll
  ),
  WidgetCard(
    WidgetKind.Dashboard,
    "仪表盘",
    "今日用量、趋势、额度和在线设备一屏全览。",
    "4×4",
    Symbols.BoardSplit
  ),
  WidgetCard(
    WidgetKind.Models,
    "热门模型",
    "今日 Token 用量最高的模型与费用。",
    "4×2",
    Symbols.ChartMultiple
  )
)

@Composable
fun WidgetsScreen(
  onBack: () -> Unit,
  onHome: (() -> Unit)? = null,
  preferencesViewModel: PreferencesViewModel = hiltViewModel()
) {
  val prefs by preferencesViewModel.preferences.collectAsStateWithLifecycle()
  val context = LocalContext.current
  val haptics = rememberAppHaptics()
  val colors = MaterialTheme.colorScheme
  val listState = rememberLazyListState()
  val scrolled = rememberScrolledFlag(listState)
  var message by remember { mutableStateOf<String?>(null) }

  val coui = LocalCouiColors.current
  val renderWidgetsList: @Composable (PaddingValues?) -> Unit = { innerPadding ->
    val listPadding = if (innerPadding != null) {
      rememberCouiContentPadding(innerPadding, start = Space.l, end = Space.l, top = Space.s, bottom = Space.xxxl)
    } else {
      PaddingValues(
        start = Space.l,
        end = Space.l,
        top = Space.s,
        bottom = Space.xxxl
      )
    }
    LazyColumn(
      state = listState,
      modifier = Modifier.fillMaxSize(),
      overscrollEffect = rememberCouiListOverscroll(),
      contentPadding = listPadding,
      verticalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      item {
        Text(
          "把计然放到桌面。数字按设定的间隔更新；打开应用刷新时也会立即同步。离线时保留上次快照并标明时间。",
          style = MaterialTheme.typography.bodyMedium,
          color = colors.onSurfaceVariant
        )
      }
      message?.let { text ->
        item {
          Text(
            text,
            style = MaterialTheme.typography.bodySmall,
            color = colors.warning
          )
        }
      }
      items(widgetCards.size) { index ->
        val card = widgetCards[index]
        AppCard {
          Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(Space.m)
          ) {
            if (coui != null) {
              val glyph = when (card.kind) {
                WidgetKind.Today -> CouiIndicatorGlyph.TodayHome
                WidgetKind.Quota -> CouiIndicatorGlyph.WalletCard
                WidgetKind.Trend -> CouiIndicatorGlyph.TrendBars
                WidgetKind.Dashboard -> CouiIndicatorGlyph.WidgetsGrid
                WidgetKind.Models -> CouiIndicatorGlyph.MotionSpark
              }
              CouiIndicatorIcon(glyph = glyph, size = 28.dp, dark = coui.isDark)
            } else {
              Icon(
                painter = painterResource(card.icon),
                contentDescription = null,
                tint = colors.primary,
                modifier = Modifier.size(24.dp)
              )
            }
            Column(Modifier.weight(1f)) {
              Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                  card.title,
                  style = MaterialTheme.typography.titleMediumEmphasized,
                  fontWeight = FontWeight.SemiBold,
                  color = colors.onSurface
                )
                Spacer(Modifier.width(Space.s))
                Text(
                  card.sizes,
                  style = MaterialTheme.typography.labelSmall,
                  color = colors.onSurfaceVariant
                )
              }
              Spacer(Modifier.height(Space.xs))
              Text(
                card.subtitle,
                style = MaterialTheme.typography.bodyMedium,
                color = colors.onSurfaceVariant
              )
            }
          }
          Spacer(Modifier.height(Space.m))
          ActionButton(
            label = "添加到桌面",
            variant = ActionStyle.Subtle,
            onClick = {
              haptics.perform(HapticEvent.Tap)
              message = requestPin(context, card.kind)
            }
          )
        }
      }
      item {
        Spacer(Modifier.height(Space.s))
        SettingsGroup(
          title = "刷新与隐私",
          subtitle = "对所有计然小组件生效",
          insetParent = true
        ) {
          AppCard {
            Row(
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
              if (coui != null) {
                CouiIndicatorIcon(glyph = CouiIndicatorGlyph.RefreshOrbit, size = 20.dp, dark = coui.isDark)
              }
              Text(
                "刷新间隔",
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = FontWeight.SemiBold,
                color = colors.onSurface
              )
            }
            Spacer(Modifier.height(Space.xs))
            listOf(15, 30, 60, 180).forEach { minutes ->
              ChoiceRow(
                selected = prefs.widgetRefreshMinutes == minutes,
                onSelect = {
                  haptics.perform(HapticEvent.Tap)
                  preferencesViewModel.setWidgetRefreshMinutes(minutes)
                },
                label = when (minutes) {
                  15 -> "15 分钟"
                  30 -> "30 分钟（推荐）"
                  60 -> "1 小时"
                  else -> "3 小时"
                },
                role = androidx.compose.ui.semantics.Role.RadioButton
              )
            }
            Text(
              "Android 会把后台任务合并或在省电模式下延后；组件上的“更新于”始终是真实时间。",
              style = MaterialTheme.typography.labelSmall,
              color = colors.onSurfaceVariant
            )
            Spacer(Modifier.height(Space.m))
            DataRow(
              primary = "隐藏费用",
              secondary = "只显示 token，金额显示为 ••••。",
              dividerAbove = true,
              contentPadding = 0.dp,
              leading = if (coui != null) {
                { CouiIndicatorIcon(glyph = CouiIndicatorGlyph.SecurityLock, size = 24.dp, dark = coui.isDark) }
              } else null,
              trailing = {
                SwitchRow(
                  checked = prefs.widgetHideCost,
                  onCheckedChange = {
                    haptics.perform(HapticEvent.Tap)
                    preferencesViewModel.setWidgetHideCost(it)
                  },
                  label = "隐藏费用"
                )
              }
            )
          }
        }
      }
    }
  }

  if (coui != null) {
    CouiPageScaffold(
      title = "小组件",
      scrollState = listState,
      onBack = {
        haptics.perform(HapticEvent.Tap)
        onBack()
      },
      onHome = onHome,
      content = renderWidgetsList
    )
  } else {
    Column(Modifier.fillMaxSize()) {
      DetailBar(
        title = "小组件",
        onBack = {
          haptics.perform(HapticEvent.Tap)
          onBack()
        },
        onHome = onHome,
        scrolled = scrolled
      )
      renderWidgetsList(null)
    }
  }
}

private fun requestPin(context: android.content.Context, kind: WidgetKind): String {
  val manager = AppWidgetManager.getInstance(context)
  if (!manager.isRequestPinAppWidgetSupported) {
    return "当前启动器不支持直接添加。请长按桌面 → 小组件 → 计然。"
  }
  val spec = WidgetRegistry.specs.first { it.kind == kind }
  val provider = ComponentName(context, spec.provider)
  val requested = manager.requestPinAppWidget(provider, null, null)
  return if (requested) {
    "已向启动器发送添加请求。"
  } else {
    "启动器没有接受请求。请长按桌面 → 小组件 → 计然。"
  }
}
