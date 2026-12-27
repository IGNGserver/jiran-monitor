package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.Destination
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.theme.ThemePages

/** A group owns the outer shape. Its child rows share a continuous press and divider surface. */
internal val LocalMiuixGroup = staticCompositionLocalOf { false }

/** All library types stay behind the optional provider, including page chrome and popups. */
internal abstract class MiuixComponents : MaterialComponents() {
  abstract val pages: ThemePages?

  @Composable
  abstract fun Provide(scheme: ColorScheme, dark: Boolean, motion: Boolean, content: @Composable () -> Unit)

  @Composable
  open fun CompactNavigation(
    route: String?, showBar: Boolean, select: (Destination) -> Unit, content: @Composable () -> Unit
  ) = MiuixNavigation(this, route, showBar, select, content)

  @Composable
  abstract fun NavigationSurface(content: @Composable RowScope.() -> Unit)

  @Composable
  abstract fun RailSurface(
    route: String?, select: (Destination) -> Unit, expanded: Boolean, content: @Composable ColumnScope.() -> Unit
  )

  @Composable
  abstract fun Messages(host: SnackbarHostState)

  @Composable
  protected abstract fun RadioMark(selected: Boolean)

  @Composable
  protected abstract fun SettingRow(
    primary: String, secondary: String?, leading: @Composable (() -> Unit)?, disclosure: Boolean, padding: Dp
  )

  @Composable
  override fun Meter(fraction: Float, modifier: Modifier) {
    if (!fraction.isFinite()) {
      Busy(modifier, 20.dp, 2.dp, MaterialTheme.colorScheme.primary)
      return
    }
    val value = fraction.coerceIn(0f, 1f)
    MiuixBar(value, modifier.progressSemantics(value))
  }

  @Composable
  override fun OptionGroup(
    options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier, scrollable: Boolean
  ) = MiuixOptions(options, selectedIndex, onSelect, modifier, scrollable, tabs = false, underline = false)

  @Composable
  override fun SectionTabs(
    options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier,
    contentPadding: Dp, showTrack: Boolean
  ) = MiuixOptions(options, selectedIndex, onSelect, modifier.padding(horizontal = contentPadding),
    scrollable = false, tabs = true, underline = showTrack)

  @Composable
  override fun RadioRow(
    selected: Boolean, onSelect: () -> Unit, label: String, modifier: Modifier,
    description: String?, leading: @Composable (() -> Unit)?
  ) {
    val colors = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val shape = MaterialTheme.shapes.medium
    Row(
      modifier.fillMaxWidth().clip(shape).focusOutline(interaction, shape)
        .selectable(selected, interactionSource = interaction, role = Role.RadioButton, onClick = onSelect)
        .heightIn(min = 56.dp).padding(horizontal = 12.dp, vertical = 10.dp),
      verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      leading?.invoke()
      Column(Modifier.weight(1f)) {
        Text(label, style = MaterialTheme.typography.bodyLarge, color = if (selected) colors.primary else colors.onSurface)
        if (!description.isNullOrBlank()) {
          Text(description, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
        }
      }
      RadioMark(selected)
    }
  }

  @Composable
  override fun DetailBar(
    title: String, modifier: Modifier, onBack: (() -> Unit)?, onHome: (() -> Unit)?,
    scrolled: () -> Boolean, subtitle: String?, actions: @Composable RowScope.() -> Unit
  ) {
    val colors = MaterialTheme.colorScheme
    BoxWithConstraints(
      modifier.fillMaxWidth().background(if (scrolled()) colors.surfaceContainerLow else colors.surface)
        .padding(horizontal = 6.dp, vertical = 4.dp)
    ) {
      val stack = maxWidth < 280.dp * LocalDensity.current.fontScale.coerceIn(1f, 1.5f)
      val lines = if (maxHeight < 440.dp) 1 else 2
      val labels: @Composable (Modifier) -> Unit = { inset ->
        Column(inset.padding(horizontal = 6.dp)) {
          Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge,
            maxLines = lines, overflow = TextOverflow.Ellipsis)
          if (!subtitle.isNullOrBlank()) Text(subtitle, style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant, maxLines = lines, overflow = TextOverflow.Ellipsis)
        }
      }
      Column {
        Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
          if (onBack != null) IconAction(Symbols.Back, stringResource(R.string.back), onBack)
          if (stack) {
            // Keep back and home reachable even when a large text action needs to scroll.
            Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()),
              horizontalArrangement = Arrangement.End, content = actions)
          } else {
            labels(Modifier.weight(1f))
            actions()
          }
          if (onHome != null) IconAction(Symbols.Home, stringResource(R.string.back_overview), onHome)
        }
        if (stack) labels(Modifier.fillMaxWidth().padding(bottom = 6.dp))
      }
    }
  }

  @Composable
  override fun DataRow(
    primary: String, modifier: Modifier, secondary: String?, tertiary: String?,
    leading: @Composable (() -> Unit)?, trailing: @Composable (() -> Unit)?,
    trailingPrimary: String?, trailingSecondary: String?,
    disclosure: Boolean, onClick: (() -> Unit)?, onLongClick: (() -> Unit)?, selected: Boolean,
    contentPadding: Dp, dividerAbove: Boolean, groupPosition: ListGroupPosition?
  ) {
    val colors = MaterialTheme.colorScheme
    val shape = if (LocalMiuixGroup.current) RoundedCornerShape(0.dp) else when (groupPosition) {
      ListGroupPosition.First -> RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp)
      ListGroupPosition.Last -> RoundedCornerShape(bottomStart = 20.dp, bottomEnd = 20.dp)
      ListGroupPosition.Middle -> RoundedCornerShape(0.dp)
      else -> MaterialTheme.shapes.large
    }
    val interaction = remember { MutableInteractionSource() }
    val target = modifier.fillMaxWidth().clip(shape)
      .background(if (selected) colors.primaryContainer else colors.surfaceContainerLow)
      .then(if (selected) Modifier.semantics { this.selected = true } else Modifier)
      .focusOutline(interaction, shape)
    val clickable = if (onClick == null) {
      target.semantics(mergeDescendants = trailing == null) { }
    } else target.combinedClickable(
      interactionSource = interaction, indication = LocalIndication.current, role = Role.Button,
      onClick = onClick, onLongClick = onLongClick,
      onLongClickLabel = if (onLongClick != null) "加入对比" else null,
      hapticFeedbackEnabled = false
    )
    Column(clickable) {
      if (dividerAbove) Spacer(Modifier.padding(
        start = contentPadding + if (leading == null) 0.dp else 40.dp, end = contentPadding)
        .fillMaxWidth().height(.5.dp).background(colors.outlineVariant))
      // The kit's setting row measures its end slot intrinsically. Keep arbitrary trailing
      // controls and stacked comparisons in the adaptive layout below.
      if (!selected && tertiary == null && trailing == null && trailingPrimary == null && trailingSecondary == null) {
        SettingRow(primary, secondary, leading, disclosure, contentPadding)
        return@Column
      }
      BoxWithConstraints(Modifier.fillMaxWidth().heightIn(min = 60.dp)
        .padding(horizontal = contentPadding, vertical = 12.dp), contentAlignment = Alignment.CenterStart) {
        val stack = maxWidth < 285.dp || LocalDensity.current.fontScale >= 1.3f ||
          (trailing != null && (trailingPrimary != null || trailingSecondary != null))
        val ink = if (selected) colors.onPrimaryContainer else colors.onSurface
        val muted = if (selected) ink else colors.onSurfaceVariant
        val figures: @Composable () -> Unit = {
          if (trailingPrimary != null || trailingSecondary != null) {
            Column(
              if (stack) Modifier.padding(top = 4.dp) else Modifier.widthIn(max = maxWidth * .40f),
              horizontalAlignment = if (stack) Alignment.Start else Alignment.End
            ) {
              if (trailingPrimary != null) Text(trailingPrimary, style = MaterialTheme.typography.titleMedium, color = ink)
              if (trailingSecondary != null) Text(trailingSecondary, style = MaterialTheme.typography.bodySmall, color = muted)
            }
          }
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(10.dp)) {
          leading?.invoke()
          Column(Modifier.weight(1f)) {
            Text(primary, style = MaterialTheme.typography.bodyLarge, color = ink)
            if (!secondary.isNullOrBlank()) Text(secondary, style = MaterialTheme.typography.bodyMedium, color = muted)
            if (!tertiary.isNullOrBlank()) Text(tertiary, style = MaterialTheme.typography.bodySmall, color = muted)
            if (stack) {
              figures()
              trailing?.invoke()
            }
          }
          if (!stack) {
            figures()
            trailing?.invoke()
          }
          if (disclosure) DisclosureChevron(tintOverride = muted)
        }
      }
    }
  }
}

@Composable
internal fun MiuixBar(fraction: Float, modifier: Modifier = Modifier) {
  val colors = MaterialTheme.colorScheme
  Box(modifier.fillMaxWidth().height(7.dp).clip(CircleShape).background(colors.surfaceContainerHighest)) {
    if (fraction > 0f) Box(Modifier.fillMaxHeight().fillMaxWidth(fraction).background(colors.primary, CircleShape))
  }
}
