package com.igng.tokenmonitor.android.ui.components

import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.*
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.*
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.LocalComponentStyle

enum class ActionStyle { Filled, Outline, Subtle, Quiet }

@Composable
fun ActionButton(
  label: String, onClick: () -> Unit, modifier: Modifier = Modifier,
  variant: ActionStyle = ActionStyle.Filled, enabled: Boolean = true,
  filledWidth: Boolean = false, leadingIcon: Int? = null, contentDescription: String? = null
) = LocalComponentStyle.current.components.ActionButton(
  label, onClick, modifier, variant, enabled, filledWidth, leadingIcon, contentDescription
)

@Composable
fun IconAction(
  icon: Int, contentDescription: String, onClick: (() -> Unit)?, modifier: Modifier = Modifier,
  enabled: Boolean = true, tint: Color = MaterialTheme.colorScheme.onSurface,
  targetSize: Dp = TouchMin, iconSize: Dp = 24.dp
) = LocalComponentStyle.current.components.IconAction(
  icon, contentDescription, onClick, modifier, enabled, tint, targetSize, iconSize
)

@Composable
fun SwitchRow(
  checked: Boolean, onCheckedChange: (Boolean) -> Unit, modifier: Modifier = Modifier,
  enabled: Boolean = true, label: String, showLabel: Boolean = false
) = LocalComponentStyle.current.components.SwitchRow(checked, onCheckedChange, modifier, enabled, label, showLabel)

@Composable
fun FormField(
  value: String, onValueChange: (String) -> Unit, label: String, modifier: Modifier = Modifier,
  enabled: Boolean = true, readOnly: Boolean = false, singleLine: Boolean = true,
  isPassword: Boolean = false, supportingText: String? = null, errorText: String? = null,
  placeholder: String? = null, keyboardType: KeyboardType = KeyboardType.Text,
  clearable: Boolean = false
) = LocalComponentStyle.current.components.FormField(
  value, onValueChange, label, modifier, enabled, readOnly, singleLine, isPassword, supportingText,
  errorText, placeholder, keyboardType, clearable
)

@Composable
fun FormDialog(
  onDismissRequest: () -> Unit, modifier: Modifier = Modifier, title: String? = null,
  subtitle: String? = null, confirmText: String? = null, onConfirm: (() -> Unit)? = null,
  dismissText: String? = null, body: @Composable ColumnScope.() -> Unit
) = LocalComponentStyle.current.components.FormDialog(
  onDismissRequest, modifier, title, subtitle, confirmText, onConfirm, dismissText, body
)

@Composable
fun Busy(
  modifier: Modifier = Modifier, size: Dp = 32.dp, strokeWidth: Dp = 2.dp,
  color: Color = MaterialTheme.colorScheme.primary
) = LocalComponentStyle.current.components.Busy(modifier, size, strokeWidth, color)

@Composable
fun Meter(fraction: Float, modifier: Modifier = Modifier) =
  LocalComponentStyle.current.components.Meter(fraction, modifier)

@Composable
fun RadioRow(
  selected: Boolean, onSelect: () -> Unit, label: String, modifier: Modifier = Modifier,
  description: String? = null, leading: @Composable (() -> Unit)? = null
) = LocalComponentStyle.current.components.RadioRow(selected, onSelect, label, modifier, description, leading)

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
) = LocalComponentStyle.current.components.OptionGroup(options, selectedIndex, onSelect, modifier, scrollable)

@Composable
fun SelectionCheck(checked: Boolean, modifier: Modifier = Modifier, enabled: Boolean = true) =
  LocalComponentStyle.current.components.SelectionCheck(checked, modifier, enabled)

@Composable
fun Modifier.focusOutline(interaction: MutableInteractionSource, shape: Shape): Modifier =
  if (interaction.collectIsFocusedAsState().value) border(2.dp, MaterialTheme.colorScheme.primary, shape) else this

@Composable
fun Modifier.actionable(
  interaction: MutableInteractionSource, onClick: (() -> Unit)?, role: Role = Role.Button,
  enabled: Boolean = true, focusShape: Shape = GroupShapes.controlCorner
): Modifier {
  if (onClick == null) return this
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val indication = if (coui != null) {
    com.igng.tokenmonitor.android.ui.theme.coui.rememberCouiIndication(coui)
  } else {
    ripple()
  }
  return focusOutline(interaction, focusShape)
    .clickable(interaction, indication, enabled, role = role, onClick = onClick)
}
