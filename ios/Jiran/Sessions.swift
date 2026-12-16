import SwiftUI

struct Sessions: View {
    var model = ""
    var client = ""
    var project = ""
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    @State var search = ""
    @State var rows: [Value] = []
    @State var cursor = ""
    @State var total = 0
    @State var error = ""
    @State var loading = false
    @State var identity = ""
    @State var page = ""
    var advanced: Bool { app.stats["capabilities"]["sessionQuery"].yes }
    var key: String {
        [app.rangeKey,app.filter,app.stats["sessionRevision"][app.scope.rawValue].text,
         String(advanced),search].joined(separator:"|")
    }
    var body: some View {
        Surface {
            PeriodControls()
            TextField(tr("Search"),text:$search).textFieldStyle(.roundedBorder)
            if app.stats["sessionDetailsOmitted"].yes { Text(tr("Partial data")) }
            if loading || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            Text("\(rows.count) / \(total)").font(.caption)
            ForEach(rows,id:\.sessionKey) { row in
                NavigationLink { SessionDetail(row:row) } label: {
                    Card {
                        Tool(row["client"].text)
                        Text(row.first("projectLabel","projectId","sessionId","key")).lineLimit(2)
                        LabeledContent(row["totalTokens"].formatted+" tokens",value:money(row["costUsd"]))
                        Text(row.name+" "+row.first("lastUsedAt","startedAt")).font(.caption).foregroundStyle(.secondary)
                    }
                }.buttonStyle(.plain)
            }
            if !cursor.isEmpty { Button(tr("Load more")) { page = cursor }.disabled(loading) }
        }
        .navigationTitle(tr("Sessions"))
        .task(id:key+page+String(app.period["sessions"].dict.count)) { await load() }
    }
    func load() async {
        guard let hub = app.hub,app.stats.validStats else { return }
        let current = key
        if identity != current {
            identity = current
            rows = []; total = 0; cursor = ""
            if !page.isEmpty { page = ""; return }
        }
        loading = true; error = ""
        defer { if !Task.isCancelled { loading = false } }
        do {
            if !search.isEmpty { try await Task.sleep(for:.milliseconds(300)) }
            let local = app.scope.range || !app.stats["capabilities"]["sessionList"].yes || (!advanced && !app.filter.isEmpty)
            let doc: Value
            if local {
                let sessions = app.period["sessions"].dict
                let list = sessions.map { k,v in var row = v; row["key"] = .string(k); return row }
                    .sorted { $0["lastUsedAt"].text > $1["lastUsedAt"].text }
                doc = .map(["sessions":.list(list)])
            } else {
                var query = ["period":app.scope.rawValue]
                if advanced {
                    let args = ["model":model,"client":client,"project":project,"deviceId":app.filter,"q":search,"cursor":page,"limit":"100"]
                    query.merge(args.filter { !$0.value.isEmpty }) { $1 }
                }
                doc = try await hub.call("sessions",query:query)
            }
            try Task.checkCancellation()
            guard current == key else { return }
            let list = doc["sessions"].rows
            let filtered = advanced && !local ? list : list.filter { r in
                let fields = [r.name,r.sessionKey,r["client"].text,r["projectLabel"].text,r["sessionId"].text]+Array(r["models"].dict.keys)
                return (model.isEmpty || r["models"][model] != .null) && (client.isEmpty || r["client"].text == client) &&
                (project.isEmpty || project == r["projectId"].text || project == r["projectLabel"].text) &&
                (search.isEmpty || fields.joined(separator:" ").localizedCaseInsensitiveContains(search))
            }
            if page.isEmpty { rows = filtered } else { rows += filtered }
            cursor = doc["nextCursor"].text
            total = Int(doc["total"].count ?? Int64(rows.count))
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
}

extension Value { var sessionKey: String { first("key","sessionId") } }

struct SessionDetail: View {
    let row: Value
    @Environment(\.money) var money
    var body: some View {
        Surface {
            Card(row.name) {
                Tool(row["client"].text)
                Text(row.first("sessionId","key")).textSelection(.enabled)
                Text(row.first("projectLabel","projectId"))
                Text(row["startedAt"].text+" – "+row["lastUsedAt"].text).font(.caption)
                LabeledContent(tr("Cost"),value:money(row["costUsd"]))
                ForEach(["totalTokens","messageCount","inputTokens","outputTokens","cacheReadTokens","cacheWriteTokens","reasoningTokens"],id:\.self) { key in
                    LabeledContent(tr(key),value:row[key].formatted)
                }
                if let n = row["credits"].decimal { LabeledContent("Credits",value:n.formatted()) }
            }
            Card(tr("Models")) {
                ForEach(row["models"].ranked,id:\.self) { id in
                    NavigationLink { AnyView(Breakdown(id:id,model:true)) } label: {
                        LabeledContent(id,value:row["models"][id].formatted+" · "+money(row["modelCosts"][id]))
                    }
                }
            }
        }.navigationTitle(tr("Sessions"))
    }
}

struct Projects: View {
    @Environment(Workspace.self) var app
    @Environment(\.money) var money
    @State var search = ""
    @State var tool = ""
    var body: some View {
        let projects = app.period["projects"].dict
        Surface {
            PeriodControls()
            TextField(tr("Search"),text:$search).textFieldStyle(.roundedBorder)
            Picker(tr("Tools"),selection:$tool) {
                Text(tr("All")).tag("")
                ForEach(app.period["clients"].ranked,id:\.self) { Text(Tool.name($0)).tag($0) }
            }
            if app.stats["projectsIncomplete"].yes || app.stats["periodProjectsOmitted"].yes { Text(tr("Partial data")) }
            if projects.isEmpty { Text(tr("No data")) }
            ForEach(projects.keys.sorted { (projects[$0]?["tokens"].count ?? 0) > (projects[$1]?["tokens"].count ?? 0) },id:\.self) { key in
                let p = projects[key] ?? .null
                let name = p["label"].text.isEmpty ? key : p["label"].text
                if (search.isEmpty || name.localizedCaseInsensitiveContains(search)) && (tool.isEmpty || p["clients"][tool] != .null) {
                    Card(name) {
                        LabeledContent(p["tokens"].formatted+" tokens",value:money(p["costUsd"]))
                        ForEach(p["clients"].ranked,id:\.self) { id in
                            LabeledContent(Tool.name(id),value:p["clients"][id].formatted)
                        }
                        NavigationLink(tr("Sessions")) { Sessions(project:name) }
                    }
                }
            }
        }.navigationTitle(tr("Projects"))
    }
}
