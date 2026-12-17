package com.igng.tokenmonitor.android.ui.more

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import com.igng.tokenmonitor.android.data.local.COUI_STYLE_ID
import com.igng.tokenmonitor.android.data.local.MATERIAL_STYLE_ID
import com.igng.tokenmonitor.android.ui.components.RadioRow
import com.igng.tokenmonitor.android.ui.theme.LocalComponentStyle
import com.igng.tokenmonitor.android.ui.theme.componentStyles

@Composable
internal fun ComponentStylePicker(onSelect: (String) -> Unit) {
  val current = LocalComponentStyle.current
  Text(
    "组件风格", Modifier.semantics { heading() }, style = MaterialTheme.typography.bodySmall,
    fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant
  )
  if (componentStyles.available.size == 1) {
    Text(current.label, style = MaterialTheme.typography.bodyLarge)
  } else {
    Column(Modifier.selectableGroup()) {
      componentStyles.available.forEach { style ->
        val description = when (style.id) {
          MATERIAL_STYLE_ID -> "原生 Android Material 3 Expressive 视觉与动效"
          COUI_STYLE_ID -> "OPPO ColorOS 17 凝光视效、超椭圆卡片与悬浮胶囊底栏"
          else -> null
        }
        RadioRow(
          selected = style == current,
          onSelect = { if (style != current) onSelect(style.id) },
          label = style.label,
          description = description
        )
      }
    }
  }
}
