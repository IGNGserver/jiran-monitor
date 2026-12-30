import SwiftUI
import WidgetKit
import Observation

@MainActor @Observable
final class Workspace {
    var hub = Connection.read().map(Hub.init)
    var accounts = AccountFeed()
    var fingerprints = FingerprintFeed()
    var stats = Value.null
    var scope = Scope.today
    var start = Date.now
    var end = Date.now
    var filter = "" {
        didSet { if filter != oldValue { historyDevice = filter } }
    }
    var historyDevice = ""
    var detail = Value.null
    var result: RangeResult?
    var rangeError = ""
    var banner = ""
    var live = false
    var updated: Date?
    var generation = UUID()
    var now = Date.now
    var rates = Value.null
    var comparison = [String]()
    private var revision = 0
    enum WidgetSync: Equatable {
        case unavailable, waiting, saved(Date), failed
    }
    private(set) var widgetSync: WidgetSync = Snapshot.file == nil ? .unavailable : .waiting
    private var lastWidget = Date.distantPast
    private var lastRate = Date.distantPast
    var retry = 0
    var clock: FleetClock { FleetClock(stats["fleetTimeZone"].text) }
    var query: [String:String] { clock.bounds(scope,now:now,start:start,end:end) }
    var device: Value { stats.devices.first { $0.deviceID == filter } ?? .null }
    var detailKey: String { filter + "|" + device.first("detailRevision","updatedAt","receivedAt") }
    var rangeKey: String { scope.rawValue + query.descriptionSorted + String(retry) }
    var period: Value {
        if scope.range { return result?.resolve(scope,query) ?? .null }
        let source = filter.isEmpty ? stats : (detail.deviceID == filter ? detail : device)
        return source["periods"][scope.rawValue]
    }
    func historyKey(for filter: String) -> String {
        filter + "|" + stats.first(filter.isEmpty ? "historyRevision" : "deviceHistoryRevision","updatedAt")
    }
    func money(_ code: String) -> Money { Money(code:code,rate:rates[code].decimal) }

    func replace(_ next: Hub?) async throws {
        if let next { try next.connection.save() } else { try Connection.remove() }
        let old = hub
        accounts.invalidate()
        accounts = AccountFeed()
        fingerprints.invalidate()
        fingerprints = FingerprintFeed()
        generation = UUID()
        revision += 1
        stats = .null
        detail = .null
        rates = .null
        lastRate = .distantPast
        lastWidget = .distantPast
        updated = nil
        live = false
        result = nil
        filter = ""
        historyDevice = ""
        comparison = []
        scope = .today
        rangeError = ""
        banner = ""
        if widgetSync != .unavailable {
            Snapshot.clear()
            widgetSync = .waiting
            WidgetCenter.shared.reloadAllTimelines()
        }
        hub = next
        if let old, !old.connection.legacy, old.connection.token != next?.connection.token {
            Task { _ = try? await old.call("auth/session","DELETE") }
        }
    }

    private func accept(_ doc: Value, _ id: UUID, streaming: Bool) {
        guard generation == id, !Task.isCancelled else { return }
        stats = doc
        revision += 1
        updated = .now
        now = .now
        if !filter.isEmpty && device == .null { filter = "" }
        if !historyDevice.isEmpty && !stats.devices.contains(where: { $0.deviceID == historyDevice }) {
            historyDevice = ""
        }
        banner = ""
        if streaming { live = true }
        publish(force: !streaming)
    }

    // Content follows the last accepted frame, including when only preferences
    // or exchange rates change. A local preview also works without an App Group.
    func widgetSnapshot() -> Snapshot? {
        guard stats.validStats, let updated else { return nil }
        let prefs = UserDefaults.standard
        return Snapshot(stats, money: money(prefs.string(forKey: "currency") ?? "USD"),
                        hide: prefs.bool(forKey: "hideCost"), now: updated,
                        minutes: prefs.object(forKey: "minutes") as? Int ?? 30,
                        accent: prefs.string(forKey: "navigationAccent") ?? "jiran",
                        appearance: prefs.string(forKey: "appearance") ?? "system",
                        serviceName: { Tool.name($0) })
    }

    func publish(force: Bool = false, hideCostChanged: Bool = false) {
        guard widgetSync != .unavailable else { return }
        guard force || Date.now.timeIntervalSince(lastWidget) > 30 else { return }
        guard let snapshot = widgetSnapshot() else {
            if hideCostChanged {
                Snapshot.clear()
                widgetSync = .waiting
                WidgetCenter.shared.reloadAllTimelines()
            }
            return
        }
        do {
            try snapshot.save()
            lastWidget = .now
            widgetSync = .saved(snapshot.timestamp)
            WidgetCenter.shared.reloadAllTimelines()
        } catch {
            widgetSync = .failed
            if hideCostChanged {
                Snapshot.clear()
                WidgetCenter.shared.reloadAllTimelines()
            }
        }
    }

    func refresh() async {
        guard let hub else { return }
        let id = generation, before = revision
        do {
            let doc = try await hub.summary()
            if before == revision { accept(doc,id,streaming:false) }
        } catch { if id == generation && !Task.isCancelled && before == revision { banner = error.localizedDescription } }
    }
    func refreshRates() async {
        guard let hub, Date.now.timeIntervalSince(lastRate) > 3600 else { return }
        let id = generation
        lastRate = .now
        if let doc = try? await hub.call("rates"), id == generation {
            rates = doc["rates"]
            publish(force:true)
        } else if id == generation { lastRate = Date.now.addingTimeInterval(-3300) }
    }
    func stream() async {
        guard let hub else { return }
        let id = generation
        defer { if id == generation { live = false } }
        var delay = 1
        while id == generation && !Task.isCancelled {
            await refresh()
            guard id == generation && !Task.isCancelled else { return }
            var cooldown = 0
            do {
                try await hub.listen { [weak self] value in
                    await self?.accept(value,id,streaming:true)
                }
            } catch {
                guard id == generation && !Task.isCancelled else { return }
                if case Failure.http(let code,let wait) = error {
                    if code == 401 || code == 403 {
                        try? await replace(nil)
                        banner = tr("Sign in again")
                        return
                    }
                    cooldown = wait
                }
                banner = error.localizedDescription
            }
            guard id == generation else { return }
            if live { delay = 1 }
            live = false
            try? await Task.sleep(for:.seconds(min(86400,max(cooldown,delay))))
            delay = min(delay*2,60)
        }
    }
    func loadDetail() async {
        guard let hub,!filter.isEmpty else { detail = .null; return }
        let key = detailKey, id = generation
        if device["periods"]["today"]["clients"] != .null { detail = device; return }
        do {
            let doc = try await hub.call("devices/"+Hub.segment(filter))
            guard key == detailKey,id == generation,!Task.isCancelled else { return }
            if doc["device"].deviceID == filter { detail = doc["device"] }
        } catch { if key == detailKey && id == generation && !Task.isCancelled { banner = error.localizedDescription } }
    }
    func loadRange() async {
        rangeError = ""
        guard let hub, scope.range else { return }
        let key = rangeKey, id = generation, selected = scope, params = query
        do {
            let doc = try await hub.call("usage/range",query:params)
            let answer = RangeResult(scope:selected,query:params,value:doc)
            guard answer.resolve(selected,params)["totalTokens"].count != nil else { throw Failure.invalid }
            if id == generation && key == rangeKey && !Task.isCancelled { result = answer }
        } catch { if id == generation && key == rangeKey && !Task.isCancelled { rangeError = error.localizedDescription } }
    }
}

extension Dictionary where Key == String, Value == String {
    var descriptionSorted: String { keys.sorted().map { $0+"="+(self[$0] ?? "") }.joined(separator:"&") }
}
