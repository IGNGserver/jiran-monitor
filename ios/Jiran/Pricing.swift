import SwiftUI

struct PriceDraft: Identifiable {
    struct Scope: Equatable {
        let model: String
        let deviceId: String
        let client: String
        let provider: String

        var trimmed: Scope {
            Scope(model: model.trimmingCharacters(in:.whitespacesAndNewlines),
                  deviceId: deviceId.trimmingCharacters(in:.whitespacesAndNewlines),
                  client: client.trimmingCharacters(in:.whitespacesAndNewlines),
                  provider: provider.trimmingCharacters(in:.whitespacesAndNewlines))
        }
        var query: [String:String] {
            ["model": model, "deviceId": deviceId, "client": client, "provider": provider]
        }
    }
    static let fields = ["inputPricePerMillion","outputPricePerMillion","cacheReadPricePerMillion","cacheWritePricePerMillion"]
    static let labels = ["Input","Output","Cache read","Cache write"]
    let id = UUID()
    var model: String
    var deviceId: String
    var client: String
    var provider: String
    var values: [String]
    let creating: Bool
    let original: Scope?

    init(_ row: Value) {
        let loadedModel = row["model"].text
        let loadedDevice = row["deviceId"].text
        let loadedClient = row["client"].text
        let loadedProvider = row["provider"].text
        model = loadedModel
        deviceId = loadedDevice
        client = loadedClient
        provider = loadedProvider
        creating = loadedModel.isEmpty
        values = Self.fields.map { row[$0].decimal?.description ?? "0" }
        original = loadedModel.isEmpty ? nil : Scope(model: loadedModel, deviceId: loadedDevice,
                                                     client: loadedClient, provider: loadedProvider)
    }
    var scope: Scope {
        Scope(model: model, deviceId: deviceId, client: client, provider: provider).trimmed
    }
    static func query(_ row: Value) -> [String:String] {
        Scope(model: row["model"].text, deviceId: row["deviceId"].text,
              client: row["client"].text, provider: row["provider"].text).query
    }
    func payload() throws -> Value {
        var result: [String:Value] = [:]
        for (field,raw) in zip(Self.fields,values) {
            let number = raw.replacingOccurrences(of:",",with:".")
            guard number.range(of:"^[0-9]+([.][0-9]+)?$",options:.regularExpression) != nil,
                  let price = Decimal(string:number, locale:Locale(identifier:"en_US_POSIX")) else { throw Failure.invalid }
            result[field] = .number(price)
        }
        return .map(result)
    }
}

struct Pricing: View {
    @Environment(Workspace.self) var app
    @State private var doc = Value.null
    @State private var suggestions: [Value] = []
    @State private var search = ""
    @State private var error = ""
    @State private var editing: PriceDraft?
    @State private var deleting: Value?
    @State private var busy = false
    var body: some View {
        Surface(wide: true) {
            if doc == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            let query = search.trimmingCharacters(in:.whitespacesAndNewlines)
            let rows = doc["pricing"].rows.filter { row in
                query.isEmpty || ["model","deviceId","client","provider"].contains {
                    row[$0].text.localizedCaseInsensitiveContains(query)
                }
            }
            if doc != .null && rows.isEmpty && error.isEmpty {
                EmptyState(symbol: "tag", message: search.isEmpty ? "No data" : "No matches")
            }
            if !rows.isEmpty {
                Card {
                    HStack(alignment: .firstTextBaseline) {
                        Text(tr("pricing")).font(.headline)
                        Spacer()
                        Text(tr("USD per million tokens")).font(.caption).foregroundStyle(.secondary)
                    }
                    ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                        if index > 0 { Divider() }
                        HStack(alignment: .center, spacing: 8) {
                            Button { editing = PriceDraft(row) } label: {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(row["model"].text).font(.subheadline.weight(.semibold)).lineLimit(1)
                                    let scopeLine = [
                                        tr("Device") + " " + scopeValue(row["deviceId"].text),
                                        tr("Client") + " " + scopeValue(row["client"].text),
                                        tr("Provider") + " " + scopeValue(row["provider"].text)
                                    ].joined(separator: " · ")
                                    Text(scopeLine).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                                    let pricesLine = PriceDraft.fields.indices.map { i in
                                        tr(PriceDraft.labels[i]) + " " + (row[PriceDraft.fields[i]].decimal?.description ?? "—")
                                    }.joined(separator: " · ")
                                    let updated = row["updatedAt"].text.trimmingCharacters(in: .whitespacesAndNewlines)
                                    let detailLine = updated.isEmpty
                                        ? pricesLine
                                        : pricesLine + " · " + DisplayFormat.relativeTime(updated)
                                    Text(detailLine).font(.caption.monospacedDigit()).foregroundStyle(.secondary).lineLimit(2)
                                }
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.vertical, 2)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            Button(role: .destructive) { deleting = row } label: {
                                Image(systemName: "trash").font(.subheadline)
                            }
                            .buttonStyle(.borderless)
                            .accessibilityLabel(tr("Delete"))
                        }
                    }
                }
            }
        }
        .disabled(busy)
        .navigationTitle(tr("pricing"))
        .searchable(text: $search, prompt: Text(tr("Search")))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { editing = PriceDraft(.null) } label: {
                    Label(tr("Add"), systemImage: "plus")
                }.disabled(busy)
            }
        }
        .confirmationDialog(tr("Delete pricing rule?"),
            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
            titleVisibility: .visible, presenting: deleting) { row in
                Button(ruleLabel(row), role: .destructive) { Task { await remove(row) } }
            }
        .sheet(item: $editing) { draft in
            PriceEditor(draft: draft, suggestions: suggestions) { await load() }
        }
        .task(id: app.retry) { await load() }
    }

    func load() async {
        guard let hub = app.hub else { return }
        do {
            doc = try await hub.call("pricing")
            error = ""
        } catch {
            if !Task.isCancelled { self.error = error.localizedDescription }
            return
        }
        if let result = try? await hub.call("pricing/suggestions") {
            suggestions = result["suggestions"].rows
        } else {
            suggestions = []
        }
    }
    func remove(_ row: Value) async {
        guard let hub = app.hub, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            _ = try await hub.call("pricing", "DELETE", nil, query: PriceDraft.query(row))
            await load()
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
    private func scopeValue(_ value: String) -> String {
        value.isEmpty ? tr("Any") : value
    }
    private func ruleLabel(_ row: Value) -> String {
        let model = row["model"].text
        let values = ["deviceId","client","provider"].map { row[$0].text }.filter { !$0.isEmpty }
        return values.isEmpty ? model + " · " + tr("Any") : model + " · " + values.joined(separator: " · ")
    }
}

private struct PriceEditor: View {
    @State var draft: PriceDraft
    let suggestions: [Value]
    let done: () async -> Void
    @Environment(Workspace.self) var app
    @Environment(\.dismiss) var dismiss
    @State var error = ""
    @State var busy = false
    init(draft: PriceDraft, suggestions: [Value], done: @escaping () async -> Void) {
        self.draft = draft
        self.suggestions = suggestions
        self.done = done
    }

    var body: some View {
        EditorForm(title: tr("pricing"), busy: busy, error: error, save: save) {
            Section {
                TextField(tr("Model"), text: $draft.model)
                    .disabled(!draft.creating)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                if draft.creating {
                    suggestionsView("model") { draft.model = $0 }
                }
            } header: {
                Text(tr("Model"))
            }
            Section {
                LabeledContent(tr("Device")) { scopeField($draft.deviceId) }
                suggestionsView("deviceId") { draft.deviceId = $0 }
                LabeledContent(tr("Client")) { scopeField($draft.client) }
                suggestionsView("client") { draft.client = $0 }
                LabeledContent(tr("Provider")) { scopeField($draft.provider) }
                suggestionsView("provider") { draft.provider = $0 }
            } header: {
                Text(tr("Scope"))
            } footer: {
                Text(tr("Leave device, client or provider blank to match any."))
            }
            Section(tr("USD per million tokens")) {
                ForEach(PriceDraft.fields.indices, id: \.self) { i in
                    LabeledContent(tr(PriceDraft.labels[i])) {
                        TextField("0", text: $draft.values[i]).keyboardType(.decimalPad).multilineTextAlignment(.trailing)
                    }
                }
            }
        }
    }

    private func scopeField(_ text: Binding<String>) -> some View {
        TextField(tr("Any"), text: text)
            .multilineTextAlignment(.trailing)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
    }

    @ViewBuilder private func suggestionsView(_ field: String, select: @escaping (String) -> Void) -> some View {
        let values = chipValues(for: field)
        if !values.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(values, id: \.self) { value in
                        Button(value) { select(value) }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                    }
                }
                .padding(.vertical, 2)
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(tr("Suggested values"))
        }
    }

    private var matchingSuggestions: [Value] {
        let typed = draft.model.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !typed.isEmpty else { return suggestions }
        let matches = suggestions.filter { $0["model"].text.localizedCaseInsensitiveContains(typed) }
        return matches.isEmpty ? suggestions : matches
    }

    private func chipValues(for field: String) -> [String] {
        var seen = Set<String>()
        var result: [String] = []
        for row in matchingSuggestions {
            let value = row[field].text.trimmingCharacters(in:.whitespacesAndNewlines)
            if !value.isEmpty, seen.insert(value).inserted { result.append(value) }
        }
        return result
    }

    func save() async {
        guard let hub = app.hub, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let scope = draft.scope
            guard !scope.model.isEmpty else { throw Failure.invalid }
            var body = try draft.payload().dict
            body["model"] = .string(scope.model)
            body["deviceId"] = .string(scope.deviceId)
            body["client"] = .string(scope.client)
            body["provider"] = .string(scope.provider)
            if let original = draft.original, original.trimmed != scope {
                _ = try await hub.call("pricing", "DELETE", nil, query: original.query)
            }
            _ = try await hub.call("pricing", "PUT", .map(body))
            await done()
            dismiss()
        } catch Failure.invalid { error = tr("Check model and prices") }
        catch { self.error = error.localizedDescription }
    }
}
