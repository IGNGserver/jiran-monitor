import XCTest
@testable import Jiran

final class UsageTests: XCTestCase {
    func testFleetStatusMatchesWidgetAndAndroid() {
        let missing = Value.map(["clientStatus":.map(["codex":.string(" Missing ")])])
        let waiting = Value.map(["clientStatus":.map(["codex":.string("waiting"),"claude":.string("missing")])])
        let active = Value.map(["clientStatus":.map(["codex":.string("waiting"),"claude":.string("active")])])
        var stale = active
        stale["stale"] = .flag(true)
        let fleet = Value.map(["devices":.list([missing,waiting,active,stale,.map([:])])])
        XCTAssertEqual(fleet.devices.map(\.connectionLabel),
                       ["No clients found","Waiting for activity","Online","Offline","Online"])
        XCTAssertEqual(fleet.onlineCount,2)
        XCTAssertEqual(Snapshot(fleet,money:Money(),hide:false).online,2)
    }

    func testCalendarEditorIsNotAPreset() {
        XCTAssertEqual(Scope.presets, [.today, .yesterday, .week, .month, .allTime])
        XCTAssertEqual(Scope.fixed, [.today, .month, .allTime])
    }

    func testMondayWeekBounds() {
        let zone = FleetClock("UTC")
        let c = zone.calendar
        let monday = c.date(from: DateComponents(year: 2026, month: 12, day: 14, hour: 12))!
        let q = zone.bounds(.week, now: monday, start: monday, end: monday)
        XCTAssertEqual(q["startDate"], "2026-12-14")
        XCTAssertEqual(q["endDate"], "2026-12-14")
    }
    func testRangeCannotResolveIntoAnotherTab() {
        let answer = Value.map(["startDate":.string("2026-12-14"),"endDate":.string("2026-12-14")])
        let r = RangeResult(scope:.week, query:["startDate":"2026-12-14","endDate":"2026-12-14"], value:answer)
        XCTAssertEqual(r.resolve(.today, r.query), .null)
        XCTAssertEqual(r.resolve(.week, ["startDate":"2026-12-15","endDate":"2026-12-15"]), .null)
    }
    func testUnknownCountersAreNotZero() {
        let p = Value.map(["totalTokens":.number(Decimal(20)), "modelOutputs":.map(["m":.number(Decimal(3))])])
        XCTAssertEqual(p.mix("m")[0], .null)
    }
}

extension UsageTests {
    @MainActor
    func testAccountSaveRequiresInputOnlyForNewAccountsAndUsesActiveFields() {
        let draft = AccountDraft(existing: nil, supported: ["amp", "codex"])
        XCTAssertFalse(draft.canSave)
        draft.fields = ["apiKey": "  \n", "refreshToken": "other provider"]
        XCTAssertTrue(draft.enteredCredentials.isEmpty)
        XCTAssertFalse(draft.canSave)
        draft.fields["apiKey"] = " example "
        XCTAssertTrue(draft.canSave)
        XCTAssertEqual(draft.enteredCredentials, ["apiKey": " example "])

        draft.provider = "codex"
        XCTAssertFalse(draft.canSave)
        draft.oauth = .map(["sessionId": .string("sample")])
        draft.callback = "  "
        XCTAssertFalse(draft.canSave)
        draft.callback = "https://example.org/callback"
        XCTAssertTrue(draft.canSave)

        let existing = Value.map(["id": .string("sample"), "provider": .string("codex"),
                                  "name": .string("Studio"), "label": .string("Personal")])
        let rename = AccountDraft(existing: existing, supported: ["codex"])
        XCTAssertFalse(rename.canSave)
        rename.name = "Office"
        XCTAssertTrue(rename.canSave)
        XCTAssertEqual(rename.saveBody, ["name": .string("Office")])
        XCTAssertEqual(rename.label, "Personal")
        XCTAssertTrue(rename.enteredCredentials.isEmpty)
        let edit = AccountDraft(existing: existing, supported: ["codex"])
        edit.label = "Work"
        XCTAssertTrue(edit.canSave)
        XCTAssertEqual(edit.saveBody, ["label": .string("Work")])
        XCTAssertEqual(edit.name, "Studio")
        XCTAssertTrue(edit.enteredCredentials.isEmpty)
        edit.fields = ["refreshToken": "demo", "accessToken": " ", "apiKey": "inactive"]
        XCTAssertEqual(edit.enteredCredentials, ["refreshToken": "demo"])
        XCTAssertEqual(edit.saveBody, ["label": .string("Work"), "credential": .map(["refreshToken": .string("demo")])])
    }

    @MainActor
    func testAccountEditPreservesUnchangedFieldsAndAllowsExplicitClearing() {
        let account: Value = .map(["id": .string("sample"), "provider": .string("codex"),
                                   "name": .string("Studio"), "label": .string("Work"), "enabled": .flag(false)])
        let draft = AccountDraft(existing: account, supported: ["codex"])
        draft.fields["accessToken"] = "  "
        XCTAssertNil(draft.saveBody)
        draft.name = "Studio "
        XCTAssertFalse(draft.canSave)
        draft.label = ""
        XCTAssertEqual(draft.saveBody, ["label": .string("")])
        draft.enabled = true
        XCTAssertEqual(draft.saveBody, ["enabled": .flag(true), "label": .string("")])
        draft.label = "Work"
        XCTAssertEqual(draft.saveBody, ["enabled": .flag(true)])
        draft.enabled = false
        XCTAssertNil(draft.saveBody)
        draft.fields["accessToken"] = " demo "
        XCTAssertEqual(draft.saveBody, ["credential": .map(["accessToken": .string(" demo ")])])
    }

    @MainActor
    func testAccountCreationAndAuthorizationKeepTheirOwnRequestFields() {
        let fresh = AccountDraft(existing: nil, supported: ["codex"])
        fresh.name = "New"
        fresh.label = "Work"
        XCTAssertNil(fresh.saveBody)
        fresh.fields["accessToken"] = "example"
        XCTAssertEqual(fresh.saveBody, ["provider": .string("codex"), "name": .string("New"),
                                        "label": .string("Work"), "credential": .map(["accessToken": .string("example")])])
        let existing = AccountDraft(existing: .map(["id": .string("one"), "provider": .string("codex"),
                                                    "name": .string("Saved"), "enabled": .flag(false)]), supported: [])
        for draft in [fresh, existing] {
            draft.oauth = .map(["sessionId": .string("test")])
            draft.callback = "  "
            XCTAssertNil(draft.saveBody)
            draft.callback = " https://example.org/callback "
            var expected: [String: Value] = ["sessionId": .string("test"), "redirectUrl": .string("https://example.org/callback"),
                                              "name": .string(draft.name), "label": .string(draft.label)]
            if draft === existing { expected["accountId"] = .string("one") }
            XCTAssertEqual(draft.saveBody, expected)
        }
    }

    @MainActor
    func testAccountCredentialFieldsAreLocalizedAndRejectBlankInput() {
        let providers = ["claude", "codex", "opencode", "commandcode", "cursor", "ollama",
                         "qoder", "qodercn", "antigravity", "kimi", "grok", "kiro", "copilot",
                         "mimo", "zai", "zaiteam", "volcengine", "thirdparty", "amp"]
        let draft = AccountDraft(existing: nil, supported: providers)
        draft.name = "Studio"
        draft.label = "Work"
        var tested = Set<String>()
        for provider in providers {
            draft.provider = provider
            XCTAssertFalse(draft.canSave, provider)
            for key in draft.formFields {
                XCTAssertFalse(tr(key).isEmpty, key)
                XCTAssertNotEqual(tr(key), key, provider)
                for blank in ["", " \t\n", "\u{3000}"] {
                    draft.fields[key] = blank
                    XCTAssertTrue(draft.enteredCredentials.isEmpty, "\(provider).\(key)")
                    XCTAssertFalse(draft.canSave, "\(provider).\(key)")
                }
                tested.insert(key)
            }
        }
        XCTAssertEqual(tested, ["apiKey", "accessToken", "refreshToken", "cookie", "site", "csrfToken",
                                "endpoint", "webAccessToken", "enterpriseHost", "serviceToken", "userId",
                                "region", "org", "project", "accessKeyId", "secretAccessKey", "adapter", "baseUrl"])
    }

    @MainActor
    func testManagedAccountOmitsOnlyRepeatedPlanSuffixes() {
        let account = Value.map(["limits": .map(["provider": .string("codex"), "plan": .string("plus")])])
        XCTAssertEqual(account.planLabel(beside: "Codex (Plus)"), "")
        XCTAssertEqual(account.planLabel(beside: "Codex（PLUS） "), "")
        XCTAssertEqual(account.planLabel(beside: "Plus"), "")
        XCTAssertEqual(account.planLabel(beside: "Plus Studio"), "plus")
        XCTAssertEqual(account.planLabel(beside: "Codex (Team)"), "plus")
    }

    @MainActor
    func testAccountDraftLoadsOnlyTheEditableIdentityAndKeepsItsProvider() {
        let account: Value = .map([
            "id": .string("sample"), "name": .string("Work"), "label": .string("Studio"),
            "limits": .map(["accountEmail": .string("studio@example.org")]), "credentialConfigured": .flag(false),
            "provider": .string("codex"), "enabled": .flag(false), "credential": .map(["apiKey": .string("ignored")])
        ])
        let editing = AccountDraft(existing: account, supported: ["claude", "claude"])
        XCTAssertEqual(editing.accountID, .string("sample"))
        XCTAssertEqual(editing.providers, ["claude", "codex"])
        XCTAssertEqual(editing.provider, "codex")
        XCTAssertEqual(editing.name, "Work")
        XCTAssertEqual(editing.label, "Studio")
        XCTAssertEqual(editing.email, "studio@example.org")
        XCTAssertTrue(editing.missingCredentials)
        XCTAssertTrue(editing.supportsOAuth)
        XCTAssertFalse(editing.enabled)
        XCTAssertTrue(editing.fields.isEmpty)
        let fresh = AccountDraft(existing: nil, supported: ["claude"])
        XCTAssertNotEqual(fresh.id, editing.id)
        XCTAssertNil(fresh.accountID)
        XCTAssertTrue(fresh.email.isEmpty)
        XCTAssertFalse(fresh.supportsOAuth)
        XCTAssertFalse(fresh.missingCredentials)
        XCTAssertTrue(fresh.name.isEmpty)
        XCTAssertTrue(fresh.label.isEmpty)
        XCTAssertTrue(fresh.enabled)
    }

    @MainActor
    func testAccountEditorRetainsLiveDraftAndClearsOnlyDepartingInput() {
        var editor = AccountEditor()
        let first = AccountDraft(existing: nil, supported: ["codex"])
        let next = AccountDraft(existing: nil, supported: ["amp"])
        editor.draft = first
        first.fields["accessToken"] = "sample"
        first.callback = "https://example.org/callback"
        editor.draft = first
        XCTAssertTrue(first.canSave)
        XCTAssertFalse(first.callback.isEmpty)
        next.fields["apiKey"] = "sample"
        editor.draft = next
        XCTAssertTrue(first.fields.isEmpty)
        XCTAssertTrue(first.callback.isEmpty)
        XCTAssertTrue(next.canSave)
        editor.draft = nil
        XCTAssertTrue(next.fields.isEmpty)
        XCTAssertFalse(next.canSave)
    }

    @MainActor
    func testClearingAccountInputDropsCredentialsAndCallbackButKeepsIdentity() {
        let draft = AccountDraft(existing: nil, supported: ["codex"])
        draft.name = "Studio"
        draft.label = "Personal"
        draft.fields = ["accessToken": "example", "refreshToken": "another"]
        XCTAssertTrue(draft.canSave)
        draft.clearCredentialInput()
        XCTAssertTrue(draft.fields.isEmpty)
        XCTAssertNil(draft.saveBody)
        draft.oauth = .map(["sessionId": .string("sample")])
        draft.callback = "https://example.org/callback"
        XCTAssertTrue(draft.canSave)
        draft.clearCredentialInput()
        XCTAssertTrue(draft.callback.isEmpty)
        XCTAssertNil(draft.saveBody)
        XCTAssertEqual(draft.name, "Studio")
        XCTAssertEqual(draft.label, "Personal")
    }

    @MainActor
    func testAccountDraftClearsProviderSpecificInputOnlyOnProviderChange() {
        let draft = AccountDraft(existing: nil, supported: ["codex", "cursor"])
        draft.name = "Studio"
        draft.label = "Work"
        draft.fields = ["accessToken": "draft"]
        draft.callback = "sample"
        draft.oauth = .map(["sessionId": .string("sample")])
        draft.error = "message"
        draft.provider = "codex"
        XCTAssertEqual(draft.fields["accessToken"], "draft")
        XCTAssertEqual(draft.callback, "sample")
        draft.provider = "cursor"
        XCTAssertEqual(draft.formFields, ["cookie"])
        XCTAssertEqual(draft.name, "Studio")
        XCTAssertEqual(draft.label, "Work")
        XCTAssertTrue(draft.fields.isEmpty)
        XCTAssertTrue(draft.callback.isEmpty)
        XCTAssertEqual(draft.oauth, .null)
        XCTAssertTrue(draft.error.isEmpty)
    }

    func testPriceDraftPreservesOriginalScopeForEdits() {
        let row = Value.map(["model":.string("gpt-5"),"deviceId":.string("dev-a"),
            "client":.string("codex"),"provider":.string("openai")])
        var draft = PriceDraft(row)
        XCTAssertFalse(draft.creating)
        XCTAssertEqual(draft.original?.query ?? [:], ["model":"gpt-5","deviceId":"dev-a","client":"codex","provider":"openai"])
        XCTAssertEqual(draft.original?.trimmed, draft.scope)
        draft.deviceId = "dev-b"
        XCTAssertNotEqual(draft.original?.trimmed, draft.scope)
        XCTAssertEqual(PriceDraft.query(row), draft.original?.query ?? [:])
        draft.model = "  gpt-5  "
        XCTAssertEqual(draft.scope.model, "gpt-5")
    }

    func testPriceRowsDistinguishScopesForTheSameModel() {
        let a = PriceRow(source: .map(["model": .string("demo"), "client": .string("codex")]))
        let b = PriceRow(source: .map(["model": .string("demo"), "provider": .string("codex")]))
        XCTAssertNotEqual(a.id, b.id)
        XCTAssertTrue(a.matches("CODEX"))
        XCTAssertTrue(b.matches("demo"))
        XCTAssertFalse(b.matches("other"))
    }

    func testPricesRequireFourNonnegativeNumbers() throws {
        var draft = PriceDraft(.null)
        draft.values = ["0.125","1","0","3,2"]
        let prices = try draft.payload()
        XCTAssertEqual(prices.dict.count,4)
        XCTAssertEqual(prices["cacheWritePricePerMillion"],.number(3.2))
        draft.values[0] = "-1"
        XCTAssertThrowsError(try draft.payload())
        draft.values[0] = "3abc"
        XCTAssertThrowsError(try draft.payload())
    }
}

extension UsageTests {
    func testWidgetAcceptsOldMissingAndNullAccentValues() throws {
        let stats = Value.map(["periods": .map(["today": .map(["totalTokens": .number(37)])])])
        let snapshot = Snapshot(stats, money: Money(), hide: true, appearance: "dark")
        let data = try JSONEncoder().encode(snapshot)
        var fields = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(fields["accent"] as? String, "system")
        for value: Any? in ["system", "blue", "green", "purple", "teal", "orange", "rose", "unknown", NSNull(), nil] {
            fields["accent"] = value
            let legacy = try JSONSerialization.data(withJSONObject: fields)
            let restored = try JSONDecoder().decode(Snapshot.self, from: legacy)
            XCTAssertEqual(restored.tokens, 37)
            XCTAssertEqual(restored.appearance, "dark")
            XCTAssertEqual(restored.trend.last, .some(37))
        }
    }

    func testSnapshotDoesNotStoreRawUsageOrHiddenCosts() throws {
        let doc = Value.map([
            "periods":.map(["today":.map(["costUsd":.number(1234),"totalTokens":.number(37),
                "sessions":.map(["sensitive-session":.map([:])])])]),
            "limits":.map(["providers":.list([.map(["accountKey":.string("private-key")])])])
        ])
        let snapshot = Snapshot(doc,money:Money(),hide:true)
        XCTAssertNil(snapshot.cost)
        XCTAssertEqual(snapshot.trend[6],37)
        let json = String(decoding:try JSONEncoder().encode(snapshot),as:UTF8.self)
        XCTAssertFalse(json.contains("private-key"))
        XCTAssertFalse(json.contains("sensitive-session"))
    }

    @MainActor
    func testReleaseMatchesTagAndHasDigest() {
        let name = "jiran-ios-v2.0.0.ipa"
        let url = "https://github.com/IGNGserver/jiran-monitor/releases/download/v2.0.0/"+name
        func release(_ link: String, _ hash: String?) -> Updater.Release {
            let asset = Updater.Asset(name:name,size:42,browser_download_url:link,digest:hash)
            return Updater.Release(tag_name:"v2.0.0",version:"2.0.0",prerelease:false,assets:[asset])
        }
        let digest = "sha256:"+String(repeating:"0",count:64)
        XCTAssertNotNil(Updater.asset(release(url,digest)))
        XCTAssertNil(Updater.asset(release(url,nil)))
        XCTAssertNil(Updater.asset(release(url.replacingOccurrences(of:"/v2.",with:"/v1."),digest)))
        XCTAssertEqual(Updater.versionKey("1.2.3-rev.2"),[1,2,3,2])
        XCTAssertNil(Updater.versionKey("../../bad"))
    }
}

extension UsageTests {
    func testConnectionAndPrefix() throws {
        XCTAssertThrowsError(try Connection("http://example.org",token:"",http:true))
        XCTAssertThrowsError(try Connection("http://192.168.1.5",token:"",http:false))
        XCTAssertThrowsError(try Connection("https://user@example.org",token:"",http:false))
        XCTAssertThrowsError(try Hub.segment(".."))
        let hub = try Hub(connection:Connection("https://example.org/a%2Fb",token:"",http:false))
        let request = try hub.request("pricing/"+Hub.segment("model/name"))
        XCTAssertEqual(request.url?.absoluteString,"https://example.org/a%2Fb/api/pricing/model%2Fname")
    }

    func testFleetYesterdayHasCalendarDayBoundsAcrossDST() throws {
        let clock = FleetClock("America/New_York")
        let now = try XCTUnwrap(ISO8601DateFormatter().date(from:"2026-03-09T12:00:00Z"))
        let bounds = clock.bounds(.yesterday,now:now,start:now,end:now)
        XCTAssertEqual(bounds["from"],"2026-03-08T05:00:00Z")
        XCTAssertEqual(bounds["to"],"2026-03-09T04:00:00Z")
    }

    func testModelWithUnclassifiedTokensHasNoInferredInput() {
        let period = Value.map([
            "models":.map(["x":.number(7)]),"modelOutputs":.map(["x":.number(2)]),
            "modelCacheReads":.map(["x":.number(0)]),"modelCacheWrites":.map(["x":.number(0)]),
            "modelUnclassifiedTokens":.map(["x":.number(5)])
        ])
        XCTAssertEqual(period.mix("x").first,Value.null)
    }

    func testQuotaStatusAndWindowLocalizationHelpers() {
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: 80, providerStatus: "unauthorized"),
                       QuotaStatusInfo(label: tr("limit.status.unauthorized"), tone: .critical))
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: 80, providerStatus: "rateLimited"),
                       QuotaStatusInfo(label: tr("limit.status.rateLimited"), tone: .warn))
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: 80, providerStatus: "sourceRateLimited"),
                       QuotaStatusInfo(label: tr("limit.status.rateLimited"), tone: .warn))
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: 80, providerStatus: "unavailable"),
                       QuotaStatusInfo(label: tr("limit.status.error"), tone: .warn))
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: 80, providerStatus: "notConfigured"),
                       QuotaStatusInfo(label: tr("limit.status.notConfigured"), tone: .neutral))
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: 80, providerStatus: "disabled"),
                       QuotaStatusInfo(label: tr("limit.status.disabled"), tone: .neutral))
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: 0, providerStatus: "ok"),
                       QuotaStatusInfo(label: tr("limit.status.exhausted"), tone: .critical))
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: 12, providerStatus: "ok"),
                       QuotaStatusInfo(label: tr("limit.status.critical"), tone: .warn))
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: 35, providerStatus: "ok"),
                       QuotaStatusInfo(label: tr("limit.status.warn"), tone: .warn))
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: 75, providerStatus: "ok"),
                       QuotaStatusInfo(label: tr("limit.status.ok"), tone: .ok))
        XCTAssertEqual(DisplayFormat.limitStatus(remainingPercent: nil, providerStatus: "ok"),
                       QuotaStatusInfo(label: tr("Unknown"), tone: .neutral))

        XCTAssertEqual(DisplayFormat.windowKindLabel("session"), tr("limit.window.session"))
        XCTAssertEqual(DisplayFormat.windowKindLabel("weekly"), tr("limit.window.weekly"))
        XCTAssertEqual(DisplayFormat.windowKindLabel("billing"), tr("limit.window.billing"))
        XCTAssertEqual(DisplayFormat.windowKindLabel("named"), tr("limit.window.named"))
        XCTAssertEqual(DisplayFormat.windowKindLabel("credits"), tr("limit.window.credits"))
        XCTAssertEqual(DisplayFormat.windowKindLabel("5-hour"), tr("limit.window.fiveHour"))

        let agWindows: [Value] = [
            .map(["kind": .string("session"), "label": .string("Gemini 3 Pro 5-hour"), "usedPercent": .number(20)]),
            .map(["kind": .string("weekly"), "label": .string("Gemini 3 Pro weekly"), "usedPercent": .number(40)]),
            .map(["kind": .string("named"), "label": .string("Bonus"), "usedPercent": .number(10)])
        ]
        let grouped = DisplayFormat.groupAntigravityWindows(agWindows)
        XCTAssertEqual(grouped?.groups.count, 1)
        XCTAssertEqual(grouped?.groups.first?.title, "Gemini 3 Pro")
        XCTAssertEqual(grouped?.groups.first?.items.map { $0["label"].text },
                       [tr("limit.window.session"), tr("limit.window.weekly")])
        XCTAssertEqual(grouped?.ungrouped.count, 1)
    }

    func testResetCreditsRelativeTimeAndStatusFormatters() throws {
        let credits = Value.map([
            "availableCount": .number(120), "totalCount": .number(500),
            "available": .number(120), "total": .number(500),
            "remaining": .number(120), "limit": .number(500)
        ])
        let resetText = try XCTUnwrap(DisplayFormat.resetCreditsText(credits))
        XCTAssertFalse(resetText.contains("Credits"))
        XCTAssertEqual(resetText, String(format: tr("limit.resetCredits"), "120 / 500"))

        let now = try XCTUnwrap(DisplayFormat.parseISO("2026-12-27T10:00:00Z"))
        let futureWindow = Value.map([
            "resetDescription": .string("Resets in 2h"),
            "resetsAt": .string("2026-12-27T12:00:00Z")
        ])
        let resetLabel = try XCTUnwrap(DisplayFormat.resetLabel(futureWindow, now: now, timeZone: TimeZone(identifier: "UTC")!))
        XCTAssertFalse(resetLabel.contains("2026-12-27T"))
        XCTAssertFalse(resetLabel.contains("Resets in 2h"))
        XCTAssertNil(DisplayFormat.resetLabel(.map(["resetDescription": .string("Resets in 2h")]), now: now))

        XCTAssertEqual(DisplayFormat.providerName("claude"), "Claude")
        XCTAssertEqual(DisplayFormat.providerName("thirdparty"), tr("Third party"))
        XCTAssertEqual(DisplayFormat.providerName("customprovider"), "Customprovider")

        XCTAssertEqual(DisplayFormat.clientStatusLabel("active"), tr("client.status.active"))
        XCTAssertEqual(DisplayFormat.clientStatusLabel("waiting"), tr("client.status.waiting"))
        XCTAssertEqual(DisplayFormat.clientStatusLabel("missing"), tr("client.status.missing"))
        XCTAssertEqual(DisplayFormat.wslStatusLabel("no-data"), tr("wsl.status.noData"))
        XCTAssertEqual(DisplayFormat.wslStatusLabel("not-running"), tr("wsl.status.notRunning"))
        XCTAssertEqual(DisplayFormat.wslStatusLabel("not-installed"), tr("wsl.status.notInstalled"))
        XCTAssertEqual(DisplayFormat.meterLabel("credits"), tr("Credits"))
        XCTAssertEqual(DisplayFormat.meterLabel("requests"), tr("meter.requests"))
        XCTAssertEqual(DisplayFormat.tokensShort(1_500_000), "1.5M")
    }

    func testSnapshotLocalizesQuotaProviderAndStatus() {
        let stats = Value.map([
            "periods": .map(["today": .map(["totalTokens": .number(100)])]),
            "limits": .map(["providers": .list([
                .map([
                    "provider": .string("claude"),
                    "accountLabel": .string("Work"),
                    "status": .string("unauthorized"),
                    "windows": .list([])
                ])
            ])])
        ])
        let snapshot = Snapshot(stats, money: Money(), hide: false)
        XCTAssertEqual(snapshot.quotas.first?.title, "Claude · Work")
        XCTAssertEqual(snapshot.quotas.first?.status, tr("limit.status.unauthorized"))
    }

    func testZhHansLocalizationContainsCredentialKeysAndSettings() throws {
        let zhBundle = try XCTUnwrap(Bundle.main.path(forResource: "zh-Hans", ofType: "lproj").flatMap(Bundle.init(path:)))
        let requiredKeys = [
            "accessToken", "refreshToken", "apiKey", "cookie", "site", "csrfToken",
            "endpoint", "webAccessToken", "enterpriseHost", "serviceToken", "userId",
            "region", "org", "project", "accessKeyId", "secretAccessKey", "adapter", "baseUrl"
        ]
        for key in requiredKeys {
            let value = zhBundle.localizedString(forKey: key, value: "__MISSING__", table: nil)
            XCTAssertNotEqual(value, "__MISSING__", "Missing zh-Hans key: \(key)")
            XCTAssertFalse(value.isEmpty, "Empty zh-Hans key: \(key)")
        }
        XCTAssertEqual(zhBundle.localizedString(forKey: "Settings", value: "", table: nil), "设置")
        XCTAssertEqual(zhBundle.localizedString(forKey: "limit.status.ok", value: "", table: nil), "充裕")
        XCTAssertEqual(zhBundle.localizedString(forKey: "limit.status.exhausted", value: "", table: nil), "已用尽")
    }
}

final class QuotaReportTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private func stats(_ providers: [Value]) -> Value {
        .map(["fleetTimeZone": .string("UTC"), "limits": .map(["providers": .list(providers)])])
    }
    private func row(_ key: String, source: String = "", name: String = "", provider: String = "codex",
                     used: Decimal = 50, status: String = "ok") -> Value {
        let format = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
        var value = Value.map([
            "provider": .string(provider), "accountKey": .string(key),
            "accountName": .string("Sample"), "status": .string(status),
            "windows": .list([.map(["kind": .string("session"), "usedPercent": .number(used)])])
        ])
        if !source.isEmpty {
            value["reporting"] = .map([
                "sourceId": .string(source), "sourceName": .string(name), "sourceKind": .string("account_pool"),
                "staleAt": .string(format.format(now.addingTimeInterval(900))),
                "expiresAt": .string(format.format(now.addingTimeInterval(86_400)))
            ])
        }
        return value
    }

    func testGroupingUsesStableSourceAndAccountIDs() {
        let managed = row("local")
        let a = row("reported:1", source: "a", name: "Pool A", used: 20)
        let b = row("reported:2", source: "b", name: "Pool B")
        let urgent = row("reported:3", source: "a", name: "Pool A", used: 95)
        let other = row("reported:4", source: "a", name: "Pool A", provider: "claude")
        let rows = stats([b, a, urgent, other, managed]).quotas(at: now)
        let all = QuotaGroups(rows, source: "", provider: "")
        XCTAssertTrue(all.hasReports)
        XCTAssertEqual(all.sections.map(\.id), ["codex", "claude"])
        XCTAssertEqual(all.sections.first?.groups.map(\.id), [QuotaReading.managed, "a", "b"])
        let filtered = QuotaGroups(rows, source: "a", provider: "codex")
        XCTAssertEqual(filtered.sections.count, 1)
        XCTAssertEqual(filtered.sections.first?.groups.first?.rows.map(\.id), ["key:reported:3", "key:reported:1"])
        XCTAssertTrue(QuotaGroups(rows, source: "b", provider: "claude").sections.isEmpty)
        let renamed = row("reported:1", source: "a", name: "New")
        let changed = QuotaGroups(stats([renamed, b]).quotas(at: now), source: "a", provider: "codex")
        XCTAssertEqual(changed.source, "a")
        XCTAssertEqual(changed.sections.first?.groups.first?.source.name, "New")
        XCTAssertEqual(changed.sections.first?.groups.first?.rows.first?.id, "key:reported:1")
        let fallback = QuotaGroups(stats([managed]).quotas(at: now), source: "a", provider: "codex")
        XCTAssertFalse(fallback.hasReports)
        XCTAssertEqual(fallback.source, "")
        XCTAssertEqual(fallback.provider, "")
    }

    func testStaleUnavailableAndExpiredReadings() throws {
        let low = row("reported:1", source: "a", name: "Pool A", used: 100)
        let document = stats([low, row("local")])
        XCTAssertEqual(document.quotas(at: now).first?.status.tone, .critical)
        let stale = document.quotas(at: now.addingTimeInterval(900))
        XCTAssertEqual(stale.first?.id, "key:local")
        XCTAssertEqual(stale.last?.status, QuotaStatusInfo(label: tr("limit.status.stale"), tone: .neutral))
        XCTAssertEqual(document.quotas(at: now.addingTimeInterval(86_400)).map(\.id), ["key:local"])
        var failed = low
        failed["status"] = .string("unavailable")
        let retained = try XCTUnwrap(stats([failed]).quotas(at: now).first)
        XCTAssertEqual(retained.status, QuotaStatusInfo(label: tr("limit.status.error"), tone: .neutral))
        XCTAssertEqual(DisplayFormat.headlineRemaining(retained.value), 0)
        failed["windows"] = .list([])
        XCTAssertNil(DisplayFormat.headlineRemaining(failed))
        let snapshot = Snapshot(stats([failed]), money: Money(), hide: false, now: now)
        XCTAssertEqual(snapshot.quotas.first?.warning(at: now), tr("limit.status.error"))
        XCTAssertNil(snapshot.quotas.first?.usage)
    }

    func testWidgetReevaluatesDeadlinesWithoutHubAccess() throws {
        let low = row("reported:1", source: "a", name: "Pool A", used: 100)
        let snapshot = Snapshot(stats([low]), money: Money(), hide: false, now: now)
        let data = try JSONEncoder().encode(snapshot)
        XCTAssertFalse(String(decoding: data, as: UTF8.self).contains("reported:1"))
        let restored = try JSONDecoder().decode(Snapshot.self, from: data)
        let quota = try XCTUnwrap(restored.visibleQuotas(at: now).first)
        XCTAssertEqual(quota.sourceName, "Pool A")
        XCTAssertNil(quota.warning(at: now))
        let stale = now.addingTimeInterval(900)
        XCTAssertEqual(restored.quotaTransitions(after: now), [stale])
        XCTAssertEqual(quota.warning(at: stale), tr("limit.status.stale"))
        XCTAssertTrue(restored.visibleQuotas(at: now.addingTimeInterval(86_400)).isEmpty)
        let legacy = Data(#"{"title":"Codex","status":"ok","usage":10}"#.utf8)
        XCTAssertNil(try JSONDecoder().decode(Snapshot.Quota.self, from: legacy).warning(at: now))
    }

    func testLargePoolPreservesEqualLabelsAndFiltersBeforeWidgetLimit() {
        let pool = (0..<512).map { index in
            row("reported:\(index)", source: "group-\(index % 4)", name: "Pool")
        }
        let rows = stats(pool).quotas(at: now)
        let grouped = QuotaGroups(rows, source: "", provider: "")
        XCTAssertEqual(Set(rows.map(\.id)).count, 512)
        XCTAssertEqual(grouped.sources.map(\.id), ["group-0", "group-1", "group-2", "group-3"])
        XCTAssertEqual(grouped.sections.first?.groups.map { $0.rows.count }, [128, 128, 128, 128])
        let widget = Snapshot(stats(pool + [row("local")]), money: Money(), hide: false, now: now.addingTimeInterval(86_400))
        XCTAssertEqual(widget.quotas.count, 1)
        XCTAssertNil(widget.quotas.first?.sourceName)
    }

    func testAbsoluteCreditsAndBalanceWithoutSyntheticMeter() {
        var credits = row("reported:1", source: "a", name: "Pool A")
        credits["windows"] = .list([.map(["kind": .string("credits"), "metric": .string("credits"), "remaining": .number(0)])])
        XCTAssertNil(DisplayFormat.headlineRemaining(credits))
        XCTAssertEqual(DisplayFormat.absoluteQuota(credits), "0 " + tr("Credits"))
        let snapshot = Snapshot(stats([credits]), money: Money(), hide: false, now: now)
        XCTAssertEqual(snapshot.quotas.first?.absolute, "0 " + tr("Credits"))
        XCTAssertNil(snapshot.quotas.first?.usage)
        credits["balance"] = .map(["amount": .number(25), "currency": .string("CNY")])
        credits["windows"] = .list([.map(["kind": .string("billing"), "metric": .string("credits"),
                                           "remaining": .number(25), "label": .string("Balance")])])
        XCTAssertTrue(DisplayFormat.creditWindows(credits).isEmpty)
        XCTAssertEqual(DisplayFormat.absoluteQuota(credits), "25 CNY")
    }
}
