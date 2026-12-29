#if targetEnvironment(simulator)
import XCTest

// Use a dedicated loopback Hub. HubTests mutates its own fixture, including
// renaming the device, and may run before these UI tests.
final class ConnectedTests: XCTestCase {
    private struct Fixture: Decodable {
        let port: UInt16
        let secret: String
    }

    @MainActor
    func testHubJourney() throws {
        guard let file = Bundle(for: ConnectedTests.self).url(forResource: "Loopback", withExtension: "json") else {
            throw XCTSkip("Start scripts/ios-test-hub.cjs ios/JiranUITests/Loopback.json before building")
        }
        let fixture = try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: file))
        let app = XCUIApplication()
        app.launch()
        // A cold simulator can expose the field before its keyboard is ready.
        func focus(_ fields: XCUIElementQuery, _ identifier: String) throws -> XCUIElement {
            let field = fields[identifier]
            XCTAssertTrue(field.waitForExistence(timeout: 12))
            if !field.isHittable { app.swipeUp() }
            let focused = fields.matching(
                NSPredicate(format: "identifier == %@ AND hasKeyboardFocus == true", identifier)
            ).firstMatch
            field.tap()
            if !focused.waitForExistence(timeout: 3) { field.tap() }
            return try XCTUnwrap(focused.waitForExistence(timeout: 5) ? field : nil)
        }
        let address = try focus(app.textFields, "hub.address")
        address.typeText("http://127.0.0.1:\(fixture.port)")
        // SwiftUI can expose both the full Form row and a nested switch.
        // Tapping the center of the row may leave the control unchanged.
        let http = app.switches["hub.http"]
        let control = http.switches.firstMatch
        (control.exists ? control : http).tap()
        XCTAssertEqual(http.value as? String, "1")
        let secret = try focus(app.secureTextFields, "hub.secret")
        secret.typeText(fixture.secret + "\n")

        let elements = app.descendants(matching: .any)
        let total = elements["overview.tokens"].firstMatch
        // A simulator with password autofill enabled may cover the first
        // destination. Decline the prompt for this one-use fixture.
        let later = app.sheets.buttons.matching(NSPredicate(
            format: "label IN %@", ["Not Now", "Later", "以后", "稍后"]
        )).firstMatch
        if later.waitForExistence(timeout: 5) { later.tap() }
        XCTAssertTrue(total.waitForExistence(timeout: 30))
        if later.exists { later.tap() }
        XCTAssertTrue(total.label.contains("321"))
        XCTAssertFalse(elements["overview.quota"].firstMatch.exists)

        let tabs = app.tabBars.buttons
        let quota = tabs.matching(NSPredicate(format: "label IN %@", ["Accounts", "账户"])).firstMatch
        quota.tap()
        app.segmentedControls.buttons.matching(NSPredicate(format: "label IN %@", ["Health", "健康状态"])).firstMatch.tap()
        let empty = app.staticTexts.matching(NSPredicate(format: "label IN %@", ["No quotas", "暂无额度数据"])).firstMatch
        XCTAssertTrue(empty.waitForExistence(timeout: 5))
        XCTAssertTrue(quota.isSelected)
        tabs.matching(NSPredicate(format: "label IN %@", ["Overview", "总览"])).firstMatch.tap()
        XCTAssertTrue(total.waitForExistence(timeout: 5))

        elements["overview.devices"].firstMatch.tap()
        let device = elements["device.test-mac"].firstMatch
        XCTAssertTrue(device.waitForExistence(timeout: 5))
        device.tap()
        let name = app.textFields["device.name"]
        for _ in 0..<4 where !name.exists { app.swipeUp() }
        XCTAssertEqual(name.value as? String, "test-mac")

        app.open(try XCTUnwrap(URL(string: "jiran://models")))
        XCTAssertTrue(elements["analysis.mode"].firstMatch.waitForExistence(timeout: 8))
        XCTAssertTrue(elements["analysis.sessions"].firstMatch.exists)
        XCTAssertTrue(elements["analysis.projects"].firstMatch.exists)
        app.open(try XCTUnwrap(URL(string: "jiran://dashboard")))
        XCTAssertTrue(total.waitForExistence(timeout: 8))
        elements["workspace.settings"].firstMatch.tap()
        let disconnect = app.buttons["hub.disconnect"]
        XCTAssertTrue(disconnect.waitForExistence(timeout: 5))
        disconnect.tap()
        XCTAssertTrue(address.waitForExistence(timeout: 8))
    }
}
#endif
