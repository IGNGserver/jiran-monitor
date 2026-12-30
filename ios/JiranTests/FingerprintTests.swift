import XCTest
@testable import Jiran

final class FingerprintTests: XCTestCase {
    func testChannelComparisonRejectsMismatchedPinsAndPreservesMissingValues() throws {
        let pin = FingerprintID.fresh()
        let row = Value.map(["profileId": .string(FingerprintID.fresh()), "matching": .number(0), "comparable": .number(6)])
        var doc = Value.map(["items": .list([row]), "reference": .map(["id": .string(pin)])])
        XCTAssertEqual(try FingerprintInsight.rows(doc, reference: pin), [row])
        XCTAssertThrowsError(try FingerprintInsight.rows(doc, reference: FingerprintID.fresh()))
        doc["items"] = .list([row, row])
        XCTAssertThrowsError(try FingerprintInsight.rows(doc, reference: pin))
        XCTAssertEqual(FingerprintInsight.difference(.null), "—")
        XCTAssertNotEqual(FingerprintInsight.difference(.number(0)), "—")
        XCTAssertEqual(FingerprintInsight.rate(row, "matching", "runs"), "—")
        XCTAssertTrue(FingerprintInsight.rate(row, "matching", "comparable").contains("0/6"))
        XCTAssertTrue(Hub.fingerprintQueryKeys.contains("referenceId"))
    }

    func testChannelReviewAndBreakdownUseServerEvidenceAndHideMissingValues() {
        let ref = Value.map(["review": .string("drift_candidate")])
        XCTAssertEqual(FingerprintInsight.review(ref), tr("fp.insights.reviewDrift"))
        XCTAssertEqual(FingerprintInsight.review(.null), "")
        XCTAssertEqual(FingerprintInsight.differenceList(.null), "")
        XCTAssertTrue(FingerprintInsight.differenceList(.list([.number(2), .number(6)])).contains("2, 6"))
        let row = Value.map([
            "excluded": .map(["unstable": .number(2), "failed": .number(0)]),
            "patternEvidence": .map(["first": .number(2), "second": .number(3),
                                     "differentTasks": .list([.number(1), .number(2), .number(4), .number(6)])])
        ])
        let reasons = FingerprintInsight.notes(row)
        XCTAssertEqual(reasons.count, 2)
        XCTAssertTrue(reasons[0].contains("1, 2, 4, 6"))
        XCTAssertTrue(reasons[1].contains(tr("fp.insights.unstable")))
        XCTAssertFalse(reasons[1].contains(tr("fp.insights.failed")))
        XCTAssertEqual(FingerprintInsight.notes(.null), [])
    }

    private func profileValue(configRevision: Value = .number(1)) -> Value {
        .map([
            "id": .string("123e4567-e89b-12d3-a456-426614174000"),
            "name": .string("Primary route"),
            "baseUrl": .string("https://gateway.example/v1"),
            "protocol": .string("openai_responses"),
            "requestedModel": .string("chat-default"),
            "expectedModel": .string("atlas-3"),
            "acceptedAliases": .list([.string("atlas-3-2026-10")]),
            "recipe": .map([
                "id": .string("comparison_v1"),
                "preset": .string("reasoning"),
                "outputCap": .number(512)
            ]),
            "allowPrivateNetwork": .flag(false),
            "credentialConfigured": .flag(true),
            "configRevision": configRevision,
            "planVersion": .string("plan-v1"),
            "schedulePlans": .map([
                "360": .string("p360"),
                "720": .string("p720"),
                "1440": .string("p1440"),
                "10080": .string("p10080")
            ]),
            "referenceId": .string(""),
            "schedule": .map([
                "enabled": .flag(false),
                "intervalMinutes": .null,
                "nextSlotAt": .null,
                "dueAt": .null
            ]),
            "manualCheckReady": .flag(true),
            "scheduleBlockedReason": .null,
            "activeRunId": .null
        ])
    }

    func testDestinationPreviewAndValidation() {
        for adapter in FingerprintProtocol.allCases {
            var draft = FingerprintDraft(.null)
            draft.baseUrl = "https://gateway.example/v1/"
            draft.adapter = adapter
            XCTAssertEqual(draft.destination, "https://gateway.example/v1" + adapter.path)
            XCTAssertEqual(FingerprintProtocol.chat.path, "/chat/completions")
            XCTAssertEqual(FingerprintProtocol.responses.path, "/responses")
            XCTAssertEqual(FingerprintProtocol.messages.path, "/messages")
        }
        for bad in [
            "https://user@gateway.example/v1",
            "https://gateway.example/v1?x=1",
            "https://gateway.example/v1#frag",
            "https://gateway.example/v1/../v2",
            "https://gateway.example/v1/chat/completions",
            "https://gateway.example/v1/completions",
            "https://gateway.example/chat",
            "https://gateway.example:65536/v1",
            "https://gateway.example/v1/responses",
            "ftp://gateway.example/v1",
            "https://gateway.example/v1/%2e%2e",
            "gateway.example/v1"
        ] {
            XCTAssertNil(FingerprintBaseURL.resolved(base: bad, path: "/responses"), bad)
        }
        XCTAssertTrue(FingerprintBaseURL.isValid("http://127.0.0.1:8080/v1"))
        XCTAssertTrue(FingerprintBaseURL.needsPrivateOptIn("http://127.0.0.1:8080/v1"))
        XCTAssertTrue(FingerprintBaseURL.needsPrivateOptIn("https://gateway.local/v1"))
        XCTAssertTrue(FingerprintBaseURL.needsPrivateOptIn("https://[::1]/v1"))
        XCTAssertFalse(FingerprintBaseURL.needsPrivateOptIn("https://gateway.example/v1"))
    }

    func testExpectedMirrorsRequestedUntilEdited() {
        var draft = FingerprintDraft(.null)
        draft.setRequested("chat-default")
        XCTAssertEqual(draft.expectedModel, "chat-default")
        XCTAssertFalse(draft.expectedEdited)
        draft.setExpected("atlas-3")
        XCTAssertTrue(draft.expectedEdited)
        draft.setRequested("chat-next")
        XCTAssertEqual(draft.requestedModel, "chat-next")
        XCTAssertEqual(draft.expectedModel, "atlas-3")

        var existing = FingerprintDraft(profileValue())
        existing.setRequested("chat-next")
        XCTAssertEqual(existing.expectedModel, "atlas-3")
    }

    func testAliasesAndModelIdentifiers() {
        var draft = FingerprintDraft(.null)
        draft.aliasesText = " atlas-3-2026-10, atlas-3-2026-10 , atlas-legacy "
        XCTAssertEqual(draft.acceptedAliases, ["atlas-3-2026-10", "atlas-legacy"])
        XCTAssertFalse(draft.aliasesInvalid)
        draft.aliasesText = (1...11).map { "alias-\($0)" }.joined(separator: ",")
        XCTAssertNil(draft.acceptedAliases)
        XCTAssertTrue(draft.issues(secret: "test-key").contains(.aliases))
        draft.aliasesText = "sk-secretlike"
        XCTAssertNil(draft.acceptedAliases)
        draft.aliasesText = "bad alias"
        XCTAssertNil(draft.acceptedAliases)
        XCTAssertTrue(FingerprintIdentifier.isValid("chat-default"))
        XCTAssertTrue(FingerprintIdentifier.isValid("atlas_3:2026-10/v1+beta"))
        XCTAssertFalse(FingerprintIdentifier.isValid("sk-test"))
        XCTAssertFalse(FingerprintIdentifier.isValid(""))
        XCTAssertFalse(FingerprintIdentifier.isValid("-leading"))
        XCTAssertFalse(FingerprintIdentifier.isValid("https://example.org"))
        XCTAssertFalse(FingerprintName.isValid(String(repeating: "🌐", count: 41)))
    }

    func testPresetRulesAndProtocolNormalization() {
        XCTAssertTrue(FingerprintRecipe.presets(for: .chat).contains("legacy"))
        XCTAssertFalse(FingerprintRecipe.presets(for: .responses).contains("legacy"))
        XCTAssertFalse(FingerprintRecipe.presets(for: .messages).contains("legacy"))
        var draft = FingerprintDraft(.null)
        draft.adapter = .chat
        draft.preset = "legacy"
        draft.normalizeForProtocol()
        XCTAssertEqual(draft.preset, "legacy")
        draft.adapter = .responses
        draft.normalizeForProtocol()
        XCTAssertEqual(draft.preset, "standard")
        XCTAssertFalse(draft.issues(secret: "test-key").contains(.preset))
    }

    func testCreatePayloadNeverIncludesEmptyKeyAndIncludesCredentialOnlyOnCreate() {
        var draft = FingerprintDraft(.null)
        XCTAssertTrue(FingerprintID.isValid(draft.id))
        draft.name = "Primary route"
        draft.baseUrl = "https://gateway.example/v1/"
        draft.adapter = .responses
        draft.setRequested("chat-default")
        draft.setExpected("atlas-3")
        draft.aliasesText = "atlas-3-2026-10"
        draft.recipeId = "comparison_v1"
        draft.preset = "reasoning"
        draft.outputCap = 512
        draft.allowPrivateNetwork = true

        let empty = draft.payload(secret: "")
        XCTAssertNil(empty.dict["credential"])
        XCTAssertNil(empty.dict["replaceCredential"])
        XCTAssertNil(empty.dict["baseRevision"])
        XCTAssertEqual(empty["profileId"], .string(draft.id))
        XCTAssertEqual(empty["baseUrl"], .string("https://gateway.example/v1"))
        XCTAssertEqual(empty["acceptedAliases"], .list([.string("atlas-3-2026-10")]))
        XCTAssertEqual(empty["allowPrivateNetwork"], .flag(true))
        XCTAssertEqual(empty["recipe"]["id"], .string("comparison_v1"))
        XCTAssertEqual(empty["recipe"]["outputCap"], .number(512))

        let beforePayload = draft
        let filled = draft.payload(secret: "test-key")
        XCTAssertEqual(draft, beforePayload)
        XCTAssertEqual(filled["credential"], .map(["kind": .string("api_key"), "apiKey": .string("test-key")]))
        XCTAssertNil(filled.dict["replaceCredential"])
        XCTAssertNil(filled.dict["baseRevision"])
        // The draft itself never retains the secret across payload construction.
        let encoded = try! JSONEncoder().encode(filled)
        let json = String(decoding: encoded, as: UTF8.self)
        XCTAssertEqual(json.components(separatedBy: "test-key").count - 1, 1)
        XCTAssertFalse(draft.issues(secret: "test-key").contains(.credentialInvalid))
    }

    func testEditPayloadUsesPATCHRevisionNumberAndReplaceCredentialOnly() {
        var source = profileValue(configRevision: .number(4))
        var draft = FingerprintDraft(source)
        XCTAssertTrue(draft.keyRequired == false)
        XCTAssertTrue(draft.canSave(secret: ""))

        let unchanged = draft.payload(secret: "")
        XCTAssertEqual(unchanged["baseRevision"], .number(4))
        XCTAssertNil(unchanged.dict["profileId"])
        XCTAssertNil(unchanged.dict["credential"])
        XCTAssertNil(unchanged.dict["replaceCredential"])

        let replaced = draft.payload(secret: "test-key")
        XCTAssertEqual(replaced["baseRevision"], .number(4))
        XCTAssertNil(replaced.dict["credential"])
        XCTAssertNil(replaced.dict["profileId"])
        XCTAssertEqual(replaced["replaceCredential"],
                       .map(["kind": .string("api_key"), "apiKey": .string("test-key")]))

        // A string revision from a malformed source is normalized to a JSON number.
        source["configRevision"] = .string("4")
        let stringRevision = FingerprintDraft(source)
        XCTAssertEqual(stringRevision.payload(secret: "")["baseRevision"], .number(4))

        draft.baseUrl = "https://gateway.example/v2"
        XCTAssertTrue(draft.keyRequired)
        XCTAssertTrue(draft.issues(secret: "").contains(.credentialRequired))
        XCTAssertNil(draft.payload(secret: "").dict["replaceCredential"])
        XCTAssertNotNil(draft.payload(secret: "test-key").dict["replaceCredential"])
        XCTAssertFalse(draft.canSave(secret: "has space"))
        XCTAssertTrue(draft.issues(secret: "has space").contains(.credentialInvalid))

        draft = FingerprintDraft(profileValue())
        draft.adapter = .chat
        XCTAssertTrue(draft.keyRequired)
        XCTAssertTrue(draft.issues(secret: "").contains(.credentialRequired))
    }

    func testMissingCredentialRequiresKeyOnCreate() {
        var draft = FingerprintDraft(.null)
        draft.name = "Route"
        draft.baseUrl = "https://gateway.example/v1"
        draft.setRequested("chat-default")
        draft.setExpected("atlas-3")
        let issues = draft.issues(secret: "")
        XCTAssertEqual(issues, [.credentialRequired])
        XCTAssertFalse(draft.canSave(secret: ""))
        XCTAssertTrue(draft.canSave(secret: "test-key"))
        XCTAssertEqual(draft.keyLabelKey, "API key")
    }

    func testDraftValidationAndCredentialFormat() {
        var draft = FingerprintDraft(.null)
        draft.name = "bad<name"
        draft.baseUrl = "not a url"
        draft.requestedModel = ""
        draft.expectedModel = ""
        let issues = draft.issues(secret: "")
        XCTAssertTrue(issues.contains(.name))
        XCTAssertTrue(issues.contains(.base))
        XCTAssertTrue(issues.contains(.requestedModel))
        XCTAssertTrue(issues.contains(.expectedModel))
        XCTAssertTrue(FingerprintCredential.isValid("test-key"))
        XCTAssertFalse(FingerprintCredential.isValid(""))
        XCTAssertFalse(FingerprintCredential.isValid("bad key"))
        XCTAssertFalse(FingerprintCredential.isValid("line\nbreak"))
        XCTAssertFalse(FingerprintCredential.isValid(String(repeating: "a", count: 4097)))
    }

    func testIssueParsingAndRetryAfter() throws {
        let body = Data(#"{"error":"budget_exhausted","code":"budget_exhausted","retryAfterSeconds":120}"#.utf8)
        let issue = try XCTUnwrap(FingerprintIssue.parse(status: 429, data: body, headerRetryAfter: 5))
        XCTAssertEqual(issue.code, .budgetExhausted)
        XCTAssertEqual(issue.status, 429)
        XCTAssertEqual(issue.retryAfterSeconds, 120)
        XCTAssertTrue(issue.localizedDescription.contains("120"))

        let errorOnly = Data(#"{"error":"route_cooldown"}"#.utf8)
        let cooldown = try XCTUnwrap(FingerprintIssue.parse(status: 429, data: errorOnly, headerRetryAfter: 45))
        XCTAssertEqual(cooldown.code, .routeCooldown)
        XCTAssertEqual(cooldown.retryAfterSeconds, 45)

        let already = Data(#"{"error":"already_active","code":"already_active","runId":"123e4567-e89b-12d3-a456-426614174000"}"#.utf8)
        let active = try XCTUnwrap(FingerprintIssue.parse(status: 409, data: already))
        XCTAssertEqual(active.code, .alreadyActive)
        XCTAssertEqual(active.runId, "123e4567-e89b-12d3-a456-426614174000")

        let badRunId = Data(#"{"error":"already_active","runId":"NOT-A-UUID"}"#.utf8)
        XCTAssertNil(FingerprintIssue.parse(status: 409, data: badRunId)?.runId)

        let unknown = Data(#"{"error":"something_else","code":"something_else"}"#.utf8)
        XCTAssertNil(FingerprintIssue.parse(status: 400, data: unknown))
        let oversized = Data((#"{"error":"invalid_fields","pad":""# +
                             String(repeating: "x", count: 2100) + #""}"#).utf8)
        XCTAssertNil(FingerprintIssue.parse(status: 400, data: oversized))
        for code in FingerprintIssue.Code.allCases {
            XCTAssertNotNil(FingerprintIssue(raw: code.rawValue, status: 400))
        }
    }

    func testIssueClassificationAndAuthFailures() {
        XCTAssertFalse(FingerprintFeed.isAmbiguous(FingerprintIssue(code: .invalidPlan, status: 409)))
        XCTAssertFalse(FingerprintFeed.isAmbiguous(Failure.http(429, 60)))
        XCTAssertTrue(FingerprintFeed.isAmbiguous(FingerprintIssue(code: .fingerprintUnavailable, status: 503)))
        XCTAssertTrue(FingerprintFeed.isAmbiguous(FingerprintIssue(code: .storageUnavailable, status: 503)))
        XCTAssertTrue(FingerprintFeed.isAmbiguous(Failure.http(502, 0)))
        XCTAssertTrue(FingerprintFeed.isAmbiguous(Failure.http(504, 0)))
        XCTAssertTrue(FingerprintFeed.isAmbiguous(Failure.invalid))
        XCTAssertTrue(FingerprintFeed.isAmbiguous(URLError(.timedOut)))
        XCTAssertFalse(FingerprintFeed.isAmbiguous(CancellationError()))
        XCTAssertFalse(FingerprintFeed.isAmbiguous(Failure.insecure))

        XCTAssertTrue(FingerprintFeed.isAuthFailure(Failure.http(401, 0)))
        XCTAssertTrue(FingerprintFeed.isAuthFailure(FingerprintIssue(code: .ownerAuthRequired, status: 401)))
        XCTAssertFalse(FingerprintFeed.isAuthFailure(Failure.http(403, 0)))
        XCTAssertFalse(FingerprintFeed.isAuthFailure(FingerprintIssue(code: .secureHubRequired, status: 403)))
    }

    func testSchedulePlanLookupLabelsAndCost() {
        let profile = profileValue()
        XCTAssertEqual(FingerprintSchedule.acceptedPlanVersion(profile, intervalMinutes: 360), "p360")
        XCTAssertEqual(FingerprintSchedule.acceptedPlanVersion(profile, intervalMinutes: 720), "p720")
        XCTAssertEqual(FingerprintSchedule.acceptedPlanVersion(profile, intervalMinutes: 1440), "p1440")
        XCTAssertEqual(FingerprintSchedule.acceptedPlanVersion(profile, intervalMinutes: 10080), "p10080")
        XCTAssertNil(FingerprintSchedule.acceptedPlanVersion(profile, intervalMinutes: 180))
        var noPlans = profile
        noPlans["schedulePlans"] = .map(["360": .string("")])
        XCTAssertNil(FingerprintSchedule.acceptedPlanVersion(noPlans, intervalMinutes: 360))

        XCTAssertEqual(FingerprintSchedule.intervalLabel(360), tr("Every 6 hours"))
        XCTAssertEqual(FingerprintSchedule.intervalLabel(720), tr("Every 12 hours"))
        XCTAssertEqual(FingerprintSchedule.intervalLabel(1440), tr("Every 24 hours"))
        XCTAssertEqual(FingerprintSchedule.intervalLabel(10080), tr("Every 7 days"))
        let labels = [360, 720, 1440, 10080].map(FingerprintSchedule.intervalLabel)
        XCTAssertEqual(Set(labels).count, 4)

        let dailyIdentity = FingerprintSchedule.cost(
            profile: .map(["recipe": .map(["id": .string("identity_v1"), "outputCap": .number(128)])]),
            intervalMinutes: 1440)
        XCTAssertEqual(dailyIdentity, .init(requestsPerRun: 1, outputUnitsPerRun: 128,
                                            requestsPerDay: 1, outputUnitsPerDay: 128))
        let sixHourComparison = FingerprintSchedule.cost(profile: profile, intervalMinutes: 360)
        XCTAssertEqual(sixHourComparison, .init(requestsPerRun: 8, outputUnitsPerRun: 4096,
                                                requestsPerDay: 32, outputUnitsPerDay: 16384))
        let weekly = FingerprintSchedule.cost(profile: profile, intervalMinutes: 10080)
        XCTAssertEqual(weekly.requestsPerDay, 8)
        XCTAssertEqual(weekly.outputUnitsPerDay, 4096)
    }

    func testCapabilityGate() {
        let doc: Value = .map([
            "authenticated": .flag(true),
            "capabilities": .map([
                "hubModelFingerprints": .flag(true),
                "modelFingerprintVersion": .number(1)
            ])
        ])
        XCTAssertTrue(FingerprintFeed.advertised(doc))
        var unauthenticated = doc
        unauthenticated["authenticated"] = .flag(false)
        XCTAssertFalse(FingerprintFeed.advertised(unauthenticated))
        var missingCapability = doc
        missingCapability["capabilities"]["hubModelFingerprints"] = .flag(false)
        XCTAssertFalse(FingerprintFeed.advertised(missingCapability))
        var wrongVersion = doc
        wrongVersion["capabilities"]["modelFingerprintVersion"] = .number(2)
        XCTAssertFalse(FingerprintFeed.advertised(wrongVersion))
        var fractionalVersion = doc
        fractionalVersion["capabilities"]["modelFingerprintVersion"] = .number(1.5)
        XCTAssertFalse(FingerprintFeed.advertised(fractionalVersion))
        var stringVersion = doc
        stringVersion["capabilities"]["modelFingerprintVersion"] = .string("1")
        XCTAssertFalse(FingerprintFeed.advertised(stringVersion))
        XCTAssertFalse(FingerprintFeed.advertised(.null))
    }

    func testPollingCadenceAndBackoff() {
        XCTAssertEqual(FingerprintCadence.statusInterval(visible: true, jitter: 0.1), 15)
        XCTAssertEqual(FingerprintCadence.statusInterval(visible: false, jitter: 0), 60)
        XCTAssertEqual(FingerprintCadence.statusInterval(visible: false, jitter: 0.1), 66, accuracy: 0.001)
        XCTAssertEqual(FingerprintCadence.statusInterval(visible: false, jitter: -0.1), 54, accuracy: 0.001)
        XCTAssertEqual(FingerprintCadence.statusInterval(visible: false, jitter: 5), 66, accuracy: 0.001)
        XCTAssertEqual(FingerprintCadence.statusInterval(visible: false, jitter: -5), 54, accuracy: 0.001)

        XCTAssertEqual(FingerprintCadence.nextBackoff(previous: 0, retryAfter: 0), 15)
        XCTAssertEqual(FingerprintCadence.nextBackoff(previous: 15, retryAfter: 0), 30)
        XCTAssertEqual(FingerprintCadence.nextBackoff(previous: 120, retryAfter: 0), 240)
        XCTAssertEqual(FingerprintCadence.nextBackoff(previous: 240, retryAfter: 0), 300)
        XCTAssertEqual(FingerprintCadence.nextBackoff(previous: 300, retryAfter: 0), 300)
        XCTAssertEqual(FingerprintCadence.nextBackoff(previous: Int.max, retryAfter: 0), 300)
        XCTAssertEqual(FingerprintCadence.nextBackoff(previous: 15, retryAfter: 90), 90)
        XCTAssertEqual(FingerprintCadence.nextBackoff(previous: 0, retryAfter: 1000), 1000)

        XCTAssertEqual(FingerprintCadence.runDetailInterval(elapsed: 0), 2)
        XCTAssertEqual(FingerprintCadence.runDetailInterval(elapsed: 29.9), 2)
        XCTAssertEqual(FingerprintCadence.runDetailInterval(elapsed: 30), 5)
        XCTAssertEqual(FingerprintCadence.runDetailInterval(elapsed: 300), 5)

        XCTAssertFalse(FingerprintCadence.shouldRefreshLists(visible: false, discover: true, unchanged: false,
                                                             force: true, loaded: false))
        XCTAssertTrue(FingerprintCadence.shouldRefreshLists(visible: true, discover: true, unchanged: true,
                                                            force: false, loaded: true))
        XCTAssertFalse(FingerprintCadence.shouldRefreshLists(visible: true, discover: false, unchanged: true,
                                                             force: false, loaded: true))
        XCTAssertTrue(FingerprintCadence.shouldRefreshLists(visible: true, discover: false, unchanged: true,
                                                            force: true, loaded: true))
        XCTAssertTrue(FingerprintCadence.shouldRefreshLists(visible: true, discover: false, unchanged: false,
                                                            force: false, loaded: true))
        XCTAssertTrue(FingerprintCadence.shouldRefreshLists(visible: true, discover: false, unchanged: true,
                                                            force: false, loaded: false))
    }

    func testFeedFilterQueriesAndStateHelpers() {
        var runFilter = FingerprintRunFilter()
        XCTAssertTrue(runFilter.isEmpty)
        XCTAssertTrue(runFilter.query.isEmpty)
        runFilter.profileId = "p"
        runFilter.source = "manual"
        runFilter.state = "completed"
        runFilter.identity = "expected"
        runFilter.behavior = "consistent"
        XCTAssertEqual(runFilter.query, [
            "profileId": "p", "source": "manual", "state": "completed",
            "identity": "expected", "behavior": "consistent"
        ])
        XCTAssertFalse(runFilter.isEmpty)

        var alertFilter = FingerprintAlertFilter()
        XCTAssertEqual(alertFilter.query, ["state": "open"])
        alertFilter.state = "acknowledged"
        alertFilter.severity = "high"
        alertFilter.family = "identity"
        alertFilter.profileId = "p"
        XCTAssertEqual(alertFilter.query, [
            "state": "acknowledged", "severity": "high", "family": "identity", "profileId": "p"
        ])
        alertFilter.state = ""
        XCTAssertNil(alertFilter.query["state"])
    }

    func testPresentationNeverUsesConnectivityAndRendersServerDecisions() {
        XCTAssertEqual(FingerprintPresentation.identityLabel("expected"), tr("Matches expected"))
        XCTAssertEqual(FingerprintPresentation.identityLabel("accepted_alias"), tr("Accepted alias"))
        XCTAssertEqual(FingerprintPresentation.identityLabel("unexpected"), tr("Unexpected reported name"))
        XCTAssertEqual(FingerprintPresentation.identityLabel("mixed"), tr("Mixed reported names"))
        XCTAssertEqual(FingerprintPresentation.identityLabel(""), tr("Unknown"))
        XCTAssertEqual(FingerprintPresentation.behaviorLabel("not_requested"), tr("Not checked"))
        XCTAssertEqual(FingerprintPresentation.behaviorLabel("no_reference"), tr("No reference"))
        XCTAssertEqual(FingerprintPresentation.behaviorLabel(""), tr("Unknown"))
        for value in ["", "expected", "accepted_alias", "unexpected", "mixed", "unknown"] {
            let label = FingerprintPresentation.identityLabel(value)
            XCTAssertNotEqual(label, tr("Online"))
            XCTAssertNotEqual(label, tr("Offline"))
        }
        let pending = Value.map(["state": .string("queued")])
        XCTAssertEqual(FingerprintPresentation.runIdentity(pending), tr("Not checked"))
        XCTAssertEqual(FingerprintPresentation.runBehavior(pending), tr("Not checked"))
        let unknown = Value.map(["state": .string("completed"), "identity": .string("unknown")])
        XCTAssertEqual(FingerprintPresentation.runIdentity(unknown), tr("Unknown"))
        let profile = profileValue()
        XCTAssertEqual(FingerprintPresentation.lastReported(profile), tr("Not checked"))
        var withLast = profile
        withLast["last"] = .map([
            "identity": .string("unexpected"),
            "behavior": .string("not_requested"),
            "observed": .list([.map(["model": .string("atlas-2"), "count": .number(1)])])
        ])
        XCTAssertEqual(FingerprintPresentation.lastReported(withLast), "atlas-2 ×1")
        XCTAssertEqual(FingerprintPresentation.profileIdentity(withLast), tr("Unexpected reported name"))
        XCTAssertEqual(FingerprintPresentation.profileBehavior(withLast), tr("Not checked"))
        XCTAssertEqual(FingerprintPresentation.reported(.list([])), tr("Unknown"))
    }

    func testWorkerBannerAndScheduleSummary() {
        let ready: Value = .map(["ready": .flag(true), "executionState": .string("ready"),
                                 "workerReady": .flag(true), "dispatchEnabled": .flag(true),
                                 "keyringReady": .flag(true)])
        XCTAssertNil(FingerprintPresentation.workerBanner(status: ready, options: .null))
        let prior: Value = .map(["execution": .map(["state": .string("paused"),
                                                     "blockedReason": .string("worker_unavailable")])])
        XCTAssertNil(FingerprintPresentation.workerBanner(status: ready, options: prior))
        var paused = ready
        paused["executionState"] = .string("paused")
        XCTAssertNotNil(FingerprintPresentation.workerBanner(status: paused, options: .null))
        var keyring = ready
        keyring["keyringReady"] = .flag(false)
        XCTAssertEqual(FingerprintPresentation.workerBanner(status: keyring, options: .null),
                       FingerprintPresentation.repairHint("keyring_unavailable"))
        XCTAssertNil(FingerprintPresentation.workerBanner(status: .null, options: .null))

        var profile = profileValue()
        XCTAssertEqual(FingerprintPresentation.scheduleSummary(profile), tr("Off"))
        profile["scheduleBlockedReason"] = .string("missing_credential")
        XCTAssertTrue(FingerprintPresentation.scheduleSummary(profile).contains(tr("Blocked")))
        profile["scheduleBlockedReason"] = .null
        profile["schedule"]["pauseReason"] = .string("provider_auth_failed")
        XCTAssertTrue(FingerprintPresentation.scheduleSummary(profile).contains(tr("Paused")))
        XCTAssertEqual(FingerprintPresentation.repairHint("manual_check_required"),
                       tr("Run a successful manual check with the current settings first."))
    }

    func testPaidActionsRequireTheProfileAndPlanThatWereReviewed() {
        let reviewed = profileValue()
        var current = reviewed
        current["manualCheckReady"] = .flag(false)
        XCTAssertTrue(FingerprintJSON.matchesReviewedProfile(reviewed, current: current))
        XCTAssertFalse(FingerprintJSON.matchesReviewedProfile(reviewed, current: .null))
        XCTAssertFalse(FingerprintJSON.matchesReviewedProfile(reviewed, current: profileValue(configRevision: .number(2))))
        current["planVersion"] = .string("plan-v2")
        XCTAssertFalse(FingerprintJSON.matchesReviewedProfile(reviewed, current: current))
    }

    func testReferenceCandidateAndIncidentCounts() {
        let candidate: Value = .map([
            "state": .string("completed"),
            "source": .string("manual"),
            "recipe": .map(["id": .string("comparison_v1")]),
            "eligible": .flag(true),
            "outcome": .string("ok"),
            "identity": .string("expected")
        ])
        XCTAssertTrue(FingerprintPresentation.isReferenceCandidate(candidate))
        var scheduled = candidate
        scheduled["source"] = .string("scheduled")
        XCTAssertFalse(FingerprintPresentation.isReferenceCandidate(scheduled))
        var identityRecipe = candidate
        identityRecipe["recipe"]["id"] = .string("identity_v1")
        XCTAssertFalse(FingerprintPresentation.isReferenceCandidate(identityRecipe))
        var ineligible = candidate
        ineligible["eligible"] = .flag(false)
        XCTAssertFalse(FingerprintPresentation.isReferenceCandidate(ineligible))
        var fallback = candidate
        fallback["eligible"] = .null
        fallback["identity"] = .string("accepted_alias")
        XCTAssertFalse(FingerprintPresentation.isReferenceCandidate(fallback))
        fallback["eligible"] = .flag(true)
        XCTAssertTrue(FingerprintPresentation.isReferenceCandidate(fallback))
        fallback["outcome"] = .string("failed")
        XCTAssertFalse(FingerprintPresentation.isReferenceCandidate(fallback))

        let profile = profileValue()
        XCTAssertEqual(FingerprintPresentation.openIncidentCount(profile, fallback: [profile.id: 2]), 2)
        var explicit = profile
        explicit["openIncidentCount"] = .number(1)
        XCTAssertEqual(FingerprintPresentation.openIncidentCount(explicit, fallback: [profile.id: 2]), 1)
    }

    func testReferenceSelectionExcludesRunsFromBeforeReferenceRetirement() {
        var current = profileValue()
        current["evidenceRevision"] = .number(3)
        var run = current
        XCTAssertTrue(FingerprintPresentation.matchesReferenceLineage(run, profile: current))
        run["evidenceRevision"] = .number(1)
        XCTAssertFalse(FingerprintPresentation.matchesReferenceLineage(run, profile: current))
        run["evidenceRevision"] = .number(3)
        run["referenceId"] = .string(FingerprintID.fresh())
        XCTAssertFalse(FingerprintPresentation.matchesReferenceLineage(run, profile: current))
    }

    func testUUIDPathMatchesLiteralHubRoutes() throws {
        let hub = try Hub(connection: Connection("https://example.org", token: "", http: false))
        let id = FingerprintID.fresh()
        for resource in ["profiles", "runs", "alerts"] {
            let path = "model-fingerprints/" + resource + "/" + (try FingerprintID.segment(id))
            let url = try XCTUnwrap(hub.request(path).url)
            XCTAssertEqual(url.path(percentEncoded: true), "/api/model-fingerprints/" + resource + "/" + id)
        }
        XCTAssertThrowsError(try FingerprintID.segment(id + "\n"))
        XCTAssertThrowsError(try FingerprintID.segment("bogus"))
    }

    func testIdentifierAndTimeFormatting() {
        XCTAssertTrue(FingerprintID.isValid(FingerprintID.fresh()))
        XCTAssertTrue(FingerprintID.isValid("123e4567-e89b-12d3-a456-426614174000"))
        XCTAssertFalse(FingerprintID.isValid("123E4567-E89B-12D3-A456-426614174000"))
        XCTAssertFalse(FingerprintID.isValid("not-a-uuid"))
        XCTAssertNotNil(FingerprintTime.date("2026-12-22T00:00:00.000Z"))
        XCTAssertNotNil(FingerprintTime.date("2026-12-22T00:00:00Z"))
        XCTAssertNil(FingerprintTime.date(""))
        let issue = FingerprintIssue(code: .routeCooldown, status: 429, retryAfterSeconds: 45)
        XCTAssertEqual(issue.errorDescription, tr("fp.route_cooldown") + " " +
                       String(format: tr("Retry after %lld seconds."), 45))
    }

    func testHubRequestKeepsCredentialsOutOfURLsAndRejectsUnsafeFingerprintInput() async throws {
        let hub = try Hub(connection: Connection("https://example.org", token: "test-session-token", http: false))
        XCTAssertTrue(hub.canManageFingerprints)
        let request = try hub.request("model-fingerprints/runs", query: ["limit": "25"])
        let url = try XCTUnwrap(request.url)
        XCTAssertFalse(url.absoluteString.contains("test-session-token"))
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer test-session-token")
        let localHTTP = try Hub(connection: Connection("http://127.0.0.1:8080", token: "test-session-token", http: true))
        XCTAssertFalse(localHTTP.canManageFingerprints)
        let anonymous = try Hub(connection: Connection("https://example.org", token: "", http: false))
        XCTAssertFalse(anonymous.canManageFingerprints)

        do {
            _ = try await hub.fingerprint("runs", query: ["token": "test-session-token"])
            XCTFail("Disallowed query key accepted")
        } catch Failure.invalid {}
        do {
            _ = try await hub.fingerprint("../profiles")
            XCTFail("Path traversal accepted")
        } catch Failure.invalid {}
        do {
            _ = try await hub.fingerprint("runs", query: ["limit": "test-session-token"])
            XCTFail("Credential in query accepted")
        } catch Failure.invalid {}
    }

    @MainActor
    private func waitForProbe(_ condition: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(5)
        while !condition() {
            guard ContinuousClock.now < deadline else {
                XCTFail("Timed out waiting for the local probe")
                throw CancellationError()
            }
            await Task.yield()
        }
    }

    private static let supported: Value = .map([
        "authenticated": .flag(true),
        "capabilities": .map(["hubModelFingerprints": .flag(true), "modelFingerprintVersion": .number(1)])
    ])

    @MainActor
    func testDiscoveryRequiresHTTPSAndSessionWithoutCallingHub() async throws {
        for hub in [
            try Hub(connection: Connection("http://127.0.0.1", token: UUID().uuidString, http: true)),
            try Hub(connection: Connection("https://example.invalid", token: "", http: false))
        ] {
            let feed = FingerprintFeed { _, _ in
                XCTFail("Ineligible connections must never be probed")
                return .null
            }
            XCTAssertEqual(feed.discovery, .unknown)
            await feed.follow(hub)
            XCTAssertEqual(feed.discovery, .unsupported)
            XCTAssertFalse(feed.supported)
        }
    }

    @MainActor
    func testInitialFailureCanRetryWithoutLosingSupportOnStatusErrors() async throws {
        let hub = try Hub(connection: Connection("https://example.invalid", token: UUID().uuidString, http: false))
        var attempts = 0
        var statuses = 0
        let feed = FingerprintFeed { _, request in
            switch request {
            case .capabilities:
                attempts += 1
                if attempts == 1 { throw URLError(.timedOut) }
                return Self.supported
            case .options: return .map([:])
            case .status:
                statuses += 1
                if statuses > 1 { throw Failure.http(503, 0) }
                return .map(["unacknowledgedCount": .number(3), "ready": .flag(true)])
            }
        }
        let poll = Task { await feed.follow(hub) }
        defer { poll.cancel(); feed.invalidate() }
        try await waitForProbe { feed.discovery == .failed }
        XCTAssertFalse(feed.supported)
        XCTAssertFalse(feed.refreshError.isEmpty)
        await feed.retryDiscovery()
        XCTAssertEqual(feed.discovery, .supported)
        XCTAssertTrue(feed.ready)
        XCTAssertEqual(feed.pending, 3)
        await feed.refresh()
        XCTAssertTrue(feed.stale)
        XCTAssertEqual(feed.discovery, .supported)
        XCTAssertEqual(attempts, 2)
    }

    @MainActor
    func testDelayedCapabilityCannotRestoreAnInvalidatedConnection() async throws {
        let hub = try Hub(connection: Connection("https://example.invalid", token: UUID().uuidString, http: false))
        var response: CheckedContinuation<Value, Never>?
        let feed = FingerprintFeed { _, request in
            guard case .capabilities = request else {
                XCTFail("A superseded probe must not start a status read")
                return .null
            }
            return await withCheckedContinuation { response = $0 }
        }
        let poll = Task { await feed.follow(hub) }
        defer { poll.cancel() }
        try await waitForProbe { response != nil }
        XCTAssertEqual(feed.discovery, .unknown)
        feed.invalidate()
        response?.resume(returning: Self.supported)
        await poll.value
        XCTAssertEqual(feed.discovery, .unsupported)
        XCTAssertFalse(feed.ready)
        XCTAssertEqual(feed.pending, 0)
    }

    @MainActor
    func testFeedSuspendAndInvalidateStateTransitions() {
        let feed = FingerprintFeed()
        feed.visible = true
        XCTAssertFalse(feed.supported)
        XCTAssertFalse(feed.ready)
        XCTAssertEqual(feed.pending, 0)
        feed.suspend()
        XCTAssertTrue(feed.stale)
        XCTAssertFalse(feed.ready)
        feed.invalidate()
        XCTAssertFalse(feed.supported)
        XCTAssertFalse(feed.stale)
        XCTAssertFalse(feed.ready)
        XCTAssertTrue(feed.profiles.isEmpty)
        XCTAssertTrue(feed.runs.isEmpty)
        XCTAssertTrue(feed.alerts.isEmpty)
        XCTAssertNil(feed.runsNextCursor)
        XCTAssertEqual(feed.runsFilter, FingerprintRunFilter())
        XCTAssertEqual(feed.alertsFilter, FingerprintAlertFilter())
    }
}
