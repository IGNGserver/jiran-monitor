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

  @Test fun stoppingDailyScheduleIgnoresInvalidHiddenFieldsAndDoesNotEnableAnything() {
    val schedule = ProbeSchedule(true, "daily_time", timeOfDay = "08:00", timeZone = "UTC")
    val saved = ProbeDraft("claude", false, true, "old",
      ProbeConfig("openai_chat", listOf(ProbeModel("existing")), schedule = schedule))
    val draft = saved.copy(quota = true, config = saved.config.copy(
      baseUrl = "invalid", models = emptyList(),
      schedule = schedule.copy(enabled = false, timeOfDay = "", timeZone = "")))
    val edit = ProbeEdit(saved, draft, name = "unfinished")
    assertTrue(edit.stopping)
    assertTrue(edit.valid)
    val patch = edit.request(null)!!
    assertEquals(saved.config.copy(schedule = schedule.copy(enabled = false)), patch.fingerprintConfig)
    assertNull(patch.quotaProbeEnabled)
    assertNull(patch.fingerprintProbeEnabled)
    assertNull(patch.disclaimerAcceptedVersion)
    assertFalse(json.encodeToString(patch).contains("confirmed"))
  }

  @Test fun unfinishedModelDoesNotBlockDisablingFingerprint() {
    val scheduled = ProbeConfig("openai_chat", listOf(ProbeModel("m")), schedule = ProbeSchedule(true))
    val saved = ProbeDraft("claude", true, true, "v1", scheduled)
    val edit = ProbeEdit(saved, saved.copy(fingerprint = false), aliases = "draft")
    val patch = edit.request("v2")!!
    assertEquals(false, patch.fingerprintProbeEnabled)
    assertEquals(false, patch.fingerprintConfig?.schedule?.enabled)
    assertNull(patch.quotaProbeEnabled)
    assertEquals(scheduled.models, patch.fingerprintConfig?.models)
    assertFalse(json.encodeToString(patch).contains("draft"))
    assertNull(edit.copy(draft = saved).request("v1"))
    val disabled = saved.copy(fingerprint = false)
    assertNull(ProbeEdit(disabled, saved).request("v2"))
  }

  @Test fun acknowledgementFailureKeepsAlertAndRetryOnlyDismissesItsNotification() {
    val alert = AccountAlert("first", "demo", "fingerprint_mismatch", "open")
    val other = alert.copy(alertId = "second")
    val alerts = listOf(alert, other)
    var dismissed = 0
    val retry = alerts.afterAcknowledgement(alert.alertId, false) { dismissed++ }
    assertEquals(alerts, retry)
    assertEquals(0, dismissed)
    assertEquals(listOf(other), retry.afterAcknowledgement(alert.alertId, true) { dismissed++ })
    assertEquals(1, dismissed)
  }

  @Test fun accountWritesRequireAuthorizationAndCapability() {
    val signedIn = HubAuthorizationDto(authenticated = true)
    assertFalse((null as HubAuthorizationDto?).canEditAccounts)
    assertFalse(signedIn.copy(authenticated = false).canEditAccounts)
    assertFalse(signedIn.copy(capabilities = HubCapabilitiesDto(hubAccounts = false)).canEditAccounts)
    assertTrue(signedIn.canEditAccounts)
    val reportsOnly = signedIn.copy(capabilities = HubCapabilitiesDto(hubAccounts = false, accountDirectory = true))
    assertTrue(reportsOnly.canOpenAccounts)
    assertFalse(reportsOnly.canEditAccounts)
    assertFalse(reportsOnly.supportsAccountProbes)
    assertFalse(reportsOnly.copy(authenticated = false).canOpenAccounts)
  }

  @Test fun directoryDefaultsProtectExternalAccountsAndKeepLegacyHubsWorking() {
    val managed = json.decodeFromString<HubAccountDto>("""{"id":"a","provider":"codex"}""")
    assertTrue(managed.canEditCredential)
    assertFalse(managed.canDiscover)
    val external = json.decodeFromString<HubAccountDto>(
      """{"id":"reported_slot","provider":"codex","origin":"reported","displayName":"Worker",
        "sourceName":"Pool","modelChecks":[{"requestedModel":"m","status":"unknown"}],
        "capabilities":{"runFingerprint":true,"modelCatalog":true,"editCredential":true}}"""
    )
    assertTrue(validAccountId(external.id))
    assertFalse(external.canEditCredential || external.canRun || external.canDiscover || external.canTypeModel)
    assertEquals("Worker", external.displayName)
    assertEquals("unknown", external.modelChecks.single().status)
    assertFalse(HubCapabilitiesDto().accountDirectory)
  }

  @Test fun directoryPreferencePatchKeepsResetsAndNeverChangesAnExternalSchedule() {
    val before = AccountPreferences(alias = "Worker", notifyMismatch = false, notifyStale = true, quotaIntervalMinutes = 90)
    val changed = AccountPreferences()
    val body = changed.changes(before, managed = false)
    assertEquals(setOf("alias", "notifyMismatch", "notifyStale"), body.keys)
    assertEquals(JsonPrimitive(""), body["alias"])
    assertEquals(JsonPrimitive(true), body["notifyMismatch"])
    assertEquals(JsonPrimitive(false), body["notifyStale"])
    assertEquals(JsonPrimitive(0), changed.changes(before, managed = true)["quotaIntervalMinutes"])
    assertTrue(changed.changes(changed, managed = true).isEmpty())
    assertFalse(changed.copy(quotaIntervalMinutes = 4).valid())
    assertFalse(changed.copy(note = "a".repeat(257)).valid())
  }

  @Test fun nativeAgyUsesOnlyTheAuthorizedDestinationAndValidCustomIntervals() {
    val account = HubAccountDto(provider = "antigravity", capabilities = AccountCapabilities(
      modelCatalog = true, runFingerprint = true, editSchedule = true
    ))
    val draft = ProbeDraft(account).add("m")!!.copy(fingerprint = true, accepted = "v1")
    fun config(minutes: Int) = draft.copy(config = draft.config.copy(
      protocol = "openai_chat", baseUrl = "https://example.org", allowPrivateNetwork = true,
      schedule = ProbeSchedule(enabled = true, intervalMinutes = minutes)
    )).patch("v1")?.fingerprintConfig
    for (minutes in listOf(30, 90, 10080)) {
      val saved = config(minutes)!!
      assertEquals("antigravity", saved.protocol)
      assertFalse(saved.allowPrivateNetwork)
      assertEquals("", saved.baseUrl)
      assertEquals(minutes, saved.schedule.intervalMinutes)
      assertEquals("m", saved.models.single().expectedModel)
    }
    assertNull(config(29))
    assertNull(config(10081))
  }
}
