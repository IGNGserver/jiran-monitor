import Foundation

// Only display data crosses the app group boundary. No Hub URL, token, history
// document, session identifiers or provider credentials are written here.
struct Snapshot: Codable, Sendable {
    struct Quota: Codable, Sendable {
        let title: String
        let usage: Double?
        let status: String
        // Additive fields keep pre-report snapshots readable.
        let sourceName: String?
        let absolute: String?
        let staleAt: Date?
        let expiresAt: Date?
        let unavailable: Bool?

        func warning(at now: Date) -> String? {
            if unavailable == true { return tr("limit.status.error") }
            if let staleAt, now >= staleAt { return tr("limit.status.stale") }
            return nil
        }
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
        quotas = stats.quotas(at: now).prefix(4).map { row in
            let p = row.value
            let window = DisplayFormat.meteredWindows(p).max { ($0.percent ?? -1) < ($1.percent ?? -1) }
                ?? p["windows"].rows.max { ($0.percent ?? -1) < ($1.percent ?? -1) }
                ?? .null
            let providerName = DisplayFormat.providerName(p["provider"].text)
            let label = (row.reported ? p.first("displayName", "accountName", "accountLabel") : p.first("displayName", "accountLabel"))
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let title = label.isEmpty || label == providerName ? providerName : providerName + " · " + label
            return Quota(title: title, usage: window.percent, status: row.status.label,
                         sourceName: row.reported ? row.sourceName : nil,
                         absolute: hide && p["balance"]["amount"] != .null ? nil : DisplayFormat.absoluteQuota(p),
                         staleAt: row.stale ? now : row.staleAt, expiresAt: row.expiresAt,
                         unavailable: row.unavailable)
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
    func visibleQuotas(at now: Date) -> [Quota] {
        quotas.filter { ($0.expiresAt ?? .distantFuture) > now }
    }
    func quotaTransitions(after now: Date) -> [Date] {
        let dates = quotas.flatMap { [$0.staleAt, $0.expiresAt] }.compactMap { $0 }
        return Set(dates.filter { now < $0 && !stale($0) }).sorted()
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
