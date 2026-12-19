package com.igng.tokenmonitor.android.ui.theme.coui

import kotlin.math.roundToInt

/** Preserve holes. Tokens and time are counts, while a cost can include a signed adjustment. */
internal class CouiTrendScale(samples: List<Double>, signed: Boolean = false) {
  val values = samples.map { it.takeIf { n -> n.isFinite() && (signed || n >= 0.0) } }
  val peak: Double?
  val allZero: Boolean
  val zero: Float
  val fractions: List<Float?>

  init {
    val readings = values.filterNotNull()
    peak = readings.maxOrNull()
    val low = minOf(0.0, readings.minOrNull() ?: 0.0)
    val high = maxOf(0.0, peak ?: 0.0)
    allZero = readings.isNotEmpty() && low == high

    // Divide before subtracting. A span across both finite extremes would overflow.
    val unit = maxOf(-low, high).takeIf { it > 0 } ?: 1.0
    val floor = low / unit
    val span = (high / unit - floor).coerceAtLeast(1.0)
    fun normalize(value: Double) = ((value / unit - floor) / span).toFloat().coerceIn(0f, 1f)
    zero = normalize(0.0)
    fractions = values.map { it?.let(::normalize) }
  }

  fun connectsPrevious(index: Int, epochDays: List<Long?>): Boolean {
    val day = epochDays.getOrNull(index) ?: return false
    return epochDays.getOrNull(index - 1) == day - 1L &&
      values.getOrNull(index - 1) != null && values.getOrNull(index) != null
  }
}

/** Shared by the chart cursor, keyboard and accessibility progress action. */
internal fun selectedDay(dates: List<String>, pinned: String?): Int =
  dates.indexOf(pinned).takeIf { it >= 0 } ?: dates.lastIndex

internal fun dayFromProgress(progress: Float, count: Int): Int? =
  if (count < 1 || !progress.isFinite()) null
  else progress.roundToInt().coerceIn(0, count - 1)

/** Hit areas extend halfway to the next centre, including the outer half of each end column. */
internal fun dayFromPosition(x: Float, width: Int, count: Int): Int? =
  if (width <= 0 || count <= 0 || !x.isFinite()) null
  else (x / width * count).toInt().coerceIn(0, count - 1)
