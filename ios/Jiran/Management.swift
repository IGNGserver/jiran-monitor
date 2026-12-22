import SwiftUI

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

    func matchesSubscription(_ search: String) -> Bool {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        if query.isEmpty { return true }
        return [self["provider"].text, Tool.name(self["provider"].text), self["planName"].text,
                self["currency"].text, subscriptionAccount].contains { $0.localizedCaseInsensitiveContains(query) }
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

struct Accounts: View {
    private enum Feedback {
        case pending(refreshing: Bool)
        case failed(String)

        var isBusy: Bool {
            if case .pending = self { return true }
            return false
        }
    }

    @Environment(Workspace.self) var app
    @Binding var editor: AccountEditor
    @State var doc = Value.null
    @State var error = ""
    @State private var feedback: [String: Feedback] = [:]
    @State private var latestLoad = 0
    @State private var search = ""
    @State private var scope = AccountScope.all
    var body: some View {
        let accounts = doc["accounts"].rows
        let matches = accounts.filter { $0.matchesManagedAccount(search) }
        let rows = matches.filter(scope.includes)
        FilteredReport(showsScope: accounts.count > 1 || scope != .all) {
            ChoicePicker(title: tr("accounts"), selection: $scope, showsMenuTitle: false) {
                ForEach(AccountScope.allCases, id: \.self) { filter in
                    Text(tr(filter.rawValue) + " " + matches.filter(filter.includes).count.formatted()).tag(filter)
                }
            }
            .accessibilityIdentifier("accounts.scope")
        } content: {
            if doc == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            if doc != .null && error.isEmpty && rows.isEmpty {
                if accounts.isEmpty {
                    EmptyState(symbol: "person.2", message: "No accounts")
                } else {
                    EmptyAccountFilter(reason: search.isEmpty ? scope.emptyReason : .search) {
                        scope = .all
                        search = ""
                    }
                }
            }
            ReadingGrid(itemCount: rows.count) {
                ForEach(rows, id: \.id) { account in
                    accountCard(account)
                        .disabled(feedback[account.id]?.isBusy == true)
                }
            }
        }
        .navigationTitle(tr("accounts"))
        .readingSearch(text: $search, prompt: tr("Search quota"))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { edit(nil) } label: { Label(tr("Add account"), systemImage: "plus") }
                    .tint(.primary)
                    .disabled(doc == .null)
                    .accessibilityIdentifier("accounts.add")
            }
        }
        .task(id: [app.retry, editor.revision]) { await load(resetFailures: true) }
    }

    private func edit(_ account: Value?) {
        editor.draft = AccountDraft(existing: account, supported: doc["providers"].rows.map(\.text))
    }

    private func accountCard(_ account: Value) -> some View {
        let identity = ManagedAccountIdentity(account)
        return Card {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) {
                    Toggle(isOn: Binding(get: { account.accountEnabled }, set: { value in
                        Task { await mutate(account, "PATCH", body: .map(["enabled": .flag(value)])) }
                    })) {
                        Text(identity.title).font(.title3.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                    }
                    .accessibilityLabel(tr("Enabled") + " " + identity.summary)
                    if !identity.details.isEmpty {
                        ViewThatFits(in: .horizontal) {
                            Text(identity.details.joined(separator: " · ")).fixedSize()
                            VStack(alignment: .leading, spacing: 2) {
                                ForEach(identity.details, id: \.self) { Text($0) }
                            }
                        }
                        .font(.subheadline).foregroundStyle(.readingDetail)
                        .textSelection(.enabled).fixedSize(horizontal: false, vertical: true)
                    }
                }
                .privacySensitive()
                serviceLine(account, plan: identity.plan)
                reading(account)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            VStack(spacing: 8) {
                Divider()
                HStack {
                    ViewThatFits(in: .horizontal) {
                        actions(account, identity: identity).labelStyle(.titleAndIcon).fixedSize()
                        actions(account, identity: identity).labelStyle(.iconOnly)
                    }
                    Spacer(minLength: 8)
                    AccountMenu(summary: identity.summary, canClear: account["credentialConfigured"] != .flag(false)) { action in
                        Task { await mutate(account, "DELETE", suffix: action == .clear ? "/credential" : "") }
                    }
                }
                .font(.subheadline.weight(.medium))
                .buttonStyle(.borderless)
            }
        }
    }

    private func serviceLine(_ account: Value, plan: String) -> some View {
        let service = AdaptiveRow {
            Tool(account["provider"].text, size: 20).fontWeight(.medium)
            if !plan.isEmpty { Text(plan) }
        }
        let status = Group {
            switch feedback[account.id] {
            case .pending(let refreshing):
                HStack {
                    ProgressView().controlSize(.small)
                    Text(tr(refreshing ? "Quota refreshing" : "Loading"))
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("accounts.progress")
            case .failed(let message):
                VStack(alignment: .leading, spacing: 4) {
                    if account.managedStatus.quotaNeedsAttention {
                        QuotaStatusLabel(source: account.managedStatus)
                    }
                    Label(message, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(JiranPalette.warningText)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("accounts.actionError")
                }
            case nil:
                QuotaStatusLabel(source: account.managedStatus)
            }
        }
        .foregroundStyle(.readingDetail)
        return ViewThatFits(in: .horizontal) {
            HStack {
                service.fixedSize()
                Spacer(minLength: 12)
                status.fixedSize()
            }
            VStack(alignment: .leading, spacing: 6) { service; status }
        }
        .font(.subheadline)
    }

    @ViewBuilder private func reading(_ account: Value) -> some View {
        switch AccountReading(account) {
        case .quota(let limits):
            QuotaRow(provider: limits, compact: true, showIdentity: false)
        case .retry(let value):
            ReadingTimestamp(label: "Next retry", value: value).font(.footnote.monospacedDigit())
        case .lastSync(let value):
            ReadingTimestamp(label: "Last successful sync", value: value).font(.footnote.monospacedDigit())
        case .unreported:
            Text(tr("No quotas")).font(.subheadline).foregroundStyle(.readingDetail)
                .accessibilityIdentifier("accounts.noQuota")
        case .none:
            EmptyView()
        }
    }

    private func actions(_ account: Value, identity: ManagedAccountIdentity) -> some View {
        HStack(spacing: 24) {
            Button { edit(account) } label: {
                Label(tr("Edit"), systemImage: "pencil")
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .accessibilityIdentifier("accounts.edit")
            .accessibilityValue(identity.summary)
            Button { Task { await mutate(account, "POST", suffix: "/refresh") } } label: {
                Label(tr("Refresh"), systemImage: "arrow.clockwise")
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .disabled(!account.canRefreshAccount)
            .accessibilityIdentifier("accounts.refresh")
            .accessibilityValue(identity.summary)
        }
    }

    private func load(resetFailures: Bool = false) async {
        guard let hub = app.hub else { return }
        // Independent cards can complete out of order. Never replace a newer
        // account list or its error with the response to an earlier read.
        latestLoad += 1
        let request = latestLoad
        do {
            let result = try await hub.call("accounts")
            guard request == latestLoad, !Task.isCancelled else { return }
            doc = result
            error = ""
            if resetFailures { feedback = feedback.filter { $0.value.isBusy } }
        } catch {
            if request == latestLoad && !Task.isCancelled { self.error = error.localizedDescription }
        }
    }

    private func mutate(_ account: Value, _ method: String, suffix: String = "", body: Value? = nil) async {
        let id = account.id
        guard let hub = app.hub, feedback[id]?.isBusy != true else { return }
        let refreshing = suffix == "/refresh"
        feedback[id] = .pending(refreshing: refreshing)
        do {
            let path = "accounts/" + (try Hub.segment(account["id"].text)) + suffix
            _ = try await hub.call(path, method, body)
            await load()
            feedback[id] = nil
            await app.refresh()
        } catch {
            let failed = tr(refreshing ? "Account refresh failed" : "Account update failed")
            feedback[id] = Task.isCancelled ? nil : .failed(failed + " · " + error.localizedDescription)
        }
    }
}

// Attach the iPad popover to the menu that opened it, even in a multi-column grid.
private struct AccountMenu: View {
    enum Action: String {
        case clear = "Clear credential"
        case delete = "Delete"
    }

    let summary: String
    let canClear: Bool
    let confirm: (Action) -> Void
    @State private var pending: Action?

    var body: some View {
        Menu {
            Section {
                Button(role: .destructive) { pending = .clear } label: {
                    Label(tr("Clear credential"), systemImage: "key")
                }
                .disabled(!canClear)
                Button(role: .destructive) { pending = .delete } label: {
                    Label(tr("Delete account"), systemImage: "trash")
                }
            } header: {
                Text(summary).privacySensitive()
            }
        } label: {
            Label(tr("More actions"), systemImage: "ellipsis.circle")
                .labelStyle(.iconOnly).font(.title3)
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .tint(.primary)
        .accessibilityIdentifier("accounts.more")
        .accessibilityValue(summary)
        .confirmationDialog(tr(pending == .clear ? "Clear credential" : "Delete account"),
                            isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } }),
                            titleVisibility: .visible, presenting: pending) { action in
            Button(tr(action.rawValue), role: .destructive) { confirm(action) }
            Button(tr("Cancel"), role: .cancel) {}
        } message: { _ in
            Text(summary).privacySensitive()
        }
    }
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
        guard let hub = app.hub, !draft.busy, let body = draft.saveBody else { return }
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

struct Subscriptions: View {
    @Environment(Workspace.self) var app
    @State var doc = Value.null
    @State var error=""
    @State var edit=false
    @State private var search = ""
    var body: some View {
        let today = app.clock.day(app.now)
        Surface(wide: true) {
            let ledger = doc["subscriptions"].rows
            let rows = ledger.filter { $0.matchesSubscription(search) }
            if doc == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            else if ledger.isEmpty { EmptyState(symbol: "creditcard", message: "No subscriptions") }
            else if rows.isEmpty { EmptyState(symbol: "magnifyingglass", message: "No matches") }
            ReadingGrid(itemCount: rows.count) {
                ForEach(rows, id: \.id) { subscription in
                    SubscriptionCard(row: subscription, today: today)
                }
            }
        }
        .navigationTitle(tr("subscriptions"))
        .readingSearch(text: $search, prompt: tr("Search subscriptions"))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button(tr("Edit ledger")) { edit = true }.disabled(doc == .null)
                    .accessibilityIdentifier("subscriptions.edit")
            }
        }
        .sheet(isPresented:$edit) {
            SubscriptionEditor(source: doc, done: { await load() })
        }
        .task(id:String(app.retry)) { await load() }
    }
    func load() async { guard let hub=app.hub else{return}; do{doc=try await hub.call("subscriptions");error=""}catch{self.error=error.localizedDescription} }
}

private struct SubscriptionCard: View {
    let row: Value
    let today: String

    var body: some View {
        let provider = row["provider"].text
        let plan = row["planName"].text
        let currency = row["currency"].text
        let account = row.subscriptionAccount
        let prepaid = row["kind"].text == "topup"
        let schedule = SubscriptionSchedule(row, today: today)
        Card {
            VStack(alignment: .leading, spacing: 6) {
                AdaptiveRow {
                    Tool(provider, size: 24).font(.headline)
                    if !plan.isEmpty && plan != Tool.name(provider) {
                        Text(plan).font(.subheadline.weight(.medium)).foregroundStyle(.readingDetail)
                    }
                }
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
                if !account.isEmpty {
                    Text(account).font(.subheadline).foregroundStyle(.readingDetail)
                        .textSelection(.enabled).privacySensitive()
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                Text(tr(prepaid ? "Total top-ups" : "Monthly") + " · " + currency)
                    .font(.subheadline).foregroundStyle(.readingDetail)
                Text(row.monthly.formatted(.currency(code: currency)))
                    .font(.title2.bold().monospacedDigit()).fontDesign(.rounded)
            }
            .accessibilityElement(children: .combine)
            if schedule.start != nil || schedule.renewal != nil || schedule.end != nil || schedule.latestTopUp != nil {
                Divider()
                VStack(spacing: 8) {
                    if let day = schedule.start { dateRow("Started", day) }
                    if let day = schedule.renewal { dateRow("Next renewal", day) }
                    if let day = schedule.end { dateRow("Subscription end", day) }
                    if let day = schedule.latestTopUp { dateRow("Latest top-up", day) }
                }
                .font(.subheadline.monospacedDigit())
                .environment(\.calendar, LedgerDay.clock.calendar)
                .environment(\.timeZone, LedgerDay.clock.calendar.timeZone)
            }
        }
    }

    private func dateRow(_ title: String, _ day: Date) -> some View {
        LabeledContent(tr(title)) {
            Text(day, style: .date).foregroundStyle(.primary)
        }
    }
}
