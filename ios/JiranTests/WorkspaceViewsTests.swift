import XCTest
@testable import Jiran

final class WorkspaceViewsTests: XCTestCase {
    private let period: Value = .map([
        "totalTokens": .number(200),
        "models": .map(["A": .number(150), "B": .number(40), "C": .number(10)]),
        "modelCosts": .map(["B": .number(4), "A": .number(0)]),
        "modelOutputs": .map(["A": .number(30), "B": .number(35)]),
        "modelCacheReads": .map(["A": .number(20)]),
        "modelCacheWrites": .map(["A": .number(10)]),
        "clients": .map(["codex": .number(50)]),
        "clientModels": .map(["codex": .map(["B": .number(40), "C": .number(10)])])
    ])

    @MainActor
    func testCostRankingUsesConvertedBarsAndKeepsMissingValuesDistinct() {
        let result = UsageRanking(period, models: true, tool: "", sort: "Cost", search: "")
        let money = Money(code: "CNY", rate: 7)
        XCTAssertEqual(result.rows.map(\.id), ["B", "A", "C"])
        let bars = result.rows.compactMap { $0.bar(metric: result.metric, money: money) }
        XCTAssertEqual(bars.map(\.value), [28, 0])
        XCTAssertEqual(bars.first?.reading, money(.number(4)))
    }

    @MainActor
    func testModelInputAndOutputRespectMissingComponents() {
        let input = UsageRanking(period, models: true, tool: "", sort: "Input", search: "")
        XCTAssertEqual(input.rows.first?.reading.count, 90)
        XCTAssertNil(input.rows[1].reading.count)
        let output = UsageRanking(period, models: true, tool: "", sort: "Output", search: "")
        XCTAssertEqual(output.rows.first?.id, "B")
        XCTAssertEqual(output.rows.first?.reading.count, 35)
    }

    @MainActor
    func testSearchPreservesTheFullDenominatorAndScopedSort() {
        let result = UsageRanking(period, models: true, tool: "codex", sort: "Input", search: " b ")
        XCTAssertEqual(result.metric, "Tokens")
        XCTAssertEqual(result.rows.map(\.id), ["B"])
        XCTAssertEqual(result.rows.first?.share, 0.8)
        let reset = UsageRanking(period, models: true, tool: "missing", sort: "Name", search: "b")
        XCTAssertEqual(reset.rows.first?.share, 0.2)
        XCTAssertEqual(reset.tool, "")
    }

    func testDeviceIdentitySearchAndMissingValues() {
        func device(_ id: String, count: Value, stale: Bool = false) -> Value {
            .map(["deviceId": .string(id), "hostname": .string("Work"),
                  "osName": .string("Linux"), "stale": .flag(stale),
                  "periods": .map(["today": .map(["totalTokens": count])])])
        }
        let devices = [device("one", count: .null), device("two", count: .number(0)),
                       device("three", count: .number(8), stale: true)]
        let result = DeviceComparison(devices: devices, scope: .today, search: "linux", status: "")
        XCTAssertEqual(result.devices.map(\.deviceID), ["three", "two", "one"])
        XCTAssertEqual(result.bars.map(\.name), ["three", "two"])
        XCTAssertEqual(result.bars.map(\.value), [8, 0])
        let filtered = DeviceComparison(devices: devices, scope: .today, search: "", status: "Offline")
        XCTAssertEqual(filtered.bars.map(\.name), ["three"])
        XCTAssertTrue(devices[2].matchesDevice("tHr", status: "Offline"))
        XCTAssertFalse(devices[2].matchesDevice("Work", status: "Online"))
        XCTAssertTrue(DeviceComparison(devices: devices, scope: .month, search: "", status: "").bars.isEmpty)
    }

    func testDeviceCostsFollowTheDisplayedCurrencyAndKeepUnpricedDevices() {
        func device(_ id: String, tokens: Int, price: Value, offline: Bool = false) -> Value {
            .map(["deviceId": .string(id), "hostname": .string(id), "stale": .flag(offline),
                  "periods": .map([
                    "today": .map(["totalTokens": .number(Decimal(tokens)), "costUsd": price]),
                    "month": .map(["totalTokens": .number(Decimal(tokens))])
                  ])])
        }
        let devices = [device("free", tokens: 100, price: .number(0)),
                       device("missing", tokens: 200, price: .null, offline: true),
                       device("paid", tokens: 1, price: .number(1.25))]
        let currency = Money(code: "CNY", rate: 7)
        let comparison = DeviceComparison(devices: devices, scope: .today, search: "", status: "",
                                          cost: true, money: currency)
        XCTAssertTrue(comparison.canCompareCost)
        XCTAssertTrue(comparison.byCost)
        XCTAssertEqual(comparison.devices.map(\.deviceID), ["paid", "free", "missing"])
        XCTAssertEqual(comparison.bars.map(\.value), [8.75, 0])
        XCTAssertEqual(comparison.bars.first?.reading, currency(.number(1.25)))
        let filtered = DeviceComparison(devices: devices, scope: .today, search: "miss", status: "Offline", cost: true)
        XCTAssertTrue(filtered.byCost)
        XCTAssertEqual(filtered.devices.map(\.deviceID), ["missing"])
        XCTAssertTrue(filtered.bars.isEmpty)
        let month = DeviceComparison(devices: devices, scope: .month, search: "", status: "", cost: true)
        XCTAssertFalse(month.canCompareCost)
        XCTAssertFalse(month.byCost)
        XCTAssertEqual(month.bars.map(\.value), [200, 100, 1])
    }
}

extension WorkspaceViewsTests {
    func testActivityEndsOnTheHubDayAndPreservesZero() throws {
        let clock = FleetClock("Asia/Shanghai")
        let now = try Date("2026-12-13T16:01:00Z", strategy: .iso8601)
        let grid = ActivityGrid(days: [
            .map(["date": .string("2026-12-13"), "tokens": .number(22)]),
            .map(["date": .string("2026-12-14"), "tokens": .number(0)]),
            .map(["date": .string("2026-12-15"), "tokens": .number(123)])
        ], clock: clock, now: now)
        XCTAssertEqual(grid.weeks.count, 53)
        XCTAssertEqual(grid.days.count, 365)
        XCTAssertEqual(grid.days.last?.id, "2026-12-14")
        XCTAssertEqual(grid.days.last?.weekday, 0)
        XCTAssertNil(grid.day(week: 52, weekday: 1))
        XCTAssertEqual(grid.day(week: 51, weekday: 6)?.tokens, 22)
        XCTAssertNil(grid.day(week: -1, weekday: 6))
        XCTAssertEqual(grid.days.suffix(3).map(\.tokens), [nil, 22, 0])
    }

    func testActivityTilesKeepDesktopProportionsAtEveryWidth() {
        for width: CGFloat in [230, 271, 337, 411, 492, 1024] {
            for weeks in [1, 2, 13, 14] {
                let geometry = ActivityGeometry(width: width, weeks: weeks)
                XCTAssertLessThanOrEqual(geometry.width, width)
                XCTAssertEqual(geometry.width / CGFloat(geometry.columns), geometry.height / 7)
                XCTAssertEqual(geometry.side / geometry.pitch, 14.0 / 17, accuracy: 0.001)
                XCTAssertLessThan(geometry.side, geometry.pitch)
                XCTAssertGreaterThanOrEqual(geometry.columns, 13)
            }
        }
    }

    func testActivityPagesKeepEveryDayAndIndependentCost() throws {
        let clock = FleetClock("Asia/Shanghai")
        let now = try Date("2026-12-13T16:01:00Z", strategy: .iso8601)
        let grid = ActivityGrid(days: [
            .map(["date": .string("2026-12-13"), "cost": .number(0)]),
            .map(["date": .string("2026-12-14"), "tokens": .number(22), "cost": .number(1.25)])
        ], clock: clock, now: now)
        let pages = (0...grid.lastPage).reversed().flatMap { grid.page($0) }
        XCTAssertEqual(pages.map(\.id), grid.days.map(\.id))
        XCTAssertEqual(grid.page(0).count, 90)
        XCTAssertEqual(grid.page(0).last?.amount(costMetric: true), 1.25)
        XCTAssertEqual(grid.page(0).last?.amount(costMetric: false), 22)
        XCTAssertNil(pages.dropLast().last?.tokens)
        XCTAssertEqual(pages.dropLast().last?.cost, 0)
        XCTAssertNil(pages.dropLast(2).last?.cost)
    }

    func testActivityColumnsStayOnMondaysThroughDaylightSaving() throws {
        let clock = FleetClock("America/Los_Angeles")
        let now = try Date("2026-11-01T16:00:00Z", strategy: .iso8601)
        let grid = ActivityGrid(days: [], clock: clock, now: now)
        XCTAssertEqual(grid.days.count, 53 * 7)
        XCTAssertEqual(Set(grid.days.map(\.id)).count, grid.days.count)
        XCTAssertEqual(grid.weeks.last, "2026-10-26")
        XCTAssertEqual(grid.days.last?.weekday, 6)
        XCTAssertTrue(grid.days.suffix(7).allSatisfy { $0.week == 52 })
    }
}

extension WorkspaceViewsTests {
    func testTrendUsesTodayForTheRightDeviceAndTimeZone() throws {
        let now = try Date("2026-12-18T16:10:00Z", strategy: .iso8601)
        let day: Value = .map(["date": .string("2026-12-19"), "tokens": .number(109212456), "cost": .number(42)])
        let prior: Value = .map(["date": .string("2026-12-18"), "tokens": .number(1000)])
        let daily = [prior, day]
        let fleet: Value = .map([
            "fleetTimeZone": .string("Asia/Shanghai"),
            "historyPreview": .map(["daily": .list(daily)]),
            "periods": .map(["today": .map(["totalTokens": .number(126064812), "costUsd": .number(69.18801)])]),
            "devices": .list([.map(["deviceId": .string("A"),
                "periods": .map(["today": .map(["totalTokens": .number(0)])])])])
        ])
        let rows = fleet.chartDays(daily, now: now, received: now)
        XCTAssertEqual(rows.count, 2)
        XCTAssertEqual(rows.first, prior)
        XCTAssertEqual(rows[1]["tokens"], .number(126064812))
        XCTAssertEqual(rows[1]["cost"], .number(69.18801))
        XCTAssertEqual(fleet.chartDays([prior], now: now, received: now), rows)
        XCTAssertEqual(fleet.chartDays(daily, device: "unknown", now: now, received: now), daily)
        XCTAssertEqual(fleet.chartDays(daily, now: now, received: now.addingTimeInterval(-3600)), daily)
        let scoped = fleet.chartDays(daily, device: "A", now: now, received: now)
        XCTAssertEqual(scoped[1]["tokens"], .number(0))
        XCTAssertEqual(scoped[1]["cost"], .null)
        let snapshot = Snapshot(fleet, money: Money(), hide: false, now: now)
        XCTAssertEqual(snapshot.trend[6], rows[1]["tokens"].count)
        XCTAssertEqual(snapshot.trend[5], 1000)
        XCTAssertEqual(ActivityGrid(days: rows, clock: FleetClock("Asia/Shanghai"), now: now).days.last?.tokens, snapshot.tokens)
        XCTAssertEqual(fleet["historyPreview"]["daily"].rows, daily)
    }

    @MainActor
    func testOnlyTokenRankingDisplaysTokenShares() {
        for sort in ["Input", "Output", "Cost"] {
            let ranking = UsageRanking(period, models: true, tool: "", sort: sort, search: "")
            XCTAssertTrue(ranking.rows.allSatisfy { $0.share == nil })
        }
        let partial = UsageRanking(period, models: true, tool: "", sort: "Input", search: "C")
        XCTAssertNil(partial.rows.first?.reading.count)
        XCTAssertNil(partial.rows.first?.bar(metric: "Input", money: Money()))
    }

    func testDisplayTimeQuotaAndCost() {
        let instant = "2026-12-19T05:37:17.942Z"
        XCTAssertNotNil(DisplayTime.parse(instant))
        XCTAssertNotNil(DisplayTime.parse("2026-12-19T05:37:17Z"))
        XCTAssertFalse(DisplayTime.local(instant).contains("T05:"))
        let window: Value = .map(["label": .string("Claude/GPT weekly"), "resetsAt": .string(instant)])
        XCTAssertEqual(window.quotaWindowName, "Claude/GPT " + tr("window.weekly"))
        XCTAssertTrue(window.quotaNote.contains(DisplayTime.local(instant)))
        XCTAssertEqual(Value.map(["kind": .string("session")]).quotaWindowName, tr("window.session"))
        XCTAssertTrue(remainingReading(100).contains(0.formatted(.percent)))
        XCTAssertTrue(remainingReading(99.99).contains(tr("Remaining")))
        XCTAssertFalse(remainingReading(99.99).contains("100"))
        let note = Value.map(["resetDescription": .string("You have hit your weekly limit, it refreshes in 6 hours, 16 minutes.")])
        XCTAssertTrue(note.quotaNote.contains(tr("Weekly limit reached")))
        XCTAssertFalse(note.quotaNote.contains("You have hit"))
        XCTAssertEqual(Money()(.number(69.18801)), Money()(.number(69.19)))
        XCTAssertNotEqual(Money()(.number(0.000012)), Money()(.number(0)))
    }
}
