import Foundation

// Only display data crosses the app group boundary. No Hub URL, token, history
// document, session identifiers or provider credentials are written here.
struct Snapshot: Codable, Sendable {
    struct Quota: Codable, Sendable {
        let title: String
        let usage: Double?
        let status: String
    }
    let timestamp: Date
    let zone: String
    let tokens: Int64
    let cost: Decimal?
    let costHidden: Bool?
    let models: [String]
    let trend: [Int64?]
    let quotas: [Quota]
    let online: Int
    let total: Int
    let money: Money
    let minutes: Int
    let accent: String
    let appearance: String

    init(_ stats: Value, money: Money, hide: Bool, now: Date = .now,
         minutes: Int = 30, accent: String = "system", appearance: String = "system",
         serviceName: (String) -> String = { $0 }) {
        timestamp = now
        let z = stats["fleetTimeZone"].text
        zone = z
        let clock = FleetClock(z)
        let period = stats["periods"]["today"]
        tokens = period["totalTokens"].count ?? 0
        costHidden = hide
        cost = hide ? nil : period["costUsd"].decimal
        models = period["models"].ranked.prefix(5).map { $0 + "  " + period["models"][$0].formatted }
        let days = stats.chartDays(stats["historyPreview"]["daily"].rows, now: now, received: now)
        trend = (-6...0).map { offset in
            let key = clock.day(clock.calendar.date(byAdding:.day,value:offset,to:now)!)
            return days.first { $0["date"].text == key }?["tokens"].count
        }
        quotas = stats.quotas.prefix(4).map { p in
            let window = p["windows"].rows.max { ($0.percent ?? -1) < ($1.percent ?? -1) } ?? .null
            let service = serviceName(p["provider"].text)
            let label = p["accountLabel"].text.trimmingCharacters(in: .whitespacesAndNewlines)
            let privateFields = ["accountKey", "accountId", "accountEmail"].map {
                p[$0].text.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            let excluded = label.contains("@") || (privateFields + [service]).contains {
                $0.caseInsensitiveCompare(label) == .orderedSame
            }
            let title = [service, excluded ? "" : label].filter { !$0.isEmpty }.joined(separator: " ")
            return Quota(title: title, usage: window.percent, status: p["status"].text)
        }
        online = stats.onlineCount
        total = stats.devices.count
        self.money = money
        self.minutes = min(180, max(15, minutes))
        self.accent = accent
        self.appearance = appearance
    }
    // A preference change must not attach a new date to yesterday's totals.
    // Calendar boundaries are in the Hub's zone, including short and long days.
    var expiry: Date {
        let calendar = FleetClock(zone).calendar
        let nextDay = calendar.dateInterval(of: .day, for: timestamp)?.end ?? .distantFuture
        let maxAge = Double(min(180, max(15, minutes))) * 120
        return min(nextDay, timestamp.addingTimeInterval(maxAge))
    }

    func stale(_ now: Date) -> Bool {
        now >= expiry || (now < timestamp && FleetClock(zone).day(now) != FleetClock(zone).day(timestamp))
    }

    static var file: URL? {
        guard let id = Bundle.main.object(forInfoDictionaryKey:"JiranAppGroup") as? String,
              !id.isEmpty else { return nil }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier:id)?.appendingPathComponent("usage.json")
    }
    static func read() -> Snapshot? {
        guard let file, let data = try? Data(contentsOf:file) else { return nil }
        return try? JSONDecoder().decode(Self.self,from:data)
    }
    static func clear() { if let file { try? FileManager.default.removeItem(at:file) } }
    func save() throws {
        guard let file = Self.file else { throw CocoaError(.fileNoSuchFile) }
        try JSONEncoder().encode(self).write(to:file,options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])
    }
}
