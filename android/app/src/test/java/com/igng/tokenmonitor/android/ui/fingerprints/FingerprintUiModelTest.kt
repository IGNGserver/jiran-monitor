package com.igng.tokenmonitor.android.ui.fingerprints

import com.igng.tokenmonitor.android.data.model.FingerprintAlertDto
import com.igng.tokenmonitor.android.data.model.FingerprintOptionsDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfileDto
import com.igng.tokenmonitor.android.data.model.FingerprintRecipeDto
import com.igng.tokenmonitor.android.data.model.FingerprintRunDto
import com.igng.tokenmonitor.android.data.model.FingerprintStatusDto
import com.igng.tokenmonitor.android.data.model.HubAuthorizationDto
import com.igng.tokenmonitor.android.data.model.HubCapabilitiesDto
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FingerprintUiModelTest {
  @Test fun reviewAndTaskLabelsKeepUnknownServerDataOutOfTheReport() {
    assertNull(fingerprintReview(null))
    assertTrue(fingerprintReview("drift_candidate")!!.contains("偏离"))
    assertTrue(fingerprintReview("not_checked")!!.contains("没有"))
    assertNull(fingerprintExclusion("not-from-server"))
    assertEquals("重复题回答不一致", fingerprintExclusion("unstable"))
    assertNull(fingerprintDifferences(null))
    assertEquals("差异题号 · 1, 4, 6", fingerprintDifferences(listOf(1, 4, 6, 7, 8)))
  }

  @Test fun missingChannelEvidenceIsNotZero() {
    assertNull(FingerprintOptionsDto().insightsVersion)
    assertEquals("—", fingerprintRate(0, 0))
    assertEquals("0% · 0/6", fingerprintRate(0, 6))
    assertEquals("—", fingerprintPercent(null))
    assertEquals("+37.5%", fingerprintPercent(0.375, signed = true))
    assertEquals("-25%", fingerprintPercent(-0.25, signed = true))
    assertEquals("0%", fingerprintPercent(0.0, signed = true))
  }

  private val options = FingerprintOptionsDto(
    version = 1,
    protocols = listOf("openai_chat", "openai_responses", "anthropic_messages"),
    protocolPaths = mapOf(
      "openai_chat" to "/chat/completions",
      "openai_responses" to "/responses",
      "anthropic_messages" to "/messages"
    ),
    recipes = listOf("identity_v1", "comparison_v1"),
    recipeRequests = mapOf("identity_v1" to 1, "comparison_v1" to 8),
    presets = listOf("standard", "reasoning", "legacy"),
    defaultOutputCaps = mapOf("standard" to 128, "reasoning" to 512, "legacy" to 128),
    outputCaps = listOf(128, 512, 2048),
    intervalsMinutes = listOf(360, 720, 1440, 10080),
    authKinds = listOf("api_key"),
    destinations = com.igng.tokenmonitor.android.data.model.FingerprintDestinationsDto(
      publicHttpsOnly = true,
      thirdPartyPorts = false,
      allowPrivateNetworkOptIn = true,
      lanAllowlistConfigured = false
    ),
    ready = true
  )

  private fun profile(
    id: String = "11111111-1111-4111-8111-111111111111",
    planVersion: String = "plan-hash",
    referenceId: String? = null
  ) = FingerprintProfileDto(
    id = id,
    name = "Primary route",
    baseUrl = "https://gateway.example/v1",
    protocol = "openai_responses",
    requestedModel = "chat-default",
    expectedModel = "atlas-3",
    acceptedAliases = listOf("atlas-3-2026-10"),
    recipe = FingerprintRecipeDto("comparison_v1", "standard", 128),
    credentialConfigured = true,
    configRevision = 3,
    evidenceRevision = 2,
    bindingRevision = 1,
    planVersion = planVersion,
    schedulePlans = mapOf("360" to "p360", "1440" to "p1440"),
    referenceId = referenceId,
    manualCheckReady = true
  )

  private fun eligibleRun(id: String, target: FingerprintProfileDto = profile()) = FingerprintRunDto(
    id = id,
    profileId = target.id,
    state = "completed",
    source = "manual",
    planned = 8,
    sent = 8,
    valid = 8,
    outcome = "ok",
    eligible = true,
    identity = "accepted_alias",
    behavior = "consistent",
    recipe = FingerprintRecipeDto("comparison_v1", "standard", 128),
    evidenceRevision = target.evidenceRevision,
    bindingRevision = target.bindingRevision,
    planVersion = target.planVersion,
    referenceId = target.referenceId
  )

  @Test
  fun capabilityGatingRequiresAuthenticatedTrueFlagAndVersionOne() {
    val supported = HubAuthorizationDto(
      authenticated = true,
      capabilities = HubCapabilitiesDto(
        hubModelFingerprints = true,
        modelFingerprintVersion = 1
      )
    )
    assertTrue(fingerprintCapabilitySupported(supported))

    assertFalse(fingerprintCapabilitySupported(null))
    assertFalse(
      fingerprintCapabilitySupported(
        supported.copy(authenticated = false)
      )
    )
    assertFalse(
      fingerprintCapabilitySupported(
        HubAuthorizationDto(
          authenticated = true,
          capabilities = HubCapabilitiesDto(hubModelFingerprints = false, modelFingerprintVersion = 1)
        )
      )
    )
    assertFalse(
      fingerprintCapabilitySupported(
        HubAuthorizationDto(
          authenticated = true,
          capabilities = HubCapabilitiesDto(hubModelFingerprints = true, modelFingerprintVersion = 2)
        )
      )
    )
    assertFalse(
      fingerprintCapabilitySupported(
        HubAuthorizationDto(
          authenticated = true,
          capabilities = HubCapabilitiesDto(hubModelFingerprints = true, modelFingerprintVersion = null)
        )
      )
    )
  }

  @Test
  fun requestedModelMirrorsIntoExpectedUntilExpectedIsTouched() {
    var draft = newFingerprintDraft(options)
    assertEquals("openai_responses", draft.protocol)
    assertEquals("identity_v1", draft.recipeId)
    assertEquals("standard", draft.preset)
    assertEquals(128, draft.outputCap)

    draft = draft.withRequestedModel("chat-default")
    assertEquals("chat-default", draft.expectedModel)
    assertFalse(draft.expectedTouched)

    draft = draft.withExpectedModel("atlas-3")
    assertEquals("atlas-3", draft.expectedModel)
    assertTrue(draft.expectedTouched)

    draft = draft.withRequestedModel("chat-v2")
    assertEquals("chat-v2", draft.requestedModel)
    assertEquals("atlas-3", draft.expectedModel)
  }

  @Test
  fun paidActionsWaitForFreshHubStatusEvenWhenOptionsAdvertiseReadiness() {
    val state = FingerprintUiState(supported = true, options = options)
    assertFalse(state.executionReady)
    assertFalse(state.copy(status = FingerprintStatusDto(ready = false)).executionReady)
    val ready = state.copy(status = FingerprintStatusDto(ready = true))
    assertTrue(ready.executionReady)
    assertFalse(ready.afterBackground().executionReady)
    assertFalse(ready.afterBackground().copy(stale = false).executionReady)
    assertFalse(ready.copy(supported = false).executionReady)
  }

  @Test
  fun protocolChangeResetsLegacyPresetOutsideOpenAiChat() {
    val legacy = FingerprintProfileDraft(protocol = "openai_chat", preset = "legacy")
    assertEquals("standard", legacy.withProtocol("openai_responses").preset)
    assertEquals("standard", legacy.withProtocol("anthropic_messages").preset)
    assertEquals("legacy", legacy.withProtocol("openai_chat").preset)
  }

  @Test
  fun aliasesAreTrimmedDistinctAndCappedAtTen() {
    assertEquals(
      listOf("atlas-3-2026-10", "atlas-3-preview"),
      parseFingerprintAliases(" atlas-3-2026-10 , atlas-3-preview\natlas-3-2026-10 ")
    )
    val many = (1..11).joinToString(",") { "alias-$it" }
    assertEquals(11, splitFingerprintAliases(many).size)
    assertEquals(10, parseFingerprintAliases(many).size)
  }

  @Test
  fun validationRequiresKeyProtocolRulesAndReplacementOnDestinationChange() {
    val draft = FingerprintProfileDraft(
      name = "Primary route",
      baseUrl = "https://gateway.example/v1",
      protocol = "openai_responses",
      requestedModel = "chat-default",
      expectedModel = "atlas-3",
      aliasesText = "",
      recipeId = "identity_v1",
      preset = "standard",
      outputCap = 128
    )
    assertTrue(validateFingerprintDraft(draft, options, null, "").orEmpty().contains("API Key"))
    assertNull(validateFingerprintDraft(draft, options, null, "sk-test-key"))

    val http = draft.copy(baseUrl = "http://lan.example:8080/v1")
    assertTrue(validateFingerprintDraft(http, options, null, "sk-test").orEmpty().contains("HTTPS"))
    assertNull(validateFingerprintDraft(http.copy(allowPrivateNetwork = true), options, null, "sk-test"))

    val noPrivate = options.copy(
      destinations = options.destinations.copy(allowPrivateNetworkOptIn = false)
    )
    val allowlisted = options.copy(destinations = options.destinations.copy(lanAllowlistConfigured = true))
    assertNull(validateFingerprintDraft(http, allowlisted, null, "fixture"))
    assertTrue(validateFingerprintDraft(http.copy(baseUrl = "ftp://example.test"), allowlisted, null, "fixture") != null)
    assertTrue(
      validateFingerprintDraft(http.copy(allowPrivateNetwork = true), noPrivate, null, "sk-test")
        .orEmpty()
        .contains("私有网络")
    )

    val legacyOnResponses = draft.copy(preset = "legacy")
    assertTrue(validateFingerprintDraft(legacyOnResponses, options, null, "sk-test").orEmpty().contains("legacy"))

    val existing = profile()
    val changed = fingerprintDraftFromProfile(existing).withBaseUrl("https://other.example/v1")
    assertTrue(fingerprintDestinationChanged(existing, changed))
    assertTrue(
      validateFingerprintDraft(changed, options, existing, null)
        .orEmpty()
        .contains("重新输入 API Key")
    )
    assertNull(validateFingerprintDraft(changed, options, existing, "sk-other"))

    val unchanged = fingerprintDraftFromProfile(existing)
    assertFalse(fingerprintDestinationChanged(existing, unchanged))
    assertNull(validateFingerprintDraft(unchanged, options, existing, null))
    for (suffix in listOf("/chat/completions", "/responses", "/../base", "//v1", "/messages")) {
      assertTrue(validateFingerprintDraft(draft.withBaseUrl(draft.baseUrl + suffix), options, null, "fixture") != null)
    }
    assertTrue(validateFingerprintDraft(unchanged.withExpectedModel("bad model"), options, existing, null) != null)

    val tooManyAliases = draft.copy(aliasesText = (1..11).joinToString(",") { "alias-$it" })
    assertTrue(validateFingerprintDraft(tooManyAliases, options, null, "sk-test").orEmpty().contains("10"))
  }

  @Test
  fun requestBuildersCarryRevisionAliasesAndOnlyReplaceKeyWhenProvided() {
    val draft = FingerprintProfileDraft(
      name = " Primary route ",
      baseUrl = "https://gateway.example/v1/",
      protocol = "openai_responses",
      requestedModel = " chat-default ",
      expectedModel = " atlas-3 ",
      aliasesText = "atlas-3-2026-10, atlas-3-preview",
      recipeId = "comparison_v1",
      preset = "reasoning",
      outputCap = 512,
      allowPrivateNetwork = false
    )
    val create = draft.toCreateRequest("p1", "  sk-test-key  ")
    assertEquals("p1", create.profileId)
    assertEquals("Primary route", create.name)
    assertEquals("https://gateway.example/v1", create.baseUrl)
    assertEquals("chat-default", create.requestedModel)
    assertEquals("atlas-3", create.expectedModel)
    assertEquals(listOf("atlas-3-2026-10", "atlas-3-preview"), create.acceptedAliases)
    assertEquals("comparison_v1", create.recipe?.id)
    assertEquals(512, create.recipe?.outputCap)
    assertEquals("sk-test-key", create.credential.apiKey)

    val patchWithoutKey = draft.toPatchRequest(4L, null)
    assertEquals(4L, patchWithoutKey.baseRevision)
    assertNull(patchWithoutKey.replaceCredential)
    assertTrue(patchWithoutKey.acceptedAliases == listOf("atlas-3-2026-10", "atlas-3-preview"))

    val patchWithKey = draft.toPatchRequest(4L, " sk-replacement ")
    assertEquals("sk-replacement", patchWithKey.replaceCredential?.apiKey)
    assertFalse(patchWithKey.toString().contains("sk-replacement"))
  }

  @Test
  fun planAndScheduleCostHelpersMatchTheContractDefaults() {
    val comparison = FingerprintRecipeDto("comparison_v1", "reasoning", 512)
    val plan = fingerprintPlan(options, comparison)
    assertEquals(8, plan.requests)
    assertEquals(4096, plan.maxOutputUnits)
    assertTrue(plan.mayIncurCharges)
    assertEquals("8 次请求 · 最多 4096 输出单位 · 可能产生费用", plan.summary())

    val identity = FingerprintRecipeDto("identity_v1", "standard", 128)
    assertEquals("1 次请求 · 最多 128 输出单位 · 可能产生费用", fingerprintPlanText(options, identity))

    val sixHour = fingerprintScheduleCost(options, identity, 360)
    assertEquals(1, sixHour.callsPerRun)
    assertEquals(128, sixHour.unitsPerRun)
    assertEquals(4.0, sixHour.runsPerDay, 0.001)
    assertEquals(4.0, sixHour.callsPerDay, 0.001)
    assertEquals(512.0, sixHour.unitsPerDay, 0.001)
    assertTrue(sixHour.summary().contains("每天最坏 4 次请求"))

    val dailyComparison = fingerprintScheduleCost(options, comparison, 1440)
    assertEquals(8.0, dailyComparison.callsPerDay, 0.001)
    assertEquals(4096.0, dailyComparison.unitsPerDay, 0.001)
    // Weekly checks still cost a whole run on the day they execute.
    val weekly = fingerprintScheduleCost(options, comparison, 10080)
    assertEquals(8.0, weekly.callsPerDay, 0.001)
    assertEquals(4096.0, weekly.unitsPerDay, 0.001)

    // The six-hour comparison example from the plan spans 32 calls per day.
    val sixHourComparison = fingerprintScheduleCost(options, comparison, 360)
    assertEquals(32.0, sixHourComparison.callsPerDay, 0.001)
    assertEquals(16384.0, sixHourComparison.unitsPerDay, 0.001)
  }

  @Test
  fun intervalAndNextSlotLabelsShowLocalAndUtc() {
    assertEquals("每 6 小时", fingerprintIntervalLabel(360))
    assertEquals("每 12 小时", fingerprintIntervalLabel(720))
    assertEquals("每天", fingerprintIntervalLabel(1440))
    assertEquals("每 7 天", fingerprintIntervalLabel(10080))
    assertEquals("未设置", fingerprintIntervalLabel(null))
    assertEquals("6 小时", fingerprintIntervalShortLabel(360))

    val next = fingerprintNextSlotText("2026-12-22T09:00:00.000Z")
    assertTrue(next.startsWith("本地 "))
    assertTrue(next.contains("UTC 2026-12-22 09:00"))
    assertTrue(fingerprintNextSlotText(null).contains("Hub"))
    assertEquals("原始值", fingerprintNextSlotText("原始值"))
  }

  @Test
  fun backoffAndPollingDelaysRespectRetryAfterAndJitter() {
    assertEquals(15_000L, fingerprintBackoffMs(1, null))
    assertEquals(30_000L, fingerprintBackoffMs(2, null))
    assertEquals(300_000L, fingerprintBackoffMs(99, null))
    assertEquals(45_000L, fingerprintBackoffMs(1, 45))
    assertEquals(15_000L, fingerprintBackoffMs(1, -1))

    assertEquals(15_000L, fingerprintStatusPollMs(featureVisible = true, jitterSample = 0.5))
    assertEquals(60_000L, fingerprintStatusPollMs(featureVisible = false, jitterSample = 0.5))
    assertEquals(13_500L, fingerprintStatusPollMs(featureVisible = true, jitterSample = 0.0))
    assertEquals(16_500L, fingerprintStatusPollMs(featureVisible = true, jitterSample = 1.0))
  }

  @Test
  fun statusUnchangedPreservesCountsButUpdatesReadiness() {
    val previous = FingerprintStatusDto(
      revision = "7",
      asOf = "2026-12-22T00:00:00.000Z",
      executionState = "ready",
      ready = true,
      workerReady = true,
      dispatchEnabled = true,
      keyringReady = true,
      openCount = 2,
      unacknowledgedCount = 1,
      acknowledgedCount = 1,
      activeRunCount = 1
    )
    val unchanged = previous.copy(
      asOf = "2026-12-22T00:01:00.000Z",
      ready = false,
      workerReady = false,
      openCount = 0,
      unacknowledgedCount = 0,
      acknowledgedCount = 0,
      unchanged = true
    )
    val merged = mergeFingerprintStatus(previous, unchanged)
    assertEquals("7", merged.revision)
    assertEquals(2, merged.openCount)
    assertEquals(1, merged.unacknowledgedCount)
    assertEquals(1, merged.activeRunCount)
    assertFalse(merged.ready)
    assertFalse(merged.workerReady)
    assertTrue(merged.unchanged)
    assertEquals("2026-12-22T00:01:00.000Z", merged.asOf)

    val changed = previous.copy(revision = "8", openCount = 3)
    assertEquals(3, mergeFingerprintStatus(previous, changed).openCount)
    assertEquals("8", mergeFingerprintStatus(previous, changed).revision)
  }

  @Test
  fun labelsCoverAxesStatesReasonsAndSuggestedActions() {
    assertEquals("与预期一致", fingerprintIdentityLabel("expected"))
    assertEquals("已接受别名", fingerprintIdentityLabel("accepted_alias"))
    assertEquals("名称不符", fingerprintIdentityLabel("unexpected"))
    assertEquals("报告名称不一致", fingerprintIdentityLabel("mixed"))
    assertEquals("未知", fingerprintIdentityLabel(null))

    assertEquals("未检查行为", fingerprintBehaviorLabel("not_requested"))
    assertEquals("尚无引用", fingerprintBehaviorLabel("no_reference"))
    assertEquals("行为漂移候选", fingerprintBehaviorLabel("drift_candidate"))
    assertEquals("证据不足", fingerprintBehaviorLabel("inconclusive"))

    assertEquals("排队中", fingerprintRunStateLabel("queued"))
    assertEquals("运行中", fingerprintRunStateLabel("running"))
    assertEquals("已完成", fingerprintRunStateLabel("completed"))
    assertEquals("失败", fingerprintRunStateLabel("failed"))
    assertEquals("输出预算耗尽", fingerprintOutcomeLabel("output_limit"))
    assertEquals("手动", fingerprintSourceLabel("manual"))
    assertEquals("定时", fingerprintSourceLabel("scheduled"))

    assertEquals("OpenAI Responses", fingerprintProtocolLabel("openai_responses"))
    assertEquals("身份检查（1 次请求）", fingerprintRecipeLabel("identity_v1"))
    assertEquals("行为对比（8 次请求）", fingerprintRecipeLabel("comparison_v1"))

    assertTrue(fingerprintScheduleBlockedReasonLabel("missing_credential").contains("API Key"))
    assertTrue(fingerprintScheduleBlockedReasonLabel("manual_check_required").contains("手动检查"))
    assertTrue(fingerprintScheduleBlockedReasonLabel("dispatch_disabled").contains("暂停"))
    assertEquals("无阻塞", fingerprintScheduleBlockedReasonLabel(null))

    assertEquals("审核并更新别名", fingerprintSuggestedActionLabel("review_alias"))
    assertEquals("替换凭据", fingerprintSuggestedActionLabel("replace_credential"))
    assertEquals("稍后重试", fingerprintSuggestedActionLabel("retry_later"))
    assertEquals("无需操作", fingerprintSuggestedActionLabel("none"))

    assertEquals("待关注", fingerprintAlertStateLabel("open"))
    assertEquals("已确认", fingerprintAlertStateLabel("acknowledged"))
    assertEquals("已解决", fingerprintAlertStateLabel("resolved"))
  }

  @Test
  fun alertSummaryTextReadsSafeCountsAndReasonCodes() {
    val summary = Json.parseToJsonElement(
      """{"reasonCodes":["reported_label_outside_expected_set"],"planned":1,"valid":1}"""
    ) as JsonObject
    val alert = FingerprintAlertDto(
      id = "alert-1",
      profileId = "p1",
      family = "identity",
      cause = "unexpected_identity",
      state = "open",
      severity = "warning",
      summary = summary
    )
    val text = fingerprintAlertSummaryText(alert)
    assertTrue(text.contains("有效 1/1"))
    assertTrue(text.contains("reported_label_outside_expected_set"))
    assertEquals("", fingerprintAlertSummaryText(alert.copy(summary = null)))
  }

  @Test
  fun referenceEligibilityRequiresTwoDistinctCompletedManualComparisonRuns() {
    val target = profile()
    val first = eligibleRun("run-a", target)
    val second = eligibleRun("run-b", target)
    val scheduled = eligibleRun("run-c", target).copy(source = "scheduled")
    val failed = eligibleRun("run-d", target).copy(state = "failed")
    val unexpected = eligibleRun("run-e", target).copy(identity = "unexpected")
    val wrongProfile = eligibleRun("run-f", target).copy(profileId = "other")
    val identityOnly = eligibleRun("run-g", target).copy(
      recipe = FingerprintRecipeDto("identity_v1", "standard", 128)
    )

    val candidates = fingerprintEligibleReferenceRuns(
      listOf(first, second, scheduled, failed, unexpected, wrongProfile, identityOnly,
        first.copy(id = "not-eligible", eligible = false),
        first.copy(id = "expired-revision", evidenceRevision = 1),
        first.copy(id = "missing-plan", planVersion = "")),
      target
    )
    assertEquals(listOf("run-a", "run-b"), candidates.map { it.id })
    assertTrue(fingerprintReferenceSelectionReady(listOf("run-a", "run-b"), candidates))
    assertFalse(fingerprintReferenceSelectionReady(listOf("run-a", "run-a"), candidates))
    assertFalse(fingerprintReferenceSelectionReady(listOf("run-a"), candidates))
    assertFalse(fingerprintReferenceSelectionReady(listOf("run-a", "run-c"), candidates))

    // A profile with a pinned reference only accepts runs from that same lineage.
    val pinned = target.copy(referenceId = "ref-1")
    val otherLineage = eligibleRun("run-h", target)
    val sameLineage = eligibleRun("run-i", target).copy(referenceId = "ref-1")
    assertEquals(
      listOf("run-i"),
      fingerprintEligibleReferenceRuns(listOf(otherLineage, sameLineage), pinned).map { it.id }
    )
  }

  @Test
  fun backgroundClearsLoadingFlagsWithoutDroppingDraftOrInFlightWrites() {
    val current = FingerprintUiState(
      profilesLoading = true, runsLoading = true, alertsLoading = true,
      runDetailLoading = true, selectedRunId = "r", inputClearEpoch = 5,
      busy = true, editor = FingerprintEditorState(pendingProfileId = "p")
    )
    val resumed = current.afterBackground()
    assertFalse(resumed.profilesLoading || resumed.runsLoading || resumed.alertsLoading || resumed.runDetailLoading)
    assertEquals(6, resumed.inputClearEpoch)
    assertTrue(resumed.busy)
    assertEquals("r", resumed.selectedRunId)
    assertEquals(current.editor, resumed.editor)
  }

  @Test
  fun requestGuardRejectsStaleGenerationsSupersededSequencesAndResetTickets() {
    val guard = FingerprintRequestGuard()
    val first = guard.begin("status", generation = 1L)
    assertTrue(guard.accepts(first, generation = 1L))
    assertFalse(guard.accepts(first, generation = 2L))

    val second = guard.begin("status", generation = 1L)
    assertFalse(guard.accepts(first, generation = 1L))
    assertTrue(guard.accepts(second, generation = 1L))

    val separateResource = guard.begin("profiles", generation = 1L)
    assertTrue(guard.accepts(second, generation = 1L))
    assertTrue(guard.accepts(separateResource, generation = 1L))

    guard.reset()
    assertFalse(guard.accepts(second, generation = 1L))
    assertFalse(guard.accepts(separateResource, generation = 1L))

    val afterReset = guard.begin("runs", generation = 2L)
    assertTrue(guard.accepts(afterReset, generation = 2L))
    guard.invalidate("runs")
    assertFalse(guard.accepts(afterReset, generation = 2L))
  }

  @Test
  fun stateAndDraftTypesHaveNoSecretFields() {
    val stateFields = FingerprintUiState::class.java.declaredFields.map { it.name }.toSet()
    assertFalse(stateFields.any { it.lowercase().contains("apikey") || it.lowercase().contains("credential") })
    val secretFields = stateFields.filter { it.lowercase().contains("secret") }.toSet()
    assertEquals(emptySet<String>(), secretFields)

    val draftFields = FingerprintProfileDraft::class.java.declaredFields.map { it.name }
    assertFalse(
      draftFields.any {
        val name = it.lowercase()
        name.contains("apikey") || name.contains("secret") || name.contains("credential")
      }
    )
    val editorFields = FingerprintEditorState::class.java.declaredFields.map { it.name }
    assertFalse(
      editorFields.any {
        val name = it.lowercase()
        name.contains("apikey") || name.contains("secret") || name.contains("credential")
      }
    )
    val state = FingerprintUiState(
      editor = FingerprintEditorState(
        pendingProfileId = "p1",
        draft = FingerprintProfileDraft(name = "Primary route")
      )
    )
    assertFalse(state.toString().contains("sk-"))
  }

  @Test
  fun draftFromProfilePreservesExpectedAndAliases() {
    val existing = profile()
    val draft = fingerprintDraftFromProfile(existing)
    assertEquals("Primary route", draft.name)
    assertEquals("https://gateway.example/v1", draft.baseUrl)
    assertEquals("chat-default", draft.requestedModel)
    assertEquals("atlas-3", draft.expectedModel)
    assertTrue(draft.expectedTouched)
    assertEquals("atlas-3-2026-10", draft.aliasesText)
    assertEquals("comparison_v1", draft.recipeId)
    assertEquals(128, draft.outputCap)
    assertEquals("https://gateway.example/v1/responses", fingerprintResolvedUrl(draft.baseUrl, draft.protocol, options))
    assertEquals("gateway.example", fingerprintHost(draft.baseUrl))
  }

  @Test
  fun profileUpsertAndAlertUpsertReplaceById() {
    val first = profile()
    val second = profile(id = "22222222-2222-4222-8222-222222222222")
    val updated = upsertFingerprintProfile(listOf(first), second.copy(name = "Updated"))
    assertEquals(2, updated.size)
    val replaced = upsertFingerprintProfile(updated, first.copy(name = "Renamed"))
    assertEquals(2, replaced.size)
    assertEquals("Renamed", replaced.first { it.id == first.id }.name)

    val alert = FingerprintAlertDto(id = "a1", state = "open", revision = 1)
    val alerts = upsertFingerprintAlert(listOf(alert), alert.copy(state = "acknowledged", revision = 2))
    assertEquals("acknowledged", alerts.single().state)
    assertEquals(2L, alerts.single().revision)
  }

  @Test
  fun profilePaginationStopsOnBlankEmptyOrRepeatedCursor() {
    val item = profile()
    assertEquals("cursor-1", nextFingerprintProfileCursor(listOf(item), "cursor-1", null))
    assertEquals("cursor-2", nextFingerprintProfileCursor(listOf(item), "cursor-2", "cursor-1"))
    assertNull(nextFingerprintProfileCursor(listOf(item), null, null))
    assertNull(nextFingerprintProfileCursor(listOf(item), "  ", null))
    assertNull(nextFingerprintProfileCursor(emptyList(), "cursor-1", null))
    assertNull(nextFingerprintProfileCursor(listOf(item), "cursor-1", "cursor-1"))
  }
}
