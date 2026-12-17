import SwiftUI
import XCTest
@testable import Jiran

final class PresentationTests: XCTestCase {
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
