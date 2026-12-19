import SwiftUI

struct More: View {
    var body: some View {
        List {
            Section(tr("Usage details")) {
                link(.limits, "Quota", "gauge.with.dots.needle.67percent")
                link(.sessions(), "Sessions", "text.bubble")
                link(.projects, "Projects", "folder")
            }
            Section(tr("Hub management")) {
                link(.accounts, "accounts", "person.2")
                link(.subscriptions, "subscriptions", "creditcard")
                link(.pricing, "pricing", "tag")
            }
            Section(tr("On this device")) {
                link(.widgets, "Widgets", "square.grid.2x2")
                link(.settings, "Settings", "gearshape")
            }
        }
    }

    private func link(_ route: Route, _ title: String, _ symbol: String) -> some View {
        NavigationLink(value: route) { Label(tr(title), systemImage: symbol) }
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

    init(devices: [Value], scope: Scope, search: String, status: String) {
        let matches = devices.filter { $0.matchesDevice(search, status: status) }
        let duplicates = Set(Dictionary(grouping: devices, by: \.name).filter { $0.value.count > 1 }.keys)
        duplicateNames = duplicates
        let sorted = matches.sorted { a, b in
            let left = a["periods"][scope.rawValue]["totalTokens"].decimal
            let right = b["periods"][scope.rawValue]["totalTokens"].decimal
            if left == right { return a.deviceID < b.deviceID }
            guard let left else { return false }
            guard let right else { return true }
            return left > right
        }
        self.devices = sorted
        bars = sorted.compactMap { d in
            let tokens = d["periods"][scope.rawValue]["totalTokens"]
            guard let n = tokens.decimal else { return nil }
            return UsageBar(id: d.deviceID, name: duplicates.contains(d.name) ? d.deviceID : d.name,
                            value: n, reading: tokens.formatted)
        }
    }
}

struct Devices: View {
    @Environment(Workspace.self) private var app
    @State private var scope = Scope.today
    @State private var search = ""
    @State private var status = ""
    @Environment(\.dynamicTypeSize) private var type

    var body: some View {
        let devices = app.stats.devices
        let comparison = DeviceComparison(devices: devices, scope: scope, search: search, status: status)
        Surface(wide: true) {
            ChoicePicker(title: tr("Period"), selection: $scope) {
                ForEach(Scope.fixed, id: \.self) { Text(tr($0.rawValue)).tag($0) }
            }
            .accessibilityIdentifier("devices.period")
            if !app.stats.validStats {
                if app.banner.isEmpty { ProgressView(tr("Loading")).frame(maxWidth: .infinity) }
            } else if devices.isEmpty {
                EmptyState(symbol: "desktopcomputer", message: "No devices")
            } else {
                let layout = type >= .xxLarge ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
                                              : AnyLayout(HStackLayout())
                layout {
                    Label("\(app.stats.onlineCount) / \(devices.count) " + tr("Online"), systemImage: "desktopcomputer")
                        .font(.subheadline.weight(.medium))
                    if type < .xxLarge { Spacer() }
                    Menu {
                        Picker(tr("Status"), selection: $status) {
                            Text(tr("All devices")).tag("")
                            ForEach(["Online", "Offline", "Waiting for activity", "No clients found"], id: \.self) {
                                Text(tr($0)).tag($0)
                            }
                        }
                    } label: {
                        Label(tr(status.isEmpty ? "All devices" : status), systemImage: "line.3.horizontal.decrease")
                    }
                    .accessibilityIdentifier("devices.status")
                    .controlSize(.large)
                    .filterActions()
                }
                if comparison.devices.isEmpty {
                    EmptyState(symbol: "magnifyingglass", message: "No matches")
                } else {
                    ReadingPair {
                        Card(tr("Device usage")) {
                            if let first = comparison.bars.first, comparison.bars.count > 1 {
                                MetricHeadline(label: first.name, value: first.reading)
                            }
                            UsageChart(bars: Array(comparison.bars.prefix(8)), metric: tr("Tokens"))
                            if comparison.bars.count > 8 {
                                Text(tr("First eight")).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        Card(tr("Device list")) {
                            LazyVStack(spacing: 0) {
                                ForEach(comparison.devices, id: \.deviceID) { d in
                                    if d.deviceID != comparison.devices.first?.deviceID { Divider() }
                                    NavigationLink(value: Route.device(d.deviceID)) {
                                        DeviceRow(device: d, scope: scope, showID: comparison.duplicateNames.contains(d.name))
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityIdentifier("device." + d.deviceID)
                                }
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle(tr("devices"))
        .searchable(text: $search, prompt: Text(tr("Search devices")))
    }
}

private struct DeviceRow: View {
    @Environment(\.money) private var money
    let device: Value
    let scope: Scope
    let showID: Bool

    var body: some View {
        let period = device["periods"][scope.rawValue]
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Label(device.name, systemImage: device.deviceSymbol).font(.headline)
                Spacer()
                Image(systemName: "chevron.forward").font(.caption.bold()).foregroundStyle(.secondary)
            }
            if showID {
                Text(device.deviceID).font(.caption.monospaced()).foregroundStyle(.secondary)
            }
            AdaptiveRow {
                DeviceStatus(device: device)
                if !device.systemDescription.isEmpty { Text(device.systemDescription).foregroundStyle(.secondary) }
            }
            .font(.subheadline)
            LabeledContent(period["totalTokens"].formatted + " " + tr("Tokens"), value: money(period["costUsd"]))
                .font(.subheadline.monospacedDigit())
            let updated = device.first("receivedAt", "updatedAt")
            if !updated.isEmpty {
                Label(tr("Last report") + " · " + DisplayTime.local(updated), systemImage: "clock")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if period["estimated"].yes { Text(tr("Estimated")).font(.caption).foregroundStyle(.secondary) }
        }
        .padding(.vertical, 14)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

private struct DeviceStatus: View {
    let device: Value
    var body: some View {
        Label {
            Text(tr(device.connectionLabel))
        } icon: {
            Image(systemName: device.statusSymbol)
                .foregroundStyle(device.connectionLabel == "Online" ? Color.green : .secondary)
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
                        Card(tr("Device information")) {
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
                        Card(tr("Usage details")) {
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
                                                .font(.footnote).foregroundStyle(.secondary)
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
                            Card(tr("Tool status")) {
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
                        Card(tr("Device ID")) {
                            TextField(tr("Device ID"), text: $name)
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                                .deviceFieldStyle()
                                .accessibilityIdentifier("device.name")
                            if !actionError.isEmpty {
                                Label(actionError, systemImage: "exclamationmark.triangle")
                                    .foregroundStyle(.red)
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

struct Limits: View {
    @Environment(Workspace.self) var app
    var body: some View {
        let groups = Dictionary(grouping:app.stats.quotas) { $0["provider"].text }
        Surface(wide: true) {
            NavigationLink(value: Route.accounts) {
                Label(tr("accounts"), systemImage: "person.2")
            }.buttonStyle(.bordered).controlSize(.large)
            if !app.stats.validStats {
                if app.banner.isEmpty { ProgressView(tr("Loading")).frame(maxWidth: .infinity) }
            } else if groups.isEmpty {
                EmptyState(symbol: "gauge.with.dots.needle.67percent", message: "No quotas")
            }
            ReadingGrid {
                ForEach(groups.keys.sorted(),id:\.self) { name in
                    Card(Tool.name(name)) {
                        ForEach(Array((groups[name] ?? []).enumerated()),id:\.offset) { index,p in
                            if index > 0 { Divider() }
                            QuotaRow(provider:p)
                        }
                    }
                }
            }
            if !app.stats.devices.isEmpty {
                Card(tr("devices")) {
                    ForEach(app.stats.devices,id:\.deviceID) { d in
                        NavigationLink(value: Route.device(d.deviceID)) {
                            Label(d.name, systemImage: d.deviceSymbol).frame(minHeight: 44)
                        }
                    }
                }
            }
        }.navigationTitle(tr("Quota"))
    }
}
struct QuotaRow: View {
    var provider: Value
    var compact = false
    var showIdentity = true
    @Environment(\.money) var money
    var body: some View {
        let windows = provider["windows"].rows.sorted { ($0.percent ?? -1) > ($1.percent ?? -1) }
        let plan = provider.first("planLabel", "plan", "planType")
        let status = provider.quotaStatus
        let account = [provider.account, plan == provider.account ? "" : plan].filter { !$0.isEmpty }.joined(separator: " · ")
        VStack(alignment: .leading, spacing: 8) {
            if showIdentity {
                AdaptiveRow {
                    if compact { Tool(provider["provider"].text).font(.headline) }
                    if !account.isEmpty {
                        Text(account).font(compact ? .subheadline : .body)
                            .foregroundStyle(compact ? .secondary : .primary)
                    }
                    if !status.isEmpty {
                        Text(status)
                            .font(.caption.weight(.medium))
                            .foregroundStyle(provider["stale"].yes || status != tr("Quota healthy") ? Color.orange : .secondary)
                    }
                }
            }
            ForEach(Array(windows.prefix(compact ? 1 : windows.count).enumerated()),id:\.offset) { _,w in
                LabeledContent(w.quotaWindowName) {
                    if let percent = w.percent {
                        Text(quotaReading(percent))
                            .monospacedDigit()
                            .fontWeight(percent >= 90 ? .semibold : .regular)
                            .foregroundStyle(.primary)
                    } else {
                        Text(tr("Not reported"))
                    }
                }
                .font(compact ? .subheadline : .body)
                if let p = w.percent,w["showMeter"] != .flag(false) {
                    ProgressView(value:min(100,max(0,p)),total:100).tint(p >= 90 ? Color.orange : .accentColor).accessibilityHidden(true)
                }
                if !compact {
                    if w["limit"] != .null { Text((w["used"].decimal?.formatted() ?? "—")+" / "+(w["limit"].decimal?.formatted() ?? "—")) }
                    let note = w.quotaNote
                    if !note.isEmpty {
                        Text(note).font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            let balance = provider["balance"]
            if let amount = balance["amount"].decimal { LabeledContent(tr("Balance"),value:amount.formatted()+" "+balance["currency"].text) }
            else if provider["balanceUsd"] != .null { LabeledContent(tr("Balance"),value:money(provider["balanceUsd"])) }
            if !compact {
                let credits = provider["resetCredits"]
                if credits != .null {
                    Text(["availableCount","totalCount","available","total","remaining","limit"].compactMap { credits[$0].decimal?.formatted() }.joined(separator:" / ")+" "+tr("Credits"))
                }
                if !provider["updatedAt"].text.isEmpty {
                    LabeledContent(tr("Updated"), value: DisplayTime.local(provider["updatedAt"].text))
                        .font(.footnote).foregroundStyle(.secondary)
                }
                if !provider["nextRefreshAt"].text.isEmpty,
                   provider["stale"].yes || !["ok","disabled"].contains(provider["status"].text.lowercased()) {
                    LabeledContent(tr("Next retry"),value:DisplayTime.local(provider["nextRefreshAt"].text)).font(.caption)
                }
            }
        }.padding(.vertical,4)
    }
}

extension Value {
    var quotaStatus: String {
        let status = self["status"].text
        let label = switch status.lowercased() {
        case "ok", "active", "success", "healthy": self["stale"].yes ? "" : tr("Quota healthy")
        case "unauthorized": tr("Quota unauthorized")
        case "unavailable": tr("Quota unavailable")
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
