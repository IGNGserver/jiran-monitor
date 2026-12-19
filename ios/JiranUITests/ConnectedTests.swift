#if targetEnvironment(simulator)
import XCTest
import UIKit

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
        let pad = UIDevice.current.userInterfaceIdiom == .pad
        if pad { XCUIDevice.shared.orientation = .landscapeLeft }
        app.launch()
        if pad { XCTAssertGreaterThan(app.frame.width, app.frame.height) }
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
        XCTAssertTrue(elements["devices.status"].firstMatch.waitForExistence(timeout: 6))
        let device = elements["device.test-mac"].firstMatch
        XCTAssertTrue(device.waitForExistence(timeout: 5))
        if !device.isHittable { app.swipeUp() }
        device.tap()
        XCTAssertTrue(app.navigationBars["test-mac"].waitForExistence(timeout: 5))
        let name = app.textFields["device.name"]
        for _ in 0..<4 where !name.exists { app.swipeUp() }
        XCTAssertEqual(name.value as? String, "test-mac")
        if pad {
            name.tap()
            name.typeText("-draft")
            XCUIDevice.shared.orientation = .portrait
            XCTAssertEqual(name.value as? String, "test-mac-draft")
            XCUIDevice.shared.orientation = .landscapeLeft
            XCTAssertEqual(name.value as? String, "test-mac-draft")
        }

        app.open(try XCTUnwrap(URL(string: "jiran://quota")))
        XCTAssertTrue(elements["quota.accounts"].firstMatch.waitForExistence(timeout: 8))
        app.open(try XCTUnwrap(URL(string: "jiran://models")))
        XCTAssertTrue(elements["analysis.mode"].firstMatch.waitForExistence(timeout: 8))
        XCTAssertTrue(elements["analysis.sort"].firstMatch.waitForExistence(timeout: 6))
        XCTAssertTrue(elements["analysis.tool"].firstMatch.exists)
        app.open(try XCTUnwrap(URL(string: "jiran://trend")))
        XCTAssertTrue(elements["history.device"].firstMatch.waitForExistence(timeout: 6))
        XCTAssertFalse(elements["period.scope"].firstMatch.exists)
        if pad {
            let chart = elements["activity.chart"].firstMatch
            XCTAssertTrue(chart.waitForExistence(timeout: 10))
            app.swipeUp()
            let reading = elements["activity.reading"].firstMatch
            XCTAssertTrue(reading.waitForExistence(timeout: 5))
            let currentDay = reading.label
            chart.coordinate(withNormalizedOffset: CGVector(dx: 0.55, dy: 0.28)).tap()
            XCTAssertNotEqual(reading.label, currentDay)
        }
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
        let accounts = elements["settings.accounts"].firstMatch
        XCTAssertTrue(accounts.waitForExistence(timeout: 6))
        accounts.tap()
        let add = app.buttons["accounts.add"].firstMatch
        XCTAssertTrue(add.waitForExistence(timeout: 8))
        XCTAssertTrue(add.wait(for: \.isEnabled, toEqual: true, timeout: 8))
        add.tap()
        let accountName = app.textFields["account.name"]
        XCTAssertTrue(accountName.waitForExistence(timeout: 5))
        accountName.tap()
        accountName.typeText("Sample")
        if pad {
            XCUIDevice.shared.orientation = .portrait
            XCTAssertEqual(accountName.value as? String, "Sample")
            XCUIDevice.shared.orientation = .landscapeLeft
            XCTAssertEqual(accountName.value as? String, "Sample")
        }
        app.buttons["editor.cancel"].firstMatch.tap()
        app.navigationBars.buttons["BackButton"].firstMatch.tap()
        let widgets = elements["settings.widgets"].firstMatch
        for _ in 0..<3 where !widgets.isHittable { app.swipeUp() }
        XCTAssertTrue(widgets.waitForExistence(timeout: 5))
        widgets.tap()
        XCTAssertTrue(app.switches["widgets.hideCost"].firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["hub.disconnect"].exists)
        app.navigationBars.buttons["BackButton"].firstMatch.tap()
        let disconnect = app.buttons["hub.disconnect"]
        for _ in 0..<3 where !disconnect.isHittable { app.swipeDown() }
        XCTAssertTrue(disconnect.waitForExistence(timeout: 5))
        disconnect.tap()
        // Some system presentations of confirmationDialog drop the button identifier.
        let confirm = app.buttons.matching(NSPredicate(
            format: "identifier == %@ OR (label IN %@ AND identifier != %@)",
            "hub.confirmDisconnect", ["Sign out", "退出登录"], "hub.disconnect"
        )).firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        confirm.tap()
        XCTAssertTrue(address.waitForExistence(timeout: 8))
    }
}
#endif
