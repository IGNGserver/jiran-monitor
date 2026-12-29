package com.igng.tokenmonitor.android.ui.more

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import com.igng.tokenmonitor.android.ui.components.RadioRow
import com.igng.tokenmonitor.android.data.local.MOCHI_STYLE_ID
import androidx.compose.runtime.*
import com.igng.tokenmonitor.android.ui.components.FormDialog
import com.igng.tokenmonitor.android.ui.theme.LocalComponentStyle
import com.igng.tokenmonitor.android.ui.theme.componentStyles

@Composable
internal fun ComponentStylePicker(onSelect: (String) -> Unit) {
  val current = LocalComponentStyle.current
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
      componentStyles.available.forEach { style ->
        RadioRow(
          selected = style == current,
          onSelect = { if (style != current) onSelect(style.id) else chooseDefault = true },
          label = style.label,
          description = style.description
        )
      }
    }
  }
}
