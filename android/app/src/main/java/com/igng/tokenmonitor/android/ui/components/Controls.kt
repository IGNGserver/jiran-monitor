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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.input.*
import androidx.compose.ui.unit.*
import com.igng.tokenmonitor.android.ui.theme.*

enum class ActionStyle { Filled, Outline, Subtle, Quiet }

@Composable
fun ActionButton(
  label: String, onClick: () -> Unit, modifier: Modifier = Modifier,
  variant: ActionStyle = ActionStyle.Filled, enabled: Boolean = true,
  filledWidth: Boolean = false, leadingIcon: Int? = null, contentDescription: String? = null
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
fun IconAction(
  icon: Int, contentDescription: String, onClick: (() -> Unit)?, modifier: Modifier = Modifier,
  enabled: Boolean = true, tint: Color = MaterialTheme.colorScheme.onSurface,
  targetSize: Dp = TouchMin, iconSize: Dp = 24.dp
) {
  IconButton({ onClick?.invoke() }, modifier.sizeIn(minWidth = maxOf(targetSize, TouchMin),
    minHeight = maxOf(targetSize, TouchMin)), enabled && onClick != null) {
    Icon(painterResource(icon), contentDescription, Modifier.size(iconSize),
      if (enabled) tint else MaterialTheme.colorScheme.onSurface.copy(alpha = .38f))
  }
}

@Composable
fun SwitchRow(
  checked: Boolean, onCheckedChange: (Boolean) -> Unit, modifier: Modifier = Modifier,
  enabled: Boolean = true, label: String, showLabel: Boolean = false
) {
  if (!showLabel) Switch(checked, onCheckedChange, modifier.semantics { contentDescription = label }, enabled = enabled)
  else Row(modifier.fillMaxWidth().toggleable(value = checked, enabled = enabled, role = Role.Switch, onValueChange = onCheckedChange)
    .heightIn(min = TouchMin), verticalAlignment = Alignment.CenterVertically) {
    Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
    Switch(checked, null, enabled = enabled)
  }
}

@Composable
fun FormField(
  value: String, onValueChange: (String) -> Unit, label: String, modifier: Modifier = Modifier,
  enabled: Boolean = true, readOnly: Boolean = false, singleLine: Boolean = true,
  isPassword: Boolean = false, supportingText: String? = null, errorText: String? = null,
  placeholder: String? = null, keyboardType: KeyboardType = KeyboardType.Text,
  clearable: Boolean = false
) {
  val message = errorText ?: supportingText
  OutlinedTextField(
    value, onValueChange, modifier.fillMaxWidth(), enabled, readOnly,
    label = label.takeIf { it.isNotBlank() }?.let { { Text(it) } }, singleLine = singleLine, isError = errorText != null,
    supportingText = message?.let { { Text(it) } }, placeholder = placeholder?.let { { Text(it) } },
    shape = MaterialTheme.shapes.medium,
    keyboardOptions = KeyboardOptions(keyboardType = if (isPassword) KeyboardType.Password else keyboardType),
    visualTransformation = if (isPassword) PasswordVisualTransformation() else VisualTransformation.None,
    trailingIcon = if (clearable && enabled && !readOnly && value.isNotEmpty()) {
      { IconAction(Symbols.Dismiss, "清空", { onValueChange("") }) }
    } else null
  )
}

@Composable
fun FormDialog(
  onDismissRequest: () -> Unit, modifier: Modifier = Modifier, title: String? = null,
  subtitle: String? = null, confirmText: String? = null, onConfirm: (() -> Unit)? = null,
  dismissText: String? = null, body: @Composable ColumnScope.() -> Unit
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
fun Busy(
  modifier: Modifier = Modifier, size: Dp = 32.dp, strokeWidth: Dp = 2.dp,
  color: Color = MaterialTheme.colorScheme.primary
) {
  if (!motionEnabled()) Icon(painterResource(Symbols.ArrowSync), "正在加载", modifier.size(size), tint = color)
  else if (size >= 28.dp) LoadingIndicator(modifier.size(size), color = color)
  else CircularProgressIndicator(modifier.size(size), color = color, strokeWidth = strokeWidth)
}

@Composable
fun Meter(fraction: Float, modifier: Modifier = Modifier) {
  LinearProgressIndicator(progress = { fraction.coerceIn(0f, 1f) }, modifier = modifier.fillMaxWidth())
}

@Composable
fun RadioRow(
  selected: Boolean, onSelect: () -> Unit, label: String, modifier: Modifier = Modifier,
  description: String? = null, leading: @Composable (() -> Unit)? = null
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
fun ChoiceRow(
  selected: Boolean, onSelect: () -> Unit, label: String, modifier: Modifier = Modifier,
  role: Role = Role.RadioButton, description: String? = null
) {
  RadioRow(selected, onSelect, label, modifier.semantics { this.role = role }, description)
}

@Composable
fun OptionGroup(
  options: List<String>, selectedIndex: Int, onSelect: (Int) -> Unit,
  modifier: Modifier = Modifier, scrollable: Boolean = options.size > 4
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
fun SelectionCheck(checked: Boolean, modifier: Modifier = Modifier, enabled: Boolean = true) {
  Checkbox(checked, null, modifier, enabled)
}

@Composable
fun Modifier.focusOutline(interaction: MutableInteractionSource, shape: Shape): Modifier =
  if (interaction.collectIsFocusedAsState().value) border(2.dp, MaterialTheme.colorScheme.primary, shape) else this

@Composable
fun Modifier.actionable(
  interaction: MutableInteractionSource, onClick: (() -> Unit)?, role: Role = Role.Button,
  enabled: Boolean = true, focusShape: Shape = GroupShapes.controlCorner
): Modifier = if (onClick == null) this else focusOutline(interaction, focusShape)
  .clickable(interaction, ripple(), enabled, role = role, onClick = onClick)
