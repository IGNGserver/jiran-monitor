@file:OptIn(androidx.compose.material3.ExperimentalMaterial3ExpressiveApi::class)

package com.igng.tokenmonitor.android.ui.theme.m3e

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.IconAction
import com.igng.tokenmonitor.android.ui.components.Symbols
import com.igng.tokenmonitor.android.ui.components.ListGroupPosition
import com.igng.tokenmonitor.android.ui.components.MaterialComponents
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.components.focusOutline
import com.igng.tokenmonitor.android.ui.theme.Space

internal object ExpressiveComponents : MaterialComponents() {
  @Composable
  override fun ActionButton(
    label: String, onClick: () -> Unit, modifier: Modifier, variant: ActionStyle,
    enabled: Boolean, filledWidth: Boolean, leadingIcon: Int?, contentDescription: String?
  ) {
    val target = modifier.then(if (filledWidth) Modifier.fillMaxWidth() else Modifier)
      .sizeIn(minWidth = TouchMin, minHeight = TouchMin)
      .semantics { if (contentDescription != null) this.contentDescription = contentDescription }
    val shapes = ButtonDefaults.shapes()
    val body: @Composable RowScope.() -> Unit = {
      if (leadingIcon != null) {
        Icon(painterResource(leadingIcon), null, Modifier.size(ButtonDefaults.IconSize))
        Spacer(Modifier.width(ButtonDefaults.IconSpacing))
      }
      Text(label)
    }
    when (variant) {
      ActionStyle.Filled -> Button(onClick, shapes, target, enabled, content = body)
      ActionStyle.Outline -> OutlinedButton(onClick, shapes, target, enabled, content = body)
      ActionStyle.Subtle -> FilledTonalButton(onClick, shapes, target, enabled, content = body)
      ActionStyle.Quiet -> TextButton(
        onClick, shapes, target, enabled, contentPadding = PaddingValues(Space.s), content = body
      )
    }
  }

  @Composable
  override fun DetailBar(
    title: String, modifier: Modifier, onBack: (() -> Unit)?,
    onHome: (() -> Unit)?, scrolled: () -> Boolean, subtitle: String?,
    actions: @Composable RowScope.() -> Unit
  ) {
    val colors = MaterialTheme.colorScheme
    val background by animateColorAsState(
      if (scrolled()) colors.surfaceContainer else colors.surface,
      MaterialTheme.motionScheme.fastEffectsSpec(), label = "detailBar"
    )
    TopAppBar(
      modifier = modifier, windowInsets = WindowInsets(0),
      colors = TopAppBarDefaults.topAppBarColors(containerColor = background),
      title = {
        Text(title, Modifier.semantics { heading() }, maxLines = 2, overflow = TextOverflow.Ellipsis,
          style = MaterialTheme.typography.titleLargeEmphasized)
      },
      subtitle = {
        if (!subtitle.isNullOrBlank()) {
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant,
              maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
      },
      navigationIcon = {
        if (onBack != null) IconAction(Symbols.Back, stringResource(R.string.back), onBack)
      },
      actions = {
        actions()
        if (onHome != null) IconAction(Symbols.Home, stringResource(R.string.back_overview), onHome)
      }
    )
  }

  @Composable
  override fun RadioRow(
    selected: Boolean, onSelect: () -> Unit, label: String, modifier: Modifier,
    description: String?, leading: @Composable (() -> Unit)?
  ) {
    val interaction = remember { MutableInteractionSource() }
    val colors = MaterialTheme.colorScheme
    val shape = MaterialTheme.shapes.medium
    val background by animateColorAsState(
      if (selected) colors.secondaryContainer else colors.secondaryContainer.copy(alpha = 0f),
      MaterialTheme.motionScheme.fastEffectsSpec(), label = "choice"
    )
    val ink by animateColorAsState(
      if (selected) colors.onSecondaryContainer else colors.onSurface,
      MaterialTheme.motionScheme.fastEffectsSpec(), label = "choiceLabel"
    )
    Row(
      modifier.fillMaxWidth().clip(shape).background(background)
        .focusOutline(interaction, shape)
        .selectable(selected, interaction, ripple(), role = Role.RadioButton, onClick = onSelect)
        .heightIn(min = 56.dp).padding(horizontal = Space.m, vertical = Space.m),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(Space.m)
    ) {
      leading?.invoke()
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.xxs)) {
        Text(label, style = MaterialTheme.typography.bodyLarge, color = ink)
        if (!description.isNullOrBlank()) {
          Text(description, style = MaterialTheme.typography.bodyMedium,
            color = if (selected) ink else colors.onSurfaceVariant)
        }
      }
      RadioButton(selected, onClick = null)
    }
  }

  @Composable
  override fun OptionGroup(
    options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit,
    modifier: Modifier, scrollable: Boolean
  ) = ConnectedChoices(options, selectedIndex, onSelect, modifier, scrollable)

  @Composable
  override fun SectionTabs(
    options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier,
    contentPadding: Dp, showTrack: Boolean
  ) {
    val inset = modifier.padding(horizontal = contentPadding)
    if (showTrack) ReadingTabs(options, selectedIndex, onSelect, inset)
    else ConnectedChoices(options, selectedIndex, onSelect, inset, scrollable = options.size > 4)
  }

  @Composable
  override fun DataRow(
    primary: String, modifier: Modifier, secondary: String?, tertiary: String?,
    leading: @Composable (() -> Unit)?, trailing: @Composable (() -> Unit)?,
    trailingPrimary: String?, trailingSecondary: String?,
    disclosure: Boolean, onClick: (() -> Unit)?, onLongClick: (() -> Unit)?, selected: Boolean,
    contentPadding: Dp, dividerAbove: Boolean, groupPosition: ListGroupPosition?
  ) = ReadingRow(
    primary, modifier, secondary, tertiary, leading, trailing, trailingPrimary, trailingSecondary,
    disclosure, onClick, onLongClick, selected, contentPadding, dividerAbove, groupPosition
  )
}
