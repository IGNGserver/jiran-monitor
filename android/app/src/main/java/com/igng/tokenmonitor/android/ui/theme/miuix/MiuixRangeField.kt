package com.igng.tokenmonitor.android.ui.theme.miuix

import java.time.LocalDateTime

/** Calendar fields stay in the Hub's reporting calendar. Never round-trip via a device instant. */
internal enum class MiuixRangeField(val label: String) {
  Year("年"), Month("月"), Day("日"), Hour("时");

  fun read(value: LocalDateTime): Int = when (this) {
    Year -> value.year
    Month -> value.monthValue
    Day -> value.dayOfMonth
    Hour -> value.hour
  }

  fun range(value: LocalDateTime): IntRange = when (this) {
    Year -> minOf(1900, value.year)..maxOf(2100, value.year)
    Month -> 1..12
    Day -> 1..value.toLocalDate().lengthOfMonth()
    Hour -> 0..23
  }

  fun update(value: LocalDateTime, next: Int): LocalDateTime {
    val safe = next.coerceIn(range(value))
    // java.time clamps Feb 29 and month-end dates when the outer wheels move.
    return when (this) {
      Year -> value.withYear(safe)
      Month -> value.withMonth(safe)
      Day -> value.withDayOfMonth(safe)
      Hour -> value.withHour(safe)
    }
  }
}
