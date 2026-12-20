import Foundation

// Match views to a reporting account across streaming reorders. Repeated or
// missing identities are still separate rows. The handle never becomes UI text.
struct QuotaAccount: Identifiable {
    struct ID: Hashable {
        let service: String
        let handle: String
        let occurrence: Int
    }

    let id: ID
    let number: Int?
    let provider: Value

    static func rows(_ providers: [Value]) -> [Self] {
        var counts = [ID: Int]()
        return providers.enumerated().map { index, provider in
            let service = provider["provider"].text
            let handle = provider.first("accountId", "accountKey", "accountEmail", "accountName", "accountLabel")
            let first = ID(service: service, handle: handle, occurrence: 0)
            let occurrence = counts[first, default: 0]
            counts[first] = occurrence + 1
            return Self(id: ID(service: service, handle: handle, occurrence: occurrence),
                        number: providers.count > 1 ? index + 1 : nil, provider: provider)
        }
    }
}

// The Hub may interleave several model pools, or reverse the windows as
// usage changes. Compare like periods within the same pool, in reading order.
struct QuotaComparison {
    let pool: String
    let first: Value
    let weekly: Value?

    // A named pair already shows the pool above both columns. Derive each
    // period once, including legacy labels without an explicit kind.
    var firstTitle: String {
        guard !pool.isEmpty else { return first.quotaWindowName }
        let suffix = Period.suffix(first["label"].text)
        let fiveHour = ["5-hour", "5h"]
        return tr(fiveHour.contains(suffix) || fiveHour.contains(Period.kind(first))
                  ? "window.5-hour" : "window.session")
    }

    static func rows(_ windows: [Value]) -> [Self] {
        let keys = windows.map(Period.init)
        var consumed = Set<Int>()
        var rows = [Self]()
        for index in windows.indices where !consumed.contains(index) {
            guard let key = keys[index],
                  let match = windows.indices.first(where: {
                      $0 > index && !consumed.contains($0) && keys[$0] == key.other
                  }) else {
                rows.append(Self(pool: "", first: windows[index], weekly: nil))
                continue
            }
            consumed.insert(match)
            rows.append(Self(pool: key.pool, first: windows[key.weekly ? match : index],
                             weekly: windows[key.weekly ? index : match]))
        }
        return rows
    }

    private struct Period: Equatable {
        let pool: String
        let weekly: Bool
        var other: Self { Self(pool: pool, weekly: !weekly) }

        private init(pool: String, weekly: Bool) {
            self.pool = pool
            self.weekly = weekly
        }

        static func kind(_ window: Value) -> String {
            window["kind"].text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        }

        static func suffix(_ label: String) -> String {
            label.split(whereSeparator: \.isWhitespace).last?.lowercased() ?? ""
        }

        init?(_ window: Value) {
            let kind = Self.kind(window)
            guard ["", "session", "weekly", "5-hour", "5h"].contains(kind) else { return nil }
            let label = window["label"].text.trimmingCharacters(in: .whitespacesAndNewlines)
            let suffix = Self.suffix(label)
            let known = ["session", "5-hour", "5h", "weekly"].contains(suffix)
            guard !kind.isEmpty || known else { return nil }
            let cadence = kind.isEmpty ? suffix : kind
            guard !known || (cadence == "weekly") == (suffix == "weekly") else { return nil }
            let name = known ? String(label.dropLast(suffix.count)) : label
            self.init(pool: name.trimmingCharacters(in: .whitespacesAndNewlines), weekly: cadence == "weekly")
        }
    }
}

// Width inside the group box, after the system sidebar and margins. Reflow
// by content size, so a narrow window gets the same treatment on any device.
enum QuotaColumns {
    case stacked, paired, full, spacious

    init(width: CGFloat, scale: CGFloat, accessibility: Bool) {
        guard !accessibility else { self = .stacked; return }
        switch width / max(1, scale) {
        case 960...: self = .spacious
        case 756...: self = .full
        case 604...: self = .paired
        default: self = .stacked
        }
    }

    var hasDetailsColumn: Bool { self == .full || self == .spacious }
}
