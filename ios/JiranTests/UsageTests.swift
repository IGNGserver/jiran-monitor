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
        let name = "Jiran-iOS-2.0.0.ipa"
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
}
