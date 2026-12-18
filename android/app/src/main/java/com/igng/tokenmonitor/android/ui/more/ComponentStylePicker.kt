package com.igng.tokenmonitor.android.ui.more

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.local.COUI_STYLE_ID
import com.igng.tokenmonitor.android.data.local.MATERIAL_STYLE_ID
import com.igng.tokenmonitor.android.ui.components.RadioRow
import com.igng.tokenmonitor.android.ui.theme.LocalComponentStyle
import com.igng.tokenmonitor.android.ui.theme.componentStyles
import com.igng.tokenmonitor.android.ui.theme.coui.CouiIndicatorGlyph
import com.igng.tokenmonitor.android.ui.theme.coui.CouiIndicatorIcon
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors

@Composable
internal fun ComponentStylePicker(onSelect: (String) -> Unit) {
  val current = LocalComponentStyle.current
  val coui = LocalCouiColors.current
  Row(
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(8.dp)
  ) {
    if (coui != null) {
      CouiIndicatorIcon(glyph = CouiIndicatorGlyph.WidgetsGrid, size = 18.dp, dark = coui.isDark)
    }
    Text(
      "组件风格", Modifier.semantics { heading() }, style = MaterialTheme.typography.bodySmall,
      fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant
    )
  }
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
