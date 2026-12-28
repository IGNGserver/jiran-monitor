import Foundation

func tr(_ key: String) -> String { NSLocalizedString(key, comment: "") }

// The Hub has open provider schemas. Retain unknown fields (including nulls) on
// read/modify/write, and never bridge counters through an IEEE double.
indirect enum Value: Codable, Sendable, Equatable {
    case null, string(String), number(Decimal), flag(Bool), list([Value]), map([String:Value])
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .flag(b) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let n = try? c.decode(Decimal.self) { self = .number(n) }
        else if let rows = try? c.decode([Value].self) { self = .list(rows) }
        else { self = .map(try c.decode([String:Value].self)) }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .number(let n): try c.encode(n)
        case .string(let s): try c.encode(s)
        case .flag(let b): try c.encode(b)
        case .list(let rows): try c.encode(rows)
        case .map(let fields): try c.encode(fields)
        }
    }
    var dict: [String:Value] { if case let .map(x) = self { return x }; return [:] }
    var rows: [Value] { if case let .list(x) = self { return x }; return [] }
    var text: String { if case let .string(x) = self { return x }; return "" }
    var decimal: Decimal? { if case let .number(x) = self { return x }; return nil }
    var count: Int64? { decimal.map { NSDecimalNumber(decimal: $0).int64Value } }
    var double: Double? { decimal.map { NSDecimalNumber(decimal: $0).doubleValue } }
    var yes: Bool { self == .flag(true) }
    var formatted: String { count?.formatted() ?? "—" }
    subscript(_ key: String) -> Value {
        get { dict[key] ?? .null }
        set { var d = dict; d[key] = newValue; self = .map(d) }
    }
    func first(_ keys: String...) -> String {
        keys.lazy.map { self[$0].text }.first { !$0.isEmpty } ?? ""
    }
    var ranked: [String] {
        let fields = dict
        return fields.keys.sorted {
            let a = fields[$0]?.count, b = fields[$1]?.count
            return a == b ? $0 < $1 : (a ?? -1) > (b ?? -1)
        }
    }
    var percent: Double? {
        if let n = self["usedPercent"].double { return n }
        if let n = self["remainingPercent"].double { return 100-n }
        guard let limit = self["limit"].double, limit > 0 else { return nil }
        return (self["used"].double ?? self["remaining"].double.map { limit-$0 }).map { 100*$0/limit }
    }
    var id: String { first("id","key","sessionId","model") }
    private var reportStatus: QuotaStatus { QuotaStatus(code: self["status"].text, stale: self["stale"].yes) }
    var quotaNeedsAttention: Bool { reportStatus.needsAttention }
    var quotaStatus: String { reportStatus.label }
    var severity: Double {
        if quotaNeedsAttention { return 1000 }
        return self["windows"].rows.compactMap(\.percent).max() ?? -1
    }
    var quotas: [Value] { quotas(at: .now).map(\.value) }
    func quotas(at now: Date) -> [QuotaReading] {
        self["limits"]["providers"].rows.enumerated().compactMap { index, value in
            let row = QuotaReading(value, index: index, now: now)
            if let expiry = row.expiresAt, expiry <= now { return nil }
            return row
        }.sorted {
            if $0.priority != $1.priority { return $0.priority > $1.priority }
            return $0.id < $1.id
        }
    }
    var devices: [Value] { self["devices"].rows }
    // A reporting device can still be waiting for activity or missing every client.
    var connectionLabel: String {
        if self["stale"].yes { return "Offline" }
        let states = self["clientStatus"].dict.values.map {
            $0.text.trimmingCharacters(in:.whitespacesAndNewlines).lowercased()
        }.filter { !$0.isEmpty }
        if !states.isEmpty && states.allSatisfy({ $0 == "missing" }) { return "No clients found" }
        if !states.contains("active") && states.contains("waiting") { return "Waiting for activity" }
        return "Online"
    }
    var onlineCount: Int { devices.filter { $0.connectionLabel == "Online" }.count }
    var deviceID: String { self["deviceId"].text }
    var name: String { first("hostname","deviceName","deviceId") }
    var validStats: Bool { self["periods"]["today"]["totalTokens"].count != nil }
}

// Keep Hub identity separate from labels. Renaming an external source does
// not move expansion state or the current selection to a different account.
struct QuotaReading: Identifiable, Sendable {
    static let managed = "managed"
    let id: String
    let value: Value
    let sourceID: String
    let sourceName: String
    let staleAt: Date?
    let expiresAt: Date?
    let stale: Bool
    let priority: Double
    var provider: String { value["provider"].text }
    var reported: Bool { sourceID != Self.managed }
    var unavailable: Bool { reported && value["status"].text == "unavailable" }

    init(_ value: Value, index: Int = 0, now: Date = .now) {
        self.value = value
        id = DisplayFormat.limitAccountIdentity(value, index: index)
        let report = value["reporting"]
        let external = !report["sourceId"].text.isEmpty
        sourceID = external ? report["sourceId"].text : Self.managed
        sourceName = external ? report["sourceName"].text : tr("limit.managed")
        staleAt = DisplayFormat.parseISO(report["staleAt"].text)
        expiresAt = DisplayFormat.parseISO(report["expiresAt"].text)
        stale = external && (value["stale"].yes || value["status"].text == "unavailable" || (staleAt.map { $0 <= now } ?? false))
        priority = stale ? -2 : value.severity
    }

    var status: QuotaStatusInfo {
        if unavailable { return QuotaStatusInfo(label: tr("limit.status.error"), tone: .neutral) }
        if stale { return QuotaStatusInfo(label: tr("limit.status.stale"), tone: .neutral) }
        let remaining = DisplayFormat.headlineRemaining(value)
        if remaining == nil, value["status"].text == "ok", DisplayFormat.absoluteQuota(value) != nil {
            return QuotaStatusInfo(label: tr("limit.status.current"), tone: .neutral)
        }
        return DisplayFormat.limitStatus(remainingPercent: remaining, providerStatus: value["status"].text)
    }
}

struct QuotaGroups {
    struct Source: Identifiable {
        let id: String
        let name: String
    }
    struct Group: Identifiable {
        let source: Source
        let rows: [QuotaReading]
        var id: String { source.id }
    }
    struct Provider: Identifiable {
        let id: String
        let groups: [Group]
    }
    let sources: [Source]
    let providers: [String]
    let sections: [Provider]
    let source: String
    let provider: String
    let hasReports: Bool

    init(_ rows: [QuotaReading], source: String, provider: String) {
        var names: [String: String] = [:]
        var order: [String] = []
        for row in rows {
            names[row.sourceID] = row.sourceName
            if !order.contains(row.provider) { order.append(row.provider) }
        }
        providers = order
        let options = names.map { Source(id: $0.key, name: $0.value) }.sorted {
            if $0.id == QuotaReading.managed || $1.id == QuotaReading.managed {
                return $0.id != $1.id && $0.id == QuotaReading.managed
            }
            let comparison = $0.name.localizedStandardCompare($1.name)
            return comparison == .orderedSame ? $0.id < $1.id : comparison == .orderedAscending
        }
        sources = options
        hasReports = names.keys.contains { $0 != QuotaReading.managed }
        let selectedSource = hasReports && names[source] != nil ? source : ""
        let selectedProvider = hasReports && order.contains(provider) ? provider : ""
        self.source = selectedSource
        self.provider = selectedProvider
        let filtered = rows.filter {
            (selectedSource.isEmpty || $0.sourceID == selectedSource) &&
                (selectedProvider.isEmpty || $0.provider == selectedProvider)
        }
        let byProvider = Dictionary(grouping: filtered, by: \.provider)
        sections = order.compactMap { id in
            guard let matches = byProvider[id] else { return nil }
            let bySource = Dictionary(grouping: matches, by: \.sourceID)
            return Provider(id: id, groups: options.compactMap { source in
                bySource[source.id].map { Group(source: source, rows: $0) }
            })
        }
    }
}

struct Money: Codable, Sendable {
    var code = "USD"
    var rate: Decimal? = nil
    private var converted: Bool { code != "USD" && (rate ?? 0) > 0 }
    var displayCode: String { converted ? code : "USD" }
    func convert(_ value: Value) -> Decimal? {
        value.decimal.map { $0 * (converted ? (rate ?? 1) : 1) }
    }
    func callAsFunction(_ value: Value) -> String {
        guard let n = convert(value) else { return "—" }
        let digits = abs(n) >= 0.1 ? 2 : abs(n) >= 0.01 ? 4 : 6
        let style = Decimal.FormatStyle.Currency(code: displayCode).precision(.fractionLength(2...digits))
        if n > 0 && n < 0.000001 { return "<" + Decimal(0.000001).formatted(style) }
        return n.formatted(style)
    }
}

enum Scope: String, CaseIterable, Sendable {
    case today, yesterday, week, month, allTime, custom
    var range: Bool { self == .yesterday || self == .week || self == .custom }
    static let presets = allCases.filter { $0 != .custom }
    static let fixed = allCases.filter { !$0.range }
}
struct FleetClock {
    let calendar: Calendar
    init(_ zone: String) {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: zone) ?? .current
        calendar = cal
    }
    func day(_ date: Date) -> String {
        let c = calendar.dateComponents([.year,.month,.day], from: date)
        return String(format:"%04d-%02d-%02d",c.year!,c.month!,c.day!)
    }
    func bounds(_ scope: Scope, now: Date, start: Date, end: Date) -> [String:String] {
        let today = calendar.startOfDay(for: now)
        let lower: Date, last: Date
        switch scope {
        case .yesterday:
            lower = calendar.date(byAdding:.day,value:-1,to:today)!
            last = lower
        case .week:
            let delta = (calendar.component(.weekday,from:today) + 5) % 7
            lower = calendar.date(byAdding:.day,value:-delta,to:today)!
            last = today
        case .custom:
            lower = calendar.startOfDay(for:start)
            last = calendar.startOfDay(for:end)
        default: return [:]
        }
        let upper = calendar.date(byAdding:.day,value:1,to:last)!
        return ["startDate":day(lower),"endDate":day(last),"from":lower.ISO8601Format(),
                "to":upper.ISO8601Format(),"startHour":"0","endHour":"23","tz":calendar.timeZone.identifier]
    }
}

struct RangeResult {
    let scope: Scope
    let query: [String:String]
    let value: Value
    func resolve(_ selection: Scope, _ current: [String:String]) -> Value {
        guard scope == selection, query == current, selection.range else { return .null }
        for field in ["startDate","endDate"] where !value[field].text.isEmpty && value[field].text != current[field] { return .null }
        return value
    }
}

// Round the reported value, not a truncated binary approximation. Neither
// end of the meter should be reached by rounding a nonzero remainder away.
func quotaPercent(_ percent: Double) -> String {
    if percent > 0 && percent < 0.1 {
        return "<" + 0.001.formatted(.percent.precision(.fractionLength(1)))
    }
    let value = percent < 100 ? min(99.9, percent) : percent
    return (value / 100).formatted(.percent.precision(.fractionLength(0...1)))
}

// The Hub and existing widget snapshots store usage. Invert it only for display.
func quotaRemaining(_ used: Double) -> Double {
    max(0, min(100, 100 - used))
}

func remainingReading(_ used: Double) -> String {
    tr("Remaining") + " " + quotaPercent(quotaRemaining(used))
}

enum DisplayTime {
    static func parse(_ value: String) -> Date? {
        (try? Date(value, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
            ?? (try? Date(value, strategy: .iso8601))
    }

    static func quotaTime(_ date: Date, now: Date = .now) -> String {
        let calendar = Calendar.current
        if calendar.isDate(date, inSameDayAs: now) {
            return date.formatted(date: .omitted, time: .shortened)
        }
        if calendar.isDate(date, equalTo: now, toGranularity: .year) {
            return date.formatted(.dateTime.month().day().hour().minute())
        }
        return date.formatted(date: .abbreviated, time: .shortened)
    }

    static func local(_ value: String) -> String {
        guard let date = parse(value) else { return value.isEmpty ? "—" : value }
        return date.formatted(date: .abbreviated, time: .shortened)
    }
}

extension Value {
    // Use the Hub day of the received frame, never the selected ranking period.
    // After midnight, wait for a new frame before attributing usage to the new day.
    func chartDays(_ archived: [Value], device: String = "", now: Date, received: Date?) -> [Value] {
        let clock = FleetClock(self["fleetTimeZone"].text)
        let key = clock.day(now)
        guard let received, clock.day(received) == key else { return archived }
        let source = device.isEmpty ? self : devices.first { $0.deviceID == device } ?? .null
        let today = source["periods"]["today"]
        let reportedDay = source["periodWindows"]["today"]["key"].text.prefix(10)
        guard today["totalTokens"].decimal != nil, reportedDay.isEmpty || reportedDay == key else { return archived }
        var days = archived
        let index = days.lastIndex { $0["date"].text == key }
        var row = index.map { days[$0] } ?? .map(["date": .string(key)])
        row["tokens"] = today["totalTokens"]
        row["cost"] = today["costUsd"]
        if let index { days[index] = row }
        else { days.insert(row, at: days.firstIndex { $0["date"].text > key } ?? days.endIndex) }
        return days
    }

    var quotaWindowName: String {
        let label = first("label", "kind").trimmingCharacters(in: .whitespacesAndNewlines)
        if label.lowercased() == "balance" { return tr("Balance") }
        if label.lowercased() == "credits" { return tr("Credits") }
        for suffix in ["weekly", "monthly", "daily", "session", "5-hour", "5h", "named"] {
            if label.lowercased() == suffix || label.lowercased().hasSuffix(" " + suffix) {
                let prefix = String(label.dropLast(suffix.count))
                return prefix + tr("window." + (suffix == "5h" ? "5-hour" : suffix))
            }
        }
        return label.isEmpty ? tr("Quota") : label
    }

    var quotaNote: String {
        if let date = DisplayTime.parse(self["resetsAt"].text) {
            return tr("Resets") + " · " + date.formatted(date: .abbreviated, time: .shortened)
        }
        let message = first("resetDescription", "detail")
        if DisplayTime.parse(message) != nil { return tr("Resets") + " · " + DisplayTime.local(message) }
        let lower = message.lowercased()
        if lower.contains("5-hour limit does not currently apply") { return tr("Five hour limit inactive") }
        if lower.contains("weekly limit") && (lower.contains("refresh") || lower.contains("reset")) {
            let label = lower.contains("hit your weekly limit") ? tr("Weekly limit reached") : tr("Weekly reset")
            let parts = lower.matches(of: #/([0-9]+)\s+(day|hour|minute|second)s?/#)
            let units = ["day": 86400, "hour": 3600, "minute": 60, "second": 1]
            let seconds = parts.reduce(0) { sum, match in
                sum + min(366, Int(match.1) ?? 0) * (units[String(match.2)] ?? 0)
            }
            guard seconds > 0 else { return label }
            return label + " · " + tr("Reset in") + " " + Duration.seconds(seconds)
                .formatted(.units(allowed: [.days, .hours, .minutes, .seconds], width: .abbreviated, maximumUnitCount: 2))
        }
        return message
    }
}
