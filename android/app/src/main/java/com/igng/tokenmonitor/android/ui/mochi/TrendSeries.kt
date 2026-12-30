package com.igng.tokenmonitor.android.ui.mochi

import com.igng.tokenmonitor.android.data.model.HistoryDayDto
import java.time.LocalDate
import java.time.YearMonth

internal data class ReadingPoint(val date: String, val report: HistoryDayDto?)

/** Null is a hole. Mochi's NaN coercion must never turn it into a measured zero. */
internal fun timeline(reports: List<HistoryDayDto>, days: Int, through: LocalDate? = null): List<ReadingPoint> {
  require(days in 1..90)
  val indexed = reports.mapNotNull { day -> runCatching { LocalDate.parse(day.date) to day }.getOrNull() }.toMap()
  val first = indexed.keys.minOrNull() ?: return emptyList()
  val last = through ?: indexed.keys.maxOrNull() ?: return emptyList()
  if (first > last) return emptyList()
  val count = minOf(days.toLong(), last.toEpochDay() - first.toEpochDay() + 1).toInt()
  return List(count) {
    val date = last.minusDays((count - 1 - it).toLong())
    ReadingPoint(date.toString(), indexed[date])
  }
}

internal fun monthlyTimeline(reports: List<HistoryDayDto>, through: YearMonth? = null): List<ReadingPoint> {
  val indexed = reports.mapNotNull { day -> runCatching { YearMonth.parse(day.date) to day }.getOrNull() }.toMap()
  val first = indexed.keys.minOrNull() ?: return emptyList()
  val last = through ?: indexed.keys.maxOrNull() ?: return emptyList()
  return (11 downTo 0).map { last.minusMonths(it.toLong()) }.dropWhile { it < first }
    .map { ReadingPoint(it.toString(), indexed[it]) }
}
