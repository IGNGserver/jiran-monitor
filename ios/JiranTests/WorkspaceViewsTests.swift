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
