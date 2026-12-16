import XCTest

final class LaunchTests: XCTestCase {
    @MainActor
    func testFirstLaunch() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.textFields["hub.address"].waitForExistence(timeout: 12))
        XCTAssertTrue(app.secureTextFields["hub.secret"].exists)
        XCTAssertTrue(app.buttons["hub.connect"].isEnabled)
    }
}
