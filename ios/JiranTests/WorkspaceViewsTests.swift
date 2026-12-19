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
