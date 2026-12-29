package com.igng.tokenmonitor.android.data.model

import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.*
import org.junit.Test

class AccountProbeTest {
  private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

  @Test fun subscriptionSwitchesRequireCurrentConsentAndCodexIgnoresEndpointOverrides() {
    for (provider in listOf("codex", "antigravity", "claude", "cursor", "copilot", "gemini",
      "grok", "warp", "qoder", "opencode", "ollama")) {
      val draft = ProbeDraft(HubAccountDto(provider = provider, quotaProbeEnabled = false))
      assertNotNull(draft.patch(null))
      assertNull(draft.copy(quota = true).patch("v1"))
      assertNull(draft.copy(fingerprint = true).add("a")!!.patch("v1"))
      assertNull(draft.copy(quota = true, accepted = "v1").patch("v2"))
    }
    val codex = ProbeDraft(HubAccountDto(provider = "codex")).copy(accepted = "v1", fingerprint = true)
    val patch = codex.copy(config = codex.config.copy(protocol = "openai_chat",
      baseUrl = "https://example.org", allowPrivateNetwork = true)).add("gpt-6.3-astra")!!.patch("v1")!!
    assertEquals("codex_cli", patch.fingerprintConfig?.protocol)
    assertEquals("v1", patch.disclaimerAcceptedVersion)
    assertFalse(json.encodeToString(patch).contains("example.org"))
    assertTrue(json.encodeToString(patch).contains("\"fingerprintProbeEnabled\":true"))
  }

  @Test fun schedulesModelsAndAliasesRoundTrip() {
    var draft = ProbeDraft(HubAccountDto(provider = "thirdparty")).add("a", "b", "c，d")!!
    assertNull(draft.add("a"))
    assertNull(draft.add("../bad"))
    repeat(9) { draft = draft.add("model-$it")!! }
    assertNull(draft.add("extra"))
    val daily = ProbeSchedule(true, "daily_time", timeOfDay = "09:30", timeZone = "Asia/Shanghai")
    draft = draft.copy(config = draft.config.copy(schedule = daily))
    val request = json.decodeFromString<AccountRequestDto>(json.encodeToString(draft.patch(null)!!))
    assertEquals(daily, request.fingerprintConfig?.schedule)
    assertEquals(listOf("c", "d"), request.fingerprintConfig?.models?.first()?.acceptedAliases)
    assertNull(draft.copy(config = draft.config.copy(schedule = daily.copy(timeOfDay = "24:00"))).patch(null))
    assertFalse(json.encodeToString(draft.copy(config = draft.config.copy(
      schedule = daily.copy(mode = "interval", intervalMinutes = 10080))).patch(null)!!).contains("timeOfDay"))
  }

  @Test fun alertsRequireAuthorizedCapabilitiesAndSafeIdentifiers() {
    val auth = HubAuthorizationDto(capabilities = HubCapabilitiesDto(accountProbes = true))
    assertFalse(auth.supportsAccountProbes)
    assertTrue(auth.copy(authenticated = true).supportsAccountProbes)
    assertFalse(HubAuthorizationDto(authenticated = true).supportsAccountProbes)
    val alert = AccountAlert("alert-1", "account_1", "fingerprint_mismatch", "open")
    assertEquals(listOf(alert), AccountAlertsDto(listOf(alert, alert, alert.copy(alertId = "../invalid"),
      alert.copy(alertId = "2", state = "acknowledged"), alert.copy(alertId = "3", kind = "other"))).mismatches())
  }

  @Test fun secretsStayOutOfDiagnosticsAndCreationExplicitlyDisablesProbing() {
    val request = AccountRequestDto(credential = JsonObject(mapOf("apiKey" to JsonPrimitive("sensitive"))),
      quotaProbeEnabled = false)
    assertFalse(request.toString().contains("sensitive"))
    assertFalse(OAuthExchangeRequestDto(redirectUrl = "sensitive").toString().contains("sensitive"))
    assertTrue(json.encodeToString(request).contains("\"quotaProbeEnabled\":false"))
    assertTrue(json.encodeToString(ProbeRequest(true, listOf("a"))).contains("\"confirmed\":true"))
  }
}
