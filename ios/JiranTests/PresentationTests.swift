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
        navigation[.more].append(Route.projects)
        let morePath = navigation[.more]
        for _ in 0..<2 {
            navigation[.accounts].append(Route.device("sample"))
            navigation.open(quota)
            XCTAssertTrue(navigation.health)
            XCTAssertEqual(navigation.page, .accounts)
            XCTAssertTrue(navigation[.accounts].isEmpty)
            XCTAssertEqual(navigation[.more], morePath)
        }
        navigation.open(try XCTUnwrap(URL(string: "jiran://unknown")))
        XCTAssertEqual(navigation.page, .accounts)
        navigation.open(try XCTUnwrap(URL(string: "https://models")))
        XCTAssertEqual(navigation.page, .accounts)

        XCTAssertEqual(Page.allCases, [.overview, .analysis, .accounts, .devices, .more])
        navigation.open(try XCTUnwrap(URL(string: "jiran://fingerprints")))
        XCTAssertEqual(navigation.page, .accounts)
        var fingerprintPath = NavigationPath()
        fingerprintPath.append(Route.fingerprints)
        XCTAssertEqual(navigation[.accounts], fingerprintPath)
        XCTAssertEqual(navigation[.overview].count, 1)

        for host in ["dashboard", "today"] {
            navigation[.overview].append(Route.settings)
            navigation.open(try XCTUnwrap(URL(string: "jiran://" + host)))
            XCTAssertEqual(navigation.page, .overview)
            XCTAssertTrue(navigation[.overview].isEmpty)
            XCTAssertEqual(navigation[.more].count, 1)
        }
    }

    @MainActor
    func testSelectionUsesTheSharedBrandInBothAppearances() {
        for (style, rgb) in [(UIUserInterfaceStyle.light, [0x0F, 0x6C, 0xBD]), (.dark, [0x47, 0x9E, 0xF5])] {
            let traits = UITraitCollection(userInterfaceStyle: style)
            let color = UIColor(JiranBrand.selection).resolvedColor(with: traits)
            var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
            XCTAssertTrue(color.getRed(&red, green: &green, blue: &blue, alpha: &alpha))
            XCTAssertEqual([red, green, blue].map { Int(($0 * 255).rounded()) }, rgb)
            XCTAssertEqual(alpha, 1)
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
