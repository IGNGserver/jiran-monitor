package com.igng.tokenmonitor.android.ui.theme.m3e

import kotlin.math.roundToInt

// All distances here are measured pixels. Android has already applied the user's font scale.
internal class RowWidths(available: Int, extras: Int, gap: Int, titleSize: Float) {
  // Leave space for nine full-width characters before putting the figures on their own line.
  val stacked = extras > 0 && available - extras - gap < titleSize * 9
  val name = if (stacked || extras == 0) available else available - extras - gap
}

internal object ChoiceStrip {
  /** Only move a clipped choice. A custom period has no quick choice to reveal. */
  fun scrollTarget(widths: List<Int>, index: Int, gap: Int, viewport: Int, offset: Int): Int? {
    if (index !in widths.indices || viewport <= 0) return null
    var start = index * gap
    for (i in 0 until index) start += widths[i]
    val end = start + widths[index]
    return when {
      start < offset || widths[index] > viewport -> start
      end > offset + viewport -> end - viewport
      else -> null
    }
  }
}

/** The marker, bars and touch hit areas share a scale. Keep the end markers inside a dense plot. */
internal class TrendAxis(width: Float, private val count: Int, markerRadius: Float) {
  private val start = maxOf(width / (2 * count), markerRadius.coerceAtMost(width / 2))
  val step = if (count > 1) (width - 2 * start) / (count - 1) else 0f
  fun x(index: Int) = start + index * step
  fun closest(x: Float): Int = if (step <= 0 || !x.isFinite()) 0
    else ((x - start) / step).roundToInt().coerceIn(0, count - 1)

  companion object {
    fun progressIndex(current: Int, count: Int, target: Float): Int? {
      if (count < 2 || !target.isFinite()) return null
      val bounded = target.coerceIn(0f, (count - 1).toFloat())
      // With two dates there are no intermediate steps. AndroidX then sends a
      // continuous adjustment (1/20 of the range), which would round back to current.
      val next = when {
        count == 2 && bounded > current -> 1
        count == 2 && bounded < current -> 0
        else -> bounded.roundToInt()
      }
      return next.takeUnless { it == current }
    }
  }
}
