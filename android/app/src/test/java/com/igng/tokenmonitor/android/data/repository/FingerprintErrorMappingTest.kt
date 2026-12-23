package com.igng.tokenmonitor.android.data.repository

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FingerprintErrorMappingTest {
  @Test
  fun parsesTypedCodeAndRetryAfterFromJson() {
    val details = parseHubErrorDetails(
      """{"error":"route_cooldown","code":"route_cooldown","retryAfterSeconds":45,"retryable":true}""",
      "30"
    )
    assertEquals("route_cooldown", details.code)
    assertEquals(45, details.retryAfterSeconds)
  }

  @Test
  fun fallsBackToErrorFieldAndRetryAfterHeader() {
    val details = parseHubErrorDetails("""{"error":"budget_exhausted"}""", "120")
    assertEquals("budget_exhausted", details.code)
    assertEquals(120, details.retryAfterSeconds)
  }

  @Test
  fun rejectsCodesOutsideTheSafeShapeAndNeverLeaksBodyText() {
    val unsafe = parseHubErrorDetails("""{"error":"sk-live-secret","message":"secret body"}""", "5")
    assertNull(unsafe.code)
    assertEquals(5, unsafe.retryAfterSeconds)

    val malformed = parseHubErrorDetails("<html>not json</html>", null)
    assertNull(malformed.code)
    assertNull(malformed.retryAfterSeconds)

    val negative = parseHubErrorDetails("""{"code":"rate_limited","retryAfterSeconds":-3}""", "-1")
    assertEquals("rate_limited", negative.code)
    assertNull(negative.retryAfterSeconds)
  }

  @Test
  fun mapsStatusKindsWith401AsUnauthorized() {
    assertEquals(HubError.Kind.Unauthorized, fingerprintErrorKind(401))
    assertEquals(HubError.Kind.Api, fingerprintErrorKind(403))
    assertEquals(HubError.Kind.Api, fingerprintErrorKind(409))
    assertEquals(HubError.Kind.Api, fingerprintErrorKind(429))
    assertEquals(HubError.Kind.Api, fingerprintErrorKind(503))
  }

  @Test
  fun mapsKnownCodesToFixedSafeMessages() {
    val stale = fingerprintErrorMessage(409, "stale_revision", null)
    assertTrue(stale.contains("刷新"))

    val active = fingerprintErrorMessage(409, "already_active", null)
    assertTrue(active.contains("已有检查正在进行"))

    val cooldown = fingerprintErrorMessage(429, "route_cooldown", 45)
    assertTrue(cooldown.contains("45"))
    assertTrue(cooldown.contains("冷却"))

    val budget = fingerprintErrorMessage(429, "budget_exhausted", 60)
    assertTrue(budget.contains("60"))

    val paused = fingerprintErrorMessage(503, "worker_paused", null)
    assertTrue(paused.contains("暂停"))

    val keyring = fingerprintErrorMessage(503, "keyring_unavailable", null)
    assertTrue(keyring.contains("密钥环"))

    val notFound = fingerprintErrorMessage(404, "not_found", null)
    assertTrue(notFound.contains("不存在"))

    val unknown = fingerprintErrorMessage(418, null, null)
    assertTrue(unknown.contains("418"))
  }

  @Test
  fun twoArgumentHubErrorConstructionStaysCompatible() {
    val error = HubError("无法获取 Hub 数据", HubError.Kind.Api)
    assertNull(error.code)
    assertNull(error.retryAfterSeconds)
    val typed = HubError("冷却中", HubError.Kind.Api, "route_cooldown", 45)
    assertEquals("route_cooldown", typed.code)
    assertEquals(45, typed.retryAfterSeconds)
  }
}
