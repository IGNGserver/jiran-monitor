import XCTest
@testable import Jiran

final class WidgetPresentationTests: XCTestCase {
    private var stats: Value {
        .map([
            "fleetTimeZone": .string("Asia/Shanghai"),
            "periods": .map(["today": .map(["totalTokens": .number(90), "costUsd": .number(12)])])
        ])
    }

    func testExpiresAtFleetMidnightEvenDuringLongRefreshIntervals() throws {
        let received = try XCTUnwrap(DisplayTime.parse("2026-04-01T15:57:00Z"))
        let midnight = try XCTUnwrap(DisplayTime.parse("2026-04-01T16:00:00Z"))
        let snapshot = Snapshot(stats, money: Money(), hide: false, now: received, minutes: 180)
        XCTAssertEqual(snapshot.expiry, midnight)
        XCTAssertFalse(snapshot.stale(midnight.addingTimeInterval(-1)))
        XCTAssertTrue(snapshot.stale(midnight))
    }

    func testAgeBoundaryAndHiddenCostStayDistinctFromMissingCost() {
        let received = Date(timeIntervalSince1970: 0)
        let hidden = Snapshot(stats, money: Money(), hide: true, now: received, minutes: 30)
        var incomplete = stats
        incomplete["periods"]["today"]["costUsd"] = .null
        let missing = Snapshot(incomplete, money: Money(), hide: false, now: received, minutes: 30)
        XCTAssertEqual(hidden.expiry, received.addingTimeInterval(3600))
        XCTAssertFalse(hidden.stale(received.addingTimeInterval(3599)))
        XCTAssertTrue(hidden.stale(received.addingTimeInterval(3600)))
        XCTAssertNil(hidden.cost)
        XCTAssertNil(missing.cost)
        XCTAssertEqual(hidden.costHidden, true)
        XCTAssertEqual(missing.costHidden, false)
    }

    func testWidgetQuotaUsesServiceNameAndOnlyPublicAliases() {
        var source = stats
        let labels = ["Studio", "private-id", "private-key", "person@example.org"]
        source["limits"]["providers"] = .list(labels.map { label in
            .map(["provider": .string("codex"), "accountLabel": .string(label),
                  "accountId": .string("private-id"), "accountKey": .string("private-key")])
        })
        let snapshot = Snapshot(source, money: Money(), hide: true, serviceName: { _ in "Codex" })
        XCTAssertEqual(snapshot.quotas.map(\.title), ["Codex Studio", "Codex", "Codex", "Codex"])
    }

    @MainActor func testPreviewUsesReceivedTimeEvenAfterChangingPreferences() throws {
        let app = Workspace()
        XCTAssertNil(app.widgetSnapshot())
        app.stats = stats
        XCTAssertNil(app.widgetSnapshot())
        let received = Date(timeIntervalSince1970: 0)
        app.updated = received
        app.now = received.addingTimeInterval(86400)
        let snapshot = try XCTUnwrap(app.widgetSnapshot())
        XCTAssertEqual(snapshot.tokens, 90)
        XCTAssertEqual(snapshot.timestamp, received)
        XCTAssertTrue(snapshot.stale(app.now))
        XCTAssertEqual(Set(CardKind.allCases.map(\.rawValue)), ["today", "quota", "trend", "dashboard", "models"])
        XCTAssertTrue(CardKind.allCases.allSatisfy { !$0.families.isEmpty })
    }

    @MainActor func testWidgetSettingsDeepLinkKeepsOtherStacks() throws {
        let url = try XCTUnwrap(URL(string: "jiran://widgets"))
        var navigation = NavigationState()
        navigation[.overview].append(Page.settings)
        navigation.open(url)
        navigation.open(url)
        XCTAssertEqual(navigation.page, .more)
        XCTAssertEqual(navigation[.more].count, 1)
        navigation.open(url, grouped: true)
        XCTAssertEqual(navigation.page, .widgets)
        XCTAssertEqual(navigation[.overview].count, 1)
    }
}
