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

struct AccountConfiguration: View {
    @Environment(Workspace.self) private var app
    let id: String
    @State private var account = Value.null
    @State private var runs = [Value]()
    @State private var draft = ProbeDraft(.null)
    @State private var name = ""
    @State private var expected = ""
    @State private var aliases = ""
    @State private var editing = false
    @State private var busy = false
    @State private var error = ""
    @State private var askingRun = false
    @State private var askingConsent = false
    @State private var consentVersion = ""
    @State private var pending: WritableKeyPath<ProbeDraft, Bool>?
    @State private var permissionNeeded = false
    @State private var revision = 0

    private var dirty: Bool { draft != ProbeDraft(account) || !name.isEmpty || !expected.isEmpty || !aliases.isEmpty }
    private var canRun: Bool {
        !dirty && account["enabled"].yes && draft.fingerprint && draft.valid &&
            !draft.needsConsent(app.accounts.version)
    }

    var body: some View {
        Form {
            if !error.isEmpty { Text(error).foregroundStyle(.red) }
            if account == .null {
                if error.isEmpty { ProgressView() }
                else { Button(tr("Refresh")) { Task { await reload() } } }
            } else {
                Section {
                    AccountWarnings(id: id)
                    Button(tr("Credentials")) { editing = true }
                    if app.accounts.supported && permissionNeeded {
                        Button(tr("probe_notify_enable")) {
                            Task {
                                _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert])
                                permissionNeeded = false
                            }
                        }
                    }
                }
                Section(tr("probe_quota")) {
                    if app.accounts.supported { probeSwitch("probe_quota", \.quota) }
                    if account["limits"] != .null {
                        QuotaRow(reading: QuotaReading(account["limits"]), compact: true)
                    } else { Text(tr("No quotas")) }
                    Button(tr("probe_refresh")) { Task { await mutate("/refresh") } }
                        .disabled(!account["enabled"].yes)
                }
                if app.accounts.supported {
                    Section(tr("probe_fingerprint")) {
                        probeSwitch("probe_fingerprint", \.fingerprint)
                        if draft.fingerprint { endpoint }
                    }
                    if draft.fingerprint { models; schedule }
                    Section {
                        Button(tr("Save")) {
                            if (draft.quota || draft.fingerprint) && draft.needsConsent(app.accounts.version) {
                                consent(nil)
                            } else { Task { await save() } }
                        }
                        .disabled(!draft.valid || !name.isEmpty || !expected.isEmpty || !aliases.isEmpty)
                        if dirty { Button(tr("probe_discard")) { reset() } }
                        Button(tr("probe_run")) { askingRun = true }.disabled(!canRun)
                        if !draft.valid { Text(tr("probe_invalid")).foregroundStyle(.secondary) }
                    }
                    history
                }
            }
        }
        .disabled(busy)
        .overlay { if busy { ProgressView() } }
        .navigationTitle(account.first("label", "name", "provider"))
        .navigationBarTitleDisplayMode(.inline)
        .textInputAutocapitalization(.never).autocorrectionDisabled()
        .sheet(isPresented: $editing) {
            AccountForm(existing: account, supported: [draft.provider]) { await reload() }
        }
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
        .task(id: app.accounts.supported) {
            await reload()
            let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
            permissionNeeded = status == .notDetermined
        }
        .refreshable { await reload() }
        .task(id: app.accounts.alerts.map(\.id)) {
            if account != .null && app.accounts.alerts.contains(where: { $0.accountId == id }) {
                await reload()
            }
        }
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
            else { draft[keyPath: key] = enabled }
        }))
    }

    @ViewBuilder private var endpoint: some View {
        if draft.provider == "codex" {
            LabeledContent(tr("Protocol"), value: "codex_cli")
        } else {
            Picker(tr("Protocol"), selection: $draft.channel) {
                ForEach(ProbeDraft.protocols, id: \.self) { Text($0).tag($0) }
            }
            TextField(tr("baseUrl"), text: $draft.base).keyboardType(.URL)
            Toggle(tr("probe_private"), isOn: $draft.allowPrivate)
        }
    }

    private var models: some View {
        Section(tr("Models") + " \(draft.models.count)/10") {
            ForEach(draft.models, id: \.requestedProbeModel) { model in
                HStack {
                    VStack(alignment: .leading) {
                        Text(model.requestedProbeModel)
                        Text(([model["expectedModel"].text] + model["acceptedAliases"].rows.map(\.text))
                            .joined(separator: ", ")).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button(role: .destructive) { draft.models.removeAll { $0.requestedProbeModel == model.requestedProbeModel } }
                    label: { Label(tr("Delete"), systemImage: "minus.circle").labelStyle(.iconOnly) }
                }
            }
            if draft.models.count < 10 {
                if draft.provider == "codex" {
                    ForEach(ProbeDraft.presets, id: \.self) { preset in
                        Button("+ " + preset) { _ = draft.add(preset) }
                            .disabled(!name.isEmpty || !expected.isEmpty || !aliases.isEmpty || draft.models.contains { $0.requestedProbeModel == preset })
                    }
                }
                TextField(tr("Model"), text: $name)
                TextField(tr("probe_expected_model"), text: $expected)
                TextField(tr("probe_aliases"), text: $aliases)
                Button(tr("probe_add_model")) {
                    if draft.add(name, expected: expected, aliases: aliases) { clearInput(); error = "" }
                    else { error = tr("probe_invalid") }
                }
            }
        }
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
                } else {
                    Picker(tr("probe_interval"), selection: $draft.minutes) {
                        Text(tr("probe_every_360")).tag(360)
                        Text(tr("probe_every_720")).tag(720)
                        Text(tr("probe_every_1440")).tag(1440)
                        Text(tr("probe_every_10080")).tag(10080)
                    }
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

    private func clearInput() { name = ""; expected = ""; aliases = "" }
    private func reset() { draft = ProbeDraft(account); clearInput() }
    private func save() async {
        guard draft.valid, !(draft.quota || draft.fingerprint) || !draft.needsConsent(app.accounts.version) else { return }
        await mutate("", draft.patch(version: app.accounts.version))
    }

    private func reload(resetDraft: Bool = false) async {
        guard let hub = app.hub else { return }
        revision += 1
        let request = revision
        do {
            let doc = try await hub.call("accounts")
            guard revision == request, !Task.isCancelled else { return }
            guard let row = doc["accounts"].rows.first(where: { $0.id == id }) else { throw Failure.invalid }
            let replace = resetDraft || account == .null || !dirty
            account = row
            if replace { reset() }
            error = ""
            if app.accounts.supported {
                let result = try await hub.call("accounts/" + Hub.accountSegment(id) + "/fingerprint/runs")
                guard revision == request, !Task.isCancelled else { return }
                runs = result["runs"].rows
            }
        } catch { if revision == request && !Task.isCancelled { self.error = tr("probe_error") } }
    }

    private func mutate(_ suffix: String, _ body: Value? = nil) async {
        guard let hub = app.hub, !busy else { return }
        let feed = app.accounts
        busy = true
        defer { busy = false }
        do {
            _ = try await hub.call("accounts/" + Hub.accountSegment(id) + suffix, suffix.isEmpty ? "PATCH" : "POST", body)
            guard feed === app.accounts else { return }
            feed.changed += 1
            await reload(resetDraft: suffix.isEmpty)
            await app.refresh()
        } catch { self.error = tr("probe_error") }
    }
}
