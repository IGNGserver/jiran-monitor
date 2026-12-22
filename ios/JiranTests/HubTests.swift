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
        let detail = try await hub.call("devices/test-mac")
        XCTAssertEqual(detail["device"].deviceID,"test-mac")
        let model = "example/demo"
        var draft = PriceDraft(.null)
        draft.model = model
        draft.deviceId = "test-mac"
        draft.client = "codex"
        draft.provider = "openai"
        draft.values = ["1.25","10","0.125","0"]
        var body = try draft.payload().dict
        for key in ["model","deviceId","client","provider"] { body[key] = .string(draft.scope.query[key] ?? "") }
        _ = try await hub.call("pricing","PUT",.map(body))
        let prices = try await hub.call("pricing")
        XCTAssertTrue(prices["pricing"].rows.contains {
            $0["model"].text == model && $0["deviceId"].text == "test-mac" &&
            $0["client"].text == "codex" && $0["provider"].text == "openai" &&
            $0["inputPricePerMillion"] == .number(1.25)
        })
        let query = ["model": model, "deviceId": "test-mac", "client": "codex", "provider": "openai"]
        let deleted = try await hub.call("pricing","DELETE",nil,query:query)
        XCTAssertTrue(deleted["deleted"].yes)
        let remaining = try await hub.call("pricing")
        XCTAssertFalse(remaining["pricing"].rows.contains {
            $0["model"].text == model && $0["deviceId"].text == "test-mac" &&
            $0["client"].text == "codex" && $0["provider"].text == "openai"
        })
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
