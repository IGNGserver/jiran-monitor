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
    @State var sort = "lastUsedAt"
    var missingRange: Bool { app.scope.range && app.period != .null && app.period["sessions"] == .null }
    var omitted: Bool {
        let counts = app.stats["sessionDetailsOmitted"]
        return counts.yes || (counts[app.scope.rawValue].count ?? 0) > 0
    }
    var advanced: Bool { app.stats["capabilities"]["sessionQuery"].yes }
    var key: String {
        [app.rangeKey,app.filter,app.stats["sessionRevision"][app.scope.rawValue].text,
         String(advanced),sort,model,client,project,search].joined(separator:"|")
    }
    var body: some View {
        Surface {
            PeriodControls()
            Picker(tr("Sort by"),selection:$sort) {
                ForEach(["lastUsedAt","totalTokens","costUsd","client"],id:\.self) { Text(tr($0)).tag($0) }
            }
            if omitted { Text(tr("Partial data")) }
            if missingRange { Text(tr("Range details unavailable")) }
            if loading || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            if !rows.isEmpty {
                Text("\(rows.count) / \(total)").font(.caption).foregroundStyle(.secondary)
            } else if identity == key && !loading && error.isEmpty && !missingRange && app.period != .null {
                EmptyState(symbol: "text.bubble", message: search.isEmpty ? "No sessions" : "No matches")
            }
            if !rows.isEmpty {
                Card {
                    ForEach(Array(rows.enumerated()), id: \.element.sessionKey) { index, row in
                        if index > 0 { Divider() }
                        NavigationLink(value: SessionLink(row: row)) {
                            let ts = row.first("lastUsedAt", "startedAt")
                            let meta = [row.name, ts.isEmpty ? "" : DisplayFormat.relativeTime(ts)]
                                .filter { !$0.isEmpty }.joined(separator: " · ")
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(alignment: .firstTextBaseline, spacing: 8) {
                                    Tool(row["client"].text).font(.subheadline.weight(.medium)).lineLimit(1)
                                    Spacer(minLength: 4)
                                    Text(money(row["costUsd"])).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                                }
                                Text(row.first("projectLabel","projectId","sessionId","key"))
                                    .font(.subheadline).lineLimit(1)
                                HStack(spacing: 8) {
                                    Text(DisplayFormat.tokensWithUnit(row["totalTokens"]))
                                        .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                                    Spacer(minLength: 4)
                                    if !meta.isEmpty {
                                        Text(meta).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                    }
                                }
                            }
                            .padding(.vertical, 2)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            if !cursor.isEmpty { Button(tr("Load more")) { page = cursor }.buttonStyle(.bordered).disabled(loading) }
        }
        .navigationTitle(tr("Sessions"))
        .searchable(text: $search, prompt: Text(tr("Search")))
        .task(id:[key,page,String(app.period["sessions"].dict.count),String(app.stats.validStats)]) { await load() }
    }
    func load() async {
        guard let hub = app.hub,app.stats.validStats else { return }
        let current = key, requested = page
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
                    query["sort"] = sort
                    query["order"] = sort == "client" ? "asc" : "desc"
                    query.merge(args.filter { !$0.value.isEmpty }) { $1 }
                }
                doc = try await hub.call("sessions",query:query)
            }
            try Task.checkCancellation()
            guard current == key, page == requested else { return }
            let list = doc["sessions"].rows
            let filtered = advanced && !local ? list : list.filter { r in
                let fields = [r.name,r.sessionKey,r["client"].text,r["projectLabel"].text,r["sessionId"].text]+Array(r["models"].dict.keys)
                return (model.isEmpty || r["models"][model] != .null) && (client.isEmpty || r["client"].text == client) &&
                (project.isEmpty || project == r["projectId"].text || project == r["projectLabel"].text) &&
                (search.isEmpty || fields.joined(separator:" ").localizedCaseInsensitiveContains(search))
            }
            if local || !advanced {
                rows = filtered.sorted { left,right in
                    switch sort {
                    case "client": return left["client"].text < right["client"].text
                    case "lastUsedAt": return left.first("lastUsedAt","startedAt") > right.first("lastUsedAt","startedAt")
                    default: return (left[sort].decimal ?? 0) > (right[sort].decimal ?? 0)
                    }
                }
            } else if page.isEmpty { rows = filtered }
            else {
                var seen = Set(rows.map(\.sessionKey))
                rows += filtered.filter { seen.insert($0.sessionKey).inserted }
            }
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
                let startText = DisplayFormat.compactDateTime(row["startedAt"].text)
                let endText = DisplayFormat.compactDateTime(row["lastUsedAt"].text)
                let rangeText = [startText, endText].filter { !$0.isEmpty }.joined(separator: " – ")
                if !rangeText.isEmpty { Text(rangeText).font(.caption).foregroundStyle(.secondary) }
                LabeledContent(tr("Cost"),value:money(row["costUsd"]))
                ForEach(["totalTokens","messageCount","inputTokens","outputTokens","cacheReadTokens","cacheWriteTokens","reasoningTokens"],id:\.self) { key in
                    LabeledContent(tr(key),value:row[key].formatted)
                }
                if let n = row["credits"].decimal { LabeledContent(tr("Credits"),value:n.formatted()) }
            }
            Card(tr("Models")) {
                ForEach(row["models"].ranked,id:\.self) { id in
                    NavigationLink(value: Route.breakdown(id, model: true)) {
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
        let matches = projects.keys.filter { key in
            guard let project = projects[key] else { return false }
            let name = project["label"].text.isEmpty ? key : project["label"].text
            return (search.isEmpty || name.localizedCaseInsensitiveContains(search))
                && (tool.isEmpty || project["clients"][tool] != .null)
        }.sorted { (projects[$0]?["tokens"].count ?? 0) > (projects[$1]?["tokens"].count ?? 0) }
        Surface(wide: true) {
            PeriodControls()
            Picker(tr("Tools"),selection:$tool) {
                Text(tr("All")).tag("")
                ForEach(app.period["clients"].ranked,id:\.self) { Text(Tool.name($0)).tag($0) }
            }
            let omitted = app.stats["periodProjectsOmitted"]
            if app.stats["projectsIncomplete"].yes || omitted.yes || (omitted[app.scope.rawValue].count ?? 0) > 0 {
                Text(tr("Partial data"))
            }
            if matches.isEmpty && app.period != .null {
                if app.scope.range && app.period["projects"] == .null {
                    EmptyState(symbol: "calendar", message: "Range details unavailable")
                } else {
                    EmptyState(symbol: "folder", message: projects.isEmpty ? "No projects" : "No matches")
                }
            }
            if !matches.isEmpty {
                Card {
                    ForEach(Array(matches.enumerated()), id: \.element) { index, key in
                        let p = projects[key] ?? .null
                        let name = p["label"].text.isEmpty ? key : p["label"].text
                        let clientNames = p["clients"].ranked.map { Tool.name($0) }.joined(separator: " · ")
                        if index > 0 { Divider() }
                        NavigationLink(value: Route.sessions(project: name)) {
                            HStack(alignment: .center, spacing: 10) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(name).font(.subheadline.weight(.semibold)).lineLimit(1)
                                    if !clientNames.isEmpty {
                                        Text(clientNames).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                    }
                                }
                                Spacer(minLength: 8)
                                VStack(alignment: .trailing, spacing: 2) {
                                    Text(DisplayFormat.tokensWithUnit(p["tokens"])).font(.subheadline.monospacedDigit())
                                    Text(money(p["costUsd"])).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                                }
                            }
                            .padding(.vertical, 2)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .navigationTitle(tr("Projects"))
        .searchable(text: $search, prompt: Text(tr("Search")))
    }
}
