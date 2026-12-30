package com.igng.tokenmonitor.android.ui

import androidx.compose.runtime.staticCompositionLocalOf

internal val LocalChooseStyle = staticCompositionLocalOf<() -> Unit> { {} }
internal val LocalSelectStyle = staticCompositionLocalOf<((String) -> Unit)?> { null }
internal val LocalStyleHandoff = staticCompositionLocalOf<StyleHandoff?> { null }

/** Owned by one Activity. Never accept a navigation stack from an external Intent. */
internal class StyleHandoff(var resume: String?) {
  var current: String? = null
  var editingCredentials = false
}
