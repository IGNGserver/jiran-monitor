import SwiftUI
import Charts

struct More: View {
    @Environment(Workspace.self) var app
    var body: some View {
        List {
            Section {
                link(.sessions(), "Sessions", "text.bubble")
                link(.projects, "Projects", "folder")
            }
            Section {
                link(.accounts, "accounts", "person.2")
                link(.pricing, "pricing", "tag")
            }
            Section {
                link(.widgets, "Widgets", "square.grid.2x2")
                link(.settings, "Settings", "gearshape")
            }
            // Keep the variable row after all fixed destinations, including
            // local settings, so a response never moves a visible target.
            let feed = app.fingerprints
            switch feed.discovery {
            case .unknown:
                Section {
                    Label {
                        Text(tr("Loading")).foregroundStyle(.secondary)
                    } icon: {
                        ProgressView().controlSize(.small).accessibilityHidden(true)
                    }
                    .accessibilityIdentifier("more.capability.loading")
                }
            case .supported:
                Section {
                    link(.fingerprints, "Model fingerprints", "point.3.connected.trianglepath.dotted")
                        .badge(feed.pending)
                        .accessibilityIdentifier("more.fingerprints")
                }
            case .failed:
                Section {
                    Button {
                        Task { await feed.retryDiscovery() }
                    } label: {
                        Label(tr("Retry loading Hub features"), systemImage: "arrow.clockwise")
                    }
                    .accessibilityHint(feed.refreshError)
                    .accessibilityIdentifier("more.capability.retry")
                }
            case .unsupported:
                EmptyView()
            }
        }
    }

    private func link(_ route: Route, _ title: String, _ symbol: String) -> some View {
        NavigationLink(value: route) { Label(tr(title), systemImage: symbol) }
    }
}

struct Devices: View {
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    @State var scope = Scope.today
    var body: some View {
        Surface(wide: true) {
            let devices = app.stats.devices
            ChoicePicker(title: tr("Compare"), selection: $scope) {
                ForEach(Scope.fixed,id:\.self) { Text(tr($0.rawValue)).tag($0) }
            }
            if !app.stats.validStats {
                if app.banner.isEmpty { ProgressView(tr("Loading")).frame(maxWidth: .infinity) }
            } else if devices.isEmpty {
                EmptyState(symbol: "desktopcomputer", message: "No devices")
            }
            else {
                Card(tr("Compare")) {
                    LabeledContent(tr(scope.rawValue), value: "\(app.stats.onlineCount) / \(devices.count) " + tr("Online"))
                    Chart(devices,id:\.deviceID) { d in
                        if let tokens = d["periods"][scope.rawValue]["totalTokens"].double {
                            BarMark(x:.value(tr("Tokens"),tokens),y:.value(tr("devices"),d.name))
                                .foregroundStyle(JiranBrand.selection)
                        }
                    }.frame(height:CGFloat(max(3,devices.count))*36)
                }
                Card {
                    ForEach(Array(devices.enumerated()), id: \.element.deviceID) { index, d in
                        if index > 0 { Divider() }
                        NavigationLink(value: Route.device(d.deviceID)) {
                            let p = d["periods"][scope.rawValue]
                            let osLine = [d.first("osName","platform"), d["osVersion"].text]
                                .filter { !$0.isEmpty }.joined(separator: " ")
                            HStack(alignment: .center, spacing: 10) {
                                VStack(alignment: .leading, spacing: 2) {
                                    HStack(spacing: 6) {
                                        Label(d.name, systemImage: "desktopcomputer")
                                            .font(.subheadline.weight(.semibold))
                                            .lineLimit(1)
                                        Text(tr(d.connectionLabel))
                                            .font(.caption2.weight(.medium))
                                            .foregroundStyle(d.connectionLabel == "Online" ? Color.green : .secondary)
                                    }
                                    if !osLine.isEmpty {
                                        Text(osLine).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                    }
                                }
                                Spacer(minLength: 8)
                                VStack(alignment: .trailing, spacing: 2) {
                                    Text(DisplayFormat.tokensWithUnit(p["totalTokens"]))
                                        .font(.subheadline.monospacedDigit())
                                    Text(money(p["costUsd"]))
                                        .font(.caption.monospacedDigit())
                                        .foregroundStyle(.secondary)
                                }
                            }
                            .padding(.vertical, 2)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("device." + d.deviceID)
                    }
                }
            }
        }.navigationTitle(tr("devices"))
    }
}

struct DeviceDetail: View {
    let id: String
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    @Environment(\.dismiss) var dismiss
    @State var detail = Value.null
    @State var error = ""
    @State var name = ""
    @State var deleting = false
    @State var busy = false
    var summary: Value { app.stats.devices.first { $0.deviceID == id } ?? .null }
    var body: some View {
        Surface {
            if detail == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            if detail != .null {
                Card(summary.name) {
                    let osText = [detail.first("osName","platform"), detail["osVersion"].text]
                        .filter { !$0.isEmpty }.joined(separator: " ")
                    let runtimeText = [detail["agentRuntime"].text, detail["agentVersion"].text]
                        .filter { !$0.isEmpty }.joined(separator: " ")
                    let subtitle = [osText, runtimeText].filter { !$0.isEmpty }.joined(separator: " · ")
                    if !subtitle.isEmpty {
                        Text(subtitle).font(.subheadline).foregroundStyle(.secondary)
                    }
                    let reported = summary.first("receivedAt","updatedAt")
                    if !reported.isEmpty {
                        Text(String(format: tr("device.lastReported"), DisplayFormat.relativeTime(reported)))
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    ForEach(Scope.fixed,id:\.self) { s in
                        let p = detail["periods"][s.rawValue]
                        DisclosureGroup(tr(s.rawValue)+" · "+p["totalTokens"].formatted) {
                            LabeledContent(tr("Cost"),value:money(p["costUsd"]))
                            ForEach(p["clients"].ranked,id:\.self) { key in
                                LabeledContent(Tool.name(key),value:p["clients"][key].formatted)
                                ForEach(p["clientModels"][key].ranked,id:\.self) { m in
                                    LabeledContent(m,value:p["clientModels"][key][m].formatted).font(.caption)
                                }
                            }
                        }
                    }
                }
                Card(tr("Status")) {
                    ForEach(detail["clientStatus"].ranked,id:\.self) { key in
                        LabeledContent(Tool.name(key), value: DisplayFormat.clientStatusLabel(detail["clientStatus"][key].text))
                    }
                    if detail["wslStatus"] != .null {
                        LabeledContent("WSL", value: DisplayFormat.wslStatusLabel(detail["wslStatus"]["state"].text))
                        ForEach(["detected","withData"],id:\.self) { field in
                            let items = detail["wslStatus"][field].rows.map(\.text).filter { !$0.isEmpty }
                            if !items.isEmpty {
                                LabeledContent(tr(field), value: items.joined(separator: ", "))
                            }
                        }
                    }
                }
                Card {
                    TextField(tr("Device ID"), text: $name)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .deviceFieldStyle()
                        .accessibilityIdentifier("device.name")
                    Button(tr("Rename")) { change(false) }.disabled(busy || name == id || name.trimmingCharacters(in:.whitespaces).isEmpty)
                    Button(tr("Delete"),role:.destructive) { deleting = true }
                        .confirmationDialog(tr("Delete")+" "+summary.name+"?",isPresented:$deleting,titleVisibility:.visible) {
                            Button(tr("Delete"),role:.destructive) { change(true) }
                        }
                }.disabled(busy)
            }
        }
        .navigationTitle(summary.name)
        .task(id:summary.first("detailRevision","updatedAt","receivedAt")+String(app.retry)) {
            guard let hub = app.hub else { return }
            error = ""
            do {
                let d: Value
                if summary["periods"]["today"]["clients"] != .null { d = summary }
                else { d = try await hub.call("devices/"+Hub.segment(id))["device"] }
                try Task.checkCancellation()
                guard d.deviceID == id else { throw Failure.invalid }
                if detail == .null { name = d.deviceID }
                detail = d
            } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
    }
    func change(_ delete: Bool) {
        guard let hub = app.hub,!busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                let path = "devices/"+(try Hub.segment(id))
                if delete { _ = try await hub.call(path,"DELETE") }
                else { _ = try await hub.call(path+"/rename","POST",.map(["deviceId":.string(name.trimmingCharacters(in:.whitespacesAndNewlines))])) }
                await app.refresh()
                dismiss()
            } catch { self.error = error.localizedDescription }
        }
    }
}

struct Limits: View {
    @Environment(Workspace.self) var app
    @State private var expandedKeys: Set<String> = []
    @State private var didAutoExpand = false
    @State private var source = ""
    @State private var provider = ""

    var body: some View {
        let rows = app.stats.quotas(at: app.now)
        let groups = QuotaGroups(rows, source: source, provider: provider)
        let updatedAt = app.stats["limits"]["updatedAt"].text
        Surface {
            if !app.stats.validStats {
                if app.banner.isEmpty { ProgressView(tr("Loading")).frame(maxWidth: .infinity) }
            } else if rows.isEmpty {
                EmptyState(symbol: "gauge.with.dots.needle.67percent", message: "No quotas")
            } else {
                Card {
                    HStack(alignment: .firstTextBaseline) {
                        Text(tr("Quota")).font(.headline)
                        Spacer()
                        if !updatedAt.isEmpty {
                            Text(String(format: tr("limit.updatedAt"), DisplayFormat.relativeTime(updatedAt)))
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    if groups.hasReports {
                        AdaptiveRow {
                            Picker(tr("Provider"), selection: Binding(get: { groups.provider }, set: { provider = $0 })) {
                                Text(tr("limit.allProviders")).tag("")
                                ForEach(groups.providers, id: \.self) { id in
                                    Text(DisplayFormat.providerName(id)).tag(id)
                                }
                            }
                            Picker(tr("Source"), selection: Binding(get: { groups.source }, set: { source = $0 })) {
                                Text(tr("limit.allSources")).tag("")
                                ForEach(groups.sources) { item in Text(item.name).tag(item.id) }
                            }
                        }
                        .pickerStyle(.menu)
                        .filterActions()
                    } else {
                        quotaRows(rows)
                    }
                }
                .onAppear {
                    if !didAutoExpand && rows.count == 1 {
                        didAutoExpand = true
                        expandedKeys = [rows[0].id]
                    }
                }
                if groups.hasReports {
                    if groups.sections.isEmpty {
                        EmptyState(symbol: "line.3.horizontal.decrease", message: "No quotas")
                    }
                    ForEach(groups.sections) { section in
                        Card(DisplayFormat.providerName(section.id)) {
                            ForEach(section.groups) { group in
                                if section.groups.count > 1 || group.id != QuotaReading.managed {
                                    Text(group.source.name)
                                        .font(.subheadline.weight(.semibold))
                                        .foregroundStyle(.secondary)
                                        .accessibilityAddTraits(.isHeader)
                                }
                                quotaRows(group.rows)
                            }
                        }
                    }
                }
            }
            if !app.stats.devices.isEmpty {
                Card(tr("devices")) {
                    ForEach(Array(app.stats.devices.enumerated()), id: \.element.deviceID) { index, d in
                        if index > 0 { Divider() }
                        NavigationLink(value: Route.device(d.deviceID)) {
                            HStack {
                                Label(d.name, systemImage: "desktopcomputer")
                                    .font(.subheadline)
                                    .lineLimit(1)
                                Spacer()
                                Text(tr(d.connectionLabel))
                                    .font(.caption)
                                    .foregroundStyle(d.connectionLabel == "Online" ? Color.green : .secondary)
                                Image(systemName: "chevron.right")
                                    .font(.caption2.weight(.semibold))
                                    .foregroundStyle(.tertiary)
                            }
                            .padding(.vertical, 2)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .onChange(of: groups.source) { source = groups.source }
        .onChange(of: groups.provider) { provider = groups.provider }
        .navigationTitle(tr("Quota"))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                NavigationLink(value: Route.accounts) {
                    Label(tr("accounts"), systemImage: "person.2")
                }
            }
        }
    }

    @ViewBuilder private func quotaRows(_ rows: [QuotaReading]) -> some View {
        let peers = rows.map(\.value)
        ForEach(rows) { row in
            if row.id != rows.first?.id { Divider() }
            QuotaRow(
                reading: row,
                peers: peers,
                expanded: expandedKeys.contains(row.id),
                onToggle: {
                    withAnimation(.snappy(duration: 0.2)) {
                        if expandedKeys.contains(row.id) { expandedKeys.remove(row.id) }
                        else { expandedKeys.insert(row.id) }
                    }
                }
            )
        }
    }
}

struct QuotaStatusBadge: View {
    let status: QuotaStatusInfo

    private var color: Color {
        switch status.tone {
        case .ok: .green
        case .warn: .orange
        case .critical: .red
        case .neutral: .secondary
        }
    }

    var body: some View {
        HStack(spacing: 4) {
            Circle().fill(color).frame(width: 6, height: 6)
            Text(status.label)
                .font(.caption2.weight(.semibold))
                .lineLimit(1)
        }
        .foregroundStyle(color)
        .padding(.horizontal, 7)
        .padding(.vertical, 3)
        .background(color.opacity(0.14), in: Capsule())
        .fixedSize()
    }
}

struct QuotaRow: View {
    var reading: QuotaReading
    private var provider: Value { reading.value }
    var peers: [Value] = []
    var compact = false
    var expanded = false
    var onToggle: (() -> Void)? = nil
    @Environment(\.money) var money

    private var providerId: String { provider["provider"].text }
    private var displayName: String { DisplayFormat.limitAccountDisplayName(provider, peers: peers) }
    private var metaLine: String {
        let brand = Tool.name(providerId)
        let plan = DisplayFormat.planLabel(provider)
        let email = provider["accountEmail"].text.trimmingCharacters(in: .whitespacesAndNewlines)
        var parts: [String] = []
        if !brand.isEmpty && brand.caseInsensitiveCompare(displayName) != .orderedSame {
            parts.append(brand)
        }
        if compact && reading.reported { parts.append(reading.sourceName) }
        if !plan.isEmpty { parts.append(plan) }
        if !email.isEmpty && email.caseInsensitiveCompare(displayName) != .orderedSame {
            parts.append(email)
        }
        return parts.joined(separator: " · ")
    }

    var body: some View {
        let remaining = DisplayFormat.headlineRemaining(provider)
        let status = reading.status
        VStack(alignment: .leading, spacing: 8) {
            if let onToggle, !compact {
                Button(action: onToggle) {
                    summaryHeader(remaining: remaining, status: status, showChevron: true)
                }
                .buttonStyle(.plain)
            } else {
                summaryHeader(remaining: remaining, status: status, showChevron: false)
            }
            if reading.reported && !compact {
                let observed = provider["updatedAt"].text
                if !observed.isEmpty {
                    let key = reading.stale ? tr("limit.lastKnown") : tr("limit.reported")
                    Text(String(format: key, DisplayFormat.relativeTime(observed)))
                        .font(.caption).foregroundStyle(.secondary)
                } else {
                    Text(tr("limit.waiting")).font(.caption).foregroundStyle(.secondary)
                }
            }
            if !compact && expanded {
                detailsBody
                    .padding(.top, 2)
            }
        }
        .padding(.vertical, 2)
    }

    private func summaryHeader(remaining: Double?, status: QuotaStatusInfo, showChevron: Bool) -> some View {
        AdaptiveRow {
            HStack(spacing: 8) {
                if Tool.branding[providerId] != nil {
                    Image("client-" + providerId)
                        .resizable().scaledToFit()
                        .frame(width: 24, height: 24)
                        .accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(displayName)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                    if !metaLine.isEmpty {
                        Text(metaLine)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(reading.reported && compact ? 2 : 1)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            AdaptiveRow {
                if let remaining {
                    Text(String(format: tr("limit.remaining"), (remaining / 100).formatted(.percent.precision(.fractionLength(0)))))
                        .font(.caption.monospacedDigit().weight(.medium))
                        .foregroundStyle(.secondary)
                } else if (compact || !expanded), let amount = DisplayFormat.absoluteQuota(provider) {
                    Text(amount).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                }
                HStack(spacing: 6) {
                    QuotaStatusBadge(status: status)
                    if showChevron {
                        Image(systemName: expanded ? "chevron.up" : "chevron.down")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.tertiary)
                    }
                }
            }
        }
        .contentShape(Rectangle())
    }

    @ViewBuilder private var detailsBody: some View {
        let meterWindows = DisplayFormat.meteredWindows(provider)
        let balance = provider["balance"]
        let balanceAmount = balance["amount"].decimal
        let resetCredits = DisplayFormat.resetCreditsText(provider["resetCredits"])

        VStack(alignment: .leading, spacing: 8) {
            if let amount = balanceAmount {
                let currency = balance["currency"].text.trimmingCharacters(in: .whitespacesAndNewlines)
                LabeledContent(tr("Balance"), value: currency.isEmpty ? amount.formatted() : "\(amount.formatted()) \(currency)")
                    .font(.caption)
            } else if provider["balanceUsd"] != .null {
                LabeledContent(tr("Balance"), value: money(provider["balanceUsd"]))
                    .font(.caption)
            }
            ForEach(Array(DisplayFormat.creditWindows(provider).enumerated()), id: \.offset) { _, credit in
                LabeledContent(DisplayFormat.windowDisplayLabel(credit), value: DisplayFormat.creditAmount(credit))
                    .font(.caption)
                if let reset = DisplayFormat.resetLabel(credit) {
                    Text(reset).font(.caption2).foregroundStyle(.secondary)
                }
            }
            if let resetCredits {
                Text(resetCredits)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            if providerId.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == "antigravity",
               let grouped = DisplayFormat.groupAntigravityWindows(meterWindows) {
                ForEach(Array(grouped.groups.enumerated()), id: \.offset) { _, group in
                    VStack(alignment: .leading, spacing: 6) {
                        Text(group.title)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        ForEach(Array(group.items.enumerated()), id: \.offset) { _, w in
                            windowBar(w)
                        }
                    }
                }
                ForEach(Array(grouped.ungrouped.enumerated()), id: \.offset) { _, w in
                    windowBar(w)
                }
            } else {
                ForEach(Array(meterWindows.enumerated()), id: \.offset) { _, w in
                    windowBar(w)
                }
            }

            let nextRefresh = provider["nextRefreshAt"].text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !reading.reported, !nextRefresh.isEmpty,
               provider["stale"].yes || !["ok", "disabled", ""].contains(provider["status"].text.lowercased()) {
                LabeledContent(tr("Next retry"), value: DisplayFormat.relativeTime(nextRefresh))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
    }

    @ViewBuilder private func windowBar(_ w: Value) -> some View {
        let used = w.percent ?? 0
        let remaining = min(100, max(0, 100 - used))
        let status = DisplayFormat.limitStatus(remainingPercent: remaining)
        let tint: Color = switch reading.stale ? QuotaTone.neutral : status.tone {
        case .critical: .red
        case .warn: .orange
        case .ok: .green
        case .neutral: .secondary
        }
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline) {
                Text(DisplayFormat.windowDisplayLabel(w))
                    .font(.caption)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Text(String(format: tr("limit.remaining"), (remaining / 100).formatted(.percent.precision(.fractionLength(0)))))
                    .font(.caption.monospacedDigit().weight(.semibold))
                    .foregroundStyle(tint)
            }
            ProgressView(value: remaining, total: 100)
                .tint(tint)
                .accessibilityHidden(true)
            let usageText: String? = w["limit"] != .null
                ? "\(w["used"].decimal?.formatted() ?? "—") / \(w["limit"].decimal?.formatted() ?? "—")"
                : nil
            let resetText = DisplayFormat.resetLabel(w)
            if usageText != nil || resetText != nil {
                HStack(spacing: 8) {
                    if let resetText {
                        Text(resetText).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    if let usageText {
                        Text(usageText).font(.caption2.monospacedDigit()).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
            }
        }
    }
}
