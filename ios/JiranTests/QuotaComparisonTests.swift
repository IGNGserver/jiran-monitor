import SwiftUI
import XCTest
@testable import Jiran

final class QuotaComparisonTests: XCTestCase {
    private func reading(_ name: String, _ kind: String, _ used: Decimal) -> Value {
        .map(["label": .string(name), "kind": .string(kind), "usedPercent": .number(used)])
    }

    func testComparisonKeepsColumnsWhenSeverityChanges() {
        for (short, week) in [(8, 95), (94, 33)] {
            let session = reading("", "session", Decimal(short))
            let weekly = reading("", "weekly", Decimal(week))
            let provider = Value.map(["windows": .list([weekly, session])])
            let rows = QuotaComparison.rows(provider.reportedQuotaWindows)
            XCTAssertEqual(rows.count, 1)
            XCTAssertEqual(rows.first?.first, session)
            XCTAssertEqual(rows.first?.weekly, weekly)
            XCTAssertEqual(provider.quotaWindows.first, short > week ? session : weekly)
        }
    }

    func testInterleavedAndLegacyPoolsRetainEveryWindow() {
        let a = reading("Pool A", "session", 67)
        let b = reading("Pool B 5-hour", "session", 0)
        let aWeek = reading("Pool A", "weekly", 39)
        let bWeek = reading("Pool B weekly", "weekly", 75)
        let duplicate = reading("Pool B weekly", "weekly", 78)
        let other = reading("Code review", "named", 99)
        let credit = Value.map(["metric": .string("credits"), "remaining": .number(0)])
        let rows = QuotaComparison.rows([aWeek, b, other, credit, bWeek, a, duplicate])
        XCTAssertEqual(rows.map(\.pool), ["Pool A", "Pool B", "", "", ""])
        XCTAssertEqual(rows.map(\.first), [a, b, other, credit, duplicate])
        XCTAssertEqual(rows.compactMap(\.weekly), [aWeek, bWeek])
    }

    func testNeverPairsUnrelatedWindows() {
        let a = reading("Pool A 5h", "", 42)
        let b = reading("Pool B weekly", "", 21)
        let named = reading("Pool A weekly", "named", 13)
        let inconsistent = reading("Pool A weekly", "session", 1)
        let rows = QuotaComparison.rows([b, named, a, inconsistent])
        XCTAssertEqual(rows.map(\.first), [b, named, a, inconsistent])
        XCTAssertTrue(rows.allSatisfy { $0.weekly == nil })
        let old = reading("Pool A weekly", "", 57)
        XCTAssertEqual(QuotaComparison.rows([old, a]).first?.weekly, old)
    }

    func testNamedPairsKeepTheirDurationAndTrimLegacySuffixes() throws {
        let week = reading("Pool A WEEKLY  ", "", 57)
        for session in [reading("Pool A 5h  ", "", 40), reading("Pool A", " 5-hour ", 20)] {
            let row = try XCTUnwrap(QuotaComparison.rows([week, session]).first)
            XCTAssertEqual(row.pool, "Pool A")
            XCTAssertEqual(row.firstTitle, tr("window.5-hour"))
            XCTAssertEqual(row.weekly, week)
            XCTAssertEqual(QuotaComparison.rows([session]).first?.firstTitle, session.quotaWindowName)
        }
    }

    func testRoundingPreservesQuotaBoundaries() {
        let window = Value.map(["remainingPercent": .number(58.0)])
        let value = window.percent ?? 0
        XCTAssertEqual(quotaReading(value.nextDown), tr("Used") + " " + 0.42.formatted(.percent))
        XCTAssertEqual(remainingReading(value), tr("Remaining") + " " + 0.58.formatted(.percent))
        XCTAssertFalse(quotaReading(99.99).contains("100"))
        XCTAssertFalse(remainingReading(0.01).contains("100"))
        XCTAssertTrue(quotaReading(0.01).contains("<"))
        XCTAssertTrue(remainingReading(99.99).contains("<"))
        XCTAssertTrue(quotaReading(100).contains(tr("Exhausted")))
        XCTAssertTrue(quotaReading(125).contains("125"))
    }

    func testAccountIdentitiesSurviveAReorderAndDisambiguateCopies() {
        let a = Value.map(["provider": .string("codex"), "accountKey": .string("first")])
        let b = Value.map(["provider": .string("codex"), "accountKey": .string("second")])
        let c = Value.map(["provider": .string("claude"), "accountKey": .string("second")])
        let rows = QuotaAccount.rows([a, b, b, c, .null, .null])
        XCTAssertEqual(Set(rows.map(\.id)).count, 6)
        XCTAssertEqual(rows.first?.id, QuotaAccount.rows([b, a]).last?.id)
        XCTAssertEqual(rows.last?.number, 6)
        XCTAssertNil(QuotaAccount.rows([a]).first?.number)
    }

    func testQuotaDatesKeepYearAndDayWhenNeeded() throws {
        let now = try XCTUnwrap(DisplayTime.parse("2026-08-15T14:00:00Z"))
        let nextYear = try XCTUnwrap(DisplayTime.parse("2027-01-04T14:00:00Z"))
        let tomorrow = now.addingTimeInterval(86400)
        XCTAssertEqual(DisplayTime.quotaTime(now, now: now), now.formatted(date: .omitted, time: .shortened))
        XCTAssertEqual(DisplayTime.quotaTime(tomorrow, now: now), tomorrow.formatted(.dateTime.month().day().hour().minute()))
        XCTAssertEqual(DisplayTime.quotaTime(nextYear, now: now), nextYear.formatted(date: .abbreviated, time: .shortened))
    }

    func testColumnsDependOnContentWidthAndTextSize() {
        XCTAssertEqual(QuotaColumns(width: 786, scale: 1, accessibility: false), .full)
        XCTAssertEqual(QuotaColumns(width: 1012, scale: 1, accessibility: false), .spacious)
        XCTAssertEqual(QuotaColumns(width: 786, scale: 1.2, accessibility: false), .paired)
        XCTAssertEqual(QuotaColumns(width: 360, scale: 1, accessibility: false), .stacked)
        XCTAssertEqual(QuotaColumns(width: 1180, scale: 1, accessibility: true), .stacked)
        XCTAssertEqual(readingColumns(width: 1210, minimum: 244, count: 3, spacing: 20), 3)
        XCTAssertEqual(readingColumns(width: 1180, minimum: 340, count: 4, spacing: 16), 2)
        XCTAssertEqual(readingColumns(width: 1024, minimum: 244, count: 2, spacing: 20), 2)
        XCTAssertEqual(readingColumns(width: 220, minimum: 244, count: 3, spacing: 20), 1)
    }

    func testSingleToolDoesNotHideAPartialMeasurement() {
        let clients = Value.map(["codex": .number(100)])
        func make(_ count: Value) -> ProjectRanking.Row {
            .init(id: "id", name: "demo", clients: clients, tokens: count, cost: .null)
        }
        XCTAssertEqual(make(.number(100)).soleTool, "codex")
        XCTAssertNil(make(.number(120)).soleTool)
        XCTAssertNil(make(.null).soleTool)
    }
}
