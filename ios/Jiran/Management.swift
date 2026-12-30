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
    @State private var creation = AccountEditor()
    @State private var includeArchived = false

    var body: some View {
        VStack(spacing: 0) {
            Picker(tr("accounts"), selection: $health) {
                Text(tr("accounts")).tag(false)
                Text(tr("probe_health")).tag(true)
            }.pickerStyle(.segmented).padding(.horizontal)
            if health {
                if app.stats.quotas(at: app.now).contains(where: \.reported) { ReportedLimits() }
                else { Limits() }
            } else { list }
        }
        .sheet(item: $editor, onDismiss: { creation.draft = nil }) { target in
            if target.id.isEmpty {
                if let draft = creation.draft {
                    AccountForm(draft: draft) {
                        app.accounts.changed += 1
                        await app.refresh()
                    }
                } else {
                    ProgressView().task {
                        creation.draft = AccountDraft(existing: nil, supported: doc["providers"].rows.map(\.text))
                    }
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
            row.matchesManagedAccount(query) || [row.accountTitle, row.accountSource, row["provider"].text, row["accountEmail"].text, row["preferences"]["group"].text]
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
                    .accessibilityIdentifier("accounts.edit")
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
                    ReportedQuotaRow(reading: reading, compact: true)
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

// Use the same human-readable identity for the card, search and confirmation.
// A custom label can be shared by several logins on the same service.
@MainActor
struct ManagedAccountIdentity {
    let title: String
    let details: [String]
    let plan: String
    var summary: String { ([title] + details).joined(separator: " · ") }

    init(_ account: Value) {
        let limits = account["limits"]
        let identity = limits.quotaIdentity
        let tool = Tool.name(account["provider"].text)
        let handles = [account["id"], account["accountKey"], limits["accountId"], limits["accountKey"]]
        var seen = Set(handles.map { $0.text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() })
        func distinct(_ input: String) -> String? {
            let value = input.trimmingCharacters(in: .whitespacesAndNewlines)
            return !value.isEmpty && seen.insert(value.lowercased()).inserted ? value : nil
        }
        let names = [account["label"].text, account["name"].text].compactMap(distinct)
        let heading = names.first ?? (tool.isEmpty ? tr("Account") : tool)
        title = heading
        seen.insert(tool.lowercased())
        plan = distinct(account.planLabel(beside: heading)) ?? ""
        let reported = [identity.name, identity.alias, identity.email, account["accountEmail"].text]
        details = Array(names.dropFirst()) + reported.compactMap(distinct)
    }
}

enum AccountScope: String, CaseIterable {
    case all = "All", attention = "Needs attention", disabled = "Quota disabled"

    func includes(_ account: Value) -> Bool {
        switch self {
        case .all: true
        case .attention: account.managedStatus.quotaNeedsAttention
        case .disabled: !account.accountEnabled
        }
    }

    var emptyReason: EmptyAccountFilter.Reason {
        switch self {
        case .all: .search
        case .attention: .attention
        case .disabled: .disabled
        }
    }
}

// A successful account sync doesn't necessarily include a quota window.
// Disabled or unconfigured accounts may still carry an old cached meter.
enum AccountReading: Equatable {
    case quota(Value)
    case retry(String)
    case lastSync(String)
    case unreported
    case none

    init(_ account: Value) {
        let limits = account["limits"]
        if account.canRefreshAccount && limits.hasQuotaReadings {
            self = .quota(limits)
        } else if account.canRefreshAccount && account.managedStatus.quotaNeedsAttention && !account["nextRefreshAt"].text.isEmpty {
            self = .retry(account["nextRefreshAt"].text)
        } else if !account["lastSuccessAt"].text.isEmpty {
            self = .lastSync(account["lastSuccessAt"].text)
        } else {
            self = account.canRefreshAccount ? .unreported : .none
        }
    }
}

extension Value {
    var accountEnabled: Bool {
        // On older Hubs the status can be the only indication that an account is disabled.
        if self["enabled"] != .null { return self["enabled"].yes }
        let status = self["status"] == .null ? self["limits"]["status"] : self["status"]
        return status.text.lowercased() != "disabled"
    }

    var canRefreshAccount: Bool {
        accountEnabled && self["credentialConfigured"] != .flag(false)
    }

    var managedStatus: Value {
        // The switch is authoritative even while the last quota snapshot is cached.
        if !accountEnabled { return .map(["status": .string("disabled")]) }
        if !canRefreshAccount { return .map(["status": .string("notConfigured")]) }
        let limits = self["limits"]
        if self["status"].text.isEmpty || (!quotaNeedsAttention && limits.quotaNeedsAttention) {
            return limits
        }
        return self
    }
}

@MainActor
extension Value {
    func planLabel(beside name: String) -> String {
        let plan = self["limits"].quotaIdentity.plan
        let title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        // Provider-generated titles can already contain the plan, e.g. “Codex (Plus)”.
        let suffix = "(\(plan))"
        let options: String.CompareOptions = [.caseInsensitive, .widthInsensitive, .anchored, .backwards]
        if title.caseInsensitiveCompare(plan) == .orderedSame || title.range(of: suffix, options: options) != nil {
            return ""
        }
        return plan
    }

    func matchesManagedAccount(_ search: String) -> Bool {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        if query.isEmpty { return true }
        let identity = ManagedAccountIdentity(self)
        let fields = [identity.title, identity.plan, self["provider"].text, Tool.name(self["provider"].text)] + identity.details
        return fields.contains { $0.localizedCaseInsensitiveContains(query) }
    }

}

// Present the editor above the adaptive tabs. Reparenting the sidebar can
// otherwise remove a SecureField that the user is still editing.
@MainActor
struct AccountEditor {
    var draft: AccountDraft? {
        willSet {
            if draft !== newValue { draft?.clearCredentialInput() }
        }
    }
    var revision = 0
}

@MainActor @Observable
final class AccountDraft: Identifiable {
    let id = UUID()
    let accountID: Value?
    let email: String
    let missingCredentials: Bool
    let providers: [String]
    private let original: (name: String, label: String, enabled: Bool)
    var provider: String {
        didSet {
            guard provider != oldValue else { return }
            clearCredentialInput()
            oauth = .null
            error = ""
        }
    }
    var name: String
    var label: String
    var enabled: Bool
    var fields: [String: String] = [:]
    var oauth: Value = .null
    var callback = ""
    var busy = false
    var error = ""

    init(existing: Value?, supported: [String]) {
        let available = supported.isEmpty ? ["claude", "codex", "opencode", "cursor", "qoder", "antigravity"] : supported
        let current = existing?["provider"].text
        let choices = Array(Set(available + [current ?? ""])).filter { !$0.isEmpty }.sorted()
        providers = choices
        accountID = existing?["id"]
        let address = existing?["accountEmail"].text ?? ""
        email = address.isEmpty ? existing?["limits"]["accountEmail"].text ?? "" : address
        missingCredentials = existing?["credentialConfigured"] == .flag(false)
        provider = current ?? choices.first ?? ""
        let initial = (name: existing?["name"].text.trimmingCharacters(in: .whitespacesAndNewlines) ?? "",
                       label: existing?["label"].text.trimmingCharacters(in: .whitespacesAndNewlines) ?? "",
                       enabled: existing?.accountEnabled ?? true)
        original = initial
        name = initial.name
        label = initial.label
        enabled = initial.enabled
    }

    var supportsOAuth: Bool { provider == "codex" || provider == "antigravity" }

    func clearCredentialInput() {
        fields.removeAll()
        callback = ""
    }

    var formFields: [String] {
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

    // Only submit values entered for the current provider. Omitted fields
    // preserve the Hub's existing credentials on a metadata-only edit.
    var enteredCredentials: [String: String] {
        let keys = formFields
        return fields.filter { keys.contains($0.key) && !$0.value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }

    var canSave: Bool { saveBody != nil }

    var saveBody: [String: Value]? {
        guard !provider.isEmpty else { return nil }
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let label = label.trimmingCharacters(in: .whitespacesAndNewlines)
        var body: [String: Value] = [:]
        if oauth != .null {
            let redirect = callback.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !redirect.isEmpty else { return nil }
            body = ["sessionId": oauth["sessionId"], "redirectUrl": .string(redirect),
                    "name": .string(name), "label": .string(label)]
            if let accountID { body["accountId"] = accountID }
            return body
        }
        let credentials = enteredCredentials
        if !credentials.isEmpty { body["credential"] = .map(credentials.mapValues(Value.string)) }
        if accountID == nil {
            guard !credentials.isEmpty else { return nil }
            body["provider"] = .string(provider)
            body["name"] = .string(name)
            body["label"] = .string(label)
        } else {
            // A second client may have edited other fields while the sheet was open.
            if name != original.name { body["name"] = .string(name) }
            if label != original.label { body["label"] = .string(label) }
            if enabled != original.enabled { body["enabled"] = .flag(enabled) }
        }
        return body.isEmpty ? nil : body
    }
}

struct AccountForm: View {
    @Bindable var draft: AccountDraft
    @Environment(\.scenePhase) private var phase
    let done: () async -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(Workspace.self) private var app
    @Environment(\.dynamicTypeSize) private var type
    @FocusState private var focus: String?

    private var fieldAlignment: TextAlignment { type.isAccessibilitySize ? .leading : .trailing }

    private var credentialHelp: String {
        if draft.accountID == nil {
            return tr(draft.supportsOAuth ? "Enter credentials or authorize" : "Enter account credentials")
        }
        return tr(draft.missingCredentials ? "No saved credentials" : "Keep credentials")
    }

    var body: some View {
        EditorForm(title: draft.accountID == nil ? tr("Add account") : tr("Edit account"),
                   busy: draft.busy, error: draft.error, canSave: draft.canSave, save: save) {
            Section {
                if draft.accountID == nil {
                    Picker(tr("Provider"), selection: $draft.provider) {
                        ForEach(draft.providers, id: \.self) { Text(Tool.name($0)).tag($0) }
                    }
                } else {
                    LabeledContent(tr("Provider")) { Tool(draft.provider, size: 20).foregroundStyle(.primary) }
                    if !draft.email.isEmpty {
                        LabeledContent(tr("Account email")) {
                            Text(draft.email).textSelection(.enabled).privacySensitive()
                        }
                    }
                }
                LabeledContent(tr("Name")) {
                    TextField(tr("Name"), text: $draft.name, prompt: Text(tr("Optional")))
                        .multilineTextAlignment(fieldAlignment)
                        .focused($focus, equals: "name")
                        .submitLabel(.next)
                        .onSubmit { focus = "label" }
                        .privacySensitive()
                        .accessibilityIdentifier("account.name")
                }
                LabeledContent(tr("Label")) {
                    let next = draft.accountID == nil && draft.oauth == .null ? draft.formFields.first : nil
                    TextField(tr("Label"), text: $draft.label, prompt: Text(tr("Optional")))
                        .multilineTextAlignment(fieldAlignment)
                        .focused($focus, equals: "label")
                        .submitLabel(next == nil ? .done : .next)
                        .onSubmit { focus = next }
                        .privacySensitive()
                        .accessibilityIdentifier("account.label")
                }
                if draft.accountID != nil && draft.oauth == .null {
                    Toggle(tr("Enabled"), isOn: $draft.enabled)
                }
            }
            if draft.oauth == .null {
                Section {
                    let fields = draft.formFields
                    ForEach(Array(fields.enumerated()), id: \.element) { index, key in
                        let next = fields.dropFirst(index + 1).first
                        LabeledContent(tr(key)) {
                            SecureField(tr(key), text: Binding(
                                get: { draft.fields[key] ?? "" },
                                set: { draft.fields[key] = $0 }
                            ), prompt: Text(tr(draft.accountID == nil || draft.missingCredentials ? "Enter value" : "Unchanged")))
                            .keyboardType(["endpoint", "baseUrl", "enterpriseHost"].contains(key) ? .URL : .default)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .multilineTextAlignment(fieldAlignment)
                            .focused($focus, equals: key)
                            .submitLabel(next == nil ? .done : .next)
                            .onSubmit { focus = next }
                            .privacySensitive()
                            .accessibilityIdentifier("account.credential." + key)
                        }
                    }
                } header: {
                    Text(tr("Account credentials"))
                } footer: {
                    Text(credentialHelp)
                }
            }
            if draft.supportsOAuth {
                Section {
                    Button(draft.oauth == .null ? tr("Start OAuth") : tr("Restart OAuth")) { Task { await startOAuth() } }
                    if let url = URL(string: draft.oauth["authUrl"].text), url.scheme == "https" {
                        Link(tr("Open authorization"), destination: url)
                        LabeledContent(tr("Callback URL")) {
                            SecureField(tr("Callback URL"), text: $draft.callback, prompt: Text(tr("Enter value")))
                                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                                .multilineTextAlignment(fieldAlignment).privacySensitive()
                        }
                        Button(tr("Cancel OAuth")) { draft.oauth = .null; draft.callback = "" }
                    }
                }
            }
        }
        .onChange(of: phase) { _, next in
            if next == .background { draft.clearCredentialInput() }
        }
    }

    private func startOAuth() async {
        guard let hub = app.hub, !draft.busy else { return }
        draft.busy = true
        defer { draft.busy = false }
        do {
            let session = try await hub.call("accounts/oauth/start", "POST", .map(["provider": .string(draft.provider)]))
            guard !session["sessionId"].text.isEmpty,
                  URL(string: session["authUrl"].text)?.scheme == "https" else { throw Failure.invalid }
            draft.clearCredentialInput()
            draft.oauth = session
            draft.error = ""
        } catch { draft.error = error.localizedDescription }
    }

    private func save() async {
        guard let hub = app.hub, !draft.busy, var body = draft.saveBody else { return }
        if draft.accountID == nil { body["quotaProbeEnabled"] = .flag(false) }
        draft.busy = true
        defer { draft.busy = false }
        do {
            if draft.oauth != .null {
                _ = try await hub.call("accounts/oauth/exchange", "POST", .map(body))
            } else if let accountID = draft.accountID {
                _ = try await hub.call("accounts/" + Hub.segment(accountID.text), "PATCH", .map(body))
            } else {
                _ = try await hub.call("accounts", "POST", .map(body))
            }
            await done()
            dismiss()
        } catch { draft.error = error.localizedDescription }
    }
}
