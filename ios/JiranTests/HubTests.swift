import XCTest
@testable import Jiran

final class HubTests: XCTestCase {
    @MainActor
    func testHubRoundTrip() async throws {
        guard let url = Bundle(for:HubTests.self).url(forResource:"Loopback",withExtension:"json") else {
            if ProcessInfo.processInfo.environment["CI"] != nil { XCTFail("Missing loopback fixture") }
            throw XCTSkip("Start scripts/ios-test-hub.cjs to run the Hub integration test")
        }
        let fixture = try JSONDecoder().decode(Value.self,from:Data(contentsOf:url))
        let port = try XCTUnwrap(fixture["port"].count)
        let hub = try await Hub.login("http://127.0.0.1:\(port)",secret:fixture["secret"].text,http:true)
        XCTAssertFalse(hub.connection.legacy)
        let stats = try await hub.summary()
        XCTAssertEqual(stats["periods"]["allTime"]["totalTokens"].count,321)
        let sessions = try await hub.call("sessions",query:["period":"allTime","client":"codex","limit":"10"])
        XCTAssertEqual(sessions["sessions"].rows.first?["sessionId"].text,"sample")
        let projects = ProjectRanking(stats["periods"]["today"], tool: "codex", search: "", cost: false)
        let project = try XCTUnwrap(projects.rows.first)
        XCTAssertEqual(project.name, "C++ Demo")
        let query = SessionQuery(scope: .today, client: "codex", project: project.name, search: "C++")
        let matching = try await hub.call("sessions", query: query.parameters(cursor: ""))
        XCTAssertEqual(matching["sessions"].rows.map(\.sessionTitle), ["C++ Demo"])
        let detail = try await hub.call("devices/test-mac")
        XCTAssertEqual(detail["device"].deviceID,"test-mac")
        let model = try Hub.segment("example/demo")
        let price = try PriceDraft(.null).payload()
        _ = try await hub.call("pricing/"+model,"PUT",price)
        let prices = try await hub.call("pricing")
        XCTAssertTrue(prices["pricing"].rows.contains { $0["model"].text == "example/demo" })
        let ledger = try await hub.call("subscriptions")
        let row = try LedgerDraft(.map(["provider":.string("codex"),"startDate":.string("2026-03-01")])).value()
        let body = Value.map(["subscriptions":.list([row]),"baseUpdatedAt":ledger["updatedAt"]])
        _ = try await hub.call("subscriptions","PUT",body)
        let saved = try await hub.call("subscriptions")
        XCTAssertEqual(saved["subscriptions"].rows.first?["provider"].text,"codex")
        do {
            _ = try await hub.call("subscriptions","PUT",body)
            XCTFail("Stale ledger accepted")
        } catch Failure.http(409,_) {}
        _ = try await hub.call("devices/test-mac/rename","POST",.map(["deviceId":.string("renamed")]))
        let renamed = try await hub.summary()
        XCTAssertEqual(renamed.devices.first?.deviceID,"renamed")
        _ = try await hub.call("auth/session","DELETE")
        do {
            _ = try await hub.summary()
            XCTFail("Revoked session accepted")
        } catch Failure.http(401,_) {}
    }
}
