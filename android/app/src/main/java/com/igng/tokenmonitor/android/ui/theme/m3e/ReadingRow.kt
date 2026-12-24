package com.igng.tokenmonitor.android.ui.theme.m3e

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.components.DisclosureChevron
import com.igng.tokenmonitor.android.ui.components.ListGroupPosition
import com.igng.tokenmonitor.android.ui.components.focusOutline
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space

@Composable
internal fun ReadingRow(
  primary: String, modifier: Modifier, secondary: String?, tertiary: String?,
  leading: @Composable (() -> Unit)?, trailing: @Composable (() -> Unit)?,
  trailingPrimary: String?, trailingSecondary: String?,
  disclosure: Boolean, onClick: (() -> Unit)?, onLongClick: (() -> Unit)?, selected: Boolean,
  contentPadding: Dp, dividerAbove: Boolean, groupPosition: ListGroupPosition?,
  footer: (@Composable () -> Unit)? = null
) {
  val shape = if (groupPosition == null) GroupShapes.smallCorner else readingShape(groupPosition)
  val colors = MaterialTheme.colorScheme
  val type = MaterialTheme.typography
  val selection by animateFloatAsState(
    if (selected) 1f else 0f, MaterialTheme.motionScheme.fastEffectsSpec(), label = "rowSelection"
  )
  val ink = lerp(colors.onSurface, colors.onSecondaryContainer, selection)
  val muted = lerp(colors.onSurfaceVariant, colors.onSecondaryContainer, selection)
  val surface = modifier.fillMaxWidth().padding(top = if (dividerAbove) Space.xxs else 0.dp)
    .clip(shape).background(lerp(colors.surfaceContainerLow, colors.secondaryContainer, selection))
    .then(if (selected) Modifier.semantics { this.selected = true } else Modifier)
  val target = if (onClick == null) surface else {
    val interaction = remember { MutableInteractionSource() }
    surface.focusOutline(interaction, shape).combinedClickable(
      interactionSource = interaction, indication = ripple(), role = Role.Button,
      // The model workspace sends a single, preference-aware selection haptic.
      hapticFeedbackEnabled = false, onClick = onClick, onLongClick = onLongClick,
      onLongClickLabel = if (onLongClick != null) "加入对比" else null
    )
  }

  // Measure the amounts and actions before allocating space to the name.
  // Keep the same children (and any focused control) when the window changes size.
  Layout(
    modifier = target.heightIn(min = 56.dp).padding(horizontal = contentPadding, vertical = Space.m),
    content = {
      Box { leading?.invoke() }
      Column(verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
        Text(primary, style = type.titleMedium, color = ink)
        if (!secondary.isNullOrBlank()) Text(secondary, style = type.bodyMedium, color = muted)
        if (!tertiary.isNullOrBlank()) Text(tertiary, style = type.bodySmall, color = muted)
      }
      FlowRow(
        horizontalArrangement = Arrangement.spacedBy(Space.m, Alignment.End),
        verticalArrangement = Arrangement.spacedBy(Space.xs),
        itemVerticalAlignment = Alignment.CenterVertically
      ) {
        if (trailingPrimary != null || trailingSecondary != null) {
          Column(horizontalAlignment = Alignment.End) {
            if (trailingPrimary != null) Text(trailingPrimary, style = type.titleMediumEmphasized, color = ink)
            if (trailingSecondary != null) Text(trailingSecondary,
              style = type.bodyMedium.copy(fontFeatureSettings = "tnum"), color = muted)
          }
        }
        trailing?.invoke()
      }
      Box { if (disclosure) DisclosureChevron(tintOverride = muted) }
      if (footer != null) Box(Modifier.padding(top = Space.s)) { footer() }
    }
  ) { slots, constraints ->
    val loose = constraints.copy(minWidth = 0, minHeight = 0)
    val gap = Space.m.roundToPx()
    val icon = slots[0].measure(loose)
    val extras = slots[2].measure(loose)
    val arrow = slots[3].measure(loose)
    val bottom = slots.getOrNull(4)?.measure(loose)
    val start = if (icon.width > 0) icon.width + gap else 0
    val end = if (arrow.width > 0) arrow.width + Space.xs.roundToPx() else 0
    val space = (loose.maxWidth - start - end).coerceAtLeast(0)
    val widths = RowWidths(space, extras.width, gap, type.titleMedium.fontSize.toPx())
    val stack = widths.stacked
    val name = slots[1].measure(loose.copy(maxWidth = widths.name))
    val top = maxOf(icon.height, name.height, arrow.height, if (stack) 0 else extras.height)
    val height = if (stack) top + Space.s.roundToPx() + extras.height else maxOf(top, constraints.minHeight)
    layout(loose.maxWidth, height + (bottom?.height ?: 0)) {
      val center = if (stack) top else height
      icon.placeRelative(0, (center - icon.height) / 2)
      name.placeRelative(start, (center - name.height) / 2)
      arrow.placeRelative(loose.maxWidth - arrow.width, (center - arrow.height) / 2)
      bottom?.placeRelative(0, height)
      if (stack) extras.placeRelative(loose.maxWidth - extras.width, height - extras.height)
      else extras.placeRelative(loose.maxWidth - end - extras.width, (center - extras.height) / 2)
    }
  }
}

/** When filtering exposes a new group edge, change only its corners and keep the text still. */
@Composable
private fun readingShape(position: ListGroupPosition): RoundedCornerShape {
  val move = MaterialTheme.motionScheme.fastSpatialSpec<Dp>()
  val top by animateDpAsState(
    if (position == ListGroupPosition.First || position == ListGroupPosition.Single) 24.dp else 6.dp,
    move, label = "readingTop"
  )
  val bottom by animateDpAsState(
    if (position == ListGroupPosition.Last || position == ListGroupPosition.Single) 24.dp else 6.dp,
    move, label = "readingBottom"
  )
  return RoundedCornerShape(top, top, bottom, bottom)
}
