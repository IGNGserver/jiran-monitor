import SwiftUI

struct FingerprintEditor: View {
    let feed: FingerprintFeed
    @State private var draft: FingerprintDraft
    @State private var key = ""
    @State private var confirmingRemoval = false
    @State private var reloading = false
    @State private var reloadError = ""
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase

    init(feed: FingerprintFeed, existing: Value) {
        self.feed = feed
        _draft = State(initialValue: FingerprintDraft(existing))
    }

    private var issues: [FingerprintDraftIssue] { draft.issues(secret: key) }

    private var canSave: Bool {
        feed.supported && !feed.stale && !feed.busy &&
            draft.destination != nil && issues.isEmpty
    }

    private var shownError: String { feed.message.isEmpty ? reloadError : feed.message }

    var body: some View {
        EditorForm(
            title: tr(draft.creating ? "New profile" : "Edit profile"),
            busy: feed.busy,
            error: shownError,
            canSave: canSave,
            save: save
        ) {
            connectionSection
            identitySection
            testSection
            credentialSection
            if let first = issues.first {
                Section {
                    Label(first.message, systemImage: "exclamationmark.triangle")
                        .font(.footnote)
                        .foregroundStyle(.orange)
                        .accessibilityIdentifier("fp.editor.validation")
                }
            }
            if !draft.creating && feed.lastIssue?.code == .staleRevision {
                Section {
                    Button {
                        Task { await reload() }
                    } label: {
                        Label(tr("Reload from Hub"), systemImage: "arrow.clockwise")
                    }
                    .disabled(feed.busy || reloading)
                    .accessibilityIdentifier("fp.editor.reload")
                } footer: {
                    Text(tr("Reload the latest profile before saving. Unsaved non-secret changes are replaced."))
                }
            }
        }
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .onChange(of: draft.baseUrl) { _, _ in key = "" }
        .onChange(of: draft.adapter) { _, _ in
            key = ""
            draft.normalizeForProtocol()
        }
        .onChange(of: feed.message) { _, value in
            if !value.isEmpty { key = "" }
        }
        .onChange(of: phase) { _, value in
            if value != .active { key = "" }
        }
        .onDisappear { key = "" }
        .confirmationDialog(
            tr("Remove credential"),
            isPresented: $confirmingRemoval,
            titleVisibility: .visible
        ) {
            Button(tr("Remove credential"), role: .destructive) {
                Task { await removeCredential() }
            }
        } message: {
            Text(tr("Removing the credential pauses schedules and cancels active runs. Already accepted requests may still bill."))
        }
    }

    @ViewBuilder private var connectionSection: some View {
        Section {
            TextField(tr("Name"), text: $draft.name)
                .accessibilityIdentifier("fp.editor.name")
            Picker(tr("Protocol"), selection: $draft.adapter) {
                ForEach(FingerprintProtocol.allCases) { item in
                    Text(item.title).tag(item)
                }
            }
            TextField(tr("API base"), text: $draft.baseUrl)
                .keyboardType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .accessibilityIdentifier("fp.editor.base")
            if let destination = draft.destination {
                LabeledContent(tr("Resolved path")) {
                    Text(destination)
                        .font(.footnote.monospaced())
                        .multilineTextAlignment(.trailing)
                        .textSelection(.enabled)
                }
            } else if !draft.baseUrl.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Label(tr("Enter a valid API base URL."), systemImage: "exclamationmark.triangle")
                    .font(.footnote)
                    .foregroundStyle(.orange)
            }
            Toggle(tr("Allow private network"), isOn: $draft.allowPrivateNetwork)
                .accessibilityIdentifier("fp.editor.private")
        } header: {
            Text(tr("Connection"))
        } footer: {
            if draft.allowPrivateNetwork {
                Label(tr("Private network destinations can reach trusted LAN gateways. Cloud metadata addresses remain blocked."),
                      systemImage: "exclamationmark.triangle")
            } else if draft.requiresPrivateOptIn {
                Text(tr("HTTP, custom ports and private LAN destinations require Allow private network."))
            } else {
                Text(tr("Use a public HTTPS API base on port 443."))
            }
        }
    }

    @ViewBuilder private var identitySection: some View {
        Section {
            TextField(tr("Requested"), text: Binding(
                get: { draft.requestedModel },
                set: { draft.setRequested($0) }
            ))
            .accessibilityIdentifier("fp.editor.requested")
            TextField(tr("Expected"), text: Binding(
                get: { draft.expectedModel },
                set: { draft.setExpected($0) }
            ))
            .accessibilityIdentifier("fp.editor.expected")
            TextField(tr("Accepted aliases, comma separated"), text: $draft.aliasesText)
                .accessibilityIdentifier("fp.editor.aliases")
            if !draft.previewText.isEmpty {
                Text(draft.previewText)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        } header: {
            Text(tr("Identity"))
        } footer: {
            if draft.aliasesInvalid {
                Text(FingerprintDraftIssue.aliases.message).foregroundStyle(.orange)
            } else {
                Text(tr("Up to 10 exact identifiers. Alias changes affect future runs only."))
            }
        }
    }

    @ViewBuilder private var testSection: some View {
        Section {
            Picker(tr("Check"), selection: $draft.recipeId) {
                ForEach(FingerprintRecipe.all, id: \.self) { item in
                    Text(FingerprintRecipe.label(item)).tag(item)
                }
            }
            .pickerStyle(.menu)
            Picker(tr("Preset"), selection: $draft.preset) {
                ForEach(draft.allowedPresets, id: \.self) { item in
                    Text(FingerprintRecipe.presetLabel(item)).tag(item)
                }
            }
            .pickerStyle(.menu)
            Picker(tr("Output cap per call"), selection: $draft.outputCap) {
                ForEach(FingerprintRecipe.capOptions, id: \.self) { item in
                    Text(item.formatted()).tag(item)
                }
            }
            .pickerStyle(.menu)
            LabeledContent(tr("Request ceiling"), value: draft.ceilingText)
                .accessibilityIdentifier("fp.editor.ceiling")
        } header: {
            Text(tr("Test"))
        } footer: {
            Text(tr("Saving makes no requests. Running a check is a separate, explicit action."))
        }
    }

    @ViewBuilder private var credentialSection: some View {
        Section {
            LabeledContent(tr("Credential"), value: tr(draft.credentialStatusKey))
                .accessibilityIdentifier("fp.editor.credentialStatus")
            if !draft.creating && draft.keyRequired {
                Label(tr("Changing the destination or protocol requires a new API key."),
                      systemImage: "exclamationmark.triangle")
                    .font(.footnote)
                    .foregroundStyle(.orange)
            }
            SecureField(tr(draft.keyLabelKey), text: $key)
                .privacySensitive()
                .textContentType(.password)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .disabled(draft.destination == nil)
                .accessibilityIdentifier("fp.editor.key")
            if !draft.creating && draft.credentialConfigured {
                Button(tr("Remove credential"), role: .destructive) {
                    confirmingRemoval = true
                }
                .accessibilityIdentifier("fp.editor.removeCredential")
            }
        } header: {
            Text(tr("Credentials"))
        } footer: {
            Text(tr("The API key is write-only. It is sent to the Hub only when saving and is cleared from this device."))
        }
    }

    @MainActor
    private func save() async {
        guard canSave else { return }
        let body = draft.payload(secret: key)
        let path = draft.creating ? "profiles" : "profiles/" + draft.id
        let method = draft.creating ? "POST" : "PATCH"
        key = ""
        reloadError = ""
        if await feed.submit(path, method, body) {
            dismiss()
        }
    }

    @MainActor
    private func removeCredential() async {
        guard !draft.creating, !feed.busy else { return }
        key = ""
        reloadError = ""
        do {
            _ = try await feed.clearCredential(draft.source)
            dismiss()
        } catch {
            // feed.message / feed.lastIssue already carries the typed error.
        }
    }

    @MainActor
    private func reload() async {
        guard !draft.creating, !feed.busy, !reloading else { return }
        reloading = true
        reloadError = ""
        defer { reloading = false }
        do {
            let latest = try await feed.fetchProfile(draft.id)
            key = ""
            draft = FingerprintDraft(latest)
            feed.dismissMessage()
        } catch {
            reloadError = FingerprintFeed.describe(error)
        }
    }
}
