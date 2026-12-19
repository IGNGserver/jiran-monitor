package com.igng.tokenmonitor.android.ui.theme

import androidx.compose.runtime.compositionLocalOf
import com.igng.tokenmonitor.android.ui.theme.coui.couiStyle
import com.igng.tokenmonitor.android.ui.theme.m3e.materialStyle
import com.igng.tokenmonitor.android.ui.theme.miuix.miuixStyle

// Only installed presentations belong here. The picker, app and widgets all resolve this catalog.
internal val componentStyles = ComponentStyleCatalog(
  materialStyle,
  listOfNotNull(couiStyle, miuixStyle) + buildStyles
)
internal val LocalComponentStyle = compositionLocalOf { componentStyles.default }
