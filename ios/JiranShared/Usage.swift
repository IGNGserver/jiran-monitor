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
    var account: String { first("accountLabel","accountName","accountEmail","accountKey","label","name","id") }
    var id: String { first("id","key","sessionId","model") }
    var severity: Double {
        let health = self["status"].text
        if !["","ok","healthy","success","active"].contains(health) { return 1000 }
        return self["windows"].rows.compactMap(\.percent).max() ?? -1
    }
    var quotas: [Value] {
        self["limits"]["providers"].rows.sorted { $0.severity > $1.severity }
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
    var amount: Decimal? { self["amountMinor"].decimal.map { $0/100 } ?? self["amount"].decimal }
    var monthly: Decimal {
        if self["kind"].text == "topup" {
            return self["topUps"].rows.compactMap(\.amount).reduce(0,+)
        }
        let charge = (amount ?? 0) / max(1,self["intervalCount"].decimal ?? 1)
        switch self["interval"].text {
        case "year","annual": return charge/12
        case "quarter": return charge/3
        case "week": return charge*52/12
        default: return charge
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
        return n.formatted(.currency(code: displayCode).precision(.fractionLength(2...6)))
    }
}

enum Scope: String, CaseIterable, Sendable {
    case today, yesterday, week, month, allTime, custom
    var range: Bool { self == .yesterday || self == .week || self == .custom }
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
