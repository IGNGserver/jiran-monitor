import Foundation
import XCTest
@testable import Jiran

final class ManagementPresentationTests: XCTestCase {
    func testAccountReadingDistinguishesMissingExhaustedAndCachedQuota() {
        var account = Value.map(["enabled": .flag(true), "status": .string("ok")])
        XCTAssertEqual(AccountReading(account), .unreported)
        account["lastSuccessAt"] = .string("2026-02-01T10:00:00Z")
        XCTAssertEqual(AccountReading(account), .lastSync("2026-02-01T10:00:00Z"))
        account["status"] = .string("rateLimited")
        account["nextRefreshAt"] = .string("2026-02-01T10:30:00Z")
        XCTAssertEqual(AccountReading(account), .retry("2026-02-01T10:30:00Z"))

        let exhausted = Value.map(["windows": .list([.map(["usedPercent": .number(100)])])])
        account["limits"] = exhausted
        XCTAssertEqual(AccountReading(account), .quota(exhausted))
        account["enabled"] = .flag(false)
        XCTAssertEqual(AccountReading(account), .lastSync("2026-02-01T10:00:00Z"))
        account["enabled"] = .flag(true)
        account["credentialConfigured"] = .flag(false)
        account["lastSuccessAt"] = .null
        XCTAssertEqual(AccountReading(account), .none)
    }

    func testEmptyAccountAndQuotaScopesDistinguishStatusFromSearch() {
        XCTAssertEqual(AccountScope.all.emptyReason, .search)
        XCTAssertEqual(QuotaScope.all.emptyReason, .search)
        XCTAssertEqual(AccountScope.disabled.emptyReason, .disabled)
        XCTAssertEqual(QuotaScope.low.emptyReason, .low)
        XCTAssertEqual(AccountScope.attention.emptyReason, .attention)
        XCTAssertEqual(QuotaScope.attention.emptyReason, .syncIssues)
    }

    @MainActor
    func testSharedLabelsPreserveDistinctNamesAcrossManagementAndQuotaSearch() {
        let limits = Value.map(["provider": .string("codex"), "accountName": .string("Mill"),
                                "accountEmail": .string("team@example.org"), "accountLabel": .string("Studio"),
                                "planLabel": .string("Plus")])
        var account = Value.map(["provider": .string("codex"), "name": .string(" Mill "), "label": .string("Studio"),
                                 "accountEmail": .string("TEAM@example.org"), "limits": limits])
        let identity = ManagedAccountIdentity(account)
        XCTAssertEqual(identity.title, "Studio")
        XCTAssertEqual(identity.details, ["Mill", "team@example.org"])
        XCTAssertEqual(identity.plan, "Plus")
        XCTAssertEqual(limits.quotaIdentity.alias, "Studio")
        for query in [" mill ", "studio", "TEAM@", "plus", "Codex"] {
            XCTAssertTrue(account.matchesManagedAccount(query), query)
            XCTAssertTrue(limits.matchesQuota(query), query)
        }
        account["name"] = .string("Pilot")
        account["limits"] = .null
        XCTAssertTrue(account.matchesManagedAccount("pilot"))
        XCTAssertFalse(account.matchesManagedAccount("Mill"))
        XCTAssertNotEqual(ManagedAccountIdentity(account).summary, identity.summary)
    }

    @MainActor
    func testIdentityDoesNotRepeatPlansOrExposeStorageHandles() {
        let account: Value = .map([
            "provider": .string("codex"), "name": .string("private-key"), "label": .string("Codex (Plus)"),
            "id": .string("private-id"), "accountKey": .string("private-key"),
            "limits": .map(["accountName": .string("private-id"), "accountId": .string("private-id"),
                            "accountLabel": .string("PLUS"), "planLabel": .string("Plus")])
        ])
        let identity = ManagedAccountIdentity(account)
        XCTAssertEqual(identity.summary, "Codex (Plus)")
        XCTAssertTrue(identity.plan.isEmpty)
        XCTAssertTrue(account["limits"].quotaIdentity.alias.isEmpty)
        XCTAssertFalse(account.matchesManagedAccount("private"))
        XCTAssertFalse(account["limits"].matchesQuota("private"))
    }

    func testAccountFiltersUseCurrentStateBeforeCachedReadings() {
        var account = Value.map(["enabled": .flag(true), "status": .string("ok"),
                                 "limits": .map(["status": .string("ok"), "stale": .flag(true)])])
        XCTAssertTrue(AccountScope.attention.includes(account))
        XCTAssertFalse(AccountScope.disabled.includes(account))
        account["enabled"] = .flag(false)
        XCTAssertFalse(AccountScope.attention.includes(account))
        XCTAssertTrue(AccountScope.disabled.includes(account))
        XCTAssertTrue(AccountScope.all.includes(account))
        account["enabled"] = .flag(true)
        account["limits"]["stale"] = .flag(false)
        XCTAssertFalse(AccountScope.attention.includes(account))
        account["status"] = .string("unauthorized")
        XCTAssertTrue(AccountScope.attention.includes(account))
        XCTAssertEqual(account.managedStatus.quotaStatus, tr("Quota unauthorized"))
    }

    func testMissingCredentialsAndDisabledAccountsDoNotOfferRefresh() {
        var account = Value.map(["status": .string("ok")])
        XCTAssertTrue(account.canRefreshAccount)
        account["credentialConfigured"] = .flag(false)
        XCTAssertFalse(account.canRefreshAccount)
        XCTAssertEqual(account.managedStatus.quotaStatus, tr("Quota not configured"))
        XCTAssertTrue(AccountScope.attention.includes(account))
        account["enabled"] = .flag(false)
        XCTAssertFalse(AccountScope.attention.includes(account))
        XCTAssertTrue(AccountScope.disabled.includes(account))
        account["credentialConfigured"] = .flag(true)
        XCTAssertFalse(account.canRefreshAccount)
        account["enabled"] = .null
        account["status"] = .string("disabled")
        XCTAssertFalse(account.canRefreshAccount)
        XCTAssertTrue(AccountScope.disabled.includes(account))
    }

    @MainActor
    func testSearchUsesDisplayFieldsOnly() {
        let account = Value.map(["label": .string("Workshop"), "provider": .string("codex"),
                                 "limits": .map(["accountEmail": .string("team@example.org"),
                                                  "planLabel": .string("Premium"), "accountId": .string("internal")])])
        for query in [" workshop ", "TEAM", "premium", "Codex"] {
            XCTAssertTrue(account.matchesManagedAccount(query))
        }
        XCTAssertFalse(account.matchesManagedAccount("internal"))
    }

    func testPriceOrderingUsesExactValuesAndRetainsSource() throws {
        let amounts: [Decimal] = [12, 2, 0.125, 1.01]
        let rows = amounts.enumerated().map { index, amount in
            PriceRow(source: .map(["model": .string("Model \(index)"), "inputPricePerMillion": .number(amount)]))
        }
        let sorted = rows.sorted(using: [KeyPathComparator(\PriceRow.input)])
        XCTAssertEqual(sorted.compactMap(\.input), amounts.sorted())
        XCTAssertEqual(sorted.first?.model, "Model 2")
        XCTAssertNil(sorted.first?.cacheRead)
        XCTAssertEqual(try PriceDraft(XCTUnwrap(sorted.first).source).payload()["inputPricePerMillion"], .number(0.125))
    }

    func testPriceTableAndCardsShareAReversibleOrder() {
        let columns: [(PriceSort, KeyPathComparator<PriceRow>)] = [
            (.model, KeyPathComparator(\PriceRow.model)),
            (.input, KeyPathComparator(\PriceRow.input)),
            (.output, KeyPathComparator(\PriceRow.output)),
            (.read, KeyPathComparator(\PriceRow.cacheRead)),
            (.write, KeyPathComparator(\PriceRow.cacheWrite))
        ]
        for (field, table) in columns {
            XCTAssertEqual(PriceSort.selected(in: [table]), field)
            for direction in [SortOrder.forward, .reverse] {
                let order = field.order(direction)
                XCTAssertEqual(order.first?.keyPath, table.keyPath)
                XCTAssertEqual(order.first?.order, direction)
                XCTAssertEqual(PriceSort.selected(in: order), field)
            }
        }
        XCTAssertEqual(PriceSort.selected(in: []), .original)
        XCTAssertTrue(PriceSort.original.order(.reverse).isEmpty)
        let models = [("Beta", 2), ("Alpha", 12), ("Gamma", 4)].map { name, cost in
            PriceRow(source: .map(["model": .string(name), "outputPricePerMillion": .number(Decimal(cost))]))
        }
        let descending = PriceSort.output.order(.reverse)
        XCTAssertEqual(models.sorted(using: descending).map(\.model), ["Alpha", "Gamma", "Beta"])
        XCTAssertEqual(models.sorted(using: PriceSort.model.order(.forward)).map(\.model), ["Alpha", "Beta", "Gamma"])
    }
}
