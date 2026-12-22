import SwiftUI

struct FingerprintRunPlanSheet: View {
    let feed: FingerprintFeed
    let profile: Value
    @Environment(\.dismiss) private var dismiss
    @State private var operationId: String?
    @State private var reviewed = false
    @State private var acceptedRunId: String?
    @State private var running = false
    @State private var error = ""
    @State private var note = ""
    @State private var ambiguous = false
    @State private var previousPlanVersion = ""
    @State private var planChecked = false

    private var recipeId: String { profile["recipe"]["id"].text }
    private var outputCap: Int { Int(profile["recipe"]["outputCap"].count ?? 0) }
    private var requests: Int { FingerprintRecipe.requests(recipeId, options: feed.options) }
    private var outputUnits: Int { requests * max(0, outputCap) }
    private var isComparison: Bool { recipeId == FingerprintRecipe.comparison }
    private var latestPlanVersion: String {
        let row = feed.runs.first { $0["profileId"].text == profile.id && !$0["planVersion"].text.isEmpty }
        return row?.first("planVersion") ?? ""
    }
    private var planChanged: Bool {
        let latest = previousPlanVersion.isEmpty ? latestPlanVersion : previousPlanVersion
        return !latest.isEmpty && latest != profile["planVersion"].text
    }
    private var requiresReview: Bool { isComparison || planChanged }
    private var liveProfile: Value {
        feed.profiles.first { $0.id == profile.id } ?? .null
    }
    private var outdated: Bool { !FingerprintJSON.matchesReviewedProfile(profile, current: liveProfile) }
    private var activeRunId: String { liveProfile["activeRunId"].text }
    private var configured: Bool { profile["credentialConfigured"].yes }
    private var canRun: Bool {
        feed.ready && configured && !outdated && planChecked && !running && !feed.busy && activeRunId.isEmpty &&
            (!requiresReview || reviewed)
    }
    private var destination: String? {
        let path = FingerprintProtocol(rawValue: profile["protocol"].text)?.path ?? FingerprintProtocol.chat.path
        return FingerprintBaseURL.resolved(base: profile["baseUrl"].text, path: path)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let acceptedRunId {
                        FingerprintRunDetailBody(feed: feed, runId: acceptedRunId)
                    } else {
                        planContent
                    }
                }
                .padding()
                .frame(maxWidth: 720)
                .frame(maxWidth: .infinity)
            }
            .background(Color(uiColor: .systemGroupedBackground))
            .navigationTitle(tr(acceptedRunId == nil ? "Run now" : "Run progress"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(tr("Done")) { dismiss() }
                        .accessibilityIdentifier("fp.runPlan.done")
                }
            }
        }
        .interactiveDismissDisabled(running)
        .task(id: profile.id) { await checkPlan() }
    }

    @ViewBuilder private var planContent: some View {
        Card {
            Text(profile["name"].text.isEmpty ? tr("Profile") : profile["name"].text)
                .font(.headline)
            if let destination {
                Text(destination)
                    .font(.footnote.monospaced())
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
            }
            Text(FingerprintPresentation.planText(requests: requests, outputUnits: outputUnits))
                .font(.headline)
            LabeledContent(tr("Requested"), value: profile["requestedModel"].text)
            LabeledContent(tr("Expected"), value: profile["expectedModel"].text)
            LabeledContent(tr("Check"), value: FingerprintPresentation.recipeLabel(recipeId))
            LabeledContent(tr("Output cap per call"), value: outputCap.formatted())
            LabeledContent(tr("Reported"), value: tr("Unknown"))
        }
        if requiresReview {
            Card {
                Label(isComparison
                      ? tr("Comparison checks send 8 calls and compare behavior only after a reference is pinned.")
                      : tr("The plan changed since the last run."),
                      systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.orange)
                if planChanged {
                    Text(tr("Review the new request count and output ceiling before running."))
                        .font(.footnote)
                }
                if reviewed {
                    Label(tr("Plan reviewed"), systemImage: "checkmark.circle")
                } else {
                    Button {
                        reviewed = true
                    } label: {
                        Label(tr("Review plan"), systemImage: "doc.text.magnifyingglass")
                    }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("fp.runPlan.review")
                }
            }
        }
        if outdated {
            Label(tr("Changed on Hub. Reload before saving."), systemImage: "exclamationmark.triangle")
                .foregroundStyle(.orange)
        } else if !configured {
            Label(tr("Add an API key before running checks."), systemImage: "key")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
        if !activeRunId.isEmpty {
            Card {
                Label(tr("A run is already active for this profile."), systemImage: "arrow.triangle.2.circlepath")
                Button(tr("View active run")) {
                    acceptedRunId = activeRunId
                    error = ""
                }
                .buttonStyle(.bordered)
                .accessibilityIdentifier("fp.runPlan.join")
            }
        }
        if ambiguous {
            Card {
                Label(tr("Outcome unknown. Check the run by operation before trying again."),
                      systemImage: "questionmark.circle")
                    .foregroundStyle(.orange)
                Text(tr("Retrying reuses the same operation ID, so the Hub returns the original run if it was accepted."))
                    .font(.footnote)
                Button(tr("Check result")) { reconcile() }
                    .buttonStyle(.bordered)
                    .disabled(running)
                    .accessibilityIdentifier("fp.runPlan.reconcile")
            }
        }
        if !note.isEmpty {
            Label(note, systemImage: "info.circle")
                .font(.footnote)
                .accessibilityIdentifier("fp.runPlan.note")
        }
        if !error.isEmpty {
            Label(error, systemImage: "exclamationmark.triangle")
                .foregroundStyle(.orange)
                .accessibilityIdentifier("fp.runPlan.error")
        }
        Button {
            start()
        } label: {
            HStack {
                if running { ProgressView() }
                Text(running ? tr("Starting") : tr("Run now")).font(.headline)
            }
            .frame(maxWidth: .infinity)
        }
        .controlSize(.large)
        .primaryAction()
        .disabled(!canRun)
        .accessibilityIdentifier("fp.runPlan.run")
        Text(tr("One explicit Run action authorizes this plan only. Closing the sheet does not cancel a run."))
            .font(.footnote)
            .foregroundStyle(.secondary)
    }

    @MainActor
    private func start() {
        guard canRun else { return }
        let operation = operationId ?? FingerprintID.fresh()
        operationId = operation
        running = true
        error = ""
        note = ""
        ambiguous = false
        Task {
            defer { running = false }
            do {
                let doc = try await feed.runNow(profile, operationId: operation)
                let target = doc["runId"].text
                guard FingerprintID.isValid(target) else { throw Failure.invalid }
                acceptedRunId = target
                operationId = nil
            } catch {
                if Task.isCancelled { return }
                if error is CancellationError || FingerprintFeed.isAmbiguous(error) {
                    ambiguous = true
                    self.error = tr("Outcome unknown. Check the run by operation before trying again.")
                } else if let issue = error as? FingerprintIssue {
                    operationId = nil
                    if issue.code == .alreadyActive, let runId = issue.runId {
                        acceptedRunId = runId
                        note = tr("A run was already active. Showing that run instead of starting a duplicate.")
                    } else {
                        self.error = issue.localizedDescription
                    }
                } else {
                    operationId = nil
                    self.error = FingerprintFeed.describe(error)
                }
            }
        }
    }

    @MainActor
    private func checkPlan() async {
        guard !planChecked else { return }
        do {
            if let row = try await feed.latestRun(profileId: profile.id) {
                previousPlanVersion = row["planVersion"].text
            }
        } catch {
            // Fall back to the loaded run list; the Hub still validates the plan.
        }
        planChecked = true
    }

    @MainActor
    private func reconcile() {
        guard let operation = operationId, !running, !feed.busy else { return }
        running = true
        error = ""
        note = ""
        Task {
            defer { running = false }
            do {
                let rows = try await feed.reconcileRun(operationId: operation)
                if let row = rows.first(where: { $0["profileId"].text == profile.id && $0["operationId"].text == operation }) {
                    acceptedRunId = row.id
                    operationId = nil
                    ambiguous = false
                } else {
                    note = tr("No run found for this operation yet. Wait before trying again.")
                }
            } catch {
                if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
            }
        }
    }
}

struct FingerprintRunDetailSheet: View {
    let feed: FingerprintFeed
    let runId: String
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                FingerprintRunDetailBody(feed: feed, runId: runId)
                    .padding()
                    .frame(maxWidth: 720)
                    .frame(maxWidth: .infinity)
            }
            .background(Color(uiColor: .systemGroupedBackground))
            .navigationTitle(tr("Run detail"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(tr("Done")) { dismiss() }
                }
            }
        }
    }
}

struct FingerprintRunDetailBody: View {
    let feed: FingerprintFeed
    let runId: String
    @Environment(\.scenePhase) private var phase
    @State private var detail = Value.null
    @State private var error = ""
    @State private var cancelling = false
    @State private var note = ""
    @State private var showReference = false

    private var run: Value { detail["run"] }
    private var samples: [Value] { detail["samples"].rows }
    private var state: String { run["state"].text }
    private var active: Bool { ["queued", "running"].contains(state) }
    private var profileId: String { run["profileId"].text }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            if detail == .null {
                if error.isEmpty {
                    ProgressView(tr("Loading"))
                        .frame(maxWidth: .infinity)
                        .padding()
                } else {
                    LoadError(message: error) {
                        Task { await refreshOnce() }
                    }
                }
            } else {
                runCard
                samplesCard
            }
            if !note.isEmpty {
                Label(note, systemImage: "info.circle")
                    .font(.footnote)
                    .accessibilityIdentifier("fp.run.note")
            }
            if !error.isEmpty && detail != .null {
                Label(error, systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.orange)
                    .accessibilityIdentifier("fp.run.error")
            }
        }
        .task(id: phase == .active && feed.supported ? runId : nil) {
            if phase == .active && feed.supported { await poll() }
        }
        .sheet(isPresented: $showReference) {
            if FingerprintID.isValid(profileId) {
                FingerprintReferenceSheet(feed: feed, profileId: profileId)
            }
        }
    }

    @ViewBuilder private var runCard: some View {
        Card {
            HStack(alignment: .firstTextBaseline) {
                Text(FingerprintPresentation.stateLabel(state))
                    .font(.headline)
                Spacer()
                Text(FingerprintPresentation.sourceLabel(run["source"].text))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            if active {
                let sent = Int(run["sent"].count ?? 0)
                let planned = Int(run["planned"].count ?? 0)
                ProgressView(value: Double(sent), total: Double(max(planned, 1)))
                    .accessibilityLabel(tr("Progress"))
                Text(String(format: tr("%lld of %lld calls sent"), Int64(sent), Int64(planned)) + " · " +
                     String(format: tr("%lld valid"), Int64(run["valid"].count ?? 0)))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            LabeledContent(tr("Outcome"), value: FingerprintPresentation.outcomeLabel(run["outcome"].text))
            let errorCode = run["errorCode"].text
            if !errorCode.isEmpty {
                LabeledContent(tr("Error"), value: errorCode)
            }
            LabeledContent(tr("Requested"), value: run["requestedModel"].text)
            LabeledContent(tr("Expected"), value: run["expectedModel"].text)
            LabeledContent(tr("Reported"), value: reportValue)
            LabeledContent(tr("Identity"), value: FingerprintPresentation.runIdentity(run))
            LabeledContent(tr("Behavior"), value: FingerprintPresentation.runBehavior(run))
            let aliases = run["acceptedAliases"].rows.map(\.text).filter { !$0.isEmpty }
            if !aliases.isEmpty {
                LabeledContent(tr("Accepted aliases"), value: aliases.joined(separator: ", "))
            }
            let reasons = run["reasonCodes"].rows.map(\.text).filter { !$0.isEmpty }
            if !reasons.isEmpty {
                Text(tr("Reason codes") + ": " + reasons.joined(separator: ", "))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            if let changed = FingerprintPresentation.changedTasksText(run) {
                Label(changed, systemImage: "arrow.left.arrow.right")
                    .font(.footnote)
            }
            let comparable = run["comparable"].count
            if comparable != nil {
                LabeledContent(tr("Stable reference answers"), value: "\(comparable ?? 0)")
            }
            LabeledContent(tr("Reference"), value: run["referenceId"].text.isEmpty ? tr("No reference") : run["referenceId"].text)
            LabeledContent(tr("Output cap per call"), value: Int(run["recipe"]["outputCap"].count ?? 0).formatted())
            LabeledContent(tr("Cost bounds"), value: FingerprintPresentation.costBoundsText(run["costBounds"]))
            if let duration = FingerprintPresentation.duration(run: run) {
                LabeledContent(tr("Duration"), value: duration)
            }
            LabeledContent(tr("Queued"), value: FingerprintTime.local(run["queuedAt"].text))
            if !run["startedAt"].text.isEmpty {
                LabeledContent(tr("Started"), value: FingerprintTime.local(run["startedAt"].text))
            }
            if !run["finishedAt"].text.isEmpty {
                LabeledContent(tr("Finished"), value: FingerprintTime.local(run["finishedAt"].text))
            }
            LabeledContent(tr("Input"), value: FingerprintPresentation.usageText(run["usage"], key: "input"))
            LabeledContent(tr("Output"), value: FingerprintPresentation.usageText(run["usage"], key: "output"))
            LabeledContent(tr("Reasoning"), value: FingerprintPresentation.usageText(run["usage"], key: "reasoning"))
            AdaptiveRow {
                if active {
                    Button(tr("Cancel run"), role: .destructive) {
                        cancelRun()
                    }
                    .disabled(cancelling || feed.busy)
                    .accessibilityIdentifier("fp.run.cancel")
                }
                if FingerprintID.isValid(profileId) {
                    Button(tr("Manage reference")) { showReference = true }
                        .accessibilityIdentifier("fp.run.reference")
                }
            }
            .buttonStyle(.bordered)
        }
        .accessibilityIdentifier("fp.run.detail")
    }

    private var reportValue: String {
        if FingerprintPresentation.runIsPending(run) && run["observed"].rows.isEmpty {
            return tr("Not checked")
        }
        return FingerprintPresentation.reported(run["observed"])
    }

    @ViewBuilder private var samplesCard: some View {
        Card(tr("Sample summaries")) {
            if detail["samplesExpired"].yes {
                Label(tr("Sample details have expired; the summary is retained."),
                      systemImage: "clock.badge.exclamationmark")
                    .font(.footnote)
                    .foregroundStyle(.orange)
                    .accessibilityIdentifier("fp.run.samplesExpired")
            }
            if samples.isEmpty {
                Text(tr(active ? "No samples yet." : "No sample details."))
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(Array(samples.enumerated()), id: \.offset) { index, sample in
                    sampleRow(sample)
                    if index < samples.count - 1 { Divider() }
                }
            }
        }
    }

    @ViewBuilder private func sampleRow(_ sample: Value) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            AdaptiveRow {
                Text(String(format: tr("Task %lld"), Int64(sample["ordinal"].count ?? 0) + 1))
                    .font(.subheadline.weight(.semibold))
                if !sample["taskId"].text.isEmpty {
                    Text(sample["taskId"].text)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Text(FingerprintPresentation.stateLabel(sample["state"].text))
                    .font(.caption)
            }
            let model = sample["model"].text
            Text(tr("Reported") + ": " + (model.isEmpty ? tr("Unknown") : model))
                .font(.caption)
            if !sample["outcome"].text.isEmpty {
                Text(tr("Outcome") + ": " + FingerprintPresentation.outcomeLabel(sample["outcome"].text))
                    .font(.caption)
            }
            if !sample["errorCode"].text.isEmpty {
                Text(tr("Error") + ": " + sample["errorCode"].text)
                    .font(.caption)
            }
            if !sample["finishReason"].text.isEmpty {
                Text(tr("Finish reason") + ": " + sample["finishReason"].text)
                    .font(.caption)
            }
            if !sample["choice"].text.isEmpty {
                Text(tr("Choice") + ": " + sample["choice"].text)
                    .font(.caption)
            }
            let input = sample["inputUnits"].count
            let output = sample["outputUnits"].count
            let reasoning = sample["reasoningUnits"].count
            if input != nil || output != nil || reasoning != nil {
                Text(sampleUsageText(input: input, output: output, reasoning: reasoning))
                    .font(.caption)
            }
            if let elapsed = sample["elapsedMs"].count {
                Text(String(format: tr("Elapsed: %lld ms"), elapsed))
                    .font(.caption)
            }
            if !sample["sentAt"].text.isEmpty {
                Text(tr("Sent") + ": " + FingerprintTime.local(sample["sentAt"].text))
                    .font(.caption)
            }
        }
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func sampleUsageText(input: Int64?, output: Int64?, reasoning: Int64?) -> String {
        let inputText = input.map { String($0) } ?? tr("Unknown")
        let outputText = output.map { String($0) } ?? tr("Unknown")
        let reasoningText = reasoning.map { String($0) } ?? tr("Unknown")
        return String(format: tr("Input: %@ · Output: %@ · Reasoning: %@"),
                      inputText, outputText, reasoningText)
    }

    private func poll() async {
        let started = Date.now
        var wasActive = false
        var backoff = 0
        while !Task.isCancelled {
            do {
                let doc = try await feed.detail(runId)
                guard !Task.isCancelled else { return }
                detail = doc
                backoff = 0
                error = ""
                let currentState = doc["run"]["state"].text
                if !["queued", "running"].contains(currentState) {
                    if wasActive {
                        _ = await feed.refresh(forceLists: true)
                    }
                    return
                }
                wasActive = true
            } catch {
                if Task.isCancelled { return }
                self.error = FingerprintFeed.describe(error)
                if FingerprintFeed.isAuthFailure(error) || (error as? FingerprintIssue)?.code == .notFound {
                    return
                }
                backoff = FingerprintCadence.nextBackoff(previous: backoff, retryAfter: FingerprintFeed.retrySeconds(error))
            }
            let interval = max(TimeInterval(backoff), FingerprintCadence.runDetailInterval(elapsed: Date.now.timeIntervalSince(started)))
            try? await Task.sleep(for: .seconds(interval))
        }
    }

    @MainActor
    private func refreshOnce() async {
        do {
            detail = try await feed.detail(runId)
            error = ""
        } catch {
            if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
        }
    }

    @MainActor
    private func cancelRun() {
        guard active, !cancelling, !feed.busy else { return }
        cancelling = true
        note = ""
        error = ""
        Task {
            defer { cancelling = false }
            do {
                _ = try await feed.cancelRun(runId)
                note = tr("Cancellation requested. Requests already accepted may still bill.")
                await refreshOnce()
            } catch {
                if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
            }
        }
    }
}

struct FingerprintScheduleSheet: View {
    let feed: FingerprintFeed
    let profileId: String
    @Environment(\.dismiss) private var dismiss
    @State private var reviewedProfile = Value.null
    @State private var wantEnabled = false
    @State private var initialized = false
    @State private var interval = 1440
    @State private var busy = false
    @State private var error = ""
    @State private var notice = ""
    @State private var serverTime = ""

    private var profile: Value {
        feed.profiles.first { $0.id == profileId } ?? (feed.listsLoaded ? .null : reviewedProfile)
    }
    private var outdated: Bool { !FingerprintJSON.matchesReviewedProfile(reviewedProfile, current: profile) }
    private var schedule: Value { profile["schedule"] }
    private var enabled: Bool { schedule["enabled"].yes }
    private var blockedReason: String { profile["scheduleBlockedReason"].text }
    private var manualBlocked: Bool { profile["manualCheckReady"] == .flag(false) }
    private var recipeId: String { profile["recipe"]["id"].text }
    private var outputCap: Int { Int(profile["recipe"]["outputCap"].count ?? 0) }
    private var intervals: [Int] {
        let values = feed.options["intervalsMinutes"].rows.compactMap(\.count).map { Int($0) }
            .filter { FingerprintRecipe.intervals.contains($0) }
        return values.isEmpty ? FingerprintRecipe.intervals : values
    }
    private var acceptedPlan: String? {
        FingerprintSchedule.acceptedPlanVersion(profile, intervalMinutes: interval)
    }
    private var cost: FingerprintSchedule.Cost {
        FingerprintSchedule.cost(profile: profile, intervalMinutes: interval, options: feed.options)
    }
    private var currentInterval: Int {
        Int(schedule["intervalMinutes"].count ?? 1440)
    }
    private var nextDate: Date? { FingerprintSchedule.nextDate(profile) }
    private var canEnable: Bool {
        initialized && !outdated && profile["activeRunId"].text.isEmpty &&
            blockedReason.isEmpty && !manualBlocked && feed.ready && acceptedPlan != nil &&
            !busy && !feed.busy && feed.supported && !feed.stale
    }
    private var canPause: Bool {
        initialized && !outdated && enabled && !busy && !feed.busy && feed.supported && !feed.stale
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle(tr("Enable scheduled checks"), isOn: Binding(
                        get: { wantEnabled },
                        set: { wantEnabled = $0 }
                    ))
                    .disabled(busy || feed.busy || feed.stale)
                    .accessibilityIdentifier("fp.schedule.toggle")
                    LabeledContent(tr("Current schedule"), value: FingerprintPresentation.scheduleSummary(profile))
                } header: {
                    Text(tr("Schedule"))
                } footer: {
                    Text(tr("The Hub keeps running when this app is closed."))
                }

                if initialized && outdated {
                    Label(tr("Changed on Hub. Reload before saving."), systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.orange)
                } else if !blockedReason.isEmpty || manualBlocked {
                    Section {
                        Label(FingerprintPresentation.repairHint(
                            blockedReason.isEmpty ? "manual_check_required" : blockedReason),
                              systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.orange)
                    } header: {
                        Text(tr("Prerequisite"))
                    } footer: {
                        Text(tr("Schedules stay off until the blocked prerequisite is repaired."))
                    }
                }

                if enabled && wantEnabled {
                    Section {
                        Picker(tr("Interval"), selection: $interval) {
                            ForEach(intervals, id: \.self) { minutes in
                                Text(FingerprintSchedule.intervalLabel(minutes)).tag(minutes)
                            }
                        }
                        .disabled(busy || feed.busy)
                        planPreview
                    } header: {
                        Text(tr("Plan"))
                    } footer: {
                        if interval != currentInterval {
                            Text(tr("Changing the interval requires new consent for the selected plan."))
                        }
                    }
                    if interval != currentInterval {
                        Section {
                            Button {
                                Task { await enable() }
                            } label: {
                                Label(tr("Update schedule"), systemImage: "checkmark.circle")
                            }
                            .disabled(!canEnable)
                            .accessibilityIdentifier("fp.schedule.update")
                        }
                    }
                    Section {
                        Button(tr("Pause schedule"), role: .destructive) {
                            Task { await pause() }
                        }
                        .disabled(!canPause)
                        .accessibilityIdentifier("fp.schedule.pause")
                    } footer: {
                        Text(tr("Pausing keeps schedule consent off until you enable it again. The Hub keeps running when this app is closed."))
                    }
                } else if enabled && !wantEnabled {
                    Section {
                        Label(tr("Turning off the switch pauses scheduled checks."), systemImage: "pause.circle")
                        Button(tr("Pause schedule"), role: .destructive) {
                            Task { await pause() }
                        }
                        .disabled(!canPause)
                        .accessibilityIdentifier("fp.schedule.pause")
                    } header: {
                        Text(tr("Pause"))
                    } footer: {
                        Text(tr("Pausing cancels only scheduled work. Already accepted requests may still bill."))
                    }
                } else if wantEnabled {
                    Section {
                        Picker(tr("Interval"), selection: $interval) {
                            ForEach(intervals, id: \.self) { minutes in
                                Text(FingerprintSchedule.intervalLabel(minutes)).tag(minutes)
                            }
                        }
                        .disabled(busy || feed.busy)
                        planPreview
                    } header: {
                        Text(tr("Plan"))
                    } footer: {
                        Text(tr("The first check is scheduled one interval after enabling. The Hub keeps running when this app is closed."))
                    }
                    Section {
                        Button {
                            Task { await enable() }
                        } label: {
                            Label(tr("Enable schedule"), systemImage: "checkmark.circle")
                        }
                        .disabled(!canEnable)
                        .accessibilityIdentifier("fp.schedule.enable")
                    } footer: {
                        Text(tr("Alerts appear only in this app's inbox while it is open. Schedules share rolling budgets with other profiles on the same route and Hub; other enabled schedules may use capacity first."))
                    }
                } else {
                    Section {
                        Text(tr("Scheduled checks are off for this profile. Turn on the switch to review interval, cost and consent."))
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }

                if let nextDate {
                    Section(tr("Next check")) {
                        LabeledContent(tr("Local"), value: FingerprintTime.local(nextDate))
                        LabeledContent(tr("UTC"), value: FingerprintTime.utc(nextDate))
                    }
                } else {
                    Section(tr("Next check")) {
                        Text(tr("Not scheduled"))
                            .foregroundStyle(.secondary)
                    }
                }
                if !serverTime.isEmpty {
                    Section(tr("Hub time")) {
                        LabeledContent(tr("Local"), value: FingerprintTime.local(serverTime))
                        LabeledContent(tr("UTC"), value: FingerprintTime.utc(serverTime))
                    }
                }
                Section {
                    Label(tr("The Hub keeps running when this app is closed."), systemImage: "server.rack")
                    Text(tr("Alerts appear only in this app's inbox while it is open. Schedules share rolling budgets with other profiles on the same route and Hub; other enabled schedules may use capacity first."))
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                } header: {
                    Text(tr("Good to know"))
                }
                if !notice.isEmpty {
                    Section {
                        Label(notice, systemImage: "checkmark.circle")
                            .accessibilityIdentifier("fp.schedule.notice")
                    }
                }
                if !error.isEmpty {
                    Section {
                        Label(error, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.orange)
                            .accessibilityIdentifier("fp.schedule.error")
                    }
                }
            }
            .navigationTitle(tr("Schedule"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(tr("Done")) { dismiss() }
                }
            }
            .task(id: profileId) { await load() }
            .onChange(of: enabled) { _, value in
                if initialized { wantEnabled = value }
            }
            .onChange(of: currentInterval) { _, _ in
                if !wantEnabled { interval = intervals.contains(currentInterval) ? currentInterval : (intervals.first ?? 1440) }
            }
            .disabled(busy)
        }
    }

    @ViewBuilder private var planPreview: some View {
        VStack(alignment: .leading, spacing: 8) {
            LabeledContent(tr("Interval"), value: FingerprintSchedule.intervalLabel(interval))
            if acceptedPlan == nil {
                Label(tr("Plan unavailable. Refresh the profile before enabling."),
                      systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.orange)
            } else {
                Label(tr("Plan ready"), systemImage: "checkmark.seal")
                    .foregroundStyle(.secondary)
            }
            Text(eachCheckText)
                .font(.footnote)
            Text(perDayText)
                .font(.footnote)
            Text(tr("Worst-case ceilings only. Actual provider usage and prices can be higher. Schedules share rolling budgets with other profiles on the same route and Hub."))
                .font(.caption)
                .foregroundStyle(.secondary)
            if enabled && interval != currentInterval {
                Text(tr("Changing the interval requires new consent for the selected plan."))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
    }

    private var eachCheckText: String {
        let units = cost.outputUnitsPerRun.formatted()
        if cost.requestsPerRun == 1 {
            return String(format: tr("Each check: 1 request · up to %@ output units"), units)
        }
        return String(format: tr("Each check: %@ requests · up to %@ output units"),
                      cost.requestsPerRun.formatted(), units)
    }

    private var perDayText: String {
        let units = cost.outputUnitsPerDay.formatted()
        if cost.requestsPerDay == 1 {
            return String(format: tr("Worst case per 24 hours: 1 request · up to %@ output units"), units)
        }
        return String(format: tr("Worst case per 24 hours: %@ requests · up to %@ output units"),
                      cost.requestsPerDay.formatted(), units)
    }

    @MainActor
    private func load() async {
        if profile == .null {
            do {
                reviewedProfile = try await feed.fetchProfile(profileId)
            } catch {
                if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
            }
        }
        guard !initialized, profile != .null else { return }
        reviewedProfile = profile
        initialized = true
        wantEnabled = profile["schedule"]["enabled"].yes
        let saved = Int(profile["schedule"]["intervalMinutes"].count ?? 1440)
        interval = intervals.contains(saved) ? saved : (intervals.first ?? 1440)
    }

    @MainActor
    private func enable() async {
        guard canEnable, let plan = acceptedPlan else { return }
        busy = true
        error = ""
        notice = ""
        serverTime = ""
        defer { busy = false }
        do {
            let doc = try await feed.setSchedule(reviewedProfile, enabled: true,
                                                 intervalMinutes: interval, acceptedPlanVersion: plan)
            reviewedProfile = doc["profile"]
            serverTime = doc["serverTime"].text
            wantEnabled = true
            notice = tr("Schedule enabled.")
        } catch {
            if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
        }
    }

    @MainActor
    private func pause() async {
        guard canPause else { return }
        busy = true
        error = ""
        notice = ""
        serverTime = ""
        defer { busy = false }
        do {
            let doc = try await feed.setSchedule(reviewedProfile, enabled: false)
            reviewedProfile = doc["profile"]
            serverTime = doc["serverTime"].text
            wantEnabled = false
            notice = tr("Schedule paused.")
        } catch {
            if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
        }
    }
}

struct FingerprintReferenceSheet: View {
    let feed: FingerprintFeed
    let profileId: String
    @Environment(\.dismiss) private var dismiss
    @State private var profile = Value.null
    @State private var candidates = [Value]()
    @State private var selected = Set<String>()
    @State private var loading = false
    @State private var busy = false
    @State private var error = ""
    @State private var notice = ""
    @State private var reference = Value.null

    private var referenceId: String { profile["referenceId"].text }
    private var canPin: Bool {
        selected.count == 2 && !busy && !feed.busy && feed.supported && !feed.stale && profile != .null
    }
    private var canRetire: Bool {
        !referenceId.isEmpty && !busy && !feed.busy && feed.supported && !feed.stale && profile != .null
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent(tr("Reference"), value: referenceId.isEmpty ? tr("No reference") : referenceId)
                    if reference != .null {
                        let sourceIds = reference["sourceRunIds"].rows.map(\.text)
                        if !sourceIds.isEmpty {
                            LabeledContent(tr("Source runs"), value: sourceIds.joined(separator: ", "))
                        }
                        if !reference["recipeVersion"].text.isEmpty {
                            LabeledContent(tr("Recipe version"), value: reference["recipeVersion"].text)
                        }
                        if !reference["evaluatorVersion"].text.isEmpty {
                            LabeledContent(tr("Evaluator version"), value: reference["evaluatorVersion"].text)
                        }
                        if !reference["createdAt"].text.isEmpty {
                            LabeledContent(tr("Created"), value: FingerprintTime.local(reference["createdAt"].text))
                        }
                    }
                } header: {
                    Text(tr("Pinned reference"))
                } footer: {
                    Text(tr("Pinning compares exactly two eligible completed manual comparison runs. It does not call the provider."))
                }

                Section {
                    if loading {
                        ProgressView(tr("Loading"))
                    } else if candidates.isEmpty {
                        Text(tr("No eligible completed manual comparison runs."))
                            .foregroundStyle(.secondary)
                    } else {
                        ForEach(candidates, id: \.id) { run in
                            candidateRow(run)
                        }
                    }
                } header: {
                    Text(String(format: tr("Eligible runs (%lld)"), Int64(selected.count)))
                } footer: {
                    Text(tr("Select exactly two runs from the same evidence revision and reference lineage."))
                }

                Section {
                    Button {
                        Task { await pin() }
                    } label: {
                        Label(tr("Pin reference"), systemImage: "pin")
                    }
                    .disabled(!canPin)
                    .accessibilityIdentifier("fp.reference.pin")
                    if !referenceId.isEmpty {
                        Button(tr("Retire reference"), role: .destructive) {
                            Task { await retire() }
                        }
                        .disabled(!canRetire)
                        .accessibilityIdentifier("fp.reference.retire")
                    }
                }

                if !notice.isEmpty {
                    Section {
                        Label(notice, systemImage: "checkmark.circle")
                            .accessibilityIdentifier("fp.reference.notice")
                    }
                }
                if !error.isEmpty {
                    Section {
                        Label(error, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.orange)
                            .accessibilityIdentifier("fp.reference.error")
                    }
                }
            }
            .navigationTitle(tr("Reference"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(tr("Done")) { dismiss() }
                }
            }
            .task(id: profileId) { await load() }
            .disabled(busy)
        }
    }

    @ViewBuilder private func candidateRow(_ run: Value) -> some View {
        let isSelected = selected.contains(run.id)
        let full = selected.count >= 2 && !isSelected
        Button {
            if isSelected { selected.remove(run.id) }
            else if selected.count < 2 { selected.insert(run.id) }
        } label: {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle(isSelected ? Color.accentColor : .secondary)
                VStack(alignment: .leading, spacing: 3) {
                    Text(FingerprintTime.local(run["queuedAt"].text))
                        .font(.subheadline.weight(.semibold))
                    Text(FingerprintPresentation.runIdentity(run) + " · " + FingerprintPresentation.runBehavior(run))
                        .font(.caption)
                    if let changed = FingerprintPresentation.changedTasksText(run) {
                        Text(changed).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(.plain)
        .disabled(full || busy)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .accessibilityIdentifier("fp.reference.run." + run.id)
    }

    @MainActor
    private func load() async {
        loading = true
        error = ""
        defer { loading = false }
        do {
            async let profileValue = feed.fetchProfile(profileId)
            async let listed = feed.referenceCandidates(profileId: profileId)
            let (current, rows) = try await (profileValue, listed)
            profile = current
            candidates = rows.filter { FingerprintPresentation.matchesReferenceLineage($0, profile: current) }
            selected = selected.filter { id in candidates.contains { $0.id == id } }
        } catch {
            if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
        }
    }

    @MainActor
    private func pin() async {
        guard canPin else { return }
        busy = true
        error = ""
        notice = ""
        defer { busy = false }
        do {
            let doc = try await feed.setReference(profile, runIds: Array(selected))
            if doc["profile"] != .null { profile = doc["profile"] }
            reference = doc["reference"]
            selected = []
            await load()
            notice = tr("Reference pinned.")
        } catch {
            if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
        }
    }

    @MainActor
    private func retire() async {
        guard canRetire else { return }
        busy = true
        error = ""
        notice = ""
        defer { busy = false }
        do {
            let doc = try await feed.setReference(profile, runIds: [])
            if doc["profile"] != .null { profile = doc["profile"] }
            reference = doc["reference"]
            selected = []
            await load()
            notice = tr("Reference retired.")
        } catch {
            if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
        }
    }
}

struct FingerprintAlertDetailSheet: View {
    let feed: FingerprintFeed
    let alert: Value
    @Environment(\.dismiss) private var dismiss
    @State private var detail = Value.null
    @State private var error = ""
    @State private var busy = false
    @State private var notice = ""

    @State private var reviewed = false

    private var current: Value { detail == .null ? alert : detail["alert"] }

    var body: some View {
        NavigationStack {
            Form {
                if detail == .null && !error.isEmpty {
                    Section {
                        Label(error, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.orange)
                    }
                }
                Section {
                    LabeledContent(tr("Severity"), value: FingerprintPresentation.severityLabel(current["severity"].text))
                    LabeledContent(tr("State"), value: FingerprintPresentation.alertStateLabel(current["state"].text))
                    LabeledContent(tr("Cause"), value: FingerprintPresentation.causeLabel(current["cause"].text))
                    LabeledContent(tr("Profile"), value: current["profileName"].text.isEmpty
                                   ? current["profileId"].text : current["profileName"].text)
                    LabeledContent(tr("Family"), value: FingerprintPresentation.familyLabel(current["family"].text))
                    LabeledContent(tr("First seen"), value: FingerprintTime.local(current["firstSeen"].text))
                    LabeledContent(tr("Last seen"), value: FingerprintTime.local(current["lastSeen"].text))
                    LabeledContent(tr("Occurrences"), value: "\(current["occurrences"].count ?? 0)")
                    LabeledContent(tr("Suggested action"), value: FingerprintPresentation.suggestedActionLabel(current["suggestedAction"].text))
                }
                Section(tr("Details")) {
                    LabeledContent(tr("Revision"), value: FingerprintJSON.revisionText(current["revision"]))
                    if !current["acknowledgedAt"].text.isEmpty {
                        LabeledContent(tr("Acknowledged"), value: FingerprintTime.local(current["acknowledgedAt"].text))
                    }
                    if !current["resolvedAt"].text.isEmpty {
                        LabeledContent(tr("Resolved"), value: FingerprintTime.local(current["resolvedAt"].text))
                    }
                    if !current["resolution"].text.isEmpty {
                        LabeledContent(tr("Resolution"), value: current["resolution"].text)
                    }
                    let reasons = current["summary"]["reasonCodes"].rows.map(\.text).filter { !$0.isEmpty }
                    if !reasons.isEmpty {
                        LabeledContent(tr("Reason codes"), value: reasons.joined(separator: ", "))
                    }
                    let planned = current["summary"]["planned"].count
                    if planned != nil {
                        LabeledContent(tr("Planned"), value: "\(planned ?? 0)")
                    }
                    let valid = current["summary"]["valid"].count
                    if valid != nil {
                        LabeledContent(tr("Valid"), value: "\(valid ?? 0)")
                    }
                    let runIds = current["runIds"].rows.map(\.text).filter(FingerprintID.isValid)
                    if !runIds.isEmpty {
                        Text(tr("Supporting runs") + ": " + runIds.joined(separator: ", "))
                            .font(.caption)
                            .textSelection(.enabled)
                    }
                }
                if !notice.isEmpty {
                    Section {
                        Label(notice, systemImage: "checkmark.circle")
                            .accessibilityIdentifier("fp.alertDetail.notice")
                    }
                }
                if !error.isEmpty && detail != .null {
                    Section {
                        Label(error, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.orange)
                    }
                }
                if current["suggestedAction"].text == "review_hold", !reviewed,
                   let profile = feed.profiles.first(where: { $0.id == current["profileId"].text }) {
                    Section {
                        LabeledContent(tr("API base"), value: profile["baseUrl"].text)
                        Button(tr("Review hold")) {
                            Task { await reviewHold(profile) }
                        }
                        .disabled(busy || feed.busy || feed.stale)
                        .accessibilityIdentifier("fp.alertDetail.reviewHold")
                    } footer: {
                        Text(tr("After the provider deadline, this allows checks to resume for profiles sharing this origin."))
                    }
                }
                if current["state"].text == "open" {
                    Section {
                        Button(tr("Acknowledge")) {
                            Task { await acknowledge() }
                        }
                        .disabled(busy || feed.busy || feed.stale)
                        .accessibilityIdentifier("fp.alertDetail.ack")
                    } footer: {
                        Text(tr("Acknowledging is Hub-wide and does not disable monitoring. Navigating away never acknowledges an alert."))
                    }
                }
            }
            .navigationTitle(tr("Alert detail"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(tr("Done")) { dismiss() }
                }
            }
            .task(id: alert.id) { await load() }
            .disabled(busy)
        }
    }

    @MainActor
    private func load() async {
        do {
            let result = try await feed.alertDetail(alert.id)
            if detail == .null && !busy {
                detail = result
                error = ""
            }
        } catch {
            if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
        }
    }

    @MainActor
    private func reviewHold(_ profile: Value) async {
        guard !busy, !feed.busy, !feed.stale else { return }
        busy = true
        error = ""
        notice = ""
        defer { busy = false }
        do {
            _ = try await feed.reviewHold(profile)
            reviewed = true
            notice = tr("Hold reviewed.")
        } catch {
            if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
        }
    }

    @MainActor
    private func acknowledge() async {
        guard !busy, !feed.busy else { return }
        busy = true
        error = ""
        notice = ""
        defer { busy = false }
        do {
            let doc = try await feed.acknowledge(current)
            if doc["alert"] != .null { detail = doc }
            notice = current["state"].text == "resolved" ? tr("Resolved") : tr("Alert acknowledged.")
        } catch {
            if !Task.isCancelled { self.error = FingerprintFeed.describe(error) }
        }
    }
}
