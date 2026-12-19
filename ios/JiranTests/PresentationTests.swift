import SwiftUI
import XCTest
@testable import Jiran

final class PresentationTests: XCTestCase {
    func testChartCurrencyUsesTheSameRateAndFallbackAsItsLabel() {
        let usd = Value.number(1.25)
        let cny = Money(code: "CNY", rate: 7.2)
        XCTAssertEqual(cny.convert(usd), 9)
        XCTAssertEqual(cny.convert(.number(0)), 0)
        XCTAssertNil(cny.convert(.null))
        XCTAssertEqual(cny(.null), "—")
        for rate: Decimal? in [nil, 0, -1] {
            let fallback = Money(code: "CNY", rate: rate)
            XCTAssertEqual(fallback.convert(usd), usd.decimal)
            XCTAssertEqual(fallback(usd), Money()(usd))
        }
        XCTAssertEqual(Money(code: "USD", rate: 2).convert(usd), usd.decimal)
    }

    func testQuotaStatusRetainsUnknownProviderStatesAndStaleness() {
        var provider = Value.map(["status": .string("ok")])
        XCTAssertEqual(provider.quotaStatus, tr("Quota healthy"))
        provider["status"] = .string("provider-paused")
        XCTAssertEqual(provider.quotaStatus, "provider-paused")
        provider["stale"] = .flag(true)
        XCTAssertTrue(provider.quotaStatus.contains("provider-paused"))
        XCTAssertTrue(provider.quotaStatus.contains(tr("Quota stale")))
    }

    @MainActor
    func testTrendPreviewAndHistoryKeepDifferentWindows() {
        let days = (0...100).map { Value.map(["tokens": .number(Decimal($0))]) }
        let preview = TrendPlot(days: days, compact: true)
        let history = TrendPlot(days: days, compact: false)
        XCTAssertEqual(preview.days, Array(days.suffix(7)))
        XCTAssertEqual(history.days, Array(days.suffix(90)))
    }

    @MainActor
    func testWidgetOpensItsDestinationWithoutResettingOtherTabs() throws {
        var navigation = NavigationState()
        navigation[.overview].append(Route.devices)
        navigation[.analysis].append(Route.breakdown("sample", model: true))
        navigation.search = "old"
        navigation.open(try XCTUnwrap(URL(string: "jiran://models")))
        XCTAssertEqual(navigation.page, .analysis)
        XCTAssertEqual(navigation.analysis, "Models")
        XCTAssertTrue(navigation.search.isEmpty)
        XCTAssertTrue(navigation[.analysis].isEmpty)
        XCTAssertEqual(navigation[.overview].count, 1)
        navigation.open(try XCTUnwrap(URL(string: "jiran://trend")))
        XCTAssertEqual(navigation.analysis, "Trend")

        let quota = try XCTUnwrap(URL(string: "jiran://quota"))
        navigation.open(quota)
        navigation.open(quota)
        XCTAssertEqual(navigation.page, .more)
        XCTAssertEqual(navigation[.more].count, 1)
        navigation.open(try XCTUnwrap(URL(string: "https://models")))
        XCTAssertEqual(navigation.page, .more)

        for host in ["dashboard", "today"] {
            navigation[.overview].append(Route.settings)
            navigation.open(try XCTUnwrap(URL(string: "jiran://" + host)))
            XCTAssertEqual(navigation.page, .overview)
            XCTAssertTrue(navigation[.overview].isEmpty)
            XCTAssertEqual(navigation[.more].count, 1)
        }
    }

    @MainActor
    func testReadingGridFollowsWindowWidthAndDynamicType() {
        for size in [DynamicTypeSize.large, .accessibility5] {
            for width: CGFloat in [288, 375, 820, 1024] {
                let grid = ReadingGrid {
                    Color.red.frame(height: 60)
                    Color.blue.frame(height: 60)
                }.environment(\.dynamicTypeSize, size)
                let renderer = ImageRenderer(content: grid)
                renderer.proposedSize = ProposedViewSize(width: width, height: nil)
                renderer.render { measured, _ in
                    XCTAssertLessThanOrEqual(measured.width, width + 1)
                    if width < 400 || size.isAccessibilitySize {
                        XCTAssertGreaterThanOrEqual(measured.height, 120)
                    } else {
                        XCTAssertEqual(measured.height, 60, accuracy: 1)
                    }
                }
            }
        }
    }
}
