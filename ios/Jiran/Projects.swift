import SwiftUI

// Project cost is an aggregate. Only token counts have a per-tool breakdown.
struct ProjectRanking {
    struct Row: Identifiable {
        let id: String
        let name: String
        let clients: Value
        let tokens: Value
        let cost: Value

        var soleTool: String? {
            guard clients.dict.count == 1, let id = clients.dict.keys.first,
                  let total = tokens.decimal, clients[id].decimal == total else { return nil }
            return id
        }
    }

    let tools: [String]
    let rows: [Row]
    let canCompareCost: Bool
    let byCost: Bool

    init(_ period: Value, tool: String, search: String, cost: Bool) {
        let projects = period["projects"].dict
        let needle = search.trimmingCharacters(in: .whitespacesAndNewlines)
        var options = Set<String>()
        var matches: [Row] = []
        var hasCost = false
        for (id, project) in projects {
            let clients = project["clients"]
            options.formUnion(clients.dict.keys)
            let name = project["label"].text.isEmpty ? id : project["label"].text
            if project["costUsd"].decimal != nil { hasCost = true }
            guard needle.isEmpty || name.localizedCaseInsensitiveContains(needle) else { continue }
            let tokens = tool.isEmpty ? project["tokens"] : clients[tool]
            if !tool.isEmpty && tokens.decimal == nil { continue }
            matches.append(Row(id: id, name: name, clients: clients, tokens: tokens,
                               cost: tool.isEmpty ? project["costUsd"] : .null))
        }
        // Retain a selected tool across an empty period so the filter remains visible.
        if !tool.isEmpty { options.insert(tool) }
        tools = options.sorted()
        canCompareCost = hasCost && tool.isEmpty
        let useCost = cost && canCompareCost
        byCost = useCost
        rows = matches.sorted { lhs, rhs in
            let left = (useCost ? lhs.cost : lhs.tokens).decimal
            let right = (useCost ? rhs.cost : rhs.tokens).decimal
            if let left, let right, left != right { return left > right }
            if (left == nil) != (right == nil) { return left != nil }
            return lhs.id < rhs.id
        }
    }

    func bars(money: Money) -> [UsageBar] {
        rows.compactMap { row in
            guard let value = byCost ? money.convert(row.cost) : row.tokens.decimal else { return nil }
            return UsageBar(id: row.id, name: row.name, value: value,
                            reading: byCost ? money(row.cost) : row.tokens.formatted)
        }
    }
}

struct Projects: View {
    @Environment(Workspace.self) private var app
    @Environment(\.money) private var money
    @State private var search = ""
    @State private var tool = ""
    @State private var cost = false

    var body: some View {
        let period = app.period
        let ranking = ProjectRanking(period, tool: tool, search: search, cost: cost)
        Surface(wide: true) {
            PeriodControls {
                if !ranking.tools.isEmpty { toolMenu(ranking.tools) }
            }
            if period != .null {
                if app.projectsIncomplete {
                    Label(tr("Partial data"), systemImage: "exclamationmark.triangle")
                        .font(.footnote).foregroundStyle(JiranPalette.warningText)
                }
                if app.waitingForDeviceDetail {
                    if app.banner.isEmpty { ProgressView(tr("Loading")) }
                } else if app.scope.range && period["projects"] == .null {
                    EmptyState(symbol: "calendar", message: "Range details unavailable")
                } else if ranking.rows.isEmpty {
                    let filtered = !tool.isEmpty || !search.isEmpty
                    EmptyState(symbol: filtered ? "magnifyingglass" : "folder",
                               message: filtered ? "No matches" : "No projects")
                } else {
                    ReadingPair {
                        comparison(ranking)
                        Card(tr("Projects") + " · " + ranking.rows.count.formatted(), symbol: "folder") {
                            LazyVStack(spacing: 0) {
                                ForEach(ranking.rows) { row in
                                    if row.id != ranking.rows.first?.id { Divider() }
                                    ProjectRow(row: row, tool: tool, byCost: ranking.byCost)
                                }
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle(tr("Projects"))
        .readingSearch(text: $search, prompt: tr("Search projects"))
    }

    private func toolMenu(_ tools: [String]) -> some View {
        Menu {
            Picker(tr("Tools"), selection: $tool) {
                Text(tr("All tools")).tag("")
                ForEach(tools, id: \.self) { Text(Tool.name($0)).tag($0) }
            }
        } label: {
            FilterLabel(tool.isEmpty ? tr("All tools") : Tool.name(tool), systemImage: "line.3.horizontal.decrease")
        }
        .accessibilityLabel(tr("Tools"))
        .accessibilityValue(tool.isEmpty ? tr("All tools") : Tool.name(tool))
        .accessibilityIdentifier("projects.tool")
    }

    private func comparison(_ ranking: ProjectRanking) -> some View {
        let bars = ranking.bars(money: money)
        return Card(tr("Project usage"), symbol: "chart.bar.xaxis") {
            if ranking.canCompareCost {
                ChoicePicker(title: tr("Metric"), selection: $cost) {
                    Text(tr("Tokens")).tag(false)
                    Text(tr("Cost") + " · " + money.displayCode).tag(true)
                }
                .accessibilityIdentifier("projects.metric")
            }
            if !bars.isEmpty {
                UsageChart(bars: Array(bars.prefix(8)), metric: tr(ranking.byCost ? "Cost" : "Tokens"),
                           summary: ranking.byCost ? .cost : .usage)
                if bars.count > 8 { Text(tr("First eight")).font(.footnote).foregroundStyle(.readingDetail) }
                if bars.count < ranking.rows.count {
                    Label(tr("Some missing readings"), systemImage: "info.circle")
                        .font(.footnote).foregroundStyle(.readingDetail)
                }
            } else {
                EmptyState(message: "Metric unavailable")
            }
        }
        .accessibilityIdentifier("projects.comparison")
    }
}

private struct ProjectRow: View {
    let row: ProjectRanking.Row
    let tool: String
    let byCost: Bool
    @Environment(\.money) private var money

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            NavigationLink(value: Route.sessions(client: tool, project: row.name)) {
                HStack {
                    VStack(alignment: .leading, spacing: 6) {
                        AdaptiveRow {
                            Text(row.name).font(.headline).privacySensitive()
                            if tool.isEmpty, let id = row.soleTool {
                                Tool(id, size: 17).font(.subheadline).foregroundStyle(.readingDetail)
                            }
                        }
                        AdaptiveRow {
                            if byCost {
                                Text(money(row.cost)).fontWeight(.semibold)
                                Text(row.tokens.formatted + " " + tr("Tokens")).foregroundStyle(.readingDetail)
                            } else {
                                Text(row.tokens.formatted + " " + tr("Tokens")).fontWeight(.semibold)
                                if row.cost.decimal != nil { Text(money(row.cost)).foregroundStyle(.readingDetail) }
                            }
                        }
                        .font(.subheadline.monospacedDigit())
                    }
                    Spacer()
                    Image(systemName: "chevron.forward").font(.caption.bold()).foregroundStyle(.secondary)
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint(tr("View sessions"))
            .accessibilityIdentifier("project.sessions")
            if tool.isEmpty && row.soleTool == nil {
                let clients = row.clients.ranked
                ForEach(clients.prefix(2), id: \.self) { id in client(id) }
                if clients.count > 2 {
                    DisclosureGroup(tr("Other tools")) {
                        ForEach(clients.dropFirst(2), id: \.self) { id in client(id) }
                    }.font(.subheadline)
                }
            }
        }
        .padding(.vertical, 12)
    }

    private func client(_ id: String) -> some View {
        LabeledContent { Text(row.clients[id].formatted).monospacedDigit() } label: { Tool(id, size: 17) }
            .font(.subheadline).foregroundStyle(.readingDetail)
    }
}

extension Workspace {
    var waitingForDeviceDetail: Bool {
        !scope.range && !filter.isEmpty && device["periods"]["today"]["clients"] == .null && detail.deviceID != filter
    }

    var projectsIncomplete: Bool {
        let source = filter.isEmpty ? stats : device
        if scope == .allTime && (source["projectsIncomplete"].yes || source["allTimeProjectsOmitted"].yes ||
            source["allTimeProjectsIncomplete"].yes || source["projectsEnabled"] == .flag(false)) { return true }
        let omitted = source["periodProjectsOmitted"]
        return omitted.yes || (omitted[scope.rawValue].count ?? 0) > 0
    }
}
