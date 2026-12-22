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
        let httpSwitch = control.exists ? control : row
        guard httpSwitch.wait(for: \.isHittable, toEqual: true, timeout: 6) else {
            XCTFail("Local HTTP switch never became hittable")
            return
        }
        httpSwitch.tap()
        // SwiftUI may update the switch's accessibility value after the tap returns.
        let enabled = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "1"), object: row)
        guard XCTWaiter.wait(for: [enabled], timeout: 5) == .completed else {
            XCTFail("Local HTTP switch did not turn on")
            return
        }
        address.tap()
        address.typeText("http://127.0.0.1:\(fixture.port)")
        let secret = app.secureTextFields["hub.secret"]
        secret.tap()
        secret.typeText(fixture.secret + "\n")

        let elements = app.descendants(matching: .any)
        let back = app.navigationBars.buttons["BackButton"].firstMatch
        let usesSidebar: Bool
        if #available(iOS 18, *) { usesSidebar = pad } else { usesSidebar = false }

        func checkSelection(_ name: String) {
            guard usesSidebar else { return }
            let item = elements["sidebar." + name].firstMatch
            XCTAssertTrue(item.waitForExistence(timeout: 6), name)
            XCTAssertTrue(item.isSelected, name)
        }

        func returnToSettings() {
            if usesSidebar {
                elements["sidebar.Settings"].firstMatch.tap()
                checkSelection("Settings")
            } else {
                back.tap()
            }
        }

        let total = elements["overview.tokens"].firstMatch
        guard total.waitForExistence(timeout: 15) else {
            XCTFail("The usage summary did not load after connecting to the test Hub")
            return
        }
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
        if #available(iOS 26, *), pad, app.frame.width >= 1100 {
            let presets = app.segmentedControls["period.scope"].firstMatch
            guard presets.wait(for: \.isHittable, toEqual: true, timeout: 6) else {
                XCTFail("Overview's landscape toolbar lost its period picker")
                return
            }
            XCTAssertEqual(presets.buttons.count, 5)
            let month = presets.buttons.element(boundBy: 3)
            let today = presets.buttons.element(boundBy: 0)
            month.tap()
            XCTAssertTrue(month.isSelected)
            month.press(forDuration: 0.4, thenDragTo: today, withVelocity: .slow, thenHoldForDuration: 0.2)
            XCTAssertTrue(today.isSelected)
            let calendar = app.buttons["period.calendar"].firstMatch
            XCTAssertTrue(calendar.isHittable)
            calendar.tap()
            let cancel = app.buttons["period.cancel"].firstMatch
            XCTAssertTrue(cancel.waitForExistence(timeout: 5))
            cancel.tap()
            XCTAssertTrue(cancel.waitForNonExistence(timeout: 5))
            XCTAssertTrue(today.isSelected)
        }
        // The fixture reports usage and a zero cost for both comparisons.
        // Check the chart changes in both directions, not just the selection.
        func checkMetric(_ id: String) {
            let metric = elements[id].firstMatch
            XCTAssertTrue(metric.waitForExistence(timeout: 6))
            if pad {
                let prefix = String(id.dropLast("metric".count))
                let chartTitle = elements[prefix + "chartTitle"].firstMatch
                let listTitle = elements[prefix + "listTitle"].firstMatch
                XCTAssertTrue(chartTitle.waitForExistence(timeout: 5))
                XCTAssertTrue(listTitle.waitForExistence(timeout: 5))
                if listTitle.frame.minX > chartTitle.frame.maxX {
                    XCTAssertEqual(chartTitle.frame.midY, listTitle.frame.midY, accuracy: 1, id)
                }
            }
            let readings = elements["usage.reading"].firstMatch
            let zero = elements["usage.zero"].firstMatch
            XCTAssertTrue(readings.waitForExistence(timeout: 5))
            metric.coordinate(withNormalizedOffset: CGVector(dx: 0.75, dy: 0.5)).tap()
            XCTAssertTrue(zero.waitForExistence(timeout: 5))
            XCTAssertFalse(readings.exists)
            metric.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.5)).tap()
            XCTAssertTrue(readings.waitForExistence(timeout: 5))
            XCTAssertFalse(zero.exists)
        }
        elements["overview.devices"].firstMatch.tap()
        XCTAssertTrue(elements["devices.status"].firstMatch.waitForExistence(timeout: 6))
        checkSelection("devices")
        checkMetric("devices.metric")
        let device = elements["device.test-mac"].firstMatch
        XCTAssertTrue(device.waitForExistence(timeout: 5))
        if !device.isHittable { app.swipeUp() }
        device.tap()
        XCTAssertTrue(app.navigationBars["test-mac"].waitForExistence(timeout: 5))
        let name = app.textFields["device.name"]
        for _ in 0..<4 where !name.exists { app.swipeUp() }
        XCTAssertEqual(name.value as? String, "test-mac")

        // The keyboard can still be delivering keystrokes when typeText returns.
        // Wait for the exact field value before moving focus or rotating the device.
        func typeAndCheck(_ text: String, into field: XCUIElement, expected: String? = nil,
                          file: StaticString = #filePath, line: UInt = #line) {
            field.typeText(text)
            let value = expected ?? text
            let finished = XCTNSPredicateExpectation(
                predicate: NSPredicate(format: "value == %@", value), object: field
            )
            XCTAssertEqual(XCTWaiter.wait(for: [finished], timeout: 5), .completed,
                           "Expected \(value) in \(field.identifier)", file: file, line: line)
        }

        if pad {
            name.tap()
            typeAndCheck("-draft", into: name, expected: "test-mac-draft")
            XCUIDevice.shared.orientation = .portrait
            XCTAssertEqual(name.value as? String, "test-mac-draft")
            XCUIDevice.shared.orientation = .landscapeLeft
            XCTAssertEqual(name.value as? String, "test-mac-draft")
            // Finish typing before the widget deep link replaces the detail view.
            // A rotation can leave the system keyboard animating during the switch.
            let keyboard = app.keyboards.firstMatch
            if keyboard.exists {
                name.typeText("\n")
                XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5))
                XCTAssertEqual(name.value as? String, "test-mac-draft")
            }
        }

        app.open(try XCTUnwrap(URL(string: "jiran://quota")))
        XCTAssertTrue(elements["quota.accounts"].firstMatch.waitForExistence(timeout: 8))
        checkSelection("Quota")
        func verifyEmptyScope(_ id: String, segment: CGFloat, restored: XCUIElement) {
            let scope = elements[id].firstMatch
            guard scope.wait(for: \.isHittable, toEqual: true, timeout: 6) else {
                XCTFail("Scope unavailable: " + id)
                return
            }
            scope.coordinate(withNormalizedOffset: CGVector(dx: segment, dy: 0.5)).tap()
            let reset = app.buttons["accountFilters.reset"].firstMatch
            guard reset.wait(for: \.isHittable, toEqual: true, timeout: 5) else {
                XCTFail("Empty filter has no reset action: " + id)
                return
            }
            XCTAssertFalse(restored.exists)
            reset.tap()
            XCTAssertTrue(reset.waitForNonExistence(timeout: 5))
            XCTAssertTrue(restored.waitForExistence(timeout: 5))
        }
        if pad {
            let plan = app.staticTexts["Plus #2"].firstMatch
            XCTAssertTrue(plan.waitForExistence(timeout: 5))
            XCTAssertTrue(app.staticTexts["Plus #1"].firstMatch.exists)
            verifyEmptyScope("quota.scope", segment: 0.5, restored: plan)
            verifyEmptyScope("quota.scope", segment: 5.0 / 6, restored: plan)
        }
        if !usesSidebar {
            let manage = app.tabBars.buttons.element(boundBy: 4)
            XCTAssertTrue(manage.waitForExistence(timeout: 5))
            manage.tap()
        }
        let projects = elements[usesSidebar ? "sidebar.Projects" : "more.Projects"].firstMatch
        XCTAssertTrue(projects.waitForExistence(timeout: 6))
        projects.tap()
        checkSelection("Projects")

        func checkFilterRow(_ extra: String...) {
            let controls = (["period.scope", "period.device"] + extra).map { elements[$0].firstMatch }
            for control in controls { XCTAssertTrue(control.waitForExistence(timeout: 6)) }
            let frames = controls.map(\.frame)
            for (control, frame) in zip(controls, frames) {
                XCTAssertEqual(frame.midY, frames[0].midY, accuracy: 1, control.identifier)
                XCTAssertTrue(app.frame.contains(frame), control.identifier)
                XCTAssertTrue(control.isHittable, control.identifier)
                XCTAssertGreaterThanOrEqual(frame.height, 44, control.identifier)
                XCTAssertGreaterThanOrEqual(frame.width, 44, control.identifier)
            }
            for (a, b) in zip(frames, frames.dropFirst()) { XCTAssertFalse(a.intersects(b)) }
        }
        checkFilterRow("projects.tool")
        checkMetric("projects.metric")
        let project = elements["project.sessions"].firstMatch
        XCTAssertTrue(project.waitForExistence(timeout: 8))
        if !project.isHittable { app.swipeUp() }
        project.tap()
        XCTAssertTrue(elements["sessions.context"].firstMatch.waitForExistence(timeout: 6))
        checkFilterRow("sessions.sort")
        let session = elements["sessions.row"].firstMatch
        XCTAssertTrue(session.waitForExistence(timeout: 8))
        session.tap()
        XCTAssertTrue(elements["sessions.detail"].firstMatch.waitForExistence(timeout: 6))
        checkSelection("Projects")
        back.tap()
        XCTAssertTrue(session.waitForExistence(timeout: 6))
        back.tap()
        XCTAssertTrue(project.waitForExistence(timeout: 6))
        app.open(try XCTUnwrap(URL(string: "jiran://models")))
        XCTAssertTrue(elements["analysis.mode"].firstMatch.waitForExistence(timeout: 8))
        checkFilterRow("analysis.sort", "analysis.tool")
        let modes = elements["analysis.mode"].firstMatch
        let startFrame = modes.frame
        for (position, expected) in [(0.16, "analysis.sort"), (0.5, "analysis.tool"), (0.84, "history.device")] {
            modes.coordinate(withNormalizedOffset: CGVector(dx: position, dy: 0.5)).tap()
            XCTAssertTrue(elements[expected].firstMatch.waitForExistence(timeout: 6))
            XCTAssertEqual(modes.frame.minX, startFrame.minX, accuracy: 1)
            XCTAssertEqual(modes.frame.minY, startFrame.minY, accuracy: 1)
            XCTAssertEqual(modes.frame.width, startFrame.width, accuracy: 1)
        }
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
            let picked = reading.label
            let amount = elements["activity.metric"].firstMatch
            amount.coordinate(withNormalizedOffset: CGVector(dx: 0.75, dy: 0.5)).tap()
            XCTAssertEqual(reading.label, picked)
            elements["activity.earlier"].firstMatch.tap()
            XCTAssertNotEqual(reading.label, currentDay)
            elements["activity.later"].firstMatch.tap()
            XCTAssertEqual(reading.label, currentDay)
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
        let daily = elements["history.chart"].firstMatch
        XCTAssertTrue(daily.waitForExistence(timeout: 10))
        if pad {
            let reading = elements["history.day"].firstMatch
            XCTAssertTrue(reading.waitForExistence(timeout: 5))
            let latest = reading.label
            let latestValue = reading.value as? String
            let chartTop = daily.frame.minY
            let start = daily.coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.55))
            let end = daily.coordinate(withNormalizedOffset: CGVector(dx: 0.62, dy: 0.55))
            start.tap()
            let tapped = reading.label
            XCTAssertNotEqual(tapped, latest)
            XCTAssertNotEqual(reading.value as? String, latestValue)
            start.press(forDuration: 0.3, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.2)
            XCTAssertNotEqual(reading.label, tapped)
            XCTAssertNotEqual(reading.label, latest)
            XCTAssertEqual(daily.frame.minY, chartTop, accuracy: 1)
        }
        app.open(try XCTUnwrap(URL(string: "jiran://dashboard")))
        XCTAssertTrue(total.waitForExistence(timeout: 8))
        elements["workspace.settings"].firstMatch.tap()
        let accounts = elements["settings.accounts"].firstMatch
        XCTAssertTrue(accounts.waitForExistence(timeout: 6))
        checkSelection("Settings")
        accounts.tap()
        let add = app.buttons["accounts.add"].firstMatch
        XCTAssertTrue(add.waitForExistence(timeout: 8))
        XCTAssertTrue(add.wait(for: \.isEnabled, toEqual: true, timeout: 8))
        checkSelection("accounts")
        XCTAssertTrue(elements["accounts.noQuota"].firstMatch.waitForExistence(timeout: 5))
        for id in ["accounts.edit", "accounts.refresh", "accounts.more"] {
            let action = elements[id].firstMatch
            XCTAssertTrue(action.waitForExistence(timeout: 5), id)
            XCTAssertGreaterThanOrEqual(action.frame.width, 44, id)
            XCTAssertGreaterThanOrEqual(action.frame.height, 44, id)
        }
        if pad {
            let edit = app.buttons["accounts.edit"].firstMatch
            verifyEmptyScope("accounts.scope", segment: 0.5, restored: edit)
            verifyEmptyScope("accounts.scope", segment: 0.84, restored: edit)
        }
        add.tap()
        let accountName = app.textFields["account.name"]
        XCTAssertTrue(accountName.waitForExistence(timeout: 5))
        let saveAccount = app.buttons["editor.save"].firstMatch
        XCTAssertTrue(saveAccount.waitForExistence(timeout: 5))
        XCTAssertFalse(saveAccount.isEnabled)
        let credential = app.secureTextFields.matching(NSPredicate(
            format: "identifier BEGINSWITH %@", "account.credential."
        )).firstMatch
        XCTAssertTrue(credential.waitForExistence(timeout: 5))
        accountName.tap()
        typeAndCheck("Sample", into: accountName)
        let accountLabel = app.textFields["account.label"]
        if pad { accountName.typeText("\n") }
        else { accountLabel.tap() }
        typeAndCheck("Work", into: accountLabel)
        XCTAssertEqual(accountName.value as? String, "Sample")
        XCTAssertFalse(saveAccount.isEnabled)
        if pad {
            accountLabel.typeText("\n")
            credential.typeText(" ")
            XCTAssertFalse(saveAccount.isEnabled)
            credential.typeText("x")
            XCTAssertTrue(saveAccount.wait(for: \.isEnabled, toEqual: true, timeout: 5))
            for orientation in [UIDeviceOrientation.portrait, .landscapeLeft] {
                XCUIDevice.shared.orientation = orientation
                XCTAssertEqual(accountName.value as? String, "Sample")
                XCTAssertEqual(accountLabel.value as? String, "Work")
                XCTAssertTrue(saveAccount.isEnabled)
                XCTAssertFalse(app.alerts.firstMatch.exists)
            }
        }
        let cancel = app.buttons["editor.cancel"].firstMatch
        cancel.tap()
        XCTAssertTrue(accountName.waitForNonExistence(timeout: 5))
        XCTAssertTrue(add.wait(for: \.isHittable, toEqual: true, timeout: 6))
        add.tap()
        XCTAssertTrue(accountName.waitForExistence(timeout: 5))
        XCTAssertFalse(saveAccount.isEnabled)
        XCTAssertNotEqual(accountName.value as? String, "Sample")
        XCTAssertNotEqual(accountLabel.value as? String, "Work")
        cancel.tap()
        returnToSettings()

        // The display uses dollars while the Hub stores integer hundredths.
        // Opening an editor must retain the selected record on either layout.
        let subscriptions = elements["settings.subscriptions"].firstMatch
        XCTAssertTrue(subscriptions.waitForExistence(timeout: 6))
        subscriptions.tap()
        let ledger = app.buttons["subscriptions.edit"].firstMatch
        XCTAssertTrue(ledger.waitForExistence(timeout: 6))
        XCTAssertTrue(ledger.wait(for: \.isEnabled, toEqual: true, timeout: 6))
        ledger.tap()
        let amount = app.textFields["ledger.amount"].firstMatch
        XCTAssertTrue(amount.waitForExistence(timeout: 6))
        let shown = try XCTUnwrap(amount.value as? String)
        XCTAssertEqual(shown.compactMap(\.wholeNumberValue), [2, 0, 0, 0, 0])
        XCTAssertEqual(shown.prefix(while: \.isNumber).count, 3)
        XCTAssertTrue(app.datePickers.firstMatch.waitForExistence(timeout: 5))
        cancel.tap()
        returnToSettings()

        let pricing = elements["settings.pricing"].firstMatch
        XCTAssertTrue(pricing.waitForExistence(timeout: 6))
        pricing.tap()
        let menu = elements["pricing.actions.Sample Model"].firstMatch
        if pad && menu.waitForExistence(timeout: 4) { menu.tap() }
        let editPrice = app.buttons["pricing.edit.Sample Model"].firstMatch
        XCTAssertTrue(editPrice.waitForExistence(timeout: 6))
        editPrice.tap()
        let model = app.textFields["pricing.model"]
        XCTAssertTrue(model.waitForExistence(timeout: 6))
        XCTAssertEqual(model.value as? String, "Sample Model")
        cancel.tap()
        returnToSettings()

        let widgets = elements["settings.widgets"].firstMatch
        for _ in 0..<3 where !widgets.exists || !widgets.isHittable { app.swipeUp() }
        XCTAssertTrue(widgets.waitForExistence(timeout: 5))
        widgets.tap()
        let privacy = app.switches["widgets.hideCost"].firstMatch
        XCTAssertTrue(privacy.waitForExistence(timeout: 5))
        let toggle = privacy.descendants(matching: .switch).firstMatch
        let privacyControl = toggle.exists ? toggle : privacy
        let initialPrivacy = privacy.value as? String
        let cost = elements["widgets.cost"].firstMatch
        XCTAssertTrue(cost.waitForExistence(timeout: 5))
        if pad {
            let quota = elements["widgets.quota"].firstMatch
            XCTAssertTrue(quota.waitForExistence(timeout: 5))
            XCTAssertEqual(quota.label, "Codex Plus #2")
            XCTAssertTrue((quota.value as? String)?.contains("22") == true)
        }
        let initialLabel = cost.label
        let initialAmount = cost.value as? String ?? ""
        XCTAssertEqual(initialAmount.isEmpty, initialPrivacy == "1")
        privacyControl.tap()
        XCTAssertNotEqual(privacy.value as? String, initialPrivacy)
        XCTAssertNotEqual(cost.label, initialLabel)
        XCTAssertEqual((cost.value as? String ?? "").isEmpty, initialPrivacy != "1")
        privacyControl.tap()
        XCTAssertEqual(privacy.value as? String, initialPrivacy)
        XCTAssertEqual(cost.label, initialLabel)
        XCTAssertEqual(cost.value as? String ?? "", initialAmount)
        checkSelection("Widgets")
        XCTAssertFalse(app.buttons["hub.disconnect"].exists)
        returnToSettings()
        let disconnect = app.buttons["hub.disconnect"]
        for _ in 0..<3 where !disconnect.exists || !disconnect.isHittable { app.swipeDown() }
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
