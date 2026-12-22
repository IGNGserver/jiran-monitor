import XCTest

final class LaunchTests: XCTestCase {
    @MainActor
    func testFirstLaunch() {
        let app = XCUIApplication()
        app.launch()
        XCTAssertTrue(app.textFields["hub.address"].waitForExistence(timeout: 12))
        XCTAssertTrue(app.secureTextFields["hub.secret"].exists)
        let connect = app.buttons["hub.connect"]
        XCTAssertTrue(connect.isEnabled)
        // Submitting the untouched form fails locally, before any Hub request.
        if !connect.isHittable { app.swipeUp() }
        connect.tap()
        let error = app.descendants(matching: .any)["hub.error"]
        XCTAssertTrue(error.waitForExistence(timeout: 5))
        XCTAssertTrue(connect.isEnabled)
    }

    @MainActor
    func testDraftSurvivesRotation() {
        let device = XCUIDevice.shared
        device.orientation = .portrait
        defer { device.orientation = .portrait }
        let app = XCUIApplication()
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        app.launch()
        let field = app.textFields["hub.address"]
        XCTAssertTrue(field.waitForExistence(timeout: 12))
        if !field.isHittable { app.swipeUp() }
        field.tap()
        let focusedField = app.textFields.matching(
            NSPredicate(format: "identifier == %@ AND hasKeyboardFocus == true", "hub.address")
        ).firstMatch
        if !focusedField.waitForExistence(timeout: 3) {
            field.tap()
            XCTAssertTrue(focusedField.waitForExistence(timeout: 5))
        }
        let draft = "https://example.invalid"
        field.typeText(draft)
        device.orientation = .landscapeLeft
        XCTAssertEqual(field.value as? String, draft)
        device.orientation = .portrait
        XCTAssertEqual(field.value as? String, draft)
    }
}
