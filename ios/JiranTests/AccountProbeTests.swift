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

    func testAntigravityCatalogSelectionAndCustomInterval() {
        var draft = ProbeDraft(.map(["provider": .string("antigravity")]))
        draft.fingerprint = true
        draft.scheduled = true
        draft.base = "https://example.org"
        draft.allowPrivate = true
        XCTAssertTrue(draft.add("example/model-1"))
        for minutes in [30, 45, 93, 10080] {
            draft.minutes = minutes
            XCTAssertTrue(draft.valid)
            let config = draft.patch(version: "")["fingerprintConfig"]
            XCTAssertEqual(config["protocol"], .string("antigravity"))
            XCTAssertEqual(config["baseUrl"], .null)
            XCTAssertEqual(config["allowPrivateNetwork"], .null)
            XCTAssertEqual(config["schedule"]["intervalMinutes"].count, Int64(minutes))
            XCTAssertEqual(config["models"].rows.first?["expectedModel"], .string("example/model-1"))
        }
        for minutes in [0, 29, 10081] {
            draft.minutes = minutes
            XCTAssertFalse(draft.valid)
        }
        draft.scheduled = false
        XCTAssertTrue(draft.valid)
        XCTAssertEqual(draft.patch(version: "")["fingerprintConfig"]["schedule"], .map(["enabled": .flag(false)]))
    }

    func testExternalAccountAndQuotaRespectDirectoryNamingAndCapabilities() {
        let row: Value = .map(["id": .string("reported_abc"), "origin": .string("reported"),
            "displayName": .string("Working group"), "label": .string("Legacy"), "provider": .string("codex"),
            "accountEmail": .string("example@example.org"), "sourceName": .string("Pool"),
            "capabilities": .map(["editCredential": .flag(true), "runFingerprint": .flag(true)])])
        XCTAssertTrue(row.isReportedAccount)
        XCTAssertFalse(row.allowsAccountAction("editCredential", legacy: true))
        XCTAssertFalse(row.allowsAccountAction("runFingerprint"))
        XCTAssertEqual(row.accountTitle, "Working group")
        XCTAssertEqual(row.accountSource, "Pool")
        XCTAssertEqual(DisplayFormat.limitAccountDisplayName(row), row.accountTitle)
        let managed: Value = .map(["provider": .string("codex")])
        XCTAssertTrue(managed.allowsAccountAction("editCredential", legacy: true))
        XCTAssertFalse(managed.allowsAccountAction("modelCatalog"))
    }

    func testPartialPreferenceEditsNeverScheduleExternalProbes() {
        let saved = AccountPreferences(.null)
        XCTAssertTrue(saved.mismatch)
        var prefs = saved
        prefs.alias = "Daily"
        prefs.stale = true
        prefs.quotaMinutes = 11
        XCTAssertEqual(prefs.changes(from: saved, reported: true), ["alias": .string("Daily"), "notifyStale": .flag(true)])
        XCTAssertEqual(prefs.changes(from: saved, reported: false)["quotaIntervalMinutes"], .number(11))
        for minutes in [0, 5, 10080] {
            prefs.quotaMinutes = minutes
            XCTAssertTrue(prefs.valid)
        }
        for minutes in [1, 4, 10081] {
            prefs.quotaMinutes = minutes
            XCTAssertFalse(prefs.valid)
        }
        prefs.quotaMinutes = 0
        prefs.note = String(repeating: "1", count: 257)
        XCTAssertFalse(prefs.valid)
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
        XCTAssertEqual(navigation.page, .accounts)
        XCTAssertEqual(navigation[.accounts], NavigationPath())
        XCTAssertEqual(navigation.accountEditor?.id, "acct_1")
    }
}
