@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.material3.ExperimentalMaterial3ExpressiveApi::class)
package com.igng.tokenmonitor.android.ui.components

import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.input.*
import androidx.compose.ui.unit.*
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.theme.*

/** Stateless rendering hooks. A style can override individual controls and inherit the M3E defaults. */
internal open class MaterialComponents {
  @Composable
  open fun ActionButton(
    label: String, onClick: () -> Unit, modifier: Modifier,
    variant: ActionStyle, enabled: Boolean,
    filledWidth: Boolean, leadingIcon: Int?, contentDescription: String?
  ) {
    val target = modifier.then(if (filledWidth) Modifier.fillMaxWidth() else Modifier)
      .semantics { if (contentDescription != null) this.contentDescription = contentDescription }
    val body: @Composable RowScope.() -> Unit = {
      if (leadingIcon != null) {
        Icon(painterResource(leadingIcon), null, Modifier.size(20.dp))
        Spacer(Modifier.width(8.dp))
      }
      Text(label)
    }
    when (variant) {
      ActionStyle.Filled -> Button(onClick, target, enabled, content = body)
      ActionStyle.Outline -> OutlinedButton(onClick, target, enabled, content = body)
      ActionStyle.Subtle -> FilledTonalButton(onClick, target, enabled, content = body)
      ActionStyle.Quiet -> TextButton(onClick, target, enabled, content = body)
    }
  }

  @Composable
  open fun IconAction(
    icon: Int, contentDescription: String, onClick: (() -> Unit)?, modifier: Modifier,
    enabled: Boolean, tint: Color,
    targetSize: Dp, iconSize: Dp
  ) {
    IconButton({ onClick?.invoke() }, modifier.sizeIn(minWidth = maxOf(targetSize, TouchMin),
      minHeight = maxOf(targetSize, TouchMin)), enabled && onClick != null) {
      Icon(painterResource(icon), contentDescription, Modifier.size(iconSize),
        if (enabled) tint else MaterialTheme.colorScheme.onSurface.copy(alpha = .38f))
    }
  }

  @Composable
  open fun SwitchRow(
    checked: Boolean, onCheckedChange: (Boolean) -> Unit, modifier: Modifier,
    enabled: Boolean, label: String, showLabel: Boolean
  ) {
    if (!showLabel) Switch(checked, onCheckedChange, modifier.semantics { contentDescription = label }, enabled = enabled)
    else Row(modifier.fillMaxWidth().toggleable(value = checked, enabled = enabled, role = Role.Switch, onValueChange = onCheckedChange)
      .heightIn(min = TouchMin), verticalAlignment = Alignment.CenterVertically) {
      Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
      Switch(checked, null, enabled = enabled)
    }
  }

  @Composable
  open fun FormField(
    value: String, onValueChange: (String) -> Unit, label: String, modifier: Modifier,
    enabled: Boolean, readOnly: Boolean, singleLine: Boolean,
    isPassword: Boolean, supportingText: String?, errorText: String?,
    placeholder: String?, keyboardType: KeyboardType,
    clearable: Boolean
  ) {
    val message = errorText ?: supportingText
    OutlinedTextField(
      value, onValueChange, modifier.fillMaxWidth(), enabled, readOnly,
      label = label.takeIf { it.isNotBlank() }?.let { { Text(it) } }, singleLine = singleLine, isError = errorText != null,
      supportingText = message?.let { { Text(it) } }, placeholder = placeholder?.let { { Text(it) } },
      shape = MaterialTheme.shapes.medium,
      keyboardOptions = KeyboardOptions(keyboardType = if (isPassword) KeyboardType.Password else keyboardType, autoCorrectEnabled = if (isPassword) false else null),
      visualTransformation = if (isPassword) PasswordVisualTransformation() else VisualTransformation.None,
      trailingIcon = if (clearable && enabled && !readOnly && value.isNotEmpty()) {
        { IconAction(Symbols.Dismiss, "清空", { onValueChange("") }) }
      } else null
    )
  }

  @Composable
  open fun FormDialog(
    onDismissRequest: () -> Unit, modifier: Modifier, title: String?,
    subtitle: String?, confirmText: String?, onConfirm: (() -> Unit)?,
    dismissText: String?, body: @Composable ColumnScope.() -> Unit
  ) {
    AlertDialog(
      onDismissRequest, modifier = modifier.imePadding(),
      title = title?.let { { Text(it) } },
      text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          subtitle?.let { Text(it, color = MaterialTheme.colorScheme.onSurfaceVariant) }
          body()
        }
      },
      confirmButton = {
        if (confirmText != null) TextButton({ onConfirm?.invoke() }, enabled = onConfirm != null) { Text(confirmText) }
      },
      dismissButton = dismissText?.let { { TextButton(onDismissRequest) { Text(it) } } }
    )
  }

  @Composable
  open fun Busy(
    modifier: Modifier, size: Dp, strokeWidth: Dp,
    color: Color
  ) {
    if (!motionEnabled()) Icon(painterResource(Symbols.ArrowSync), "正在加载", modifier.size(size), tint = color)
    else if (size >= 28.dp) LoadingIndicator(modifier.size(size), color = color)
    else CircularProgressIndicator(modifier.size(size), color = color, strokeWidth = strokeWidth)
  }

  @Composable
  open fun Meter(fraction: Float, modifier: Modifier) {
    LinearProgressIndicator(progress = { fraction.coerceIn(0f, 1f) }, modifier = modifier.fillMaxWidth())
  }

  @Composable
  open fun ColoredMeter(fraction: Float, color: Color, modifier: Modifier, trackColor: Color) {
    LinearProgressIndicator(
      progress = { fraction.coerceIn(0f, 1f) }, modifier = modifier.fillMaxWidth(),
      color = color, trackColor = trackColor
    )
  }

  @Composable
  open fun RadioRow(
    selected: Boolean, onSelect: () -> Unit, label: String, modifier: Modifier,
    description: String?, leading: @Composable (() -> Unit)?
  ) {
    Row(modifier.fillMaxWidth().selectable(selected, role = Role.RadioButton, onClick = onSelect)
      .heightIn(min = 56.dp).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      leading?.invoke()
      Column(Modifier.weight(1f)) {
        Text(label, style = MaterialTheme.typography.bodyLarge)
        if (description != null) Text(description, style = MaterialTheme.typography.bodySmall)
      }
      RadioButton(selected, null)
    }
  }

  @Composable
  open fun OptionGroup(
    options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit,
    modifier: Modifier, scrollable: Boolean
  ) {
    BoxWithConstraints(modifier.fillMaxWidth()) {
      val font = LocalDensity.current.fontScale
      val scroll = scrollable || options.maxOf { maxOf(52, (it.length * 15 * font + 14).toInt()) }.dp * options.size > maxWidth
      val track = rememberScrollState()
      val density = LocalDensity.current
      val width = maxWidth
      LaunchedEffect(selectedIndex, width, track.maxValue) {
        if (scroll && track.maxValue in 1 until Int.MAX_VALUE && options.size > 1)
          track.scrollTo((track.maxValue.toLong() * selectedIndex / options.lastIndex).toInt().coerceAtLeast(0))
      }
      Row(Modifier.selectableGroup().then(if (scroll) Modifier.horizontalScroll(track) else Modifier.fillMaxWidth()),
        horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        options.forEachIndexed { index, text ->
          val checked = index == selectedIndex
          ToggleButton(
            checked, { if (!checked) onSelect(index) },
            modifier = (if (scroll) Modifier else Modifier.weight(1f)).semantics {
              role = Role.RadioButton
              selected = checked
            },
            shapes = when (index) {
              0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
              options.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
              else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
            },
            contentPadding = PaddingValues(horizontal = if (scroll) 16.dp else 6.dp, vertical = 8.dp)
          ) {
            if (checked && (scroll || width / options.size >= 90.dp * density.fontScale)) {
              Icon(painterResource(Symbols.Checkmark), null, Modifier.size(16.dp))
              Spacer(Modifier.width(4.dp))
            }
            Text(text)
          }
        }
      }
    }
  }

  @Composable
  open fun SelectionCheck(checked: Boolean, modifier: Modifier, enabled: Boolean) {
    Checkbox(checked, null, modifier, enabled)
  }

  @Composable
  open fun DetailBar(
    title: String, modifier: Modifier, onBack: (() -> Unit)?,
    onHome: (() -> Unit)?, scrolled: () -> Boolean, subtitle: String?,
    actions: @Composable RowScope.() -> Unit
  ) {
    val background = if (scrolled()) MaterialTheme.colorScheme.surfaceContainer else MaterialTheme.colorScheme.surface
    TopAppBar(
      title = {
        Column {
          Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLargeEmphasized,
            maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
          if (!subtitle.isNullOrBlank()) Text(subtitle, style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
      },
      modifier = modifier, windowInsets = WindowInsets(0),
      colors = TopAppBarDefaults.topAppBarColors(containerColor = background),
      navigationIcon = { if (onBack != null) IconAction(Symbols.Back, stringResource(R.string.back), onBack) },
      actions = {
        actions()
        if (onHome != null) IconAction(Symbols.Home, stringResource(R.string.back_overview), onHome)
      }
    )
  }

  @Composable
  open fun DataRow(
    primary: String, modifier: Modifier, secondary: String?, tertiary: String?,
    leading: @Composable (() -> Unit)?, trailing: @Composable (() -> Unit)?,
    trailingPrimary: String?, trailingSecondary: String?,
    disclosure: Boolean, onClick: (() -> Unit)?, onLongClick: (() -> Unit)?, selected: Boolean,
    contentPadding: Dp, dividerAbove: Boolean, groupPosition: ListGroupPosition?
  ) {
    val scheme = MaterialTheme.colorScheme
    val shape = when (groupPosition) {
      ListGroupPosition.First -> androidx.compose.foundation.shape.RoundedCornerShape(24.dp,24.dp,6.dp,6.dp)
      ListGroupPosition.Last -> androidx.compose.foundation.shape.RoundedCornerShape(6.dp,6.dp,24.dp,24.dp)
      ListGroupPosition.Single -> GroupShapes.cardCorner
      else -> GroupShapes.smallCorner
    }
    val surface = modifier.fillMaxWidth().padding(top = if (dividerAbove) 3.dp else 0.dp)
      .clip(shape).background(if (selected) scheme.secondaryContainer else scheme.surfaceContainerLow)
      .then(if (selected) Modifier.semantics { this.selected = true } else Modifier)
    val interaction = remember { MutableInteractionSource() }
    val interactive = if (onLongClick != null && onClick != null) {
      surface.combinedClickable(onClick = onClick, onLongClick = onLongClick, onLongClickLabel = "加入对比")
    } else surface.actionable(interaction, onClick, focusShape = shape)
    BoxWithConstraints(interactive
      .heightIn(min = 60.dp).padding(horizontal = contentPadding, vertical = 12.dp), contentAlignment = Alignment.CenterStart) {
      val stack = LocalDensity.current.fontScale >= 1.3f || maxWidth < 265.dp
      val figures: @Composable () -> Unit = {
        if (trailingPrimary != null || trailingSecondary != null) {
          Column(horizontalAlignment = if (stack) Alignment.Start else Alignment.End) {
            if (trailingPrimary != null) Text(trailingPrimary, style = MaterialTheme.typography.titleMediumEmphasized.copy(fontFeatureSettings = "tnum"))
            if (trailingSecondary != null) Text(trailingSecondary, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
          }
        }
      }
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        leading?.invoke()
        Column(Modifier.weight(1f)) {
          Text(primary, style = MaterialTheme.typography.titleMedium)
          if (!secondary.isNullOrBlank()) Text(secondary, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
          if (!tertiary.isNullOrBlank()) Text(tertiary, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
          if (stack) {
            figures()
            trailing?.invoke()
          }
        }
        if (!stack) Box(Modifier.widthIn(max = this@BoxWithConstraints.maxWidth * .42f)) { figures() }
        if (!stack) trailing?.invoke()
        if (disclosure) DisclosureChevron()
      }
    }
  }

  @Composable
  open fun SectionTabs(
    options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit, modifier: Modifier,
    contentPadding: Dp, showTrack: Boolean
  ) {
    val inset = modifier.padding(horizontal = contentPadding)
    if (!showTrack) {
      OptionGroup(options, selectedIndex, onSelect, inset)
      return
    }
    BoxWithConstraints(inset.fillMaxWidth()) {
      val font = LocalDensity.current.fontScale
      val unit = maxWidth / options.size
      val scroll = options.any { maxOf(48f, it.length * 14f * font + 18f).dp > unit }
      val tabs: @Composable () -> Unit = {
        options.forEachIndexed { index, text ->
          Tab(index == selectedIndex, { onSelect(index) }) {
            Text(text, style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(vertical = 14.dp))
          }
        }
      }
      if (scroll) PrimaryScrollableTabRow(selectedTabIndex = selectedIndex, edgePadding = 0.dp, tabs = tabs)
      else PrimaryTabRow(selectedTabIndex = selectedIndex, tabs = tabs)
    }
  }

  @Composable
  open fun AppCard(
    modifier: Modifier,
    onClick: (() -> Unit)?,
    shape: Shape,
    contentPadding: Dp,
    filled: Boolean,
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
}
