import SwiftUI

struct PriceDraft: Identifiable {
    static let fields = ["inputPricePerMillion","outputPricePerMillion","cacheReadPricePerMillion","cacheWritePricePerMillion"]
    static let labels = ["Input","Output","Cache read","Cache write"]
    let id = UUID()
    var model: String
    var values: [String]
    let creating: Bool

    init(_ row: Value) {
        model = row["model"].text
        creating = model.isEmpty
        values = Self.fields.map { row[$0].decimal?.description ?? "0" }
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

struct Pricing: View {
    @Environment(Workspace.self) var app
    @State private var doc = Value.null
    @State private var search = ""
    @State private var error = ""
    @State private var editing: PriceDraft?
    @State private var busy = false
    var body: some View {
        Surface(wide: true) {
            if doc == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            let rows = doc["pricing"].rows.filter { search.isEmpty || $0["model"].text.localizedCaseInsensitiveContains(search) }
            if doc != .null && rows.isEmpty && error.isEmpty {
                EmptyState(symbol: "tag", message: search.isEmpty ? "No data" : "No matches")
            }
            ReadingGrid(itemCount: rows.count) {
                ForEach(rows,id:\.id) { row in
                    Card(row["model"].text) {
                        Text(tr("USD per million tokens")).font(.subheadline).foregroundStyle(.readingDetail)
                        VStack(spacing: 10) {
                            ForEach(PriceDraft.fields.indices, id: \.self) { i in
                                LabeledContent(tr(PriceDraft.labels[i])) {
                                    Text(PriceDraft.reading(row[PriceDraft.fields[i]]))
                                        .monospacedDigit().fontWeight(.medium).foregroundStyle(.primary)
                                }
                            }
                        }
                        Divider()
                        AdaptiveRow {
                            Button { editing = PriceDraft(row) } label: {
                                Label(tr("Edit"), systemImage: "pencil").frame(minWidth: 44)
                            }
                            Button { Task { await refresh(row["model"].text) } } label: {
                                Label(tr("Refresh"), systemImage: "arrow.clockwise").frame(minWidth: 44)
                            }
                            .disabled(busy)
                        }
                        .controlSize(.large)
                        .filterActions()
                    }
                }
            }
        }
        .disabled(busy)
        .navigationTitle(tr("pricing"))
        .readingSearch(text: $search, prompt: tr("Search"))
        .toolbar {
            ToolbarItemGroup(placement: .primaryAction) {
                Button { Task { await refresh(nil) } } label: {
                    Label(tr("Refresh all"), systemImage: "arrow.clockwise")
                }.disabled(busy)
                Button { editing = PriceDraft(.null) } label: {
                    Label(tr("Add"), systemImage: "plus")
                }.disabled(busy)
            }
        }
        .sheet(item:$editing) { draft in PriceEditor(draft:draft) { await load() } }
        .task(id:app.retry) { await load() }
    }

    func load() async {
        guard let hub = app.hub else { return }
        do { doc = try await hub.call("pricing"); error = "" }
        catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
    func refresh(_ model: String?) async {
        guard let hub = app.hub, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let path = try model.map { "pricing/" + (try Hub.segment($0)) + "/fetch-upstream" } ?? "pricing/fetch-upstream-all"
            let result = try await hub.call(path,"POST")
            await load()
            error = result["results"].rows.filter { !$0["ok"].yes }.map { $0["model"].text+" "+$0.first("message","error") }.joined(separator:"\n")
        } catch { self.error = error.localizedDescription }
    }
}

private struct PriceEditor: View {
    @State var draft: PriceDraft
    let done: () async -> Void
    @Environment(Workspace.self) var app
    @Environment(\.dismiss) var dismiss
    @State var error = ""
    @State var busy = false
    init(draft: PriceDraft, done: @escaping () async -> Void) {
        self.draft = draft
        self.done = done
    }

    var body: some View {
        EditorForm(title: tr("pricing"), busy: busy, error: error, save: save) {
            TextField(tr("Model"),text:$draft.model).disabled(!draft.creating).textInputAutocapitalization(.never).autocorrectionDisabled()
            Section(tr("USD per million tokens")) {
                ForEach(PriceDraft.fields.indices,id:\.self) { i in
                    LabeledContent(tr(PriceDraft.labels[i])) {
                        TextField("0",text:$draft.values[i]).keyboardType(.decimalPad).multilineTextAlignment(.trailing)
                    }
                }
            }
        }
    }

    func save() async {
        guard let hub = app.hub, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let model = try Hub.segment(draft.model.trimmingCharacters(in:.whitespacesAndNewlines))
            _ = try await hub.call("pricing/"+model,"PUT",draft.payload())
            await done()
            dismiss()
        } catch Failure.invalid { error = tr("Check model and prices") }
        catch { self.error = error.localizedDescription }
    }
}
