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

    // Suppress floating-point tails from upstream rate calculations in
    // the summary only. The editor and payload retain the original Decimal.
    static func reading(_ price: Value) -> String {
        price.decimal?.formatted(.number.precision(.significantDigits(1...14))) ?? "—"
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

struct PriceRow: Identifiable {
    let source: Value
    var id: [String] { ["model", "deviceId", "client", "provider"].map { source[$0].text } }
    func matches(_ query: String) -> Bool {
        query.isEmpty || id.contains { $0.localizedCaseInsensitiveContains(query) }
    }
    var model: String { source["model"].text }
    var input: Decimal? { source[PriceDraft.fields[0]].decimal }
    var output: Decimal? { source[PriceDraft.fields[1]].decimal }
    var cacheRead: Decimal? { source[PriceDraft.fields[2]].decimal }
    var cacheWrite: Decimal? { source[PriceDraft.fields[3]].decimal }
}

// Both layouts read the table's sort order. An empty order preserves the
// sequence sent by the Hub, including after clearing a search.
enum PriceSort: String, CaseIterable {
    case original = "Original order", model = "Model"
    case input = "Input", output = "Output", read = "Cache read", write = "Cache write"

    var comparator: KeyPathComparator<PriceRow>? {
        switch self {
        case .original: nil
        case .model: KeyPathComparator(\PriceRow.model)
        case .input: KeyPathComparator(\PriceRow.input)
        case .output: KeyPathComparator(\PriceRow.output)
        case .read: KeyPathComparator(\PriceRow.cacheRead)
        case .write: KeyPathComparator(\PriceRow.cacheWrite)
        }
    }

    static func selected(in order: [KeyPathComparator<PriceRow>]) -> Self {
        guard let first = order.first else { return .original }
        return allCases.first { $0.comparator?.keyPath == first.keyPath } ?? .original
    }

    func order(_ direction: SortOrder) -> [KeyPathComparator<PriceRow>] {
        guard var sort = comparator else { return [] }
        sort.order = direction
        return [sort]
    }
}

struct Pricing: View {
    @Environment(Workspace.self) var app
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.dynamicTypeSize) private var type
    @ScaledMetric(relativeTo: .body) private var tableMinimum: CGFloat = 788
    @State private var order: [KeyPathComparator<PriceRow>] = []
    @State private var doc = Value.null
    @State private var suggestions: [Value] = []
    @State private var search = ""
    @State private var error = ""
    @State private var editing: PriceDraft?
    @State private var deleting: Value?
    @State private var busy = false
    var body: some View {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        let matches = doc["pricing"].rows.map(PriceRow.init)
            .filter { $0.matches(query) }
        let rows = order.isEmpty ? matches : matches.sorted(using: order)
        GeometryReader { geometry in
            if sizeClass == .regular && !type.isAccessibilitySize &&
                geometry.size.width >= max(770, tableMinimum) && !rows.isEmpty && error.isEmpty {
                priceTable(rows)
            } else {
                Surface(wide: true) {
                    if doc == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
                    if doc != .null && rows.isEmpty && error.isEmpty {
                        EmptyState(symbol: "tag", message: query.isEmpty ? "No data" : "No matches")
                    }
                    ReadingGrid(itemCount: rows.count) {
                        ForEach(rows) { row in priceCard(row) }
                    }
                }
            }
        }
        .disabled(busy)
        .navigationTitle(tr("pricing"))
        .readingSearch(text: $search, prompt: tr("Search models"))
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                priceSortMenu.tint(.primary).disabled(busy || doc["pricing"].rows.count < 2)
            }
            ToolbarItemGroup(placement: .primaryAction) {
                Button { editing = PriceDraft(.null) } label: {
                    Label(tr("Add"), systemImage: "plus")
                }.tint(.primary).disabled(busy)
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

    private var priceSortMenu: some View {
        let current = PriceSort.selected(in: order)
        let direction = order.first?.order ?? .forward
        let field = Binding(
            get: { PriceSort.selected(in: order) },
            set: { order = $0.order(order.first?.order ?? .forward) }
        )
        let sorting = Binding(
            get: { order.first?.order ?? .forward },
            set: { if !order.isEmpty { order[0].order = $0 } }
        )
        let value = current == .original ? tr(current.rawValue)
            : tr(current.rawValue) + " · " + tr(direction == .forward ? "Ascending" : "Descending")
        return Menu {
            Picker(tr("Sort by"), selection: field) {
                ForEach(PriceSort.allCases, id: \.self) { choice in
                    Text(tr(choice.rawValue)).tag(choice)
                }
            }
            .pickerStyle(.inline)
            if current != .original {
                Picker(tr("Sort direction"), selection: sorting) {
                    Label(tr("Ascending"), systemImage: "arrow.up").tag(SortOrder.forward)
                    Label(tr("Descending"), systemImage: "arrow.down").tag(SortOrder.reverse)
                }
                .pickerStyle(.inline)
            }
        } label: {
            Label(tr("Sort"), systemImage: "arrow.up.arrow.down")
        }
        .accessibilityValue(value)
        .accessibilityIdentifier("pricing.sort")
    }

    @ViewBuilder private func priceTable(_ rows: [PriceRow]) -> some View {
        let table = Table(rows, sortOrder: $order) {
            TableColumn(tr("Model"), value: \.model) { row in
                Text(ruleLabel(row.source)).font(.body.weight(.medium)).lineLimit(nil)
                    .textSelection(.enabled).padding(.vertical, 8)
            }
            .width(min: 162, ideal: 256)
            TableColumn(tr("Input"), sortUsing: KeyPathComparator(\PriceRow.input)) { row in
                price(row, 0)
            }.alignment(.numeric)
            TableColumn(tr("Output"), sortUsing: KeyPathComparator(\PriceRow.output)) { row in
                price(row, 1)
            }.alignment(.numeric)
            TableColumn(tr("Cache read"), sortUsing: KeyPathComparator(\PriceRow.cacheRead)) { row in
                price(row, 2)
            }.alignment(.numeric)
            TableColumn(tr("Cache write"), sortUsing: KeyPathComparator(\PriceRow.cacheWrite)) { row in
                price(row, 3)
            }.alignment(.numeric)
            TableColumn(tr("Actions")) { row in
                Menu { actions(row) } label: {
                    Label(tr("More actions"), systemImage: "ellipsis")
                        .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44)
                }
                .accessibilityLabel(tr("Actions") + " " + row.model)
                .accessibilityIdentifier("pricing.actions." + row.model)
            }
            .width(82).alignment(.center)
        }
        .tableStyle(.inset)
        .scrollContentBackground(.hidden)
        .background(Color(uiColor: .secondarySystemGroupedBackground))
        .readingSurface()
        .padding(.horizontal, 20)
        .padding(.top, 10)
        .padding(.bottom, 20)
        .background(JiranPalette.canvas)
        .scrollDismissesKeyboard(.interactively)
        .refreshable { app.retry += 1; await app.refresh() }
        if #available(iOS 26, *) {
            table.navigationSubtitle(Text(tr("USD per million tokens")))
        } else {
            VStack(alignment: .leading) {
                Text(tr("USD per million tokens")).font(.subheadline).padding(.horizontal, 20)
                table
            }
        }
    }

    private func price(_ row: PriceRow, _ index: Int) -> some View {
        let raw = row.source[PriceDraft.fields[index]]
        let full = PriceDraft.reading(raw)
        return ViewThatFits(in: .horizontal) {
            Text(full).fixedSize()
            Text(full).font(.subheadline).fixedSize()
            if let number = raw.decimal {
                let scientific = number.formatted(.number.notation(.scientific).precision(.significantDigits(1...6)))
                Text("≈" + scientific).lineLimit(1).minimumScaleFactor(0.8)
            } else { Text(full) }
        }
        .monospacedDigit()
        .foregroundStyle(Color(uiColor: .label))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(full)
    }

    @ViewBuilder private func actions(_ row: PriceRow) -> some View {
        Button { editing = PriceDraft(row.source) } label: {
            Label(tr("Edit"), systemImage: "pencil")
        }
        .accessibilityIdentifier("pricing.edit." + row.model)
        Button(role: .destructive) { deleting = row.source } label: {
            Label(tr("Delete"), systemImage: "trash")
        }
        .disabled(busy)
    }

    private func priceCard(_ row: PriceRow) -> some View {
        Card(row.model) {
            LabeledContent(tr("Device"), value: scopeValue(row.source["deviceId"].text))
            LabeledContent(tr("Client"), value: scopeValue(row.source["client"].text))
            LabeledContent(tr("Provider"), value: scopeValue(row.source["provider"].text))
            Text(tr("USD per million tokens")).font(.subheadline).foregroundStyle(.readingDetail)
            VStack(spacing: 10) {
                ForEach(PriceDraft.fields.indices, id: \.self) { i in
                    LabeledContent(tr(PriceDraft.labels[i])) { price(row, i).fontWeight(.medium) }
                }
            }
            Divider()
            AdaptiveRow { actions(row) }
                .controlSize(.large)
                .filterActions()
        }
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
        let values = [("deviceId", "Device"), ("client", "Client"), ("provider", "Provider")].compactMap { key, label -> String? in
            let value = row[key].text
            return value.isEmpty ? nil : tr(label) + " " + value
        }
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
                    .accessibilityIdentifier("pricing.model")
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
                        TextField("0",text:$draft.values[i]).keyboardType(.decimalPad)
                            .multilineTextAlignment(.trailing).monospacedDigit()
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
            VStack(alignment: .leading, spacing: 6) {
                Text(tr("Suggested values")).font(.caption).foregroundStyle(.secondary)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(values, id: \.self) { value in
                            Button(value) { select(value) }
                                .buttonStyle(.bordered)
                        }
                    }
                    .padding(.vertical, 2)
                }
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
