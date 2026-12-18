package com.igng.tokenmonitor.android.ui.theme

import androidx.compose.runtime.compositionLocalOf
import com.igng.tokenmonitor.android.data.local.COUI_STYLE_ID
import com.igng.tokenmonitor.android.ui.components.MaterialComponents
import com.igng.tokenmonitor.android.ui.theme.coui.CouiComponents

internal val couiComponentStyle = ComponentStyle<MaterialComponents>(
  id = COUI_STYLE_ID,
  label = "ColorOS 17 · COUI",
  components = CouiComponents
)

internal val componentStyles = ComponentStyleCatalog(
  MaterialComponents(),
  listOf(couiComponentStyle) + buildStyles
)
internal val LocalComponentStyle = compositionLocalOf { componentStyles.default }
