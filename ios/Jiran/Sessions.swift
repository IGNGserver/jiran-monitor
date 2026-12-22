import SwiftUI

struct Sessions: View {
    var model = ""
    var client = ""
    var project = ""
    @Environment(Workspace.self) private var app
    @Environment(\.dynamicTypeSize) private var type
    @ScaledMetric(relativeTo: .body) private var wideWidth: CGFloat = 760
    @State private var wide = false
    @State private var search = ""
    @State private var sort = "lastUsedAt"
    @State private var results = SessionResults()
    @State private var completed: SessionRequest?
    @State private var nextPage = 0
    @State private var error = ""
    @State private var loading = false

    private var query: SessionQuery {
        SessionQuery(scope: app.scope, dates: app.query, device: app.filter, model: model, client: client,
                     project: project, search: search.trimmingCharacters(in: .whitespacesAndNewlines), sort: sort)
    }

    private var omitted: Bool {
        let counts = (app.filter.isEmpty ? app.stats : app.device)["sessionDetailsOmitted"]
        return counts.yes || (counts[app.scope.rawValue].count ?? 0) > 0
    }

    var body: some View {
        let threshold = type.isAccessibilitySize ? CGFloat.infinity : max(760, wideWidth)
        let latest = SessionRequest(app: app, query: query, nextPage: nextPage)
        let request = latest?.preservingPages(after: completed, paginated: results.paginated)
        let current = completed?.query == query
        let missingRange = app.scope.range && app.period != .null && app.period["sessions"] == .null
        List {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    context
                    PeriodControls { sortMenu }
                    if omitted || (current && results.partial) {
                        Label(tr("Partial data"), systemImage: "exclamationmark.triangle")
                            .font(.footnote).foregroundStyle(JiranPalette.warningText)
                    }
                }
                .labelStyle(.titleAndIcon)
                // Keep symbols and the controls' glass inside the grouped row's rounded corners.
                .listRowInsets(EdgeInsets(top: 12, leading: 16, bottom: 12, trailing: 16))
                .listRowBackground(Color.clear)
            }

            if missingRange {
                EmptyState(symbol: "calendar", message: "Range details unavailable")
            } else if !error.isEmpty {
                LoadError(message: error) { app.retry += 1 }
            } else if current && results.rows.isEmpty && !loading {
                EmptyState(symbol: query.search.isEmpty ? "text.bubble" : "magnifyingglass",
                           message: query.search.isEmpty ? "No sessions" : "No matches")
            } else if (!current || results.rows.isEmpty) && app.period != .null && app.banner.isEmpty {
                ProgressView(tr("Loading")).frame(maxWidth: .infinity)
            }
            if current && !results.rows.isEmpty {
                Section {
                    ForEach(results.rows, id: \.sessionKey) { row in
                        NavigationLink(value: SessionLink(row: row)) {
                            SessionRow(row: row, wide: wide)
                        }
                        .accessibilityIdentifier("sessions.row")
                    }
                    if !results.cursor.isEmpty {
                        Button(tr("Load more")) { nextPage += 1 }
                            .disabled(loading)
                            .accessibilityIdentifier("sessions.next")
                    }
                } header: {
                    HStack {
                        Text(tr("Sessions") + " · " + countLabel)
                        if loading { ProgressView().controlSize(.small) }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(JiranPalette.canvas)
        .listSectionSpacing(10)
        .onGeometryChange(for: Bool.self) { $0.size.width >= threshold } action: { wide = $0 }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { app.retry += 1; await app.refresh() }
        .navigationTitle(tr("Sessions"))
        .readingSearch(text: $search, prompt: tr("Search sessions"))
        .toolbar {
            if latest?.revision != request?.revision {
                ToolbarItem(placement: .primaryAction) {
                    Button { app.retry += 1 } label: {
                        Label(tr("Refresh sessions"), systemImage: "arrow.clockwise")
                    }
                    .tint(.primary)
                    .accessibilityIdentifier("sessions.refresh")
                }
            }
        }
        .task(id: request) { await load(request) }
    }

    private var countLabel: String {
        let shown = results.rows.count.formatted()
        return results.rows.count < results.total ? shown + " / " + results.total.formatted() : shown
    }

    @ViewBuilder private var context: some View {
        if !project.isEmpty || !client.isEmpty || !model.isEmpty {
            AdaptiveRow {
                if !project.isEmpty { Label(project, systemImage: "folder").privacySensitive() }
                if !client.isEmpty { Tool(client) }
                if !model.isEmpty { Label(model, systemImage: "cube") }
            }
            .font(.headline)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("sessions.context")
        }
    }

    private var sortMenu: some View {
        Menu {
            Picker(tr("Sort by"), selection: $sort) {
                ForEach(["lastUsedAt", "totalTokens", "costUsd", "client"], id: \.self) { Text(tr($0)).tag($0) }
            }
        } label: {
            FilterLabel(tr(sort), systemImage: "arrow.up.arrow.down")
        }
        .accessibilityLabel(tr("Sort by"))
        .accessibilityValue(tr(sort))
        .accessibilityIdentifier("sessions.sort")
    }

    private func load(_ request: SessionRequest?) async {
        guard let request, let hub = app.hub else {
            loading = false
            error = ""
            return
        }
        let sameQuery = completed?.query == request.query
        let append = sameQuery && completed?.nextPage != request.nextPage && !results.cursor.isEmpty
        if completed == request && error.isEmpty {
            loading = false
            return
        }
        loading = true
        error = ""
        defer { if !Task.isCancelled { loading = false } }
        do {
            if !sameQuery && !request.query.search.isEmpty { try await Task.sleep(for: .milliseconds(300)) }
            let next = try await request.load(hub: hub, previous: results, append: append)
            try Task.checkCancellation()
            guard query == request.query else { return }
            results = next
            completed = request
        } catch {
            if !Task.isCancelled && query == request.query { self.error = error.localizedDescription }
        }
    }
}

private struct SessionRow: View {
    let row: Value
    let wide: Bool
    @Environment(\.money) private var money
    @Environment(\.dynamicTypeSize) private var type

    private var tool: some View { Tool(row["client"].text).font(.headline) }
    private var project: some View {
        Text(row.sessionTitle).lineLimit(type.isAccessibilitySize ? nil : 2).truncationMode(.middle).privacySensitive()
    }
    private var device: some View {
        Text(row.name.isEmpty ? tr("Not reported") : row.name)
            .font(.subheadline).foregroundStyle(.readingDetail).lineLimit(type.isAccessibilitySize ? nil : 2)
    }
    private var time: some View {
        Text(DisplayTime.local(row.first("lastUsedAt", "startedAt")))
            .font(.footnote).foregroundStyle(.readingDetail)
    }
    private var tokens: some View {
        Text(row["totalTokens"].formatted + " " + tr("Tokens")).font(.body.weight(.semibold)).monospacedDigit()
    }
    private var cost: some View {
        Text(money(row["costUsd"])).font(.subheadline.monospacedDigit()).foregroundStyle(.readingDetail)
    }

    var body: some View {
        Group {
            if type.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 6) {
                    tool; project; tokens; cost; device; time
                }
            } else if wide {
                HStack(spacing: 16) {
                    VStack(alignment: .leading, spacing: 5) { tool; device }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: .leading, spacing: 5) { project.font(.headline); time }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: .trailing, spacing: 5) { tokens; cost }
                        .frame(maxWidth: .infinity, alignment: .trailing)
                }
            } else {
                VStack(alignment: .leading, spacing: 6) {
                    HStack { tool; Spacer(); cost }
                    project.font(.subheadline)
                    tokens
                    ViewThatFits(in: .horizontal) {
                        HStack { device.fixedSize(); Spacer(); time.fixedSize() }
                        VStack(alignment: .leading, spacing: 4) { device; time }
                    }
                }
            }
        }
        .padding(.vertical, 5)
    }
}

struct SessionDetail: View {
    let row: Value
    @Environment(\.money) private var money

    var body: some View {
        Surface(wide: true) {
            ReadingPair {
                VStack(spacing: 16) {
                    Card {
                        Tool(row["client"].text, size: 30).font(.title3.bold())
                        Text(row["totalTokens"].formatted + " " + tr("Tokens"))
                            .font(.title.bold().monospacedDigit()).fontDesign(.rounded)
                        LabeledContent(tr("Cost"), value: money(row["costUsd"]))
                        if let n = row["credits"].decimal { LabeledContent(tr("Credits"), value: n.formatted()) }
                        Divider()
                        let name = row.first("projectLabel", "projectId")
                        if !name.isEmpty { Label(name, systemImage: "folder").privacySensitive() }
                        if !row.name.isEmpty { Label(row.name, systemImage: "desktopcomputer") }
                        LabeledContent(tr("Started"), value: DisplayTime.local(row["startedAt"].text))
                        LabeledContent(tr("lastUsedAt"), value: DisplayTime.local(row["lastUsedAt"].text))
                        LabeledContent(tr("messageCount"), value: row["messageCount"].formatted)
                    }
                    Card(tr("Session ID"), symbol: "text.bubble") {
                        Text(row.first("sessionId", "key")).font(.callout.monospaced()).textSelection(.enabled).privacySensitive()
                    }
                }
                VStack(spacing: 16) {
                    Card(tr("Usage details"), symbol: "chart.pie") {
                        ForEach(["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "reasoningTokens"], id: \.self) { key in
                            LabeledContent(tr(key), value: row[key].formatted)
                        }
                    }
                    Card(tr("Models"), symbol: "cube") {
                        let models = row["models"].ranked
                        if models.isEmpty { Text(tr("Not reported")).foregroundStyle(.readingDetail) }
                        ForEach(models, id: \.self) { id in
                            NavigationLink(value: Route.breakdown(id, model: true)) {
                                LabeledContent(id, value: row["models"][id].formatted + " · " + money(row["modelCosts"][id]))
                                    .frame(minHeight: 44)
                                    .contentShape(Rectangle())
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle(tr("Session details"))
        .accessibilityIdentifier("sessions.detail")
    }
}
