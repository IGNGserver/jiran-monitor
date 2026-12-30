import SwiftUI

extension Value {
    var isReportedAccount: Bool { self["origin"].text == "reported" }

    var accountTitle: String {
        let title = first("displayName", "label", "name", "accountEmail", "accountLabel")
        return title.isEmpty ? DisplayFormat.providerName(self["provider"].text) : title
    }

    var accountSource: String {
        if isReportedAccount { return self["sourceName"].text.isEmpty ? tr("account.reported") : self["sourceName"].text }
        return ProbeDraft.subscriptions.contains(self["provider"].text) ? tr("account.subscription") : "API"
    }

    func allowsAccountAction(_ key: String, legacy: Bool = false) -> Bool {
        guard !isReportedAccount else { return false }
        return self["capabilities"] == .null ? legacy : self["capabilities"][key].yes
    }

    var accountAlertLabels: [String] {
        self["alerts"].rows.compactMap {
            switch $0.text {
            case "stale": tr("limit.status.stale")
            case "low_quota": tr("account.lowQuota")
            case "mismatch": tr("probe_unexpected")
            case "degraded": tr("account.degraded")
            default: nil
            }
        }
    }
}

struct Accounts: View {
    @Environment(Workspace.self) var app
    @Binding var health: Bool
    @Binding var editor: AccountEditorID?
    @State private var doc = Value.null
    @State private var error = ""
    @State private var clearOnly = false
    @State private var removing: Value?
    @State private var busy = false
    @State private var search = ""
    @State private var revision = 0
    @State private var includeArchived = false

    var body: some View {
        VStack(spacing: 0) {
            Picker(tr("accounts"), selection: $health) {
                Text(tr("accounts")).tag(false)
                Text(tr("probe_health")).tag(true)
            }.pickerStyle(.segmented).padding(.horizontal)
            if health { Limits() } else { list }
        }
        .sheet(item: $editor) { target in
            if target.id.isEmpty {
                AccountForm(supported: doc["providers"].rows.map(\.text)) {
                    app.accounts.changed += 1
                    await app.refresh()
                }
            } else {
                AccountConfiguration(id: target.id)
            }
        }
    }

    private var filteredAccounts: [Value] {
        let rows = doc["accounts"].rows
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        if query.isEmpty { return rows }
        return rows.filter { row in
            [row.accountTitle, row.accountSource, row["provider"].text, row["accountEmail"].text, row["preferences"]["group"].text]
                .contains { $0.localizedCaseInsensitiveContains(query) }
        }
    }

    private var list: some View {
        Surface {
            let rows = doc["accounts"].rows
            if app.accounts.directory {
                Toggle(tr("account.includeArchived"), isOn: $includeArchived).font(.subheadline)
            }
            if !rows.isEmpty {
                HStack {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField(tr("account.search"), text: $search)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    if !search.isEmpty {
                        Button { search = "" } label: { Label(tr("Cancel"), systemImage: "xmark.circle.fill").labelStyle(.iconOnly) }
                    }
                }
                .padding(10).background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
                Text(String(format: tr("account.counts"), Int64(rows.count), Int64(rows.filter(\.isReportedAccount).count)))
                    .font(.subheadline).foregroundStyle(.secondary)
            }
            if doc == .null || !error.isEmpty { LoadError(message: error) { app.retry += 1 } }
            else if filteredAccounts.isEmpty { EmptyState(symbol: "person.2", message: "No accounts") }
            ForEach(filteredAccounts, id: \.id) { account in
                accountCard(account)
            }
            AccountProfilesLink()
        }
        .disabled(busy)
        .navigationTitle(tr("accounts"))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { Task { await load() } } label: { Label(tr("Refresh"), systemImage: "arrow.clockwise") }
                if app.accounts.managedAvailable {
                    Button { editor = AccountEditorID(id: "") } label: { Label(tr("Add account"), systemImage: "plus") }
                        .disabled(busy)
                }
            }
        }
        .confirmationDialog(clearOnly ? tr("Clear credential") : tr("Delete"),
            isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
            titleVisibility: .visible, presenting: removing) { account in
                Button(account.accountTitle, role: .destructive) {
                    Task { await mutate(account, "DELETE", suffix: clearOnly ? "/credential" : "") }
                }
        }
        .task(id: app.accounts.accountPath + "-\(app.retry)-\(app.accounts.changed)-\(includeArchived)") { await load() }
    }

    private func accountCard(_ account: Value) -> some View {
        Card {
            AdaptiveRow {
                VStack(alignment: .leading, spacing: 3) {
                    Text(account.accountTitle).font(.headline).accessibilityAddTraits(.isHeader)
                    Text([Tool.name(account["provider"].text), account.accountSource, account["preferences"]["group"].text]
                        .filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                Button(tr("probe_configure")) { editor = AccountEditorID(id: account.id) }
                    .buttonStyle(.bordered).controlSize(.small)
                    .accessibilityLabel(tr("probe_configure") + " " + account.accountTitle)
            }
            if !account.accountAlertLabels.isEmpty {
                Label(account.accountAlertLabels.joined(separator: " · "), systemImage: "exclamationmark.triangle")
                    .font(.subheadline).foregroundStyle(.orange)
            }
            if account.isReportedAccount {
                if account["archived"].yes { Text(tr("account.expired")).foregroundStyle(.secondary) }
                else if !account["enabled"].yes { Text(tr("account.status.disabled")).foregroundStyle(.secondary) }
                ReportedChecks(checks: account["modelChecks"].rows, compact: true)
            } else if app.accounts.supported && account.allowsAccountAction("runFingerprint", legacy: true) {
                ProbeSummary(account: account)
                AccountWarnings(id: account.id)
            } else {
                Text(DisplayFormat.accountStatusLabel(account["status"].text))
            }
            if account["limits"] != .null {
                let reading = QuotaReading(account["limits"], now: app.now)
                if (reading.expiresAt ?? .distantFuture) > app.now {
                    Divider()
                    QuotaRow(reading: reading, compact: true)
                }
            }
            if !account.isReportedAccount {
                HStack {
                    Button(tr("probe_refresh")) { Task { await mutate(account, "POST", suffix: "/refresh") } }
                        .disabled(!account["enabled"].yes)
                    Spacer()
                    Menu {
                        if account.allowsAccountAction("editCredential", legacy: true) {
                            Button(tr("Clear credential"), role: .destructive) { removing = account; clearOnly = true }
                        }
                        Button(tr("Delete"), role: .destructive) { removing = account; clearOnly = false }
                    } label: { Label(tr("More actions"), systemImage: "ellipsis.circle").labelStyle(.iconOnly) }
                }
                .buttonStyle(.bordered).controlSize(.small)
            }
        }
    }

    private func load() async {
        guard let hub = app.hub else { return }
        revision += 1
        let request = revision, feed = app.accounts
        do {
            let result = try await hub.call(feed.accountPath, query: feed.directory && includeArchived ? ["includeArchived": "1"] : [:])
            guard request == revision, feed === app.accounts, !Task.isCancelled else { return }
            doc = result
            error = ""
        } catch { if request == revision && !Task.isCancelled { self.error = error.localizedDescription } }
    }

    private func mutate(_ account: Value, _ method: String, suffix: String) async {
        guard let hub = app.hub, !busy, !account.isReportedAccount else { return }
        busy = true
        defer { busy = false }
        do {
            let path = "accounts/" + (try Hub.accountSegment(account.id)) + suffix
            _ = try await hub.call(path, method)
            await load()
            await app.refresh()
        } catch { self.error = error.localizedDescription }
    }
}

// These input bindings live only in the open form. The Hub never sends stored secret values.
struct AccountCredentialFields: View {
    @Environment(Workspace.self) private var app
    let provider: String
    let existing: Value
    @Binding var fields: [String: String]
    @Binding var oauth: Value
    @Binding var callback: String
    @Binding var busy: Bool
    @Binding var error: String

    private var formFields: [String] {
        switch provider {
        case "claude","codex","gemini": ["accessToken","refreshToken"]
        case "opencode","commandcode": ["apiKey","cookie"]
        case "cursor","ollama": ["cookie"]
        case "qoder","qodercn": ["cookie","site"]
        case "antigravity": ["accessToken","refreshToken"]
        case "kimi": ["apiKey","webAccessToken"]
        case "grok","kiro": ["accessToken"]
        case "copilot": ["accessToken","enterpriseHost"]
        case "mimo": ["serviceToken","userId","cookie"]
        case "zai": ["apiKey","region"]
        case "zaiteam": ["apiKey","organizationId","projectId"]
        case "volcengine": ["accessKeyId","secretAccessKey","apiKey","region"]
        case "thirdparty": ["adapter","baseUrl","apiKey"]
        default: ["apiKey"]
        }
    }

    var body: some View {
        Section(tr("Credentials")) {
            if existing["credentialConfigured"] != .null {
                Text(existing["credentialConfigured"].yes ? tr("account.keepCredentials") : tr("account.missingCredentials"))
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if ["codex", "antigravity"].contains(provider) {
                Button(oauth == .null ? tr("Start OAuth") : tr("Restart OAuth")) { Task { await startOAuth() } }
                if let url = URL(string: oauth["authUrl"].text), url.scheme == "https" {
                    Link(tr("Open authorization"), destination: url)
                    SecureField(tr("Callback URL"), text: $callback)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().privacySensitive()
                    Button(tr("Cancel OAuth")) { oauth = .null; callback = "" }
                }
            }
            if oauth == .null {
                ForEach(formFields, id: \.self) { key in
                    let input = Binding(get: { fields[key] ?? "" }, set: { fields[key] = $0 })
                    if ["baseUrl", "adapter", "region", "site", "enterpriseHost"].contains(key) {
                        let current = existing["credentialMetadata"][key].text
                        TextField(tr(key), text: input, prompt: Text(current.isEmpty ? tr(key) : current))
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                    } else {
                        SecureField(tr(key), text: input)
                            .textInputAutocapitalization(.never).autocorrectionDisabled().privacySensitive()
                    }
                }
            }
        }
    }

    private func startOAuth() async {
        guard let hub = app.hub, !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let session = try await hub.call("accounts/oauth/start", "POST", .map(["provider": .string(provider)]))
            guard !session["sessionId"].text.isEmpty,
                  URL(string: session["authUrl"].text)?.scheme == "https" else { throw Failure.invalid }
            fields = [:]
            callback = ""
            oauth = session
            error = ""
        } catch { self.error = error.localizedDescription }
    }
}

struct AccountForm: View {
    let supported: [String]
    let done: () async -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @Environment(Workspace.self) private var app
    @State private var busy = false
    @State private var callback = ""
    @State private var provider = ""
    @State private var label = ""
    @State private var fields: [String: String] = [:]
    @State private var oauth = Value.null
    @State private var error = ""

    private var providers: [String] {
        supported.isEmpty ? ["claude", "codex", "opencode", "cursor", "qoder", "antigravity", "thirdparty"] : supported.sorted()
    }

    var body: some View {
        EditorForm(title: tr("Add account"), busy: busy, error: error,
                   canSave: !provider.isEmpty && (oauth == .null ? fields.values.contains { !$0.isEmpty } : !callback.isEmpty),
                   save: save) {
            Section {
                Picker(tr("Provider"), selection: $provider) {
                    ForEach(providers, id: \.self) { Text(Tool.name($0)).tag($0) }
                }
                .onChange(of: provider) { fields = [:]; oauth = .null; callback = ""; error = "" }
                TextField(tr("account.displayName"), text: $label)
            }
            if app.accounts.supported { Text(tr("probe_create_hint")) }
            AccountCredentialFields(provider: provider, existing: .null, fields: $fields, oauth: $oauth,
                                    callback: $callback, busy: $busy, error: $error)
        }
        .onDisappear { fields = [:]; callback = ""; oauth = .null }
        .onChange(of: phase) { _, phase in
            if phase == .background { fields = [:]; callback = "" }
        }
        .onAppear { if provider.isEmpty { provider = providers.first ?? "" } }
    }

    private func save() async {
        guard let hub = app.hub, !busy else { return }
        busy = true
        defer { busy = false }
        var body: [String: Value] = ["label": .string(label), "quotaProbeEnabled": .flag(false)]
        do {
            if oauth != .null {
                body["sessionId"] = oauth["sessionId"]
                body["redirectUrl"] = .string(callback.trimmingCharacters(in: .whitespacesAndNewlines))
                _ = try await hub.call("accounts/oauth/exchange", "POST", .map(body))
            } else {
                let credentials = fields.filter { !$0.value.isEmpty }
                body["credential"] = .map(credentials.mapValues(Value.string))
                body["provider"] = .string(provider)
                _ = try await hub.call("accounts", "POST", .map(body))
            }
            fields = [:]; callback = ""; oauth = .null
            await done()
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}
