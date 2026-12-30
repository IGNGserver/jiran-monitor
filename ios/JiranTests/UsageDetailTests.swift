import XCTest
@testable import Jiran

final class UsageDetailTests: XCTestCase {
    func testPricingSummaryOmitsFloatingPointTailsWithoutRoundingEdits() throws {
        let raw = try XCTUnwrap(Decimal(string: "0.30000000000000004"))
        let small = try XCTUnwrap(Decimal(string: "0.0000000000000001"))
        XCTAssertEqual(PriceDraft.reading(.number(raw)), Decimal(0.3).formatted())
        XCTAssertNotEqual(PriceDraft.reading(.number(small)), PriceDraft.reading(.number(0)))
        XCTAssertEqual(PriceDraft.reading(.null), "—")
        let key = "cacheWritePricePerMillion"
        let draft = PriceDraft(.map([key: .number(raw)]))
        XCTAssertEqual(try draft.payload()[key], .number(raw))
    }

    private let period: Value = .map([
        "projects": .map([
            "office": .map(["label": .string("Office"), "tokens": .number(500), "costUsd": .number(2),
                            "clients": .map(["codex": .number(15), "claude": .number(485)])]),
            "demo": .map(["label": .string("C++ Demo"), "tokens": .number(200), "costUsd": .number(3),
                          "clients": .map(["codex": .number(200)])]),
            "empty": .map(["tokens": .number(0), "costUsd": .number(0)]),
            "partial": .map(["tokens": .number(30)])
        ])
    ])

    func testToolScopeRanksOnlyAttributedTokensAndDoesNotInventCosts() {
        let ranking = ProjectRanking(period, tool: "codex", search: "", cost: true)
        XCTAssertEqual(ranking.tools, ["claude", "codex"])
        XCTAssertFalse(ranking.canCompareCost)
        XCTAssertFalse(ranking.byCost)
        XCTAssertEqual(ranking.rows.map(\.id), ["demo", "office"])
        XCTAssertEqual(ranking.rows.map(\.tokens.count), [200, 15])
        XCTAssertEqual(ranking.rows.map(\.cost), [.null, .null])
        XCTAssertEqual(ranking.bars(money: Money()).map(\.value), [200, 15])
        let missing = ProjectRanking(.null, tool: "codex", search: "", cost: false)
        XCTAssertEqual(missing.tools, ["codex"])
        XCTAssertTrue(missing.rows.isEmpty)
    }

    func testProjectsUseTheSameOrderForChartAndList() {
        let ranking = ProjectRanking(period, tool: "", search: "", cost: true)
        let money = Money(code: "CNY", rate: 7)
        XCTAssertTrue(ranking.byCost)
        XCTAssertEqual(ranking.rows.map(\.id), ["demo", "office", "empty", "partial"])
        let bars = ranking.bars(money: money)
        XCTAssertEqual(bars.map(\.value), [21, 14, 0])
        XCTAssertEqual(bars.first?.reading, money(.number(3)))
        let filtered = ProjectRanking(period, tool: "", search: "  c++  ", cost: false)
        XCTAssertEqual(filtered.rows.map(\.name), ["C++ Demo"])
        XCTAssertEqual(filtered.bars(money: money).first?.value, 200)
    }

    @MainActor
    func testZeroReadingIsNeitherMissingNorRoundedFromASmallPrice() {
        func chart(_ values: [Decimal]) -> UsageChart {
            UsageChart(bars: values.enumerated().map { index, value in
                UsageBar(id: String(index), name: "Device", value: value, reading: value.formatted())
            }, metric: "Cost", summary: .cost)
        }
        XCTAssertFalse(chart([]).allZero)
        XCTAssertTrue(chart([0]).allZero)
        XCTAssertTrue(chart([0, 0]).allZero)
        XCTAssertFalse(chart([0, 0.0000001]).allZero)
        XCTAssertFalse(chart([0, -1]).allZero)
        let device: Value = .map(["deviceId": .string("offline"), "stale": .flag(true),
                                  "periods": .map(["today": .map(["totalTokens": .number(0), "costUsd": .number(0)])])])
        for cost in [false, true] {
            let filtered = DeviceComparison(devices: [device], scope: .today, search: "", status: "Offline", cost: cost)
            XCTAssertTrue(UsageChart(bars: filtered.bars, metric: cost ? "Cost" : "Tokens").allZero)
            XCTAssertEqual(filtered.bars.first?.reading, cost ? Money()(.number(0)) : "0")
        }
    }

    @MainActor
    func testChartRangeIncludesZeroAndGivesSmallReadingsRoom() {
        func range(_ values: [Decimal]) -> ClosedRange<Double> {
            UsageChart(bars: values.map { UsageBar(id: "\($0)", name: "", value: $0, reading: "") }, metric: "").xDomain
        }
        XCTAssertEqual(range([0]), 0...1)
        XCTAssertEqual(range([0.01]).lowerBound, 0)
        XCTAssertTrue(range([0.01]).contains(0.01))
        XCTAssertLessThan(range([0.01]).upperBound, 0.02)
        XCTAssertTrue(range([-5, 7]).contains(-5))
        XCTAssertTrue(range([-5, 7]).contains(7))
        XCTAssertEqual(usageDomain([]), 0...1)
        XCTAssertEqual(usageDomain([1, 10]), 0...10.5)
        XCTAssertEqual(usageDomain([-8, -1]), -8.4...0)
    }

    func testSmallBarLabelsFollowTheCurrentScale() {
        func label(_ value: Decimal, maximum: Decimal) -> Bool {
            UsageBar(id: "", name: "", value: value, reading: "").needsLabel(in: usageDomain([value, maximum]))
        }
        XCTAssertTrue(label(321, maximum: 84_044_029))
        XCTAssertFalse(label(321, maximum: 500))
        XCTAssertTrue(label(0, maximum: 100))
        XCTAssertTrue(label(-0.12, maximum: -385))
        XCTAssertFalse(label(0.01, maximum: 0.01))
    }

    @MainActor
    func testSelectionFindsTheNearestBarWithoutRelyingOnDisplayNames() {
        let low = UsageBar(id: "first", name: "Mac", value: 1, reading: "1")
        let high = UsageBar(id: "second", name: "Mac", value: 3, reading: "3")
        let slots = [low, high]
        XCTAssertEqual(UsageChart.selectedID(at: 0.49, in: slots), low.id)
        XCTAssertEqual(UsageChart.selectedID(at: 0.50, in: slots), high.id)
        XCTAssertEqual(UsageChart.selectedID(at: -0.50, in: slots), low.id)
        XCTAssertEqual(UsageChart.selectedID(at: 1.50, in: slots), high.id)
        XCTAssertEqual(UsageChart.selectedID(at: 0, in: [high, low]), high.id)
        XCTAssertNil(UsageChart.selectedID(at: .nan, in: slots))
        XCTAssertNil(UsageChart.selectedID(at: 1.51, in: slots))
        XCTAssertNil(UsageChart.selectedID(at: nil, in: slots))
        XCTAssertNil(UsageChart.selectedID(at: 0, in: []))
    }

    func testSessionQueryKeepsProjectAndToolInBothSearchPaths() {
        let sample = Value.map(["key": .string("a"), "projectLabel": .string("C++ Demo"),
                                "client": .string("codex"), "models": .map(["GPT": .number(3)]),
                                "deviceId": .string("device"), "hostname": .string("Studio")])
        var other = sample
        other["client"] = .string("claude")
        var query = SessionQuery(scope: .today, client: "codex", project: "C++ Demo", search: "gpT")
        XCTAssertEqual(query.matching([other, sample]), [sample])
        let args = query.parameters(cursor: "more")
        XCTAssertEqual(args["project"], "C++ Demo")
        XCTAssertEqual(args["client"], "codex")
        XCTAssertEqual(args["cursor"], "more")
        XCTAssertEqual(args["q"], "gpT")
        query.search = "device"
        XCTAssertEqual(query.matching([sample]), [sample])
        query.project = "unrelated"
        XCTAssertTrue(query.matching([sample]).isEmpty)
    }

    func testSessionPaginationDeduplicatesWithoutLosingOrder() {
        func entry(_ key: String) -> Value { .map(["key": .string(key)]) }
        var results = SessionResults()
        results.merge(.map(["sessions": .list([entry("a"), entry("a"), entry("b")]),
                            "total": .number(3), "nextCursor": .string("2")]), appending: false)
        XCTAssertEqual(results.cursor, "2")
        XCTAssertEqual(results.total, 3)
        XCTAssertEqual(results.rows.map(\.sessionKey), ["a", "b"])
        results.merge(.map(["sessions": .list([entry("b"), entry("c")])]), appending: true)
        XCTAssertEqual(results.rows.map(\.sessionKey), ["a", "b", "c"])
        XCTAssertTrue(results.cursor.isEmpty)
        results.merge(.map(["sessions": .list([entry("d")])]), appending: false)
        XCTAssertEqual(results.rows.map(\.sessionKey), ["d"])
    }

    @MainActor
    func testCalendarRequestTracksContentAndNeverReusesThePreviousDates() throws {
        let app = Workspace()
        app.stats = .map([
            "periods": .map(["today": .map(["totalTokens": .number(1)])]),
            "capabilities": .map(["sessionList": .flag(true), "sessionQuery": .flag(true)])
        ])
        app.scope = .yesterday
        func request() -> SessionRequest? {
            let query = SessionQuery(scope: app.scope, dates: app.query)
            return SessionRequest(app: app, query: query, nextPage: 0)
        }
        func setRange(_ tokens: Decimal) {
            let rows: Value = .map(["same-key": .map(["totalTokens": .number(tokens)])])
            app.result = RangeResult(scope: app.scope, query: app.query, value: .map(["sessions": rows]))
        }

        XCTAssertNil(request())
        setRange(7)
        let first = try XCTUnwrap(request())
        XCTAssertEqual(first.source, .local(app.period["sessions"]))
        setRange(9)
        let updated = try XCTUnwrap(request())
        XCTAssertNotEqual(first, updated)
        app.now = try XCTUnwrap(app.clock.calendar.date(byAdding: .day, value: 1, to: app.now))
        XCTAssertNil(request())
        setRange(9)
        let next = try XCTUnwrap(request())
        XCTAssertEqual(next.source, updated.source)
        XCTAssertNotEqual(next.query, updated.query)
    }

    @MainActor
    func testRevisionKeepsAdditionalSessionPagesUntilAnExplicitRefresh() throws {
        let app = Workspace()
        app.stats = .map([
            "periods": .map(["today": .map(["totalTokens": .number(1)])]),
            "capabilities": .map(["sessionList": .flag(true), "sessionQuery": .flag(true)])
        ])
        func request(_ page: Int, search: String = "") throws -> SessionRequest {
            let query = SessionQuery(scope: .today, search: search)
            return try XCTUnwrap(SessionRequest(app: app, query: query, nextPage: page))
        }
        app.stats["sessionRevision"]["today"] = .string("r1")
        let first = try request(0)
        app.stats["sessionRevision"]["today"] = .string("r2")
        XCTAssertEqual(try request(0).preservingPages(after: first, paginated: false).revision, "r2")
        let second = try request(1).preservingPages(after: first, paginated: false)
        XCTAssertEqual(second.revision, "r1")
        XCTAssertEqual(try request(1).preservingPages(after: second, paginated: true), second)
        XCTAssertEqual(try request(1, search: "new").preservingPages(after: second, paginated: true).revision, "r2")
        app.retry += 1
        XCTAssertEqual(try request(1).preservingPages(after: second, paginated: true).revision, "r2")
    }

    @MainActor
    func testSidebarCountMatchesAttentionFilterAndExcludesHealthyLowBalances() {
        let app = Workspace()
        let providers: [Value] = [.map(["status": .string("ok"), "windows": .list([.map(["usedPercent": .number(99)])])]),
                                  .map(["status": .string("unauthorized")]), .map(["stale": .flag(true)]),
                                  .map(["status": .string("disabled")])]
        app.stats = .map(["limits": .map(["providers": .list(providers)])])
        XCTAssertEqual(app.quotaReviewCount, 2)
        XCTAssertEqual(app.quotaReviewCount, app.stats.quotas.filter(QuotaScope.attention.includes).count)
        app.stats = .null
        XCTAssertEqual(app.quotaReviewCount, 0)
    }

    @MainActor
    func testOnlyAffectedPeriodsAndDevicesReportIncompleteProjectHistory() {
        let app = Workspace()
        app.stats = .map(["projectsIncomplete": .flag(true), "periodProjectsOmitted": .map(["month": .number(2)]),
                          "devices": .list([.map(["deviceId": .string("device")])])])
        XCTAssertFalse(app.projectsIncomplete)
        app.scope = .month
        XCTAssertTrue(app.projectsIncomplete)
        app.scope = .allTime
        XCTAssertTrue(app.projectsIncomplete)
        app.filter = "device"
        XCTAssertFalse(app.projectsIncomplete)
        XCTAssertTrue(app.waitingForDeviceDetail)
        app.detail = .map(["deviceId": .string("device")])
        XCTAssertFalse(app.waitingForDeviceDetail)
    }
}
