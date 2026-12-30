package com.igng.tokenmonitor.android.ui.more

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.res.stringResource
import com.igng.tokenmonitor.android.R
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import com.igng.tokenmonitor.android.ui.components.RadioRow
import com.igng.tokenmonitor.android.data.local.MOCHI_STYLE_ID
import com.igng.tokenmonitor.android.data.local.COUI_STYLE_ID
import com.igng.tokenmonitor.android.ui.components.ActionButton
import com.igng.tokenmonitor.android.ui.components.ActionStyle
import com.igng.tokenmonitor.android.ui.LocalChooseStyle
import androidx.compose.runtime.*
import com.igng.tokenmonitor.android.ui.components.FormDialog
import com.igng.tokenmonitor.android.ui.theme.LocalComponentStyle
import com.igng.tokenmonitor.android.ui.theme.componentStyles
import com.igng.tokenmonitor.android.ui.theme.installedFrontends
import com.igng.tokenmonitor.android.ui.theme.StyleFamily

@Composable
internal fun StyleShortcutDialog(select: (String) -> Unit, dismiss: () -> Unit) {
  val current = LocalComponentStyle.current
  FormDialog(title = stringResource(R.string.style_shortcut), onDismissRequest = dismiss, dismissText = "取消") {
    Column(Modifier.selectableGroup()) {
      installedFrontends.available.filter { it.family != StyleFamily.Debug }.forEach { style ->
        RadioRow(selected = style.id == current.id, label = style.label, description = style.family.title,
          onSelect = { select(style.id) })
      }
    }
  }
}

@Composable
internal fun StyleChooserButton(showDefault: Boolean = false) {
  val label = stringResource(R.string.style_shortcut)
  ActionButton(if (showDefault) "$label（含 Mochi）" else label, LocalChooseStyle.current,
    variant = ActionStyle.Subtle, filledWidth = true)
}

@Composable
internal fun ComponentStylePicker(onSelect: (String) -> Unit) {
  val current = LocalComponentStyle.current
  val returnLabel = stringResource(R.string.style_return)
  var chooseDefault by remember { mutableStateOf(false) }
  // The selected row used to have no action. Preserve every row and its geometry.
  if (chooseDefault) {
    FormDialog(
      onDismissRequest = { chooseDefault = false },
      title = "切换到默认界面？", subtitle = "之后可在外观设置中切回当前风格。",
      confirmText = "使用 Mochi", dismissText = "取消",
      onConfirm = { chooseDefault = false; onSelect(MOCHI_STYLE_ID) }
    ) {}
  }
  Text(
    "组件风格", Modifier.semantics { heading() }, style = MaterialTheme.typography.bodySmall,
    fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant
  )
  if (componentStyles.available.size == 1) {
    Text(current.label, style = MaterialTheme.typography.bodyLarge)
  } else {
    Column(Modifier.selectableGroup()) {
      // ColorOS keeps its original radio group. Settings offers the full chooser above it.
      if (current.id != COUI_STYLE_ID) {
        val mochi = installedFrontends.available.first { it.isMochi }
        RadioRow(selected = false, label = mochi.label, description = mochi.family.title,
          onSelect = { onSelect(mochi.id) })
      }
      componentStyles.available.forEach { style ->
        RadioRow(
          selected = style == current,
          modifier = if (style == current) Modifier.semantics { onClick(label = returnLabel, action = null) }
            else Modifier,
          onSelect = { if (style != current) onSelect(style.id) else chooseDefault = true },
          label = style.label,
          description = style.description
        )
      }
    }
  }
}
