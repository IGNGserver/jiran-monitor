package com.igng.tokenmonitor.android.ui.components

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.toShape
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import com.igng.tokenmonitor.android.ui.theme.*
import com.igng.tokenmonitor.android.ui.components.Symbols
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.HoverInteraction
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.ui.RealtimeStatus
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space

@Composable
fun AppCard(
  modifier: Modifier = Modifier,
  onClick: (() -> Unit)? = null,
  shape: Shape = GroupShapes.cardCorner,
  contentPadding: Dp = Space.l,
  filled: Boolean = true,
  content: @Composable ColumnScope.() -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val surface = if (filled) colors.surfaceContainerLow else Color.Transparent
  val body: @Composable () -> Unit = {
    Column(Modifier.fillMaxWidth().padding(contentPadding), content = content)
  }
  if (onClick == null) {
    androidx.compose.material3.Surface(modifier, shape, surface, content = body)
  } else {
    androidx.compose.material3.Surface(onClick, modifier, shape = shape, color = surface, content = body)
  }
}

@Composable
fun SectionHeader(
  title: String,
  modifier: Modifier = Modifier,
  subtitle: String? = null,
  actionLabel: String? = null,
  onAction: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  Row(
    modifier = modifier.fillMaxWidth(),
    horizontalArrangement = Arrangement.SpaceBetween,
    verticalAlignment = Alignment.CenterVertically
  ) {
    Column(Modifier.weight(1f)) {
      Text(
        title,
        style = MaterialTheme.typography.titleMediumEmphasized,
        color = colors.onSurface
      )
      if (subtitle != null) {
        Spacer(Modifier.height(Space.xxs))
        Text(
          subtitle,
          style = MaterialTheme.typography.bodySmall,
          color = colors.onSurfaceVariant
        )
      }
    }
    if (actionLabel != null && onAction != null) {
      ActionButton(
        label = actionLabel,
        onClick = onAction,
        variant = ActionStyle.Quiet
      )
    }
  }
}

@OptIn(androidx.compose.material3.ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun MetricHeroCard(
  title: String,
  period: PeriodDto?,
  modifier: Modifier = Modifier,
  subtitle: String? = null,
  trailing: @Composable (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  val cost = rememberCostFormatter()
  var precise by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf(false) }
  val total = period?.totalTokens
  androidx.compose.material3.Surface(
    onClick = { precise = !precise }, enabled = total != null,
    modifier = modifier.fillMaxWidth(), shape = GroupShapes.largeCorner,
    color = colors.primaryContainer, contentColor = colors.onPrimaryContainer
  ) {
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.padding(20.dp)) {
      val wide = maxWidth >= 340.dp && androidx.compose.ui.platform.LocalDensity.current.fontScale <= 1.15f
      Column {
        Text(listOfNotNull(title, "Token", subtitle).joinToString(" · "), style = MaterialTheme.typography.titleSmall)
        Row(verticalAlignment = Alignment.CenterVertically) {
          Column(Modifier.weight(1f)) {
            Text(
              total?.let { if (precise) java.text.NumberFormat.getIntegerInstance().format(it) else formatTokensShort(it) } ?: "—",
              style = (if (precise) MaterialTheme.typography.headlineMediumEmphasized
                else if (wide) MaterialTheme.typography.displayLargeEmphasized
                else MaterialTheme.typography.displayMediumEmphasized).copy(fontFeatureSettings = "tnum")
            )
            Text("估算费用  " + (period?.costUsd?.let { cost.format(it) } ?: "—"),
              style = MaterialTheme.typography.titleMedium)
          }
          if (wide && trailing != null) trailing()
          if (trailing == null && !precise && this@BoxWithConstraints.maxWidth >= 268.dp &&
              androidx.compose.ui.platform.LocalDensity.current.fontScale <= 1.15f) {
            androidx.compose.material3.Surface(
              shape = androidx.compose.material3.MaterialShapes.Cookie12Sided.toShape(),
              color = colors.primary, modifier = Modifier.size(64.dp)
            ) {
              androidx.compose.material3.Icon(androidx.compose.ui.res.painterResource(Symbols.Poll),
                null, Modifier.padding(16.dp), tint = colors.onPrimary)
            }
          }
        }
        if (!wide && trailing != null) Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { trailing() }
      }
    }
  }
}

@Composable
fun CompactMetricCard(
  title: String,
  period: PeriodDto?,
  modifier: Modifier = Modifier
) {
  val colors = MaterialTheme.colorScheme
  val cost = rememberCostFormatter()
  Column(
    modifier
      .fillMaxWidth()
      .clip(GroupShapes.cardCorner)
      .background(colors.surfaceContainerHighest)
      .border(0.5.dp, colors.outlineVariant, GroupShapes.cardCorner)
      .padding(Space.m)
  ) {
    Text(
      title.uppercase(),
      style = MaterialTheme.typography.labelSmall,
      fontWeight = FontWeight.SemiBold,
      letterSpacing = 0.5.sp,
      color = colors.onSurfaceVariant
    )
    Spacer(Modifier.height(Space.xs))
    Text(
      period?.totalTokens?.let { formatTokensShort(it) } ?: "—",
      style = MaterialTheme.typography.titleLargeEmphasized,
      color = colors.onSurface,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
    Text(
      cost.format(period?.costUsd ?: 0.0, compact = true),
      style = MaterialTheme.typography.bodySmall,
      color = colors.onSurfaceVariant,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
}

@Composable
fun RealtimeStatusChip(status: RealtimeStatus, modifier: Modifier = Modifier) {
  val colors = MaterialTheme.colorScheme
  // The *_ON_SUBTLE foregrounds exist because the base hues fall below 4.5:1 on
  // their own tint — warning measures 2.83:1 in light mode.  Caption-sized text
  // cannot ride that pairing.
  val (label, tint, fg) = when (status) {
    RealtimeStatus.Live ->
      Triple("实时连接", colors.successContainer, colors.onSuccessContainer)
    RealtimeStatus.Reconnecting ->
      Triple("重连中", colors.warningContainer, colors.onWarningContainer)
    RealtimeStatus.Disconnected ->
      Triple("已断开", colors.errorContainer, colors.onErrorContainer)
  }
  Row(
    modifier
      .clip(GroupShapes.controlCorner)
      .background(tint)
      .padding(horizontal = Space.s, vertical = Space.xs),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.xs)
  ) {
    Box(
      Modifier
        .size(6.dp)
        .background(fg, CircleShape)
    )
    Text(
      label,
      style = MaterialTheme.typography.labelSmall,
      fontWeight = FontWeight.SemiBold,
      color = fg
    )
  }
}

@Composable
fun EmptyState(
  text: String,
  modifier: Modifier = Modifier,
  icon: Int = Symbols.Box,
  title: String? = null,
  actionLabel: String? = null,
  onAction: (() -> Unit)? = null
) {
  val colors = MaterialTheme.colorScheme
  Column(
    modifier
      .fillMaxWidth()
      .padding(horizontal = Space.xxxl, vertical = 48.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(Space.m)
  ) {
    Box(
      modifier = Modifier
        .size(72.dp)
        .background(colors.onSurfaceVariant.copy(alpha = 0.12f), CircleShape),
      contentAlignment = Alignment.Center
    ) {
      Icon(
        painter = painterResource(icon),
        contentDescription = null,
        modifier = Modifier.size(32.dp),
        tint = colors.primary
      )
    }
    if (title != null) {
      Text(
        title,
        style = MaterialTheme.typography.titleMediumEmphasized,
        color = colors.onSurface,
        textAlign = TextAlign.Center
      )
    }
    Text(
      text,
      style = MaterialTheme.typography.bodyMedium,
      color = colors.onSurfaceVariant,
      textAlign = TextAlign.Center
    )
    if (actionLabel != null && onAction != null) {
      ActionButton(
        label = actionLabel,
        onClick = onAction,
        variant = ActionStyle.Quiet
      )
    }
  }
}

@Composable
fun StatusDot(active: Boolean, modifier: Modifier = Modifier, size: Dp = 8.dp) {
  val colors = MaterialTheme.colorScheme
  Box(
    modifier
      .size(size)
      .background(
        if (active) colors.success else colors.outlineVariant,
        CircleShape
      )
  )
}

@Composable
fun DisclosureChevron(modifier: Modifier = Modifier, tintOverride: androidx.compose.ui.graphics.Color? = null) {
  val colors = MaterialTheme.colorScheme
  Icon(
        painter = painterResource(Symbols.ChevronRight),
    contentDescription = null,
    modifier = modifier.size(20.dp),
    tint = tintOverride ?: colors.onSurfaceVariant
  )
}

@Composable
internal fun rememberHover(interaction: androidx.compose.foundation.interaction.MutableInteractionSource): Boolean {
  // No platform check is needed: a touch surface never emits a HoverInteraction,
  // so this reads false on phones by construction and lights up under a pointer.
  return interaction.collectIsHoveredAsState().value
}

/**
 * What a scope tab that resolves through the range endpoint is actually showing.
 *
 * Three things the number alone cannot say: which calendar days the window covers
 * ("本周" is Monday-through-today, not "the last 7 days"), which source answered it
 * (a day-rounded daily history and an hour-precision event ledger are different
 * measurements, and only some of them carry credits or the `~` estimate flag at all),
 * and whether there is an answer yet at all.  A range tab with no answer renders this
 * notice instead of a figure — the previous behaviour showed the *previous* tab's
 * number, or today's snapshot, under the new label.
 */
@Composable
fun ScopeRangeNotice(
  windowLabel: String?,
  sourceLabel: String?,
  loading: Boolean,
  unavailable: Boolean,
  onRetry: () -> Unit,
  modifier: Modifier = Modifier
) {
  if (windowLabel == null && sourceLabel == null && !loading && !unavailable) return
  val colors = MaterialTheme.colorScheme
  Column(
    modifier
      .fillMaxWidth()
      .padding(top = Space.s),
    verticalArrangement = Arrangement.spacedBy(Space.xxs)
  ) {
    Row(
      Modifier.fillMaxWidth(),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(Space.s)
    ) {
      if (windowLabel != null) {
        Text(
          windowLabel,
          style = MaterialTheme.typography.bodySmall,
          color = colors.onSurfaceVariant,
          modifier = Modifier.weight(1f, fill = false)
        )
      }
      if (loading) {
        Busy(
          size = 14.dp,
          strokeWidth = 2.dp,
          color = colors.primary
        )
        Text(
          "正在读取该窗口…",
          style = MaterialTheme.typography.bodySmall,
          color = colors.onSurfaceVariant
        )
      }
      if (unavailable) {
        Text(
          "该窗口暂无可用数据",
          style = MaterialTheme.typography.bodySmall,
          color = colors.onSurfaceVariant,
          modifier = Modifier.weight(1f, fill = false)
        )
        ActionButton(
          label = "重试",
          onClick = onRetry,
          variant = ActionStyle.Quiet
        )
      }
    }
    if (sourceLabel != null) {
      Text(
        sourceLabel,
        style = MaterialTheme.typography.labelSmall,
        color = colors.onSurfaceVariant
      )
    }
  }
}
