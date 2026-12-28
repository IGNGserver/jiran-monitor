import Foundation
import Observation

struct FingerprintIssue: LocalizedError, Equatable, Sendable {
    enum Code: String, CaseIterable, Sendable {
        case routeCooldown = "route_cooldown"
        case budgetExhausted = "budget_exhausted"
        case workerPaused = "worker_paused"
        case queueFull = "queue_full"
        case staleRevision = "stale_revision"
        case alreadyActive = "already_active"
        case manualCheckRequired = "manual_check_required"
        case invalidPlan = "invalid_plan"
        case invalidReference = "invalid_reference"
        case invalidReferenceSamples = "unstable_samples"
        case invalidReferenceUnstable = "unstable_reference"
        case replacementRequired = "replacement_required"
        case invalidEndpoint = "invalid_endpoint"
        case unsafeEndpoint = "unsafe_endpoint"
        case keyringUnavailable = "keyring_unavailable"
        case bindingUnavailable = "binding_unavailable"
        case secureHubRequired = "secure_hub_required"
        case ownerAuthRequired = "owner_auth_required"
        case holdActive = "hold_active"
        case holdMissing = "hold_missing"
        case missingCredential = "missing_credential"
        case invalidName = "invalid_name"
        case invalidProtocol = "invalid_protocol"
        case invalidModel = "invalid_model"
        case invalidAliases = "invalid_aliases"
        case invalidRevision = "invalid_revision"
        case payloadTooLarge = "payload_too_large"
        case invalidFields = "invalid_fields"
        case invalidCredential = "invalid_credential"
        case credentialInProfile = "credential_in_profile"
        case profileExists = "profile_exists"
        case profileMissing = "profile_missing"
        case profileLimit = "profile_limit"
        case scheduleLimit = "schedule_limit"
        case operationConflict = "operation_conflict"
        case manualLimit = "manual_limit"
        case rateLimited = "rate_limited"
        case storageUnavailable = "storage_unavailable"
        case fingerprintUnavailable = "fingerprint_unavailable"
        case workerUnavailable = "worker_unavailable"
        case notFound = "not_found"
        case invalidRecipe = "invalid_recipe"
        case invalidProfile = "invalid_profile"
        case invalidBody = "invalid_body"
        case jsonRequired = "json_required"
        case invalidQuery = "invalid_query"
        case duplicateQuery = "duplicate_query"
        case invalidDate = "invalid_date"
        case invalidCursor = "invalid_cursor"
        case invalidLimit = "invalid_limit"
        case invalidOperation = "invalid_operation"
        case invalidId = "invalid_id"
        case unsupportedAuth = "unsupported_auth"
        case dnsFailure = "dns_failure"
        case missedSlot = "missed_slot"
        case sessionAuthUnavailable = "session_auth_unavailable"
    }

    let code: Code
    let status: Int
    let retryAfterSeconds: Int?
    let runId: String?

    init(code: Code, status: Int = 0, retryAfterSeconds: Int? = nil, runId: String? = nil) {
        self.code = code
        self.status = status
        self.retryAfterSeconds = retryAfterSeconds.flatMap { $0 > 0 ? $0 : nil }
        self.runId = runId.flatMap { FingerprintID.isValid($0) ? $0 : nil }
    }

    init?(raw: String, status: Int = 0, retryAfterSeconds: Int? = nil, runId: String? = nil) {
        guard let code = Code(rawValue: raw) else { return nil }
        self.init(code: code, status: status, retryAfterSeconds: retryAfterSeconds, runId: runId)
    }

    static let maxBodyBytes = 2048

    static func parse(status: Int, data: Data, headerRetryAfter: Int? = nil) -> FingerprintIssue? {
        guard !data.isEmpty, data.count <= maxBodyBytes,
              let body = try? JSONDecoder().decode(Value.self, from: data),
              case .map = body else { return nil }
        let raw = body["code"].text.isEmpty ? body["error"].text : body["code"].text
        let jsonRetry = body["retryAfterSeconds"].count.map { Int(clamping: $0) }
        let retry = jsonRetry ?? headerRetryAfter
        let candidate = body["runId"].text
        return FingerprintIssue(raw: raw, status: status, retryAfterSeconds: retry,
                                runId: FingerprintID.isValid(candidate) ? candidate : nil)
    }

    var errorDescription: String? {
        let base = tr("fp." + code.rawValue)
        guard let retryAfterSeconds else { return base }
        return base + " " + String(format: tr("Retry after %lld seconds."), Int64(retryAfterSeconds))
    }
}

struct FingerprintRunFilter: Equatable, Sendable {
    var profileId = ""
    var source = ""
    var state = ""
    var identity = ""
    var behavior = ""

    var isEmpty: Bool {
        profileId.isEmpty && source.isEmpty && state.isEmpty && identity.isEmpty && behavior.isEmpty
    }

    var query: [String: String] {
        var result = [String: String]()
        if !profileId.isEmpty { result["profileId"] = profileId }
        if !source.isEmpty { result["source"] = source }
        if !state.isEmpty { result["state"] = state }
        if !identity.isEmpty { result["identity"] = identity }
        if !behavior.isEmpty { result["behavior"] = behavior }
        return result
    }
}

struct FingerprintAlertFilter: Equatable, Sendable {
    var state = "open"
    var severity = ""
    var family = ""
    var profileId = ""

    var query: [String: String] {
        var result = [String: String]()
        if !state.isEmpty { result["state"] = state }
        if !severity.isEmpty { result["severity"] = severity }
        if !family.isEmpty { result["family"] = family }
        if !profileId.isEmpty { result["profileId"] = profileId }
        return result
    }
}

enum FingerprintCadence {
    static let visibleStatusSeconds: TimeInterval = 15
    static let hiddenStatusSeconds: TimeInterval = 60
    static let maxBackoffSeconds = 300

    static func statusInterval(visible: Bool, jitter: Double = 0) -> TimeInterval {
        if visible { return visibleStatusSeconds }
        let clamped = min(0.1, max(-0.1, jitter))
        return hiddenStatusSeconds * (1 + clamped)
    }

    static func nextBackoff(previous: Int, retryAfter: Int) -> Int {
        let base = previous <= 0 ? 15 : min(previous, maxBackoffSeconds / 2) * 2
        return max(base, retryAfter)
    }

    static func runDetailInterval(elapsed: TimeInterval) -> TimeInterval {
        elapsed < 30 ? 2 : 5
    }

    static func shouldRefreshLists(visible: Bool, discover: Bool, unchanged: Bool,
                                   force: Bool, loaded: Bool) -> Bool {
        guard visible else { return false }
        return discover || force || !unchanged || !loaded
    }
}

// Each connection owns an independent feed. There is no persistence, outbox
// or client scheduler. Only user actions can call perform/submit.
@MainActor @Observable
final class FingerprintFeed {
    enum Discovery {
        case unknown, supported, unsupported, failed
    }

    // Only the read-only discovery sequence is injectable. Owner operations
    // and list queries still run exclusively through the connected Hub.
    enum Probe {
        case capabilities, options, status([String: String])
    }

    private let probe: @MainActor (Hub, Probe) async throws -> Value

    init(probe: @escaping @MainActor (Hub, Probe) async throws -> Value = { hub, request in
        switch request {
        case .capabilities: try await hub.call("capabilities")
        case .options: try await hub.fingerprint("options")
        case .status(let query): try await hub.fingerprint("status", query: query)
        }
    }) {
        self.probe = probe
    }

    var visible = false
    private(set) var discovery = Discovery.unknown
    var supported: Bool { discovery == .supported }
    var discovered: Bool { supported || discovery == .unsupported }
    private(set) var options = Value.null
    private(set) var status = Value.null
    private(set) var profiles = [Value]()
    private(set) var runs = [Value]()
    private(set) var alerts = [Value]()
    private(set) var runsNextCursor: String?
    private(set) var alertsNextCursor: String?
    private(set) var openAlertCounts = [String: Int]()
    private(set) var loadingLists = false
    private(set) var loadingMoreRuns = false
    private(set) var loadingMoreAlerts = false
    private(set) var busy = false
    private(set) var stale = false
    private(set) var message = ""
    private(set) var refreshError = ""
    private(set) var lastIssue: FingerprintIssue?
    private(set) var retryAfterSeconds = 0
    private(set) var lastStatusAt: Date?
    private(set) var runsFilter = FingerprintRunFilter()
    private(set) var alertsFilter = FingerprintAlertFilter()

    var pending: Int { Int(status["unacknowledgedCount"].count ?? 0) }
    var ready: Bool { supported && !stale && status["ready"].yes }

    private var revision = ""
    private(set) var listsLoaded = false
    // An explicit refresh also rechecks the rolling window with no status change.
    private(set) var listRevision = 0
    private var connection: Hub?
    private var currentWrite: Task<Value, Error>?
    private var refreshTask: Task<Int, Never>?
    private var activeRefresh = UUID()
    private var ticket = 0
    private var epoch = 0
    private var invalid = false
    private var runsToken = 0
    private var alertsToken = 0

    func suspend() {
        ticket += 1
        epoch += 1
        runsToken += 1
        alertsToken += 1
        activeRefresh = UUID()
        refreshTask?.cancel()
        refreshTask = nil
        connection = nil
        currentWrite?.cancel()
        currentWrite = nil
        busy = false
        loadingLists = false
        loadingMoreRuns = false
        loadingMoreAlerts = false
        stale = true
    }

    func invalidate() {
        suspend()
        invalid = true
        discovery = .unsupported
        clear()
        runsFilter = FingerprintRunFilter()
        alertsFilter = FingerprintAlertFilter()
        stale = false
        retryAfterSeconds = 0
        lastStatusAt = nil
        message = ""
        refreshError = ""
        lastIssue = nil
        revision = ""
    }

    private func clear() {
        options = .null
        status = .null
        profiles = []
        runs = []
        alerts = []
        runsNextCursor = nil
        alertsNextCursor = nil
        openAlertCounts = [:]
        listsLoaded = false
        revision = ""
        lastStatusAt = nil
        retryAfterSeconds = 0
        runsToken += 1
        alertsToken += 1
    }

    func dismissMessage() {
        message = ""
        lastIssue = nil
    }

    nonisolated static func advertised(_ doc: Value) -> Bool {
        let capabilities = doc["capabilities"]
        return doc["authenticated"].yes && capabilities["hubModelFingerprints"].yes &&
            capabilities["modelFingerprintVersion"] == .number(1)
    }

    nonisolated static func describe(_ error: Error) -> String {
        if let issue = error as? FingerprintIssue { return issue.localizedDescription }
        if let failure = error as? Failure { return failure.localizedDescription }
        return tr("Check Hub before retrying")
    }

    nonisolated static func isAmbiguous(_ error: Error) -> Bool {
        if error is CancellationError { return false }
        if let issue = error as? FingerprintIssue {
            return issue.code == .fingerprintUnavailable || issue.code == .storageUnavailable
        }
        if let failure = error as? Failure {
            switch failure {
            case .http(let code, _): return code >= 500 || code == 408
            case .invalid: return true
            case .insecure, .storage: return false
            }
        }
        if error is URLError { return true }
        return true
    }

    nonisolated static func isAuthFailure(_ error: Error) -> Bool {
        if let issue = error as? FingerprintIssue { return issue.code == .ownerAuthRequired }
        if case Failure.http(let code, _) = error { return code == 401 }
        return false
    }

    nonisolated static func retrySeconds(_ error: Error) -> Int {
        if let issue = error as? FingerprintIssue, let seconds = issue.retryAfterSeconds { return seconds }
        if case Failure.http(_, let wait) = error { return wait }
        return 0
    }

    func follow(_ hub: Hub) async {
        guard !invalid, !Task.isCancelled else { return }
        guard hub.canManageFingerprints else {
            discovery = .unsupported
            return
        }
        connection = hub
        var first = true
        var backoff = 0
        while !Task.isCancelled && !invalid {
            guard connection != nil else { break }
            let wait = await refresh(discover: first)
            if Task.isCancelled || invalid || connection == nil { break }
            let delay: TimeInterval
            if stale {
                backoff = FingerprintCadence.nextBackoff(previous: backoff, retryAfter: wait)
                delay = TimeInterval(backoff)
            } else {
                backoff = 0
                let jitter = Double.random(in: -0.1...0.1)
                delay = FingerprintCadence.statusInterval(visible: visible && supported, jitter: jitter)
            }
            first = false
            try? await Task.sleep(for: .seconds(delay))
        }
    }

    func retryDiscovery() async {
        guard discovery == .failed, connection != nil, !invalid else { return }
        discovery = .unknown
        await refresh(discover: true)
    }

    @discardableResult
    func refresh(discover: Bool = false, forceLists: Bool = false) async -> Int {
        guard !Task.isCancelled else { return 0 }
        if let existing = refreshTask {
            if forceLists || discover {
                ticket += 1
                activeRefresh = UUID()
                existing.cancel()
                refreshTask = nil
            } else {
                return await existing.value
            }
        }
        guard let hub = connection, !invalid,
              !Task.isCancelled, hub.canManageFingerprints else { return 0 }
        let id = UUID()
        activeRefresh = id
        let task = Task { @MainActor [weak self] in
            guard let self, self.activeRefresh == id, !Task.isCancelled else { return 0 }
            return await self.executeRefresh(hub: hub, discover: discover, forceLists: forceLists)
        }
        refreshTask = task
        let result = await task.value
        if activeRefresh == id { refreshTask = nil }
        return result
    }

    private func executeRefresh(hub: Hub, discover: Bool, forceLists: Bool) async -> Int {
        ticket += 1
        let currentTicket = ticket
        loadingLists = visible
        do {
            if discover || !supported {
                let capabilities = try await probe(hub, .capabilities)
                guard currentTicket == ticket, !invalid, !Task.isCancelled else { return 0 }
                discovery = Self.advertised(capabilities) ? .supported : .unsupported
                if !supported {
                    clear()
                    loadingLists = false
                    stale = false
                    refreshError = ""
                    return 0
                }
            }
            if discover || options == .null {
                let fetched = try await probe(hub, .options)
                guard currentTicket == ticket, !invalid, !Task.isCancelled else { return 0 }
                guard case .map = fetched else { throw Failure.invalid }
                options = fetched
            }
            var query = [String: String]()
            if !revision.isEmpty { query["since"] = revision }
            let current = try await probe(hub, .status(query))
            guard currentTicket == ticket, !invalid, !Task.isCancelled else { return 0 }
            guard current["unacknowledgedCount"].count != nil else { throw Failure.invalid }
            let unchanged = current["unchanged"].yes
            status = current
            lastStatusAt = .now
            let nextRevision = current["revision"].text
            let needsLists = FingerprintCadence.shouldRefreshLists(
                visible: visible, discover: discover, unchanged: unchanged,
                force: forceLists || stale, loaded: listsLoaded)
            if needsLists {
                if visible { loadingLists = true }
                async let profilePages = loadAllProfiles(hub)
                async let runPage = loadFirstPage("runs", query: runsFilter.query, hub: hub)
                async let alertPage = loadFirstPage("alerts", query: alertsFilter.query, hub: hub)
                let (profileRows, runResult, alertResult) = try await (profilePages, runPage, alertPage)
                guard currentTicket == ticket, !invalid, !Task.isCancelled else { return 0 }
                var counts = [String: Int]()
                if alertsFilter == FingerprintAlertFilter(), alertResult.cursor == nil {
                    for row in alertResult.rows {
                        let id = row["profileId"].text
                        if !id.isEmpty { counts[id, default: 0] += 1 }
                    }
                } else {
                    counts = try await fetchOpenAlertCounts(hub)
                    guard currentTicket == ticket, !invalid, !Task.isCancelled else { return 0 }
                }
                profiles = profileRows
                runs = runResult.rows
                runsNextCursor = runResult.cursor
                alerts = alertResult.rows
                alertsNextCursor = alertResult.cursor
                openAlertCounts = counts
                listsLoaded = true
                listRevision += 1
                runsToken += 1
                alertsToken += 1
            }
            guard currentTicket == ticket, !invalid, !Task.isCancelled else { return 0 }
            // Commit the cursor only once all requested pages are installed. Otherwise a
            // failed fetch can be followed by "unchanged" with stale rows still visible.
            if !nextRevision.isEmpty { revision = nextRevision }
            stale = false
            refreshError = ""
            retryAfterSeconds = 0
            loadingLists = false
            return 0
        } catch {
            guard currentTicket == ticket, !invalid, !Task.isCancelled else { return 0 }
            loadingLists = false
            if Self.isAuthFailure(error) {
                let text = error.localizedDescription
                invalidate()
                message = text
                return 0
            }
            // A status failure after successful discovery must not hide a
            // previously authorized entry or displace an open editor.
            if !discovered { discovery = .failed }
            stale = true
            refreshError = Self.describe(error)
            let wait = Self.retrySeconds(error)
            retryAfterSeconds = wait
            return wait
        }
    }

    private nonisolated static func validRows(_ doc: Value) throws -> [Value] {
        guard case .list(let rows) = doc["items"] else { throw Failure.invalid }
        for row in rows where !FingerprintID.isValid(row.id) { throw Failure.invalid }
        return rows
    }

    private func loadAllProfiles(_ hub: Hub) async throws -> [Value] {
        var result = [Value]()
        var cursor = ""
        for _ in 0..<4 {
            var query = ["limit": "100"]
            if !cursor.isEmpty { query["cursor"] = cursor }
            let doc = try await hub.fingerprint("profiles", query: query)
            let rows = try Self.validRows(doc)
            result += rows
            cursor = doc["nextCursor"].text
            if cursor.isEmpty { break }
        }
        return result
    }

    private func loadFirstPage(_ resource: String, query: [String: String],
                               hub: Hub) async throws -> (rows: [Value], cursor: String?) {
        var params = query
        params["limit"] = "25"
        let doc = try await hub.fingerprint(resource, query: params)
        let rows = try Self.validRows(doc)
        let next = doc["nextCursor"].text
        return (rows, next.isEmpty ? nil : next)
    }

    private func fetchOpenAlertCounts(_ hub: Hub) async throws -> [String: Int] {
        var counts = [String: Int]()
        var cursor = ""
        for _ in 0..<4 {
            var query = ["state": "open", "limit": "100"]
            if !cursor.isEmpty { query["cursor"] = cursor }
            let doc = try await hub.fingerprint("alerts", query: query)
            let rows = try Self.validRows(doc)
            for row in rows {
                let id = row["profileId"].text
                if !id.isEmpty { counts[id, default: 0] += 1 }
            }
            cursor = doc["nextCursor"].text
            if cursor.isEmpty { break }
        }
        return counts
    }

    func updateRunFilter(_ filter: FingerprintRunFilter) async {
        guard !Task.isCancelled, filter != runsFilter else { return }
        runsFilter = filter
        runs = []
        runsNextCursor = nil
        runsToken += 1
        guard visible, connection != nil, supported, !invalid else { return }
        loadingLists = true
        await refresh(forceLists: true)
    }

    func updateAlertFilter(_ filter: FingerprintAlertFilter) async {
        guard !Task.isCancelled, filter != alertsFilter else { return }
        alertsFilter = filter
        alerts = []
        alertsNextCursor = nil
        alertsToken += 1
        guard visible, connection != nil, supported, !invalid else { return }
        loadingLists = true
        await refresh(forceLists: true)
    }

    func loadMoreRuns() async {
        guard let hub = connection, supported, !invalid, !loadingMoreRuns, !loadingLists,
              let cursor = runsNextCursor else { return }
        loadingMoreRuns = true
        let token = runsToken
        let filter = runsFilter
        defer { loadingMoreRuns = false }
        do {
            var query = filter.query
            query["cursor"] = cursor
            query["limit"] = "25"
            let doc = try await hub.fingerprint("runs", query: query)
            guard connection != nil, !invalid, token == runsToken, filter == runsFilter,
                  !Task.isCancelled else { return }
            let rows = try Self.validRows(doc)
            let existing = Set(runs.map(\.id))
            runs += rows.filter { !existing.contains($0.id) }
            let next = doc["nextCursor"].text
            runsNextCursor = next.isEmpty ? nil : next
            runsToken += 1
        } catch {
            guard !Task.isCancelled, !invalid, connection != nil else { return }
            message = Self.describe(error)
        }
    }

    func loadMoreAlerts() async {
        guard let hub = connection, supported, !invalid, !loadingMoreAlerts, !loadingLists,
              let cursor = alertsNextCursor else { return }
        loadingMoreAlerts = true
        let token = alertsToken
        let filter = alertsFilter
        defer { loadingMoreAlerts = false }
        do {
            var query = filter.query
            query["cursor"] = cursor
            query["limit"] = "25"
            let doc = try await hub.fingerprint("alerts", query: query)
            guard connection != nil, !invalid, token == alertsToken, filter == alertsFilter,
                  !Task.isCancelled else { return }
            let rows = try Self.validRows(doc)
            let existing = Set(alerts.map(\.id))
            alerts += rows.filter { !existing.contains($0.id) }
            let next = doc["nextCursor"].text
            alertsNextCursor = next.isEmpty ? nil : next
            alertsToken += 1
        } catch {
            guard !Task.isCancelled, !invalid, connection != nil else { return }
            message = Self.describe(error)
        }
    }

    func detail(_ id: String) async throws -> Value {
        guard let hub = connection, supported, !invalid else {
            throw Failure.invalid
        }
        let result = try await hub.fingerprint("runs/" + (try FingerprintID.segment(id)))
        guard !invalid, result["run"].id == id else { throw Failure.invalid }
        return result
    }

    func alertDetail(_ id: String) async throws -> Value {
        guard let hub = connection, supported, !invalid else {
            throw Failure.invalid
        }
        let result = try await hub.fingerprint("alerts/" + (try FingerprintID.segment(id)))
        guard !invalid, result["alert"].id == id else { throw Failure.invalid }
        return result
    }

    func fetchProfile(_ id: String) async throws -> Value {
        guard let hub = connection, supported, !invalid else {
            throw Failure.invalid
        }
        let doc = try await hub.fingerprint("profiles/" + (try FingerprintID.segment(id)))
        guard !invalid, doc["profile"].id == id else { throw Failure.invalid }
        return doc["profile"]
    }

    var supportsInsights: Bool { supported && options["insightsVersion"] == .number(1) }

    func insights(reference: String) async throws -> Value {
        guard let hub = connection, supportsInsights, !invalid,
              reference.isEmpty || (FingerprintID.isValid(reference) &&
                  profiles.contains { $0["referenceId"].text == reference }) else { throw Failure.invalid }
        let generation = epoch
        let query = reference.isEmpty ? [:] : ["referenceId": reference]
        let doc = try await hub.fingerprint("insights", query: query)
        try Task.checkCancellation()
        guard generation == epoch, !invalid, supportsInsights else { throw Failure.invalid }
        _ = try FingerprintInsight.rows(doc, reference: reference)
        return doc
    }

    func referenceCandidates(profileId: String) async throws -> [Value] {
        guard let hub = connection, supported, !invalid, FingerprintID.isValid(profileId) else {
            throw Failure.invalid
        }
        var result = [Value]()
        var cursor = ""
        for _ in 0..<4 {
            var query = ["profileId": profileId, "source": "manual", "state": "completed", "limit": "100"]
            if !cursor.isEmpty { query["cursor"] = cursor }
            let doc = try await hub.fingerprint("runs", query: query)
            let rows = try Self.validRows(doc)
            result += rows
            cursor = doc["nextCursor"].text
            if cursor.isEmpty { break }
        }
        return result.filter { FingerprintPresentation.isReferenceCandidate($0) }
    }

    func reconcileRun(operationId: String) async throws -> [Value] {
        guard let hub = connection, supported, !invalid, FingerprintID.isValid(operationId) else {
            throw Failure.invalid
        }
        let doc = try await hub.fingerprint("runs", query: ["operationId": operationId, "limit": "10"])
        return try Self.validRows(doc)
    }

    func latestRun(profileId: String) async throws -> Value? {
        guard let hub = connection, supported, !invalid, FingerprintID.isValid(profileId) else {
            throw Failure.invalid
        }
        let doc = try await hub.fingerprint("runs", query: ["profileId": profileId, "limit": "1"])
        return try Self.validRows(doc).first
    }

    private func invalidateReads() {
        ticket += 1
        activeRefresh = UUID()
        refreshTask?.cancel()
        refreshTask = nil
    }

    @discardableResult
    func perform(_ path: String, _ method: String, _ body: Value? = nil,
                 query: [String: String] = [:], refreshAfter: Bool = true) async throws -> Value {
        guard let hub = connection, supported, !busy, !invalid else { throw Failure.invalid }
        busy = true
        message = ""
        refreshError = ""
        lastIssue = nil
        let startEpoch = epoch
        let write = Task { try await hub.fingerprint(path, method, body, query: query) }
        currentWrite = write
        let result = await write.result
        // A suspended operation must never clear a newer write after foregrounding.
        if epoch != startEpoch || invalid { throw CancellationError() }
        defer {
            if epoch == startEpoch {
                currentWrite = nil
                busy = false
            }
        }
        invalidateReads()
        switch result {
        case .success(let document):
            if refreshAfter { await refresh(forceLists: true) }
            return document
        case .failure(let error):
            if !Task.isCancelled && !(error is CancellationError) {
                message = Self.describe(error)
                lastIssue = error as? FingerprintIssue
            }
            if refreshAfter && !Task.isCancelled {
                await refresh(forceLists: true)
            }
            throw error
        }
    }

    @discardableResult
    func submit(_ path: String, _ method: String, _ body: Value? = nil,
                query: [String: String] = [:]) async -> Bool {
        do {
            _ = try await perform(path, method, body, query: query)
            return true
        } catch {
            return false
        }
    }

    func runNow(_ profile: Value, operationId: String) async throws -> Value {
        let id = profile.id
        guard FingerprintID.isValid(operationId) else { throw Failure.invalid }
        let body = Value.map([
            "operationId": .string(operationId),
            "baseRevision": FingerprintJSON.baseRevision(profile),
            "acceptedPlanVersion": .string(profile["planVersion"].text)
        ])
        return try await perform("profiles/" + (try FingerprintID.segment(id)) + "/runs", "POST", body)
    }

    func cancelRun(_ id: String) async throws -> Value {
        return try await perform("runs/" + (try FingerprintID.segment(id)) + "/cancel", "POST", .map([:]))
    }

    func acknowledge(_ alert: Value) async throws -> Value {
        let id = alert.id
        let body = Value.map(["baseRevision": FingerprintJSON.integerValue(alert["revision"]) ?? .number(0)])
        return try await perform("alerts/" + (try FingerprintID.segment(id)) + "/ack", "POST", body)
    }

    func clearCredential(_ profile: Value) async throws -> Value {
        let id = profile.id
        let query = ["baseRevision": FingerprintJSON.revisionText(profile["configRevision"])]
        return try await perform("profiles/" + (try FingerprintID.segment(id)) + "/credential", "DELETE", query: query)
    }

    func deleteProfile(_ profile: Value) async throws -> Value {
        let id = profile.id
        let query = ["baseRevision": FingerprintJSON.revisionText(profile["configRevision"])]
        return try await perform("profiles/" + (try FingerprintID.segment(id)), "DELETE", query: query)
    }

    func setSchedule(_ profile: Value, enabled: Bool, intervalMinutes: Int? = nil,
                     acceptedPlanVersion: String? = nil) async throws -> Value {
        let id = profile.id
        var body: [String: Value] = [
            "baseRevision": FingerprintJSON.baseRevision(profile),
            "enabled": .flag(enabled)
        ]
        if enabled {
            guard let intervalMinutes, let acceptedPlanVersion, !acceptedPlanVersion.isEmpty else {
                throw Failure.invalid
            }
            body["intervalMinutes"] = .number(Decimal(intervalMinutes))
            body["acceptedPlanVersion"] = .string(acceptedPlanVersion)
        }
        return try await perform("profiles/" + (try FingerprintID.segment(id)) + "/schedule", "PUT", .map(body))
    }

    func setReference(_ profile: Value, runIds: [String]) async throws -> Value {
        let id = profile.id
        guard runIds.allSatisfy(FingerprintID.isValid) else { throw Failure.invalid }
        let body = Value.map([
            "baseRevision": FingerprintJSON.baseRevision(profile),
            "runIds": .list(runIds.map(Value.string))
        ])
        return try await perform("profiles/" + (try FingerprintID.segment(id)) + "/reference", "PUT", body)
    }

    func reviewHold(_ profile: Value) async throws -> Value {
        let id = profile.id
        let body = Value.map(["baseRevision": FingerprintJSON.baseRevision(profile)])
        return try await perform("profiles/" + (try FingerprintID.segment(id)) + "/review-hold", "POST", body)
    }

    func openIncidentCount(_ profile: Value) -> Int {
        FingerprintPresentation.openIncidentCount(profile, fallback: openAlertCounts)
    }
}
