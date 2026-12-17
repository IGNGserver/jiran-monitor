package com.igng.tokenmonitor.android.ui.theme

import androidx.compose.runtime.compositionLocalOf
import com.igng.tokenmonitor.android.ui.components.MaterialComponents

internal val componentStyles = ComponentStyleCatalog(MaterialComponents(), buildStyles)
internal val LocalComponentStyle = compositionLocalOf { componentStyles.default }
