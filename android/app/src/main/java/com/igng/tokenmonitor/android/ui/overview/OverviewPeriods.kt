package com.igng.tokenmonitor.android.ui.overview

import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.data.model.PeriodsDto
import com.igng.tokenmonitor.android.ui.AnalyticsPeriodKind

data class SecondaryPeriodSlot(
  val label: String,
  val period: PeriodDto?
)

/**
 * Picks two reference periods for Overview's secondary strip without duplicating
 * whichever fixed snapshot period the Hero card is currently displaying.
 */
fun overviewSecondaryPeriods(
  selected: AnalyticsPeriodKind,
  periods: PeriodsDto?
): List<SecondaryPeriodSlot> = when (selected) {
  AnalyticsPeriodKind.Month -> listOf(
    SecondaryPeriodSlot("今日", periods?.today),
    SecondaryPeriodSlot("全部", periods?.allTime)
  )
  AnalyticsPeriodKind.AllTime -> listOf(
    SecondaryPeriodSlot("今日", periods?.today),
    SecondaryPeriodSlot("本月", periods?.month)
  )
  else -> listOf(
    SecondaryPeriodSlot("本月", periods?.month),
    SecondaryPeriodSlot("全部", periods?.allTime)
  )
}

/**
 * Picks two reference periods for DeviceDetailScreen's 3-tab selector (0=今日, 1=本月, 2=全部)
 * so the secondary tiles never echo the Hero card above them.
 */
fun deviceSecondaryPeriods(
  selectedIndex: Int,
  periods: PeriodsDto
): List<SecondaryPeriodSlot> = when (selectedIndex) {
  1 -> listOf(
    SecondaryPeriodSlot("今日", periods.today),
    SecondaryPeriodSlot("全部", periods.allTime)
  )
  2 -> listOf(
    SecondaryPeriodSlot("今日", periods.today),
    SecondaryPeriodSlot("本月", periods.month)
  )
  else -> listOf(
    SecondaryPeriodSlot("本月", periods.month),
    SecondaryPeriodSlot("全部", periods.allTime)
  )
}
