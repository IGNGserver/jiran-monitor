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
}
