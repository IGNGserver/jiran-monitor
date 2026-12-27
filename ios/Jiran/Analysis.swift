import SwiftUI
import Charts

struct Analysis: View {
    @Binding var tab: String
    @Binding var search: String
    var body: some View {
        Surface(wide: true) {
            PeriodControls()
            ChoicePicker(title: tr("analysis"), selection: $tab, navigation: true) {
                ForEach(["Tools","Models","Trend"],id:\.self) { Text(tr($0)).tag($0) }
            }
            .accessibilityIdentifier("analysis.mode")
            if tab == "Trend" {
                History()
            } else {
                Ranking(models:tab == "Models",search:search)
            }
        }
        .toolbar {
            ToolbarItemGroup(placement: .topBarLeading) {
                NavigationLink(value: Route.sessions()) { Label(tr("Sessions"), systemImage: "text.bubble") }
                    .accessibilityIdentifier("analysis.sessions")
                NavigationLink(value: Route.projects) { Label(tr("Projects"), systemImage: "folder") }
                    .accessibilityIdentifier("analysis.projects")
            }
        }
        .modifier(AnalysisSearch(enabled: tab != "Trend", search: $search))
    }
}

private struct AnalysisSearch: ViewModifier {
    let enabled: Bool
    @Binding var search: String
    func body(content: Content) -> some View {
        if enabled { content.searchable(text: $search, prompt: Text(tr("Search"))) }
        else { content }
    }
}

struct History: View {
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    @State var history = Value.null
    @State var owner = ""
    @State var etag: String?
    @State var error = ""
    @State var selected = ""
    var body: some View {
        let saved = owner == app.filter ? history : .null
        let days = saved["daily"].rows
        let summary = saved["summary"]
        Group {
            if saved == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            if saved != .null {
                ReadingGrid {
                    Card(tr("History")) {
                        LabeledContent(tr("Tokens"),value:summary["totalTokens"].formatted)
                        LabeledContent(tr("Cost"),value:money(summary["totalCost"]))
                        LabeledContent(tr("Active days"),value:summary["activeDays"].formatted)
                        LabeledContent(tr("Streak"),value:summary["currentStreak"].formatted)
                        LabeledContent(tr("Peak"),value:summary["peakDayTokens"].formatted)
                    }
                    Trend(days:days)
                }
                if !days.isEmpty { heatmap(days) }
                if !saved["monthly"].rows.isEmpty {
                    Card(tr("Monthly")) {
                        ForEach(saved["monthly"].rows.reversed(),id:\.monthKey) { d in
                            LabeledContent(d.monthKey,value:d["tokens"].formatted+" · "+money(d["cost"]))
                        }
                    }
                } else if days.isEmpty {
                    EmptyState(symbol: "calendar", message: "No history")
                }
            }
        }.task(id:app.historyKey+String(app.retry)) {
            guard let hub = app.hub else { return }
            let filter = app.filter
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
                LazyHGrid(rows:Array(repeating:GridItem(.fixed(28),spacing:2),count:7),spacing:3) {
                    ForEach((-(52*7+offset))...0,id:\.self) { delta in
                        let key = clock.day(clock.calendar.date(byAdding:.day,value:delta,to:date)!)
                        let n = index[key]?["tokens"] ?? .null
                        Button { selected = key } label: {
                            RoundedRectangle(cornerRadius:3)
                                .fill(n == .null ? Color.secondary.opacity(0.12) : JiranBrand.selection.opacity(0.15+0.85*sqrt(max(0,n.double ?? 0)/peak)))
                                .frame(width: 26, height: 26)
                                .overlay {
                                    if selected == key { RoundedRectangle(cornerRadius: 3).strokeBorder(.primary, lineWidth: 2) }
                                }
                                .padding(2).contentShape(Rectangle())
                        }.buttonStyle(.plain).accessibilityLabel(key+" "+n.formatted)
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
struct Ranking: View {
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    let models: Bool
    var limit: Int? = nil
    var search = ""
    @State var sort = "Tokens"
    @State var tool = ""
    var body: some View {
        let p = app.period
        let scoped = models && !tool.isEmpty && p["clients"][tool] != .null
        let values = scoped ? p["clientModels"][tool] : p[models ? "models" : "clients"]
        let costs = scoped ? p["clientModelCosts"][tool] : p[models ? "modelCosts" : "clientCosts"]
        let denominator = scoped ? p["clients"][tool] : p["totalTokens"]
        let names = sorted(values,costs,p)
        let shown = Array(names.prefix(limit ?? names.count))
        if p != .null {
            Card(tr(models ? "Models" : "Tools")) {
                if limit == nil {
                    AdaptiveRow {
                        Picker(tr("Sort"),selection:$sort) {
                            ForEach(models && !scoped ? ["Tokens","Cost","Input","Output","Name"] : ["Tokens","Cost","Name"],id:\.self) { Text(tr($0)).tag($0) }
                        }
                        if models {
                            Picker(tr("Tools"),selection:$tool) {
                                Text(tr("All")).tag("")
                                ForEach(p["clients"].ranked,id:\.self) { Text(Tool.name($0)).tag($0) }
                            }.onChange(of:tool) {
                                if sort == "Input" || sort == "Output" { sort = "Tokens" }
                            }.onChange(of:p["clients"].ranked) { _,available in
                                if !available.contains(tool) { tool = "" }
                            }
                        }
                    }
                    if models && !app.comparison.isEmpty {
                        NavigationLink(tr("Compare")+" (\(app.comparison.count)/4)", value: Route.comparison)
                    }
                }
                if names.isEmpty {
                    if limit == nil {
                        EmptyState(symbol: search.isEmpty ? "chart.bar" : "magnifyingglass",
                                   message: search.isEmpty ? "No data" : "No matches")
                    } else { Text(tr("No data")).foregroundStyle(.secondary) }
                }
                else {
                    if limit == nil {
                        let top = Array(shown.prefix(8))
                        Chart(top, id: \.self) { name in
                            BarMark(x: .value(tr("Tokens"), values[name].double ?? 0),
                                    y: .value(tr(models ? "Models" : "Tools"), models ? name : Tool.name(name)))
                                .foregroundStyle(JiranBrand.selection)
                                .cornerRadius(4)
                        }
                        .frame(height: CGFloat(top.count) * 32)
                        Divider()
                    }
                }
                LazyVStack(spacing: 10) {
                    ForEach(shown,id:\.self) { id in
                        HStack {
                            NavigationLink(value: Route.breakdown(id, model: models)) {
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack(alignment: .firstTextBaseline) {
                                        if models {
                                            Text(id).font(.subheadline).lineLimit(1)
                                        } else {
                                            Tool(id).font(.subheadline).lineLimit(1)
                                        }
                                        Spacer(minLength: 6)
                                        if let total = denominator.double, total > 0, let part = values[id].double {
                                            Text((part / total).formatted(.percent.precision(.fractionLength(1))))
                                                .font(.caption.monospacedDigit())
                                                .foregroundStyle(.secondary)
                                        }
                                    }
                                    LabeledContent(values[id].formatted, value: money(costs[id]))
                                        .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                                    if let total = denominator.double, total > 0, let part = values[id].double {
                                        ProgressView(value: min(1, max(0, part / total)))
                                            .tint(JiranBrand.selection)
                                            .accessibilityHidden(true)
                                    }
                                }
                            }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("ranking." + id)
                            if models && limit == nil { CompareButton(id:id) }
                        }
                    }
                }
            }
        }
    }
    func sorted(_ values: Value,_ costs: Value,_ p: Value) -> [String] {
        let names = values.ranked.filter { name in
            search.isEmpty || name.localizedCaseInsensitiveContains(search) || (!models && Tool.name(name).localizedCaseInsensitiveContains(search))
        }
        if sort == "Name" { return names.sorted() }
        if sort == "Tokens" { return names }
        func metric(_ id: String) -> Decimal { (sort == "Cost" ? costs[id] : p.mix(id)[sort == "Input" ? 0 : 1]).decimal ?? -1 }
        return names.sorted { metric($0) > metric($1) }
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
                    Chart(app.comparison,id:\.self) { id in
                        if let n = app.period["models"][id].double {
                            BarMark(x:.value(tr("Tokens"),n),y:.value(tr("Models"),id))
                                .foregroundStyle(JiranBrand.selection)
                        }
                    }.frame(height:160)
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
                    let hasCredits = p["clientCredits"][id].decimal != nil
                    if let credits = p["clientCredits"][id].decimal { LabeledContent(tr("Credits"), value: credits.formatted()) }
                    if p["clientEstimated"][id].yes || p["clientMeasurements"][id]["tokens"].text == "estimated" { Text(tr("Estimated")) }
                    ForEach(p["clientMeasurements"][id]["meters"].ranked.filter { !(hasCredits && $0.lowercased() == "credits") }, id: \.self) { key in
                        LabeledContent(DisplayFormat.meterLabel(key), value: p["clientMeasurements"][id]["meters"][key]["value"].decimal?.formatted() ?? "—")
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
                            if let total = p[model ? "models" : "clients"][id].double,total > 0 {
                                ProgressView(value:min(1,max(0,(tokens.double ?? 0)/total)))
                                    .tint(JiranBrand.selection)
                            }
                        }
                    }
                }
            }
            NavigationLink(tr("Sessions"), value: Route.sessions(model: model ? id : "", client: model ? "" : id))
        }.navigationTitle(model ? id : Tool.name(id))
    }
}
