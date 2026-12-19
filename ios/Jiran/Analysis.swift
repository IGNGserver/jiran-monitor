import SwiftUI

struct Analysis: View {
    @Binding var tab: String
    @Binding var search: String
    var body: some View {
        Surface(wide: true) {
            ChoicePicker(title: tr("analysis"), selection: $tab, navigation: true) {
                ForEach(["Tools","Models","Trend"],id:\.self) { Text(tr($0)).tag($0) }
            }
            .accessibilityIdentifier("analysis.mode")
            if tab == "Trend" {
                HistoryDeviceMenu()
                History()
            } else {
                Ranking(models: tab == "Models", search: search)
            }
        }
        .modifier(AnalysisSearch(tab: tab, search: $search))
    }
}

private struct AnalysisSearch: ViewModifier {
    let tab: String
    @Binding var search: String
    func body(content: Content) -> some View {
        if tab != "Trend" {
            content.searchable(text: $search, prompt: Text(tr(tab == "Tools" ? "Search tools" : "Search models")))
        }
        else { content }
    }
}

// Historical data has its own device query. Calendar range filters apply only
// to rankings and must not disable this choice or change the global period.
private struct HistoryDeviceMenu: View {
    @Environment(Workspace.self) private var app
    var body: some View {
        @Bindable var vm = app
        Menu {
            Picker(tr("devices"), selection: $vm.historyDevice) {
                Text(tr("All devices")).tag("")
                ForEach(app.stats.devices, id: \.deviceID) { Text($0.name).tag($0.deviceID) }
            }
        } label: {
            Label(app.stats.devices.first { $0.deviceID == app.historyDevice }?.name ?? tr("All devices"),
                  systemImage: "desktopcomputer")
        }
        .controlSize(.large)
        .filterActions()
        .accessibilityIdentifier("history.device")
    }
}

struct History: View {
    var showCost = false
    var useHistoryDevice = true
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    @State var history = Value.null
    @State var owner = ""
    @State var etag: String?
    @State var error = ""
    @State var selected = ""
    var body: some View {
        let filter = useHistoryDevice ? app.historyDevice : app.filter
        let saved = owner == filter ? history : .null
        let days = saved["daily"].rows
        let summary = saved["summary"]
        Group {
            if saved == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            if saved != .null {
                ReadingPair {
                    Card(tr("History")) {
                        LabeledContent(tr("Tokens"),value:summary["totalTokens"].formatted)
                        LabeledContent(tr("Cost"),value:money(summary["totalCost"]))
                        LabeledContent(tr("Active days"),value:summary["activeDays"].formatted)
                        LabeledContent(tr("Streak"),value:summary["currentStreak"].formatted)
                        LabeledContent(tr("Peak"),value:summary["peakDayTokens"].formatted)
                    }
                    if !days.isEmpty {
                        Card(tr("Trend")) {
                            TrendPlot(days: days, compact: false, showCost: showCost)
                        }
                    }
                }
                if !days.isEmpty { heatmap(days) }
                if !saved["monthly"].rows.isEmpty {
                    Card(tr("Monthly usage")) {
                        ForEach(saved["monthly"].rows.reversed(),id:\.monthKey) { d in
                            LabeledContent(d.monthKey,value:d["tokens"].formatted+" · "+money(d["cost"]))
                        }
                    }
                } else if days.isEmpty {
                    EmptyState(symbol: "calendar", message: "No history")
                }
            }
        }.task(id: [app.historyKey(for: filter), String(app.retry)]) {
            guard let hub = app.hub else { return }
            if owner != filter { selected = "" }
            error = ""
            do {
                var request = try hub.request("history",query:filter.isEmpty ? [:] : ["deviceId":filter])
                if owner == filter { request.setValue(etag,forHTTPHeaderField:"If-None-Match") }
                let (doc,tag) = try await hub.read(request,prior:owner == filter ? history : nil)
                try Task.checkCancellation()
                history = doc; owner = filter; etag = tag
            } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
    }
    func heatmap(_ days: [Value]) -> some View {
        let index = Dictionary(days.map { ($0.dateKey,$0) },uniquingKeysWith:{ _,n in n })
        let peak = max(1,days.compactMap { $0["tokens"].double }.max() ?? 1)
        let clock = app.clock
        let date = app.now
        let offset = (clock.calendar.component(.weekday,from:date)+5)%7
        return Card(tr("Activity")) {
            ScrollView(.horizontal) {
                LazyHGrid(rows: Array(repeating: GridItem(.fixed(44), spacing: 0), count: 7), spacing: 0) {
                    ForEach((-(52*7+offset))...0,id:\.self) { delta in
                        let key = clock.day(clock.calendar.date(byAdding:.day,value:delta,to:date)!)
                        let n = index[key]?["tokens"] ?? .null
                        Button { selected = key } label: {
                            RoundedRectangle(cornerRadius:3)
                                .fill(n == .null ? Color.secondary.opacity(0.12) : Color.accentColor.opacity(0.15+0.85*sqrt(max(0,n.double ?? 0)/peak)))
                                .frame(width: 38, height: 38)
                                .overlay {
                                    if selected == key { RoundedRectangle(cornerRadius: 3).strokeBorder(.primary, lineWidth: 2) }
                                }
                                .padding(3).contentShape(Rectangle())
                        }.buttonStyle(.plain)
                            .accessibilityLabel(key)
                            .accessibilityValue(n == .null ? tr("No data") : tr("Tokens") + " " + n.formatted)
                            .accessibilityAddTraits(selected == key ? .isSelected : [])
                    }
                }
            }.defaultScrollAnchor(.trailing)
            if !selected.isEmpty { LabeledContent(selected,value:index[selected]?["tokens"].formatted ?? "—") }
        }
    }
}
extension Value {
    var monthKey: String { self["month"].text }
    func mix(_ model:String) -> [Value] {
        let other = ["modelOutputs","modelCacheReads","modelCacheWrites"].map { self[$0][model] }
        let counts = other.compactMap(\.decimal)
        let n = (self["models"][model].decimal ?? -1)-counts.reduce(0,+)
        let complete = (self["modelUnclassifiedTokens"][model].count ?? 0) == 0
        return [complete && counts.count == 3 && n >= 0 ? .number(n) : .null] + other
    }
}
// Keep ordering, chart and detail values on the same measurement. Unknown
// components belong at the end of the list and never produce a zero bar.
struct UsageRanking {
    struct Row: Identifiable {
        let id: String
        let name: String
        let tokens: Value
        let cost: Value
        let reading: Value
        let share: Double?

        func bar(metric: String, money: Money) -> UsageBar? {
            let amount = metric == "Cost" ? money.convert(reading) : reading.decimal
            guard let amount else { return nil }
            return UsageBar(id: id, name: name, value: amount,
                            reading: metric == "Cost" ? money(reading) : reading.formatted)
        }
    }

    let rows: [Row]
    let metric: String
    let sort: String
    let tool: String
    let options: [String]

    @MainActor
    init(_ period: Value, models: Bool, tool requested: String, sort order: String, search: String) {
        let filter = models && !requested.isEmpty && period["clients"][requested] != .null ? requested : ""
        let options = models && filter.isEmpty ? ["Tokens","Cost","Input","Output","Name"] : ["Tokens","Cost","Name"]
        let sort = options.contains(order) ? order : "Tokens"
        let metric = sort == "Name" ? "Tokens" : sort
        self.tool = filter
        self.sort = sort
        self.metric = metric
        self.options = options
        let values = filter.isEmpty ? period[models ? "models" : "clients"] : period["clientModels"][filter]
        let costs = filter.isEmpty ? period[models ? "modelCosts" : "clientCosts"] : period["clientModelCosts"][filter]
        let denominator = filter.isEmpty ? period["totalTokens"] : period["clients"][filter]
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        var matches = [Row]()
        for (id, tokens) in values.dict {
            let name = models ? id : Tool.name(id)
            guard query.isEmpty || name.localizedCaseInsensitiveContains(query) ||
                    id.localizedCaseInsensitiveContains(query) else { continue }
            let value: Value = switch metric {
            case "Cost": costs[id]
            case "Input": period.mix(id)[0]
            case "Output": period["modelOutputs"][id]
            default: tokens
            }
            var share: Double?
            if let total = denominator.double, total > 0, let used = tokens.double { share = used / total }
            matches.append(Row(id: id, name: name, tokens: tokens, cost: costs[id], reading: value, share: share))
        }
        rows = matches.sorted { a, b in
            if sort != "Name", a.reading.decimal != b.reading.decimal {
                guard let left = a.reading.decimal else { return false }
                guard let right = b.reading.decimal else { return true }
                return left > right
            }
            let result = a.name.localizedStandardCompare(b.name)
            return result == .orderedSame ? a.id < b.id : result == .orderedAscending
        }
    }
}

struct Ranking: View {
    @Environment(Workspace.self) private var app
    @Environment(\.money) private var money
    let models: Bool
    var limit: Int? = nil
    var search = ""
    @State private var sort = "Tokens"
    @State private var tool = ""

    var body: some View {
        let p = app.period
        let ranking = UsageRanking(p, models: models, tool: tool, sort: sort, search: search)
        if limit == nil {
            ReadingPair {
                VStack(alignment: .leading) { PeriodControls() }
                    .frame(maxWidth: .infinity, alignment: .leading)
                if p != .null {
                    filters(ranking, tools: p["clients"].ranked)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        if p != .null {
            if let limit {
                Card(tr(models ? "Models" : "Tools")) {
                    if ranking.rows.isEmpty { Text(tr("No data")).foregroundStyle(.secondary) }
                    rows(Array(ranking.rows.prefix(limit)), metric: "Tokens")
                }
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    if ranking.rows.isEmpty {
                        EmptyState(symbol: search.isEmpty ? "chart.bar" : "magnifyingglass",
                                   message: search.isEmpty ? "No data" : "No matches")
                    } else {
                        ReadingPair {
                            Card(ranking.metric == "Cost" ? tr("Cost") + " · " + money.displayCode : tr(ranking.metric)) {
                                UsageChart(bars: ranking.rows.prefix(8).compactMap {
                                    $0.bar(metric: ranking.metric, money: money)
                                }, metric: tr(ranking.metric))
                                if ranking.rows.count > 8 {
                                    Text(tr("First eight")).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                            Card(tr(models ? "Models" : "Tools")) {
                                rows(ranking.rows, metric: ranking.metric)
                            }
                        }
                    }
                }
            }
        }
    }

    private func filters(_ ranking: UsageRanking, tools: [String]) -> some View {
        AdaptiveRow {
            Menu {
                Picker(tr("Sort by"), selection: Binding(get: { ranking.sort }, set: { sort = $0 })) {
                    ForEach(ranking.options, id: \.self) { Text(tr($0)).tag($0) }
                }
            } label: {
                Label(tr("Sort by") + " · " + tr(ranking.sort), systemImage: "arrow.up.arrow.down")
            }
            .accessibilityLabel(tr("Sort by"))
            .accessibilityValue(tr(ranking.sort))
            .accessibilityIdentifier("analysis.sort")
            if models {
                Menu {
                    Picker(tr("Tools"), selection: $tool) {
                        Text(tr("All tools")).tag("")
                        ForEach(tools, id: \.self) { Text(Tool.name($0)).tag($0) }
                    }
                } label: {
                    Label(ranking.tool.isEmpty ? tr("All tools") : Tool.name(ranking.tool),
                          systemImage: "line.3.horizontal.decrease")
                }
                .accessibilityIdentifier("analysis.tool")
                .onChange(of: tool) {
                    if !tool.isEmpty && ["Input", "Output"].contains(sort) { sort = "Tokens" }
                }
                .onChange(of: tools, initial: true) { _, available in
                    if !available.contains(tool) { tool = "" }
                }
                if !app.comparison.isEmpty {
                    NavigationLink(value: Route.comparison) {
                        Label(tr("Compare") + " (\(app.comparison.count)/4)", systemImage: "chart.bar.xaxis")
                    }
                    .accessibilityIdentifier("analysis.compare")
                }
            }
        }
        .controlSize(.large)
        .filterActions()
    }

    private func rows(_ items: [UsageRanking.Row], metric: String) -> some View {
        LazyVStack(spacing: 14) {
            ForEach(items) { row in
                HStack {
                    NavigationLink(value: Route.breakdown(row.id, model: models)) {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                if models { Text(row.name) } else { Tool(row.id) }
                                Spacer()
                                if let share = row.share {
                                    Text(share.formatted(.percent.precision(.fractionLength(1))))
                                        .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                                }
                                if limit == nil {
                                    Image(systemName: "chevron.forward").font(.caption.bold()).foregroundStyle(.secondary)
                                }
                            }
                            LabeledContent(row.tokens.formatted, value: money(row.cost))
                                .font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
                            if metric == "Input" || metric == "Output" {
                                LabeledContent(tr(metric), value: row.reading.formatted).font(.subheadline.monospacedDigit())
                            }
                            if let share = row.share {
                                ProgressView(value: min(1, max(0, share))).accessibilityHidden(true)
                            }
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("ranking." + row.id)
                    if models && limit == nil { CompareButton(id: row.id) }
                }
            }
        }
    }
}

struct CompareButton: View {
    @Environment(Workspace.self) var app
    let id: String
    var body: some View {
        let active = app.comparison.contains(id)
        Button {
            if active { app.comparison.removeAll { $0 == id } }
            else if app.comparison.count < 4 { app.comparison.append(id) }
        } label: { Label(tr("Compare"),systemImage:active ? "checkmark.circle.fill" : "plus.circle").labelStyle(.iconOnly).frame(width:44,height:44) }
            .accessibilityLabel(tr("Compare") + " " + id)
            .accessibilityValue(tr(active ? "Selected" : "Not selected"))
            .disabled(!active && app.comparison.count >= 4)
    }
}

struct ModelComparison: View {
    @Environment(Workspace.self) var app
    var body: some View {
        Surface(wide: true) {
            PeriodControls()
            if app.comparison.isEmpty {
                EmptyState(symbol: "chart.bar", message: "No data")
            } else {
                Card(tr("Compare")) {
                    UsageChart(bars: app.comparison.compactMap { id in
                        let value = app.period["models"][id]
                        guard let n = value.decimal else { return nil }
                        return UsageBar(id: id, name: id, value: n, reading: value.formatted)
                    }, metric: tr("Tokens"))
                    Button(tr("Clear")) { app.comparison = [] }
                }
            }
            ReadingGrid {
                ForEach(app.comparison,id:\.self) { id in ModelCard(id:id) }
            }
        }.navigationTitle(tr("Compare"))
    }
}
struct ModelCard: View {
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    let id: String
    var body: some View {
        let p = app.period
        Card {
            HStack { Text(id).font(.headline); Spacer(); CompareButton(id:id) }
            LabeledContent(tr("Tokens"),value:p["models"][id].formatted)
            LabeledContent(tr("Cost"),value:money(p["modelCosts"][id]))
            ForEach(Array(p.mix(id).enumerated()),id:\.offset) { i,n in
                LabeledContent(tr(["Input","Output","Cache read","Cache write"][i]),value:n.formatted)
            }
        }
    }
}
struct Breakdown: View {
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    let id: String
    let model: Bool
    var body: some View {
        let p = app.period
        Surface {
            if model {
                ModelCard(id:id)
                NavigationLink(tr("Compare"), value: Route.comparison)
            } else {
                Card {
                    Tool(id)
                    LabeledContent(tr("Tokens"),value:p["clients"][id].formatted)
                    LabeledContent(tr("Cost"),value:money(p["clientCosts"][id]))
                    if let credits = p["clientCredits"][id].decimal { LabeledContent("Credits",value:credits.formatted()) }
                    if p["clientEstimated"][id].yes || p["clientMeasurements"][id]["tokens"].text == "estimated" { Text(tr("Estimated")) }
                    ForEach(p["clientMeasurements"][id]["meters"].ranked,id:\.self) { key in
                        LabeledContent(key,value:p["clientMeasurements"][id]["meters"][key]["value"].decimal?.formatted() ?? "—")
                    }
                }
            }
            Card(tr(model ? "Tools" : "Models")) {
                let pairs = p["clientModels"]
                let names = model ? pairs.ranked.filter { pairs[$0][id] != .null } : pairs[id].ranked
                if names.isEmpty { Text(tr("No data")) }
                ForEach(names,id:\.self) { name in
                    let tool = model ? name : id
                    let m = model ? id : name
                    NavigationLink(value: Route.breakdown(name, model: !model)) {
                        VStack(alignment:.leading) {
                            Text(model ? Tool.name(name) : name)
                            let tokens = pairs[tool][m]
                            Text(tokens.formatted+" · "+money(p["clientModelCosts"][tool][m])).font(.caption)
                            if let total = p[model ? "models" : "clients"][id].double, total > 0, let count = tokens.double {
                                ProgressView(value: min(1, max(0, count / total)))
                            }
                        }
                    }
                }
            }
            NavigationLink(tr("Sessions"), value: Route.sessions(model: model ? id : "", client: model ? "" : id))
        }.navigationTitle(model ? id : Tool.name(id))
    }
}
