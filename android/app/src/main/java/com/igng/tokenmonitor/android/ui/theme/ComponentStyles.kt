package com.igng.tokenmonitor.android.ui.theme

import androidx.compose.runtime.compositionLocalOf
import com.igng.tokenmonitor.android.ui.theme.coui.couiStyle
import com.igng.tokenmonitor.android.ui.theme.m3e.materialStyle
import com.igng.tokenmonitor.android.ui.theme.miuix.miuixStyle

// Existing toolkit presentations only. Mochi owns its own window, controls and navigation.
internal val componentStyles = ComponentStyleCatalog(
  materialStyle,
  listOfNotNull(couiStyle, miuixStyle) + buildStyles
)
internal val LocalComponentStyle = compositionLocalOf { componentStyles.default }

internal val installedFrontends = FrontendCatalog(componentStyles.available.map { it.id to it.label })
