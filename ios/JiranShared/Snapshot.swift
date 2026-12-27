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
    let models: [String]
    let trend: [Int64?]
    let quotas: [Quota]
    let online: Int
    let total: Int
    let money: Money
    let minutes: Int
    // Older widgets require a string. Accept old, missing or null values
    // when reading, and always publish a neutral value for those widgets.
    let accent: String?
    let appearance: String

    init(_ stats: Value, money: Money, hide: Bool, now: Date = .now,
         minutes: Int = 30, appearance: String = "system") {
        timestamp = now
        let z = stats["fleetTimeZone"].text
        zone = z
        let clock = FleetClock(z)
        let period = stats["periods"]["today"]
        tokens = period["totalTokens"].count ?? 0
        cost = hide ? nil : period["costUsd"].decimal
        models = period["models"].ranked.prefix(5).map { $0 + "  " + period["models"][$0].formatted }
        let days = stats["historyPreview"]["daily"].rows
        trend = (-6...0).map { offset in
            let key = clock.day(clock.calendar.date(byAdding:.day,value:offset,to:now)!)
            return offset == 0 ? period["totalTokens"].count : days.first { $0["date"].text == key }?["tokens"].count
        }
        quotas = stats.quotas.prefix(4).map { p in
            let window = DisplayFormat.meteredWindows(p).max { ($0.percent ?? -1) < ($1.percent ?? -1) }
                ?? p["windows"].rows.max { ($0.percent ?? -1) < ($1.percent ?? -1) }
                ?? .null
            let remaining = window.percent.map { min(100, max(0, 100 - $0)) }
            let providerName = DisplayFormat.providerName(p["provider"].text)
            let label = p["accountLabel"].text.trimmingCharacters(in: .whitespacesAndNewlines)
            let title = [providerName, label].filter { !$0.isEmpty }.joined(separator: " · ")
            let status = DisplayFormat.limitStatus(remainingPercent: remaining, providerStatus: p["status"].text).label
            return Quota(title: title, usage: window.percent, status: status)
        }
        online = stats.onlineCount
        total = stats.devices.count
        self.money = money
        self.minutes = minutes
        accent = "system"
        self.appearance = appearance
    }
    func stale(_ now: Date) -> Bool {
        let clock = FleetClock(zone)
        return clock.day(now) != clock.day(timestamp) || now.timeIntervalSince(timestamp) >= Double(minutes*120)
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
