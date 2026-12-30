package com.igng.tokenmonitor.android.ui

import com.igng.tokenmonitor.android.data.model.validAccountId
import com.igng.tokenmonitor.android.ui.core.topDestination

/** Only local, already validated presentation state uses this mapping. */
internal fun sharedDestination(route: String): String {
  if (route.startsWith("account/") && validAccountId(route.substringAfter('/'))) return route
  return when (route) {
    "settings/connection", "appearance", "updates" -> "settings"
    "status", "analytics/trends", "analytics/models", "settings", "widgets", "sessions",
    "projects", "pricing", "fingerprints", "models/compare" -> route
    else -> topDestination(route)
  }
}

internal fun handoffAfterSave(pending: String?, switching: Boolean, current: String?, resume: String?) =
  if (pending != null) null else if (switching) current else resume
