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
        reportedQuotaWindows.sorted { ($0.percent ?? -1) > ($1.percent ?? -1) }
    }

    var reportedQuotaWindows: [Value] {
        self["windows"].rows.filter { window in
            // Older agents send a second credits window for an existing balance.
            !(window["metric"].text == "credits" && window.percent == nil &&
              self["balance"]["amount"].decimal != nil &&
              window["remaining"].decimal == self["balance"]["amount"].decimal &&
              window["currency"].text == self["balance"]["currency"].text &&
              window["limit"].decimal == nil && window["used"].decimal == nil && window.quotaNote.isEmpty)
        }
    }
}

struct Limits: View {
    @Environment(Workspace.self) private var app
    @State private var search = ""
    @State private var scope = QuotaScope.all
    @State private var tool = ""
    private enum Anchor { case filters }

    var body: some View {
        let providers = app.stats.quotas
        let tools = Set(providers.map { $0["provider"].text }.filter { !$0.isEmpty }).sorted()
        ScrollViewReader { reader in
            quotaContent(providers)
                .onChange(of: tool) { previous, _ in
                    // A deliberate filter change should reveal the first match.
                    // A provider vanishing on refresh must not move the reader.
                    if previous.isEmpty || tools.contains(previous) {
                        reader.scrollTo(Anchor.filters, anchor: .top)
                    }
                }
        }
        .navigationTitle(tr("Quota"))
        .readingSearch(text: $search, prompt: tr("Search quota"))
        .onChange(of: tools) { _, choices in
            if !tool.isEmpty && !choices.contains(tool) { tool = "" }
        }
        .toolbar {
            if tools.count > 1 {
                ToolbarItem(placement: .topBarTrailing) { toolMenu(tools) }
            }
            ToolbarItem(placement: .primaryAction) {
                PageShortcut(page: .accounts) {
                    Label(tr("Manage accounts"), systemImage: "person.2")
                }.accessibilityIdentifier("quota.accounts")
            }
        }
    }

    private func quotaContent(_ providers: [Value]) -> some View {
        let matches = providers.filter { (tool.isEmpty || $0["provider"].text == tool) && $0.matchesQuota(search) }
        let groups = Dictionary(grouping: matches.filter(scope.includes)) { $0["provider"].text }
        return Surface(wide: true) {
            if !app.stats.validStats {
                if app.banner.isEmpty { ProgressView(tr("Loading")).frame(maxWidth: .infinity) }
            } else if providers.isEmpty {
                EmptyState(symbol: "gauge.with.dots.needle.67percent", message: "No quotas")
            } else {
                ChoicePicker(title: tr("Quota"), selection: $scope, showsMenuTitle: false) {
                    ForEach(QuotaScope.allCases, id: \.self) { filter in
                        Text(tr(filter.rawValue) + " " + matches.filter(filter.includes).count.formatted()).tag(filter)
                    }
                }
                .accessibilityIdentifier("quota.scope")
                .readingScope()
                .id(Anchor.filters)
                if groups.isEmpty {
                    EmptyState(symbol: "magnifyingglass", message: "No matches")
                }
                ForEach(groups.keys.sorted(), id: \.self) { name in
                    QuotaGroup(name: name, rows: groups[name] ?? [])
                }
            }
            if !app.stats.devices.isEmpty && search.isEmpty && tool.isEmpty && scope == .all {
                Card(tr("devices"), symbol: "desktopcomputer") {
                    ReadingGrid(itemCount: app.stats.devices.count) {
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
    }

    private func toolMenu(_ tools: [String]) -> some View {
        let title = tool.isEmpty ? tr("All tools") : Tool.name(tool)
        return Menu {
            Picker(tr("Tools"), selection: $tool) {
                Text(tr("All tools")).tag("")
                ForEach(tools, id: \.self) { name in Text(Tool.name(name)).tag(name) }
            }
        } label: {
            Label(title, systemImage: tool.isEmpty ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill")
        }
        .accessibilityLabel(tr("Tools"))
        .accessibilityValue(title)
        .accessibilityIdentifier("quota.tool")
    }
}

private struct QuotaGroup: View {
    let name: String
    let rows: [Value]
    @Environment(\.dynamicTypeSize) private var type
    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1
    @State private var columns = QuotaColumns.stacked

    var body: some View {
        let scale = scale
        let accessibility = type.isAccessibilitySize
        Card {
            HStack(spacing: 10) {
                Tool(name, size: 26).font(.title3.weight(.semibold))
                Spacer()
                if rows.count > 1 {
                    Label(rows.count.formatted(), systemImage: "person.2")
                        .font(.subheadline).foregroundStyle(.readingDetail)
                }
            }
            .accessibilityAddTraits(.isHeader)
            .onGeometryChange(for: QuotaColumns.self) { proxy in
                QuotaColumns(width: proxy.size.width, scale: scale, accessibility: accessibility)
            } action: { columns = $0 }
            VStack(alignment: .leading, spacing: 16) {
                ForEach(QuotaAccount.rows(rows)) { account in
                    Divider()
                    QuotaRow(provider: account.provider, number: account.number, columns: columns)
                }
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

    var columns: QuotaColumns = .stacked
    @ScaledMetric(relativeTo: .body) private var scale: CGFloat = 1

    var body: some View {
        Group {
            if compact {
                VStack(alignment: .leading, spacing: 10) {
                    if showIdentity { identity }
                    if let window = provider.quotaWindows.first {
                        QuotaWindow(window: window, compact: true)
                    }
                    balance
                }
            } else if columns == .stacked {
                VStack(alignment: .leading, spacing: 16) {
                    identity
                    readings
                    details
                }
            } else {
                HStack(alignment: .top, spacing: columns == .spacious ? 24 : 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        identity
                        if !columns.hasDetailsColumn { details }
                    }
                    .frame(width: (columns == .spacious ? 240 : 182) * max(1, scale), alignment: .leading)
                    readings.frame(maxWidth: .infinity, alignment: .leading)
                    if columns.hasDetailsColumn {
                        details.frame(width: (columns == .spacious ? 186 : 146) * max(1, scale), alignment: .leading)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
    }

    private var readings: some View {
        let rows = QuotaComparison.rows(provider.reportedQuotaWindows)
        return VStack(alignment: .leading, spacing: 16) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                VStack(alignment: .leading, spacing: 8) {
                    if !row.pool.isEmpty {
                        Text(row.pool).font(.subheadline.weight(.semibold)).accessibilityAddTraits(.isHeader)
                    }
                    let layout = columns == .stacked
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
                        : AnyLayout(HStackLayout(alignment: .top, spacing: columns == .spacious ? 24 : 16))
                    layout {
                        QuotaWindow(window: row.first, title: row.firstTitle)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if let second = row.weekly {
                            QuotaWindow(window: second, title: tr("window.weekly"))
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
            }
            balance
        }
    }

    @ViewBuilder private var balance: some View {
        let balance = provider["balance"]
        if let amount = balance["amount"].decimal {
            LabeledContent(tr("Balance"), value: amount.formatted() + " " + balance["currency"].text)
        } else if provider["balanceUsd"].decimal != nil {
            LabeledContent(tr("Balance"), value: money(provider["balanceUsd"]))
        }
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
                        Text(identity.plan).font(.subheadline).foregroundStyle(.readingDetail)
                    }
                }
            }
            if !compact || !identity.name.isEmpty {
                Label {
                    Text(identity.name.isEmpty ? fallback : identity.name)
                        .font(compact ? .subheadline : .headline)
                        .textSelection(.enabled)
                } icon: {
                    Image(systemName: "person.crop.circle").foregroundStyle(.secondary)
                }
                .foregroundStyle(compact || identity.name.isEmpty ? AnyShapeStyle(.readingDetail) : AnyShapeStyle(.primary))
                .privacySensitive()
            }
            if !compact && !identity.email.isEmpty {
                Text(identity.email).font(.subheadline).foregroundStyle(.readingDetail)
                    .textSelection(.enabled).privacySensitive()
            }
            if !compact || provider.quotaNeedsAttention || status != tr("Quota healthy") {
                AdaptiveRow {
                    if !compact && !identity.plan.isEmpty {
                        Text(identity.plan).fontWeight(.medium)
                    }
                    if !status.isEmpty {
                        Label {
                            Text(status).foregroundStyle(.primary)
                        } icon: {
                            if provider.quotaNeedsAttention {
                                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                            } else if status == tr("Quota healthy") {
                                Image(systemName: "checkmark.circle").foregroundStyle(.readingDetail)
                            } else {
                                Image(systemName: "info.circle").foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                .font(.footnote)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private var details: some View {
        let credits = provider["resetCredits"]
        let available = credits["availableCount"].decimal ?? credits["available"].decimal ?? credits["remaining"].decimal
        let total = credits["totalCount"].decimal ?? credits["total"].decimal ?? credits["limit"].decimal
        return VStack(alignment: .leading, spacing: 6) {
            if available != nil || total != nil {
                let value = (available?.formatted() ?? "—") + (total.map { " / " + $0.formatted() } ?? "")
                LabeledContent(tr("Reset credits")) {
                    Text(value).foregroundStyle(.primary)
                }.fontWeight(.medium)
            }
            timestamp("Credit expiry", credits["nextExpiresAt"].text)
            timestamp("Updated", provider["updatedAt"].text)
            if provider.quotaNeedsAttention { timestamp("Next retry", provider["nextRefreshAt"].text) }
        }
        .font(.footnote.monospacedDigit())
    }

    @ViewBuilder private func timestamp(_ label: String, _ value: String) -> some View {
        if !value.isEmpty {
            let full = DisplayTime.local(value)
            let short = DisplayTime.parse(value).map { DisplayTime.quotaTime($0) } ?? full
            LabeledContent(tr(label)) {
                Text(columns == .stacked ? full : short).foregroundStyle(.readingDetail)
            }
            .foregroundStyle(.readingDetail)
            .accessibilityValue(full)
        }
    }
}

private struct QuotaWindow: View {
    let window: Value
    var compact = false
    var title: String?

    var body: some View {
        let percent = window.percent
        let warning = (percent ?? 0) >= 90
        let title = title ?? window.quotaWindowName
        VStack(alignment: .leading, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline) {
                    Text(title).fixedSize()
                    Spacer(minLength: 4)
                    reading.fixedSize()
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(title)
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
                        .font(.footnote.monospacedDigit()).foregroundStyle(.readingDetail)
                }
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .firstTextBaseline) {
                        remaining.fixedSize()
                        Spacer(minLength: 12)
                        reset.fixedSize()
                    }
                    VStack(alignment: .leading, spacing: 4) { remaining; reset }
                }
                .font(.footnote).foregroundStyle(.readingDetail)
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
            Label(tr("Reset at") + " " + DisplayTime.quotaTime(date), systemImage: "clock.arrow.circlepath")
                .accessibilityLabel(tr("Reset at") + " " + date.formatted(date: .abbreviated, time: .shortened))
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
        // The label states exhaustion even without color. Reserve severity
        // colors for the gauge so small percentages keep full contrast.
        return Text(label).fontWeight((window.percent ?? 0) >= 100 ? .bold : .semibold)
            .monospacedDigit().foregroundStyle(.primary)
    }
}
