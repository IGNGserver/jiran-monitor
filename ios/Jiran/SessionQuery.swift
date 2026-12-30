import Foundation

struct SessionQuery: Equatable {
    var scope: Scope
    var dates: [String: String] = [:]
    var device = ""
    var model = ""
    var client = ""
    var project = ""
    var search = ""
    var sort = "lastUsedAt"

    func parameters(cursor: String) -> [String: String] {
        ["period": scope.rawValue, "model": model, "client": client, "project": project,
         "deviceId": device, "q": search, "cursor": cursor, "limit": "100",
         "sort": sort, "order": sort == "client" ? "asc" : "desc"].filter { !$0.value.isEmpty }
    }

    // Calendar ranges and older Hubs provide rows instead of a query endpoint.
    func matching(_ rows: [Value]) -> [Value] {
        rows.filter { row in
            guard model.isEmpty || row["models"][model] != .null,
                  client.isEmpty || row["client"].text == client else { return false }
            if !project.isEmpty {
                let keys = [row["projectId"].text, row["projectLabel"].text, row["projectKey"].text,
                            row.deviceID + ":" + row["projectId"].text]
                if !keys.contains(project) { return false }
            }
            guard !search.isEmpty else { return true }
            let fields = [row.name, row.deviceID, row["client"].text, row["projectLabel"].text,
                          row["projectId"].text, row.first("sessionId", "key")] + Array(row["models"].dict.keys)
            return fields.contains { $0.localizedCaseInsensitiveContains(search) }
        }.sorted { left, right in
            switch sort {
            case "client":
                let a = left["client"].text, b = right["client"].text
                if a != b { return a.localizedStandardCompare(b) == .orderedAscending }
            case "lastUsedAt":
                let a = left.first("lastUsedAt", "startedAt"), b = right.first("lastUsedAt", "startedAt")
                if a != b { return a > b }
            default:
                let a = left[sort].decimal ?? -1, b = right[sort].decimal ?? -1
                if a != b { return a > b }
            }
            return left.sessionKey < right.sessionKey
        }
    }
}

extension Value {
    var sessionKey: String { first("key", "sessionId") }
    var sessionTitle: String { first("projectLabel", "projectId", "sessionId", "key") }
}

struct SessionResults {
    var rows: [Value] = []
    var total = 0
    var cursor = ""
    var partial = false
    var paginated = false

    mutating func merge(_ doc: Value, appending: Bool) {
        paginated = appending
        var seen = appending ? Set(rows.map(\.sessionKey)) : []
        let incoming = doc["sessions"].rows.filter { seen.insert($0.sessionKey).inserted }
        rows = appending ? rows + incoming : incoming
        total = Int(doc["total"].count ?? Int64(rows.count))
        cursor = doc["nextCursor"].text
    }
}

struct SessionRequest: Equatable {
    enum Source: Equatable {
        case local(Value), legacy, indexed
    }

    let query: SessionQuery
    let source: Source
    private(set) var revision: String
    let retry: Int
    let nextPage: Int

    @MainActor
    init?(app: Workspace, query: SessionQuery, nextPage: Int) {
        guard app.stats.validStats, app.period != .null else { return nil }
        let capabilities = app.stats["capabilities"]
        if query.scope.range || !capabilities["sessionList"].yes ||
            (!capabilities["sessionQuery"].yes && !query.device.isEmpty) {
            guard !app.waitingForDeviceDetail else { return nil }
            source = .local(app.period["sessions"])
        } else {
            source = capabilities["sessionQuery"].yes ? .indexed : .legacy
        }
        self.query = query
        self.nextPage = nextPage
        retry = app.retry
        revision = app.stats["sessionRevision"][query.scope.rawValue].text
    }

    // A live revision must not replace several pages with just the first 100
    // sessions. Leave those rows mounted until an explicit refresh or new query.
    func preservingPages(after previous: Self?, paginated: Bool) -> Self {
        guard source == .indexed, let previous, previous.source == .indexed,
              previous.query == query, previous.retry == retry,
              paginated || previous.nextPage != nextPage else { return self }
        var retained = self
        retained.revision = previous.revision
        return retained
    }

    func load(hub: Hub, previous: SessionResults, append: Bool) async throws -> SessionResults {
        switch source {
        case .local(let sessions):
            let list = sessions.dict.map { key, value in
                var row = value
                row["key"] = .string(key)
                return row
            }
            let rows = query.matching(list)
            return SessionResults(rows: rows, total: rows.count)
        case .legacy:
            let doc = try await hub.call("sessions", query: ["period": query.scope.rawValue])
            let list = doc["sessions"].rows
            let rows = query.matching(list)
            return SessionResults(rows: rows, total: rows.count, partial: (doc["total"].count ?? 0) > Int64(list.count))
        case .indexed:
            let cursor = append ? previous.cursor : ""
            let doc = try await hub.call("sessions", query: query.parameters(cursor: cursor))
            var result = previous
            result.merge(doc, appending: append)
            return result
        }
    }
}
