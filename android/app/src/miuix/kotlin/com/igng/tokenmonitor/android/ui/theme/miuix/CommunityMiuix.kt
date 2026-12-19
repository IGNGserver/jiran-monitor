package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.annotation.Keep
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.LocalOverscrollFactory
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.components.TouchMin
import com.igng.tokenmonitor.android.ui.components.focusOutline
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.motionEnabled
import top.yukonga.miuix.kmp.basic.Button
import top.yukonga.miuix.kmp.basic.ButtonDefaults
import top.yukonga.miuix.kmp.basic.Card
import top.yukonga.miuix.kmp.basic.CardDefaults
import top.yukonga.miuix.kmp.basic.NavigationBar
import top.yukonga.miuix.kmp.basic.Switch
import top.yukonga.miuix.kmp.basic.SwitchDefaults
import top.yukonga.miuix.kmp.theme.MiuixTheme
import top.yukonga.miuix.kmp.theme.darkColorScheme
import top.yukonga.miuix.kmp.theme.defaultTextStyles
import top.yukonga.miuix.kmp.theme.lightColorScheme

/** Loaded only when the build includes the toolkit and its service descriptor together. */
@Keep
internal class CommunityMiuix : MiuixComponents() {
  // Resolve the real kit before the style can be listed, including on a widget cold start.
  private val lightColors = lightColorScheme()
  private val darkColors = darkColorScheme()

  @Composable
  override fun Provide(scheme: ColorScheme, dark: Boolean, motion: Boolean, content: @Composable () -> Unit) {
    val colors = remember(scheme, dark) {
      (if (dark) darkColors else lightColors).copy(
        primary = scheme.primary, onPrimary = scheme.onPrimary,
        primaryVariant = scheme.primary, onPrimaryVariant = scheme.onPrimary,
        primaryContainer = scheme.primaryContainer, onPrimaryContainer = scheme.onPrimaryContainer,
        secondaryVariant = scheme.surfaceContainerHighest, onSecondaryVariant = scheme.onSurface,
        background = scheme.surface, onBackground = scheme.onSurface,
        surface = scheme.surface, onSurface = scheme.onSurface,
        surfaceContainer = scheme.surfaceContainerLow, onSurfaceContainer = scheme.onSurface,
        onSurfaceContainerVariant = scheme.onSurfaceVariant, dividerLine = scheme.outlineVariant,
        error = scheme.error, onError = scheme.onError
      )
    }
    val type = MaterialTheme.typography
    val text = remember(type) {
      defaultTextStyles(
        main = type.bodyLarge, body1 = type.bodyLarge, body2 = type.bodyMedium,
        button = type.titleMedium, title1 = type.headlineLarge, title2 = type.headlineMedium,
        footnote1 = type.bodySmall, footnote2 = type.labelSmall
      )
    }
    val standardIndication = LocalIndication.current
    MiuixTheme(colors = colors, textStyles = text) {
      CompositionLocalProvider(
        LocalContentColor provides scheme.onSurface,
        LocalIndication provides if (motion) LocalIndication.current else standardIndication,
        LocalOverscrollFactory provides if (motion) LocalOverscrollFactory.current else null,
        content = content
      )
    }
  }

  @Composable
  override fun NavigationSurface(content: @Composable RowScope.() -> Unit) {
    // The compact shell has already consumed the display cutout, system bars and IME.
    NavigationBar(color = MaterialTheme.colorScheme.surfaceContainerLow, showDivider = false,
      defaultWindowInsetsPadding = false, content = content)
  }

  @Composable
  override fun ActionButton(
    label: String, onClick: () -> Unit, modifier: Modifier, variant: ActionStyle, enabled: Boolean,
    filledWidth: Boolean, leadingIcon: Int?, contentDescription: String?
  ) {
    val scheme = MaterialTheme.colorScheme
    val ink = when {
      !enabled -> scheme.onSurface.copy(alpha = .38f)
      variant == ActionStyle.Filled -> scheme.onPrimary
      variant == ActionStyle.Subtle -> scheme.onSurface
      else -> scheme.primary
    }
    val fill = when (variant) {
      ActionStyle.Filled -> scheme.primary
      ActionStyle.Subtle -> scheme.surfaceContainerHighest
      else -> Color.Transparent
    }
    val interaction = remember { MutableInteractionSource() }
    val shape = RoundedCornerShape(24.dp)
    val target = modifier.then(if (filledWidth) Modifier.fillMaxWidth() else Modifier)
      .semantics { if (contentDescription != null) this.contentDescription = contentDescription }
      .then(if (variant == ActionStyle.Outline) Modifier.border(1.dp, scheme.outline, shape) else Modifier)
      .focusOutline(interaction, shape)
    Button(
      onClick = onClick, modifier = target, enabled = enabled, cornerRadius = 24.dp,
      minWidth = TouchMin, minHeight = TouchMin, interactionSource = interaction,
      colors = ButtonDefaults.buttonColors(color = fill, contentColor = ink, disabledContentColor = ink,
        disabledColor = if (variant == ActionStyle.Filled) scheme.surfaceContainerHighest else Color.Transparent),
      insideMargin = PaddingValues(horizontal = if (variant == ActionStyle.Quiet) 10.dp else 18.dp, vertical = 10.dp)
    ) {
      if (leadingIcon != null) {
        Icon(painterResource(leadingIcon), null, Modifier.size(20.dp), tint = ink)
        Spacer(Modifier.width(8.dp))
      }
      Text(label, color = ink, style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center)
    }
  }

  @Composable
  override fun IconAction(
    icon: Int, contentDescription: String, onClick: (() -> Unit)?, modifier: Modifier,
    enabled: Boolean, tint: Color, targetSize: Dp, iconSize: Dp
  ) {
    val size = maxOf(TouchMin, targetSize)
    val active = enabled && onClick != null
    val interaction = remember { MutableInteractionSource() }
    Button(
      onClick = { onClick?.invoke() }, enabled = active, interactionSource = interaction,
      modifier = modifier.focusOutline(interaction, RoundedCornerShape(size / 2)),
      cornerRadius = size / 2, minWidth = size, minHeight = size, insideMargin = PaddingValues(0.dp),
      colors = ButtonDefaults.buttonColors(color = Color.Transparent, disabledColor = Color.Transparent)
    ) {
      Icon(painterResource(icon), contentDescription, Modifier.size(iconSize),
        tint = if (active) tint else MaterialTheme.colorScheme.onSurface.copy(alpha = .38f))
    }
  }

  @Composable
  override fun SwitchRow(
    checked: Boolean, onCheckedChange: (Boolean) -> Unit, modifier: Modifier,
    enabled: Boolean, label: String, showLabel: Boolean
  ) {
    val colors = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val motion = motionEnabled()
    val row = if (showLabel) modifier.fillMaxWidth() else modifier.semantics { contentDescription = label }
    Row(
      row.heightIn(min = TouchMin).focusOutline(interaction, MaterialTheme.shapes.medium)
        .toggleable(checked, enabled = enabled, role = Role.Switch, interactionSource = interaction,
          onValueChange = onCheckedChange),
      verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      if (showLabel) Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
      // The row owns keyboard and TalkBack actions. Keep native thumb dragging and let the
      // existing callback handle app haptics exactly once. Recreate only the animated thumb
      // when motion is disabled, leaving keyboard focus on the stable row.
      CompositionLocalProvider(LocalHapticFeedback provides silentFeedback) {
        key(if (motion) null else checked) {
          Switch(
            checked = checked, onCheckedChange = onCheckedChange, enabled = enabled,
            modifier = Modifier.focusProperties { canFocus = false }.clearAndSetSemantics { },
            colors = SwitchDefaults.switchColors(checkedThumbColor = colors.onPrimary,
              checkedTrackColor = colors.primary, uncheckedTrackColor = colors.outline,
              uncheckedThumbColor = colors.surfaceContainerLow)
          )
        }
      }
    }
  }

  @Composable
  override fun AppCard(
    modifier: Modifier, onClick: (() -> Unit)?, shape: Shape, contentPadding: Dp, filled: Boolean,
    content: @Composable ColumnScope.() -> Unit
  ) {
    if (shape != GroupShapes.cardCorner) {
      super.AppCard(modifier, onClick, shape, contentPadding, filled, content)
      return
    }
    val scheme = MaterialTheme.colorScheme
    val interaction = remember { MutableInteractionSource() }
    val rounded = MaterialTheme.shapes.large
    val target = if (onClick == null) modifier else modifier.heightIn(min = TouchMin)
      .clip(rounded).focusOutline(interaction, rounded)
      .clickable(interaction, LocalIndication.current, role = Role.Button, onClick = onClick)
    Card(
      modifier = target.fillMaxWidth(), cornerRadius = 20.dp, insideMargin = PaddingValues(contentPadding),
      colors = CardDefaults.defaultColors(
        color = if (filled) scheme.surfaceContainerLow else Color.Transparent, contentColor = scheme.onSurface
      ),
      content = content
    )
  }
}

private val silentFeedback = object : HapticFeedback {
  override fun performHapticFeedback(hapticFeedbackType: HapticFeedbackType) = Unit
}
