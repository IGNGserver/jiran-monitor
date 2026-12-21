package com.igng.tokenmonitor.android.ui.theme.coui

import java.time.LocalDate

/** COUI-Kit NavigationBar reserves 16 dp outside, 12 dp inside and 8 dp between items.
 * Jiran reserves at least 48 dp per destination and keeps labels readable at larger font scales.
 */
internal fun canUseFloatingBar(widthDp: Float, count: Int, fontScale: Float): Boolean =
  count > 0 && widthDp >= 2 * (16 + 12) + 48 * count + 8 * (count - 1) && fontScale <= 1.4f

internal fun stackRowDetails(widthDp: Float, fontScale: Float, hasLeading: Boolean, hasDisclosure: Boolean): Boolean {
  val available = widthDp - (if (hasLeading) 48 else 0) - (if (hasDisclosure) 28 else 0)
  return fontScale >= 1.3f || available < 232f * fontScale.coerceAtLeast(1f)
}

/** Leave room for two 32 dp arrows, side padding and a localized month in the fixed kit header. */
internal fun canFitCalendar(widthDp: Float, fontScale: Float): Boolean =
  fontScale <= 1.25f && widthDp >= 112f + 160f * fontScale.coerceAtLeast(1f)

/** Limit date menus to the same interval as the calendar, including short and leap months. */
internal class CouiDateOptions(date: LocalDate, private val first: LocalDate, private val last: LocalDate) {
  private val current = date.coerceIn(first, last)
  val years = first.year..last.year
  val months = (if (current.year == first.year) first.monthValue else 1)..
    (if (current.year == last.year) last.monthValue else 12)
  val days = (if (current.withDayOfMonth(1) < first) first.dayOfMonth else 1)..
    (if (current.withDayOfMonth(current.lengthOfMonth()) > last) last.dayOfMonth else current.lengthOfMonth())

  fun year(value: Int) = current.withYear(value).coerceIn(first, last)
  fun month(value: Int) = current.withMonth(value).coerceIn(first, last)
  fun day(value: Int) = current.withDayOfMonth(value).coerceIn(first, last)
}
