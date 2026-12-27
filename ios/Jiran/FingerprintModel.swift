import Foundation

enum FingerprintJSON {
    static func integerValue(_ value: Value) -> Value? {
        if let n = value.count { return .number(Decimal(n)) }
        if let d = value.decimal { return .number(d) }
        let text = value.text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, let n = Int64(text) else { return nil }
        return .number(Decimal(n))
    }

    static func revisionText(_ value: Value) -> String {
        if let n = value.count { return String(n) }
        if let d = value.decimal { return NSDecimalNumber(decimal: d).stringValue }
        return value.text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func baseRevision(_ source: Value) -> Value {
        integerValue(source["configRevision"]) ?? .number(0)
    }

    static func matchesReviewedProfile(_ reviewed: Value, current: Value) -> Bool {
        guard let revision = reviewed["configRevision"].count, !reviewed.id.isEmpty,
              !reviewed["planVersion"].text.isEmpty else { return false }
        return reviewed.id == current.id && current["configRevision"].count == revision &&
            reviewed["planVersion"].text == current["planVersion"].text
    }
}

enum FingerprintID {
    static func isValid(_ raw: String) -> Bool {
        raw.utf8.count == 36 && raw.range(of: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
                  options: .regularExpression) != nil
    }

    // Hub.segment escapes '-' as %2D. Fingerprint routes accept literal UUIDs only.
    static func segment(_ raw: String) throws -> String {
        guard isValid(raw) else { throw Failure.invalid }
        return raw
    }

    static func fresh() -> String { UUID().uuidString.lowercased() }
}

enum FingerprintIdentifier {
    private static let secretPrefixes = ["sk-", "ghp_", "github_pat_", "bearer"]

    static func isValid(_ raw: String) -> Bool {
        guard !raw.isEmpty, raw.count <= 160, let first = raw.first, first.isASCII,
              first.isLetter || first.isNumber else { return false }
        let allowed = raw.allSatisfy { ch in
            ch.isASCII && (ch.isLetter || ch.isNumber || "_:./+-".contains(ch))
        }
        guard allowed, !raw.contains("://") else { return false }
        let lower = raw.lowercased()
        return !secretPrefixes.contains { lower.hasPrefix($0) }
    }
}

enum FingerprintCredential {
    static let maxBytes = 4096

    static func isValid(_ secret: String) -> Bool {
        guard !secret.isEmpty, secret.utf8.count <= maxBytes else { return false }
        return secret.utf8.allSatisfy { byte in byte >= 0x21 && byte <= 0x7e }
    }
}

enum FingerprintName {
    static func isValid(_ raw: String) -> Bool {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, trimmed.utf16.count <= 80 else { return false }
        return !trimmed.unicodeScalars.contains { scalar in
            scalar.value < 0x20 || scalar.value == 0x7f ||
                scalar.value == 0x3c || scalar.value == 0x3e || scalar.value == 0x40
        }
    }
}

enum FingerprintBaseURL {
    private static let canonicalPattern = "^https?://[a-z0-9.\\[\\]:-]+(?:/[a-z0-9_.-]+)*/?$"

    static func normalized(_ raw: String) -> String {
        var value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        while value.hasSuffix("/") { value.removeLast() }
        return value
    }

    static func isValid(_ raw: String) -> Bool {
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard value.count <= 512,
              value.range(of: canonicalPattern, options: [.regularExpression, .caseInsensitive]) != nil,
              let parts = URLComponents(string: value),
              let scheme = parts.scheme?.lowercased(), ["http", "https"].contains(scheme),
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              !parts.percentEncodedPath.contains("%"),
              !host.hasSuffix("."), (1...65535).contains(parts.port ?? 443), parts.path.count <= 256,
              !parts.path.split(separator: "/").contains(where: { $0 == "." || $0 == ".." }),
              !endsWithOperationPath(parts.path) else { return false }
        return true
    }

    static func endsWithOperationPath(_ path: String) -> Bool {
        let trimmed = path.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard !trimmed.isEmpty else { return false }
        let parts = trimmed.split(separator: "/").map(String.init)
        guard let last = parts.last else { return false }
        return parts == ["chat"] || ["responses", "messages", "completions"].contains(last)
    }

    static func resolved(base: String, path: String) -> String? {
        guard isValid(base) else { return nil }
        let root = normalized(base)
        return root + (path.hasPrefix("/") ? path : "/" + path)
    }

    static func needsPrivateOptIn(_ raw: String) -> Bool {
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let parts = URLComponents(string: value), let scheme = parts.scheme?.lowercased(),
              let host = parts.host?.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "[]")) else { return false }
        if scheme != "https" { return true }
        if let port = parts.port, port != 443 { return true }
        if host == "localhost" || host.hasSuffix(".local") || host.hasSuffix(".internal") { return true }
        if host.contains(":") {
            return host == "::1" || host.hasPrefix("fc") || host.hasPrefix("fd") || host.hasPrefix("fe80")
        }
        let octets = host.split(separator: ".").compactMap { UInt8($0) }
        if octets.count == 4 {
            if octets[0] == 10 || octets[0] == 127 { return true }
            if octets[0] == 192 && octets[1] == 168 { return true }
            if octets[0] == 172 && (16...31).contains(octets[1]) { return true }
            if octets[0] == 100 && (64...127).contains(octets[1]) { return true }
        }
        if !host.contains(".") { return true }
        return false
    }
}

enum FingerprintProtocol: String, CaseIterable, Identifiable, Sendable {
    case chat = "openai_chat"
    case responses = "openai_responses"
    case messages = "anthropic_messages"

    var id: String { rawValue }

    var path: String {
        switch self {
        case .chat: "/chat/completions"
        case .responses: "/responses"
        case .messages: "/messages"
        }
    }

    var title: String {
        switch self {
        case .chat: tr("Chat Completions")
        case .responses: tr("Responses")
        case .messages: tr("Messages")
        }
    }
}

enum FingerprintRecipe {
    static let identity = "identity_v1"
    static let comparison = "comparison_v1"
    static let all = [identity, comparison]
    static let presets = ["standard", "reasoning", "legacy"]
    static let capOptions = [128, 512, 2048]
    static let intervals = [360, 720, 1440, 10080]

    static func label(_ id: String) -> String {
        switch id {
        case identity: tr("Identity check")
        case comparison: tr("Comparison check")
        default: id
        }
    }

    static func presetLabel(_ preset: String) -> String {
        switch preset {
        case "standard": tr("Standard")
        case "reasoning": tr("Reasoning")
        case "legacy": tr("Legacy")
        default: preset
        }
    }

    static func requests(_ recipeId: String, options: Value = .null) -> Int {
        if let count = options["recipeRequests"][recipeId].count, count > 0 { return Int(count) }
        return recipeId == comparison ? 8 : 1
    }

    static func presets(for adapter: FingerprintProtocol, options: Value = .null) -> [String] {
        let available = options["presets"].rows.map(\.text).filter { !$0.isEmpty }
        let base = available.isEmpty ? presets : presets.filter { available.contains($0) }
        let filtered = base.isEmpty ? presets : base
        return filtered.filter { $0 != "legacy" || adapter == .chat }
    }

    static func outputCaps(options: Value = .null) -> [Int] {
        let values = options["outputCaps"].rows.compactMap(\.count).map { Int($0) }.filter { $0 > 0 }
        return values.isEmpty ? capOptions : values
    }
}

enum FingerprintTime {
    static func date(_ raw: String) -> Date? {
        let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty else { return nil }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = fractional.date(from: value) { return date }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: value)
    }

    static func local(_ raw: String) -> String {
        guard let date = date(raw) else { return raw.isEmpty ? "—" : raw }
        return local(date)
    }

    static func local(_ date: Date, timeZone: TimeZone = .current) -> String {
        let formatter = DateFormatter()
        formatter.locale = .current
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        formatter.timeZone = timeZone
        return formatter.string(from: date)
    }

    static func utc(_ raw: String) -> String {
        guard let date = date(raw) else { return raw.isEmpty ? "—" : raw }
        return utc(date)
    }

    static func utc(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "UTC")
        formatter.dateFormat = "yyyy-MM-dd HH:mm:ss 'UTC'"
        return formatter.string(from: date)
    }
}

enum FingerprintSchedule {
    struct Cost: Equatable, Sendable {
        let requestsPerRun: Int
        let outputUnitsPerRun: Int
        let requestsPerDay: Int
        let outputUnitsPerDay: Int
    }

    static func intervalLabel(_ minutes: Int) -> String {
        switch minutes {
        case 360: tr("Every 6 hours")
        case 720: tr("Every 12 hours")
        case 1440: tr("Every 24 hours")
        case 10080: tr("Every 7 days")
        default: String(format: tr("Every %lld minutes"), Int64(minutes))
        }
    }

    static func acceptedPlanVersion(_ profile: Value, intervalMinutes: Int) -> String? {
        let version = profile["schedulePlans"][String(intervalMinutes)].text
        return version.isEmpty ? nil : version
    }

    static func cost(profile: Value, intervalMinutes: Int, options: Value = .null) -> Cost {
        let recipeId = profile["recipe"]["id"].text
        let cap = max(0, Int(profile["recipe"]["outputCap"].count ?? 0))
        let requests = FingerprintRecipe.requests(recipeId, options: options)
        let units = requests * cap
        let runsPerDay = intervalMinutes > 0 ? max(1, 1440 / intervalMinutes) : 1
        return Cost(requestsPerRun: requests, outputUnitsPerRun: units,
                    requestsPerDay: requests * runsPerDay, outputUnitsPerDay: units * runsPerDay)
    }

    static func nextDate(_ profile: Value) -> Date? {
        let schedule = profile["schedule"]
        if let due = FingerprintTime.date(schedule["dueAt"].text) { return due }
        return FingerprintTime.date(schedule["nextSlotAt"].text)
    }
}

enum FingerprintDraftIssue: Equatable, Sendable {
    case name, base, requestedModel, expectedModel, aliases, recipe, preset, outputCap
    case credentialRequired, credentialInvalid

    var message: String {
        switch self {
        case .name: tr("Enter a name without <, >, @ or control characters (max 80).")
        case .base: tr("Enter an HTTPS API base without credentials, query, fragment, dot segments or an operation path.")
        case .requestedModel: tr("Enter a valid requested model identifier.")
        case .expectedModel: tr("Enter a valid expected model identifier.")
        case .aliases: tr("Use at most 10 distinct exact identifiers separated by commas.")
        case .recipe: tr("Choose a supported check.")
        case .preset: tr("Choose a preset supported by this protocol.")
        case .outputCap: tr("Choose a supported output cap.")
        case .credentialRequired: tr("Enter an API key. A new key is required for this profile.")
        case .credentialInvalid: tr("The API key must be 1 to 4096 printable ASCII characters without spaces.")
        }
    }
}

struct FingerprintDraft: Equatable, Sendable {
    let source: Value
    var id: String
    var name: String
    var baseUrl: String
    var requestedModel: String
    var expectedModel: String
    var aliasesText: String
    var recipeId: String
    var preset: String
    var outputCap: Int
    var allowPrivateNetwork: Bool
    var expectedEdited: Bool

    init(_ existing: Value) {
        source = existing
        let creating = existing == .null
        id = creating ? FingerprintID.fresh() : existing.id
        name = existing["name"].text
        baseUrl = existing["baseUrl"].text
        requestedModel = existing["requestedModel"].text
        expectedModel = existing["expectedModel"].text
        expectedEdited = !creating
        aliasesText = existing["acceptedAliases"].rows.map(\.text).joined(separator: ", ")
        let recipe = existing["recipe"]["id"].text
        recipeId = FingerprintRecipe.all.contains(recipe) ? recipe : FingerprintRecipe.identity
        let savedPreset = existing["recipe"]["preset"].text
        preset = FingerprintRecipe.presets.contains(savedPreset) ? savedPreset : "standard"
        let cap = Int(existing["recipe"]["outputCap"].count ?? 128)
        outputCap = FingerprintRecipe.capOptions.contains(cap) ? cap : 128
        allowPrivateNetwork = existing["allowPrivateNetwork"].yes
        adapter = FingerprintProtocol(rawValue: existing["protocol"].text) ?? .chat
    }

    var adapter: FingerprintProtocol

    var creating: Bool { source == .null }

    var normalizedBase: String { FingerprintBaseURL.normalized(baseUrl) }

    var destination: String? {
        FingerprintBaseURL.resolved(base: baseUrl, path: adapter.path)
    }

    var sourceBase: String { FingerprintBaseURL.normalized(source["baseUrl"].text) }

    var destinationChanged: Bool {
        creating || normalizedBase != sourceBase
    }

    var protocolChanged: Bool {
        creating || source["protocol"].text != adapter.rawValue
    }

    var credentialConfigured: Bool { source["credentialConfigured"].yes }

    var keyRequired: Bool {
        creating || !credentialConfigured || destinationChanged || protocolChanged
    }

    var requiresPrivateOptIn: Bool { FingerprintBaseURL.needsPrivateOptIn(baseUrl) }

    var allowedPresets: [String] {
        FingerprintRecipe.presets(for: adapter, options: .null)
    }

    var acceptedAliases: [String]? {
        let pieces = aliasesText.split(separator: ",", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        var seen = [String]()
        for piece in pieces {
            guard FingerprintIdentifier.isValid(piece) else { return nil }
            if !seen.contains(piece) { seen.append(piece) }
        }
        return seen.count <= 10 ? seen : nil
    }

    var aliasesInvalid: Bool { acceptedAliases == nil }

    mutating func setRequested(_ value: String) {
        requestedModel = value
        if !expectedEdited { expectedModel = value }
    }

    mutating func setExpected(_ value: String) {
        expectedEdited = true
        expectedModel = value
    }

    mutating func normalizeForProtocol() {
        if !FingerprintRecipe.presets(for: adapter, options: .null).contains(preset) {
            preset = "standard"
        }
        if !FingerprintRecipe.all.contains(recipeId) { recipeId = FingerprintRecipe.identity }
        if !FingerprintRecipe.capOptions.contains(outputCap) { outputCap = 128 }
    }

    func issues(secret: String) -> [FingerprintDraftIssue] {
        var result = [FingerprintDraftIssue]()
        if !FingerprintName.isValid(name) { result.append(.name) }
        if !FingerprintBaseURL.isValid(baseUrl) { result.append(.base) }
        if !FingerprintIdentifier.isValid(requestedModel.trimmingCharacters(in: .whitespacesAndNewlines)) {
            result.append(.requestedModel)
        }
        if !FingerprintIdentifier.isValid(expectedModel.trimmingCharacters(in: .whitespacesAndNewlines)) {
            result.append(.expectedModel)
        }
        if aliasesInvalid { result.append(.aliases) }
        if !FingerprintRecipe.all.contains(recipeId) { result.append(.recipe) }
        if !FingerprintRecipe.presets(for: adapter, options: .null).contains(preset) { result.append(.preset) }
        if !FingerprintRecipe.capOptions.contains(outputCap) { result.append(.outputCap) }
        if keyRequired && secret.isEmpty { result.append(.credentialRequired) }
        else if !secret.isEmpty && !FingerprintCredential.isValid(secret) { result.append(.credentialInvalid) }
        return result
    }

    func canSave(secret: String) -> Bool { issues(secret: secret).isEmpty }

    var keyLabelKey: String {
        if creating { return "API key" }
        if keyRequired { return "New API key" }
        return "Replace API key (optional)"
    }

    var credentialStatusKey: String {
        if creating { return "No API key configured" }
        return credentialConfigured ? "API key configured" : "No API key configured"
    }

    var ceilingText: String {
        FingerprintPresentation.ceilingText(recipeId: recipeId, outputCap: outputCap)
    }

    var previewText: String {
        let requested = requestedModel.trimmingCharacters(in: .whitespacesAndNewlines)
        let expected = expectedModel.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !requested.isEmpty, !expected.isEmpty else { return "" }
        return String(format: tr("Send %@. Expect %@."), requested, expected)
    }

    func payload(secret: String) -> Value {
        let aliases = acceptedAliases ?? []
        var body: [String: Value] = [
            "name": .string(name.trimmingCharacters(in: .whitespacesAndNewlines)),
            "baseUrl": .string(normalizedBase),
            "protocol": .string(adapter.rawValue),
            "requestedModel": .string(requestedModel.trimmingCharacters(in: .whitespacesAndNewlines)),
            "expectedModel": .string(expectedModel.trimmingCharacters(in: .whitespacesAndNewlines)),
            "acceptedAliases": .list(aliases.map(Value.string)),
            "recipe": .map([
                "id": .string(recipeId),
                "preset": .string(preset),
                "outputCap": .number(Decimal(outputCap))
            ]),
            "allowPrivateNetwork": .flag(allowPrivateNetwork)
        ]
        if creating {
            body["profileId"] = .string(id)
            if !secret.isEmpty {
                body["credential"] = .map(["kind": .string("api_key"), "apiKey": .string(secret)])
            }
        } else {
            body["baseRevision"] = FingerprintJSON.baseRevision(source)
            if !secret.isEmpty {
                body["replaceCredential"] = .map(["kind": .string("api_key"), "apiKey": .string(secret)])
            }
        }
        return .map(body)
    }
}

enum FingerprintPresentation {
    static func protocolLabel(_ raw: String) -> String {
        FingerprintProtocol(rawValue: raw)?.title ?? raw
    }

    static func recipeLabel(_ raw: String) -> String { FingerprintRecipe.label(raw) }
    static func presetLabel(_ raw: String) -> String { FingerprintRecipe.presetLabel(raw) }

    static func identityLabel(_ raw: String) -> String {
        switch raw {
        case "expected": tr("Matches expected")
        case "accepted_alias": tr("Accepted alias")
        case "unexpected": tr("Unexpected reported name")
        case "mixed": tr("Mixed reported names")
        case "unknown": tr("Unknown")
        default: tr("Unknown")
        }
    }

    static func behaviorLabel(_ raw: String) -> String {
        switch raw {
        case "not_requested": tr("Not checked")
        case "no_reference": tr("No reference")
        case "inconclusive": tr("Inconclusive")
        case "consistent": tr("Consistent with reference")
        case "drift_candidate": tr("Drift candidate")
        default: tr("Unknown")
        }
    }

    static func profileIdentity(_ profile: Value) -> String {
        let last = profile["last"]
        return last == .null ? tr("Not checked") : identityLabel(last["identity"].text)
    }

    static func profileBehavior(_ profile: Value) -> String {
        let last = profile["last"]
        return last == .null ? tr("Not checked") : behaviorLabel(last["behavior"].text)
    }

    static func runIsPending(_ run: Value) -> Bool {
        ["queued", "running"].contains(run["state"].text)
    }

    static func runIdentity(_ run: Value) -> String {
        runIsPending(run) ? tr("Not checked") : identityLabel(run["identity"].text)
    }

    static func runBehavior(_ run: Value) -> String {
        runIsPending(run) ? tr("Not checked") : behaviorLabel(run["behavior"].text)
    }

    static func stateLabel(_ raw: String) -> String {
        switch raw {
        case "queued": tr("Queued")
        case "running": tr("Running")
        case "completed": tr("Completed")
        case "failed": tr("Failed")
        case "cancelled": tr("Cancelled")
        case "interrupted": tr("Interrupted")
        case "dispatched": tr("Sent")
        default: raw.isEmpty ? tr("Unknown") : raw
        }
    }

    static func alertStateLabel(_ raw: String) -> String {
        switch raw {
        case "open": tr("Needs attention")
        case "acknowledged": tr("Acknowledged")
        case "resolved": tr("Resolved")
        default: raw.isEmpty ? tr("Unknown") : raw
        }
    }

    static func sourceLabel(_ raw: String) -> String {
        switch raw {
        case "manual": tr("Manual")
        case "scheduled": tr("Scheduled")
        default: raw.isEmpty ? tr("Unknown") : raw
        }
    }

    static func outcomeLabel(_ raw: String) -> String {
        switch raw {
        case "": tr("Unknown")
        case "ok": tr("Complete")
        case "partial": tr("Partial")
        case "provider_error": tr("Provider error")
        case "transport_error": tr("Transport error")
        case "invalid_response": tr("Invalid response")
        case "insufficient_output": tr("Insufficient output")
        case "blocked": tr("Blocked")
        case "cancelled": tr("Cancelled")
        case "unknown_dispatch": tr("Unknown dispatch")
        case "timeout": tr("Timeout")
        case "output_limit": tr("Output budget exhausted")
        case "empty_output": tr("Empty output")
        case "response_too_large": tr("Response too large")
        case "provider_auth_failed": tr("Provider authentication failed")
        case "provider_rate_limited": tr("Provider rate limit")
        case "provider_rejected": tr("Provider rejected the request")
        case "unsupported_parameter": tr("Unsupported parameter")
        case "invalid_model": tr("Invalid model")
        case "redirect_blocked": tr("Redirect blocked")
        case "dns_failure": tr("DNS failure")
        case "unsafe_endpoint": tr("Unsafe destination")
        case "binding_unavailable": tr("Credential binding unavailable")
        case "keyring_unavailable": tr("Credential keyring unavailable")
        default: FingerprintIssue.Code(rawValue: raw).map { tr("fp." + $0.rawValue) } ?? raw
        }
    }

    static func severityLabel(_ raw: String) -> String {
        switch raw {
        case "warning": tr("Warning")
        case "high": tr("High")
        default: raw.isEmpty ? tr("Unknown") : raw
        }
    }

    static func familyLabel(_ raw: String) -> String {
        switch raw {
        case "identity": tr("Identity")
        case "behavior": tr("Behavior")
        case "availability": tr("Availability")
        case "coverage": tr("Coverage")
        case "schedule": tr("Schedule")
        case "configuration": tr("Configuration")
        case "destination": tr("Destination")
        case "credential": tr("Credential")
        default: raw.isEmpty ? tr("Unknown") : raw
        }
    }

    static func causeLabel(_ raw: String) -> String {
        switch raw {
        case "": tr("Unknown")
        case "unexpected_identity": tr("Unexpected reported name")
        case "mixed_identity": tr("Mixed reported names")
        case "behavior_drift": tr("Behavior drift candidate")
        case "output_budget": tr("Insufficient output budget")
        case "missing_model": tr("Model not reported")
        case "label_redacted": tr("Reported name suppressed")
        case "unscorable_comparison": tr("Unscorable comparison samples")
        case "incomplete_batch": tr("Incomplete batch")
        default: outcomeLabel(raw)
        }
    }

    static func suggestedActionLabel(_ raw: String) -> String {
        switch raw {
        case "review_alias": tr("Review alias")
        case "replace_credential": tr("Replace key")
        case "change_preset": tr("Change preset")
        case "compare_with_reference": tr("Compare with reference")
        case "check_destination": tr("Check destination")
        case "review_hold": tr("Review hold")
        case "retry_later": tr("Retry later")
        case "none": tr("No action needed")
        default: raw.isEmpty ? tr("No action needed") : raw
        }
    }

    static func reported(_ observed: Value) -> String {
        let rows = observed.rows
        guard !rows.isEmpty else { return tr("Unknown") }
        return rows.map { row in
            let model = row["model"].text
            if let count = row["count"].count { return "\(model) ×\(count)" }
            return model
        }.joined(separator: ", ")
    }

    static func lastReported(_ profile: Value) -> String {
        let last = profile["last"]
        guard last != .null else { return tr("Not checked") }
        return reported(last["observed"])
    }

    static func lastCheck(_ profile: Value) -> String {
        let last = profile["last"]
        if last != .null {
            let at = last["at"].text
            if !at.isEmpty { return FingerprintTime.local(at) }
        }
        let good = profile["lastGoodAt"].text
        if !good.isEmpty { return FingerprintTime.local(good) }
        return tr("Not checked")
    }

    static func lastOutcome(_ profile: Value) -> String {
        let last = profile["last"]
        guard last != .null else { return tr("Not checked") }
        return outcomeLabel(last["outcome"].text)
    }

    static func repairHint(_ reason: String) -> String {
        switch reason {
        case "missing_credential": tr("Add an API key before scheduling checks.")
        case "manual_check_required": tr("Run a successful manual check with the current settings first.")
        case "dispatch_disabled": tr("Automatic checks are disabled by the Hub operator.")
        case "worker_paused": tr("The Hub worker is paused. Automatic checks resume when it is ready.")
        case "worker_unavailable": tr("The Hub worker is unavailable. Try again later.")
        case "keyring_unavailable": tr("The Hub credential keyring is unavailable. Ask the operator to repair it.")
        case "": tr("The Hub is not ready to run checks right now.")
        default: String(format: tr("Blocked: %@"), outcomeLabel(reason))
        }
    }

    static func scheduleSummary(_ profile: Value, now: Date = .now) -> String {
        let schedule = profile["schedule"]
        let blocked = profile["scheduleBlockedReason"].text
        if !blocked.isEmpty { return tr("Blocked") + " · " + repairHint(blocked) }
        let pause = schedule["pauseReason"].text
        if !pause.isEmpty { return tr("Paused") + " · " + outcomeLabel(pause) }
        if schedule["enabled"].yes {
            if let until = FingerprintTime.date(schedule["blockedUntil"].text), until > now {
                return tr("Blocked until") + " " + FingerprintTime.local(until)
            }
            if let next = FingerprintSchedule.nextDate(profile) {
                return tr("Enabled") + " · " + tr("Next check") + " " + FingerprintTime.local(next)
            }
            return tr("Enabled")
        }
        if let until = FingerprintTime.date(schedule["blockedUntil"].text), until > now {
            return tr("Deferred until") + " " + FingerprintTime.local(until)
        }
        return tr("Off")
    }

    static func workerBanner(status: Value, options: Value) -> String? {
        guard status != .null else { return nil }
        let execution = options["execution"]
        let state = status["executionState"].text.isEmpty ? execution["state"].text : status["executionState"].text
        // A live status clears the blocker even if options was fetched while paused.
        let reasonRaw = status["executionState"].text.isEmpty
            ? execution["blockedReason"].text : status["blockedReason"].text
        let keyringBlocked = status["keyringReady"] == .flag(false) || state == "keyring_unavailable"
        let dispatchBlocked = status["dispatchEnabled"] == .flag(false) || state == "dispatch_disabled"
        let workerBlocked = status["workerReady"] == .flag(false) || state == "worker_unavailable"
        if keyringBlocked { return repairHint("keyring_unavailable") }
        if dispatchBlocked { return repairHint("dispatch_disabled") }
        if workerBlocked { return repairHint("worker_unavailable") }
        if !reasonRaw.isEmpty { return repairHint(reasonRaw) }
        if state == "paused" { return repairHint("worker_paused") }
        if state == "blocked" { return tr("The Hub has blocked checks. Review the blocked reason before retrying.") }
        if state == "ready", status["ready"].yes { return nil }
        if state.isEmpty && status["ready"].yes { return nil }
        if !status["ready"].yes || (state != "ready" && !state.isEmpty) {
            return tr("The Hub is not ready to run checks right now.")
        }
        return nil
    }

    static func planText(requests: Int, outputUnits: Int) -> String {
        let units = outputUnits.formatted()
        if requests == 1 {
            return String(format: tr("1 request · up to %@ output units · may incur charges"), units)
        }
        return String(format: tr("%@ requests · up to %@ output units · may incur charges"),
                      requests.formatted(), units)
    }

    static func ceilingText(recipeId: String, outputCap: Int, options: Value = .null) -> String {
        let requests = FingerprintRecipe.requests(recipeId, options: options)
        return planText(requests: requests, outputUnits: requests * max(0, outputCap))
    }

    static func isReferenceCandidate(_ run: Value) -> Bool {
        guard run["state"].text == "completed", run["source"].text == "manual",
              run["recipe"]["id"].text == FingerprintRecipe.comparison,
              run["outcome"].text == "ok", run["eligible"].yes else { return false }
        let identity = run["identity"].text
        return identity == "expected" || identity == "accepted_alias"
    }

    static func matchesReferenceLineage(_ run: Value, profile: Value) -> Bool {
        guard let revision = profile["evidenceRevision"].count, !profile["planVersion"].text.isEmpty else { return false }
        return run["evidenceRevision"].count == revision &&
            run["planVersion"].text == profile["planVersion"].text &&
            run["referenceId"].text == profile["referenceId"].text
    }

    static func openIncidentCount(_ profile: Value, fallback: [String: Int]) -> Int {
        if let count = profile["openIncidentCount"].count { return Int(count) }
        if let count = profile["openIncidents"].count { return Int(count) }
        if let count = profile["incidents"]["open"].count { return Int(count) }
        return fallback[profile.id] ?? 0
    }

    static func usageText(_ usage: Value, key: String) -> String {
        guard let count = usage[key].count else { return tr("Unknown") }
        return count.formatted()
    }

    static func costBoundsText(_ bounds: Value) -> String {
        guard bounds != .null, let requests = bounds["requests"].count,
              let units = bounds["maxOutputUnits"].count else { return tr("Unknown") }
        return planText(requests: Int(requests), outputUnits: Int(units))
    }

    static func changedTasksText(_ run: Value) -> String? {
        guard let changed = run["changed"].count else { return nil }
        if let comparable = run["comparable"].count {
            return String(format: tr("%lld of %lld stable answers changed"), changed, comparable)
        }
        return String(format: tr("%lld stable answers changed"), changed)
    }

    static func finishReasonLabel(_ raw: String) -> String {
        let key = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !key.isEmpty else { return tr("Unknown") }
        let localized = tr("fp.finish." + key)
        return localized == "fp.finish." + key ? raw : localized
    }

    static func resolutionLabel(_ raw: String) -> String {
        let key = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !key.isEmpty else { return tr("Unknown") }
        let localized = tr("fp.resolution." + key)
        return localized == "fp.resolution." + key ? outcomeLabel(raw) : localized
    }

    static func reasonCodeLabel(_ raw: String) -> String {
        let key = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !key.isEmpty else { return "" }
        let cause = causeLabel(key)
        if cause != key { return cause }
        let outcome = outcomeLabel(key)
        if outcome != key { return outcome }
        return key
    }

    static func duration(run: Value, now: Date = .now) -> String? {
        guard let start = FingerprintTime.date(run["startedAt"].text)
                ?? FingerprintTime.date(run["queuedAt"].text) else { return nil }
        let end = FingerprintTime.date(run["finishedAt"].text)
            ?? (runIsPending(run) ? now : nil)
        guard let end, end >= start else { return nil }
        let seconds = end.timeIntervalSince(start)
        if seconds < 1 { return String(format: tr("fp.duration.ms"), Int64((seconds * 1000).rounded())) }
        if seconds < 60 { return String(format: tr("fp.duration.sec"), seconds) }
        return String(format: tr("fp.duration.minSec"), Int64(Int(seconds) / 60), Int64(Int(seconds) % 60))
    }
}
