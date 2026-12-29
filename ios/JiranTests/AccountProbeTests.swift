import SwiftUI
import XCTest
@testable import Jiran

final class AccountProbeTests: XCTestCase {
    func testConsentAndLockedEndpoint() {
        var draft = ProbeDraft(.map(["provider": .string("codex"), "quotaProbeEnabled": .flag(false)]))
        XCTAssertTrue(draft.needsConsent(""))
        XCTAssertTrue(draft.needsConsent("v1"))
        draft.accepted = "v1"
        XCTAssertFalse(draft.needsConsent("v1"))
        XCTAssertTrue(draft.needsConsent("v2"))
        draft.fingerprint = true
        XCTAssertFalse(draft.valid)
        XCTAssertTrue(draft.add("gpt-6.3-astra"))
        draft.base = "https://example.org"
        draft.allowPrivate = true
        let patch = draft.patch(version: "v1")
        XCTAssertEqual(patch["disclaimerAcceptedVersion"], .string("v1"))
        XCTAssertEqual(patch["fingerprintConfig"]["protocol"], .string("codex_cli"))
        XCTAssertEqual(patch["fingerprintConfig"]["baseUrl"], .null)
        XCTAssertEqual(patch["fingerprintConfig"]["allowPrivateNetwork"], .null)
        XCTAssertEqual(draft.patch(version: "v2")["disclaimerAcceptedVersion"], .null)
    }

    func testScheduleAndModelBounds() {
        var draft = ProbeDraft(.map(["provider": .string("thirdparty")]))
        XCTAssertFalse(draft.needsConsent(""))
        XCTAssertTrue(draft.add("a", expected: "b", aliases: "c，d"))
        XCTAssertFalse(draft.add("a"))
        XCTAssertFalse(draft.add("../bad"))
        for index in 1...9 { XCTAssertTrue(draft.add("test-\(index)")) }
        XCTAssertFalse(draft.add("extra"))
        draft.scheduled = true
        draft.daily = true
        draft.zone = "Asia/Shanghai"
        draft.time = "25:00"
        XCTAssertFalse(draft.valid)
        draft.time = "09:30"
        XCTAssertTrue(draft.valid)
        let config = draft.patch(version: "")["fingerprintConfig"]
        XCTAssertEqual(config["schedule"]["mode"], .string("daily_time"))
        XCTAssertEqual(config["schedule"]["timeZone"], .string("Asia/Shanghai"))
        XCTAssertEqual(config["models"].rows.first?["acceptedAliases"].rows.map(\.text), ["c", "d"])
        draft.daily = false
        draft.minutes = 10080
        XCTAssertEqual(draft.patch(version: "")["fingerprintConfig"]["schedule"]["intervalMinutes"], .number(10080))
    }

    @MainActor
    func testOnlyOpenMismatchesCanRouteToAValidatedAccount() throws {
        let alert = Value.map(["kind": .string("fingerprint_mismatch"), "state": .string("open"),
                               "accountId": .string("acct_1"), "alertId": .string("unique-id")])
        var closed = alert
        closed["state"] = .string("acknowledged")
        var invalid = alert
        invalid["accountId"] = .string("../other")
        XCTAssertNil(AccountAlert(invalid))
        XCTAssertNil(AccountAlert(closed))
        XCTAssertEqual(AccountAlert.open([alert, alert]).map(\.id), ["unique-id"])
        XCTAssertEqual(try Hub.accountSegment("unique-id"), "unique-id")
        var navigation = NavigationState()
        navigation.configure("../other")
        XCTAssertEqual(navigation.page, .overview)
        navigation.configure("acct_1")
        var path = NavigationPath()
        path.append(Route.account("acct_1"))
        XCTAssertEqual(navigation.page, .accounts)
        XCTAssertEqual(navigation[.accounts], path)
    }
}
