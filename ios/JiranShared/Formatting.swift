import Foundation

enum QuotaTone: Equatable, Sendable {
    case ok, warn, critical, neutral
}

struct QuotaStatusInfo: Equatable, Sendable {
    let label: String
    let tone: QuotaTone
}

struct LimitWindowGroup: Equatable, Sendable {
    let title: String
    let items: [Value]
}

struct GroupedLimitWindows: Equatable, Sendable {
    let groups: [LimitWindowGroup]
    let ungrouped: [Value]
}

enum DisplayFormat {
    private static let providerLabels: [String: String] = [
        "claude": "Claude",
        "codex": "Codex",
        "cursor": "Cursor",
        "antigravity": "Antigravity",
        "opencode": "OpenCode",
        "commandcode": "CommandCode",
        "deepseek": "DeepSeek",
        "minimax": "MiniMax",
        "mimo": "MiMo",
        "grok": "Grok",
        "copilot": "Copilot",
        "kiro": "Kiro",
        "zai": "Z.ai",
        "zaiteam": "Z.ai Team",
        "volcengine": "Volcengine",
        "qoder": "Qoder",
        "qodercn": "Qoder CN",
        "openrouter": "OpenRouter",
        "kimi": "Kimi",
        "ollama": "Ollama"
    ]

    static func providerName(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "" }
        let lower = trimmed.lowercased()
        if lower == "thirdparty" { return tr("Third party") }
        if let mapped = providerLabels[lower] { return mapped }
        if let first = trimmed.first, first.isLowercase {
            return first.uppercased() + trimmed.dropFirst()
        }
        return trimmed
    }

    static func limitStatus(remainingPercent: Double?, providerStatus: String? = nil) -> QuotaStatusInfo {
        let normalized = providerStatus?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
        switch normalized {
        case "unauthorized":
            return QuotaStatusInfo(label: tr("limit.status.unauthorized"), tone: .critical)
        case "ratelimited", "sourceratelimited":
            return QuotaStatusInfo(label: tr("limit.status.rateLimited"), tone: .warn)
        case "unavailable", "error":
            return QuotaStatusInfo(label: tr("limit.status.error"), tone: .warn)
        case "notconfigured":
            return QuotaStatusInfo(label: tr("limit.status.notConfigured"), tone: .neutral)
        case "disabled":
            return QuotaStatusInfo(label: tr("limit.status.disabled"), tone: .neutral)
        default:
            break
        }
        guard let remaining = remainingPercent, !remaining.isNaN else {
            return QuotaStatusInfo(label: tr("Unknown"), tone: .neutral)
        }
        if remaining <= 0 {
            return QuotaStatusInfo(label: tr("limit.status.exhausted"), tone: .critical)
        }
        if remaining < 20 {
            return QuotaStatusInfo(label: tr("limit.status.critical"), tone: .warn)
        }
        if remaining < 50 {
            return QuotaStatusInfo(label: tr("limit.status.warn"), tone: .warn)
        }
        return QuotaStatusInfo(label: tr("limit.status.ok"), tone: .ok)
    }

    static func accountStatusLabel(_ raw: String) -> String {
        switch raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "disabled": return tr("account.status.disabled")
        case "ok", "healthy", "active", "success": return tr("account.status.ok")
        case "refreshing", "pending": return tr("account.status.refreshing")
        case "unauthorized": return tr("account.status.unauthorized")
        case "ratelimited", "sourceratelimited": return tr("account.status.rateLimited")
        case "notconfigured": return tr("account.status.notConfigured")
        case "unavailable", "error": return tr("limit.status.error")
        default: return tr("Unknown")
        }
    }

    static func windowKindLabel(_ raw: String) -> String {
        switch raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "session": return tr("limit.window.session")
        case "weekly": return tr("limit.window.weekly")
        case "billing": return tr("limit.window.billing")
        case "named": return tr("limit.window.named")
        case "credits": return tr("limit.window.credits")
        case "5-hour", "5h": return tr("limit.window.fiveHour")
        default: return raw.trimmingCharacters(in: .whitespacesAndNewlines)
        }
    }

    static func windowDisplayLabel(_ window: Value) -> String {
        let rawLabel = window["label"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        let kind = window["kind"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        var base: String
        if !rawLabel.isEmpty {
            let localized = windowKindLabel(rawLabel)
            base = localized
        } else {
            base = windowKindLabel(kind)
        }
        if base.isEmpty { base = tr("Quota") }
        if window["metric"].text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == "credits",
           !base.localizedCaseInsensitiveContains(tr("Credits")) {
            base += " · " + tr("Credits")
        }
        return base
    }

    static func meteredWindows(_ provider: Value) -> [Value] {
        provider["windows"].rows.filter { $0["showMeter"] != .flag(false) && $0.percent != nil }
    }

    static func creditWindows(_ provider: Value) -> [Value] {
        provider["windows"].rows.filter { window in
            guard window.percent == nil, window["remaining"].decimal != nil else { return false }
            // Older clients need the synthetic billing window for a balance.
            if window["kind"].text == "billing", window["label"].text == "Balance",
               provider["balance"]["amount"] != .null { return false }
            return window["kind"].text == "credits" || window["metric"].text == "credits"
        }
    }

    static func creditAmount(_ window: Value) -> String {
        guard let amount = window["remaining"].decimal else { return "—" }
        let currency = window["currency"].text
        return amount.formatted() + " " + (currency.isEmpty ? tr("Credits") : currency)
    }

    static func absoluteQuota(_ provider: Value) -> String? {
        if let amount = provider["balance"]["amount"].decimal {
            return [amount.formatted(), provider["balance"]["currency"].text].filter { !$0.isEmpty }.joined(separator: " ")
        }
        return creditWindows(provider).first.map(creditAmount)
    }

    static func headlineRemaining(_ provider: Value) -> Double? {
        guard let used = meteredWindows(provider).compactMap(\.percent).max() else { return nil }
        return min(100, max(0, 100 - used))
    }

    static func groupAntigravityWindows(_ windows: [Value]) -> GroupedLimitWindows? {
        let pattern = #"\s+(?:5-hour|weekly)$"#
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return nil }
        var order: [String] = []
        var groups: [String: [Value]] = [:]
        var ungrouped: [Value] = []
        for window in windows {
            let label = window["label"].text.trimmingCharacters(in: .whitespacesAndNewlines)
            let kind = window["kind"].text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            let nsLabel = label as NSString
            let range = NSRange(location: 0, length: nsLabel.length)
            if (kind == "session" || kind == "weekly"),
               let match = regex.firstMatch(in: label, options: [], range: range) {
                let prefix = nsLabel.replacingCharacters(in: match.range, with: "").trimmingCharacters(in: .whitespacesAndNewlines)
                let title = prefix.isEmpty ? tr("limit.group.general") : prefix
                var copy = window
                copy["label"] = .string(windowKindLabel(kind))
                if groups[title] == nil { order.append(title) }
                groups[title, default: []].append(copy)
            } else {
                ungrouped.append(window)
            }
        }
        guard !order.isEmpty else { return nil }
        return GroupedLimitWindows(
            groups: order.map { LimitWindowGroup(title: $0, items: groups[$0] ?? []) },
            ungrouped: ungrouped
        )
    }

    static func planLabel(_ provider: Value) -> String {
        let raw = provider.first("planLabel", "plan", "planType").trimmingCharacters(in: .whitespacesAndNewlines)
        if !raw.isEmpty {
            switch raw.lowercased() {
            case "free": return tr("plan.free")
            case "personal": return tr("plan.personal")
            case "team": return tr("plan.team")
            case "enterprise": return tr("plan.enterprise")
            case "unlimited": return tr("plan.unlimited")
            default: return raw
            }
        }
        let email = provider["accountEmail"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        let label = provider["accountLabel"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !email.isEmpty && !label.isEmpty && label.caseInsensitiveCompare(email) != .orderedSame {
            return label
        }
        return ""
    }

    static func limitAccountDisplayName(_ provider: Value, peers: [Value] = []) -> String {
        let title = provider["displayName"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !title.isEmpty { return title }
        let id = provider["provider"].text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let email = provider["accountEmail"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        let accountName = provider["accountName"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        let accountLabel = provider["accountLabel"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        let workspace: String
        if !accountName.isEmpty {
            workspace = accountName
        } else if provider["workspaceKind"].text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == "personal" {
            workspace = tr("plan.personal")
        } else {
            workspace = ""
        }
        if id == "codex" {
            if !email.isEmpty && !workspace.isEmpty {
                let sameEmail = peers.filter {
                    $0["accountEmail"].text.trimmingCharacters(in: .whitespacesAndNewlines).caseInsensitiveCompare(email) == .orderedSame
                }.count > 1
                return sameEmail ? "\(email) · \(workspace)" : email
            }
            if !email.isEmpty { return email }
            if !workspace.isEmpty { return workspace }
            if !accountLabel.isEmpty { return accountLabel }
            return "Codex"
        }
        if !accountName.isEmpty { return accountName }
        if !accountLabel.isEmpty { return accountLabel }
        if !email.isEmpty { return email }
        let fallback = providerName(provider["provider"].text)
        return fallback.isEmpty ? tr("accounts") : fallback
    }

    static func limitAccountIdentity(_ provider: Value, index: Int) -> String {
        let key = provider.first("accountKey", "accountId").trimmingCharacters(in: .whitespacesAndNewlines)
        if !key.isEmpty { return "key:" + key }
        let id = provider["provider"].text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let fields = ["accountEmail", "accountLabel", "accountName", "workspaceKind", "plan"]
            .map { provider[$0].text.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        if fields.isEmpty { return "row:\(id)#\(index)" }
        return "row:\(id)|" + fields.joined(separator: "|")
    }

    static func resetCreditsText(_ credits: Value) -> String? {
        guard credits != .null else { return nil }
        let available = credits["availableCount"].decimal ?? credits["available"].decimal ?? credits["remaining"].decimal
        let total = credits["totalCount"].decimal ?? credits["total"].decimal ?? credits["limit"].decimal
        guard available != nil || total != nil else { return nil }
        let parts = [available, total].compactMap { $0?.formatted() }
        guard !parts.isEmpty else { return nil }
        return String(format: tr("limit.resetCredits"), parts.joined(separator: " / "))
    }

    static func parseISO(_ raw: String) -> Date? {
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty else { return nil }
        let format = Date.ISO8601FormatStyle(includingFractionalSeconds: value.contains("."))
        return try? format.parse(value)
    }

    static func compactDateTime(_ raw: String, timeZone: TimeZone = .current) -> String {
        guard let date = parseISO(raw) else { return raw.trimmingCharacters(in: .whitespacesAndNewlines) }
        return compactDateTime(date, timeZone: timeZone)
    }

    static func compactDateTime(_ date: Date, timeZone: TimeZone = .current) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = timeZone
        formatter.dateFormat = "MM-dd HH:mm"
        return formatter.string(from: date)
    }

    static func relativeTime(_ raw: String, now: Date = .now, timeZone: TimeZone = .current) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let date = parseISO(trimmed) else { return trimmed.isEmpty ? tr("Unknown") : trimmed }
        return relativeTime(date, now: now, timeZone: timeZone)
    }

    static func relativeTime(_ date: Date, now: Date = .now, timeZone: TimeZone = .current) -> String {
        let delta = Int(now.timeIntervalSince(date))
        let absSec = abs(delta)
        let future = delta < 0
        if absSec < 45 { return tr("time.justNow") }
        let unitKey: String
        let value: Int64
        if absSec < 90 {
            unitKey = future ? "time.inMinutes" : "time.minutesAgo"
            value = 1
        } else if absSec < 3600 {
            unitKey = future ? "time.inMinutes" : "time.minutesAgo"
            value = Int64(absSec / 60)
        } else if absSec < 5400 {
            unitKey = future ? "time.inHours" : "time.hoursAgo"
            value = 1
        } else if absSec < 86400 {
            unitKey = future ? "time.inHours" : "time.hoursAgo"
            value = Int64(absSec / 3600)
        } else if absSec < 172800 {
            unitKey = future ? "time.inDays" : "time.daysAgo"
            value = 1
        } else if absSec < 86400 * 30 {
            unitKey = future ? "time.inDays" : "time.daysAgo"
            value = Int64(absSec / 86400)
        } else {
            return compactDateTime(date, timeZone: timeZone)
        }
        return String(format: tr(unitKey), value)
    }

    static func resetLabel(_ window: Value, now: Date = .now, timeZone: TimeZone = .current) -> String? {
        let resetsAt = window["resetsAt"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        if !resetsAt.isEmpty, let date = parseISO(resetsAt) {
            return String(format: tr("limit.resetsAt"), relativeTime(date, now: now, timeZone: timeZone))
        }
        let detail = window["detail"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        return detail.isEmpty ? nil : detail
    }

    static func tokensShort(_ count: Int64?) -> String {
        guard let count else { return "—" }
        let value = Double(count)
        let absVal = abs(value)
        if absVal >= 1_000_000_000 { return String(format: "%.1fB", value / 1_000_000_000.0) }
        if absVal >= 1_000_000 { return String(format: "%.1fM", value / 1_000_000.0) }
        if absVal >= 1_000 { return String(format: "%.1fK", value / 1_000.0) }
        return count.formatted()
    }

    static func tokensWithUnit(_ value: Value, compact: Bool = true) -> String {
        guard let count = value.count else { return "—" }
        let number = compact ? tokensShort(count) : count.formatted()
        return "\(number) \(tr("Tokens"))"
    }

    static func clientStatusLabel(_ raw: String) -> String {
        switch raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "active": return tr("client.status.active")
        case "waiting": return tr("client.status.waiting")
        case "missing": return tr("client.status.missing")
        default: return raw.trimmingCharacters(in: .whitespacesAndNewlines)
        }
    }

    static func wslStatusLabel(_ raw: String) -> String {
        switch raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "active": return tr("client.status.active")
        case "no-data": return tr("wsl.status.noData")
        case "not-running": return tr("wsl.status.notRunning")
        case "not-installed": return tr("wsl.status.notInstalled")
        case "disabled": return tr("account.status.disabled")
        default: return raw.trimmingCharacters(in: .whitespacesAndNewlines)
        }
    }

    static func meterLabel(_ key: String) -> String {
        switch key.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "credits": return tr("Credits")
        case "requests": return tr("meter.requests")
        case "tokens": return tr("Tokens")
        case "messages": return tr("messageCount")
        default: return key
        }
    }

    static func currencyLabel(_ code: String) -> String {
        let key = "currency." + code
        let localized = tr(key)
        return localized == key ? code : localized
    }
}
