import SwiftUI

struct AccountProfilesLink: View {
    @Environment(Workspace.self) var app
    var body: some View {
        let feed = app.fingerprints
        switch feed.discovery {
        case .unknown:
            Section {
                Label {
                    Text(tr("Loading")).foregroundStyle(.secondary)
                } icon: {
                    ProgressView().controlSize(.small).accessibilityHidden(true)
                }
                .accessibilityIdentifier("accounts.capability.loading")
            }
        case .supported:
            Section {
                NavigationLink(value: Route.fingerprints) { Label(tr("Model fingerprints"), systemImage: "point.3.connected.trianglepath.dotted") }
                    .badge(feed.pending)
                    .accessibilityIdentifier("accounts.fingerprints")
            }
        case .failed:
            Section {
                Button {
                    Task { await feed.retryDiscovery() }
                } label: {
                    Label(tr("Retry loading Hub features"), systemImage: "arrow.clockwise")
                }
                .accessibilityHint(feed.refreshError)
                .accessibilityIdentifier("accounts.capability.retry")
            }
        case .unsupported:
            EmptyView()
        }
    }
}



extension Value {
    var systemDescription: String {
        [first("osName", "platform"), self["osVersion"].text].filter { !$0.isEmpty }.joined(separator: " ")
    }

    var deviceSymbol: String {
        let os = first("osName", "platform").lowercased()
        if os.contains("mac") || os == "darwin" { return "macwindow" }
        if os.contains("linux") { return "server.rack" }
        return "desktopcomputer"
    }

    var statusSymbol: String {
        switch connectionLabel {
        case "Online": "checkmark.circle.fill"
        case "Offline": "minus.circle"
        case "Waiting for activity": "clock"
        default: "exclamationmark.triangle"
        }
    }

    func matchesDevice(_ search: String, status: String) -> Bool {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        return (status.isEmpty || connectionLabel == status) &&
            (query.isEmpty || [name, deviceID, systemDescription].contains { $0.localizedCaseInsensitiveContains(query) })
    }
}

struct DeviceComparison {
    let devices: [Value]
    let bars: [UsageBar]
    let duplicateNames: Set<String>
    let canCompareCost: Bool
    let byCost: Bool

    init(devices: [Value], scope: Scope, search: String, status: String, cost: Bool = false, money: Money = Money()) {
        let matches = devices.filter { $0.matchesDevice(search, status: status) }
        let duplicates = Set(Dictionary(grouping: devices, by: \.name).filter { $0.value.count > 1 }.keys)
        duplicateNames = duplicates
        // Keep a selected cost metric when a filter matches only devices
        // that didn't report a price. A missing report isn't a free device.
        canCompareCost = devices.contains { $0["periods"][scope.rawValue]["costUsd"].decimal != nil }
        let useCost = cost && canCompareCost
        byCost = useCost
        let field = useCost ? "costUsd" : "totalTokens"
        let sorted = matches.sorted { a, b in
            let left = a["periods"][scope.rawValue][field].decimal
            let right = b["periods"][scope.rawValue][field].decimal
            if left == right { return a.deviceID < b.deviceID }
            guard let left else { return false }
            guard let right else { return true }
            return left > right
        }
        self.devices = sorted
        bars = sorted.compactMap { d in
            let raw = d["periods"][scope.rawValue][field]
            guard let n = useCost ? money.convert(raw) : raw.decimal else { return nil }
            return UsageBar(id: d.deviceID, name: duplicates.contains(d.name) ? d.deviceID : d.name,
                            value: n, reading: useCost ? money(raw) : raw.formatted)
        }
    }
}

struct Devices: View {
    @Environment(Workspace.self) private var app
    @Environment(\.money) private var money
    @State private var scope = Scope.today
    @State private var search = ""
    @State private var status = ""
    @State private var cost = false

    var body: some View {
        let devices = app.stats.devices
        let online = "\(app.stats.onlineCount) / \(devices.count) " + tr("Online")
        let subtitle = status.isEmpty ? online : online + " · " + tr(status)
        let comparison = DeviceComparison(devices: devices, scope: scope, search: search, status: status,
                                          cost: cost, money: money)
        let hasDevices = app.stats.validStats && !devices.isEmpty
        ScrollViewReader { reader in
            readings(comparison, subtitle: hasDevices ? subtitle : "")
                .onChange(of: status) { reader.scrollTo(ReportAnchor.top, anchor: .top) }
        }
        .navigationTitle(tr("devices"))
        .readingSearch(text: $search, prompt: tr("Search devices"))
        .toolbar {
            if hasDevices {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Picker(tr("Status"), selection: $status) {
                            Text(tr("All devices")).tag("")
                            ForEach(["Online", "Offline", "Waiting for activity", "No clients found"], id: \.self) {
                                Text(tr($0)).tag($0)
                            }
                        }
                    } label: {
                        Label(tr("Status"), systemImage: status.isEmpty ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill")
                    }
                    .accessibilityValue(tr(status.isEmpty ? "All devices" : status))
                    .tint(.primary)
                    .accessibilityIdentifier("devices.status")
                }
            }
        }
    }

    @ViewBuilder private func readings(_ comparison: DeviceComparison, subtitle: String) -> some View {
        let surface = FilteredReport {
            ChoicePicker(title: tr("Period"), selection: $scope) {
                ForEach(Scope.fixed, id: \.self) { Text(tr($0.rawValue)).tag($0) }
            }
            .accessibilityIdentifier("devices.period")
        } content: {
            if #unavailable(iOS 26), !subtitle.isEmpty {
                Label(subtitle, systemImage: "desktopcomputer").font(.subheadline)
            }
            if !app.stats.validStats {
                if app.banner.isEmpty { ProgressView(tr("Loading")).frame(maxWidth: .infinity) }
            } else if app.stats.devices.isEmpty {
                EmptyState(symbol: "desktopcomputer", message: "No devices")
            } else if comparison.devices.isEmpty {
                EmptyState(symbol: "magnifyingglass", message: "No matches")
            } else {
                UsageComparison(title: tr("Device usage"), listTitle: tr("Device list"),
                                bars: comparison.bars, rowCount: comparison.devices.count,
                                canCompareCost: comparison.canCompareCost, cost: $cost, identifier: "devices") {
                    ForEach(comparison.devices, id: \.deviceID) { device in
                        if device.deviceID != comparison.devices.first?.deviceID { Divider() }
                        NavigationLink(value: Route.device(device.deviceID)) {
                            DeviceRow(device: device, scope: scope,
                                      showID: comparison.duplicateNames.contains(device.name),
                                      byCost: comparison.byCost)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("device." + device.deviceID)
                    }
                }
            }
        }
        if #available(iOS 26, *) {
            surface.navigationSubtitle(Text(subtitle))
        } else {
            surface
        }
    }
}

private struct DeviceRow: View {
    @Environment(\.money) private var money
    let device: Value
    let scope: Scope
    let showID: Bool
    let byCost: Bool

    var body: some View {
        let period = device["periods"][scope.rawValue]
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Label(device.name, systemImage: device.deviceSymbol).font(.headline)
                Spacer()
                Image(systemName: "chevron.forward").font(.caption.bold()).foregroundStyle(.secondary)
            }
            if showID {
                Text(device.deviceID).font(.caption.monospaced()).foregroundStyle(.readingDetail)
            }
            metadata
            let tokens = period["totalTokens"].formatted + " " + tr("Tokens")
            let price = money(period["costUsd"])
            LabeledContent {
                Text(byCost ? tokens : price).foregroundStyle(.readingDetail)
            } label: {
                Text(byCost ? price : tokens).fontWeight(.medium)
            }
            .font(.subheadline.monospacedDigit())
            if period["estimated"].yes { Text(tr("Estimated")).font(.caption).foregroundStyle(.readingDetail) }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var metadata: some View {
        let status = AdaptiveRow {
            DeviceStatus(device: device)
            if !device.systemDescription.isEmpty { Text(device.systemDescription).foregroundStyle(.readingDetail) }
        }
        .font(.subheadline)
        let updated = device.first("receivedAt", "updatedAt")
        if updated.isEmpty {
            status
        } else {
            let time = ReadingTimestamp(label: "Last report", value: updated, compact: true)
                .font(.footnote.monospacedDigit())
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline) {
                    status.fixedSize()
                    Spacer(minLength: 12)
                    time.fixedSize()
                }
                VStack(alignment: .leading, spacing: 6) { status; time }
            }
        }
    }
}

private struct DeviceStatus: View {
    let device: Value
    var body: some View {
        Label {
            Text(tr(device.connectionLabel))
        } icon: {
            Image(systemName: device.statusSymbol)
                .foregroundStyle(device.connectionLabel == "Online" ? JiranPalette.healthyText : .secondary)
        }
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
    @State private var expandedPeriods: Set<Scope> = [.today]
    @State var busy = false
    var summary: Value { app.stats.devices.first { $0.deviceID == id } ?? .null }
    @State private var actionError = ""
    private var proposedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        Surface(wide: true) {
            if detail == .null || !error.isEmpty { LoadError(message: error) { app.retry += 1 } }
            if detail != .null {
                ReadingPair {
                    VStack(spacing: 16) {
                        Card(tr("Device information"), symbol: "info.circle") {
                            DeviceStatus(device: summary)
                            if !detail.systemDescription.isEmpty {
                                LabeledContent(tr("Operating system"), value: detail.systemDescription)
                            }
                            let runtime = detail["agentRuntime"].text
                            let agent = [["desktop", "agent"].contains(runtime) ? tr("runtime." + runtime) : runtime, detail["agentVersion"].text]
                                .filter { !$0.isEmpty }.joined(separator: " ")
                            if !agent.isEmpty { LabeledContent(tr("Collector"), value: agent) }
                            let updated = summary.first("receivedAt", "updatedAt")
                            if !updated.isEmpty {
                                LabeledContent(tr("Last report"), value: DisplayTime.local(updated))
                            }
                        }
                        Card(tr("Usage details"), symbol: "chart.pie") {
                            ForEach(Scope.fixed, id: \.self) { s in
                                let p = detail["periods"][s.rawValue]
                                DisclosureGroup(isExpanded: Binding(
                                    get: { expandedPeriods.contains(s) },
                                    set: { open in
                                        if open { expandedPeriods.insert(s) } else { expandedPeriods.remove(s) }
                                    }
                                )) {
                                    LabeledContent(tr("Cost"), value: money(p["costUsd"]))
                                    ForEach(p["clients"].ranked, id: \.self) { key in
                                        LabeledContent(Tool.name(key), value: p["clients"][key].formatted)
                                        ForEach(p["clientModels"][key].ranked, id: \.self) { model in
                                            LabeledContent(model, value: p["clientModels"][key][model].formatted)
                                                .font(.footnote).foregroundStyle(.readingDetail)
                                        }
                                    }
                                } label: {
                                    LabeledContent(tr(s.rawValue), value: p["totalTokens"].formatted)
                                        .monospacedDigit()
                                }
                            }
                        }
                    }
                    VStack(spacing: 16) {
                        if !detail["clientStatus"].dict.isEmpty || detail["wslStatus"] != .null {
                            Card(tr("Tool status"), symbol: "wrench.and.screwdriver") {
                                let tools = detail["clientStatus"]
                                let other = ["missing", "not-installed", "disabled", "not-running"]
                                let absent = tools.ranked.filter { other.contains(tools[$0].text) }
                                ForEach(tools.ranked.filter { !other.contains(tools[$0].text) }, id: \.self) { key in
                                    LabeledContent { Text(statusName(tools[key].text)) } label: { Tool(key) }
                                }
                                if !absent.isEmpty {
                                    DisclosureGroup(tr("Other tools") + " (\(absent.count))") {
                                        ForEach(absent, id: \.self) { key in
                                            LabeledContent { Text(statusName(tools[key].text)) } label: { Tool(key) }
                                        }
                                    }
                                }
                                if detail["wslStatus"] != .null {
                                    LabeledContent("WSL", value: statusName(detail["wslStatus"]["state"].text))
                                    ForEach(["detected", "withData"], id: \.self) { field in
                                        let clients = detail["wslStatus"][field].rows.map { Tool.name($0.text) }
                                        LabeledContent(tr(field), value: clients.isEmpty ? "—" : clients.formatted())
                                    }
                                }
                            }
                        }
                        Card(tr("Device ID"), symbol: "tag") {
                            TextField(tr("Device ID"), text: $name)
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                                .deviceFieldStyle()
                                .accessibilityIdentifier("device.name")
                            if !actionError.isEmpty {
                                Label(actionError, systemImage: "exclamationmark.triangle")
                                    .foregroundStyle(JiranPalette.red)
                            }
                            Button(tr("Rename")) { change(false) }
                                .buttonStyle(.bordered).controlSize(.large)
                                .disabled(proposedName == id || proposedName.isEmpty)
                            Divider()
                            Button(tr("Delete device"), role: .destructive) { deleting = true }
                                .buttonStyle(.bordered).controlSize(.large).tint(.red)
                                .confirmationDialog(tr("Delete device") + " · " + id, isPresented: $deleting, titleVisibility: .visible) {
                                    Button(tr("Delete"), role: .destructive) { change(true) }
                                    Button(tr("Cancel"), role: .cancel) {}
                                }
                        }.disabled(busy)
                    }
                }
            }
        }
        .navigationTitle(summary.name.isEmpty ? id : summary.name)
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
    private func statusName(_ state: String) -> String {
        switch state {
        case "active", "waiting", "missing", "no-data", "not-running", "not-installed", "disabled":
            tr("client." + state)
        default: state
        }
    }

    func change(_ delete: Bool) {
        guard let hub = app.hub,!busy else { return }
        busy = true
        actionError = ""
        let next = proposedName
        Task {
            defer { busy = false }
            do {
                let path = "devices/"+(try Hub.segment(id))
                if delete { _ = try await hub.call(path,"DELETE") }
                else { _ = try await hub.call(path+"/rename","POST",.map(["deviceId":.string(next)])) }
                await app.refresh()
                dismiss()
            } catch { actionError = error.localizedDescription }
        }
    }
}

struct ReportedLimits: View {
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

    }

    @ViewBuilder private func quotaRows(_ rows: [QuotaReading]) -> some View {
        let peers = rows.map(\.value)
        ForEach(rows) { row in
            if row.id != rows.first?.id { Divider() }
            ReportedQuotaRow(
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

struct ReportedQuotaRow: View {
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
