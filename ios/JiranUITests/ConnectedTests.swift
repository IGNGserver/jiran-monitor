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
        address.tap()
        address.typeText("http://127.0.0.1:\(fixture.port)")
        app.switches["hub.http"].tap()
        let secret = app.secureTextFields["hub.secret"]
        secret.tap()
        secret.typeText(fixture.secret + "\n")

        let elements = app.descendants(matching: .any)
        let total = elements["overview.tokens"].firstMatch
        XCTAssertTrue(total.waitForExistence(timeout: 15))
        XCTAssertTrue(total.label.contains("321"))
        elements["overview.devices"].firstMatch.tap()
        let device = elements["device.test-mac"].firstMatch
        XCTAssertTrue(device.waitForExistence(timeout: 5))
        device.tap()
        let name = app.textFields["device.name"]
        for _ in 0..<4 where !name.exists { app.swipeUp() }
        XCTAssertEqual(name.value as? String, "test-mac")

        app.open(try XCTUnwrap(URL(string: "jiran://models")))
        XCTAssertTrue(elements["analysis.mode"].firstMatch.waitForExistence(timeout: 8))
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
