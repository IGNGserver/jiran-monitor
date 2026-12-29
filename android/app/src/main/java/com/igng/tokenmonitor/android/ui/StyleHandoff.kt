package com.igng.tokenmonitor.android.ui

import androidx.compose.runtime.staticCompositionLocalOf
import com.igng.tokenmonitor.android.ui.core.topDestination

internal val LocalChooseStyle = staticCompositionLocalOf<() -> Unit> { {} }
internal val LocalStyleHandoff = staticCompositionLocalOf<StyleHandoff?> { null }

/** Owned by one Activity. Never accept a navigation stack from an external Intent. */
internal class StyleHandoff(var resume: String?) {
  var current: String? = null
}

internal fun sharedDestination(route: String): String = when (route) {
  "settings/connection", "appearance", "updates" -> "settings"
  "status", "analytics/trends", "analytics/models", "settings", "widgets", "sessions",
  "projects", "pricing", "fingerprints", "models/compare" -> route
  else -> topDestination(route)
}
