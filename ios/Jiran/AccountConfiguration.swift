import SwiftUI
@preconcurrency import UserNotifications

private func probeStatus(_ value: String) -> String {
    switch value {
    case "expected", "accepted_alias", "unexpected", "failed", "running":
        return tr("probe_" + value)
    default: return tr("probe_unknown")
    }
}

struct ProbeSummary: View {
    let account: Value
    var body: some View {
        let summary = account["fingerprint"]
        VStack(alignment: .leading, spacing: 6) {
            LabeledContent(tr("probe_quota"), value: account["quotaProbeEnabled"].yes
                           ? DisplayFormat.accountStatusLabel(account["status"].text) : tr("probe_off"))
            LabeledContent(tr("probe_fingerprint"), value: account["fingerprintProbeEnabled"].yes
                           ? probeStatus(summary["lastStatus"].text) : tr("probe_off"))
            if !summary["lastRunAt"].text.isEmpty {
                Text(DisplayFormat.relativeTime(summary["lastRunAt"].text)).foregroundStyle(.secondary)
            }
            ForEach(account["fingerprintConfig"]["models"].rows, id: \.requestedProbeModel) { model in
                let run = summary["models"].rows.first { $0.requestedProbeModel == model.requestedProbeModel }
                let status = run?.probeResult ?? ""
                LabeledContent(model.requestedProbeModel) {
                    Text(probeStatus(status)).padding(.horizontal, 8).padding(.vertical, 4)
                        .background(status == "unexpected" ? Color.orange.opacity(0.2) : Color.secondary.opacity(0.12),
                                    in: Capsule())
                }
            }
        }.font(.subheadline)
    }
}

private extension Value {
    var requestedProbeModel: String { self["requestedModel"].text }
    var probeResult: String { self["state"].text == "completed" ? self["identityStatus"].text : self["state"].text }
    var probeRunID: String { self["runId"].text }
}

struct AccountWarnings: View {
    @Environment(Workspace.self) private var app
    let id: String
    @State private var failed = false
    var body: some View {
        ForEach(app.accounts.alerts.filter { $0.accountId == id }) { alert in
            VStack(alignment: .leading, spacing: 6) {
                Label(tr("probe_warning"), systemImage: "exclamationmark.triangle.fill")
                Button(tr("Acknowledge")) {
                    guard let hub = app.hub else { return }
                    Task {
                        do { try await app.accounts.acknowledge(alert, hub: hub); failed = false }
                        catch { failed = true }
                    }
                }.buttonStyle(.bordered)
                if failed { Text(tr("probe_error")).foregroundStyle(.red) }
            }
            .padding(10).frame(maxWidth: .infinity, alignment: .leading)
            .background(.orange.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
        }
    }
}

struct ReportedChecks: View {
    @Environment(Workspace.self) private var app
    let checks: [Value]
    var compact = false

    var body: some View {
        let visible = compact ? Array(checks.prefix(2)) : checks
        ForEach(visible.indices, id: \.self) { index in
            let check = visible[index]
            VStack(alignment: .leading, spacing: 4) {
                LabeledContent(check.requestedProbeModel, value: status(check))
                if !compact {
                    Text([check["reportedModel"].text, DisplayFormat.relativeTime(check["checkedAt"].text)]
                        .filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                    if let samples = check["samples"].count {
                        Text(String(format: tr("account.samples"), samples)).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
        if !compact && checks.isEmpty { Text(tr("probe_unknown")).foregroundStyle(.secondary) }
    }

    private func status(_ check: Value) -> String {
        if let expires = DisplayFormat.parseISO(check["expiresAt"].text), expires <= app.now { return tr("account.expired") }
        switch check["status"].text {
        case "match": return tr("probe_expected")
        case "mismatch": return tr("probe_unexpected")
        case "degraded": return tr("account.degraded")
        case "disabled": return tr("probe_off")
        case "expired": return tr("account.expired")
        default: return tr("probe_unknown")
        }
    }
}

struct AccountConfiguration: View {
    @Environment(Workspace.self) private var app
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    let id: String
    @State private var account = Value.null
    @State private var runs = [Value]()
    @State private var draft = ProbeDraft(.null)
    @State private var prefs = AccountPreferences(.null)
    @State private var enabled = false
    @State private var legacyLabel = ""
    @State private var fields = [String: String]()
    @State private var callback = ""
    @State private var oauth = Value.null
    @State private var catalog = [String]()
    @State private var modelInput = ""
    @State private var modelSearch = ""
    @State private var catalogBusy = false
    @State private var catalogHint = ""
    @State private var catalogRevision = 0
    @State private var customInterval = false
    @State private var intervalUnit = 1
    @State private var busy = false
    @State private var error = ""
    @State private var askingRun = false
    @State private var askingConsent = false
    @State private var consentVersion = ""
    @State private var pending: WritableKeyPath<ProbeDraft, Bool>?
    @State private var permissionNeeded = false
    @State private var revision = 0

    private var directory: Bool { app.accounts.directory && account["origin"] != .null }
    private var reported: Bool { account.isReportedAccount }
    private var supportsProbe: Bool {
        app.accounts.supported && account.allowsAccountAction("runFingerprint", legacy: draft.provider != "antigravity")
    }
    private var canList: Bool { directory && account.allowsAccountAction("modelCatalog") }
    private var hasInput: Bool { fields.values.contains { !$0.isEmpty } || oauth != .null }
    private var preferencePatch: [String: Value] {
        directory ? prefs.changes(from: AccountPreferences(account["preferences"]), reported: reported) : [:]
    }
    private var probeChanged: Bool { !reported && app.accounts.supported && draft != ProbeDraft(account) }
    private var dirty: Bool {
        !preferencePatch.isEmpty || (!reported && (probeChanged || enabled != account["enabled"].yes ||
            legacyLabel != account["label"].text || hasInput || !modelInput.isEmpty))
    }
    private var canSave: Bool {
        guard account != .null, dirty, prefs.valid else { return false }
        if reported { return directory }
        return (!probeChanged || draft.valid) && modelInput.isEmpty &&
            (oauth == .null || !callback.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }
    private var canRun: Bool {
        supportsProbe && !dirty && enabled && draft.fingerprint && draft.valid && !draft.needsConsent(app.accounts.version)
    }

    var body: some View {
        EditorForm(title: account == .null ? tr("probe_configure") : account.accountTitle,
                   busy: busy, error: error, canSave: canSave, save: requestSave) {
            if account == .null {
                if error.isEmpty { ProgressView() }
                else { Button(tr("Refresh")) { Task { await reload() } } }
            } else {
                identity
                if reported {
                    external
                } else {
                    if account.allowsAccountAction("editCredential", legacy: true) {
                        AccountCredentialFields(provider: draft.provider, existing: account, fields: $fields,
                                                oauth: $oauth, callback: $callback, busy: $busy, error: $error)
                    }
                    quota
                    if supportsProbe { fingerprint }
                }
                if directory { notifications }
                if dirty { Button(tr("probe_discard")) { reset() } }
            }
        }
        .interactiveDismissDisabled(busy || dirty)
        .onChange(of: phase) { _, phase in
            if phase == .background { fields = [:]; callback = "" }
        }
        .onDisappear { fields = [:]; callback = ""; oauth = .null }
        .alert(tr("probe_disclaimer"), isPresented: $askingConsent) {
            Button(tr("Cancel"), role: .cancel) {}
            Button(tr("probe_accept")) {
                guard consentVersion == app.accounts.version, !consentVersion.isEmpty else { return }
                draft.accepted = consentVersion
                if let pending { draft[keyPath: pending] = true }
                else { Task { await save() } }
            }
        } message: { Text(tr("probe_risk") + "\n" + consentVersion) }
        .alert(tr("probe_run"), isPresented: $askingRun) {
            Button(tr("Cancel"), role: .cancel) {}
            Button(tr("probe_run")) {
                guard canRun else { return }
                let body = Value.map(["confirmed": .flag(true), "models": .list(draft.models.map { $0["requestedModel"] })])
                Task { await mutate("/fingerprint/run", body) }
            }
        } message: { Text(tr("probe_confirm") + "\n" + draft.models.map(\.requestedProbeModel).joined(separator: ", ")) }
        .task(id: app.accounts.accountPath + String(app.accounts.supported)) {
            await reload()
            let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
            permissionNeeded = status == .notDetermined
        }
        .task(id: canList && draft.fingerprint && !draft.needsConsent(app.accounts.version)) {
            if canList && draft.fingerprint && !draft.needsConsent(app.accounts.version) { await loadCatalog() }
        }
        .task(id: app.accounts.alerts.map(\.id)) {
            if account != .null && app.accounts.alerts.contains(where: { $0.accountId == id }) {
                await reload()
            }
        }
    }

    private var identity: some View {
        Section {
            LabeledContent(tr("Provider"), value: Tool.name(draft.provider))
            LabeledContent(tr("Source"), value: account.accountSource)
            if directory {
                LabeledContent(tr("account.displayName")) {
                    TextField(tr("account.alias"), text: $prefs.alias).multilineTextAlignment(.trailing)
                }
                LabeledContent(tr("account.group")) {
                    TextField(tr("account.group"), text: $prefs.group).multilineTextAlignment(.trailing)
                }
                LabeledContent(tr("account.note")) {
                    TextField(tr("account.note"), text: $prefs.note).multilineTextAlignment(.trailing)
                }
                if !prefs.valid { Text(tr("account.invalidPrefs")).font(.footnote).foregroundStyle(.red) }
            } else {
                TextField(tr("account.displayName"), text: $legacyLabel)
            }
            if !reported {
                Toggle(tr("Enabled"), isOn: $enabled)
                AccountWarnings(id: id)
            }
        }
    }

    @ViewBuilder private var external: some View {
        Section {
            Text(tr("account.externalHint")).font(.footnote).foregroundStyle(.secondary)
            if !account["enabled"].yes { Text(tr("account.status.disabled")) }
            let models = account["models"].rows.map(\.text).filter { !$0.isEmpty }
            if !models.isEmpty { LabeledContent(tr("Models"), value: models.joined(separator: ", ")) }
            if account["limits"] != .null {
                let reading = QuotaReading(account["limits"], now: app.now)
                if (reading.expiresAt ?? .distantFuture) > app.now { ReportedQuotaRow(reading: reading, compact: true) }
                else { Text(tr("account.expired")) }
            } else { Text(tr("No quotas")) }
        }
        Section(tr("account.externalChecks")) {
            ReportedChecks(checks: account["modelChecks"].rows)
        }
        Section(tr("probe_history")) {
            ReportedChecks(checks: runs)
        }
    }

    private var notifications: some View {
        Section(tr("account.alerts")) {
            Toggle(tr("account.mismatchAlert"), isOn: $prefs.mismatch)
            Toggle(tr("account.staleAlert"), isOn: $prefs.stale)
            Toggle(tr("account.lowQuota"), isOn: $prefs.lowQuota)
        }
    }

    private var quota: some View {
        Section(tr("probe_quota")) {
            if app.accounts.supported { probeSwitch("probe_quota", \.quota) }
            if directory && draft.quota {
                Toggle(tr("account.customQuota"), isOn: Binding(get: { prefs.quotaMinutes != 0 }, set: {
                    prefs.quotaMinutes = $0 ? 15 : 0
                }))
                if prefs.quotaMinutes != 0 {
                    minuteField($prefs.quotaMinutes, min: 5)
                    Text(String(format: tr("account.minuteRange"), Int64(5))).font(.footnote)
                }
            }
            if account["limits"] != .null {
                ReportedQuotaRow(reading: QuotaReading(account["limits"]), compact: true)
            } else { Text(tr("No quotas")) }
            Button(tr("probe_refresh")) { Task { await mutate("/refresh") } }.disabled(!account["enabled"].yes || hasInput)
        }
    }

    @ViewBuilder private var fingerprint: some View {
        Section(tr("probe_fingerprint")) {
            let needsSave = hasInput && draft.models.isEmpty && !draft.fingerprint && canList
            probeSwitch("probe_fingerprint", \.fingerprint).disabled(needsSave)
            if needsSave { Text(tr("account.saveCredentials")).font(.footnote) }
            if draft.fingerprint && draft.fixedProtocol == nil {
                DisclosureGroup(tr("account.advanced")) {
                    Picker(tr("Protocol"), selection: $draft.channel) {
                        ForEach(ProbeDraft.protocols, id: \.self) { Text($0).tag($0) }
                    }
                    TextField(tr("baseUrl"), text: $draft.base).keyboardType(.URL)
                        .autocorrectionDisabled().textInputAutocapitalization(.never)
                    Toggle(tr("probe_private"), isOn: $draft.allowPrivate)
                }
            }
        }
        if draft.fingerprint {
            models
            if account.allowsAccountAction("editSchedule", legacy: true) { schedule }
        }
        Section {
            if probeChanged && !draft.valid { Text(tr("probe_invalid")).foregroundStyle(.secondary) }
            if draft.fingerprint {
                Button(tr("probe_run")) { askingRun = true }.disabled(!canRun)
                if dirty { Text(tr("account.saveBeforeRun")).font(.footnote).foregroundStyle(.secondary) }
            }
            if permissionNeeded {
                Button(tr("probe_notify_enable")) {
                    Task {
                        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert])
                        permissionNeeded = false
                    }
                }
            }
        }
        history
    }

    private func consent(_ key: WritableKeyPath<ProbeDraft, Bool>?) {
        consentVersion = app.accounts.version
        guard !consentVersion.isEmpty else { error = tr("probe_error"); return }
        pending = key
        askingConsent = true
    }

    private func probeSwitch(_ label: String, _ key: WritableKeyPath<ProbeDraft, Bool>) -> some View {
        Toggle(tr(label), isOn: Binding(get: { draft[keyPath: key] }, set: { enabled in
            if enabled && draft.needsConsent(app.accounts.version) { consent(key) }
            else {
                draft[keyPath: key] = enabled
                if !enabled && key == \ProbeDraft.fingerprint {
                    draft.scheduled = false
                    modelInput = ""
                    if !draft.valid { draft.base = ProbeDraft(account).base }
                }
                if !enabled && key == \ProbeDraft.quota && !prefs.valid {
                    prefs.quotaMinutes = AccountPreferences(account["preferences"]).quotaMinutes
                }
            }
        }))
    }

    private var models: some View {
        Section(tr("account.testModels") + " \(draft.models.count)/10") {
            ForEach(draft.models, id: \.requestedProbeModel) { model in
                Button {
                    draft.models.removeAll { $0.requestedProbeModel == model.requestedProbeModel }
                } label: { Label(model.requestedProbeModel, systemImage: "checkmark.circle.fill") }
                .accessibilityAddTraits(.isSelected)
            }
            if canList {
                if catalogBusy { ProgressView(tr("Loading")) }
                if !catalogHint.isEmpty { Text(catalogHint).font(.footnote).foregroundStyle(.secondary) }
                if hasInput { Text(tr("account.saveCredentials")).font(.footnote) }
                let selected = Set(draft.models.map(\.requestedProbeModel))
                if catalog.count > 16 {
                    TextField(tr("Search"), text: $modelSearch)
                        .autocorrectionDisabled().textInputAutocapitalization(.never)
                }
                let available = catalog.filter {
                    !selected.contains($0) && (modelSearch.isEmpty || $0.localizedCaseInsensitiveContains(modelSearch))
                }
                if !available.isEmpty && draft.models.count < 10 {
                    Menu {
                        ForEach(available, id: \.self) { name in
                            Button(name) { chooseModel(name) }
                        }
                    } label: { Label(tr("account.chooseModel"), systemImage: "plus.circle") }
                    .disabled(hasInput)
                } else if available.isEmpty && !modelSearch.isEmpty {
                    Text(tr("account.noMatch")).font(.footnote).foregroundStyle(.secondary)
                }
                Button(tr("account.refreshModels")) { Task { await loadCatalog(refresh: true) } }
                    .disabled(catalogBusy || hasInput || draft.needsConsent(app.accounts.version))
            }
            if draft.models.count < 10 && account.allowsAccountAction("manualModel", legacy: true) {
                DisclosureGroup(tr("account.otherModel")) {
                    TextField(tr("Model"), text: $modelInput)
                        .autocorrectionDisabled().textInputAutocapitalization(.never)
                    Button(tr("probe_add_model")) { chooseModel(modelInput) }.disabled(modelInput.isEmpty)
                }
            }
        }
    }

    private func chooseModel(_ name: String) {
        if let original = account["fingerprintConfig"]["models"].rows.first(where: { $0.requestedProbeModel == name }),
           draft.models.count < 10 && !draft.models.contains(original) {
            // Keep historical aliases when deselecting and restoring a saved model.
            draft.models.append(original)
        } else if !draft.add(name) { error = tr("probe_invalid"); return }
        error = ""
        modelInput = ""; modelSearch = ""
    }

    private func loadCatalog(refresh: Bool = false) async {
        guard let hub = app.hub, canList, draft.fingerprint, !hasInput,
              !draft.needsConsent(app.accounts.version) else { return }
        catalogRevision += 1
        let request = catalogRevision
        catalogBusy = true
        defer { if request == catalogRevision { catalogBusy = false } }
        do {
            let result = try await hub.call("accounts/" + Hub.accountSegment(id) + "/models",
                                            query: refresh ? ["refresh": "1"] : [:])
            guard request == catalogRevision, !Task.isCancelled else { return }
            var seen = Set<String>()
            catalog = result["models"].rows.map(\.text).filter { !$0.isEmpty && seen.insert($0).inserted }
            if catalog.count <= 16 { modelSearch = "" }
            catalogHint = catalog.isEmpty ? tr("account.noModels") : result["stale"].yes ? tr("account.staleModels") : ""
        } catch {
            if request == catalogRevision && !Task.isCancelled {
                catalogHint = catalog.isEmpty ? tr("account.noModels") : tr("account.staleModels")
            }
        }
    }

    private func minuteField(_ minutes: Binding<Int>, min: Int) -> some View {
        LabeledContent(tr("account.minutes")) {
            TextField(tr("account.minutes"), text: Binding(get: { minutes.wrappedValue < 0 ? "" : String(minutes.wrappedValue) },
                set: { minutes.wrappedValue = Int($0) ?? -1 }))
                .keyboardType(.numberPad).multilineTextAlignment(.trailing)
        }
        .accessibilityHint(String(format: tr("account.minuteRange"), Int64(min)))
    }

    private var schedule: some View {
        Section {
            Toggle(tr("probe_schedule"), isOn: $draft.scheduled)
            if draft.scheduled {
                Picker(tr("probe_schedule"), selection: $draft.daily) {
                    Text(tr("probe_interval")).tag(false)
                    Text(tr("probe_daily")).tag(true)
                }.pickerStyle(.segmented)
                if draft.daily {
                    TextField("HH:MM", text: $draft.time)
                    TextField(tr("probe_zone"), text: $draft.zone)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                } else {
                    Picker(tr("probe_interval"), selection: Binding(get: { customInterval ? -1 : draft.minutes }, set: {
                        customInterval = $0 == -1
                        if !customInterval { draft.minutes = $0; intervalUnit = 1 }
                    })) {
                        Text(tr("probe_every_360")).tag(360)
                        Text(tr("probe_every_720")).tag(720)
                        Text(tr("probe_every_1440")).tag(1440)
                        Text(tr("probe_every_10080")).tag(10080)
                        Text(tr("account.custom")).tag(-1)
                    }
                    if customInterval {
                        LabeledContent(tr("probe_interval")) {
                            TextField(tr("probe_interval"), text: Binding(get: {
                                draft.minutes < 0 ? "" : String(draft.minutes / intervalUnit)
                            }, set: { input in
                                if input.count <= 5 && input.allSatisfy(\.isNumber) {
                                    draft.minutes = Int(input).map { $0 * intervalUnit } ?? -1
                                }
                            })).keyboardType(.numberPad).multilineTextAlignment(.trailing)
                        }
                        Picker(tr("account.unit"), selection: Binding(get: { intervalUnit }, set: { next in
                            if draft.minutes >= 0 { draft.minutes = (draft.minutes / intervalUnit) * next }
                            intervalUnit = next
                        })) {
                            Text(tr("account.minutes")).tag(1)
                            Text(tr("account.hours")).tag(60)
                            Text(tr("account.days")).tag(1440)
                        }.pickerStyle(.segmented)
                        Text(String(format: tr("account.minuteRange"), Int64(30))).font(.footnote)
                    }
                }
                let minutes = draft.daily ? 1440 : draft.minutes
                if !draft.models.isEmpty && ProbeDraft.intervalRange.contains(minutes) {
                    Text(String(format: tr("account.weeklyEstimate"), Int64(draft.models.count),
                                Double(draft.models.count * 10080) / Double(minutes))).font(.footnote)
                }
                Text(tr("probe_confirm")).font(.footnote)
            }
        }
    }

    private var history: some View {
        Section(tr("probe_history")) {
            if runs.isEmpty { Text(tr("probe_unknown")) }
            ForEach(runs, id: \.probeRunID) { run in
                VStack(alignment: .leading) {
                    LabeledContent(run.requestedProbeModel, value: probeStatus(run.probeResult))
                    Text([run["reportedModel"].text, DisplayFormat.relativeTime(run["startedAt"].text)]
                        .filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption)
                }
            }
        }
    }

    private func reset() {
        draft = ProbeDraft(account)
        prefs = AccountPreferences(account["preferences"])
        intervalUnit = 1
        customInterval = !ProbeDraft.intervals.contains(draft.minutes)
        enabled = account["enabled"].yes
        legacyLabel = account["label"].text
        fields = [:]; callback = ""; oauth = .null
        modelInput = ""; modelSearch = ""; error = ""
    }

    private func requestSave() async {
        guard canSave else { return }
        if probeChanged && (draft.quota || draft.fingerprint) && draft.needsConsent(app.accounts.version) {
            consent(nil)
        } else { await save() }
    }

    private func save() async {
        guard let hub = app.hub, !busy, canSave else { return }
        let feed = app.accounts
        busy = true
        defer { busy = false }
        var partial = false
        do {
            let segment = try Hub.accountSegment(id)
            if !reported {
                var body = [String: Value]()
                if probeChanged {
                    guard !(draft.quota || draft.fingerprint) || !draft.needsConsent(feed.version) else { return }
                    if supportsProbe {
                        body = draft.patch(version: feed.version).dict
                    } else {
                        body["quotaProbeEnabled"] = .flag(draft.quota)
                        if !feed.version.isEmpty && draft.accepted == feed.version {
                            body["disclaimerAcceptedVersion"] = .string(feed.version)
                        }
                    }
                }
                if legacyLabel != account["label"].text { body["label"] = .string(legacyLabel) }
                if hasInput && account.allowsAccountAction("editCredential", legacy: true) {
                    if oauth != .null {
                        let authorization: Value = .map([
                            "accountId": .string(segment), "sessionId": oauth["sessionId"],
                            "redirectUrl": .string(callback.trimmingCharacters(in: .whitespacesAndNewlines)),
                            "label": .string(legacyLabel)
                        ])
                        _ = try await hub.call("accounts/oauth/exchange", "POST", authorization)
                        guard feed === app.accounts else { return }
                        callback = ""; oauth = .null
                        partial = true
                        // Reauthorization enables the account on the Hub.
                        account["enabled"] = .flag(true)
                        feed.changed += 1
                    } else {
                        let credentials = fields.filter { !$0.value.isEmpty }
                        body["credential"] = .map(credentials.mapValues(Value.string))
                    }
                }
                if enabled != account["enabled"].yes { body["enabled"] = .flag(enabled) }
                if !body.isEmpty {
                    _ = try await hub.call("accounts/" + segment, "PATCH", .map(body))
                    guard feed === app.accounts else { return }
                    fields = [:]
                    partial = true
                    for (key, value) in body where key != "credential" { account[key] = value }
                    draft = ProbeDraft(account)
                    feed.changed += 1
                }
            }
            if !preferencePatch.isEmpty {
                _ = try await hub.call("account-directory/" + segment + "/preferences", "PATCH", .map(preferencePatch))
                guard feed === app.accounts else { return }
                feed.changed += 1
            }
            dismiss()
            await app.refresh()
        } catch {
            self.error = partial ? tr("account.partialSave") : error.localizedDescription
        }
    }

    private func reload() async {
        guard let hub = app.hub else { return }
        revision += 1
        let request = revision, feed = app.accounts
        do {
            let segment = try Hub.accountSegment(id)
            let row: Value
            if feed.directory {
                row = try await hub.call("account-directory/" + segment)["account"]
            } else {
                let doc = try await hub.call("accounts")
                row = doc["accounts"].rows.first { $0.id == id } ?? .null
            }
            guard revision == request, feed === app.accounts, !Task.isCancelled else { return }
            guard row.id == id else { throw Failure.invalid }
            if account == .null || !dirty {
                account = row
                reset()
            } else {
                account["limits"] = row["limits"]
                account["modelChecks"] = row["modelChecks"]
            }
            if reported && directory {
                let result = try await hub.call("account-directory/" + segment + "/history")
                guard revision == request, !Task.isCancelled else { return }
                runs = result["modelChecks"].rows
            } else if supportsProbe {
                let result = try await hub.call("accounts/" + segment + "/fingerprint/runs")
                guard revision == request, !Task.isCancelled else { return }
                runs = result["runs"].rows
            }
        } catch { if revision == request && !Task.isCancelled { self.error = tr("probe_error") } }
    }

    private func mutate(_ suffix: String, _ body: Value? = nil) async {
        guard let hub = app.hub, !busy, !reported else { return }
        let feed = app.accounts
        busy = true
        defer { busy = false }
        do {
            _ = try await hub.call("accounts/" + Hub.accountSegment(id) + suffix, "POST", body)
            guard feed === app.accounts else { return }
            feed.changed += 1
            await reload()
            await app.refresh()
        } catch { self.error = tr("probe_error") }
    }
}
