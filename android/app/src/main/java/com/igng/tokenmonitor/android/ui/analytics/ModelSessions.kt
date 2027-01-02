package com.igng.tokenmonitor.android.ui.analytics

import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.NormalizedSessionRow

internal fun modelSessionsFor(state: HubUiState): List<NormalizedSessionRow> {
  if (state.analyticsPeriod.needsRange) return emptyList()
  val capabilities = state.authorization?.capabilities
  val fromSnapshot = capabilities?.sessionList != true ||
    (state.deviceFilter != null && capabilities.sessionQuery != true)
  return if (fromSnapshot || state.sessionsPeriod == state.analyticsPeriod.name.lowercase()) {
    state.normalizedSessionRows()
  } else emptyList()
}
