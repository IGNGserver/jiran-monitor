import SwiftUI

struct Accounts: View {
    @Environment(Workspace.self) var app
    @State var doc = Value.null
    @State var error = ""
    @State var clearOnly = false
    @State var removing: Value?
    @State var busy = false
    @State var editing: Value?
    @State var showForm = false
    var body: some View {
        Surface(wide: true) {
            if doc == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            else if doc["accounts"].rows.isEmpty { EmptyState(symbol: "person.2", message: "No accounts") }
            ReadingGrid(itemCount: doc["accounts"].rows.count) {
                ForEach(doc["accounts"].rows, id: \.id) { account in
                    accountCard(account)
                }
            }
        }
        .disabled(busy)
        .navigationTitle(tr("accounts"))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { editing = nil; showForm = true } label: { Label(tr("Add account"), systemImage: "plus") }
                    .disabled(busy || doc == .null)
                    .accessibilityIdentifier("accounts.add")
            }
        }
        .confirmationDialog(clearOnly ? tr("Clear credential") : tr("Delete"),
            isPresented:Binding(get:{ removing != nil },set:{ if !$0 { removing = nil } }),
            titleVisibility:.visible, presenting:removing) { account in
                Button(clearOnly ? tr("Clear credential") : tr("Delete"), role: .destructive) {
                    Task { await mutate(account, "DELETE", suffix: clearOnly ? "/credential" : "") }
                }
                Button(tr("Cancel"), role: .cancel) {}
        } message: { account in
            Text(account.first("label", "name", "id"))
        }
        .sheet(isPresented:$showForm) { AccountForm(existing:editing, supported:doc["providers"].rows.map(\.text)) { await load(); await app.refresh() } }
        .task(id:String(app.retry)) { await load() }
    }
    private func accountCard(_ account: Value) -> some View {
        let name = account.first("label", "name", "provider")
        let limits = account["limits"]
        let identity = limits.quotaIdentity
        let plan = identity.plan
        let status = account.quotaStatus == tr("Quota healthy") ? "" : account.quotaStatus
        let quota = limits.quotaStatus
        return Card {
            Toggle(isOn: Binding(get: { account["enabled"].yes }, set: { value in
                Task { await mutate(account, "PATCH", body: .map(["enabled": .flag(value)])) }
            })) {
                Text(name).font(.headline)
            }
            .accessibilityLabel(tr("Enabled") + " " + name)
            let address = account["accountEmail"].text
            let fallback = [name, identity.name, identity.email].contains { $0.caseInsensitiveCompare(address) == .orderedSame } ? "" : address
            let details = [identity.name, identity.email, fallback].filter { !$0.isEmpty && $0.caseInsensitiveCompare(name) != .orderedSame }
            if !details.isEmpty {
                Text(details.joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary)
                    .textSelection(.enabled).privacySensitive()
            }
            AdaptiveRow {
                Tool(account["provider"].text)
                if !plan.isEmpty { Text(plan) }
                if !status.isEmpty { Text(status) }
                if !quota.isEmpty && status != quota { Text(quota) }
            }
            .font(.subheadline).foregroundStyle(.secondary)
            if limits != .null {
                QuotaRow(provider: limits, compact: true, showIdentity: false)
            }
            Divider()
            AdaptiveRow {
                Button(tr("Edit")) { editing = account; showForm = true }
                Button(tr("Refresh")) { Task { await mutate(account, "POST", suffix: "/refresh") } }
                Menu {
                    Button(tr("Clear credential"), role: .destructive) { removing = account; clearOnly = true }
                    Button(tr("Delete"), role: .destructive) { removing = account; clearOnly = false }
                } label: {
                    Label(tr("More actions"), systemImage: "ellipsis.circle")
                }
            }
            .buttonStyle(.bordered)
            .controlSize(.large)
        }
    }

    func load() async {
        guard let hub=app.hub else{return}
        do { doc = try await hub.call("accounts"); error = "" } catch { if !Task.isCancelled { self.error=error.localizedDescription } }
    }
    func mutate(_ account: Value, _ method: String, suffix: String = "", body: Value? = nil) async {
        guard let hub = app.hub, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let path = "accounts/" + (try Hub.segment(account["id"].text)) + suffix
            _ = try await hub.call(path, method, body)
            await load()
            await app.refresh()
        } catch { self.error = error.localizedDescription }
    }
}

struct AccountForm: View {
    let existing: Value?
    let supported: [String]
    @State var busy = false
    @State var callback = ""
    let done: () async -> Void
    @Environment(\.dismiss) var dismiss
    @Environment(Workspace.self) var app
    @State var provider=""
    @State var name=""
    @State var label=""
    @State var enabled=true
    @State var fields:[String:String]=[:]
    @State var oauth: Value = .null
    @State var error=""
    var providers: [String] {
        let available = supported.isEmpty ? ["claude","codex","opencode","cursor","qoder","antigravity"] : supported
        return Array(Set(available + [existing?["provider"].text ?? ""])).filter { !$0.isEmpty }.sorted()
    }
    var formFields:[String] {
        switch provider {
        case "claude","codex": ["accessToken","refreshToken"]
        case "opencode","commandcode": ["apiKey","cookie"]
        case "cursor","ollama": ["cookie"]
        case "qoder","qodercn": ["cookie","site"]
        case "antigravity": ["csrfToken","endpoint"]
        case "kimi": ["apiKey","webAccessToken"]
        case "grok","kiro": ["accessToken"]
        case "copilot": ["accessToken","enterpriseHost"]
        case "mimo": ["serviceToken","userId","cookie"]
        case "zai": ["apiKey","region"]
        case "zaiteam": ["apiKey","org","project"]
        case "volcengine": ["accessKeyId","secretAccessKey","apiKey","region"]
        case "thirdparty": ["adapter","baseUrl","apiKey"]
        default: ["apiKey"]
        }
    }
    @State private var initialized = false
    var body: some View {
        EditorForm(title: existing == nil ? tr("Add account") : tr("Edit"),
                   busy: busy, error: error,
                   canSave: !provider.isEmpty && (oauth == .null || !callback.isEmpty), save: save) {
            Section {
                Picker(tr("Provider"), selection: $provider) {
                    ForEach(providers, id: \.self) { Text(Tool.name($0)).tag($0) }
                }
                .disabled(existing != nil)
                .onChange(of: provider) { fields = [:]; oauth = .null; callback = ""; error = "" }
                TextField(tr("Name"), text: $name).accessibilityIdentifier("account.name")
                TextField(tr("Label"), text: $label)
                if existing != nil && oauth == .null { Toggle(tr("Enabled"), isOn: $enabled) }
            }
            if oauth == .null {
                Section {
                    ForEach(formFields, id: \.self) { key in
                        SecureField(tr(key), text: Binding(get: { fields[key] ?? "" }, set: { fields[key] = $0 }))
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                    }
                }
            }
            if ["codex","antigravity"].contains(provider) {
                Section {
                    Button(oauth == .null ? tr("Start OAuth") : tr("Restart OAuth")) { Task { await startOAuth() } }
                    if let url = URL(string: oauth["authUrl"].text), url.scheme == "https" {
                        Link(tr("Open authorization"), destination: url)
                        SecureField(tr("Callback URL"), text: $callback)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                        Button(tr("Cancel OAuth")) { oauth = .null; callback = "" }
                    }
                }
            }
        }
        .onAppear {
            guard !initialized else { return }
            initialized = true
            if let existing {
                provider = existing["provider"].text
                name = existing["name"].text
                label = existing["label"].text
                enabled = existing["enabled"].yes
            } else {
                provider = providers.first ?? ""
            }
        }
    }

    func startOAuth() async {
        guard let hub = app.hub, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let session = try await hub.call("accounts/oauth/start","POST",.map(["provider":.string(provider)]))
            guard !session["sessionId"].text.isEmpty,
                  URL(string:session["authUrl"].text)?.scheme == "https" else { throw Failure.invalid }
            fields = [:]
            callback = ""
            oauth = session
            error = ""
        } catch { self.error = error.localizedDescription }
    }

    func save() async {
        guard let hub = app.hub, !busy else { return }
        busy = true
        defer { busy = false }
        var body: [String:Value] = ["name":.string(name),"label":.string(label)]
        do {
            if oauth != .null {
                body["sessionId"] = oauth["sessionId"]
                body["redirectUrl"] = .string(callback.trimmingCharacters(in:.whitespacesAndNewlines))
                if let existing { body["accountId"] = existing["id"] }
                _ = try await hub.call("accounts/oauth/exchange","POST",.map(body))
            } else {
                let credentials = fields.filter { formFields.contains($0.key) && !$0.value.isEmpty }
                if !credentials.isEmpty { body["credential"] = .map(credentials.mapValues(Value.string)) }
                if let existing {
                    body["enabled"] = .flag(enabled)
                    _ = try await hub.call("accounts/" + Hub.segment(existing["id"].text),"PATCH",.map(body))
                } else {
                    body["provider"] = .string(provider)
                    _ = try await hub.call("accounts","POST",.map(body))
                }
            }
            await done()
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}

struct Subscriptions: View {
    @Environment(Workspace.self) var app
    @State var doc = Value.null
    @State var error=""
    @State var edit=false
    var body: some View {
        Surface(wide: true) {
            let rows = doc["subscriptions"].rows
            if doc == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            else if rows.isEmpty { EmptyState(symbol: "creditcard", message: "No subscriptions") }
            ReadingGrid {
                ForEach(rows,id:\.id) { s in
                    Card {
                        Text(s.first("planName","provider")).font(.headline)
                        let provider = Tool.name(s["provider"].text)
                        let currency = s["currency"].text
                        let providerCurrency = provider + " · " + currency
                        Text(verbatim: providerCurrency)
                        LabeledContent(tr(s["kind"].text == "topup" ? "Total top-ups" : "Monthly"),value:s.monthly.formatted(.currency(code:currency)))
                        Text(s.first("startDate","nextRenewalOverride","endDate")).font(.caption)
                    }
                }
            }
        }
        .navigationTitle(tr("subscriptions"))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button(tr("Edit ledger")) { edit = true }.disabled(doc == .null)
            }
        }
        .sheet(isPresented:$edit) {
            SubscriptionEditor(source: doc, done: { await load() })
        }
        .task(id:String(app.retry)) { await load() }
    }
    func load() async { guard let hub=app.hub else{return}; do{doc=try await hub.call("subscriptions");error=""}catch{self.error=error.localizedDescription} }
}
