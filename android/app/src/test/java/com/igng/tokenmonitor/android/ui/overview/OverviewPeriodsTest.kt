package com.igng.tokenmonitor.android.ui.overview

import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.data.model.PeriodsDto
import com.igng.tokenmonitor.android.ui.AnalyticsPeriodKind
import org.junit.Assert.assertEquals
import org.junit.Test

class OverviewPeriodsTest {
  private val periods = PeriodsDto(
    today = PeriodDto(totalTokens = 100L),
    month = PeriodDto(totalTokens = 2_000L),
    allTime = PeriodDto(totalTokens = 30_000L)
  )

  @Test
  fun overviewReferenceSlotsNeverDuplicateSelectedSnapshotPeriod() {
    val onToday = overviewSecondaryPeriods(AnalyticsPeriodKind.Today, periods)
    assertEquals(listOf("本月", "全部"), onToday.map { it.label })
    assertEquals(listOf(2_000L, 30_000L), onToday.map { it.period?.totalTokens })

    val onMonth = overviewSecondaryPeriods(AnalyticsPeriodKind.Month, periods)
    assertEquals(listOf("今日", "全部"), onMonth.map { it.label })
    assertEquals(listOf(100L, 30_000L), onMonth.map { it.period?.totalTokens })

    val onAll = overviewSecondaryPeriods(AnalyticsPeriodKind.AllTime, periods)
    assertEquals(listOf("今日", "本月"), onAll.map { it.label })
    assertEquals(listOf(100L, 2_000L), onAll.map { it.period?.totalTokens })

    val onWeek = overviewSecondaryPeriods(AnalyticsPeriodKind.Week, periods)
    assertEquals(listOf("本月", "全部"), onWeek.map { it.label })
  }

  @Test
  fun deviceReferenceSlotsDeduplicateActiveTabAndKeepUniformLabels() {
    assertEquals(listOf("本月", "全部"), deviceSecondaryPeriods(0, periods).map { it.label })
    assertEquals(listOf("今日", "全部"), deviceSecondaryPeriods(1, periods).map { it.label })
    assertEquals(listOf("今日", "本月"), deviceSecondaryPeriods(2, periods).map { it.label })
  }
}
