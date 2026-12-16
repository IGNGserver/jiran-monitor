import SwiftUI
import Charts

struct Analysis: View {
    @Environment(Workspace.self) var app
    @State var tab = "Tools"
    @State var search = ""
    var body: some View {
        Surface {
            PeriodControls()
            Picker(tr("analysis"),selection:$tab) {
                ForEach(["Tools","Models","Trend"],id:\.self) { Text(tr($0)).tag($0) }
            }.pickerStyle(.segmented)
            if tab == "Trend" {
                History()
            } else {
                TextField(tr("Search"),text:$search).textFieldStyle(.roundedBorder)
                Ranking(models:tab == "Models",search:search)
            }
        }
        .onChange(of:app.destination,initial:true) {
            if ["trend","models"].contains(app.destination) {
                tab = app.destination == "trend" ? "Trend" : "Models"; app.destination = ""
            }
        }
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
                Card(tr("History")) {
                    LabeledContent("Tokens",value:summary["totalTokens"].formatted)
                    LabeledContent(tr("Cost"),value:money(summary["totalCost"]))
                    LabeledContent(tr("Active days"),value:summary["activeDays"].formatted)
                    LabeledContent(tr("Streak"),value:summary["currentStreak"].formatted)
                    LabeledContent(tr("Peak"),value:summary["peakDayTokens"].formatted)
                }
                Trend(days:days)
                if !days.isEmpty { heatmap(days) }
                Card(tr("Monthly")) {
                    ForEach(saved["monthly"].rows.reversed(),id:\.monthKey) { d in
                        LabeledContent(d.monthKey,value:d["tokens"].formatted+" · "+money(d["cost"]))
                    }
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
                LazyHGrid(rows:Array(repeating:GridItem(.fixed(16),spacing:3),count:7),spacing:3) {
                    ForEach((-(52*7+offset))...0,id:\.self) { delta in
                        let key = clock.day(clock.calendar.date(byAdding:.day,value:delta,to:date)!)
                        let n = index[key]?["tokens"] ?? .null
                        Button { selected = key } label: {
                            RoundedRectangle(cornerRadius:3)
                                .fill(n == .null ? Color.secondary.opacity(0.12) : Color.accentColor.opacity(0.15+0.85*sqrt(max(0,n.double ?? 0)/peak)))
                                .frame(width:16,height:16)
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
                    HStack {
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
                        NavigationLink(tr("Compare")+" (\(app.comparison.count)/4)") { ModelComparison() }
                    }
                }
                if names.isEmpty { Text(tr("No data")).foregroundStyle(.secondary) }
                else {
                    Chart(Array(shown.prefix(8)),id:\.self) { name in
                        SectorMark(angle:.value("Tokens",values[name].double ?? 0),innerRadius:.ratio(0.68),angularInset:1)
                            .foregroundStyle(by:.value("ID",name))
                    }.chartLegend(.hidden).frame(height:130)
                }
                LazyVStack(spacing:16) {
                    ForEach(shown,id:\.self) { id in
                        HStack {
                            NavigationLink { Breakdown(id:id,model:models) } label: {
                                VStack(alignment:.leading,spacing:6) {
                                    if models { Text(id) } else { Tool(id) }
                                    HStack {
                                        Text(values[id].formatted)
                                        Spacer()
                                        Text(money(costs[id]))
                                    }.font(.caption).foregroundStyle(.secondary)
                                    if let total = denominator.double,total > 0,let part = values[id].double {
                                        ProgressView(value:min(1,max(0,part/total))) {
                                            Text((part/total).formatted(.percent.precision(.fractionLength(1)))).font(.caption2)
                                        }
                                    }
                                }
                            }.buttonStyle(.plain)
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
            .disabled(!active && app.comparison.count >= 4)
    }
}

struct ModelComparison: View {
    @Environment(Workspace.self) var app
    var body: some View {
        Surface {
            PeriodControls()
            Card(tr("Compare")) {
                Chart(app.comparison,id:\.self) { id in
                    if let n = app.period["models"][id].double {
                        BarMark(x:.value("Tokens",n),y:.value(tr("Models"),id))
                    }
                }.frame(height:160)
                Button(tr("Clear")) { app.comparison = [] }
            }
            LazyVGrid(columns:[GridItem(.adaptive(minimum:260))]) {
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
            LabeledContent("Tokens",value:p["models"][id].formatted)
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
                NavigationLink(tr("Compare")) { ModelComparison() }
            } else {
                Card {
                    Tool(id)
                    LabeledContent("Tokens",value:p["clients"][id].formatted)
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
                    NavigationLink { AnyView(Breakdown(id:name,model:!model)) } label: {
                        VStack(alignment:.leading) {
                            Text(model ? Tool.name(name) : name)
                            let tokens = pairs[tool][m]
                            Text(tokens.formatted+" · "+money(p["clientModelCosts"][tool][m])).font(.caption)
                            if let total = p[model ? "models" : "clients"][id].double,total > 0 {
                                ProgressView(value:min(1,max(0,(tokens.double ?? 0)/total)))
                            }
                        }
                    }
                }
            }
            NavigationLink(tr("Sessions")) { Sessions(model:model ? id : "",client:model ? "" : id) }
        }.navigationTitle(model ? id : Tool.name(id))
    }
}
