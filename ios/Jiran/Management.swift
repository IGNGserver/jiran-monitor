import SwiftUI

struct Accounts: View {
    @Environment(Workspace.self) var app
    @Binding var health: Bool
    @State var doc = Value.null
    @State var error = ""
    @State var clearOnly = false
    @State var removing: Value?
    @State var busy = false
    @State var showForm = false
    var body: some View {
        VStack(spacing: 0) {
            Picker(tr("accounts"), selection: $health) {
                Text(tr("accounts")).tag(false)
                Text(tr("probe_health")).tag(true)
            }.pickerStyle(.segmented).padding(.horizontal)
            if health { Limits() } else { list }
        }
    }

    private var list: some View {
        Surface {
            AccountProfilesLink()
            let rows = doc["accounts"].rows
            if !rows.isEmpty {
                Card {
                    LabeledContent(tr("accounts"), value: String(rows.count))
                    if app.accounts.supported {
                        LabeledContent(tr("probe_quota"), value: String(rows.filter { $0["quotaProbeEnabled"].yes }.count))
                        LabeledContent(tr("probe_fingerprint"), value: String(rows.filter { $0["fingerprintProbeEnabled"].yes }.count))
                        LabeledContent(tr("probe_alerts"), value: String(app.accounts.alerts.count))
                    }
                }
            }
            if doc == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            else if doc["accounts"].rows.isEmpty { EmptyState(symbol: "person.2", message: "No accounts") }
            ForEach(doc["accounts"].rows,id:\.id) { account in
                Card {
                    HStack(alignment: .center, spacing: 8) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(account.first("label","name","provider")).font(.subheadline.weight(.semibold)).lineLimit(1)
                            Text(Tool.name(account["provider"].text) + " · " + DisplayFormat.accountStatusLabel(account["status"].text))
                                .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
                        Spacer(minLength: 4)
                        Button {
                            Task { await mutate(account, "POST", suffix: "/refresh") }
                        } label: {
                            Label(tr("Refresh"), systemImage: "arrow.clockwise").labelStyle(.iconOnly)
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        Toggle(tr("Enabled") + " " + account.first("label","name","provider"),isOn:Binding(get:{ account["enabled"].yes },set:{ value in Task { await mutate(account, "PATCH", body: .map(["enabled":.flag(value)])) }})).labelsHidden()
                    }
                    if app.accounts.supported {
                        ProbeSummary(account: account)
                        AccountWarnings(id: account.id)
                    }
                    let limits = account["limits"]
                    if limits != .null {
                        Divider()
                        QuotaRow(reading: QuotaReading(limits), compact: true)
                    }
                    HStack(spacing: 8) {
                        NavigationLink(tr("probe_configure"), value: Route.account(account.id))
                        Menu {
                            Button(tr("Clear credential"), role:.destructive) { removing = account; clearOnly = true }
                            Button(tr("Delete"),role:.destructive) { removing = account; clearOnly = false }
                        } label: { Label(tr("More actions"),systemImage:"ellipsis.circle") }
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
            }
        }
        .disabled(busy)
        .navigationTitle(tr("accounts"))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { Task { await load() } } label: { Label(tr("Refresh"), systemImage: "arrow.clockwise") }
                Button { showForm = true } label: { Label(tr("Add account"), systemImage: "plus") }
                    .disabled(busy)
            }
        }
        .confirmationDialog(clearOnly ? tr("Clear credential") : tr("Delete"),
            isPresented:Binding(get:{ removing != nil },set:{ if !$0 { removing = nil } }),
            titleVisibility:.visible, presenting:removing) { account in
                Button(account.first("label","name","id"),role:.destructive) {
                    Task { await mutate(account, "DELETE", suffix: clearOnly ? "/credential" : "") }
                }
        }
        .sheet(isPresented:$showForm) { AccountForm(existing:nil, supported:doc["providers"].rows.map(\.text)) { await load(); await app.refresh() } }
        .task(id: String(app.retry) + "-" + String(app.accounts.changed)) { await load() }
    }
    func load() async {
        guard let hub=app.hub else{return}
        do {
            let result = try await hub.call("accounts")
            guard !Task.isCancelled else { return }
            doc = result
            error = ""
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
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
    @Environment(\.scenePhase) private var phase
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
        let available = supported.isEmpty ? ["claude","codex","opencode","cursor","qoder","antigravity","thirdparty"] : supported
        return Array(Set(available + [existing?["provider"].text ?? ""])).filter { !$0.isEmpty }.sorted()
    }
    var formFields:[String] {
        switch provider {
        case "claude","codex","gemini": ["accessToken","refreshToken"]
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
                TextField(tr("Name"), text: $name)
                TextField(tr("Label"), text: $label)
                if existing != nil && oauth == .null { Toggle(tr("Enabled"), isOn: $enabled) }
            }
            if existing == nil && app.accounts.supported { Text(tr("probe_create_hint")) }
            if oauth == .null {
                Section {
                    ForEach(formFields, id: \.self) { key in
                        SecureField(tr(key), text: Binding(get: { fields[key] ?? "" }, set: { fields[key] = $0 }))
                            .textInputAutocapitalization(.never).autocorrectionDisabled().privacySensitive()
                    }
                }
            }
            if ["codex","antigravity"].contains(provider) {
                Section {
                    Button(oauth == .null ? tr("Start OAuth") : tr("Restart OAuth")) { Task { await startOAuth() } }
                    if let url = URL(string: oauth["authUrl"].text), url.scheme == "https" {
                        Link(tr("Open authorization"), destination: url)
                        SecureField(tr("Callback URL"), text: $callback)
                            .textInputAutocapitalization(.never).autocorrectionDisabled().privacySensitive()
                        Button(tr("Cancel OAuth")) { oauth = .null; callback = "" }
                    }
                }
            }
        }
        .onDisappear { fields = [:]; callback = ""; oauth = .null }
        .onChange(of: phase) { _, phase in
            if phase == .background { fields = [:]; callback = "" }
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
        // Both creation paths default to an immediate Hub probe unless opted out.
        if existing == nil { body["quotaProbeEnabled"] = .flag(false) }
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
