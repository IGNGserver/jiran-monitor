import Foundation
import Security

enum Failure: LocalizedError {
    case http(Int,Int), invalid, insecure, storage
    var errorDescription: String? {
        switch self {
        case .http(401,_), .http(403,_): return tr("Sign in again")
        case .http(409,_): return tr("Changed on Hub. Reload before saving.")
        case let .http(code,_): return String(format: tr("http.error"), Int64(code))
        case .invalid: return tr("Invalid response")
        case .insecure: return tr("Use HTTPS or allow local HTTP")
        case .storage: return tr("Keychain unavailable")
        }
    }
}

struct Connection: Codable, Sendable {
    let base: URL
    let token: String
    let legacy: Bool
    init(_ input: String, token: String, http: Bool, legacy: Bool = false) throws {
        let raw = input.trimmingCharacters(in:.whitespacesAndNewlines)
        guard var parts = URLComponents(string: raw.contains("://") ? raw : "https://"+raw),
              let host = parts.host?.lowercased(), !host.isEmpty, parts.user == nil,
              parts.password == nil, parts.query == nil, parts.fragment == nil else { throw Failure.invalid }
        if parts.scheme?.lowercased() != "https" {
            let ip = host.split(separator:".").compactMap { UInt8($0) }
            let local = host.hasSuffix(".local") || !host.contains(".") && !host.contains(":") ||
                (ip.count == 4 && host == ip.map(String.init).joined(separator:".") &&
                 (ip[0] == 10 || ip[0] == 127 || (ip[0] == 192 && ip[1] == 168) ||
                  (ip[0] == 172 && (16...31).contains(ip[1])) || (ip[0] == 100 && (64...127).contains(ip[1]))))
            guard parts.scheme == "http", http, local else { throw Failure.insecure }
        }
        if !parts.percentEncodedPath.hasSuffix("/") { parts.percentEncodedPath += "/" }
        guard let url = parts.url else { throw Failure.invalid }
        base = url
        self.token = token
        self.legacy = legacy
    }

    private static var key: [String:Any] {
        [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:Bundle.main.bundleIdentifier ?? "Jiran",
         kSecAttrAccount as String:"Hub"]
    }
    static func read() -> Connection? {
        var q = key
        q[kSecReturnData as String] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary,&item) == errSecSuccess, let d = item as? Data else { return nil }
        return try? JSONDecoder().decode(Self.self,from:d)
    }
    func save() throws {
        let attrs: [String:Any] = [kSecValueData as String:try JSONEncoder().encode(self),
            kSecAttrAccessible as String:kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        var status = SecItemUpdate(Self.key as CFDictionary, attrs as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(Self.key.merging(attrs) { $1 } as CFDictionary,nil)
        }
        guard status == errSecSuccess else { throw Failure.storage }
    }
    static func remove() throws {
        let code = SecItemDelete(key as CFDictionary)
        guard code == errSecSuccess || code == errSecItemNotFound else { throw Failure.storage }
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct Hub: Sendable {
    let connection: Connection
    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        return URLSession(configuration:config, delegate:NoRedirect(), delegateQueue:nil)
    }()
    static func segment(_ value: String) throws -> String {
        guard !["",".",".."].contains(value),
              let encoded = value.addingPercentEncoding(withAllowedCharacters:.alphanumerics) else { throw Failure.invalid }
        return encoded
    }
    // The account probe router uses the raw segment, including UUID hyphens.
    static func accountSegment(_ id: String) throws -> String {
        guard id.range(of: #"\A[A-Za-z0-9_-]{1,128}\z"#, options: .regularExpression) != nil else {
            throw Failure.invalid
        }
        return id
    }

    func request(_ path: String, _ method: String = "GET", _ body: Value? = nil,
                 query: [String:String] = [:]) throws -> URLRequest {
        guard var url = URLComponents(url:connection.base,resolvingAgainstBaseURL:false) else { throw Failure.invalid }
        url.percentEncodedPath += "api/" + path
        if !query.isEmpty {
            url.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
            // URLSearchParams decodes a literal plus as a space (e.g. a project named C++).
            url.percentEncodedQuery = url.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        guard let target = url.url else { throw Failure.invalid }
        var r = URLRequest(url: target, timeoutInterval: path.hasSuffix("/fingerprint/run") ? 600 : 25)
        r.httpMethod = method
        if !connection.token.isEmpty { r.setValue("Bearer "+connection.token,forHTTPHeaderField:"Authorization") }
        if let body {
            r.httpBody = try JSONEncoder().encode(body)
            r.setValue("application/json",forHTTPHeaderField:"Content-Type")
        }
        return r
    }
    static func check(_ response: URLResponse) throws -> HTTPURLResponse {
        guard let http = response as? HTTPURLResponse else { throw Failure.invalid }
        guard (200...299).contains(http.statusCode) else {
            throw Failure.http(http.statusCode,Int(http.value(forHTTPHeaderField:"Retry-After") ?? "") ?? 0)
        }
        return http
    }
    func read(_ r: URLRequest, prior: Value? = nil) async throws -> (Value,String?) {
        let (data,response) = try await Self.session.data(for:r)
        if let prior, (response as? HTTPURLResponse)?.statusCode == 304 { return (prior,r.value(forHTTPHeaderField:"If-None-Match")) }
        let http = try Self.check(response)
        let doc = data.isEmpty ? Value.null : try JSONDecoder().decode(Value.self,from:data)
        return (doc,http.value(forHTTPHeaderField:"ETag"))
    }
    func call(_ path: String, _ method: String = "GET", _ body: Value? = nil,
              query: [String:String] = [:]) async throws -> Value {
        try await read(request(path,method,body,query:query)).0
    }
    static func login(_ address: String, secret: String, http: Bool) async throws -> Hub {
        let anonymous = try Hub(connection:Connection(address,token:"",http:http))
        let health = try await anonymous.call("health")
        guard health["ok"].yes else { throw Failure.invalid }
        if health["secretRequired"] == .flag(false) && !health["sessionAuth"].yes {
            _ = try await anonymous.summary()
            return anonymous
        }
        do {
            let response = try await anonymous.call("auth/login","POST",.map(["secret":.string(secret),
                "platform":.string("ios"),"mode":.string("token"),"deviceName":.string(tr("brand.name")+" iOS"),"remember":.flag(true)]))
            let token = response["token"].text
            guard !token.isEmpty else { throw Failure.invalid }
            return try Hub(connection:Connection(address,token:token,http:http))
        } catch Failure.http(let code,_) where [404,405,501].contains(code) && !health["sessionAuth"].yes {
            let old = try Hub(connection:Connection(address,token:secret,http:http,legacy:true))
            _ = try await old.call("capabilities")
            return old
        }
    }
    func summary() async throws -> Value {
        let stats: Value
        do { stats = try await call("stats/summary") }
        catch Failure.http(let code,_) where code == 404 || code == 405 { stats = try await call("stats") }
        guard stats.validStats else { throw Failure.invalid }
        return stats
    }

    // AsyncBytes.lines drops empty lines. Jiran emits one JSON data line per event.
    func listen(_ receive: @Sendable (Value) async -> Void) async throws {
        var r = try request("stats/stream",query:["detail":"slim"])
        r.setValue("text/event-stream",forHTTPHeaderField:"Accept")
        r.timeoutInterval = 90
        let (bytes,response) = try await Self.session.bytes(for:r)
        _ = try Self.check(response)
        for try await line in bytes.lines where line.hasPrefix("data:") {
            try Task.checkCancellation()
            let frame = try JSONDecoder().decode(Value.self,from:Data(line.dropFirst(5).utf8))
            let stats = frame["stats"] == .null ? frame : frame["stats"]
            if stats.validStats { await receive(stats) }
        }
    }
}

// The same ephemeral, redirect-denying transport as other owner operations.
// A local HTTP exception on the connection never applies to this namespace.
extension Hub {
    static let fingerprintResponseLimit = 2 * 1024 * 1024
    static let fingerprintQueryKeys: Set<String> = [
        "baseRevision", "behavior", "cursor", "family", "from", "identity", "limit",
        "operationId", "profileId", "referenceId", "severity", "since", "source", "state", "to"
    ]

    var canManageFingerprints: Bool {
        connection.base.scheme?.lowercased() == "https" && !connection.token.isEmpty
    }

    func fingerprint(_ path: String, _ method: String = "GET", _ body: Value? = nil,
                     query: [String:String] = [:]) async throws -> Value {
        guard canManageFingerprints else { throw Failure.insecure }
        try Task.checkCancellation()
        guard !path.isEmpty, !path.hasPrefix("/"), !path.contains("//"), !path.contains("?"),
              !path.contains("#"),
              !path.split(separator: "/").contains(where: { $0 == "." || $0 == ".." }) else {
            throw Failure.invalid
        }
        guard query.keys.allSatisfy(Self.fingerprintQueryKeys.contains) else { throw Failure.invalid }
        guard !query.values.contains(where: { $0.contains(connection.token) }) else { throw Failure.invalid }
        let req = try request("model-fingerprints/" + path, method, body, query: query)
        guard let url = req.url, !url.absoluteString.contains(connection.token) else { throw Failure.invalid }
        let (bytes, response) = try await Self.session.bytes(for: req)
        guard let http = response as? HTTPURLResponse else { throw Failure.invalid }
        let success = (200...299).contains(http.statusCode)
        let limit = success ? Self.fingerprintResponseLimit : FingerprintIssue.maxBodyBytes
        var data = Data()
        for try await byte in bytes {
            guard data.count < limit else {
                bytes.task.cancel()
                _ = try Self.check(http)
                throw Failure.invalid
            }
            data.append(byte)
        }
        do { _ = try Self.check(http) }
        catch Failure.http(let code, let wait) {
            if let issue = FingerprintIssue.parse(status: code, data: data, headerRetryAfter: wait) {
                throw issue
            }
            throw Failure.http(code, wait)
        }
        let doc = try JSONDecoder().decode(Value.self, from: data)
        guard case .map = doc else { throw Failure.invalid }
        return doc
    }
}
