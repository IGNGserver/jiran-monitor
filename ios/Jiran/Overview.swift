import SwiftUI
import Charts

struct PeriodControls: View {
    @Environment(Workspace.self) var app
    @State var picking = false
    @State var start = Date.now
    @State var end = Date.now
    var body: some View {
        AdaptiveRow { scope; device }
            .controlSize(.large)
            .filterActions()
        .sheet(isPresented:$picking) {
            NavigationStack {
                Form {
                    DatePicker(tr("From"),selection:$start,displayedComponents:.date)
                    DatePicker(tr("To"),selection:$end,displayedComponents:.date)
                    Text(tr("Whole calendar days")).font(.footnote)
                }
                .environment(\.timeZone,app.clock.calendar.timeZone)
                .navigationTitle(tr("custom"))
                .navigationBarTitleDisplayMode(.inline)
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
        if (app.period == .null && app.banner.isEmpty) || (app.scope.range && !app.rangeError.isEmpty) {
            LoadError(message: app.scope.range ? app.rangeError : "") { app.retry += 1 }
        }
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
        }.accessibilityIdentifier("period.scope")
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
        }.disabled(app.scope.range).accessibilityIdentifier("period.device")
    }
}

struct Overview: View {
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    @AppStorage("limitCount") var limitCount = 3
    var body: some View {
        let days = app.stats["historyPreview"]["daily"].rows
        Surface(wide: true) {
            PeriodControls()
            if app.stats.validStats {
                if app.filter.isEmpty && !days.isEmpty {
                    ReadingGrid {
                        summary
                        Trend(days: days, compact: true)
                    }
                } else {
                    summary
                    if !app.filter.isEmpty && !days.isEmpty {
                        Text(tr("Overview trends require All devices"))
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
                let quotas = app.stats.quotas
                if quotas.isEmpty {
                    NavigationLink(value: Route.limits) {
                        Label(tr("Quota"), systemImage: "gauge.with.dots.needle.67percent")
                    }
                    .accessibilityIdentifier("overview.quota")
                } else {
                    Card(tr("Quota")) {
                        ForEach(Array(quotas.prefix(limitCount).enumerated()), id: \.offset) { index, provider in
                            if index > 0 { Divider() }
                            QuotaRow(provider: provider, compact: true)
                        }
                        NavigationLink(tr("View all"), value: Route.limits)
                            .accessibilityLabel(tr("Quota") + " · " + tr("View all"))
                            .accessibilityIdentifier("overview.quota")
                    }
                }
                if app.period["totalTokens"].count == 0 && app.period["clients"].dict.isEmpty && app.period["models"].dict.isEmpty {
                    EmptyState(message: "No usage")
                } else {
                    ReadingGrid {
                        Ranking(models: false, limit: 5)
                        Ranking(models: true, limit: 5)
                    }
                }
            }
        }
    }

    private var summary: some View {
        Card {
            if app.period != .null {
                VStack(alignment: .leading, spacing: 4) {
                    Text(tr("Tokens")).font(.headline).foregroundStyle(.secondary)
                    Text(app.period["totalTokens"].formatted)
                        .font(.largeTitle.bold()).monospacedDigit()
                        .minimumScaleFactor(0.65).lineLimit(1)
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("overview.tokens")
                LabeledContent(tr("Cost"), value: money(app.period["costUsd"]))
                    .monospacedDigit()
                if app.period["estimated"].yes { Text(tr("Estimated")).font(.caption) }
                Divider()
            }
            NavigationLink(value: Route.devices) {
                Label("\(app.stats.onlineCount) / \(app.stats.devices.count) " + tr("Online"), systemImage: "desktopcomputer")
            }.accessibilityIdentifier("overview.devices")
            AdaptiveRow {
                Label(tr(app.live ? "Live" : "Reconnecting"), systemImage: app.live ? "dot.radiowaves.left.and.right" : "arrow.triangle.2.circlepath")
                if let date = app.updated { Text(date, style: .relative) }
            }
            .font(.caption).foregroundStyle(.secondary)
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
                ChoicePicker(title: tr("Trend"), selection: $cost) { Text(tr("Tokens")).tag(false); Text(tr("Cost")).tag(true) }
                Chart(shown,id:\.dateKey) { d in
                    if let n = d[metric].double {
                        BarMark(x:.value(tr("Date"),d.dateKey),y:.value(tr(cost ? "Cost" : "Tokens"),n))
                            .foregroundStyle(JiranBrand.selection.opacity(selected == nil || selected == d.dateKey ? 1 : 0.35))
                            .cornerRadius(3)
                    }
                }
                .chartXAxis(.hidden).chartXSelection(value:$selected).frame(height:compact ? 112 : 196)
                ViewThatFits {
                    HStack { Text(shown.first?.dateKey ?? ""); Spacer(); Text(shown.last?.dateKey ?? "") }
                    VStack { Text(shown.first?.dateKey ?? ""); Text(shown.last?.dateKey ?? "") }
                }.font(.caption).foregroundStyle(.secondary)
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
