import SwiftUI
import Charts

struct More: View {
    @Environment(Workspace.self) var app
    @State var quota = false
    var body: some View {
        List {
            Section {
                NavigationLink { Limits() } label: { Label(tr("Quota"),systemImage:"gauge.with.dots.needle.67percent") }
                NavigationLink { Sessions() } label: { Label(tr("Sessions"),systemImage:"text.bubble") }
                NavigationLink { Projects() } label: { Label(tr("Projects"),systemImage:"folder") }
            }
            Section {
                NavigationLink { Management(kind:.accounts) } label: { Label(tr("accounts"),systemImage:"person.2") }
                NavigationLink { Management(kind:.subscriptions) } label: { Label(tr("subscriptions"),systemImage:"creditcard") }
                NavigationLink { Management(kind:.pricing) } label: { Label(tr("pricing"),systemImage:"tag") }
            }
            Section {
                NavigationLink { WidgetPreferences() } label: { Label(tr("Widgets"),systemImage:"square.grid.2x2") }
                NavigationLink { Settings() } label: { Label(tr("Settings"),systemImage:"gearshape") }
            }
        }
        .navigationDestination(isPresented:$quota) { Limits() }
        .onChange(of:app.destination,initial:true) {
            if app.destination == "quota" { quota = true; app.destination = "" }
        }
    }
}

struct Devices: View {
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    @State var scope = Scope.today
    var body: some View {
        Surface {
            let devices = app.stats.devices
            Picker(tr("Compare"),selection:$scope) {
                ForEach(Scope.fixed,id:\.self) { Text(tr($0.rawValue)).tag($0) }
            }.pickerStyle(.segmented)
            if devices.isEmpty { Text(tr("No data")) }
            else {
                Card(tr("Compare")) {
                    Chart(devices,id:\.deviceID) { d in
                        BarMark(x:.value("Tokens",d["periods"][scope.rawValue]["totalTokens"].double ?? 0),y:.value(tr("devices"),d.name))
                    }.frame(height:CGFloat(max(3,devices.count))*36)
                }
                ForEach(devices,id:\.deviceID) { d in
                    NavigationLink { DeviceDetail(id:d.deviceID) } label: {
                        Card {
                            HStack {
                                Text(d.name).font(.headline)
                                Spacer()
                                Text(tr(d.connectionLabel))
                                    .foregroundStyle(d.connectionLabel == "Online" ? Color.green : .secondary)
                            }
                            Text(d.first("osName","platform")+" "+d["osVersion"].text).foregroundStyle(.secondary)
                            let p = d["periods"][scope.rawValue]
                            LabeledContent(p["totalTokens"].formatted+" tokens",value:money(p["costUsd"]))
                        }
                    }.buttonStyle(.plain)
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
                    Text(detail.first("osName","platform")+" "+detail["osVersion"].text)
                    Text(detail["agentRuntime"].text+" "+detail["agentVersion"].text)
                    Text(summary.first("receivedAt","updatedAt")).font(.caption)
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
                        LabeledContent(Tool.name(key),value:detail["clientStatus"][key].text)
                    }
                    if detail["wslStatus"] != .null {
                        LabeledContent("WSL",value:detail["wslStatus"]["state"].text)
                        ForEach(["detected","withData"],id:\.self) { field in
                            LabeledContent(tr(field),value:detail["wslStatus"][field].rows.map(\.text).joined(separator:", "))
                        }
                    }
                }
                Card {
                    TextField(tr("Device ID"),text:$name).textInputAutocapitalization(.never).autocorrectionDisabled().textFieldStyle(.roundedBorder)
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
    var body: some View {
        let groups = Dictionary(grouping:app.stats.quotas) { $0["provider"].text }
        Surface {
            NavigationLink(tr("accounts")) { Management(kind:.accounts) }
            if groups.isEmpty { Text(tr("No data")) }
            ForEach(groups.keys.sorted(),id:\.self) { name in
                Card(Tool.name(name)) {
                    ForEach(Array((groups[name] ?? []).enumerated()),id:\.offset) { _,p in
                        QuotaRow(provider:p)
                    }
                }
            }
            ForEach(app.stats.devices,id:\.deviceID) { d in
                NavigationLink(d.name) { DeviceDetail(id:d.deviceID) }
            }
        }.navigationTitle(tr("Quota"))
    }
}
struct QuotaRow: View {
    var provider: Value
    var compact = false
    @Environment(\.money) var money
    var body: some View {
        let windows = provider["windows"].rows.sorted { ($0.percent ?? -1) > ($1.percent ?? -1) }
        VStack(alignment:.leading,spacing:8) {
            HStack {
                if compact { Tool(provider["provider"].text) }
                Text(provider.account)
                Spacer()
                Text(provider["status"].text).foregroundStyle(provider.severity >= 90 ? Color.orange : .secondary)
            }
            Text(provider.first("planLabel","plan","planType")).font(.caption)
            ForEach(Array(windows.prefix(compact ? 1 : windows.count).enumerated()),id:\.offset) { _,w in
                LabeledContent(w.first("label","kind"),value:w.percent.map { ($0/100).formatted(.percent.precision(.fractionLength(1))) } ?? "—")
                if let p = w.percent,w["showMeter"] != .flag(false) {
                    ProgressView(value:min(100,max(0,p)),total:100).tint(p >= 90 ? Color.orange : .accentColor)
                }
                if !compact {
                    if w["limit"] != .null { Text((w["used"].decimal?.formatted() ?? "—")+" / "+(w["limit"].decimal?.formatted() ?? "—")) }
                    Text(w.first("resetDescription","resetsAt","detail")).font(.caption).foregroundStyle(.secondary)
                }
            }
            let balance = provider["balance"]
            if let amount = balance["amount"].decimal { LabeledContent(tr("Balance"),value:amount.formatted()+" "+balance["currency"].text) }
            else if provider["balanceUsd"] != .null { LabeledContent(tr("Balance"),value:money(provider["balanceUsd"])) }
            if !compact {
                let credits = provider["resetCredits"]
                if credits != .null {
                    Text(["availableCount","totalCount","available","total","remaining","limit"].compactMap { credits[$0].decimal?.formatted() }.joined(separator:" / ")+" Credits")
                }
                Text(provider["updatedAt"].text).font(.caption)
                if !provider["nextRefreshAt"].text.isEmpty,
                   provider["stale"].yes || !["ok","disabled"].contains(provider["status"].text.lowercased()) {
                    LabeledContent(tr("Next retry"),value:provider["nextRefreshAt"].text).font(.caption)
                }
            }
        }.padding(.vertical,4)
    }
}
