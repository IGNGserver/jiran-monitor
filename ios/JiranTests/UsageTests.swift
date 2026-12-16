import XCTest
@testable import Jiran

final class UsageTests: XCTestCase {
    func testMondayWeekBounds() {
        let zone = FleetClock("UTC")
        let c = zone.calendar
        let monday = c.date(from: DateComponents(year: 2026, month: 12, day: 14, hour: 12))!
        let q = zone.bounds(.week, now: monday, start: monday, end: monday)
        XCTAssertEqual(q["startDate"], "2026-12-14")
        XCTAssertEqual(q["endDate"], "2026-12-14")
    }
    func testRangeCannotResolveIntoAnotherTab() {
        let answer = Value.map(["startDate":.string("2026-12-14"),"endDate":.string("2026-12-14")])
        let r = RangeResult(scope:.week, query:["startDate":"2026-12-14","endDate":"2026-12-14"], value:answer)
        XCTAssertEqual(r.resolve(.today, r.query), .null)
        XCTAssertEqual(r.resolve(.week, ["startDate":"2026-12-15","endDate":"2026-12-15"]), .null)
    }
    func testUnknownCountersAreNotZero() {
        let p = Value.map(["totalTokens":.number(Decimal(20)), "modelOutputs":.map(["m":.number(Decimal(3))])])
        XCTAssertEqual(p.mix("m")[0], .null)
    }
}

extension UsageTests {
    func testLedgerRetainsBindingAndValidatesDates() throws {
        let input = Value.map(["id":.string("x"),"provider":.string("codex"),"startDate":.string("2026-02-28"),
                               "amountMinor":.number(1234),"binding":.map(["accountKey":.string("a")])])
        var draft = LedgerDraft(input)
        let saved = try draft.value()
        XCTAssertEqual(saved["binding"]["accountKey"],.string("a"))
        XCTAssertEqual(saved["amountMinor"],.number(1234))
        draft.start = "2026-02-29"
        XCTAssertThrowsError(try draft.value())
        draft.start = "2026-03-01"
        draft.amount = "1.2"
        XCTAssertThrowsError(try draft.value())
    }

    func testPricesRequireFourNonnegativeNumbers() throws {
        var draft = PriceDraft(.null)
        draft.values = ["0.125","1","0","3,2"]
        let prices = try draft.payload()
        XCTAssertEqual(prices.dict.count,4)
        XCTAssertEqual(prices["cacheWritePricePerMillion"],.number(3.2))
        draft.values[0] = "-1"
        XCTAssertThrowsError(try draft.payload())
        draft.values[0] = "3abc"
        XCTAssertThrowsError(try draft.payload())
    }
}
