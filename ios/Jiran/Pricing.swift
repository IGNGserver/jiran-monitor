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
        Surface {
            TextField(tr("Search"),text:$search).textFieldStyle(.roundedBorder)
            if !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            HStack {
                Button(tr("Add")) { editing = PriceDraft(.null) }
                Button(tr("Refresh all")) { Task { await refresh(nil) } }
            }.buttonStyle(.bordered)
            let rows = doc["pricing"].rows.filter { search.isEmpty || $0["model"].text.localizedCaseInsensitiveContains(search) }
            ForEach(rows,id:\.id) { row in
                Card(row["model"].text) {
                    Text(tr("USD per million tokens")).font(.caption)
                    ForEach(PriceDraft.fields.indices,id:\.self) { i in
                        LabeledContent(tr(PriceDraft.labels[i]),value:row[PriceDraft.fields[i]].decimal?.description ?? "—")
                    }
                    HStack {
                        Button(tr("Edit")) { editing = PriceDraft(row) }
                        Button(tr("Refresh")) { Task { await refresh(row["model"].text) } }
                    }
                }
            }
        }
        .disabled(busy)
        .navigationTitle(tr("pricing"))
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
    var body: some View {
        NavigationStack {
            Form {
                TextField(tr("Model"),text:$draft.model).disabled(!draft.creating).textInputAutocapitalization(.never).autocorrectionDisabled()
                Section(tr("USD per million tokens")) {
                    ForEach(PriceDraft.fields.indices,id:\.self) { i in
                        LabeledContent(tr(PriceDraft.labels[i])) {
                            TextField("0",text:$draft.values[i]).keyboardType(.decimalPad).multilineTextAlignment(.trailing)
                        }
                    }
                }
                if !error.isEmpty { Text(error).foregroundStyle(.red) }
            }.navigationTitle(tr("pricing"))
            .toolbar {
                ToolbarItem(placement:.cancellationAction) { Button(tr("Cancel")) { dismiss() } }
                ToolbarItem(placement:.confirmationAction) { Button(tr("Save")) { Task { await save() } } }
            }
        }.disabled(busy).interactiveDismissDisabled(busy)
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
