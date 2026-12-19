import SwiftUI

extension Value {
    var quotaStatus: String {
        let status = self["status"].text
        let label = switch status.lowercased() {
        case "ok", "active", "success", "healthy": self["stale"].yes ? "" : tr("Quota healthy")
        case "unauthorized": tr("Quota unauthorized")
        case "unavailable": tr("Quota unavailable")
        case "ratelimited", "sourceratelimited": tr("Quota rate limited")
        case "disabled": tr("Quota disabled")
        case "error": tr("Quota error")
        case "pending": tr("Quota pending")
        case "notconfigured": tr("Quota not configured")
        case "refreshing": tr("Quota refreshing")
        default: status
        }
        guard self["stale"].yes else { return label }
        return [label, tr("Quota stale")].filter { !$0.isEmpty }.joined(separator: " · ")
    }
}

/// Only human-readable fields supplied by the Hub belong in account labels.
struct QuotaIdentity {
    let name: String
    let email: String
    let plan: String

    init(_ provider: Value, service: String) {
        func trimmed(_ value: String) -> String {
            value.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let label = trimmed(provider.first("accountLabel", "label"))
        let login = trimmed(provider.first("accountName", "name"))
        let address = trimmed(provider["accountEmail"].text)
        let tier = trimmed(provider.first("planLabel", "plan", "planType"))
        let excluded = [service, provider["provider"].text, "Antigravity Remote", tier, address,
                        provider["accountKey"].text, provider["accountId"].text].map { $0.lowercased() }
        let alias = excluded.contains(label.lowercased()) ? "" : label
        let workspace = provider["workspaceKind"].text == "personal" ? tr("Personal workspace") : ""
        let title = [login, workspace, address.isEmpty || !tier.isEmpty ? alias : ""]
            .first { !$0.isEmpty && !excluded.contains($0.lowercased()) } ?? ""
        name = title.isEmpty ? address : title
        email = title.isEmpty ? "" : address
        plan = [tier, alias].first { !$0.isEmpty && $0.caseInsensitiveCompare(title) != .orderedSame &&
            $0.caseInsensitiveCompare(address) != .orderedSame && !$0.contains("@") } ?? ""
    }
}

enum QuotaScope: String, CaseIterable {
    case all = "All quotas", low = "Low quota", attention = "Needs attention"

    func includes(_ provider: Value) -> Bool {
        switch self {
        case .all: true
        case .low: provider["windows"].rows.contains { ($0.percent ?? -1) >= 90 }
        case .attention: provider.quotaNeedsAttention
        }
    }
}

extension Value {
    @MainActor var quotaIdentity: QuotaIdentity { QuotaIdentity(self, service: Tool.name(self["provider"].text)) }

    @MainActor func matchesQuota(_ search: String) -> Bool {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return true }
        let identity = quotaIdentity
        return [Tool.name(self["provider"].text), self["provider"].text, identity.name, identity.email, identity.plan]
            .contains { $0.localizedCaseInsensitiveContains(query) }
    }

    var quotaWindows: [Value] {
        self["windows"].rows.filter { window in
            // Older agents send a second credits window for an existing balance.
            !(window["metric"].text == "credits" && window.percent == nil &&
              self["balance"]["amount"].decimal != nil &&
              window["remaining"].decimal == self["balance"]["amount"].decimal &&
              window["currency"].text == self["balance"]["currency"].text &&
              window["limit"].decimal == nil && window["used"].decimal == nil && window.quotaNote.isEmpty)
        }.sorted { ($0.percent ?? -1) > ($1.percent ?? -1) }
    }
}

struct Limits: View {
    @Environment(Workspace.self) private var app
    @State private var search = ""
    @State private var scope = QuotaScope.all

    var body: some View {
        let providers = app.stats.quotas
        let matches = providers.filter { $0.matchesQuota(search) }
        let groups = Dictionary(grouping: matches.filter(scope.includes)) { $0["provider"].text }
        Surface(wide: true) {
            if !app.stats.validStats {
                if app.banner.isEmpty { ProgressView(tr("Loading")).frame(maxWidth: .infinity) }
            } else if providers.isEmpty {
                EmptyState(symbol: "gauge.with.dots.needle.67percent", message: "No quotas")
            } else {
                ChoicePicker(title: tr("Quota"), selection: $scope) {
                    ForEach(QuotaScope.allCases, id: \.self) { filter in
                        Text(tr(filter.rawValue) + " " + matches.filter(filter.includes).count.formatted()).tag(filter)
                    }
                }
                .accessibilityIdentifier("quota.scope")
                if groups.isEmpty {
                    EmptyState(symbol: "magnifyingglass", message: "No matches")
                }
                let cards = ForEach(groups.keys.sorted(), id: \.self) { name in
                    QuotaGroup(name: name, rows: groups[name] ?? [])
                }
                if groups.count == 1 {
                    cards
                } else if groups.count == 2 {
                    ReadingPair { cards }
                } else if !groups.isEmpty {
                    ReadingGrid { cards }
                }
            }
            if !app.stats.devices.isEmpty && search.isEmpty && scope == .all {
                Card(tr("devices"), symbol: "desktopcomputer") {
                    ReadingGrid {
                        ForEach(app.stats.devices, id: \.deviceID) { device in
                            NavigationLink(value: Route.device(device.deviceID)) {
                                HStack {
                                    Label(device.name, systemImage: device.deviceSymbol)
                                    Spacer()
                                    Image(systemName: "chevron.forward").font(.caption.bold()).foregroundStyle(.secondary)
                                }.frame(minHeight: 44)
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle(tr("Quota"))
        .searchable(text: $search, prompt: Text(tr("Search quota")))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                NavigationLink(value: Route.accounts) {
                    Label(tr("Manage accounts"), systemImage: "person.2")
                }.accessibilityIdentifier("quota.accounts")
            }
        }
    }
}

private struct QuotaGroup: View {
    let name: String
    let rows: [Value]

    var body: some View {
        Card {
            HStack {
                Tool(name, size: 30).font(.title3.bold())
                Spacer()
                if rows.count > 1 {
                    Label(rows.count.formatted(), systemImage: "person.2")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
            }
            .accessibilityAddTraits(.isHeader)
            ForEach(Array(rows.enumerated()), id: \.offset) { index, provider in
                Divider()
                QuotaRow(provider: provider, number: rows.count > 1 ? index + 1 : nil)
            }
        }
    }
}

struct QuotaRow: View {
    let provider: Value
    var compact = false
    var showIdentity = true
    var number: Int?
    @Environment(\.money) private var money

    var body: some View {
        let windows = provider.quotaWindows
        VStack(alignment: .leading, spacing: compact ? 10 : 16) {
            if showIdentity { identity }
            ForEach(Array(windows.prefix(compact ? 1 : windows.count).enumerated()), id: \.offset) { _, window in
                QuotaWindow(window: window, compact: compact)
            }
            let balance = provider["balance"]
            if let amount = balance["amount"].decimal {
                LabeledContent(tr("Balance"), value: amount.formatted() + " " + balance["currency"].text)
            } else if provider["balanceUsd"].decimal != nil {
                LabeledContent(tr("Balance"), value: money(provider["balanceUsd"]))
            }
            if !compact { details }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var identity: some View {
        let identity = provider.quotaIdentity
        let status = provider.quotaStatus
        let fallback = number.map { tr("Account") + " " + $0.formatted() } ?? tr("Account not reported")
        return VStack(alignment: .leading, spacing: 6) {
            if compact {
                HStack(alignment: .firstTextBaseline) {
                    Tool(provider["provider"].text, size: 24).font(.headline)
                    Spacer(minLength: 4)
                    if !identity.plan.isEmpty {
                        Text(identity.plan).font(.subheadline).foregroundStyle(.secondary)
                    }
                }
            }
            if !compact || !identity.name.isEmpty {
                Label {
                    Text(identity.name.isEmpty ? fallback : identity.name)
                        .font(compact ? .subheadline : .headline)
                        .textSelection(.enabled)
                } icon: {
                    Image(systemName: "person.crop.circle.fill").foregroundStyle(compact ? Color.secondary : Color.accentColor)
                }
                .foregroundStyle(compact || identity.name.isEmpty ? Color.secondary : .primary)
                .privacySensitive()
            }
            if !compact && !identity.email.isEmpty {
                Text(identity.email).font(.subheadline).foregroundStyle(.secondary)
                    .textSelection(.enabled).privacySensitive()
            }
            if !compact || provider.quotaNeedsAttention || status != tr("Quota healthy") {
                AdaptiveRow {
                    if !compact && !identity.plan.isEmpty {
                        Text(identity.plan).fontWeight(.medium)
                    }
                    if !status.isEmpty {
                        Label {
                            Text(status).foregroundStyle(.secondary)
                        } icon: {
                            if provider.quotaNeedsAttention {
                                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                            } else if status == tr("Quota healthy") {
                                Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                            } else {
                                Image(systemName: "info.circle").foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                .font(.footnote)
            }
        }
    }

    @ViewBuilder private var details: some View {
        let credits = provider["resetCredits"]
        let available = credits["availableCount"].decimal ?? credits["available"].decimal ?? credits["remaining"].decimal
        let total = credits["totalCount"].decimal ?? credits["total"].decimal ?? credits["limit"].decimal
        if available != nil || total != nil {
            LabeledContent(tr("Reset credits"), value: (available?.formatted() ?? "—") + (total.map { " / " + $0.formatted() } ?? ""))
        }
        VStack(alignment: .leading, spacing: 6) {
            if !credits["nextExpiresAt"].text.isEmpty {
                LabeledContent(tr("Credit expiry"), value: DisplayTime.local(credits["nextExpiresAt"].text))
            }
            if !provider["updatedAt"].text.isEmpty {
                LabeledContent(tr("Updated"), value: DisplayTime.local(provider["updatedAt"].text))
            }
            if !provider["nextRefreshAt"].text.isEmpty && provider.quotaNeedsAttention {
                LabeledContent(tr("Next retry"), value: DisplayTime.local(provider["nextRefreshAt"].text))
            }
        }
        .font(.footnote).foregroundStyle(.secondary)
    }
}

private struct QuotaWindow: View {
    let window: Value
    let compact: Bool

    var body: some View {
        let percent = window.percent
        let warning = (percent ?? 0) >= 90
        VStack(alignment: .leading, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline) {
                    Text(window.quotaWindowName).fixedSize()
                    Spacer(minLength: 4)
                    reading.fixedSize()
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(window.quotaWindowName)
                    reading
                }
            }
            .font(compact ? .subheadline : .body)
            if let percent, window["showMeter"] != .flag(false) {
                // The adjacent, wrapping text supplies both the label and the spoken value.
                Gauge(value: min(100, max(0, percent)), in: 0...100) { EmptyView() }
                    .gaugeStyle(.accessoryLinearCapacity)
                    .tint(percent >= 100 ? Color.red : warning ? .orange : .accentColor)
                    .accessibilityHidden(true)
            }
            if !compact {
                if let limit = window["limit"].decimal {
                    let used = window["used"].decimal ?? window["remaining"].decimal.map { limit - $0 }
                    Text((used?.formatted() ?? "—") + " / " + limit.formatted() + " " + window["currency"].text)
                        .font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
                }
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline) {
                        remaining.fixedSize()
                        Spacer(minLength: 4)
                        reset.fixedSize()
                    }
                    VStack(alignment: .leading, spacing: 4) { remaining; reset }
                }
                .font(.footnote).foregroundStyle(.secondary)
            }
        }.accessibilityElement(children: .combine)
    }

    @ViewBuilder private var remaining: some View {
        if let percent = window.percent, percent < 100 {
            Text(remainingReading(percent)).monospacedDigit()
        }
    }

    @ViewBuilder private var reset: some View {
        if let date = DisplayTime.parse(window["resetsAt"].text) {
            Label(tr("Reset at") + " " + date.formatted(.dateTime.month().day().hour().minute()),
                  systemImage: "clock.arrow.circlepath")
        } else if !window.quotaNote.isEmpty {
            Label(window.quotaNote, systemImage: "info.circle")
        }
    }

    private var reading: some View {
        let label: String
        if let percent = window.percent {
            label = quotaReading(percent)
        } else if let remaining = window["remaining"].decimal {
            label = tr("Remaining") + " " + remaining.formatted() + " " + window["currency"].text
        } else if let used = window["used"].decimal {
            label = tr("Used") + " " + used.formatted() + " " + window["currency"].text
        } else {
            label = tr("Not reported")
        }
        return Text(label).fontWeight(.semibold).monospacedDigit()
            .foregroundStyle((window.percent ?? 0) >= 100 ? Color.red : .primary)
    }
}
