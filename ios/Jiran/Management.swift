import SwiftUI

@MainActor
extension Value {
    func matchesManagedAccount(_ search: String) -> Bool {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        if query.isEmpty { return true }
        let identity = self["limits"].quotaIdentity
        let fields = [first("label", "name", "provider"), self["accountEmail"].text, self["provider"].text,
                      Tool.name(self["provider"].text), identity.name, identity.email, identity.plan]
        return fields.contains { $0.localizedCaseInsensitiveContains(query) }
    }

    func matchesSubscription(_ search: String) -> Bool {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        if query.isEmpty { return true }
        return [self["provider"].text, Tool.name(self["provider"].text), self["planName"].text,
                self["currency"].text, subscriptionAccount].contains { $0.localizedCaseInsensitiveContains(query) }
    }
}

struct Accounts: View {
    @Environment(Workspace.self) var app
    @State var doc = Value.null
    @State var error = ""
    @State var clearOnly = false
    @State var removing: Value?
    @State var busy = false
    @State private var editing: AccountDraft?
    @State private var search = ""
    var body: some View {
        Surface(wide: true) {
            let accounts = doc["accounts"].rows
            let rows = accounts.filter { $0.matchesManagedAccount(search) }
            if doc == .null || !error.isEmpty { LoadError(message:error) { app.retry += 1 } }
            else if accounts.isEmpty { EmptyState(symbol: "person.2", message: "No accounts") }
            else if rows.isEmpty { EmptyState(symbol: "magnifyingglass", message: "No matches") }
            ReadingGrid(itemCount: rows.count) {
                ForEach(rows, id: \.id) { account in
                    accountCard(account)
                }
            }
        }
        .disabled(busy)
        .navigationTitle(tr("accounts"))
        .readingSearch(text: $search, prompt: tr("Search quota"))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { edit(nil) } label: { Label(tr("Add account"), systemImage: "plus") }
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
        .sheet(item: $editing) { draft in
            AccountForm(draft: draft) { await load(); await app.refresh() }
        }
        .task(id:String(app.retry)) { await load() }
    }

    private func edit(_ account: Value?) {
        editing = AccountDraft(existing: account, supported: doc["providers"].rows.map(\.text))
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
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(name).font(.headline).privacySensitive()
                    if !plan.isEmpty { Text(plan).font(.subheadline).foregroundStyle(.readingDetail) }
                }
            }
            .accessibilityLabel(tr("Enabled") + " " + name)
            let address = account["accountEmail"].text
            let fallback = [name, identity.name, identity.email].contains { $0.caseInsensitiveCompare(address) == .orderedSame } ? "" : address
            let details = [identity.name, identity.email, fallback].filter { !$0.isEmpty && $0.caseInsensitiveCompare(name) != .orderedSame }
            if !details.isEmpty {
                Text(details.joined(separator: " · ")).font(.subheadline).foregroundStyle(.readingDetail)
                    .textSelection(.enabled).privacySensitive()
            }
            AdaptiveRow {
                Tool(account["provider"].text, size: 20).fontWeight(.medium)
                if !status.isEmpty { Text(status) }
                if !quota.isEmpty && status != quota { Text(quota) }
            }
            .font(.subheadline).foregroundStyle(.readingDetail)
            if limits != .null {
                QuotaRow(provider: limits, compact: true, showIdentity: false)
            }
            Divider()
            AdaptiveRow {
                Button { edit(account) } label: {
                    Label(tr("Edit"), systemImage: "pencil").labelStyle(.titleAndIcon)
                }
                Button { Task { await mutate(account, "POST", suffix: "/refresh") } } label: {
                    Label(tr("Refresh"), systemImage: "arrow.clockwise").labelStyle(.titleAndIcon)
                }
                Menu {
                    Button(tr("Clear credential"), role: .destructive) { removing = account; clearOnly = true }
                    Button(tr("Delete"), role: .destructive) { removing = account; clearOnly = false }
                } label: {
                    Label(tr("More actions"), systemImage: "ellipsis").labelStyle(.iconOnly)
                }
            }
            .controlSize(.large)
            .filterActions()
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

// The system can rebuild a sheet when the iPad sidebar changes presentation.
// Keep one in-memory draft in the presenting page until this editor is dismissed.
@MainActor @Observable
final class AccountDraft: Identifiable {
    let id = UUID()
    let accountID: Value?
    let providers: [String]
    var provider: String {
        didSet {
            guard provider != oldValue else { return }
            fields = [:]
            oauth = .null
            callback = ""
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
        provider = current ?? choices.first ?? ""
        name = existing?["name"].text ?? ""
        label = existing?["label"].text ?? ""
        enabled = existing?["enabled"].yes ?? true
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
}

private struct AccountForm: View {
    @Bindable var draft: AccountDraft
    let done: () async -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(Workspace.self) private var app

    var body: some View {
        EditorForm(title: draft.accountID == nil ? tr("Add account") : tr("Edit"),
                   busy: draft.busy, error: draft.error,
                   canSave: !draft.provider.isEmpty && (draft.oauth == .null || !draft.callback.isEmpty), save: save) {
            Section {
                Picker(tr("Provider"), selection: $draft.provider) {
                    ForEach(draft.providers, id: \.self) { Text(Tool.name($0)).tag($0) }
                }
                .disabled(draft.accountID != nil)
                TextField(tr("Name"), text: $draft.name).accessibilityIdentifier("account.name")
                TextField(tr("Label"), text: $draft.label).accessibilityIdentifier("account.label")
                if draft.accountID != nil && draft.oauth == .null {
                    Toggle(tr("Enabled"), isOn: $draft.enabled)
                }
            }
            if draft.oauth == .null {
                Section {
                    ForEach(draft.formFields, id: \.self) { key in
                        SecureField(tr(key), text: Binding(get: { draft.fields[key] ?? "" }, set: { draft.fields[key] = $0 }))
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                    }
                }
            }
            if ["codex", "antigravity"].contains(draft.provider) {
                Section {
                    Button(draft.oauth == .null ? tr("Start OAuth") : tr("Restart OAuth")) { Task { await startOAuth() } }
                    if let url = URL(string: draft.oauth["authUrl"].text), url.scheme == "https" {
                        Link(tr("Open authorization"), destination: url)
                        SecureField(tr("Callback URL"), text: $draft.callback)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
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
            draft.fields = [:]
            draft.callback = ""
            draft.oauth = session
            draft.error = ""
        } catch { draft.error = error.localizedDescription }
    }

    private func save() async {
        guard let hub = app.hub, !draft.busy else { return }
        draft.busy = true
        defer { draft.busy = false }
        var body: [String: Value] = ["name": .string(draft.name), "label": .string(draft.label)]
        do {
            if draft.oauth != .null {
                body["sessionId"] = draft.oauth["sessionId"]
                body["redirectUrl"] = .string(draft.callback.trimmingCharacters(in: .whitespacesAndNewlines))
                if let accountID = draft.accountID { body["accountId"] = accountID }
                _ = try await hub.call("accounts/oauth/exchange", "POST", .map(body))
            } else {
                let credentials = draft.fields.filter { draft.formFields.contains($0.key) && !$0.value.isEmpty }
                if !credentials.isEmpty { body["credential"] = .map(credentials.mapValues(Value.string)) }
                if let accountID = draft.accountID {
                    body["enabled"] = .flag(draft.enabled)
                    _ = try await hub.call("accounts/" + Hub.segment(accountID.text), "PATCH", .map(body))
                } else {
                    body["provider"] = .string(draft.provider)
                    _ = try await hub.call("accounts", "POST", .map(body))
                }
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
