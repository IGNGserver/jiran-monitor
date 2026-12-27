package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.theme.LocalFloatingNavigationInset
import com.igng.tokenmonitor.android.ui.theme.ThemePages
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import java.text.NumberFormat
import java.time.LocalDate
import top.yukonga.miuix.kmp.basic.Card
import top.yukonga.miuix.kmp.basic.CardDefaults
import top.yukonga.miuix.kmp.basic.CircularProgressIndicator
import top.yukonga.miuix.kmp.basic.DropdownImpl
import top.yukonga.miuix.kmp.glass.GlassFloatingToolbar
import top.yukonga.miuix.kmp.basic.HorizontalDivider
import top.yukonga.miuix.kmp.basic.Icon
import top.yukonga.miuix.kmp.basic.IconButton
import top.yukonga.miuix.kmp.basic.ListPopupColumn
import top.yukonga.miuix.kmp.basic.PopupPositionProvider
import top.yukonga.miuix.kmp.basic.Scaffold as KitScaffold
import top.yukonga.miuix.kmp.basic.SmallTitle
import top.yukonga.miuix.kmp.basic.Text
import top.yukonga.miuix.kmp.window.WindowListPopup

internal val LocalMiuixCard = staticCompositionLocalOf { false }

internal object MiuixPages : ThemePages {
  @Composable
  override fun Scaffold(snackbarHost: @Composable () -> Unit, content: @Composable () -> Unit) {
    // The adaptive host consumes gestures, system bars and the IME exactly once.
    KitScaffold(contentWindowInsets = WindowInsets(0), snackbarHost = {
      Box(Modifier.padding(bottom = LocalFloatingNavigationInset.current)) { snackbarHost() }
    }) { padding ->
      Box(Modifier.fillMaxSize().padding(padding)) { content() }
    }
  }

  @Composable
  override fun FloatingToolbar(content: @Composable RowScope.() -> Unit) {
    GlassFloatingToolbar(outSidePadding = PaddingValues(0.dp), fill = MaterialTheme.colorScheme.surfaceContainerLow) {
      Row(
        Modifier.horizontalScroll(rememberScrollState()).padding(start = 4.dp, end = 6.dp, top = 5.dp, bottom = 5.dp),
        verticalAlignment = Alignment.CenterVertically, content = content
      )
    }
  }

  @Composable
  override fun RefreshIndicator(refreshing: Boolean, distanceFraction: () -> Float, modifier: Modifier) {
    val progress = distanceFraction().coerceIn(0f, 1f)
    if (!refreshing && progress <= 0f) return
    Card(modifier.padding(top = 8.dp), cornerRadius = 24.dp, insideMargin = PaddingValues(12.dp)) {
      if (refreshing) Busy(size = 22.dp)
      else CircularProgressIndicator(progress = progress, size = 22.dp, strokeWidth = 2.dp)
    }
  }

  @Composable
  override fun PageHeading(title: String, modifier: Modifier, subtitle: String?, trailing: @Composable (() -> Unit)?) {
    val type = MaterialTheme.typography
    val scheme = MaterialTheme.colorScheme
    BoxWithConstraints(modifier.fillMaxWidth().padding(start = 22.dp, end = 16.dp, top = 18.dp, bottom = 12.dp)) {
      val scale = LocalDensity.current.fontScale
      val stack = maxWidth < 252.dp * scale
      val heading: @Composable (Modifier) -> Unit = { width ->
        Column(width, verticalArrangement = Arrangement.spacedBy(3.dp)) {
          Text(title, Modifier.semantics { heading() }, style = type.headlineLarge, color = scheme.onSurface)
          if (!subtitle.isNullOrBlank()) Text(subtitle, style = type.bodyMedium, color = scheme.onSurfaceVariant)
        }
      }
      if (stack) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        heading(Modifier.fillMaxWidth())
        trailing?.invoke()
      } else Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        heading(Modifier.weight(1f))
        if (trailing != null) Box(Modifier.widthIn(max = this@BoxWithConstraints.maxWidth * .55f)) { trailing() }
      }
    }
  }

  @Composable
  override fun RowGroup(modifier: Modifier, content: @Composable ColumnScope.() -> Unit) {
    Card(modifier.fillMaxWidth(), cornerRadius = 20.dp) {
      CompositionLocalProvider(LocalMiuixGroup provides true) { content() }
    }
  }

  @Composable
  override fun SettingsGroup(
    modifier: Modifier, title: String?, subtitle: String?, insetParent: Boolean,
    content: @Composable ColumnScope.() -> Unit
  ) {
    val scheme = MaterialTheme.colorScheme
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      if (title != null || !subtitle.isNullOrBlank()) {
        Column(Modifier.padding(horizontal = if (insetParent) 14.dp else 30.dp),
          verticalArrangement = Arrangement.spacedBy(2.dp)) {
          if (title != null) SmallTitle(
            title, modifier = Modifier.semantics { heading() },
            textColor = scheme.onSurfaceVariant, insideMargin = PaddingValues(0.dp)
          )
          if (!subtitle.isNullOrBlank()) Text(subtitle, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        }
      }
      content()
    }
  }

  @Composable
  override fun MetricHeroCard(
    title: String, period: PeriodDto?, modifier: Modifier, subtitle: String?,
    trailing: @Composable (() -> Unit)?, precise: Boolean, onToggle: (() -> Unit)?
  ) {
    val scheme = MaterialTheme.colorScheme
    val type = MaterialTheme.typography
    val cost = rememberCostFormatter()
    val total = period?.totalTokens
    val amount = remember(total, precise) {
      total?.let { if (precise) NumberFormat.getIntegerInstance().format(it) else formatTokensShort(it) } ?: "—"
    }
    AppCard(
      modifier = modifier.semantics {
        if (onToggle != null) stateDescription = if (precise) "精确用量" else "简写用量"
      },
      onClick = onToggle, shape = MaterialTheme.shapes.extraLarge, contentPadding = 20.dp
    ) {
      Text(listOfNotNull(title, subtitle?.takeIf { it.isNotBlank() }).joinToString(" · "),
        style = type.titleSmall, color = scheme.onSurfaceVariant)
      Spacer(Modifier.height(5.dp))
      BoxWithConstraints(Modifier.fillMaxWidth()) {
        val tight = maxWidth < 300.dp * LocalDensity.current.fontScale
        val style = when {
          precise -> type.headlineMedium
          tight -> type.displayMedium
          else -> type.displayLarge
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.Bottom) {
          Text(amount, style = style, color = scheme.onSurface, modifier = Modifier.align(Alignment.Bottom))
          Text("Token", Modifier.align(Alignment.Bottom).padding(bottom = 5.dp), style = type.labelLarge, color = scheme.onSurfaceVariant)
        }
      }
      Spacer(Modifier.height(16.dp))
      HorizontalDivider(thickness = .5.dp)
      Spacer(Modifier.height(12.dp))
      FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("估算费用", style = type.bodyMedium, color = scheme.onSurfaceVariant)
        Text(period?.let { cost.format(it.costUsd) } ?: "—", style = type.titleMedium, color = scheme.primary)
      }
      if (trailing != null) {
        Spacer(Modifier.height(10.dp))
        trailing()
      }
    }
  }

  @Composable
  override fun CompactMetricCard(title: String, period: PeriodDto?, modifier: Modifier) {
    val scheme = MaterialTheme.colorScheme
    val type = MaterialTheme.typography
    val cost = rememberCostFormatter()
    Card(
      modifier.fillMaxWidth().semantics(mergeDescendants = true) { }, cornerRadius = 15.dp,
      insideMargin = PaddingValues(horizontal = 10.dp, vertical = 13.dp),
      colors = CardDefaults.defaultColors(color = if (LocalMiuixCard.current) scheme.surfaceContainer else scheme.surfaceContainerLow)
    ) {
      Text(title, style = type.labelMedium, color = scheme.onSurfaceVariant)
      Spacer(Modifier.height(5.dp))
      Text(period?.let { formatTokensShort(it.totalTokens) } ?: "—",
        style = type.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis, color = scheme.onSurface)
      Text(period?.let { cost.format(it.costUsd, compact = true) } ?: "—",
        style = type.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis, color = scheme.onSurfaceVariant)
    }
  }

  @Composable
  override fun ManagementIcon(icon: Int) {
    val colors = MaterialTheme.colorScheme
    val (fill, ink) = when (icon) {
      Symbols.Wallet, Symbols.Compare -> colors.primaryContainer to colors.onPrimaryContainer
      Symbols.ArrowExport -> colors.tertiaryContainer to colors.onTertiaryContainer
      Symbols.BoardSplit -> colors.secondaryContainer to colors.onSecondaryContainer
      else -> colors.surfaceContainerHighest to colors.onSurface
    }
    Card(Modifier.size(32.dp), cornerRadius = 11.dp, colors = CardDefaults.defaultColors(color = fill)) {
      Icon(painterResource(icon), null, Modifier.padding(6.dp).size(20.dp), tint = ink)
    }
  }

  @Composable
  override fun PeriodMenu(
    choices: List<String>, selected: Int, open: Boolean,
    onOpenChange: (Boolean) -> Unit, onSelect: (Int) -> Unit
  ) {
    val scheme = MaterialTheme.colorScheme
    val motion = motionEnabled()
    Box {
      IconButton(
        onClick = { onOpenChange(true) }, holdDownState = open, minHeight = TouchMin, minWidth = TouchMin,
        cornerRadius = TouchMin / 2, backgroundColor = if (open) scheme.primaryContainer else scheme.surfaceContainerLow
      ) {
        Icon(painterResource(Symbols.Calendar), "更多时间范围 · " + choices[selected], Modifier.size(23.dp),
          tint = if (open) scheme.onPrimaryContainer else scheme.primary)
      }
      if (motion) {
        WindowListPopup(show = open, alignment = PopupPositionProvider.Align.End, onDismissRequest = { onOpenChange(false) }) {
          ListPopupColumn {
            choices.forEachIndexed { index, text ->
              DropdownImpl(text, choices.size, selected == index, index, onSelectedIndexChange = onSelect)
            }
          }
        }
      } else if (open) {
        FormDialog({ onOpenChange(false) }, title = "时间范围", dismissText = "取消") {
          choices.forEachIndexed { index, text ->
            RadioRow(selected == index, { onSelect(index) }, text)
          }
        }
      }
    }
  }

  @Composable
  override fun DateRange(
    today: LocalDate, zoneLabel: String, initialStartDate: LocalDate, initialEndDate: LocalDate,
    initialStartHour: Int, initialEndHour: Int, onDismiss: () -> Unit,
    onConfirm: (LocalDate, LocalDate, Int, Int) -> Unit
  ) = MiuixDateRange(today, zoneLabel, initialStartDate, initialEndDate, initialStartHour, initialEndHour, onDismiss, onConfirm)
}
