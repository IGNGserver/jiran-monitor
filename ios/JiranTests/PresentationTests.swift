import SwiftUI
import XCTest
@testable import Jiran

final class PresentationTests: XCTestCase {
    func testChartCurrencyUsesTheSameRateAndFallbackAsItsLabel() {
        let usd = Value.number(1.25)
        let cny = Money(code: "CNY", rate: 7.2)
        XCTAssertEqual(cny.convert(usd), 9)
        XCTAssertEqual(cny.convert(.number(0)), 0)
        XCTAssertNil(cny.convert(.null))
        XCTAssertEqual(cny(.null), "—")
        for rate: Decimal? in [nil, 0, -1] {
            let fallback = Money(code: "CNY", rate: rate)
            XCTAssertEqual(fallback.convert(usd), usd.decimal)
            XCTAssertEqual(fallback(usd), Money()(usd))
        }
        XCTAssertEqual(Money(code: "USD", rate: 2).convert(usd), usd.decimal)
    }

    func testQuotaStatusRetainsUnknownProviderStatesAndStaleness() {
        var provider = Value.map(["status": .string("ok")])
        XCTAssertEqual(provider.quotaStatus, tr("Quota healthy"))
        provider["status"] = .string("provider-paused")
        XCTAssertEqual(provider.quotaStatus, "provider-paused")
        provider["stale"] = .flag(true)
        XCTAssertTrue(provider.quotaStatus.contains("provider-paused"))
        XCTAssertTrue(provider.quotaStatus.contains(tr("Quota stale")))
    }

    @MainActor
    func testTrendPreviewAndHistoryKeepDifferentWindows() {
        let days = (0...100).map { Value.map(["tokens": .number(Decimal($0))]) }
        let preview = TrendPlot(days: days, compact: true)
        let history = TrendPlot(days: days, compact: false)
        XCTAssertEqual(preview.days, Array(days.suffix(7)))
        XCTAssertEqual(history.days, Array(days.suffix(90)))
    }

    @MainActor
    func testWidgetOpensItsDestinationWithoutResettingOtherTabs() throws {
        var navigation = NavigationState()
        navigation[.overview].append(Page.devices)
        navigation[.analysis].append(Route.breakdown("sample", model: true))
        navigation.search = "old"
        navigation.open(try XCTUnwrap(URL(string: "jiran://models")))
        XCTAssertEqual(navigation.page, .analysis)
        XCTAssertEqual(navigation.analysis, "Models")
        XCTAssertTrue(navigation.search.isEmpty)
        XCTAssertTrue(navigation[.analysis].isEmpty)
        XCTAssertEqual(navigation[.overview].count, 1)
        navigation.open(try XCTUnwrap(URL(string: "jiran://trend")))
        XCTAssertEqual(navigation.analysis, "Trend")

        let quota = try XCTUnwrap(URL(string: "jiran://quota"))
        navigation[.more].append(Page.projects)
        let morePath = navigation[.more]
        for _ in 0..<2 {
            navigation[.limits].append(Route.device("sample"))
            navigation.open(quota)
            XCTAssertEqual(navigation.page, .limits)
            XCTAssertTrue(navigation[.limits].isEmpty)
            XCTAssertEqual(navigation[.more], morePath)
        }
        navigation.open(try XCTUnwrap(URL(string: "jiran://unknown")))
        XCTAssertEqual(navigation.page, .limits)
        navigation.open(try XCTUnwrap(URL(string: "https://models")))
        XCTAssertEqual(navigation.page, .limits)

        XCTAssertEqual(Page.phoneTabs, [.overview, .analysis, .limits, .devices, .more])
        navigation.open(try XCTUnwrap(URL(string: "jiran://fingerprints")))
        XCTAssertEqual(navigation.page, .more)
        var fingerprintPath = NavigationPath()
        fingerprintPath.append(Route.fingerprints)
        XCTAssertEqual(navigation[.more], fingerprintPath)
        XCTAssertEqual(navigation[.overview].count, 1)

        for host in ["dashboard", "today"] {
            navigation[.overview].append(Page.settings)
            navigation.open(try XCTUnwrap(URL(string: "jiran://" + host)))
            XCTAssertEqual(navigation.page, .overview)
            XCTAssertTrue(navigation[.overview].isEmpty)
            XCTAssertEqual(navigation[.more].count, 1)
        }
    }

    @MainActor
    func testFingerprintDeepLinkUsesTheDedicatedSidebarStack() throws {
        var navigation = NavigationState()
        navigation[.more].append(Page.projects)
        navigation.open(try XCTUnwrap(URL(string: "jiran://fingerprints")), grouped: true)
        XCTAssertEqual(navigation.page, .fingerprints)
        XCTAssertTrue(navigation[.fingerprints].isEmpty)
        XCTAssertEqual(navigation[.more].count, 1)
    }

    @MainActor
    func testSelectionUsesTheSharedBrandInBothAppearances() {
        for (style, rgb) in [(UIUserInterfaceStyle.light, [0x0F, 0x6C, 0xBD]), (.dark, [0x47, 0x9E, 0xF5])] {
            let traits = UITraitCollection(userInterfaceStyle: style)
            let color = UIColor(JiranBrand.selection).resolvedColor(with: traits)
            var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
            XCTAssertTrue(color.getRed(&red, green: &green, blue: &blue, alpha: &alpha))
            XCTAssertEqual([red, green, blue].map { Int(($0 * 255).rounded()) }, rgb)
            XCTAssertEqual(alpha, 1)
        }
    }

    @MainActor
    func testReadingGridFollowsWindowWidthAndDynamicType() {
        for size in [DynamicTypeSize.large, .accessibility5] {
            for width: CGFloat in [288, 375, 820, 1024] {
                let grid = ReadingGrid {
                    Color.red.frame(height: 60)
                    Color.blue.frame(height: 60)
                }.environment(\.dynamicTypeSize, size)
                let renderer = ImageRenderer(content: grid)
                renderer.proposedSize = ProposedViewSize(width: width, height: nil)
                renderer.render { measured, _ in
                    XCTAssertLessThanOrEqual(measured.width, width + 1)
                    if width < 400 || size.isAccessibilitySize {
                        XCTAssertGreaterThanOrEqual(measured.height, 120)
                    } else {
                        XCTAssertEqual(measured.height, 60, accuracy: 1)
                    }
                }
            }
        }
    }
}

extension PresentationTests {
    @MainActor
    func testQuotaIdentityKeepsWorkspacePlanAndEmailSeparate() {
        var account = Value.map(["provider": .string("codex"), "accountLabel": .string("Team"),
                                 "accountName": .string("  Design  "), "accountEmail": .string("demo@example.org"),
                                 "planLabel": .string("Team"), "accountKey": .string("internal-only")])
        let identity = account.quotaIdentity
        XCTAssertEqual(identity.name, "Design")
        XCTAssertEqual(identity.email, "demo@example.org")
        XCTAssertEqual(identity.plan, "Team")
        for query in ["Design", " EXAMPLE.ORG ", "codex", "team"] {
            XCTAssertTrue(account.matchesQuota(query))
        }
        XCTAssertFalse(account.matchesQuota("internal-only"))
        account["accountName"] = .null
        account["workspaceKind"] = .string("personal")
        XCTAssertEqual(account.quotaIdentity.name, tr("Personal workspace"))
        XCTAssertEqual(account.quotaIdentity.email, identity.email)
    }

    @MainActor
    func testQuotaLegacyLabelAndMissingAccount() {
        var account = Value.map(["provider": .string("antigravity"), "accountLabel": .string("Pro"),
                                 "accountEmail": .string("a@example.org"), "accountKey": .string("private")])
        XCTAssertEqual(account.quotaIdentity.name, "a@example.org")
        XCTAssertEqual(account.quotaIdentity.email, "")
        XCTAssertEqual(account.quotaIdentity.plan, "Pro")
        account["accountEmail"] = .null
        account["accountLabel"] = .string("Antigravity Remote")
        XCTAssertEqual(account.quotaIdentity.name, "")
        XCTAssertEqual(account.quotaIdentity.plan, "")
        account["accountLabel"] = .string("private")
        XCTAssertEqual(account.quotaIdentity.name, "")
        account["accountLabel"] = .string("Studio")
        XCTAssertEqual(account.quotaIdentity.name, "Studio")
    }

    func testQuotaFiltersSeparateUsageFromSyncStatus() {
        var account = Value.map(["windows": .list([.map(["remainingPercent": .number(10)])]), "status": .string("ok")])
        XCTAssertTrue(QuotaScope.low.includes(account))
        XCTAssertFalse(QuotaScope.attention.includes(account))
        account["stale"] = .flag(true)
        XCTAssertTrue(QuotaScope.attention.includes(account))
        account["stale"] = .flag(false)
        account["status"] = .string("unauthorized")
        account["windows"] = .list([.map(["remaining": .number(225)])])
        XCTAssertFalse(QuotaScope.low.includes(account))
        XCTAssertTrue(QuotaScope.attention.includes(account))
        XCTAssertTrue(QuotaScope.all.includes(account))
        XCTAssertTrue(remainingReading(99.99).contains("<"))
        XCTAssertTrue(remainingReading(0).contains("100"))
    }

    func testQuotaSummaryDistinguishesLowBalancesFromSyncIssues() {
        func reading(_ remaining: Decimal, status: String = "ok", stale: Bool = false) -> Value {
            .map(["status": .string(status), "stale": .flag(stale),
                  "windows": .list([.map(["remainingPercent": .number(remaining)])])])
        }
        let synced = [reading(14.3), reading(19), reading(20), reading(100)]
        XCTAssertEqual(synced.filter(QuotaScope.low.includes).count, 2)
        XCTAssertTrue(synced.filter(QuotaScope.attention.includes).isEmpty)
        let summary = QuotaHealthCounts(QuotaAccount.rows(synced))
        XCTAssertEqual(summary.normal, 2)
        XCTAssertEqual(summary.watch, 2)
        XCTAssertEqual(summary.stale, 0)

        let issues = [reading(80, status: "error"), reading(0, status: "unauthorized"),
                      reading(5, status: "error", stale: true)]
        XCTAssertEqual(issues.filter(QuotaScope.attention.includes).count, 3)
        let report = QuotaHealthCounts(QuotaAccount.rows(issues))
        XCTAssertEqual(report.normal, 0)
        XCTAssertEqual(report.watch, 2)
        XCTAssertEqual(report.stale, 1)
    }

    func testQuotaBalanceDeduplicationKeepsOtherWindows() {
        let balance = Value.map(["amount": .number(42), "currency": .string("USD")])
        let credits = Value.map(["metric": .string("credits"), "remaining": .number(42), "currency": .string("USD")])
        let other = Value.map(["metric": .string("credits"), "remaining": .number(17)])
        let metered = Value.map(["usedPercent": .number(52)])
        var provider = Value.map(["balance": balance, "windows": .list([credits, other, metered])])
        XCTAssertEqual(provider.quotaWindows, [metered, other])
        provider["balance"] = .null
        XCTAssertEqual(provider.quotaWindows, [metered, credits, other])
    }

    func testUnavailableQuotasCollapseOnlyWhenThereIsNoReading() {
        var provider: Value = .map(["status": .string("unavailable"), "windows": .list([])])
        XCTAssertFalse(provider.hasQuotaReadings)
        provider["balanceUsd"] = .number(0)
        XCTAssertTrue(provider.hasQuotaReadings)
        provider["balanceUsd"] = .null
        provider["balance"] = .map(["amount": .number(0)])
        XCTAssertTrue(provider.hasQuotaReadings)
        provider["balance"] = .null
        provider["windows"] = .list([.map(["usedPercent": .number(0)])])
        XCTAssertTrue(provider.hasQuotaReadings)
    }
}

extension PresentationTests {
    func testGroupedNavigationSharesAllSecondaryPagesWithMore() {
        XCTAssertEqual(Page.phoneTabs, [.overview, .analysis, .limits, .devices, .more])
        XCTAssertEqual(PageGroup.allCases.map(\.pages), [
            [.sessions, .projects], [.accounts, .pricing], [.widgets, .settings]
        ])
        let pages = Page.primary + PageGroup.allCases.flatMap(\.pages)
        XCTAssertEqual(Set(pages).count, pages.count)
        XCTAssertFalse(pages.contains(.more))
    }

    @MainActor
    func testQuotaWidgetSelectsTheSidebarPageAndPreservesOtherStacks() throws {
        var navigation = NavigationState()
        navigation[.accounts].append(Page.settings)
        navigation[.limits].append(Page.accounts)
        navigation[.sessions].append(Route.breakdown("sample", model: true))
        let url = try XCTUnwrap(URL(string: "jiran://quota"))
        navigation.open(url, grouped: true)
        navigation.open(url, grouped: true)
        XCTAssertEqual(navigation.page, .limits)
        XCTAssertTrue(navigation[.limits].isEmpty)
        XCTAssertTrue(navigation[.more].isEmpty)
        XCTAssertEqual(navigation[.accounts].count, 1)
        XCTAssertEqual(navigation[.sessions].count, 1)
    }
}
