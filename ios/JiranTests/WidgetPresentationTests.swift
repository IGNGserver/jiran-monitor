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

    func testCompactWidgetCostUsesConvertedValueWithoutExposingHiddenMoney() throws {
        var source = stats
        let yuan = Money(code: "CNY", rate: 7)
        source["periods"]["today"]["costUsd"] = .number(1800)
        let visible = Snapshot(source, money: yuan, hide: false)
        let abbreviated = try XCTUnwrap(visible.compactCost)
        XCTAssertTrue(abbreviated.hasPrefix("≈"))
        if #available(iOS 18, *) {
            let expected = Decimal(12_600).formatted(.currency(code: "CNY")
                .notation(.compactName).precision(.significantDigits(3)))
            XCTAssertEqual(abbreviated, "≈" + expected)
        }
        XCTAssertEqual(visible.cost, 1800)
        XCTAssertNil(Snapshot(source, money: yuan, hide: true).compactCost)
        XCTAssertNil(Snapshot(source, money: Money(code: "CNY"), hide: false).compactCost)
        source["periods"]["today"]["costUsd"] = .number(0.00001)
        XCTAssertNil(Snapshot(source, money: yuan, hide: false).compactCost)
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
        XCTAssertEqual(snapshot.quotas.map(\.duplicateNumber), [nil, 1, 2, 3])
    }

    @MainActor
    func testSamePlanNumbersMatchTheAppAcrossReordersFiltersAndWidgetLimit() throws {
        func row(_ index: Int, _ used: Int, label: String = "Plus") -> Value {
            .map(["provider": .string("codex"), "accountId": .string("private-id-\(index)"),
                  "accountKey": .string("private-key-\(index)"), "accountName": .string("private-name-\(index)"),
                  "accountEmail": .string("private-\(index)@example.org"), "accountLabel": .string(label),
                  "windows": .list([.map(["usedPercent": .number(Decimal(used))])])])
        }
        var source = stats
        source["limits"]["providers"] = .list([row(4, 60), row(1, 10), row(3, 70), row(5, 94, label: " plus "), row(2, 20)])
        let snapshot = Snapshot(source, money: Money(), hide: true, serviceName: { Tool.name($0) })
        XCTAssertEqual(snapshot.quotas.map(\.duplicateNumber), [5, 3, 4, 2])
        XCTAssertEqual(snapshot.quotas.map(\.usage), [94, 70, 60, 20])
        XCTAssertEqual(Set(snapshot.quotas.map(\.displayTitle)).count, 4)
        XCTAssertEqual(source.quotaAccounts.filter { QuotaScope.low.includes($0.provider) }.map(\.duplicateNumber), [5])
        XCTAssertEqual(source.quotaAccounts.filter { $0.provider.matchesQuota("private-name-1") }.map(\.duplicateNumber), [1])
        let data = try JSONEncoder().encode(snapshot)
        XCTAssertFalse(String(decoding: data, as: UTF8.self).contains("private-"))
        XCTAssertEqual(try JSONDecoder().decode(Snapshot.self, from: data).quotas.map(\.displayTitle),
                       snapshot.quotas.map(\.displayTitle))
        source["limits"]["providers"] = .list([row(2, 99), row(5, 50), row(4, 5), row(3, 2), row(1, 90)])
        let reordered = Snapshot(source, money: Money(), hide: false, serviceName: { Tool.name($0) })
        XCTAssertEqual(reordered.quotas.map(\.duplicateNumber), [2, 1, 5, 4])
        XCTAssertEqual(reordered.quotas.map(\.duplicateNumber), Array(source.quotaAccounts.prefix(4)).map(\.duplicateNumber))
    }

    func testLegacyWidgetQuotaAndDistinctAliasesNeedNoNumber() throws {
        let data = Data(#"{"title":"Codex Work","usage":42,"status":"ok"}"#.utf8)
        let legacy = try JSONDecoder().decode(Snapshot.Quota.self, from: data)
        XCTAssertNil(legacy.duplicateNumber)
        XCTAssertEqual(legacy.displayTitle, "Codex Work")
        XCTAssertEqual(legacy.reading, remainingReading(42))
        let rows = QuotaAccount.rows([
            .map(["provider": .string("codex"), "accountLabel": .string("Studio")]),
            .map(["provider": .string("codex"), "accountLabel": .string("Home")]),
            .map(["provider": .string("amp"), "accountLabel": .string("Studio")])
        ])
        XCTAssertTrue(rows.allSatisfy { $0.duplicateNumber == nil })
    }

    func testWidgetKeepsTheLastReadingAndAnnouncesAnExpiredReport() throws {
        var source = stats
        source["limits"]["providers"] = .list([
            .map(["provider": .string("codex"), "accountName": .string("private-login"),
                  "accountLabel": .string(" Private-Login "), "status": .string("unavailable"),
                  "stale": .flag(true), "windows": .list([.map(["usedPercent": .number(61)])])]),
            .map(["provider": .string("amp"), "status": .string("unauthorized")]),
            .map(["provider": .string("kimi")])
        ])
        let snapshot = Snapshot(source, money: Money(), hide: true)
        let data = try JSONEncoder().encode(snapshot)
        XCTAssertFalse(String(decoding: data, as: UTF8.self).lowercased().contains("private-login"))
        let rows = try JSONDecoder().decode(Snapshot.self, from: data).quotas
        let quota = try XCTUnwrap(rows.first { $0.title == DisplayFormat.providerName("codex") })
        XCTAssertTrue(quota.reportStatus.needsAttention)
        XCTAssertTrue(quota.reading.contains(tr("Quota unavailable")))
        XCTAssertTrue(quota.reading.contains(tr("Quota stale")))
        XCTAssertTrue(quota.reading.contains(remainingReading(61)))
        XCTAssertEqual(rows.first { $0.title == DisplayFormat.providerName("amp") }?.reading, tr("Quota unauthorized"))
        XCTAssertEqual(rows.first { $0.title == DisplayFormat.providerName("kimi") }?.reading, tr("No data"))
    }

    func testWidgetDetailUsesOnlyTheSelectedWindowAndOmitsPastResetDates() throws {
        let reset = try XCTUnwrap(DisplayTime.parse("2026-11-19T10:00:00Z"))
        let now = reset.addingTimeInterval(-60)
        var source = stats
        let windows: [Value] = [
            .map(["kind": .string("session"), "usedPercent": .number(44),
                  "resetsAt": .string("2026-11-20T10:00:00Z")]),
            .map(["kind": .string("weekly"), "usedPercent": .number(85),
                  "label": .string("private pool"), "resetDescription": .string("private note"),
                  "resetsAt": .string("2026-11-19T10:00:00Z")])
        ]
        source["limits"]["providers"] = .list([.map(["provider": .string("codex"), "windows": .list(windows)])])
        let snapshot = Snapshot(source, money: Money(), hide: true, now: now)
        let row = try XCTUnwrap(snapshot.quotas.first)
        XCTAssertEqual(row.usage, 85)
        XCTAssertEqual(row.resetsAt, reset)
        XCTAssertTrue(row.detail(at: now).contains(tr("window.weekly")))
        XCTAssertTrue(row.detail(at: now).contains(tr("Resets")))
        XCTAssertEqual(row.detail(at: reset), tr("window.weekly"))
        let data = try JSONEncoder().encode(snapshot)
        XCTAssertFalse(String(decoding: data, as: UTF8.self).contains("private"))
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
