package com.igng.tokenmonitor.android.ui.mochi

import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.data.model.LimitProviderDto
import com.igng.tokenmonitor.android.data.model.LimitWindowDto
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.components.limitRowIdentity
import com.igng.tokenmonitor.android.ui.components.meteredLimitWindows
import com.igng.tokenmonitor.android.ui.components.sourceKey
import com.igng.tokenmonitor.android.ui.components.windowUsedPercent

/** Inventory is authoritative even when a detail response predates a rename or removal. */
internal fun HubUiState.visibleDevice(id: String): DeviceDto? {
  val summary = devices.find { it.deviceId == id } ?: return null
  val detail = deviceDetails[id]?.takeIf { it.deviceId == id } ?: return summary
  return detail.copy(hostname = summary.hostname, stale = summary.stale, clientStatus = summary.clientStatus)
}

/** The label, remaining percentage and reset must describe one and the same window. */
internal fun limitingWindow(account: LimitProviderDto): LimitWindowDto? =
  meteredLimitWindows(account).maxByOrNull { windowUsedPercent(it) ?: Double.NEGATIVE_INFINITY }

// Never use a display rank as the identity of a detail route. Decline ambiguous legacy rows.
internal fun quotaIdentity(p: LimitProviderDto): String =
  "${p.sourceKey.length}:${p.sourceKey}:${p.provider}:${limitRowIdentity(p, -1)}"

internal fun keyedQuotas(rows: List<LimitProviderDto>): List<Pair<String, LimitProviderDto>> {
  val occurrences = mutableMapOf<String, Int>()
  return rows.map { p ->
    val identity = quotaIdentity(p)
    val index = occurrences.getOrDefault(identity, 0)
    occurrences[identity] = index + 1
    "$index:$identity" to p
  }
}

internal enum class SessionCoverage { Unknown, Partial, Complete }

internal fun HubUiState.sessionCoverage(): SessionCoverage {
  if (analyticsPeriod.needsRange) return SessionCoverage.Unknown
  val caps = authorization?.capabilities ?: return SessionCoverage.Unknown
  if (caps.sessionList && (deviceFilter == null || caps.sessionQuery)) {
    if (!sessionsLoaded || sessionsLoading || sessionsError != null ||
      !sessionsPeriod.equals(analyticsPeriod.name, ignoreCase = true)) return SessionCoverage.Unknown
    if (sessionsShown < sessionsTotal) return SessionCoverage.Partial
  }
  return if (stats?.sessionDetailsOmitted == true) SessionCoverage.Partial else SessionCoverage.Complete
}

internal fun SessionCoverage.countLabel(count: Int): String? = when (this) {
  SessionCoverage.Unknown -> null
  SessionCoverage.Partial -> if (count > 0) "至少 $count" else "未完整载入"
  SessionCoverage.Complete -> count.toString()
}
