import Foundation

// Keep the identity in memory. Only the public title and a display number
// may accompany the meter in a widget snapshot.
struct QuotaAccount: Identifiable {
    struct ID: Hashable {
        let service: String
        let handle: String
        let occurrence: Int
    }

    let id: ID
    let provider: Value
    let publicTitle: String
    let number: Int?
    private(set) var duplicateNumber: Int?

    static func rows(_ providers: [Value], serviceName: (String) -> String = { $0 }) -> [Self] {
        var counts = [ID: Int]()
        var rows = providers.enumerated().map { index, provider in
            let service = provider["provider"].text
            let handle = provider["reporting"]["sourceId"].text + "|" + provider.first("accountId", "accountKey", "accountEmail", "accountName", "accountLabel")
            let first = ID(service: service, handle: handle, occurrence: 0)
            let occurrence = counts[first, default: 0]
            counts[first] = occurrence + 1
            return Self(id: ID(service: service, handle: handle, occurrence: occurrence),
                        provider: provider, publicTitle: title(provider, service: serviceName(service)),
                        number: providers.count > 1 ? index + 1 : nil)
        }
        // Assign numbers before filtering or taking the top readings. A change
        // in usage must not swap two accounts that share a plan or alias.
        let groups = Dictionary(grouping: rows.indices) { rows[$0].publicTitle.lowercased() }
        for indices in groups.values where indices.count > 1 {
            let ordered = indices.sorted {
                let lhs = rows[$0].id, rhs = rows[$1].id
                return (lhs.service, lhs.handle, lhs.occurrence) < (rhs.service, rhs.handle, rhs.occurrence)
            }
            for (offset, index) in ordered.enumerated() { rows[index].duplicateNumber = offset + 1 }
        }
        return rows
    }

    private static func title(_ provider: Value, service: String) -> String {
        let labels = ["displayName", "accountLabel"].map { provider[$0].text.trimmingCharacters(in: .whitespacesAndNewlines) }
        let excluded = ["accountKey", "accountId", "accountEmail", "accountName"].map {
            provider[$0].text.trimmingCharacters(in: .whitespacesAndNewlines)
        } + [service]
        guard let label = labels.first(where: { candidate in
            !candidate.isEmpty && !candidate.contains("@") && !excluded.contains(where: { $0.caseInsensitiveCompare(candidate) == .orderedSame })
        }) else { return service }
        return [service, label].filter { !$0.isEmpty }.joined(separator: " ")
    }
}

struct QuotaStatus {
    let code: String
    let stale: Bool

    var needsAttention: Bool {
        stale || !["", "ok", "healthy", "success", "active", "refreshing", "pending", "disabled"]
            .contains(code.lowercased())
    }

    var label: String {
        let label = switch code.lowercased() {
        case "ok", "active", "success", "healthy": stale ? "" : tr("Quota healthy")
        case "unauthorized": tr("Quota unauthorized")
        case "unavailable": tr("Quota unavailable")
        case "ratelimited", "sourceratelimited": tr("Quota rate limited")
        case "disabled": tr("Quota disabled")
        case "error": tr("Quota error")
        case "pending": tr("Quota pending")
        case "notconfigured": tr("Quota not configured")
        case "refreshing": tr("Quota refreshing")
        default: code
        }
        guard stale else { return label }
        return [label, tr("Quota stale")].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}
