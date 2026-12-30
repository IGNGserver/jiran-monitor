package com.igng.tokenmonitor.android.data.repository

import com.igng.tokenmonitor.android.data.local.ConnectionConfig
import com.igng.tokenmonitor.android.data.local.ConnectionStorage
import com.igng.tokenmonitor.android.data.model.PricingRequestDto
import com.igng.tokenmonitor.android.data.remote.HubApiFactory
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class HubRepositoryTest {
  private lateinit var server: MockWebServer
  private lateinit var repository: HubRepository
  private lateinit var store: FakeConnectionStorage
  private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

  @Before fun setUp() {
    server = MockWebServer()
    server.start()
    store = FakeConnectionStorage(ConnectionConfig(server.url("/").toString(), "shared-secret"))
    repository = HubRepository(store, HubApiFactory.forTesting(json, 150), json)
  }

  @After fun tearDown() { server.shutdown() }

  @Test fun pricingReturnsDataFor200() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"pricing":[{"id":1,"model":"gpt-5","deviceId":"dev-a","client":"codex","provider":"openai","inputPricePerMillion":1.25,"outputPricePerMillion":10,"cacheReadPricePerMillion":0.125,"cacheWritePricePerMillion":0,"source":"manual"}]}"""))

    val result = repository.pricing()

    assertTrue(result is HubResult.Success)
    val pricing = (result as HubResult.Success).value.pricing.single()
    assertEquals("gpt-5", pricing.model)
    assertEquals("dev-a", pricing.deviceId)
    assertEquals("codex", pricing.client)
    assertEquals("openai", pricing.provider)
    assertEquals("Bearer shared-secret", server.takeRequest().getHeader("Authorization"))
  }

  @Test fun globalPricingRowDefaultsItsScopeFieldsToWildcards() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"pricing":[{"model":"gpt-5","inputPricePerMillion":1.25,"outputPricePerMillion":10,"cacheReadPricePerMillion":0.125,"cacheWritePricePerMillion":0,"source":"manual"}]}"""))

    val result = repository.pricing()

    assertTrue(result is HubResult.Success)
    val pricing = (result as HubResult.Success).value.pricing.single()
    assertEquals("", pricing.deviceId)
    assertEquals("", pricing.client)
    assertEquals("", pricing.provider)
  }

  @Test fun pricingSuggestionsParseObservedScopeTuples() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"suggestions":[{"deviceId":"dev-a","client":"codex","provider":"openai","model":"gpt-5"}]}"""))

    val result = repository.pricingSuggestions()

    assertTrue(result is HubResult.Success)
    val suggestion = (result as HubResult.Success).value.suggestions.single()
    assertEquals("dev-a", suggestion.deviceId)
    assertEquals("codex", suggestion.client)
    assertEquals("openai", suggestion.provider)
    assertEquals("gpt-5", suggestion.model)
    assertEquals("/api/pricing/suggestions", server.takeRequest().path)
  }

  @Test fun rejectedCopyOnlyWritesTheNewScopeAndNeverDeletesTheOriginal() = runBlocking {
    server.enqueue(MockResponse().setBody("""{"pricing":[{"id":1,"model":"m","deviceId":"a"}]}"""))
    server.enqueue(MockResponse().setResponseCode(403).setBody("""{"error":"Forbidden"}"""))
    val latest = (repository.pricing() as HubResult.Success).value.pricing
    val copy = PricingRequestDto("m", "b", "", "", 1.0, 2.0, 0.0, 0.0)
    assertTrue(repository.persistPrice(copy, latest.single(), latest) != null)
    assertTrue(repository.persistPrice(copy, null, latest) != null)
    assertEquals(2, server.requestCount)
    assertEquals("GET", server.takeRequest().method)
    val write = server.takeRequest()
    assertEquals("PUT", write.method)
    assertEquals("/api/pricing", write.path)
    assertTrue(write.body.readUtf8().contains("\"deviceId\":\"b\""))
  }

  @Test fun failedAlertAcknowledgementKeepsTheLocalWarning() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(403).setBody("""{"error":"Forbidden"}"""))
    assertTrue(repository.acknowledgeAccountAlert("sample") is HubResult.Failure)
    assertEquals(1, server.requestCount)
    assertEquals("/api/accounts/alerts/sample/ack", server.takeRequest().path)
  }

  @Test fun scopedPricingPutSendsScopeFieldsToTheCollectionEndpoint() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true,"pricing":{"id":2,"model":"gpt-5","deviceId":"dev-a","client":"codex","provider":"openai","inputPricePerMillion":1.25,"outputPricePerMillion":10,"cacheReadPricePerMillion":0.125,"cacheWritePricePerMillion":0,"source":"manual"}}"""))

    val result = repository.putPricing(
      PricingRequestDto(
        model = "gpt-5",
        deviceId = "dev-a",
        client = "codex",
        provider = "openai",
        inputPricePerMillion = 1.25,
        outputPricePerMillion = 10.0,
        cacheReadPricePerMillion = 0.125,
        cacheWritePricePerMillion = 0.0
      )
    )

    assertTrue(result is HubResult.Success)
    val response = (result as HubResult.Success).value
    assertTrue(response.ok)
    assertEquals("dev-a", response.pricing?.deviceId)
    assertEquals("openai", response.pricing?.provider)
    val request = server.takeRequest()
    assertEquals("PUT", request.method)
    assertEquals("/api/pricing", request.path)
    val body = request.body.readUtf8()
    assertTrue(body, body.contains("\"model\":\"gpt-5\""))
    assertTrue(body, body.contains("\"deviceId\":\"dev-a\""))
    assertTrue(body, body.contains("\"client\":\"codex\""))
    assertTrue(body, body.contains("\"provider\":\"openai\""))
    assertTrue(body, body.contains("\"inputPricePerMillion\":1.25"))
  }

  @Test fun deletePricingSendsTheScopedQueryParameters() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true,"deleted":true}"""))

    val result = repository.deletePricing("gpt-5", "dev-a", "codex", "openai")

    assertTrue(result is HubResult.Success)
    val response = (result as HubResult.Success).value
    assertTrue(response.ok)
    assertTrue(response.deleted)
    val request = server.takeRequest()
    assertEquals("DELETE", request.method)
    val path = request.path.orEmpty()
    assertTrue(path, path.startsWith("/api/pricing?"))
    assertTrue(path, path.contains("model=gpt-5"))
    assertTrue(path, path.contains("deviceId=dev-a"))
    assertTrue(path, path.contains("client=codex"))
    assertTrue(path, path.contains("provider=openai"))
  }

  @Test fun apiReusesConnectionsUntilTargetOrSecretChanges() = runBlocking {
    val factory = HubApiFactory.forTesting(json)
    val first = store.read()
    val firstApi = factory.create(first)
    assertSame(firstApi, factory.create(first))

    val changed = first.copy(secret = "new-secret")
    val changedApi = factory.create(changed)
    assertNotSame(firstApi, changedApi)
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"periods":{}}"""))
    changedApi.stats()
    assertEquals("Bearer new-secret", server.takeRequest().getHeader("Authorization"))
  }

  @Test fun testConnectionVerifiesHealthAndAuthenticatedCapabilitiesWithoutFullStats() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true,"role":"hub","version":1}"""))
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"apiVersion":3,"capabilities":{"stats":true,"usageRange":false,"pricing":false},"authenticated":true}"""))

    val result = repository.testConnection(store.read())

    assertTrue(result is HubResult.Success)
    assertEquals("hub", (result as HubResult.Success).value.role)
    assertEquals("/api/health", server.takeRequest().path)
    val protected = server.takeRequest()
    assertEquals("/api/capabilities", protected.path)
    assertEquals("Bearer shared-secret", protected.getHeader("Authorization"))
    assertEquals(2, server.requestCount)
  }

  @Test fun testConnectionRejectsASecretThatCannotReadStats() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true,"role":"hub"}"""))
    server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":"unauthorized"}"""))

    val result = repository.testConnection(store.read())

    assertTrue(result is HubResult.Failure)
    assertEquals(HubError.Kind.Unauthorized, (result as HubResult.Failure).error.kind)
  }

  @Test fun appUpdateParsesReleaseMetadataAndSendsTheInstalledVersion() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""
      {"platform":"android","currentVersion":"1.3.1","currentChannel":"test","available":true,
       "installable":true,"latestVersion":"1.3.2","latestChannel":"test","releaseTag":"v1.3.2",
       "releaseUrl":"https://github.com/IGNGserver/jiran-monitor/releases/tag/v1.3.2",
       "assetName":"Jiran-Android-1.3.2.apk","assetUrl":"https://github.com/IGNGserver/jiran-monitor/releases/download/v1.3.2/Jiran-Android-1.3.2.apk",
       "assetSize":11629795,"sha256":"${"a".repeat(64)}","installMode":"apk"}
    """.trimIndent()))

    val result = repository.updateInfo("1.3.1")

    assertTrue(result is HubResult.Success)
    val info = (result as HubResult.Success).value
    assertEquals("1.3.2", info.latestVersion)
    assertTrue(info.installable)
    assertEquals("Jiran-Android-1.3.2.apk", info.assetName)
    val request = server.takeRequest()
    assertEquals("/api/updates?platform=android&currentVersion=1.3.1", request.path)
    assertEquals("Bearer shared-secret", request.getHeader("Authorization"))
  }

  @Test fun appUpdate404IsReportedAsAnOldHubNotAsNoUpdate() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(404).setBody("""{"error":"not_found"}"""))

    val result = repository.updateInfo("1.3.1")

    assertTrue(result is HubResult.Failure)
    assertTrue(
      (result as HubResult.Failure).error.message.contains("当前 Hub 不支持应用内更新")
    )
  }

  @Test fun appUpdate502ExplainsThatTheHubCouldNotReachGitHub() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(502).setBody("""{"error":"update_check_failed"}"""))

    val result = repository.updateInfo("1.3.1")

    assertTrue(result is HubResult.Failure)
    assertTrue(
      (result as HubResult.Failure).error.message.contains("GitHub 发布信息")
    )
  }

  @Test fun pricingMaps401ToReadableUnauthorizedError() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":"unauthorized"}"""))

    val result = repository.pricing()

    assertTrue(result is HubResult.Failure)
    assertEquals(HubError.Kind.Unauthorized, (result as HubResult.Failure).error.kind)
  }

  @Test fun pricingMapsTimeoutToNetworkError() = runBlocking {
    server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE))

    val result = repository.pricing()

    assertTrue(result is HubResult.Failure)
    assertEquals(HubError.Kind.Network, (result as HubResult.Failure).error.kind)
  }

  @Test fun pricingMapsMalformedJsonToReadableError() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("{not-json"))

    val result = repository.pricing()

    assertTrue(result is HubResult.Failure)
    assertEquals(HubError.Kind.MalformedResponse, (result as HubResult.Failure).error.kind)
  }

  @Test fun allowInsecureHttpPermitsRemoteHttpEndpoint() = runBlocking {
    val nonTestingFactory = HubApiFactory(json)
    val insecureConfig = ConnectionConfig("http://remote.host:17321", "test-secret", allowInsecureHttp = true)
    val request = nonTestingFactory.statsRequest(insecureConfig)
    assertEquals("http://remote.host:17321/api/stats/stream?detail=slim", request.url.toString())
  }

  @Test fun stagedCapabilityReadsTheSummaryEndpoint() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"periods":{"today":{"totalTokens":42}},"devices":[]}"""))

    val result = repository.stats(staged = true)

    assertTrue(result is HubResult.Success)
    assertEquals(42L, (result as HubResult.Success).value.periods.today.totalTokens)
    assertEquals("/api/stats/summary", server.takeRequest().path)
  }

  @Test fun unstagedCapabilityKeepsTheFullStatsEndpoint() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"periods":{"today":{"totalTokens":7}},"devices":[]}"""))

    val result = repository.stats(staged = false)

    assertTrue(result is HubResult.Success)
    assertEquals("/api/stats", server.takeRequest().path)
  }

  @Test fun coldSummaryFallsBackOnlyWhenOldHubDoesNotSupportTheRoute() = runBlocking {
    for (status in listOf(404, 405)) {
      server.enqueue(MockResponse().setResponseCode(status))
      server.enqueue(MockResponse().setResponseCode(200).setBody("""{"periods":{"today":{"totalTokens":7}},"devices":[]}"""))
      val result = repository.stats(staged = true)
      assertTrue(result is HubResult.Success)
      assertEquals("/api/stats/summary", server.takeRequest().path)
      assertEquals("/api/stats", server.takeRequest().path)
    }
  }

  @Test fun summaryFailureDoesNotMultiplyUnauthorizedOrServerRequests() = runBlocking {
    for (status in listOf(401, 500)) {
      server.enqueue(MockResponse().setResponseCode(status))
      assertTrue(repository.stats(staged = true) is HubResult.Failure)
      assertEquals("/api/stats/summary", server.takeRequest().path)
    }
    assertEquals(2, server.requestCount)
  }

  @Test fun sseUnauthorizedIsTerminalAndDoesNotFallBackToAnAnonymousStream() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(401))
    var unauthorized = false
    try {
      withTimeout(2_000L) { repository.statsEvents().first() }
    } catch (_: SseAuthorizationException) {
      unauthorized = true
    }
    assertTrue(unauthorized)
    assertEquals(1, server.requestCount)
    assertEquals("/api/stats/stream?detail=slim", server.takeRequest().path)
  }

  @Test fun sseHeadersWithoutBodyProgressHitTheIdleDeadline() = runBlocking {
    val bounded = HubRepository(store, HubApiFactory.forTesting(json, 150, 150), json)
    server.enqueue(MockResponse().setHeader("Content-Type", "text/event-stream")
      .setBody("event: heartbeat\ndata: {}\n\n").setBodyDelay(1, TimeUnit.SECONDS))
    var timedOut = false
    try {
      withTimeout(2_000L) { bounded.statsEvents().first() }
    } catch (_: java.io.IOException) {
      timedOut = true
    }
    assertTrue(timedOut)
    assertEquals(1, server.requestCount)
  }

  @Test fun deviceDetailReturnsTheSingleDevice() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"device":{"deviceId":"dev-a","hostname":"alpha","periods":{"today":{"totalTokens":9}}}}"""))

    val result = repository.device("dev-a")

    assertTrue(result is HubResult.Success)
    val device = (result as HubResult.Success).value.device
    assertEquals("alpha", device?.hostname)
    assertEquals(9L, device?.periods?.today?.totalTokens)
    assertEquals("/api/devices/dev-a", server.takeRequest().path)
  }

  @Test fun sessionListCarriesTotalAndRows() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"total":3,"shown":1,"sessions":[{"period":"today","client":"codex","sessionId":"s-1","totalTokens":120}]}"""))

    val result = repository.sessions()

    assertTrue(result is HubResult.Success)
    val list = (result as HubResult.Success).value
    assertEquals(3, list.total)
    assertEquals(1, list.shown)
    assertEquals("codex", list.sessions.single().client)
  }

  @Test fun conditionalHistorySendsTheValidatorAndMaps304ToNoDocument() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(304))

    val result = repository.historyIfChanged(etag = "\"hist-abc\"")

    assertTrue(result is HubResult.Success)
    assertEquals(null, (result as HubResult.Success).value.document)
    assertEquals("\"hist-abc\"", server.takeRequest().getHeader("If-None-Match"))
  }

  @Test fun conditionalHistoryReturnsTheDocumentAndItsEtag() = runBlocking {
    server.enqueue(MockResponse()
      .setResponseCode(200)
      .setHeader("ETag", "\"hist-xyz\"")
      .setBody("""{"daily":[],"monthly":[],"summary":{"totalTokens":5}}"""))

    val result = repository.historyIfChanged(etag = null)

    assertTrue(result is HubResult.Success)
    val fetch = (result as HubResult.Success).value
    assertEquals("\"hist-xyz\"", fetch.etag)
    assertEquals(5.0, fetch.document?.summary?.totalTokens)
  }

  @Test fun historySanitizesLegacyTimestampKeysBeforeUiConsumption() = runBlocking {
    server.enqueue(MockResponse()
      .setResponseCode(200)
      .setBody("""{"daily":[{"date":"2026-09-30T00:00:00.000Z","tokens":1},{"date":"bad","tokens":2}],"monthly":[{"month":"2026-09-30T00:00:00.000Z","tokens":3},{"month":"bad","tokens":4}]}"""))

    val result = repository.history("dev-a")

    assertTrue(result is HubResult.Success)
    val history = (result as HubResult.Success).value
    assertEquals(listOf("2026-09-30"), history.daily.map { it.date })
    assertEquals(listOf("2026-09"), history.monthly.map { it.month })
  }

  @Test fun accountDirectoryRequestsUseOnlyTheAdvertisedEndpoints() = runBlocking {
    server.enqueue(MockResponse().setBody(
      """{"ok":true,"accounts":[{"id":"reported_1","origin":"reported","sourceName":"Pool"}]}"""))
    val external = (repository.accounts(directory = true) as HubResult.Success).value.accounts.single()
    assertEquals("/api/account-directory", server.takeRequest().path)
    assertEquals("Pool", external.sourceName)
    server.enqueue(MockResponse().setBody(
      """{"ok":true,"accounts":[{"id":"reported_2","origin":"reported","archived":true}]}"""))
    val archived = repository.accounts(directory = true, includeArchived = true)
    assertTrue((archived as HubResult.Success).value.accounts.single().archived)
    assertEquals("/api/account-directory?includeArchived=1", server.takeRequest().path)

    server.enqueue(MockResponse().setBody("""{"ok":true,"modelChecks":[{"requestedModel":"m","status":"disabled"}]}"""))
    val history = (repository.reportedHistory(external.id) as HubResult.Success).value
    assertEquals("/api/account-directory/reported_1/history", server.takeRequest().path)
    assertEquals("disabled", history.modelChecks.single().status)

    server.enqueue(MockResponse().setBody("""{"ok":true,"preferences":{"alias":"Test"}}"""))
    val patch = external.preferences.copy(alias = "Test").changes(external.preferences, external.managed)
    assertTrue((repository.patchAccountPreferences(external.id, patch) as HubResult.Success).value.ok)
    val request = server.takeRequest()
    assertEquals("PATCH", request.method)
    assertEquals("/api/account-directory/reported_1/preferences", request.path)
    assertEquals("""{"alias":"Test"}""", request.body.readUtf8())

    for (force in listOf(false, true)) {
      server.enqueue(MockResponse().setBody("""{"models":["a","b"],"stale":true}"""))
      val catalog = (repository.accountModels("acct", force) as HubResult.Success).value
      assertTrue(catalog.stale)
      assertEquals(listOf("a", "b"), catalog.models)
      assertEquals("/api/accounts/acct/models" + if (force) "?refresh=1" else "", server.takeRequest().path)
    }
  }

  @Test fun accountsDecodeProviderIdStringsAndASingleProviderLimitSnapshot() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody(
      """{"ok":true,"authority":"hub","providers":["claude","codex","deepseek"],""" +
        """"accounts":[{"id":"a1","provider":"deepseek","enabled":true,""" +
        """"limits":{"provider":"deepseek","status":"ok","windows":[{"kind":"daily","used":12,"limit":100}]}}]}"""
    ))

    val result = repository.accounts()

    assertTrue(result is HubResult.Success)
    val value = (result as HubResult.Success).value
    // `providers` is a list of provider-id strings; a value typed as provider
    // objects failed to decode every /api/accounts response.
    assertEquals(listOf("claude", "codex", "deepseek"), value.providers)
    // `account.limits` is one provider snapshot, not a `{ providers: [...] }` wrapper.
    assertEquals("deepseek", value.accounts.single().limits?.provider)
  }

  @Test fun statsDecodePeriodWindowsCarryingTheTimeZoneString() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody(
      """{"periods":{},"devices":[{"deviceId":"dev-a","periodWindows":{""" +
        """"today":{"endsAt":"2026-07-19T00:00:00.000Z","key":"2026-07-18"},"timeZone":"Asia/Shanghai"}}]}"""
    ))

    val result = repository.stats()

    assertTrue(result is HubResult.Success)
    val device = (result as HubResult.Success).value.devices.single()
    // The IANA zone is a sibling string beside the window objects, which a
    // Map<String, PeriodWindowDto> could not decode.
    assertEquals("Asia/Shanghai", device.periodWindows.timeZone)
    assertEquals("2026-07-18", device.periodWindows.today?.key)
  }

  @Test fun disallowingInsecureHttpBlocksRemoteHttpEndpoint() {
    val nonTestingFactory = HubApiFactory(json)
    val insecureConfig = ConnectionConfig("http://remote.host:17321", "test-secret", allowInsecureHttp = false)
    var thrown = false
    try {
      nonTestingFactory.statsRequest(insecureConfig)
    } catch (e: IllegalArgumentException) {
      thrown = true
      assertTrue(e.message?.contains("Android 客户端只允许 HTTPS Hub") == true)
    }
    assertTrue(thrown)
  }

  @Test fun usageRangeSendsTheCallerWindowInstants() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"startDate":"2026-10-04","endDate":"2026-10-04","totalTokens":50}"""))

    val result = repository.usageRange(
      startDate = "2026-10-04",
      endDate = "2026-10-04",
      startHour = 0,
      endHour = 23,
      from = "2026-10-03T16:00:00Z",
      to = "2026-10-04T15:59:59.999Z"
    )

    assertTrue(result is HubResult.Success)
    assertEquals(50L, (result as HubResult.Success).value.totalTokens)
    val path = server.takeRequest().path ?: ""
    assertTrue(path, path.contains("startDate=2026-10-04"))
    assertTrue(path, path.contains("from="))
    assertTrue(path, path.contains("to="))
  }

  @Test fun saveConnectionExchangesTheOwnerSecretForADeviceToken() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true,"token":"jrs_phone","session":{"id":"session-1","deviceName":"Pixel"}}"""))

    val result = repository.saveConnection(ConnectionConfig(server.url("/").toString(), "shared-secret"))

    assertTrue(result is HubResult.Success)
    val request = server.takeRequest()
    assertEquals("/api/auth/login", request.path)
    assertTrue(request.body.readUtf8().contains("\"secret\":\"shared-secret\""))
    val saved = store.read()
    assertEquals("jrs_phone", saved.sessionToken)
    assertEquals("", saved.secret)
    assertEquals("jrs_phone", saved.credential)

    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"periods":{}}"""))
    HubApiFactory.forTesting(json).create(saved).stats()
    assertEquals("Bearer jrs_phone", server.takeRequest().getHeader("Authorization"))
  }

  @Test fun saveConnectionKeepsTheSecretWhenTheHubHasNoSessionEndpoint() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(404).setBody("""{"error":"not_found"}"""))

    val result = repository.saveConnection(ConnectionConfig(server.url("/").toString(), "shared-secret"))

    assertTrue(result is HubResult.Success)
    val saved = store.read()
    assertEquals("shared-secret", saved.secret)
    assertEquals("", saved.sessionToken)
  }

  @Test fun clearConnectionRevokesTheDeviceTokenBeforeClearingIt() = runBlocking {
    store.save(ConnectionConfig(server.url("/").toString(), "", sessionToken = "jrs_phone"))
    server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))

    val result = repository.clearConnection()

    assertTrue(result is HubResult.Success)
    val request = server.takeRequest()
    assertEquals("DELETE", request.method)
    assertEquals("/api/auth/session", request.path)
    assertEquals("Bearer jrs_phone", request.getHeader("Authorization"))
    assertTrue(!store.read().isComplete)
  }

  private class FakeConnectionStorage(private var config: ConnectionConfig) : ConnectionStorage {
    override fun read(): ConnectionConfig = config
    override fun save(config: ConnectionConfig) { this.config = config }
    override fun clear() { config = ConnectionConfig("", "") }
  }
}
