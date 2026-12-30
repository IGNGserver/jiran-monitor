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

    @MainActor
    func testReadingPaletteAdaptsToAppearanceAndContrast() {
        func luminance(_ color: UIColor, _ traits: UITraitCollection) -> CGFloat {
            var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
            XCTAssertTrue(color.resolvedColor(with: traits).getRed(&r, green: &g, blue: &b, alpha: &a))
            func linear(_ c: CGFloat) -> CGFloat {
                c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
            }
            return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
        }
        for style in [UIUserInterfaceStyle.light, .dark] {
            for contrast in [UIAccessibilityContrast.normal, .high] {
                let traits = UITraitCollection { $0.userInterfaceStyle = style; $0.accessibilityContrast = contrast }
                for color in [JiranPalette.blue, JiranPalette.healthyText, JiranPalette.warningText, JiranPalette.red] {
                    let ink = luminance(UIColor(color), traits)
                    let canvas = luminance(UIColor(JiranPalette.canvas), traits)
                    let ratio = (max(ink, canvas) + 0.05) / (min(ink, canvas) + 0.05)
                    XCTAssertGreaterThanOrEqual(ratio, 4.5)
                }
                let sidebar = luminance(UIColor(JiranPalette.sidebar), traits)
                XCTAssertGreaterThanOrEqual(1.05 / (sidebar + 0.05), 4.5)
                if style == .dark {
                    let surface = luminance(.secondarySystemBackground, traits)
                    XCTAssertGreaterThanOrEqual((sidebar + 0.05) / (surface + 0.05), 3)
                }
                XCTAssertEqual(UIColor(JiranPalette.canvas).resolvedColor(with: traits),
                               UIColor.systemGroupedBackground.resolvedColor(with: traits))
            }
        }
    }

    func testRoundingPreservesQuotaBoundaries() {
        let window = Value.map(["remainingPercent": .number(58.0)])
        let value = window.percent ?? 0
        XCTAssertEqual(remainingReading(value.nextDown), tr("Remaining") + " " + 0.58.formatted(.percent))
        XCTAssertFalse(remainingReading(0.01).contains("100"))
        XCTAssertTrue(remainingReading(99.99).contains("<"))
        XCTAssertEqual(quotaRemaining(100), 0)
        XCTAssertEqual(quotaRemaining(125), 0)
        XCTAssertEqual(quotaRemaining(-1), 100)
        XCTAssertEqual(quotaRemaining(32), 68)
        XCTAssertEqual(quotaTint(used: 50), JiranPalette.green)
        XCTAssertEqual(quotaTint(used: 64), JiranPalette.amber)
        XCTAssertEqual(quotaTint(used: 80), JiranPalette.amber)
        XCTAssertEqual(quotaTint(used: 81), JiranPalette.critical)
        XCTAssertEqual(quotaText(used: 50), JiranPalette.healthyText)
        XCTAssertEqual(quotaText(used: 80), JiranPalette.warningText)
        XCTAssertEqual(quotaText(used: 81), JiranPalette.red)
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
