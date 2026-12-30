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

private val daysHoursRegex = Regex("""(\d+)\s*days?,\s*(\d+)\s*hours?""", RegexOption.IGNORE_CASE)
private val hoursMinutesRegex = Regex("""(\d+)\s*hours?,\s*(\d+)\s*minutes?""", RegexOption.IGNORE_CASE)
private val daysRegex = Regex("""(\d+)\s*days?""", RegexOption.IGNORE_CASE)
private val hoursRegex = Regex("""(\d+)\s*hours?""", RegexOption.IGNORE_CASE)
private val minutesRegex = Regex("""(\d+)\s*minutes?""", RegexOption.IGNORE_CASE)

/** Condense verbose English quota reset prose into a single compact Chinese hint. */
internal fun compactQuotaResetLabel(raw: String?): String? {
  val text = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return null
  daysHoursRegex.find(text)?.let {
    return "${it.groupValues[1]} 天 ${it.groupValues[2]} 小时后重置"
  }
  hoursMinutesRegex.find(text)?.let {
    return "${it.groupValues[1]} 小时 ${it.groupValues[2]} 分后重置"
  }
  val hasLimitProse = text.contains("refresh", ignoreCase = true) ||
    text.contains("reset", ignoreCase = true) ||
    text.contains("limit", ignoreCase = true)
  if (hasLimitProse) {
    daysRegex.find(text)?.let { return "${it.groupValues[1]} 天后重置" }
    hoursRegex.find(text)?.let { return "${it.groupValues[1]} 小时后重置" }
    minutesRegex.find(text)?.let { return "${it.groupValues[1]} 分钟后重置" }
  }
  if ((text.endsWith("重置") || text.startsWith("更新")) && text.length <= 24) return text
  if (text.length <= 28) return text
  val cut = text.take(27).substringBeforeLast(' ', text.take(27)).trimEnd(',', '.', ';', ' ', '-', '—')
  return if (cut.isEmpty()) "${text.take(27)}…" else "$cut…"
}

/** Shorten device hostnames for bar-chart axis labels without trailing separators. */
internal fun shortDeviceAxisLabel(raw: String, maxChars: Int = 8): String {
  val cleaned = raw.trim().let {
    if (it.endsWith(".local", ignoreCase = true)) it.dropLast(6).trim() else it
  }
  if (cleaned.length <= maxChars || maxChars <= 1) return cleaned
  val head = cleaned.take(maxChars - 1).trimEnd('-', '_', '.', ' ')
  return if (head.isEmpty()) "${cleaned.take(maxChars - 1)}…" else "$head…"
}
