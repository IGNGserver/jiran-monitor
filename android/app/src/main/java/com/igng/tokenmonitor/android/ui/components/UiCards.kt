package com.igng.tokenmonitor.android.ui.components

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.toShape
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import com.igng.tokenmonitor.android.ui.theme.*
import com.igng.tokenmonitor.android.ui.components.Symbols
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.Role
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
import com.igng.tokenmonitor.android.ui.theme.coui.couiSoftCapsuleShadow
import com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiIndication

@Composable
fun AppCard(
  modifier: Modifier = Modifier,
  onClick: (() -> Unit)? = null,
  shape: Shape = GroupShapes.cardCorner,
  contentPadding: Dp = Space.l,
  filled: Boolean = true,
  content: @Composable ColumnScope.() -> Unit
) = LocalComponentStyle.current.presentation.components.AppCard(modifier, onClick, shape, contentPadding, filled, content)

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
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  val cost = rememberCostFormatter()
  var precise by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableStateOf(false) }
  val total = period?.totalTokens
  val pages = LocalComponentStyle.current.presentation.pages
  if (pages != null) return pages.MetricHeroCard(
    title, period, modifier, subtitle, trailing, precise,
    if (total != null) ({ precise = !precise }) else null
  )
  if (coui != null) {
    val interaction = androidx.compose.runtime.remember { MutableInteractionSource() }
    val heroShape: Shape = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S) {
      com.igng.tokenmonitor.android.ui.theme.coui.couiKitCardShape()
    } else {
      com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes.HeroCard
    }
    val washColor = coui.primary.copy(alpha = if (coui.isDark) 0.14f else 0.07f)
    val emblemTop = lerp(coui.primary, Color.White, if (coui.isDark) 0.12f else 0.22f)
    val emblemBrush = Brush.verticalGradient(colors = listOf(emblemTop, coui.primary))
    Box(
      modifier = modifier
        .fillMaxWidth()
        .clip(heroShape)
        .background(coui.cardBackground, heroShape)
        .drawBehind {
          drawRect(
            brush = Brush.radialGradient(
              colors = listOf(washColor, Color.Transparent),
              center = Offset(size.width * 0.88f, size.height * 0.22f),
              radius = (size.width * 0.62f).coerceAtLeast(1f)
            )
          )
        }
        .then(
          if (total != null) {
            Modifier
              .focusOutline(interaction, heroShape)
              .clickable(
                interactionSource = interaction,
                indication = rememberCouiIndication(coui),
                role = Role.Button,
                onClick = { precise = !precise }
              )
          } else Modifier
        )
    ) {
      androidx.compose.foundation.layout.BoxWithConstraints(Modifier.padding(horizontal = 20.dp, vertical = 20.dp)) {
        val wide = maxWidth >= 340.dp && androidx.compose.ui.platform.LocalDensity.current.fontScale <= 1.15f
        Column {
          Text(
            listOfNotNull(title, "Token", subtitle).joinToString(" · "),
            style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
            color = coui.labelSecondary
          )
          Spacer(Modifier.height(6.dp))
          Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
              Text(
                total?.let { if (precise) java.text.NumberFormat.getIntegerInstance().format(it) else formatTokensShort(it) } ?: "—",
                style = (if (precise) MaterialTheme.typography.headlineMedium
                  else if (wide) MaterialTheme.typography.displayLarge
                  else MaterialTheme.typography.displayMedium).copy(
                  fontWeight = FontWeight.SemiBold,
                  fontFeatureSettings = "tnum"
                ),
                color = coui.labelPrimary
              )
              Spacer(Modifier.height(4.dp))
              Text(
                "估算费用  " + (period?.costUsd?.let { cost.format(it) } ?: "—"),
                style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Medium),
                color = coui.primaryText
              )
            }
            if (wide && trailing != null) trailing()
            if (trailing == null && !precise && this@BoxWithConstraints.maxWidth >= 268.dp &&
                androidx.compose.ui.platform.LocalDensity.current.fontScale <= 1.15f) {
              Box(
                modifier = Modifier
                  .size(52.dp)
                  .couiSoftCapsuleShadow(
                    color = coui.primary.copy(alpha = if (coui.isDark) 0.42f else 0.30f),
                    blurRadius = 14.dp,
                    offsetY = 6.dp
                  )
                  .clip(CircleShape)
                  .background(emblemBrush, CircleShape)
                  .border(1.dp, Color.White.copy(alpha = 0.38f), CircleShape),
                contentAlignment = Alignment.Center
              ) {
                Icon(
                  painterResource(Symbols.Poll),
                  null,
                  Modifier.size(24.dp),
                  tint = coui.onPrimary
                )
              }
            }
          }
          if (!wide && trailing != null) Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { trailing() }
        }
      }
    }
    return
  }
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
  val pages = LocalComponentStyle.current.presentation.pages
  if (pages != null) return pages.CompactMetricCard(title, period, modifier)
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  val cost = rememberCostFormatter()
  val tileShape = if (coui != null) com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes.InnerTile else GroupShapes.cardCorner
  val tileBg = coui?.container4 ?: colors.surfaceContainerHighest
  Column(
    modifier
      .fillMaxWidth()
      .clip(tileShape)
      .background(tileBg)
      .then(if (coui == null) Modifier.border(0.5.dp, colors.outlineVariant, tileShape) else Modifier)
      .padding(Space.m)
  ) {
    Text(
      title.uppercase(),
      style = MaterialTheme.typography.labelSmall,
      fontWeight = FontWeight.SemiBold,
      letterSpacing = 0.5.sp,
      color = coui?.labelSecondary ?: colors.onSurfaceVariant
    )
    Spacer(Modifier.height(Space.xs))
    Text(
      period?.totalTokens?.let { formatTokensShort(it) } ?: "—",
      style = MaterialTheme.typography.titleLargeEmphasized.copy(fontFeatureSettings = "tnum"),
      color = coui?.labelPrimary ?: colors.onSurface,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
    Text(
      cost.format(period?.costUsd ?: 0.0, compact = true),
      style = MaterialTheme.typography.bodySmall,
      color = coui?.labelSecondary ?: colors.onSurfaceVariant,
      maxLines = 1,
      overflow = TextOverflow.Ellipsis
    )
  }
}

@Composable
fun RealtimeStatusChip(status: RealtimeStatus, modifier: Modifier = Modifier) {
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  // The *_ON_SUBTLE foregrounds exist because the base hues fall below 4.5:1 on
  // their own tint — warning measures 2.83:1 in light mode.  Caption-sized text
  // cannot ride that pairing.
  val (label, tint, fg) = when (status) {
    RealtimeStatus.Live ->
      Triple("实时连接", coui?.successContainer ?: colors.successContainer, coui?.onSuccessContainer ?: colors.onSuccessContainer)
    RealtimeStatus.Reconnecting ->
      Triple("重连中", coui?.warningContainer ?: colors.warningContainer, coui?.onWarningContainer ?: colors.onWarningContainer)
    RealtimeStatus.Disconnected ->
      Triple("已断开", coui?.errorContainer ?: colors.errorContainer, coui?.onErrorContainer ?: colors.onErrorContainer)
  }
  val chipShape = if (coui != null) CircleShape else GroupShapes.controlCorner
  Row(
    modifier
      .clip(chipShape)
      .background(tint)
      .padding(horizontal = if (coui != null) 10.dp else Space.s, vertical = if (coui != null) 5.dp else Space.xs),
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
