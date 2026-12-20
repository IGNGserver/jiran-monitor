import SwiftUI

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
                .onChange(of: status) { reader.scrollTo("devices.period", anchor: .top) }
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
                    .accessibilityIdentifier("devices.status")
                }
            }
        }
    }

    @ViewBuilder private func readings(_ comparison: DeviceComparison, subtitle: String) -> some View {
        let surface = Surface(wide: true) {
            if #unavailable(iOS 26), !subtitle.isEmpty {
                Label(subtitle, systemImage: "desktopcomputer").font(.subheadline)
            }
            ChoicePicker(title: tr("Period"), selection: $scope) {
                ForEach(Scope.fixed, id: \.self) { Text(tr($0.rawValue)).tag($0) }
            }
            .accessibilityIdentifier("devices.period")
            .readingScope()
            .id("devices.period")
            if !app.stats.validStats {
                if app.banner.isEmpty { ProgressView(tr("Loading")).frame(maxWidth: .infinity) }
            } else if app.stats.devices.isEmpty {
                EmptyState(symbol: "desktopcomputer", message: "No devices")
            } else if comparison.devices.isEmpty {
                EmptyState(symbol: "magnifyingglass", message: "No matches")
            } else {
                ReadingPair {
                    chart(comparison)
                    Card(tr("Device list"), symbol: "desktopcomputer") {
                        LazyVStack(spacing: 0) {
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
            }
        }
        if #available(iOS 26, *) {
            surface.navigationSubtitle(Text(subtitle))
        } else {
            surface
        }
    }

    private func chart(_ comparison: DeviceComparison) -> some View {
        Card(tr("Device usage"), symbol: "chart.bar.xaxis") {
            if comparison.canCompareCost {
                ChoicePicker(title: tr("Metric"), selection: $cost) {
                    Text(tr("Tokens")).tag(false)
                    Text(tr("Cost") + " · " + money.displayCode).tag(true)
                }
                .accessibilityIdentifier("devices.metric")
            }
            if comparison.bars.isEmpty {
                Text(tr("Metric unavailable")).foregroundStyle(.readingDetail)
            } else {
                UsageChart(bars: Array(comparison.bars.prefix(8)), metric: tr(comparison.byCost ? "Cost" : "Tokens"),
                           summary: comparison.byCost ? .cost : .usage)
                if comparison.bars.count > 8 {
                    Text(tr("First eight")).font(.footnote).foregroundStyle(.readingDetail)
                }
                if comparison.bars.count < comparison.devices.count {
                    Label(tr("Some missing readings"), systemImage: "info.circle")
                        .font(.footnote).foregroundStyle(.readingDetail)
                }
            }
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
            AdaptiveRow {
                DeviceStatus(device: device)
                if !device.systemDescription.isEmpty { Text(device.systemDescription).foregroundStyle(.readingDetail) }
            }
            .font(.subheadline)
            let tokens = period["totalTokens"].formatted + " " + tr("Tokens")
            let price = money(period["costUsd"])
            LabeledContent {
                Text(byCost ? tokens : price).foregroundStyle(.readingDetail)
            } label: {
                Text(byCost ? price : tokens).fontWeight(.medium)
            }
            .font(.subheadline.monospacedDigit())
            let updated = device.first("receivedAt", "updatedAt")
            if !updated.isEmpty {
                Label(tr("Last report") + " · " + DisplayTime.local(updated), systemImage: "clock")
                    .font(.footnote).foregroundStyle(.readingDetail)
            }
            if period["estimated"].yes { Text(tr("Estimated")).font(.caption).foregroundStyle(.readingDetail) }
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
