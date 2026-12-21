package com.igng.tokenmonitor.android.ui.theme.miuix

import kotlin.math.roundToInt

/** The two charts share a cursor, never a scale. An absent reading leaves a gap. */
internal class MiuixPlot(readings: List<Double>) {
  val values = readings.map { value -> value.takeIf { it.isFinite() && it >= 0.0 } }
  private val peak = values.filterNotNull().maxOrNull()?.takeIf { it > 0.0 } ?: 1.0

  fun fraction(index: Int): Float? = values[index]?.let { (it / peak).toFloat() }
}

/** Coordinates use the reporting order supplied by the Hub, including on RTL devices. */
internal class MiuixCursor(val dates: List<String>) {
  init { require(dates.isNotEmpty()) }

  fun index(pinned: String?): Int =
    dates.indexOf(pinned).takeIf { it >= 0 } ?: dates.lastIndex

  fun point(x: Float, width: Int): Int =
    (x / width.coerceAtLeast(1) * dates.size).toInt().coerceIn(dates.indices)

  fun dateAt(progress: Float): String? =
    if (progress.isFinite()) dates[progress.roundToInt().coerceIn(dates.indices)] else null

  fun tap(pinned: String?, index: Int): String? = dates[index].takeUnless { it == pinned }
}
