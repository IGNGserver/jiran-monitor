import SwiftUI
import Charts

struct PeriodControls: View {
    @Environment(Workspace.self) var app
    @State var picking = false
    @State var start = Date.now
    @State var end = Date.now
    var body: some View {
        ViewThatFits(in:.horizontal) {
            HStack { scope; Spacer(); device }
            VStack(alignment:.leading) { scope; device }
        }
        .sheet(isPresented:$picking) {
            NavigationStack {
                Form {
                    DatePicker(tr("From"),selection:$start,displayedComponents:.date)
                    DatePicker(tr("To"),selection:$end,displayedComponents:.date)
                    Text(tr("Whole calendar days")).font(.footnote)
                }
                .environment(\.timeZone,app.clock.calendar.timeZone)
                .navigationTitle(tr("custom"))
                .toolbar {
                    ToolbarItem(placement:.cancellationAction) { Button(tr("Cancel")) { picking = false } }
                    ToolbarItem(placement:.confirmationAction) {
                        Button(tr("Apply")) {
                            app.start = start; app.end = end; app.scope = .custom; app.filter = ""; picking = false
                        }.disabled(app.clock.day(start) > app.clock.day(end))
                    }
                }
            }.presentationDetents([.medium,.large])
        }
        if app.period == .null { LoadError(message:app.rangeError) { app.retry += 1 } }
        if app.scope.range && app.period["coverage"]["head"].text == "missing" {
            Label(tr("Partial data"),systemImage:"exclamationmark.triangle")
                .font(.footnote).foregroundStyle(.orange)
        }
    }
    var scope: some View {
        Menu {
            ForEach(Scope.allCases,id:\.self) { s in
                Button(tr(s.rawValue)) {
                    if s == .custom { start = app.start; end = app.end; picking = true }
                    else { app.scope = s; if s.range { app.filter = "" } }
                }
            }
        } label: {
            Label(app.scope == .custom ? app.clock.day(app.start)+" – "+app.clock.day(app.end) : tr(app.scope.rawValue),systemImage:"calendar")
        }.buttonStyle(.borderedProminent)
    }
    var device: some View {
        @Bindable var vm = app
        return Menu {
            Picker(tr("devices"),selection:$vm.filter) {
                Text(tr("All devices")).tag("")
                ForEach(app.stats.devices,id:\.deviceID) { d in Text(d.name).tag(d.deviceID) }
            }
        } label: {
            Label(app.filter.isEmpty ? tr("All devices") : app.device.name,systemImage:"desktopcomputer")
        }.disabled(app.scope.range)
    }
}

struct Overview: View {
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    @AppStorage("limitCount") var limitCount = 3
    var body: some View {
        Surface {
            HStack {
                Label(tr(app.live ? "Live" : "Reconnecting"),systemImage:"circle.fill")
                    .foregroundStyle(app.live ? Color.green : .secondary)
                Spacer()
                if let date = app.updated { Text(date,style:.relative) }
            }.font(.caption)
            PeriodControls()
            if app.period != .null {
                Card {
                    Text("Tokens").foregroundStyle(.secondary)
                    Text(app.period["totalTokens"].formatted).font(.largeTitle.bold()).monospacedDigit().minimumScaleFactor(0.55).lineLimit(1)
                    LabeledContent(tr("Cost"),value:money(app.period["costUsd"]))
                    if app.period["estimated"].yes { Text(tr("Estimated")).font(.caption) }
                }
            }
            if app.filter.isEmpty { Trend(days:app.stats["historyPreview"]["daily"].rows,compact:true) }
            NavigationLink { Devices() } label: {
                Label("\(app.stats.devices.filter { !$0["stale"].yes }.count) / \(app.stats.devices.count) "+tr("Online"),systemImage:"desktopcomputer")
            }
            if !app.stats.quotas.isEmpty {
                Card(tr("Quota")) {
                    ForEach(Array(app.stats.quotas.prefix(limitCount).enumerated()),id:\.offset) { _,p in QuotaRow(provider:p,compact:true) }
                    NavigationLink(tr("View all")) { Limits() }
                }
            }
            Ranking(models:false,limit:5)
            Ranking(models:true,limit:5)
        }
    }
}

struct Trend: View {
    let days: [Value]
    var compact = false
    @Environment(\.money) var money
    @State var cost = false
    @State var selected: String?
    var body: some View {
        let shown = Array(days.suffix(compact ? 7 : 90))
        let metric = cost ? "cost" : "tokens"
        if !shown.isEmpty {
            Card(tr("Trend")) {
                Picker(tr("Trend"),selection:$cost) { Text("Tokens").tag(false); Text(tr("Cost")).tag(true) }.pickerStyle(.segmented)
                Chart(shown,id:\.dateKey) { d in
                    if let n = d[metric].double {
                        BarMark(x:.value(tr("Date"),d.dateKey),y:.value(metric,n))
                            .foregroundStyle(Color.accentColor.opacity(selected == nil || selected == d.dateKey ? 1 : 0.35))
                            .cornerRadius(3)
                    }
                }
                .chartXAxis(.hidden).chartXSelection(value:$selected).frame(height:compact ? 112 : 196)
                HStack { Text(shown.first?.dateKey ?? ""); Spacer(); Text(shown.last?.dateKey ?? "") }.font(.caption).foregroundStyle(.secondary)
                if let d = shown.first(where:{ $0.dateKey == selected }) {
                    LabeledContent(d.dateKey,value:cost ? money(d["cost"]) : d["tokens"].formatted)
                }
            }
        }
    }
}
extension Value {
    var dateKey: String { self["date"].text }
}
