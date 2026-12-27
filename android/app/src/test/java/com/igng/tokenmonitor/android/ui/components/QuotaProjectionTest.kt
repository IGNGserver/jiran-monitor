package com.igng.tokenmonitor.android.ui.components

import com.igng.tokenmonitor.android.data.model.BalanceDto
import com.igng.tokenmonitor.android.data.model.LimitProviderDto
import com.igng.tokenmonitor.android.data.model.LimitsDto
import com.igng.tokenmonitor.android.data.model.LimitWindowDto
import com.igng.tokenmonitor.android.data.model.StatsDto
import com.igng.tokenmonitor.android.widget.WidgetCopy
import com.igng.tokenmonitor.android.widget.WidgetSeverity
import com.igng.tokenmonitor.android.widget.WidgetSnapshot
import com.igng.tokenmonitor.android.widget.WidgetSnapshotMapper
import java.time.Instant
import java.time.ZoneOffset
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class QuotaProjectionTest {
  private val clock = Instant.parse("2026-12-27T08:30:00Z")
  private val now = clock.toEpochMilli()
  private val row = Json.decodeFromString(LimitProviderDto.serializer(), """
    {
      "accountKey": "reported:one", "provider": "codex", "accountName": "Slot", "status": "ok",
      "windows": [{"kind":"session","usedPercent":100}],
      "reporting": {
        "sourceId": "a", "sourceName": "Pool A", "sourceKind": "account_pool",
        "receivedAt": "2026-12-27T08:30:02Z", "staleAt": "2026-12-27T08:45:00Z",
        "expiresAt": "2026-12-28T08:30:00Z"
      }
    }
  """.trimIndent())

  @Test
  fun groupingAndIntersectionUseStableSourceAndAccountIds() {
    val managed = Json.decodeFromString(LimitProviderDto.serializer(), """{"provider":"codex","accountKey":"managed"}""")
    assertTrue(projectQuotas(listOf(managed)).sources.isEmpty())
    val reporting = requireNotNull(row.reporting)
    val other = row.copy(accountKey = "reported:two", reporting = reporting.copy(sourceId = "b", sourceName = "Pool B"))
    val claude = row.copy(accountKey = "reported:three", provider = "claude")
    val accounts = listOf(other, managed, row, claude)
    val page = projectQuotas(accounts)
    assertEquals(listOf(MANAGED_SOURCE, "a", "b"), page.sources.map { it.first })
    assertEquals(listOf(managed, row, other), page.rows.filter { it.provider == "codex" })
    assertEquals(4, page.rows.mapIndexed { index, account -> limitRowIdentity(account, index) }.distinct().size)
    assertEquals(listOf(row), projectQuotas(accounts, "a", "codex").rows)
    assertEquals(listOf(managed), projectQuotas(accounts, MANAGED_SOURCE).rows)
    assertEquals("", projectQuotas(accounts, "removed").sourceFilter)
    assertEquals("", projectQuotas(accounts, "b", "claude").providerFilter)
    val renamed = row.copy(reporting = reporting.copy(sourceName = "Pool C"))
    assertEquals(listOf(renamed), projectQuotas(listOf(renamed), "a").rows)
    assertEquals(limitRowIdentity(row, 2), limitRowIdentity(renamed, 0))
  }

  @Test
  fun disconnectedQuotaBecomesStaleThenExpiresWithoutFreshExhaustionAlerts() {
    val initial = LimitsDto(providers = listOf(row))
    val fresh = activeLimits(initial, now)
    assertEquals(0.0, findUrgentLimit(fresh.limits)!!.second, 0.0)
    assertEquals(now + 900_000L, fresh.nextBoundaryMs)
    val stale = activeLimits(initial, now + 900_000L)
    assertNull(findUrgentLimit(stale.limits))
    assertTrue(stale.limits!!.providers.single().lastKnown)
    assertEquals(now + 86_400_000L, stale.nextBoundaryMs)
    val expired = activeLimits(initial, now + 86_400_000L)
    assertTrue(expired.limits!!.providers.isEmpty())
    assertNull(expired.nextBoundaryMs)
    val failed = row.copy(status = "unavailable", stale = true)
    assertTrue(failed.lastKnown)
    assertEquals(-2.0, findUrgentLimit(initial.copy(providers = listOf(failed)))!!.second, 0.0)
  }

  @Test
  fun creditsAreAbsoluteAndSynthesizedWindowsDoNotDuplicateBalance() {
    val credit = LimitWindowDto(kind = "credits", metric = "credits", remaining = 0.0)
    val reading = row.copy(windows = listOf(credit))
    assertTrue(meteredLimitWindows(reading).isEmpty())
    assertEquals(listOf("积分 剩余 0.00"), limitBalanceLines(reading))
    val balance = reading.copy(balance = BalanceDto(amount = 125.5, currency = "CNY"),
      windows = listOf(credit.copy(kind = "billing", label = "Balance", remaining = 125.5)))
    assertEquals(listOf("余额 125.50 CNY"), limitBalanceLines(balance))
  }

  @Test
  fun persistedWidgetsReapplyDeadlinesBeforeChoosingRowsOrShowingAlerts() {
    val balance = row.copy(provider = "deepseek", accountKey = "reported:balance", windows = emptyList(),
      balance = BalanceDto(amount = 125.5, currency = "CNY"))
    val stats = StatsDto(limits = LimitsDto(providers = listOf(row, balance)))
    val original = WidgetSnapshotMapper.build(stats, null, emptyMap(), "USD", clock, ZoneOffset.UTC)
    val snapshot = Json.decodeFromString(WidgetSnapshot.serializer(), Json.encodeToString(WidgetSnapshot.serializer(), original))
    val fresh = WidgetCopy.quota(snapshot, now, 15, true, ZoneOffset.UTC)
    assertTrue(fresh.rows.first().planLine.contains("Pool A"))
    assertEquals("余额 125.50 CNY", fresh.rows.last().remainingText)
    assertEquals(WidgetSeverity.Danger, fresh.rows.first().severity)
    val stale = WidgetCopy.quota(snapshot, now + 900_000L, 15, true, ZoneOffset.UTC)
    assertFalse(stale.badgeText.contains("告急"))
    assertTrue(stale.rows.all { it.statusWord == "待更新" && it.fraction == null })
    val expired = WidgetCopy.quota(snapshot, now + 86_400_000L, 15, true, ZoneOffset.UTC, setOf(snapshot.accounts.first().id))
    assertTrue(expired.rows.isEmpty())
    assertNull(expired.mostUrgent)
  }
}
