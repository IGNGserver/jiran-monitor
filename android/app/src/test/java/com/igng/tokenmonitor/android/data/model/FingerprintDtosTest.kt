package com.igng.tokenmonitor.android.data.model

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FingerprintDtosTest {
  private val json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
  }

  @Test
  fun capabilitiesAbsenceMeansUnsupported() {
    val missing = json.decodeFromString(
      HubAuthorizationDto.serializer(),
      """{"apiVersion":3,"capabilities":{"stats":true},"authenticated":true}"""
    )
    assertFalse(missing.capabilities.hubModelFingerprints)
    assertNull(missing.capabilities.modelFingerprintVersion)

    val present = json.decodeFromString(
      HubAuthorizationDto.serializer(),
      """{"apiVersion":3,"capabilities":{"hubModelFingerprints":true,"modelFingerprintVersion":1},"authenticated":true}"""
    )
    assertTrue(present.capabilities.hubModelFingerprints)
    assertEquals(1, present.capabilities.modelFingerprintVersion)
  }

  @Test
  fun optionsFixtureDecodesProtocolsRecipesLimitsAndExecution() {
    val body = """
      {
        "version": 1,
        "protocols": ["openai_chat","openai_responses","anthropic_messages"],
        "protocolPaths": {"openai_chat":"/chat/completions","openai_responses":"/responses","anthropic_messages":"/messages"},
        "recipes": ["identity_v1","comparison_v1"],
        "recipeRequests": {"identity_v1":1,"comparison_v1":8},
        "presets": ["standard","reasoning","legacy"],
        "defaultOutputCaps": {"standard":128,"reasoning":512,"legacy":128},
        "outputCaps": [128,512,2048],
        "intervalsMinutes": [360,720,1440,10080],
        "authKinds": ["api_key"],
        "limits": {
          "maxProfiles":50,"maxEnabledSchedules":20,"maxQueuedRuns":20,"maxActiveRuns":2,
          "maxActivePerOrigin":1,"maxActivePerProfile":1,"manualAdmissionsPerMinute":4,
          "routeCooldownSeconds":60,"manualSuppressionSeconds":900,"windowHours":24,
          "requestsPerHub":96,"outputUnitsPerHub":49152,"requestsPerOrigin":48,"requestsPerRoute":32,
          "maxBatchRequests":8,"maxBatchOutputUnits":16384
        },
        "destinations": {"publicHttpsOnly":true,"thirdPartyPorts":false,"allowPrivateNetworkOptIn":true,"lanAllowlistConfigured":false},
        "execution": {"state":"ready","blockedReason":null,"dispatchEnabled":true,"workerReady":true,"keyringReady":true},
        "ready": true,
        "asOf": "2026-12-22T00:00:00.000Z"
      }
    """.trimIndent()

    val options = json.decodeFromString(FingerprintOptionsDto.serializer(), body)

    assertEquals(1, options.version)
    assertEquals(listOf("openai_chat", "openai_responses", "anthropic_messages"), options.protocols)
    assertEquals("/responses", options.protocolPaths["openai_responses"])
    assertEquals(8, options.recipeRequests["comparison_v1"])
    assertEquals(512, options.defaultOutputCaps["reasoning"])
    assertEquals(listOf(128, 512, 2048), options.outputCaps)
    assertEquals(listOf(360, 720, 1440, 10080), options.intervalsMinutes)
    assertEquals(49152, options.limits.outputUnitsPerHub)
    assertEquals(50, options.limits.maxProfiles)
    assertEquals(4, options.limits.manualAdmissionsPerMinute)
    assertTrue(options.destinations.publicHttpsOnly)
    assertTrue(options.destinations.allowPrivateNetworkOptIn)
    assertEquals("ready", options.execution.state)
    assertTrue(options.ready)
    assertEquals("2026-12-22T00:00:00.000Z", options.asOf)
  }

  @Test
  fun profileFixtureDecodesSchedulePlansRevisionsAndSummaries() {
    val body = """
      {
        "profile": {
          "id":"11111111-1111-4111-8111-111111111111",
          "name":"Primary route",
          "baseUrl":"https://gateway.example/v1",
          "protocol":"openai_responses",
          "requestedModel":"chat-default",
          "expectedModel":"atlas-3",
          "acceptedAliases":["atlas-3-2026-10"],
          "recipe":{"id":"identity_v1","preset":"standard","outputCap":128},
          "authKind":"api_key","credentialConfigured":true,"allowPrivateNetwork":false,
          "configRevision":3,"evidenceRevision":2,"bindingRevision":1,
          "planVersion":"plan-hash",
          "schedulePlans":{"360":"p360","720":"p720","1440":"p1440","10080":"p10080"},
          "referenceId":null,
          "schedule":{"enabled":false,"intervalMinutes":null,"nextSlotAt":null,"dueAt":null,
            "consentAt":null,"blockedUntil":null,"pauseReason":null,"lastSkip":null},
          "manualCheckReady":true,
          "scheduleBlockedReason":null,
          "failureStreak":0,
          "lastRunId":"run-1","lastGoodAt":"2026-12-22T00:00:00.000Z",
          "last":{"runId":"run-1","at":"2026-12-22T00:00:00.000Z","outcome":"ok","identity":"expected",
            "behavior":"not_requested","observed":[{"model":"atlas-3","count":1}],"valid":1,"planned":1,
            "reasonCodes":[]},
          "lastGood":{"runId":"run-1","at":"2026-12-22T00:00:00.000Z","outcome":"ok","identity":"expected",
            "behavior":"not_requested","observed":[{"model":"atlas-3","count":1}],"valid":1,"planned":1,
            "reasonCodes":[]},
          "activeRunId":null,
          "createdAt":"2026-12-22T00:00:00.000Z"
        },
        "asOf": "2026-12-22T00:01:00.000Z"
      }
    """.trimIndent()

    val response = json.decodeFromString(FingerprintProfileResponseDto.serializer(), body)
    val profile = response.profile
    assertNotNull(profile)
    profile!!
    assertEquals("Primary route", profile.name)
    assertEquals("https://gateway.example/v1", profile.baseUrl)
    assertEquals(listOf("atlas-3-2026-10"), profile.acceptedAliases)
    assertEquals("identity_v1", profile.recipe.id)
    assertEquals(128, profile.recipe.outputCap)
    assertEquals(3L, profile.configRevision)
    assertEquals(2L, profile.evidenceRevision)
    assertEquals(1L, profile.bindingRevision)
    assertEquals("plan-hash", profile.planVersion)
    assertEquals("p1440", profile.schedulePlans["1440"])
    assertFalse(profile.schedule.enabled)
    assertTrue(profile.manualCheckReady)
    assertEquals("atlas-3", profile.last?.observed?.single()?.model)
    assertEquals(1, profile.lastGood?.planned)
    assertEquals("2026-12-22T00:01:00.000Z", response.asOf)
  }

  @Test
  fun profileListReferenceAndActionResponsesDecode() {
    val list = json.decodeFromString(
      FingerprintProfileListDto.serializer(),
      """{"items":[{"id":"p1","name":"One","baseUrl":"https://example.test/v1","protocol":"openai_chat","requestedModel":"a","expectedModel":"b","configRevision":1}],"nextCursor":"cursor-1","asOf":"2026-12-22T00:00:00.000Z"}"""
    )
    assertEquals(1, list.items.size)
    assertEquals("p1", list.items.single().id)
    assertEquals("openai_chat", list.items.single().protocol)
    assertEquals("cursor-1", list.nextCursor)

    val reference = json.decodeFromString(
      FingerprintReferenceResponseDto.serializer(),
      """{"profile":{"id":"p1"},"reference":{"id":"r1","createdAt":"2026-12-22T00:00:00.000Z","sourceRunIds":["a","b"],"recipeVersion":"comparison_v1","evaluatorVersion":"eval-1","choices":["A",null,"C","D","E","F"]},"asOf":"2026-12-22T00:01:00.000Z"}"""
    )
    assertEquals("r1", reference.reference?.id)
    assertEquals(listOf("a", "b"), reference.reference?.sourceRunIds)
    assertNotNull(reference.reference?.choices)

    val deleted = json.decodeFromString(
      FingerprintActionResponseDto.serializer(),
      """{"id":"p1","deletedAt":"2026-12-22T00:00:00.000Z","asOf":"2026-12-22T00:00:00.000Z"}"""
    )
    assertEquals("p1", deleted.id)
    assertEquals("2026-12-22T00:00:00.000Z", deleted.deletedAt)

    val cancelled = json.decodeFromString(
      FingerprintActionResponseDto.serializer(),
      """{"id":"run-1","state":"cancelled","cancelRequested":true,"asOf":"2026-12-22T00:00:00.000Z"}"""
    )
    assertEquals("cancelled", cancelled.state)
    assertEquals(true, cancelled.cancelRequested)
  }

  @Test
  fun createRequestOmitsNullOptionalFields() {
    val request = FingerprintProfileCreateRequestDto(
      profileId = "11111111-1111-4111-8111-111111111111",
      name = "Primary route",
      baseUrl = "https://gateway.example/v1",
      protocol = "openai_responses",
      requestedModel = "chat-default",
      expectedModel = "atlas-3",
      credential = FingerprintCredentialDto(kind = "api_key", apiKey = "sk-fixture-key")
    )
    val encoded = json.encodeToString(FingerprintProfileCreateRequestDto.serializer(), request)

    assertTrue(encoded.contains("\"profileId\""))
    assertTrue(encoded.contains("\"credential\""))
    assertEquals("api_key", json.parseToJsonElement(encoded).jsonObject
      .getValue("credential").jsonObject.getValue("kind").jsonPrimitive.content)
    assertFalse(encoded.contains("acceptedAliases"))
    assertFalse(encoded.contains("\"recipe\""))
    assertFalse(encoded.contains("allowPrivateNetwork"))
  }

  @Test
  fun patchRequestOmitsUnchangedFieldsAndKeepsExplicitValues() {
    val patch = FingerprintProfilePatchRequestDto(
      baseRevision = 4,
      replaceCredential = FingerprintCredentialDto(kind = "api_key", apiKey = "sk-new-key")
    )
    val encoded = json.encodeToString(FingerprintProfilePatchRequestDto.serializer(), patch)
    assertTrue(encoded.contains("\"baseRevision\":4"))
    assertTrue(encoded.contains("\"replaceCredential\""))
    assertEquals("api_key", json.parseToJsonElement(encoded).jsonObject
      .getValue("replaceCredential").jsonObject.getValue("kind").jsonPrimitive.content)
    assertFalse(encoded.contains("\"name\""))
    assertFalse(encoded.contains("\"baseUrl\""))

    val explicit = FingerprintProfilePatchRequestDto(
      baseRevision = 4,
      acceptedAliases = emptyList(),
      allowPrivateNetwork = false
    )
    val explicitEncoded = json.encodeToString(FingerprintProfilePatchRequestDto.serializer(), explicit)
    assertTrue(explicitEncoded.contains("\"acceptedAliases\":[]"))
    assertTrue(explicitEncoded.contains("\"allowPrivateNetwork\":false"))
  }

  @Test
  fun defaultRecipeIsCompleteOnCreateAndWhenRevertingAPatch() {
    val recipe = FingerprintRecipeDto()
    val expected = Json.parseToJsonElement("""{"id":"identity_v1","preset":"standard","outputCap":128}""")
    val encoded = json.encodeToString(FingerprintRecipeDto.serializer(), recipe)
    assertEquals(expected, Json.parseToJsonElement(encoded))
    val patch = FingerprintProfilePatchRequestDto(baseRevision = 4, recipe = recipe)
    val body = json.encodeToString(FingerprintProfilePatchRequestDto.serializer(), patch)
    assertEquals(expected, Json.parseToJsonElement(body).jsonObject["recipe"])
  }

  @Test
  fun scheduleRunReferenceAndAckRequestsSerialize() {
    val schedule = json.encodeToString(
      FingerprintScheduleRequestDto.serializer(),
      FingerprintScheduleRequestDto(
        baseRevision = 2,
        enabled = true,
        intervalMinutes = 360,
        acceptedPlanVersion = "p360"
      )
    )
    assertTrue(schedule.contains("\"enabled\":true"))
    assertTrue(schedule.contains("\"intervalMinutes\":360"))
    assertTrue(schedule.contains("\"acceptedPlanVersion\":\"p360\""))

    val disable = json.encodeToString(
      FingerprintScheduleRequestDto.serializer(),
      FingerprintScheduleRequestDto(baseRevision = 2, enabled = false)
    )
    assertFalse(disable.contains("intervalMinutes"))
    assertFalse(disable.contains("acceptedPlanVersion"))

    val run = json.encodeToString(
      FingerprintRunRequestDto.serializer(),
      FingerprintRunRequestDto(
        operationId = "22222222-2222-4222-8222-222222222222",
        baseRevision = 3,
        acceptedPlanVersion = "plan-hash"
      )
    )
    assertTrue(run.contains("\"operationId\":\"22222222-2222-4222-8222-222222222222\""))
    assertTrue(run.contains("\"baseRevision\":3"))

    val retire = json.encodeToString(
      FingerprintReferenceRequestDto.serializer(),
      FingerprintReferenceRequestDto(baseRevision = 4, runIds = emptyList())
    )
    assertTrue(retire.contains("\"runIds\":[]"))

    val pin = json.encodeToString(
      FingerprintReferenceRequestDto.serializer(),
      FingerprintReferenceRequestDto(baseRevision = 4, runIds = listOf("a", "b"))
    )
    assertTrue(pin.contains("\"runIds\":[\"a\",\"b\"]"))

    val ack = json.encodeToString(
      FingerprintAckRequestDto.serializer(),
      FingerprintAckRequestDto(baseRevision = 7)
    )
    assertEquals("{\"baseRevision\":7}", ack)
    val hold = json.encodeToString(
      FingerprintReviewHoldRequestDto.serializer(),
      FingerprintReviewHoldRequestDto(baseRevision = 7)
    )
    assertEquals("{\"baseRevision\":7}", hold)
  }

  @Test
  fun runDetailDecodesAxesCostBoundsUsageAndSamplesExpired() {
    val body = """
      {
        "run": {
          "id":"run-1","profileId":"p1","state":"completed","source":"manual","operationId":null,
          "planned":8,"sent":8,"valid":8,"outcome":"ok","identity":"accepted_alias","behavior":"drift_candidate",
          "changed":4,"comparable":6,
          "observed":[{"model":"atlas-3-2026-10","count":8}],
          "reasonCodes":["reported_label_outside_expected_set"],
          "errorCode":null,"referenceId":"ref-1",
          "requestedModel":"chat-default","expectedModel":"atlas-3","acceptedAliases":["atlas-3-2026-10"],
          "protocol":"openai_responses","recipe":{"id":"comparison_v1","preset":"reasoning","outputCap":512},
          "configRevision":1,"evidenceRevision":1,"bindingRevision":1,"planVersion":"plan-hash","host":"gateway.example",
          "queuedAt":"2026-12-22T00:00:00.000Z","startedAt":"2026-12-22T00:00:01.000Z","finishedAt":"2026-12-22T00:01:00.000Z",
          "retryAt":null,"costBounds":{"requests":8,"maxOutputUnits":4096},
          "usage":{"input":120,"output":64,"reasoning":null}
        },
        "samples":[
          {"ordinal":0,"taskId":"task-a","state":"completed","model":"atlas-3-2026-10","choice":"A","finishReason":"stop",
            "outcome":"ok","errorCode":null,"inputUnits":15,"outputUnits":4,"reasoningUnits":null,"elapsedMs":900,
            "sentAt":"2026-12-22T00:00:01.000Z"}
        ],
        "samplesExpired":true,
        "asOf":"2026-12-22T00:02:00.000Z"
      }
    """.trimIndent()

    val detail = json.decodeFromString(FingerprintRunResponseDto.serializer(), body)
    val run = detail.run
    assertNotNull(run)
    run!!
    assertEquals("run-1", run.id)
    assertEquals(8, run.planned)
    assertEquals("drift_candidate", run.behavior)
    assertEquals(4, run.changed)
    assertEquals(6, run.comparable)
    assertEquals(8, run.costBounds.requests)
    assertEquals(4096, run.costBounds.maxOutputUnits)
    assertEquals(120L, run.usage?.input)
    assertNull(run.usage?.reasoning)
    assertTrue(detail.samplesExpired)
    assertEquals("task-a", detail.samples.single().taskId)
    assertEquals("A", detail.samples.single().choice)
    assertEquals(900L, detail.samples.single().elapsedMs)
  }

  @Test
  fun alertFixtureDecodesJsonSummaryAndSuggestion() {
    val body = """
      {
        "alert": {
          "id":"alert-1","profileId":"p1","profileName":"Primary route",
          "family":"identity","cause":"unexpected_identity","state":"open","severity":"warning",
          "revision":2,"occurrences":3,"firstSeen":"2026-12-22T00:00:00.000Z","lastSeen":"2026-12-22T01:00:00.000Z",
          "firstRunId":"run-1","lastRunId":"run-2","runIds":["run-1","run-2"],
          "acknowledgedAt":null,"resolvedAt":null,"resolution":null,
          "summary":{"reasonCodes":["reported_label_outside_expected_set"],"planned":1,"valid":1},
          "suggestedAction":"review_alias"
        },
        "asOf":"2026-12-22T01:00:00.000Z"
      }
    """.trimIndent()

    val response = json.decodeFromString(FingerprintAlertResponseDto.serializer(), body)
    val alert = response.alert
    assertNotNull(alert)
    alert!!
    assertEquals("identity", alert.family)
    assertEquals(2L, alert.revision)
    assertEquals(3, alert.occurrences)
    assertEquals("review_alias", alert.suggestedAction)
    val summary = alert.summary
    assertNotNull(summary)
    assertTrue(summary is JsonObject)
    assertEquals("1", summary!!["planned"]?.jsonPrimitive?.content)

    val ack = json.decodeFromString(
      FingerprintAlertAckResponseDto.serializer(),
      """{"alert":{"id":"alert-1","profileId":"p1","family":"identity","cause":"unexpected_identity","state":"acknowledged","severity":"warning","revision":3,"occurrences":3},"asOf":"2026-12-22T01:01:00.000Z"}"""
    )
    assertEquals("acknowledged", ack.alert?.state)
    assertEquals(3L, ack.alert?.revision)
  }

  @Test
  fun statusFixtureDecodesUnchangedReadinessAndCounts() {
    val body = """
      {
        "revision":"7","asOf":"2026-12-22T00:00:00.000Z","executionState":"ready",
        "blockedReason":null,"ready":true,"workerReady":true,"dispatchEnabled":true,"keyringReady":true,
        "openCount":2,"unacknowledgedCount":1,"acknowledgedCount":1,"highestSeverity":"warning",
        "activeRunCount":1,"nextDueAt":"2026-12-22T04:00:00.000Z","recentIncidentIds":["alert-1"],
        "unchanged":true
      }
    """.trimIndent()
    val status = json.decodeFromString(FingerprintStatusDto.serializer(), body)
    assertEquals("7", status.revision)
    assertEquals("ready", status.executionState)
    assertTrue(status.ready)
    assertEquals(2, status.openCount)
    assertEquals(1, status.unacknowledgedCount)
    assertEquals(1, status.activeRunCount)
    assertEquals(listOf("alert-1"), status.recentIncidentIds)
    assertTrue(status.unchanged)
  }

  @Test
  fun credentialBearingRequestsRedactApiKeyFromToString() {
    val credential = FingerprintCredentialDto(kind = "api_key", apiKey = "sk-super-secret")
    val create = FingerprintProfileCreateRequestDto(
      profileId = "p1",
      name = "n",
      baseUrl = "https://gateway.example/v1",
      protocol = "openai_responses",
      requestedModel = "a",
      expectedModel = "b",
      credential = credential
    )
    val patch = FingerprintProfilePatchRequestDto(
      baseRevision = 1,
      replaceCredential = credential
    )

    assertFalse(credential.toString().contains("sk-super-secret"))
    assertFalse(create.toString().contains("sk-super-secret"))
    assertFalse(patch.toString().contains("sk-super-secret"))
    assertTrue(credential.toString().contains("***"))
    assertTrue(create.toString().contains("credential=***"))
    assertTrue(patch.toString().contains("replaceCredential=***"))
  }
}
