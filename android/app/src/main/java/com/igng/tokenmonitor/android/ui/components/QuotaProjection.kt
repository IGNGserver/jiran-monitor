package com.igng.tokenmonitor.android.ui.components

import com.igng.tokenmonitor.android.data.model.LimitProviderDto
import com.igng.tokenmonitor.android.data.model.LimitsDto
import com.igng.tokenmonitor.android.data.model.LimitWindowDto

internal const val MANAGED_SOURCE = "managed"
internal val LimitProviderDto.sourceKey get() = reporting?.sourceId ?: MANAGED_SOURCE
internal val LimitProviderDto.sourceLabel get() = reporting?.sourceName ?: "Hub 管理"
internal val LimitProviderDto.lastKnown get() = reporting != null && (stale || status == "unavailable")

// An absolute credit count has no denominator. A money balance also carries a
// synthetic credits window for compatibility, so only show one representation.
internal val LimitWindowDto.absoluteCredit: Boolean
  get() = metric == "credits" && remaining != null && windowUsedPercent(this) == null

internal val LimitProviderDto.absoluteCredits: List<LimitWindowDto>
  get() = if (balance?.amount != null || balanceUsd != null) emptyList()
    else windows.filter { it.absoluteCredit }

internal data class ActiveLimits(val limits: LimitsDto?, val nextBoundaryMs: Long?)

/** Reapply deadlines to cached stats even if SSE is disconnected. */
internal fun activeLimits(limits: LimitsDto?, nowMs: Long): ActiveLimits {
  var next = Long.MAX_VALUE
  val rows = limits?.providers.orEmpty().mapNotNull { row ->
    val report = row.reporting ?: return@mapNotNull row
    val expiry = parseInstant(report.expiresAt)?.toEpochMilli()
    if (expiry != null && expiry <= nowMs) return@mapNotNull null
    if (expiry != null) next = minOf(next, expiry)
    val staleAt = parseInstant(report.staleAt)?.toEpochMilli()
    if (row.stale || staleAt == null) return@mapNotNull row
    if (staleAt <= nowMs) return@mapNotNull row.copy(stale = true)
    next = minOf(next, staleAt)
    row
  }
  return ActiveLimits(limits?.copy(providers = rows), next.takeIf { it != Long.MAX_VALUE })
}

internal data class QuotaProjection(
  val rows: List<LimitProviderDto>,
  val sources: List<Pair<String, String>>,
  val providers: List<String>,
  val sourceFilter: String,
  val providerFilter: String
)

/** Both panes and the health counts must use exactly the same accounts and order. */
internal fun projectQuotas(
  accounts: List<LimitProviderDto>,
  source: String = "",
  provider: String = ""
): QuotaProjection {
  val urgent = sortLimitProvidersByUrgency(accounts)
  if (accounts.none { it.reporting != null }) return QuotaProjection(urgent, emptyList(), emptyList(), "", "")
  val sources = accounts.distinctBy { it.sourceKey }
    .sortedWith(compareBy({ it.reporting != null }, { it.sourceLabel }, { it.sourceKey }))
    .map { it.sourceKey to it.sourceLabel }
  val selectedSource = source.takeIf { id -> sources.any { it.first == id } }.orEmpty()
  val scoped = urgent.filter { selectedSource.isEmpty() || it.sourceKey == selectedSource }
  val grouped = scoped.groupBy { it.provider }
  val selectedProvider = provider.takeIf { it in grouped }.orEmpty()
  val sourceOrder = sources.mapIndexed { index, pair -> pair.first to index }.toMap()
  val rows = grouped.filterKeys { selectedProvider.isEmpty() || it == selectedProvider }
    .values.flatMap { peers -> peers.sortedBy { sourceOrder.getValue(it.sourceKey) } }
  return QuotaProjection(rows, sources, grouped.keys.toList(), selectedSource, selectedProvider)
}
