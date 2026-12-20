import Foundation

// Ledger dates are calendar days. Use one Gregorian calendar for the picker,
// month arithmetic, and formatting, without converting them to local instants.
enum LedgerDay {
    static let clock = FleetClock("UTC")

    static func parse(_ value: String) -> Date? {
        guard value.utf8.count == 10,
              let day = try? Date(value + "T00:00:00Z", strategy: .iso8601),
              clock.day(day) == value else { return nil }
        return day
    }
}

struct SubscriptionSchedule {
    let start: Date?
    let renewal: Date?
    let end: Date?
    let latestTopUp: Date?

    init(_ row: Value, today: String) {
        if row["kind"].text == "topup" {
            latestTopUp = row["topUps"].rows.compactMap { LedgerDay.parse($0["date"].text) }.max()
            start = nil
            renewal = nil
            end = nil
            return
        }
        latestTopUp = nil
        let anchor = LedgerDay.parse(row["startDate"].text)
        start = anchor
        let interval = row["interval"].text
        let months = min(24, max(1, Int(row["intervalCount"].count ?? 1))) * (interval == "year" ? 12 : 1)
        let calendar = LedgerDay.clock.calendar
        let stop = LedgerDay.parse(row["endDate"].text)
        guard row["autoRenew"] != .flag(false) else {
            end = stop ?? anchor.flatMap { calendar.date(byAdding: .month, value: months, to: $0) }
            renewal = nil
            return
        }
        end = stop
        guard let now = LedgerDay.parse(today) else { renewal = nil; return }
        let candidate: Date?
        if let override = LedgerDay.parse(row["nextRenewalOverride"].text), override >= now {
            candidate = override
        } else if let anchor, ["", "month", "year"].contains(interval) {
            // Always add to the original anchor. A February clamp must not
            // turn a January 31 plan into a March 28 plan.
            let span = (calendar.component(.year, from: now) - calendar.component(.year, from: anchor)) * 12
                + calendar.component(.month, from: now) - calendar.component(.month, from: anchor)
            let offset = max(0, span / months) * months
            let day = calendar.date(byAdding: .month, value: offset, to: anchor)
            candidate = day.map { $0 < now } == true
                ? calendar.date(byAdding: .month, value: offset + months, to: anchor) : day
        } else {
            candidate = nil
        }
        if let candidate, let stop, candidate >= stop { renewal = nil }
        else { renewal = candidate }
    }
}

extension Value {
    var subscriptionAccount: String {
        let binding = self["binding"]
        let key = binding["accountKey"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        var fields = [String]()
        for field in ["profileName", "accountEmail"] {
            let text = binding[field].text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty, text.caseInsensitiveCompare(key) != .orderedSame,
                  !fields.contains(where: { $0.caseInsensitiveCompare(text) == .orderedSame }) else { continue }
            fields.append(text)
        }
        return fields.joined(separator: " · ")
    }
}
