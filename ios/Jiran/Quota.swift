import SwiftUI

/// Only human-readable fields supplied by the Hub belong in account labels.
struct QuotaIdentity {
    let name: String
    let email: String
    let plan: String
    let alias: String

    init(_ provider: Value, service: String) {
        func trimmed(_ value: String) -> String {
            value.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let label = trimmed(provider.first("accountLabel", "label"))
        let login = trimmed(provider.first("accountName", "name"))
        let handles = [provider["accountKey"].text, provider["accountId"].text].map { trimmed($0).lowercased() }
        func visible(_ value: String) -> String {
            let text = trimmed(value)
            return handles.contains(text.lowercased()) ? "" : text
        }
        let address = visible(provider["accountEmail"].text)
        let tier = visible(provider.first("planLabel", "plan", "planType"))
        let excluded = handles + [service, provider["provider"].text, "Antigravity Remote", tier, address].map { $0.lowercased() }
        let distinctLabel = excluded.contains(label.lowercased()) ? "" : label
        let workspace = provider["workspaceKind"].text == "personal" ? tr("Personal workspace") : ""
        let title = [login, workspace, address.isEmpty || !tier.isEmpty ? distinctLabel : ""]
            .first { !$0.isEmpty && !excluded.contains($0.lowercased()) } ?? ""
        name = title.isEmpty ? address : title
        email = title.isEmpty ? "" : address
        plan = [tier, distinctLabel].first { !$0.isEmpty && $0.caseInsensitiveCompare(title) != .orderedSame &&
            $0.caseInsensitiveCompare(address) != .orderedSame && !$0.contains("@") } ?? ""
        // Older Hubs also used the label for the plan or the only visible name.
        let repeated = [name, plan, service + " " + plan, service + " (" + plan + ")"]
        alias = repeated.contains { $0.caseInsensitiveCompare(distinctLabel) == .orderedSame } ? "" : distinctLabel
    }
}

enum QuotaScope: String, CaseIterable {
    case all = "All quotas", low = "Low quota", attention = "Quota sync issues"

    func includes(_ provider: Value) -> Bool {
        switch self {
        case .all: true
        case .low: provider["windows"].rows.contains { ($0.percent ?? -1) > 80 }
        case .attention: provider.quotaNeedsAttention
        }
    }

    var emptyReason: EmptyAccountFilter.Reason {
        switch self {
        case .all: .search
        case .attention: .syncIssues
        case .low: .low
        }
    }
}

extension Value {
    @MainActor var quotaIdentity: QuotaIdentity { QuotaIdentity(self, service: Tool.name(self["provider"].text)) }
    @MainActor var quotaAccounts: [QuotaAccount] { QuotaAccount.rows(quotas) { Tool.name($0) } }

    @MainActor func matchesQuota(_ search: String) -> Bool {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return true }
        let identity = quotaIdentity
        return [Tool.name(self["provider"].text), self["provider"].text, identity.name, identity.alias, identity.email, identity.plan]
            .contains { $0.localizedCaseInsensitiveContains(query) }
    }

    var quotaWindows: [Value] {
        reportedQuotaWindows.sorted { ($0.percent ?? -1) > ($1.percent ?? -1) }
    }

    var hasQuotaReadings: Bool {
        !reportedQuotaWindows.isEmpty || self["balance"]["amount"].decimal != nil || self["balanceUsd"].decimal != nil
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

    var body: some View {
        let providers = app.stats.quotaAccounts
        let tools = Set(providers.map(\.id.service).filter { !$0.isEmpty }).sorted()
        ScrollViewReader { reader in
            quotaContent(providers)
                .onChange(of: tool) { previous, _ in
                    // A deliberate filter change should reveal the first match.
                    // A provider vanishing on refresh must not move the reader.
                    if previous.isEmpty || tools.contains(previous) {
                        reader.scrollTo(ReportAnchor.top, anchor: .top)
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

    private func quotaContent(_ providers: [QuotaAccount]) -> some View {
        let matches = providers.filter { (tool.isEmpty || $0.id.service == tool) && $0.provider.matchesQuota(search) }
        let groups = Dictionary(grouping: matches.filter { scope.includes($0.provider) }, by: \.id.service)
        return FilteredReport(showsScope: app.stats.validStats && !providers.isEmpty) {
            ChoicePicker(title: tr("Quota"), selection: $scope, showsMenuTitle: false) {
                ForEach(QuotaScope.allCases, id: \.self) { filter in
                    let count = matches.filter { filter.includes($0.provider) }.count
                    Text(tr(filter.rawValue) + " " + count.formatted()).tag(filter)
                }
            }
            .accessibilityIdentifier("quota.scope")
        } content: {
            if !app.stats.validStats {
                if app.banner.isEmpty { ProgressView(tr("Loading")).frame(maxWidth: .infinity) }
            } else if providers.isEmpty {
                EmptyState(symbol: "gauge.with.dots.needle.67percent", message: "No quotas")
            } else {
                if scope == .all && !matches.isEmpty {
                    QuotaSummary(accounts: matches)
                }
                if groups.isEmpty {
                    EmptyAccountFilter(reason: search.isEmpty && tool.isEmpty ? scope.emptyReason : .search) {
                        scope = .all
                        tool = ""
                        search = ""
                    }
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
                                        .symbolRenderingMode(.monochrome)
                                    Spacer()
                                    Image(systemName: "chevron.forward").font(.caption.bold()).foregroundStyle(.readingDetail)
                                }
                                .frame(minHeight: 44)
                                .contentShape(.rect)
                            }
                            .buttonStyle(.plain)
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

// Filters can overlap. The summary counts each account exactly once, even
// when a stale or failed report also contains a low reading.
struct QuotaHealthCounts {
    private(set) var normal = 0
    private(set) var watch = 0
    private(set) var stale = 0

    init(_ accounts: [QuotaAccount]) {
        for account in accounts {
            let provider = account.provider
            if provider["stale"].yes {
                stale += 1
            } else if QuotaScope.attention.includes(provider) || QuotaScope.low.includes(provider) {
                watch += 1
            } else {
                normal += 1
            }
        }
    }
}

private struct QuotaSummary: View {
    let accounts: [QuotaAccount]
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        let counts = QuotaHealthCounts(accounts)
        let layout = type >= .xxLarge ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
                                      : AnyLayout(HStackLayout(alignment: .top, spacing: 12))
        Card {
            layout {
                count("Quota normal", counts.normal, JiranPalette.healthyText)
                Divider()
                count("Quota watch", counts.watch, JiranPalette.warningText)
                Divider()
                count("Quota stale", counts.stale, .secondary)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func count(_ key: String, _ number: Int, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(tr(key)).font(.subheadline).foregroundStyle(.readingDetail)
            Text(number.formatted()).font(.title2.bold().monospacedDigit())
                .foregroundStyle(number == 0 ? Color.primary : color)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

private struct QuotaGroup: View {
    let name: String
    let rows: [QuotaAccount]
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
                ForEach(rows) { account in
                    Divider()
                    QuotaRow(provider: account.provider, number: account.number,
                             duplicateNumber: account.duplicateNumber, columns: columns)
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
    var duplicateNumber: Int?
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
                    if provider.hasQuotaReadings { readings }
                    details
                }
            } else if !provider.hasQuotaReadings {
                HStack(alignment: .top, spacing: 16) {
                    identity.frame(maxWidth: .infinity, alignment: .leading)
                    details.frame(width: detailsWidth, alignment: .leading)
                }
            } else {
                HStack(alignment: .top, spacing: columns == .spacious ? 24 : 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        identity
                        details
                    }
                    .frame(width: (columns == .spacious ? 308 : columns == .full ? 242 : 184) * max(1, scale),
                           alignment: .leading)
                    readings.frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
    }

    private var detailsWidth: CGFloat { (columns == .spacious ? 186 : 146) * max(1, scale) }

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
        let fallback = (duplicateNumber ?? number).map { tr("Account") + " " + $0.formatted() } ?? tr("Account not reported")
        let suffix = duplicateNumber.map { "#" + $0.formatted() } ?? ""
        let plan = [identity.plan, compact || !identity.name.isEmpty ? suffix : ""]
            .filter { !$0.isEmpty }.joined(separator: " ")
        return VStack(alignment: .leading, spacing: 6) {
            if compact {
                HStack(alignment: .firstTextBaseline) {
                    Tool(provider["provider"].text, size: 24).font(.headline)
                    Spacer(minLength: 4)
                    if !plan.isEmpty {
                        Text(plan).font(.subheadline).foregroundStyle(.readingDetail)
                    }
                }
            }
            if !compact || !identity.name.isEmpty {
                Label {
                    AdaptiveRow {
                        Text(identity.name.isEmpty ? fallback : identity.name)
                            .font(compact ? .subheadline : .headline)
                        if !compact && !identity.alias.isEmpty {
                            Text(identity.alias).font(.subheadline).foregroundStyle(.readingDetail)
                        }
                    }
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
                    if !compact && !plan.isEmpty {
                        Text(plan).fontWeight(.medium)
                    }
                    QuotaStatusLabel(source: provider)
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
            QuotaTimestamp(label: "Credit expiry", value: credits["nextExpiresAt"].text, compact: columns != .stacked)
            QuotaTimestamp(label: "Updated", value: provider["updatedAt"].text, compact: columns != .stacked)
            if provider.quotaNeedsAttention {
                QuotaTimestamp(label: "Next retry", value: provider["nextRefreshAt"].text, compact: columns != .stacked)
            }
        }
        .font(.footnote.monospacedDigit())
    }

}

struct QuotaTimestamp: View {
    let label: String
    let value: String
    var compact = false

    var body: some View {
        if !value.isEmpty {
            let date = DisplayTime.parse(value)
            let full = date?.formatted(date: .abbreviated, time: .shortened) ?? value
            let short = date.map { DisplayTime.quotaTime($0) } ?? full
            ViewThatFits(in: .horizontal) {
                if !compact && full != short { line(full) }
                line(short)
                VStack(alignment: .leading, spacing: 2) {
                    Text(tr(label))
                    Text(short)
                }
            }
            .foregroundStyle(.readingDetail)
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isStaticText)
            .accessibilityLabel(tr(label))
            .accessibilityValue(full)
        }
    }

    private func line(_ text: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(tr(label)).fixedSize()
            if !compact { Spacer(minLength: 8) }
            Text(text).fixedSize()
        }
    }
}

struct QuotaStatusLabel: View {
    let source: Value

    var body: some View {
        let status = source.quotaStatus
        if !status.isEmpty {
            Label {
                Text(status)
            } icon: {
                if source.quotaNeedsAttention {
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(JiranPalette.warningText)
                } else if status == tr("Quota healthy") {
                    Image(systemName: "checkmark.circle").foregroundStyle(.readingDetail)
                } else {
                    Image(systemName: status == tr("Quota disabled") ? "pause.circle" : "info.circle")
                        .foregroundStyle(.secondary)
                }
            }
        }
    }
}

private struct QuotaWindow: View {
    let window: Value
    var compact = false
    var title: String?

    var body: some View {
        let percent = window.percent
        let title = title ?? window.quotaWindowName
        VStack(alignment: .leading, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline) {
                    Text(title).foregroundStyle(.readingDetail).fixedSize()
                    Spacer(minLength: 4)
                    reading.fixedSize()
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).foregroundStyle(.readingDetail)
                    reading
                }
            }
            .font(compact ? .subheadline : .body)
            if let percent, window["showMeter"] != .flag(false) {
                // The adjacent, wrapping text supplies both the label and the spoken value.
                Gauge(value: quotaRemaining(percent), in: 0...100) { EmptyView() }
                    .gaugeStyle(.accessoryLinearCapacity)
                    .tint(quotaTint(used: percent))
                    .accessibilityHidden(true)
            }
            if !compact {
                if let limit = window["limit"].decimal, limit > 0,
                   let available = window["remaining"].decimal ?? window["used"].decimal.map({ limit - $0 }) {
                    Text(max(0, available).formatted() + " / " + limit.formatted() + " " + window["currency"].text)
                        .font(.footnote.monospacedDigit()).foregroundStyle(.readingDetail)
                }
                reset.font(.footnote).foregroundStyle(.readingDetail)
            }
        }.accessibilityElement(children: .combine)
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
            label = remainingReading(percent)
        } else if let remaining = window["remaining"].decimal {
            label = tr("Remaining") + " " + remaining.formatted() + " " + window["currency"].text
        } else if let used = window["used"].decimal {
            label = tr("Used") + " " + used.formatted() + " " + window["currency"].text
        } else {
            label = tr("Not reported")
        }
        // The numeric reading remains legible independently of the gauge color.
        return Text(label).fontWeight((window.percent ?? 0) >= 100 ? .bold : .semibold)
            .monospacedDigit().foregroundStyle(window.percent.map(quotaText) ?? .primary)
    }
}
