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
        let address = app.textFields["hub.address"]
        XCTAssertTrue(address.waitForExistence(timeout: 12))
        // Toggle before the keyboard can cover the switch on compact screens.
        let row = app.switches["hub.http"]
        let control = row.descendants(matching: .switch).firstMatch
        (control.exists ? control : row).tap()
        XCTAssertEqual(row.value as? String, "1")
        address.tap()
        address.typeText("http://127.0.0.1:\(fixture.port)")
        let secret = app.secureTextFields["hub.secret"]
        secret.tap()
        secret.typeText(fixture.secret + "\n")

        let elements = app.descendants(matching: .any)
        let total = elements["overview.tokens"].firstMatch
        XCTAssertTrue(total.waitForExistence(timeout: 15))
        XCTAssertTrue(total.label.contains("321"))
        // Never save the disposable Hub secret in the simulator.
        let later = app.buttons.matching(NSPredicate(
            format: "label IN %@", ["Not Now", "Later", "以后", "稍後", "あとで", "나중에"]
        )).firstMatch
        if later.waitForExistence(timeout: 5) {
            for _ in 0..<3 where later.exists {
                if later.isHittable { later.tap() }
                if later.waitForNonExistence(timeout: 2) { break }
            }
            XCTAssertFalse(later.exists)
        }
        elements["overview.devices"].firstMatch.tap()
        let device = elements["device.test-mac"].firstMatch
        XCTAssertTrue(device.waitForExistence(timeout: 5))
        device.tap()
        XCTAssertTrue(app.navigationBars["test-mac"].waitForExistence(timeout: 5))
        let name = app.textFields["device.name"]
        for _ in 0..<4 where !name.exists { app.swipeUp() }
        XCTAssertEqual(name.value as? String, "test-mac")

        app.open(try XCTUnwrap(URL(string: "jiran://models")))
        XCTAssertTrue(elements["analysis.mode"].firstMatch.waitForExistence(timeout: 8))
        app.open(try XCTUnwrap(URL(string: "jiran://dashboard")))
        XCTAssertTrue(total.waitForExistence(timeout: 8))
        #if compiler(>=6.4)
        if #available(iOS 27, *) {
            let refresh = elements["overview.refresh"].firstMatch
            XCTAssertTrue(refresh.waitForExistence(timeout: 5))
            refresh.tap()
        }
        #endif
        let history = elements["overview.history"].firstMatch
        XCTAssertTrue(history.waitForExistence(timeout: 5))
        history.tap()
        XCTAssertTrue(elements["history.chart"].firstMatch.waitForExistence(timeout: 10))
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
