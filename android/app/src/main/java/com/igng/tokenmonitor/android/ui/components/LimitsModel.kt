package com.igng.tokenmonitor.android.ui.components

import com.igng.tokenmonitor.android.data.model.LimitProviderDto
import com.igng.tokenmonitor.android.data.model.LimitWindowDto
import com.igng.tokenmonitor.android.data.model.LimitsDto
import java.util.Locale
import kotlin.math.min

private val providerLabels = mapOf(
  "claude" to "Claude",
  "codex" to "Codex",
  "cursor" to "Cursor",
  "antigravity" to "Antigravity",
  "opencode" to "OpenCode",
  "deepseek" to "DeepSeek",
  "minimax" to "MiniMax",
  "mimo" to "MiMo",
  "grok" to "Grok",
  "copilot" to "Copilot",
  "kiro" to "Kiro",
  "zai" to "Z.ai",
  "zaiteam" to "Z.ai Team",
  "volcengine" to "Volcengine",
  "qoder" to "Qoder",
  "openrouter" to "OpenRouter",
  "kimi" to "Kimi",
  "ollama" to "Ollama"
)

fun providerDisplayName(id: String): String =
  providerLabels[id.lowercase(Locale.US)] ?: id.replaceFirstChar {
    if (it.isLowerCase()) it.titlecase(Locale.getDefault()) else it.toString()
  }

fun windowKindLabel(kind: String): String = when (kind.lowercase(Locale.US)) {
  "session" -> "会话"
  "weekly" -> "每周"
  "billing" -> "账期"
  "named" -> "额度"
  "credits" -> "积分"
  else -> kind
}

/**
 * The identity of one limit-account row.
 * Pure and free of Compose types, so the JVM suite can pin it.
 */
internal fun limitRowIdentity(provider: LimitProviderDto, index: Int): String {
  val accountKey = provider.accountKey?.takeIf { it.isNotBlank() }
  if (accountKey != null) return "key:$accountKey"
  val providerId = provider.provider.trim().lowercase(Locale.US)
  val fields = listOf(
    provider.accountEmail,
    provider.accountLabel,
    provider.accountName,
    provider.workspaceKind,
    provider.plan
  ).mapNotNull { it?.takeIf { value -> value.isNotBlank() } }
  if (fields.isEmpty()) return "row:$providerId#$index"
  return "row:$providerId|" + fields.joinToString("|")
}

/**
 * Every metered window of one account, in the order the Hub sent it.
 * Pure and Compose-free so the JVM suite can pin the "no truncation" property.
 */
internal fun meteredLimitWindows(provider: LimitProviderDto): List<LimitWindowDto> =
  provider.windows.filter { window -> window.showMeter && windowUsedPercent(window) != null }

internal data class LimitWindowGroup(val title: String, val items: List<LimitWindowDto>)

internal data class GroupedLimitWindows(
  val groups: List<LimitWindowGroup>,
  val ungrouped: List<LimitWindowDto>
)

private val antigravityCadenceSuffix = Regex("""\s+(?:5-hour|weekly)$""", RegexOption.IGNORE_CASE)

/**
 * Antigravity reports one session + one weekly window per model; group them by prefix.
 */
internal fun groupAntigravityWindows(windows: List<LimitWindowDto>): GroupedLimitWindows? {
  val groups = linkedMapOf<String, MutableList<LimitWindowDto>>()
  val ungrouped = mutableListOf<LimitWindowDto>()
  for (window in windows) {
    val label = window.label?.trim().orEmpty()
    val match = antigravityCadenceSuffix.find(label)
    val kind = window.kind.lowercase(Locale.US)
    if ((kind == "session" || kind == "weekly") && match != null) {
      val title = label.removeRange(match.range).trim().ifBlank { "General" }
      groups.getOrPut(title) { mutableListOf() } += window.copy(label = windowKindLabel(kind))
    } else {
      ungrouped += window
    }
  }
  if (groups.isEmpty()) return null
  return GroupedLimitWindows(
    groups = groups.map { (title, items) -> LimitWindowGroup(title, items.toList()) },
    ungrouped = ungrouped.toList()
  )
}

/**
 * Orders limit accounts by urgency so alert/status views always surface broken
 * credentials and nearly-spent windows first. Pure and Compose-free for JVM tests.
 */
internal fun sortLimitProvidersByUrgency(providers: List<LimitProviderDto>): List<LimitProviderDto> {
  fun priority(provider: LimitProviderDto): Pair<Int, Double> {
    val status = provider.status?.trim()?.lowercase(Locale.US)
    if (status == "unauthorized") return 0 to -1.0
    if (status == "unavailable" || status == "error" || status == "ratelimited" || status == "sourceratelimited") {
      return 1 to -1.0
    }
    if (status == "notconfigured") return 7 to 101.0
    if (provider.lastKnown) return 6 to 101.0
    val used = meteredLimitWindows(provider).mapNotNull { windowUsedPercent(it) }.maxOrNull()
    val remaining = used?.let { (100.0 - it).coerceIn(0.0, 100.0) }
    return when {
      remaining == null -> 6 to 101.0
      remaining <= 0.0 -> 2 to remaining
      remaining < 20.0 -> 3 to remaining
      remaining < 50.0 -> 4 to remaining
      else -> 5 to remaining
    }
  }
  val priorities = providers.map(::priority)
  return providers.withIndex()
    .sortedWith(
      compareBy<IndexedValue<LimitProviderDto>>(
        { priorities[it.index].first },
        { priorities[it.index].second },
        { if (it.value.reporting != null) it.value.accountKey else null },
        { it.index }
      )
    )
    .map { it.value }
}

fun findUrgentLimit(limits: LimitsDto?): Pair<LimitProviderDto, Double>? {
  val providers = limits?.providers.orEmpty()
  for (provider in providers) {
    val status = provider.status?.trim()?.lowercase(Locale.US)
    if (status == "unauthorized") {
      return Pair(provider, -1.0)
    }
  }
  for (provider in providers) {
    val status = provider.status?.trim()?.lowercase(Locale.US)
    if (status == "unavailable" || status == "error" || status == "ratelimited" || status == "sourceratelimited") {
      return Pair(provider, -2.0)
    }
  }
  var mostUrgent: Pair<LimitProviderDto, Double>? = null
  for (provider in providers) {
    if (provider.lastKnown) continue
    val meterWindows = meteredLimitWindows(provider)
    val headlineUsed = meterWindows.mapNotNull { windowUsedPercent(it) }.maxOrNull() ?: continue
    val remaining = (100.0 - headlineUsed).coerceIn(0.0, 100.0)
    if (remaining <= 25.0) {
      if (mostUrgent == null || remaining < mostUrgent.second) {
        mostUrgent = Pair(provider, remaining)
      }
    }
  }
  return mostUrgent
}

internal fun limitBalanceLines(provider: LimitProviderDto): List<String> = buildList {
  provider.absoluteCredits.forEach { credit ->
    val label = credit.label?.takeIf { it.isNotBlank() } ?: "积分"
    add("$label 剩余 " + formatMoneyAmount(credit.remaining))
  }
  if (provider.balance?.amount == null) provider.balanceUsd?.let { add("USD 余额 " + formatMoneyAmount(it, "USD")) }
  provider.balance?.let { balance ->
    balance.amount?.let { amount ->
      add("余额 " + formatMoneyAmount(amount, balance.currency))
    }
    balance.todaySpend?.let { spend ->
      add("今日消耗 " + formatMoneyAmount(spend, balance.currency))
    }
    balance.weekSpend?.let { spend ->
      add("本周消耗 " + formatMoneyAmount(spend, balance.currency))
    }
    balance.monthSpend?.let { spend ->
      add("本月消耗 " + formatMoneyAmount(spend, balance.currency))
    }
    balance.allTimeSpend?.let { spend ->
      add("累计消耗 " + formatMoneyAmount(spend, balance.currency))
    }
  }
  val credits = provider.resetCredits
  if (credits != null) {
    val available = credits.availableCount ?: credits.available ?: credits.remaining
    val total = credits.totalCount ?: credits.total ?: credits.limit
    if (available != null || total != null) {
      val body = buildString {
        if (available != null) append(available.toInt())
        if (total != null) {
          if (isNotEmpty()) append(" / ")
          append(total.toInt())
        }
      }
      add("重置额度 $body")
    }
  }
}

enum class LimitRemainingTone { Ok, Warn, Critical, Unknown }

/** Desktop-aligned remaining thresholds: <20 critical, <50 warn. */
fun limitRemainingTone(remainingPercent: Double?): LimitRemainingTone {
  if (remainingPercent == null || remainingPercent.isNaN()) return LimitRemainingTone.Unknown
  return when {
    remainingPercent < 20.0 -> LimitRemainingTone.Critical
    remainingPercent < 50.0 -> LimitRemainingTone.Warn
    else -> LimitRemainingTone.Ok
  }
}

fun windowUsedPercent(window: LimitWindowDto): Double? {
  window.usedPercent?.let { return it.coerceIn(0.0, 100.0) }
  val used = window.used
  val limit = window.limit
  if (used != null && limit != null && limit > 0) {
    return min(100.0, (used / limit) * 100.0)
  }
  window.remainingPercent?.let { return (100.0 - it).coerceIn(0.0, 100.0) }
  return null
}
