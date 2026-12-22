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

    private let month: Value = .map(["startDate": .string("2026-01-31"), "interval": .string("month")])

    private func next(_ row: Value, _ today: String) -> String? {
        SubscriptionSchedule(row, today: today).renewal.map(LedgerDay.clock.day)
    }

    func testRenewalsStayOnTheOriginalCalendarDay() {
        XCTAssertEqual(next(month, "2026-01-10"), "2026-01-31")
        XCTAssertEqual(next(month, "2026-02-01"), "2026-02-28")
        XCTAssertEqual(next(month, "2026-02-28"), "2026-02-28")
        XCTAssertEqual(next(month, "2026-03-01"), "2026-03-31")
        XCTAssertEqual(next(month, "2026-04-12"), "2026-04-30")
        var quarterly = month
        quarterly["intervalCount"] = .number(3)
        XCTAssertEqual(next(quarterly, "2026-04-30"), "2026-04-30")
        XCTAssertEqual(next(quarterly, "2026-05-01"), "2026-07-31")
        let yearly = Value.map(["interval": .string("year"), "startDate": .string("2024-02-29")])
        XCTAssertEqual(next(yearly, "2025-01-01"), "2025-02-28")
        XCTAssertEqual(next(yearly, "2027-03-01"), "2028-02-29")
    }

    func testRenewalOverrideAndCoverageStop() {
        var plan = month
        plan["nextRenewalOverride"] = .string("2026-02-09")
        XCTAssertEqual(next(plan, "2026-02-09"), "2026-02-09")
        XCTAssertEqual(next(plan, "2026-02-10"), "2026-02-28")
        plan["autoRenew"] = .flag(false)
        XCTAssertNil(next(plan, "2026-02-01"))
        XCTAssertEqual(SubscriptionSchedule(plan, today: "2026-02-01").end, LedgerDay.parse("2026-02-28"))
        plan["endDate"] = .string("2026-04-30")
        XCTAssertEqual(SubscriptionSchedule(plan, today: "2026-02-01").end, LedgerDay.parse("2026-04-30"))
        plan["autoRenew"] = .flag(true)
        XCTAssertEqual(next(plan, "2026-03-01"), "2026-03-31")
        XCTAssertNil(next(plan, "2026-04-01"))
        XCTAssertNil(next(plan, "2026-06-01"))
    }

    func testTopUpHasNoRenewalOrInventedPeriod() {
        var ledger = month
        ledger["kind"] = .string("topup")
        ledger["nextRenewalOverride"] = .string("2027-01-10")
        ledger["topUps"] = .list(["2026-02-09", "2026-04-01", "2026-02-30", "2026-01-01"].map {
            .map(["date": .string($0)])
        })
        let dates = SubscriptionSchedule(ledger, today: "2026-05-01")
        XCTAssertEqual(dates.latestTopUp, LedgerDay.parse("2026-04-01"))
        XCTAssertNil(dates.start)
        XCTAssertNil(dates.renewal)
        XCTAssertNil(dates.end)
    }

    func testCalendarDaysDoNotDependOnTheDeviceTimeZone() throws {
        for value in ["2025-02-29", "2026-04-31", "2026-01-32", "2026-2-4", "2026-01-01T00:00:00Z", ""] {
            XCTAssertNil(LedgerDay.parse(value))
        }
        for value in ["2024-02-29", "2026-03-08", "2026-11-01"] {
            let day = try XCTUnwrap(LedgerDay.parse(value))
            XCTAssertEqual(LedgerDay.clock.day(day), value)
        }
        XCTAssertNil(next(.null, "2026-01-01"))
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
        var plan = Value.map(["provider": .string("codex"), "planName": .string("Studio"), "currency": .string("CNY"),
                              "binding": .map(["profileName": .string("Design"), "accountEmail": .string("team@example.org"),
                                               "accountKey": .string("never-display")])])
        XCTAssertEqual(plan.subscriptionAccount, "Design · team@example.org")
        for query in [" team@ ", "studio", "design", "CNY", "Codex", "  "] {
            XCTAssertTrue(plan.matchesSubscription(query))
        }
        XCTAssertFalse(plan.matchesSubscription("never-display"))
        plan["binding"]["profileName"] = .string("never-display")
        XCTAssertEqual(plan.subscriptionAccount, "team@example.org")
        plan["binding"]["profileName"] = .string("TEAM@example.org")
        XCTAssertEqual(plan.subscriptionAccount, "TEAM@example.org")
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

    func testAmountEditsRoundTripWithoutCurrencyRounding() throws {
        for id in ["zh_CN", "en_US", "de_DE", "ar_EG"] {
            let locale = Locale(identifier: id)
            for value in ["0", "1", "9", "10", "1234", "20000", "9007199254740991"] {
                let display = LedgerAmount.display(value, locale: locale)
                XCTAssertEqual(LedgerAmount.parse(display, locale: locale), value, id)
            }
        }
        let locale = Locale(identifier: "en_US")
        XCTAssertEqual(LedgerAmount.display("20000", locale: locale), "200.00")
        XCTAssertEqual(LedgerAmount.parse(".5", locale: locale), "50")
        XCTAssertEqual(LedgerAmount.parse(" 100,02 ", locale: locale), "10002")
        for invalid in ["", " ", ".", "-1", "1.234", "1.0.2", "1,000.00", "1e3", "abc", "90071992547409.92"] {
            XCTAssertNil(LedgerAmount.parse(invalid, locale: locale), invalid)
        }
    }

    func testPaymentEditsKeepOpaqueLedgerFields() throws {
        let input = Value.map(["provider": .string("sample"), "kind": .string("topup"),
                               "topUps": .list([.map(["id": .string("payment"), "date": .string("2026-01-10"),
                                                      "amountMinor": .number(121), "extra": .string("kept")])])])
        var draft = LedgerDraft(input)
        draft.payments[0].amount = try XCTUnwrap(LedgerAmount.parse("200.00", locale: .current))
        let payment = try XCTUnwrap(draft.value()["topUps"].rows.first)
        XCTAssertEqual(payment["extra"], .string("kept"))
        XCTAssertEqual(payment["amountMinor"], .number(20000))
        draft.payments[0].amount = ""
        XCTAssertThrowsError(try draft.value())
    }
}
