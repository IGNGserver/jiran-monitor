package com.igng.tokenmonitor.android.ui.components

import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import com.igng.tokenmonitor.android.data.model.parseHistoryDate
import java.time.DayOfWeek
import java.time.LocalDate
import java.util.Locale
import kotlin.math.max

fun formatActiveHours(hours: Double): String {
  return when {
    hours >= 10 -> String.format(Locale.US, "%.0fh", hours)
    hours >= 1 -> String.format(Locale.US, "%.1fh", hours)
    hours > 0 -> String.format(Locale.US, "%.0fm", hours * 60)
    else -> "0"
  }
}

fun formatActiveTimeMs(ms: Double): String {
  if (ms <= 0) return "0"
  return formatActiveHours(ms / 3_600_000.0)
}

enum class TrendStackMode { Client, Model }

internal const val STACK_OTHER_KEY = "其他"

internal data class StackedDayColumn(
  val date: String,
  val segments: Map<String, Double>,
  val total: Double
)

internal data class StackedSeriesData(
  val keys: List<String>,
  val totalsByKey: Map<String, Double>,
  val columns: List<StackedDayColumn>,
  val maxDayTotal: Double
)

/**
 * Pure Top-N + Other aggregation for stacked daily trends so the tail is never
 * silently dropped and stacked column heights agree with true daily totals.
 */
internal fun buildStackedDailySeries(
  days: List<HistoryDayDto>,
  stackMode: TrendStackMode,
  maxKeys: Int = 6
): StackedSeriesData {
  val safeMax = maxKeys.coerceAtLeast(1)
  val totals = linkedMapOf<String, Double>()
  for (day in days) {
    val map = if (stackMode == TrendStackMode.Model) day.perModel else day.perClient
    for ((key, value) in map) {
      if (value.tokens > 0.0) {
        totals[key] = (totals[key] ?: 0.0) + value.tokens
      }
    }
  }
  val ranked = totals.entries.sortedByDescending { it.value }.map { it.key }
  val hasOther = ranked.size > safeMax
  val headKeys = if (hasOther) ranked.take(safeMax) else ranked
  val headSet = headKeys.toSet()
  val finalKeys = if (hasOther) headKeys + STACK_OTHER_KEY else headKeys
  val totalsByKey = linkedMapOf<String, Double>()
  headKeys.forEach { key -> totalsByKey[key] = totals[key] ?: 0.0 }
  if (hasOther) {
    totalsByKey[STACK_OTHER_KEY] = ranked.drop(safeMax).sumOf { totals[it] ?: 0.0 }
  }
  val columns = days.map { day ->
    val map = if (stackMode == TrendStackMode.Model) day.perModel else day.perClient
    val segments = linkedMapOf<String, Double>()
    var otherDay = 0.0
    for ((key, value) in map) {
      val v = value.tokens.coerceAtLeast(0.0)
      if (v <= 0.0) continue
      if (key in headSet) {
        segments[key] = (segments[key] ?: 0.0) + v
      } else {
        otherDay += v
      }
    }
    if (otherDay > 0.0) segments[STACK_OTHER_KEY] = otherDay
    val stackedSum = segments.values.sum()
    StackedDayColumn(
      date = day.date,
      segments = segments,
      total = max(stackedSum, day.tokens)
    )
  }
  val maxDayTotal = columns.maxOfOrNull { it.total }?.coerceAtLeast(1.0) ?: 1.0
  return StackedSeriesData(
    keys = finalKeys,
    totalsByKey = totalsByKey,
    columns = columns,
    maxDayTotal = maxDayTotal
  )
}

enum class HeatmapMetric { Tokens, Cost }

fun heatmapValue(day: HistoryDayDto, metric: HeatmapMetric): Double =
  when (metric) {
    HeatmapMetric.Cost -> max(0.0, day.cost)
    HeatmapMetric.Tokens -> max(0.0, day.tokens)
  }

fun historyDailyForHeatmap(daily: List<HistoryDayDto>, days: Int = 90): List<HistoryDayDto> {
  if (daily.isEmpty() || days <= 0) return emptyList()
  val safeDaily = daily.mapNotNull { day ->
    parseHistoryDate(day.date)?.let { date ->
      val canonical = date.toString()
      if (day.date == canonical) day else day.copy(date = canonical)
    }
  }
  if (safeDaily.isEmpty()) return emptyList()
  val byDate = safeDaily.associateBy { it.date }
  val end = safeDaily.mapNotNull { parseHistoryDate(it.date) }.maxOrNull() ?: LocalDate.now()
  val start = end.minusDays((days - 1).toLong())
  return generateSequence(start) { current ->
    val next = current.plusDays(1)
    if (next.isAfter(end)) null else next
  }.map { date ->
    val key = date.toString()
    byDate[key] ?: HistoryDayDto(date = key)
  }.toList()
}

/** Row index -> the Chinese weekday initial that row actually draws. */
internal fun heatmapWeekdayLabels(firstDayOfWeek: DayOfWeek): Map<Int, String> {
  val initials = "日一二三四五六"
  return listOf(1, 3, 5).associateWith { row ->
    val day = DayOfWeek.of(((firstDayOfWeek.value - 1 + row) % 7) + 1)
    initials[day.value % 7].toString()
  }
}
