import Foundation
import Observation
@preconcurrency import UserNotifications

struct ProbeDraft: Equatable {
    static let subscriptions: Set<String> = [
        "codex", "antigravity", "claude", "cursor", "copilot", "gemini",
        "grok", "warp", "qoder", "opencode", "ollama"
    ]
    static let intervals = [360, 720, 1440, 10080]
    static let intervalRange = 30...10080
    var fixedProtocol: String? {
        switch provider {
        case "codex": "codex_cli"
        case "antigravity": "antigravity"
        default: nil
        }
    }
    static let protocols = ["openai_chat", "openai_responses", "anthropic_messages"]
    let provider: String
    var quota: Bool
    var fingerprint: Bool
    var accepted: String
    var channel: String
    var base: String
    var allowPrivate: Bool
    var models: [Value]
    var scheduled: Bool
    var daily: Bool
    var minutes: Int
    var time: String
    var zone: String

    init(_ account: Value) {
        let config = account["fingerprintConfig"], schedule = config["schedule"]
        provider = account["provider"].text
        quota = account["quotaProbeEnabled"] != .flag(false)
        fingerprint = account["fingerprintProbeEnabled"].yes
        accepted = account["disclaimerAcceptedVersion"].text
        channel = Self.protocols.contains(config["protocol"].text) ? config["protocol"].text : Self.protocols[0]
        base = config["baseUrl"].text
        allowPrivate = config["allowPrivateNetwork"].yes
        models = config["models"].rows
        scheduled = schedule["enabled"].yes
        daily = schedule["mode"].text == "daily_time"
        minutes = Int(schedule["intervalMinutes"].count ?? 1440)
        time = schedule["timeOfDay"].text.isEmpty ? "09:00" : schedule["timeOfDay"].text
        zone = schedule["timeZone"].text.isEmpty ? TimeZone.current.identifier : schedule["timeZone"].text
    }

    func needsConsent(_ version: String) -> Bool {
        Self.subscriptions.contains(provider) && (version.isEmpty || accepted != version)
    }

    mutating func add(_ input: String, expected: String = "", aliases: String = "") -> Bool {
        let name = input.trimmingCharacters(in: .whitespacesAndNewlines)
        let target = expected.trimmingCharacters(in: .whitespacesAndNewlines)
        let alternate = aliases.split { $0.isWhitespace || $0 == "," || $0 == "，" }.map(String.init)
        let identifiers = [name, target.isEmpty ? name : target] + alternate
        guard models.count < 10, !models.contains(where: { $0["requestedModel"].text == name }),
              alternate.count <= 32, identifiers.allSatisfy({
                  !$0.contains("://") && $0.range(of: #"\A[A-Za-z0-9][A-Za-z0-9._:/+-]{0,159}\z"#,
                                                  options: .regularExpression) != nil
              }) else { return false }
        models.append(.map(["requestedModel": .string(name), "expectedModel": .string(identifiers[1]),
                            "acceptedAliases": .list(alternate.map(Value.string))]))
        return true
    }

    var valid: Bool {
        if fingerprint && models.isEmpty { return false }
        if scheduled && !daily && !Self.intervalRange.contains(minutes) { return false }
        if scheduled && daily && (time.range(of: #"^(?:[01]\d|2[0-3]):[0-5]\d$"#, options: .regularExpression) == nil ||
                     TimeZone(identifier: zone) == nil) { return false }
        if fixedProtocol == nil && !base.isEmpty {
            guard let url = URLComponents(string: base), let scheme = url.scheme, ["http", "https"].contains(scheme),
                  url.host != nil, url.user == nil, url.password == nil, url.query == nil, url.fragment == nil
            else { return false }
        }
        return true
    }

    func patch(version: String) -> Value {
        var schedule: Value = .map(["enabled": .flag(scheduled), "mode": .string(daily ? "daily_time" : "interval")])
        if !scheduled { schedule = .map(["enabled": .flag(false)]) }
        else if daily {
            schedule["timeOfDay"] = .string(time)
            schedule["timeZone"] = .string(zone)
        } else { schedule["intervalMinutes"] = .number(Decimal(minutes)) }
        var config: Value = .map(["protocol": .string(fixedProtocol ?? channel),
                                  "models": .list(models), "schedule": schedule])
        if fixedProtocol == nil {
            config["baseUrl"] = .string(base)
            config["allowPrivateNetwork"] = .flag(allowPrivate)
        }
        var body: Value = .map(["quotaProbeEnabled": .flag(quota), "fingerprintProbeEnabled": .flag(fingerprint),
                                "fingerprintConfig": config])
        if !version.isEmpty && accepted == version { body["disclaimerAcceptedVersion"] = .string(version) }
        return body
    }
}

struct AccountPreferences: Equatable {
    var alias: String
    var group: String
    var note: String
    var mismatch: Bool
    var stale: Bool
    var lowQuota: Bool
    var quotaMinutes: Int

    init(_ value: Value) {
        alias = value["alias"].text
        group = value["group"].text
        note = value["note"].text
        mismatch = value["notifyMismatch"] != .flag(false)
        stale = value["notifyStale"].yes
        lowQuota = value["notifyLowQuota"].yes
        quotaMinutes = Int(value["quotaIntervalMinutes"].count ?? 0)
    }

    var valid: Bool {
        alias.utf16.count <= 64 && group.utf16.count <= 64 && note.utf16.count <= 256 &&
            (quotaMinutes == 0 || (5...10080).contains(quotaMinutes))
    }

    func changes(from saved: AccountPreferences, reported: Bool) -> [String: Value] {
        var changes = [String: Value]()
        if alias != saved.alias { changes["alias"] = .string(alias) }
        if group != saved.group { changes["group"] = .string(group) }
        if note != saved.note { changes["note"] = .string(note) }
        if mismatch != saved.mismatch { changes["notifyMismatch"] = .flag(mismatch) }
        if stale != saved.stale { changes["notifyStale"] = .flag(stale) }
        if lowQuota != saved.lowQuota { changes["notifyLowQuota"] = .flag(lowQuota) }
        if !reported && quotaMinutes != saved.quotaMinutes {
            changes["quotaIntervalMinutes"] = .number(Decimal(quotaMinutes))
        }
        return changes
    }
}

struct AccountAlert: Identifiable {
    let id: String
    let accountId: String
    init?(_ row: Value) {
        guard row["kind"].text == "fingerprint_mismatch", row["state"].text == "open",
              let alert = try? Hub.accountSegment(row["alertId"].text),
              let account = try? Hub.accountSegment(row["accountId"].text) else { return nil }
        id = alert
        accountId = account
    }

    static func open(_ rows: [Value]) -> [AccountAlert] {
        var ids = Set<String>()
        return rows.compactMap(AccountAlert.init).filter { ids.insert($0.id).inserted }
    }
}

@MainActor @Observable
final class AccountFeed {
    var alerts = [AccountAlert]()
    var supported = false
    var directory = false
    var managedAvailable = true
    var accountPath: String { directory ? "account-directory" : "accounts" }
    var version = ""
    var changed = 0
    private var sequence = 0
    private var invalidated = false

    func invalidate() {
        invalidated = true
        sequence += 1
        alerts = []
    }

    func follow(_ hub: Hub) async {
        guard hub.canManageFingerprints else { return }
        while !Task.isCancelled && !invalidated {
            do {
                let auth = try await hub.call("capabilities")
                guard !Task.isCancelled, !invalidated else { return }
                let caps = auth["capabilities"]
                let authorized = auth["authenticated"].yes && caps["hubAccounts"] != .flag(false)
                supported = authorized && caps["accountProbes"].yes
                managedAvailable = authorized
                directory = auth["authenticated"].yes && caps["accountDirectory"].yes
                version = caps["disclaimerVersion"].text
                guard supported else { alerts = []; return }
                break
            } catch { try? await Task.sleep(for: .seconds(30)) }
        }
        while !Task.isCancelled && !invalidated {
            await refresh(hub)
            try? await Task.sleep(for: .seconds(30))
        }
    }

    func refresh(_ hub: Hub) async {
        guard supported, !invalidated else { return }
        sequence += 1
        let current = sequence
        guard let doc = try? await hub.call("accounts/alerts", query: ["state": "open"]),
              !Task.isCancelled, current == sequence, supported else { return }
        alerts = AccountAlert.open(doc["alerts"].rows)
        for alert in alerts {
            guard !Task.isCancelled, current == sequence else { return }
            await AccountNotifications.shared.post(alert)
        }
    }

    func acknowledge(_ alert: AccountAlert, hub: Hub) async throws {
        guard supported, !invalidated else { return }
        _ = try await hub.call("accounts/alerts/" + alert.id + "/ack", "POST")
        sequence += 1
        alerts.removeAll { $0.id == alert.id }
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [alert.id])
    }
}

// Only opaque routing identifiers leave the app. A tap never starts a probe.
@MainActor @Observable
final class AccountNotifications: NSObject, UNUserNotificationCenterDelegate {
    static let shared = AccountNotifications()
    var target: String?
    private let seenKey = "accountMismatchNotificationIDs"
    private var seen = UserDefaults.standard.stringArray(forKey: "accountMismatchNotificationIDs") ?? []

    static func install() { UNUserNotificationCenter.current().delegate = shared }

    func post(_ alert: AccountAlert) async {
        guard !seen.contains(alert.id) else { return }
        let center = UNUserNotificationCenter.current()
        let status = await center.notificationSettings().authorizationStatus
        guard status == .authorized || status == .provisional, !Task.isCancelled, !seen.contains(alert.id) else { return }
        let content = UNMutableNotificationContent()
        content.title = tr("probe_notify_title")
        content.body = tr("probe_warning")
        content.userInfo = ["accountId": alert.accountId]
        seen = Array((seen + [alert.id]).suffix(512))
        do {
            try await center.add(UNNotificationRequest(identifier: alert.id, content: content, trigger: nil))
            UserDefaults.standard.set(seen, forKey: seenKey)
        } catch { seen.removeAll { $0 == alert.id } }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                           withCompletionHandler completion: @escaping (UNNotificationPresentationOptions) -> Void) {
        completion([.banner, .list])
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                           withCompletionHandler completion: @escaping () -> Void) {
        if let id = response.notification.request.content.userInfo["accountId"] as? String {
            Task { @MainActor in self.target = id }
        }
        completion()
    }
}
