import Foundation

// Only display data crosses the app group boundary. No Hub URL, token, history
// document, session identifiers or provider credentials are written here.
struct Snapshot: Codable, Sendable {
    struct Quota: Codable, Sendable {
        let title: String
        let duplicateNumber: Int?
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
        let rawStatus: String?
        let stale: Bool?
        let period: String?
        let resetsAt: Date?

        var displayTitle: String {
            title + (duplicateNumber.map { " #" + $0.formatted() } ?? "")
        }
        var reportStatus: QuotaStatus { QuotaStatus(code: rawStatus ?? status, stale: stale == true) }
        var reading: String {
            let state = reportStatus
            guard let usage else { return state.label.isEmpty ? tr("No data") : state.label }
            let value = remainingReading(usage)
            return state.needsAttention ? state.label + " · " + value : value
        }

        func detail(at date: Date) -> String {
            guard usage != nil else { return "" }
            if reportStatus.needsAttention { return reportStatus.label }
            let period = period.map { tr("window." + $0) } ?? ""
            guard let resetsAt, resetsAt > date else { return period }
            return [period, tr("Resets") + " " + DisplayTime.quotaTime(resetsAt, now: date)]
                .filter { !$0.isEmpty }.joined(separator: " · ")
        }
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
    let accent: String?
    let navigationAccent: String?
    let appearance: String

    // Use the same conversion as the full reading. Smaller amounts retain
    // their fractional precision even when the surrounding text is large.
    var compactCost: String? {
        guard costHidden != true, let cost, let value = money.convert(.number(cost)),
              abs(value) >= 10_000 else { return nil }
        if #available(iOS 18, *) {
            let style = Decimal.FormatStyle.Currency(code: money.displayCode)
                .notation(.compactName).precision(.significantDigits(3))
            return "≈" + value.formatted(style)
        }
        let amount = value.formatted(.number.notation(.compactName).precision(.significantDigits(3)))
        return "≈" + money.displayCode + " " + amount
    }

    init(_ stats: Value, money: Money, hide: Bool, now: Date = .now,
         minutes: Int = 30, accent: String = "jiran", appearance: String = "system",
         serviceName: ((String) -> String)? = nil) {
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
        let readings = stats.quotas(at: now)
        quotas = zip(readings, QuotaAccount.rows(readings.map(\.value), serviceName: serviceName ?? DisplayFormat.providerName)).prefix(4).map { row, account in
            let p = account.provider
            let window = DisplayFormat.meteredWindows(p).max { ($0.percent ?? -1) < ($1.percent ?? -1) } ?? p["windows"].rows.max { ($0.percent ?? -1) < ($1.percent ?? -1) } ?? .null
            // Only share a known cadence and a parsed date. Free-form provider
            // labels and reset descriptions can contain account information.
            let kind = window["kind"].text.lowercased()
            let period = ["session", "weekly", "monthly", "daily", "5-hour"].contains(kind) ? kind : nil
            let name = DisplayFormat.providerName(p["provider"].text)
            let title = serviceName == nil && account.publicTitle.hasPrefix(name + " ")
                ? name + " · " + account.publicTitle.dropFirst(name.count + 1) : account.publicTitle
            return Quota(title: title, duplicateNumber: account.duplicateNumber,
                         usage: window.percent, status: row.status.label,
                         sourceName: row.reported ? row.sourceName : nil,
                         absolute: hide && p["balance"]["amount"] != .null ? nil : DisplayFormat.absoluteQuota(p),
                         staleAt: row.stale ? now : row.staleAt, expiresAt: row.expiresAt,
                         unavailable: row.unavailable, rawStatus: p["status"].text, stale: p["stale"].yes,
                         period: period, resetsAt: DisplayTime.parse(window["resetsAt"].text))
        }
        online = stats.onlineCount
        total = stats.devices.count
        self.money = money
        self.minutes = min(180, max(15, minutes))
        self.accent = "system"
        navigationAccent = accent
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

    func visibleQuotas(at now: Date) -> [Quota] {
        quotas.filter { ($0.expiresAt ?? .distantFuture) > now }
    }
    func quotaTransitions(after now: Date) -> [Date] {
        let dates = quotas.flatMap { [$0.staleAt, $0.expiresAt] }.compactMap { $0 }
        return Set(dates.filter { now < $0 && !stale($0) }).sorted()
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
