package com.igng.tokenmonitor.android.data.repository

import com.igng.tokenmonitor.android.data.local.ConnectionConfig
import com.igng.tokenmonitor.android.data.local.ConnectionStorage
import com.igng.tokenmonitor.android.data.model.FingerprintCredentialDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfileCreateRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintRunRequestDto
import com.igng.tokenmonitor.android.data.remote.HubApiFactory
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class FingerprintRepositoryTest {
  private lateinit var server: MockWebServer
  private lateinit var repository: HubRepository
  private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

  @Before fun setUp() {
    server = MockWebServer()
    server.start()
    val store = FakeConnectionStorage(ConnectionConfig(server.url("/").toString(), "shared-secret"))
    repository = HubRepository(store, HubApiFactory.forTesting(json, 150), json)
  }

  @After fun tearDown() {
    server.shutdown()
  }

  @Test fun fingerprintManagementRequiresHttpsEvenWhenLegacyHttpIsAllowed() = runBlocking {
    val config = ConnectionConfig(server.url("/").toString(), "fixture", allowInsecureHttp = true)
    val client = HubRepository(FakeConnectionStorage(config), HubApiFactory(json), json)
    server.enqueue(MockResponse().setBody(
      """{"authenticated":true,"capabilities":{"hubModelFingerprints":true,"modelFingerprintVersion":1}}"""
    ))
    val auth = client.capabilities()
    assertTrue(auth is HubResult.Success && !auth.value.capabilities.hubModelFingerprints)
    server.enqueue(MockResponse().setBody("{}"))
    assertTrue(client.fingerprintOptions() is HubResult.Failure)
    assertEquals(1, server.requestCount)
  }

  @Test fun fingerprintCallsDoNotFollowRedirects() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(302).setHeader("Location", "/redirect"))
    server.enqueue(MockResponse().setBody("{}"))
    assertTrue(repository.fingerprintOptions() is HubResult.Failure)
    assertEquals(1, server.requestCount)
  }

  @Test fun optionsRequiresBearerAndDecodesContractFields() = runBlocking {
    server.enqueue(
      MockResponse().setResponseCode(200).setBody(
        """{"version":1,"protocols":["openai_chat","openai_responses"],"protocolPaths":{"openai_responses":"/responses"},"recipes":["identity_v1","comparison_v1"],"recipeRequests":{"identity_v1":1,"comparison_v1":8},"presets":["standard","reasoning","legacy"],"defaultOutputCaps":{"standard":128,"reasoning":512,"legacy":128},"outputCaps":[128,512,2048],"intervalsMinutes":[360,720,1440,10080],"authKinds":["api_key"],"limits":{"maxProfiles":50},"destinations":{"publicHttpsOnly":true},"execution":{"state":"ready","dispatchEnabled":true},"ready":true,"asOf":"2026-12-22T00:00:00.000Z"}"""
      )
    )

    val result = repository.fingerprintOptions()

    assertTrue(result is HubResult.Success)
    val options = (result as HubResult.Success).value
    assertEquals("/responses", options.protocolPaths["openai_responses"])
    assertEquals(8, options.recipeRequests["comparison_v1"])
    assertTrue(options.ready)
    val request = server.takeRequest()
    assertEquals("/api/model-fingerprints/options", request.path)
    assertEquals("Bearer shared-secret", request.getHeader("Authorization"))
  }

  @Test fun channelInsightsAreReadOnlyAndKeepMissingMetricsUnknown() = runBlocking {
    server.enqueue(MockResponse().setBody(
      """{"days":14,"reference":{"id":"pin","host":"example.org","expectedModel":"atlas","createdAt":"2026-12-20","review":"drift_candidate"},
         "items":[{"profileId":"p","name":"A","expectedModel":"atlas","protocol":"openai_chat","recipe":"comparison_v1",
         "preset":"standard","outputCap":128,"runs":4,"successful":4,"mixedLabels":0,"unexpectedLabels":0,
         "alternating":true,"comparison":"compatible","matching":12,"comparable":24,"inputDelta":null,
         "taskAgreement":[{"task":1,"matching":2,"comparable":4}],
         "patternEvidence":{"first":2,"second":2,"differentTasks":[1,2,3,6]},
         "excluded":{"unstable":0},"recent":[{"id":"r","ok":true,"at":"2026-12-24",
         "behavior":"consistent","changed":1,"changedTasks":[6]}]}]}"""
    ))
    val data = (repository.fingerprintInsights("pin") as HubResult.Success).value
    val row = data.items.single()
    assertNull(row.inputDelta)
    assertEquals(true, row.alternating)
    assertEquals("drift_candidate", data.reference?.review)
    assertEquals(2, row.taskAgreement.single().matching)
    assertEquals(listOf(1, 2, 3, 6), row.patternEvidence?.differentTasks)
    assertEquals(listOf(6), row.recent.single().changedTasks)
    assertEquals(0, row.excluded?.get("unstable"))
    assertEquals("consistent", row.recent.single().behavior)
    val request = server.takeRequest()
    assertEquals("GET", request.method)
    assertEquals("/api/model-fingerprints/insights?referenceId=pin", request.path)
    assertEquals("Bearer shared-secret", request.getHeader("Authorization"))
  }

  @Test fun createProfileSendsOnlyTypedBodyAndDecodesProfile() = runBlocking {
    server.enqueue(
      MockResponse().setResponseCode(201).setBody(
        """{"profile":{"id":"11111111-1111-4111-8111-111111111111","name":"Primary route","baseUrl":"https://gateway.example/v1","protocol":"openai_responses","requestedModel":"chat-default","expectedModel":"atlas-3","credentialConfigured":true,"configRevision":1,"planVersion":"plan-1"},"asOf":"2026-12-22T00:00:00.000Z"}"""
      )
    )
    val request = FingerprintProfileCreateRequestDto(
      profileId = "11111111-1111-4111-8111-111111111111",
      name = "Primary route",
      baseUrl = "https://gateway.example/v1",
      protocol = "openai_responses",
      requestedModel = "chat-default",
      expectedModel = "atlas-3",
      credential = FingerprintCredentialDto(kind = "api_key", apiKey = "sk-fixture")
    )

    val result = repository.createFingerprintProfile(request)

    assertTrue(result is HubResult.Success)
    val profile = (result as HubResult.Success).value.profile
    assertEquals("plan-1", profile?.planVersion)
    assertEquals(1L, profile?.configRevision ?: -1L)
    val recorded = server.takeRequest()
    assertEquals("POST", recorded.method)
    assertEquals("/api/model-fingerprints/profiles", recorded.path)
    assertEquals("Bearer shared-secret", recorded.getHeader("Authorization"))
    val body = recorded.body.readUtf8()
    assertTrue(body.contains("\"credential\""))
    assertFalse(body.contains("acceptedAliases"))
    assertFalse(body.contains("replaceCredential"))
  }

  @Test fun profileListSendsLimitAndCursorAndReturnsNextCursor() = runBlocking {
    server.enqueue(
      MockResponse().setResponseCode(200).setBody(
        """{"items":[{"id":"p1","name":"One","baseUrl":"https://one.example/v1","protocol":"openai_responses","requestedModel":"a","expectedModel":"b","configRevision":1}],"nextCursor":"1234567890123.11111111-1111-4111-8111-111111111111","asOf":"2026-12-22T00:00:00.000Z"}"""
      )
    )

    val result = repository.fingerprintProfiles(limit = 100, cursor = "prev-cursor")

    assertTrue(result is HubResult.Success)
    val page = (result as HubResult.Success).value
    assertEquals("p1", page.items.single().id)
    assertEquals("1234567890123.11111111-1111-4111-8111-111111111111", page.nextCursor)
    val recorded = server.takeRequest()
    assertEquals("GET", recorded.method)
    val path = recorded.path.orEmpty()
    assertTrue(path.startsWith("/api/model-fingerprints/profiles?"))
    assertTrue(path.contains("limit=100"))
    assertTrue(path.contains("cursor=prev-cursor"))
    assertEquals("Bearer shared-secret", recorded.getHeader("Authorization"))
  }

  @Test fun profileListOmitsPaginationQueryWhenNotProvided() = runBlocking {
    server.enqueue(
      MockResponse().setResponseCode(200).setBody(
        """{"items":[],"nextCursor":null,"asOf":"2026-12-22T00:00:00.000Z"}"""
      )
    )

    val result = repository.fingerprintProfiles()

    assertTrue(result is HubResult.Success)
    assertTrue((result as HubResult.Success).value.items.isEmpty())
    assertEquals("/api/model-fingerprints/profiles", server.takeRequest().path)
  }

  @Test fun runRequestUsesOperationIdAndDecodesDuplicateEnqueue() = runBlocking {
    server.enqueue(
      MockResponse().setResponseCode(202).setBody(
        """{"runId":"run-1","state":"queued","planned":8,"queuedAt":"2026-12-22T00:00:00.000Z","statusPath":"/api/model-fingerprints/runs/run-1","duplicate":true,"asOf":"2026-12-22T00:00:00.000Z"}"""
      )
    )

    val result = repository.runFingerprint(
      "11111111-1111-4111-8111-111111111111",
      FingerprintRunRequestDto(
        operationId = "22222222-2222-4222-8222-222222222222",
        baseRevision = 3,
        acceptedPlanVersion = "plan-3"
      )
    )

    assertTrue(result is HubResult.Success)
    val enqueue = (result as HubResult.Success).value
    assertEquals("run-1", enqueue.runId)
    assertTrue(enqueue.duplicate)
    assertEquals(8, enqueue.planned)
    val recorded = server.takeRequest()
    assertEquals("/api/model-fingerprints/profiles/11111111-1111-4111-8111-111111111111/runs", recorded.path)
    val body = recorded.body.readUtf8()
    assertTrue(body.contains("\"operationId\":\"22222222-2222-4222-8222-222222222222\""))
    assertTrue(body.contains("\"baseRevision\":3"))
  }

  @Test fun deleteProfileSendsRequiredBaseRevisionQuery() = runBlocking {
    server.enqueue(
      MockResponse().setResponseCode(200).setBody(
        """{"id":"p1","deletedAt":"2026-12-22T00:00:00.000Z","asOf":"2026-12-22T00:00:00.000Z"}"""
      )
    )

    val result = repository.deleteFingerprintProfile("p1", 4L)

    assertTrue(result is HubResult.Success)
    assertEquals("2026-12-22T00:00:00.000Z", (result as HubResult.Success).value.deletedAt)
    val recorded = server.takeRequest()
    assertEquals("DELETE", recorded.method)
    assertEquals("/api/model-fingerprints/profiles/p1?baseRevision=4", recorded.path)
  }

  @Test fun typedCooldownErrorCarriesCodeAndRetryAfterWithoutBodyText() = runBlocking {
    server.enqueue(
      MockResponse().setResponseCode(429)
        .setHeader("Retry-After", "30")
        .setBody("""{"error":"route_cooldown","code":"route_cooldown","retryAfterSeconds":45,"retryable":true,"message":"sk-should-not-leak"}""")
    )

    val result = repository.runFingerprint(
      "p1",
      FingerprintRunRequestDto("op-1", 1L, "plan-1")
    )

    assertTrue(result is HubResult.Failure)
    val error = (result as HubResult.Failure).error
    assertEquals(HubError.Kind.Api, error.kind)
    assertEquals("route_cooldown", error.code)
    assertEquals(45, error.retryAfterSeconds ?: -1)
    assertTrue(error.message.contains("45"))
    assertFalse(error.message.contains("sk-should-not-leak"))
  }

  @Test fun retryAfterHeaderIsUsedWhenJsonOmitsSeconds() = runBlocking {
    server.enqueue(
      MockResponse().setResponseCode(429)
        .setHeader("Retry-After", "17")
        .setBody("""{"error":"manual_limit","code":"manual_limit"}""")
    )

    val result = repository.runFingerprint("p1", FingerprintRunRequestDto("op-2", 1L, "plan-1"))

    assertTrue(result is HubResult.Failure)
    val error = (result as HubResult.Failure).error
    assertEquals("manual_limit", error.code)
    assertEquals(17, error.retryAfterSeconds ?: -1)
    assertTrue(error.message.contains("17"))
  }

  @Test fun unauthorizedMapsToUnauthorizedKindAndNotFoundUsesFriendlyMessage() = runBlocking {
    server.enqueue(MockResponse().setResponseCode(401).setBody("""{"error":"unauthorized"}"""))
    val unauthorized = repository.fingerprintStatus()
    assertTrue(unauthorized is HubResult.Failure)
    assertEquals(HubError.Kind.Unauthorized, (unauthorized as HubResult.Failure).error.kind)

    server.enqueue(MockResponse().setResponseCode(404).setBody("""{"error":"not_found"}"""))
    val missing = repository.fingerprintProfile("p1")
    assertTrue(missing is HubResult.Failure)
    val error = (missing as HubResult.Failure).error
    assertEquals(HubError.Kind.Api, error.kind)
    assertTrue(error.message.contains("已不存在"))
    assertNull(error.retryAfterSeconds)

    val statusPath = server.takeRequest()
    assertEquals("/api/model-fingerprints/status", statusPath.path)
    val missingPath = server.takeRequest()
    assertEquals("/api/model-fingerprints/profiles/p1", missingPath.path)
  }

  private class FakeConnectionStorage(private var config: ConnectionConfig) : ConnectionStorage {
    override fun read(): ConnectionConfig = config
    override fun save(config: ConnectionConfig) { this.config = config }
    override fun clear() { config = ConnectionConfig("", "") }
  }
}
