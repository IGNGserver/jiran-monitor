import SwiftUI

enum FingerprintTab: String, CaseIterable, Identifiable {
    case profiles, insights, runs, alerts

    var id: String { rawValue }

    var title: String {
        switch self {
        case .profiles: tr("Profiles")
        case .insights: tr("Compare")
        case .runs: tr("Run history")
        case .alerts: tr("Alerts")
        }
    }
}

struct FingerprintEditorTarget: Identifiable {
    let id: String
    let existing: Value

    init(existing: Value) {
        self.existing = existing
        self.id = existing == .null ? FingerprintID.fresh() : existing.id
    }
}

enum FingerprintSheet: Identifiable {
    case editor(FingerprintEditorTarget)
    case runPlan(Value)
    case runDetail(String)
    case schedule(String)
    case reference(String)
    case alert(Value)

    var id: String {
        switch self {
        case .editor(let target): return "editor-" + target.id
        case .runPlan(let profile): return "runPlan-" + profile.id
        case .runDetail(let id): return "runDetail-" + id
        case .schedule(let id): return "schedule-" + id
        case .reference(let id): return "reference-" + id
        case .alert(let alert): return "alert-" + alert.id
        }
    }
}

enum FingerprintConfirmation: Identifiable {
    case delete(Value)
    case clearCredential(Value)

    var id: String {
        switch self {
        case .delete(let profile): return "delete-" + profile.id
        case .clearCredential(let profile): return "credential-" + profile.id
        }
    }

    var profile: Value {
        switch self {
        case .delete(let profile), .clearCredential(let profile): return profile
        }
    }

    var isDelete: Bool {
        if case .delete = self { return true }
        return false
    }

    var title: String {
        isDelete ? tr("Delete profile?") : tr("Remove credential?")
    }

    var message: String {
        if isDelete {
            return tr("Deleting stops future work and removes the stored key. Active requests may still bill. Sanitized history ages out.")
        }
        return tr("Removing the credential pauses schedules and cancels active runs. Already accepted requests may still bill.")
    }
}

struct FingerprintManager: View {
    @Environment(Workspace.self) private var app
    @State private var tab = FingerprintTab.profiles
    @State private var runFilter = FingerprintRunFilter()
    @State private var alertFilter = FingerprintAlertFilter()
    @State private var sheet: FingerprintSheet?
    @State private var confirmation: FingerprintConfirmation?

    private var feed: FingerprintFeed { app.fingerprints }

    var body: some View {
        Surface(wide: true) {
            header
            if feed.supported {
                ChoicePicker(title: tr("Sections"), selection: $tab) {
                    ForEach(FingerprintTab.allCases.filter { $0 != .insights || feed.supportsInsights }) { item in
                        Text(tabTitle(item)).tag(item)
                    }
                }
                .accessibilityIdentifier("fingerprints.tabs")
                switch tab {
                case .profiles: profilesSection
                case .insights:
                    if feed.supportsInsights {
                        FingerprintInsights(feed: feed) { sheet = .runDetail($0) }
                            .id(ObjectIdentifier(feed))
                    } else {
                        profilesSection
                    }
                case .runs: runsSection
                case .alerts: alertsSection
                }
            }
        }
        .navigationTitle(tr("Model fingerprints"))
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button {
                    feed.dismissMessage()
                    sheet = .editor(FingerprintEditorTarget(existing: .null))
                } label: {
                    Label(tr("New profile"), systemImage: "plus")
                }
                .disabled(!feed.supported || feed.stale)
                .accessibilityIdentifier("fingerprints.new")
            }
        }
        .onChange(of: feed.supportsInsights) { _, enabled in
            if !enabled && tab == .insights { tab = .profiles }
        }
        .onAppear { feed.visible = true }
        .onDisappear { feed.visible = false }
        .onChange(of: app.retry) { _, _ in
            Task { await feed.refresh(forceLists: true) }
        }
        .task(id: runFilter) { await feed.updateRunFilter(runFilter) }
        .task(id: alertFilter) { await feed.updateAlertFilter(alertFilter) }
        .sheet(item: $sheet) { item in
            sheetView(item)
        }
        .confirmationDialog(
            confirmation?.title ?? tr("Delete"),
            isPresented: Binding(get: { confirmation != nil }, set: { if !$0 { confirmation = nil } }),
            titleVisibility: .visible,
            presenting: confirmation
        ) { item in
            Button(tr(item.isDelete ? "Delete" : "Remove credential"), role: .destructive) {
                Task { await confirm(item) }
            }
        } message: { item in
            Text(item.message)
        }
    }

    private func tabTitle(_ item: FingerprintTab) -> String {
        if item == .alerts && feed.pending > 0 {
            return "\(tr("Alerts")) (\(feed.pending))"
        }
        return item.title
    }

    @ViewBuilder private func sheetView(_ item: FingerprintSheet) -> some View {
        switch item {
        case .editor(let target):
            FingerprintEditor(feed: feed, existing: target.existing)
        case .runPlan(let profile):
            FingerprintRunPlanSheet(feed: feed, profile: profile)
        case .runDetail(let id):
            FingerprintRunDetailSheet(feed: feed, runId: id)
        case .schedule(let id):
            FingerprintScheduleSheet(feed: feed, profileId: id)
        case .reference(let id):
            FingerprintReferenceSheet(feed: feed, profileId: id)
        case .alert(let alert):
            FingerprintAlertDetailSheet(feed: feed, alert: alert)
        }
    }

    @MainActor
    private func confirm(_ item: FingerprintConfirmation) async {
        switch item {
        case .delete(let profile):
            do { _ = try await feed.deleteProfile(profile) } catch { }
        case .clearCredential(let profile):
            do { _ = try await feed.clearCredential(profile) } catch { }
        }
    }

    private func acknowledge(_ alert: Value) {
        guard !feed.busy, !feed.stale else { return }
        Task {
            do { _ = try await feed.acknowledge(alert) } catch { }
        }
    }

    private func showHistory(_ profile: Value) {
        tab = .runs
        var next = FingerprintRunFilter()
        next.profileId = profile.id
        runFilter = next
    }

    private func profileName(_ profileId: String, fallback: String = "") -> String {
        if let profile = feed.profiles.first(where: { $0.id == profileId }) {
            let name = profile["name"].text
            if !name.isEmpty { return name }
        }
        return fallback.isEmpty ? profileId : fallback
    }

    @ViewBuilder private var header: some View {
        if !feed.supported {
            if feed.discovered || !feed.message.isEmpty || !feed.refreshError.isEmpty || feed.stale {
                let errorText = !feed.message.isEmpty
                    ? feed.message
                    : (!feed.refreshError.isEmpty
                       ? feed.refreshError
                       : tr("Model fingerprints are not available on this Hub."))
                LoadError(message: errorText) {
                    Task { await feed.refresh(discover: true, forceLists: true) }
                }
            } else {
                ProgressView(tr("Loading"))
                    .frame(maxWidth: .infinity)
                    .padding()
            }
        } else {
            if feed.stale {
                Card {
                    HStack(alignment: .top) {
                        Label(feed.refreshError.isEmpty
                              ? tr("Showing last data. The Hub is unreachable.")
                              : feed.refreshError,
                              systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.orange)
                        Spacer()
                        Button(tr("Retry")) {
                            Task { await feed.refresh(forceLists: true) }
                        }
                        .buttonStyle(.bordered)
                    }
                    if feed.retryAfterSeconds > 0 {
                        Text(String(format: tr("Retry after %lld seconds."), Int64(feed.retryAfterSeconds)))
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                .accessibilityIdentifier("fingerprints.stale")
            }
            if !feed.message.isEmpty {
                Card {
                    HStack(alignment: .top) {
                        Label(feed.message, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.orange)
                        Spacer()
                        Button(tr("Clear")) { feed.dismissMessage() }
                            .buttonStyle(.bordered)
                    }
                }
                .accessibilityIdentifier("fingerprints.error")
            }
            if let banner = FingerprintPresentation.workerBanner(status: feed.status, options: feed.options) {
                Card {
                    Label(banner, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.secondary)
                }
                .accessibilityIdentifier("fingerprints.worker")
            }
            if feed.status != .null, feed.pending > 0 {
                Label(String(format: tr("%lld need attention"), Int64(feed.pending)),
                      systemImage: "bell.badge")
                    .font(.subheadline)
                    .foregroundStyle(.orange)
                    .accessibilityIdentifier("fingerprints.attention")
            }
        }
    }

    @ViewBuilder private var profilesSection: some View {
        if !feed.listsLoaded && feed.profiles.isEmpty {
            LoadError(message: feed.refreshError) {
                Task { await feed.refresh(forceLists: true) }
            }
        } else if feed.profiles.isEmpty {
            EmptyState(symbol: "point.3.connected.trianglepath.dotted",
                       message: "Create a profile to check the model reported by a service. Saving makes no requests.")
            Button {
                feed.dismissMessage()
                sheet = .editor(FingerprintEditorTarget(existing: .null))
            } label: {
                Label(tr("New profile"), systemImage: "plus")
            }
            .primaryAction()
            .disabled(!feed.supported || feed.stale)
        } else {
            if feed.loadingLists { ProgressView().frame(maxWidth: .infinity) }
            ForEach(feed.profiles, id: \.id) { profile in
                FingerprintProfileCard(
                    profile: profile,
                    feed: feed,
                    onRun: { sheet = .runPlan(profile) },
                    onEdit: {
                        feed.dismissMessage()
                        sheet = .editor(FingerprintEditorTarget(existing: profile))
                    },
                    onSchedule: { sheet = .schedule(profile.id) },
                    onReference: { sheet = .reference(profile.id) },
                    onHistory: { showHistory(profile) },
                    onDelete: { confirmation = .delete(profile) },
                    onClearCredential: { confirmation = .clearCredential(profile) },
                    onOpenRun: { sheet = .runDetail($0) }
                )
            }
        }
    }

    @ViewBuilder private var runsSection: some View {
        FingerprintFilterGrid {
            FingerprintFilterMenu(
                title: tr("Profile"), selection: $runFilter.profileId,
                options: feed.profiles.compactMap { profile in
                    let name = profile["name"].text
                    return profile.id.isEmpty ? nil : (profile.id, name.isEmpty ? profile.id : name)
                },
                identifier: "fp.filter.profile")
            FingerprintFilterMenu(
                title: tr("Source"), selection: $runFilter.source,
                options: [("manual", tr("Manual")), ("scheduled", tr("Scheduled"))],
                identifier: "fp.filter.source")
            FingerprintFilterMenu(
                title: tr("State"), selection: $runFilter.state,
                options: [("queued", tr("Queued")), ("running", tr("Running")),
                          ("completed", tr("Completed")), ("failed", tr("Failed")),
                          ("cancelled", tr("Cancelled")), ("interrupted", tr("Interrupted"))],
                identifier: "fp.filter.state")
            FingerprintFilterMenu(
                title: tr("Identity"), selection: $runFilter.identity,
                options: [("expected", tr("Matches expected")), ("accepted_alias", tr("Accepted alias")),
                          ("unexpected", tr("Unexpected reported name")), ("mixed", tr("Mixed reported names")),
                          ("unknown", tr("Unknown"))],
                identifier: "fp.filter.identity")
            FingerprintFilterMenu(
                title: tr("Behavior"), selection: $runFilter.behavior,
                options: [("not_requested", tr("Not checked")), ("no_reference", tr("No reference")),
                          ("inconclusive", tr("Inconclusive")), ("consistent", tr("Consistent with reference")),
                          ("drift_candidate", tr("Drift candidate"))],
                identifier: "fp.filter.behavior")
        }
        if !runFilter.isEmpty {
            Button(tr("Clear filters")) { runFilter = FingerprintRunFilter() }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("fp.filter.clear")
        }
        if !feed.listsLoaded && feed.runs.isEmpty {
            LoadError(message: feed.refreshError) {
                Task { await feed.refresh(forceLists: true) }
            }
        } else if feed.runs.isEmpty {
            EmptyState(symbol: "clock.arrow.circlepath", message: "No runs match these filters.")
        } else {
            if feed.loadingLists { ProgressView().frame(maxWidth: .infinity) }
            ForEach(feed.runs, id: \.id) { run in
                FingerprintRunRow(
                    run: run,
                    profileName: profileName(run["profileId"].text),
                    onOpen: { sheet = .runDetail(run.id) }
                )
            }
            if feed.runsNextCursor != nil {
                Button {
                    Task { await feed.loadMoreRuns() }
                } label: {
                    if feed.loadingMoreRuns {
                        ProgressView()
                    } else {
                        Label(tr("Load more"), systemImage: "arrow.down.circle")
                    }
                }
                .buttonStyle(.bordered)
                .disabled(feed.loadingMoreRuns)
                .accessibilityIdentifier("fp.runs.loadMore")
            }
        }
    }

    @ViewBuilder private var alertsSection: some View {
        ChoicePicker(title: tr("Status"), selection: $alertFilter.state) {
            Text(tr("Needs attention")).tag("open")
            Text(tr("Acknowledged")).tag("acknowledged")
            Text(tr("Resolved")).tag("resolved")
        }
        .accessibilityIdentifier("fingerprints.alertState")
        FingerprintFilterGrid {
            FingerprintFilterMenu(
                title: tr("Severity"), selection: $alertFilter.severity,
                options: [("warning", tr("Warning")), ("high", tr("High"))],
                identifier: "fp.alertFilter.severity")
            FingerprintFilterMenu(
                title: tr("Cause"), selection: $alertFilter.family,
                options: [("identity", tr("Identity")), ("behavior", tr("Behavior")),
                          ("availability", tr("Availability")), ("coverage", tr("Coverage")),
                          ("schedule", tr("Schedule")), ("configuration", tr("Configuration")),
                          ("destination", tr("Destination")), ("credential", tr("Credential"))],
                identifier: "fp.alertFilter.family")
            FingerprintFilterMenu(
                title: tr("Profile"), selection: $alertFilter.profileId,
                options: feed.profiles.compactMap { profile in
                    let name = profile["name"].text
                    return profile.id.isEmpty ? nil : (profile.id, name.isEmpty ? profile.id : name)
                },
                identifier: "fp.alertFilter.profile")
        }
        if !alertFilter.severity.isEmpty || !alertFilter.family.isEmpty || !alertFilter.profileId.isEmpty {
            Button(tr("Clear filters")) {
                var next = alertFilter
                next.severity = ""
                next.family = ""
                next.profileId = ""
                alertFilter = next
            }
            .buttonStyle(.bordered)
            .accessibilityIdentifier("fp.alertFilter.clear")
        }
        if !feed.listsLoaded && feed.alerts.isEmpty {
            LoadError(message: feed.refreshError) {
                Task { await feed.refresh(forceLists: true) }
            }
        } else if feed.alerts.isEmpty {
            EmptyState(symbol: "bell", message: alertFilter.state == "open"
                       ? "No alerts need attention."
                       : alertFilter.state == "acknowledged"
                       ? "No acknowledged alerts."
                       : "No resolved alerts.")
        } else {
            if feed.loadingLists { ProgressView().frame(maxWidth: .infinity) }
            ForEach(feed.alerts, id: \.id) { alert in
                FingerprintAlertCard(
                    alert: alert,
                    profileName: profileName(alert["profileId"].text, fallback: alert["profileName"].text),
                    feed: feed,
                    onDetails: { sheet = .alert(alert) },
                    onRun: { sheet = .runDetail($0) },
                    onAcknowledge: { acknowledge(alert) }
                )
            }
            if feed.alertsNextCursor != nil {
                Button {
                    Task { await feed.loadMoreAlerts() }
                } label: {
                    if feed.loadingMoreAlerts {
                        ProgressView()
                    } else {
                        Label(tr("Load more"), systemImage: "arrow.down.circle")
                    }
                }
                .buttonStyle(.bordered)
                .disabled(feed.loadingMoreAlerts)
                .accessibilityIdentifier("fp.alerts.loadMore")
            }
        }
    }
}

private struct FingerprintFilterGrid<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var type
    @ViewBuilder var content: () -> Content

    var body: some View {
        let columns = type.isAccessibilitySize
            ? [GridItem(.flexible(), alignment: .leading)]
            : [GridItem(.adaptive(minimum: 140), spacing: 8, alignment: .leading)]
        LazyVGrid(columns: columns, alignment: .leading, spacing: 8, content: content)
    }
}

private struct FingerprintFilterMenu: View {
    let title: String
    @Binding var selection: String
    let options: [(String, String)]
    let identifier: String

    private var current: String {
        if selection.isEmpty { return tr("All") }
        return options.first { $0.0 == selection }?.1 ?? selection
    }

    var body: some View {
        Menu {
            Picker(title, selection: $selection) {
                Text(tr("All")).tag("")
                ForEach(options, id: \.0) { option in
                    Text(option.1).tag(option.0)
                }
            }
        } label: {
            Label(String(format: tr("fp.filter.format"), title, current), systemImage: "line.3.horizontal.decrease.circle")
                .lineLimit(1)
        }
        .buttonStyle(.bordered)
        .accessibilityIdentifier(identifier)
    }
}

struct FingerprintProfileCard: View {
    let profile: Value
    let feed: FingerprintFeed
    let onRun: () -> Void
    let onEdit: () -> Void
    let onSchedule: () -> Void
    let onReference: () -> Void
    let onHistory: () -> Void
    let onDelete: () -> Void
    let onClearCredential: () -> Void
    let onOpenRun: (String) -> Void

    private var activeRunId: String { profile["activeRunId"].text }
    private var configured: Bool { profile["credentialConfigured"].yes }
    private var scheduleEnabled: Bool { profile["schedule"]["enabled"].yes }
    private var canRun: Bool {
        feed.ready && configured && activeRunId.isEmpty && !feed.busy
    }

    private var hostText: String {
        let raw = profile["baseUrl"].text
        if let host = URL(string: raw)?.host, !host.isEmpty { return host }
        return raw
    }

    private var summaryLine: String {
        let protocolName = FingerprintPresentation.protocolLabel(profile["protocol"].text)
        let recipe = FingerprintPresentation.recipeLabel(profile["recipe"]["id"].text)
        let preset = FingerprintPresentation.presetLabel(profile["recipe"]["preset"].text)
        let cap = Int(profile["recipe"]["outputCap"].count ?? 0)
        return "\(protocolName) · \(recipe) · \(preset) · " + String(format: tr("Output cap: %lld"), Int64(cap))
    }

    var body: some View {
        let skip = profile["schedule"]["lastSkip"].text
        let openCount = feed.openIncidentCount(profile)
        Card {
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline) {
                    Text(profile["name"].text.isEmpty ? tr("Profile") : profile["name"].text)
                        .font(.headline)
                        .lineLimit(1)
                    Spacer(minLength: 6)
                    if openCount > 0 {
                        Text(String(format: tr("%lld need attention"), Int64(openCount)))
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(.orange)
                    }
                }
                Text([hostText, summaryLine].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }
            VStack(alignment: .leading, spacing: 4) {
                LabeledContent(tr("Requested"), value: profile["requestedModel"].text)
                LabeledContent(tr("Expected"), value: profile["expectedModel"].text)
                LabeledContent(tr("Reported"), value: FingerprintPresentation.lastReported(profile))
                LabeledContent(tr("Identity"), value: FingerprintPresentation.profileIdentity(profile))
                LabeledContent(tr("Behavior"), value: FingerprintPresentation.profileBehavior(profile))
                LabeledContent(tr("Last check"), value: FingerprintPresentation.lastCheck(profile))
                LabeledContent(tr("Schedule"), value: FingerprintPresentation.scheduleSummary(profile))
            }
            .font(.subheadline)
            if !skip.isEmpty {
                Text(tr("Last scheduled slot skipped") + "：" + FingerprintPresentation.outcomeLabel(skip))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            if !activeRunId.isEmpty {
                Label(tr("A run is active. View it to follow progress or cancel."), systemImage: "arrow.triangle.2.circlepath")
                    .font(.caption)
            }
            if !configured {
                Label(tr("Add an API key before running checks."), systemImage: "key")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            HStack(spacing: 8) {
                Button {
                    if activeRunId.isEmpty { onRun() } else { onOpenRun(activeRunId) }
                } label: {
                    Label(activeRunId.isEmpty ? tr("Run now") : tr("View active run"),
                          systemImage: activeRunId.isEmpty ? "play.circle" : "arrow.triangle.2.circlepath")
                }
                .primaryAction()
                .disabled(activeRunId.isEmpty && !canRun)
                .accessibilityIdentifier("fp.profile.run." + profile.id)
                Button(scheduleEnabled ? tr("Pause schedule") : tr("Enable schedule")) { onSchedule() }
                    .accessibilityIdentifier("fp.profile.schedule." + profile.id)
                Menu {
                    Button(tr("Edit")) { onEdit() }
                        .accessibilityIdentifier("fp.profile.edit." + profile.id)
                    Button(tr("View history")) { onHistory() }
                        .accessibilityIdentifier("fp.profile.history." + profile.id)
                    Button(tr("Reference")) { onReference() }
                    Button(tr("Clear credential"), role: .destructive) { onClearCredential() }
                        .disabled(!configured || feed.stale || feed.busy)
                    Button(tr("Delete"), role: .destructive) { onDelete() }
                        .disabled(feed.stale || feed.busy)
                } label: {
                    Label(tr("More actions"), systemImage: "ellipsis.circle").labelStyle(.iconOnly)
                }
                .accessibilityIdentifier("fp.profile.more." + profile.id)
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("fp.profile." + profile.id)
    }
}

struct FingerprintRunRow: View {
    let run: Value
    let profileName: String
    let onOpen: () -> Void

    private var sent: Int { Int(run["sent"].count ?? 0) }
    private var planned: Int { Int(run["planned"].count ?? 0) }
    private var reported: String {
        FingerprintPresentation.runIsPending(run) && run["observed"].rows.isEmpty
            ? tr("Not checked") : FingerprintPresentation.reported(run["observed"])
    }

    var body: some View {
        Button(action: onOpen) {
            Card {
                HStack(alignment: .firstTextBaseline) {
                    Text(FingerprintPresentation.stateLabel(run["state"].text))
                        .font(.headline)
                    Spacer()
                    Text(FingerprintTime.local(run["queuedAt"].text))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                if !profileName.isEmpty {
                    Text(profileName)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                AdaptiveRow {
                    Text(FingerprintPresentation.sourceLabel(run["source"].text))
                        .font(.caption)
                    Text(String(format: tr("%lld of %lld calls sent"), Int64(sent), Int64(planned)))
                        .font(.caption)
                    Text(FingerprintPresentation.outcomeLabel(run["outcome"].text))
                        .font(.caption)
                }
                VStack(alignment: .leading, spacing: 4) {
                    LabeledContent(tr("Reported"), value: reported)
                    LabeledContent(tr("Identity"), value: FingerprintPresentation.runIdentity(run))
                    LabeledContent(tr("Behavior"), value: FingerprintPresentation.runBehavior(run))
                }
                if FingerprintPresentation.runIsPending(run) {
                    ProgressView(value: Double(sent), total: Double(max(planned, 1)))
                        .accessibilityLabel(tr("Progress"))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("fp.run." + run.id)
    }
}

struct FingerprintAlertCard: View {
    let alert: Value
    let profileName: String
    let feed: FingerprintFeed
    let onDetails: () -> Void
    let onRun: (String) -> Void
    let onAcknowledge: () -> Void

    private var severity: String { alert["severity"].text }
    private var state: String { alert["state"].text }
    private var supportingRun: String {
        let last = alert["lastRunId"].text
        if FingerprintID.isValid(last) { return last }
        let first = alert["firstRunId"].text
        if FingerprintID.isValid(first) { return first }
        return alert["runIds"].rows.map(\.text).first { FingerprintID.isValid($0) } ?? ""
    }
    private var severityColor: Color {
        severity == "high" ? .red : .orange
    }

    var body: some View {
        Card {
            HStack(alignment: .firstTextBaseline) {
                Label(FingerprintPresentation.severityLabel(severity),
                      systemImage: severity == "high" ? "exclamationmark.octagon.fill" : "exclamationmark.triangle.fill")
                    .foregroundStyle(severityColor)
                    .font(.subheadline.weight(.semibold))
                Spacer()
                Text(FingerprintPresentation.alertStateLabel(alert["state"].text))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Text(FingerprintPresentation.causeLabel(alert["cause"].text))
                .font(.headline)
            Text(profileName)
                .font(.subheadline)
                .foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 4) {
                LabeledContent(tr("Family"), value: FingerprintPresentation.familyLabel(alert["family"].text))
                LabeledContent(tr("First seen"), value: FingerprintTime.local(alert["firstSeen"].text))
                LabeledContent(tr("Last seen"), value: FingerprintTime.local(alert["lastSeen"].text))
                LabeledContent(tr("Occurrences"), value: "\(alert["occurrences"].count ?? 0)")
                LabeledContent(tr("Suggested action"), value: FingerprintPresentation.suggestedActionLabel(alert["suggestedAction"].text))
            }
            let reasons = alert["summary"]["reasonCodes"].rows.map { FingerprintPresentation.reasonCodeLabel($0.text) }.filter { !$0.isEmpty }
            if !reasons.isEmpty {
                Text(reasons.joined(separator: " · "))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            AdaptiveRow {
                Button(tr("Details")) { onDetails() }
                    .accessibilityIdentifier("fp.alert.details." + alert.id)
                if !supportingRun.isEmpty {
                    Button(tr("View supporting run")) { onRun(supportingRun) }
                        .accessibilityIdentifier("fp.alert.run." + alert.id)
                }
                if state == "open" {
                    Button(tr("Acknowledge")) { onAcknowledge() }
                        .primaryAction()
                        .disabled(feed.busy || feed.stale)
                        .accessibilityIdentifier("fp.alert.ack." + alert.id)
                }
            }
            .buttonStyle(.bordered)
        }
        .accessibilityIdentifier("fp.alert." + alert.id)
    }
}
