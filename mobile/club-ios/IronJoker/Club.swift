import Foundation

enum Club {
    static let origin = "https://iron-joker.youngcarp32.chatgpt.site"
    static let scheme = "ironclub"
    static let home = URL(string: "ironclub://localhost/")!
    static func informationPage(_ url: URL) -> URL? {
        guard ["/privacy.html", "/support.html"].contains(url.path),
              let canonical = URL(string: origin + url.path),
              local(url) || url == canonical else { return nil }
        return canonical
    }
    static let accountRoutes: Set<String> = [
        "create", "login", "me", "save", "sessions", "revoke", "logout", "delete"
    ]
    static func code(_ candidate: String) -> String? {
        let alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        guard candidate.utf8.count == 9, candidate.first == "S",
              candidate.allSatisfy({ alphabet.contains($0) }) else { return nil }
        return candidate
    }
    static func room(from url: URL) -> String? {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme?.lowercased() == "ironjoker", parts.host?.lowercased() == "room",
              parts.port == nil, parts.user == nil, parts.password == nil, parts.fragment == nil,
              ["", "/"].contains(parts.path), let fields = parts.queryItems, fields.count == 1,
              fields[0].name == "room", let value = fields[0].value else { return nil }
        return code(value.uppercased())
    }
    static func local(_ url: URL) -> Bool {
        url.scheme == scheme && url.host == "localhost" && url.port == nil &&
            url.user == nil && url.password == nil
    }
    static func playable(_ url: URL) -> Bool {
        local(url) && ["/", "/index.html", "/game", "/game/", "/game/index.html"].contains(url.path)
    }
    static func apiURL(_ path: String) -> URL? {
        let profile = "/api/account/", table = "/api/table/"
        let isProfile = path.hasPrefix(profile) && accountRoutes.contains(String(path.dropFirst(profile.count)))
        let isTable = path.hasPrefix(table) && code(String(path.dropFirst(table.count))) != nil
        guard isTable || isProfile else { return nil }
        return URL(string: origin + path)
    }
}

// Only private app-side HTTP cookies reach the first-party API. Redirects,
// cached replies and HTTP authentication storage are deliberately disabled.
private final class NoRedirect: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

final class ClubAPI {
    private let session: URLSession
    init() {
        let config = URLSessionConfiguration.default
        config.urlCache = nil
        config.urlCredentialStorage = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.httpShouldSetCookies = true
        config.httpCookieStorage = .shared
        config.httpCookieAcceptPolicy = .always
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 15
        session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
    }

    deinit { session.invalidateAndCancel() }

    struct Reply {
        let status: Int
        let text: String
    }

    func post(path: String, payload: String, authorization: String) async throws -> Reply {
        guard let url = Club.apiURL(path), payload.utf8.count <= 65536,
              let data = payload.data(using: .utf8),
              (try? JSONSerialization.jsonObject(with: data)) is [String: Any]
        else { throw URLError(.badURL) }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.httpBody = data
        request.setValue(Club.origin, forHTTPHeaderField: "Origin")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if !authorization.isEmpty {
            guard path.hasPrefix("/api/account/"), authorization.hasPrefix("Bearer "),
                  (24...512).contains(authorization.utf8.count),
                  authorization.utf8.dropFirst(7).allSatisfy({ $0 > 32 && $0 < 127 })
            else { throw URLError(.badURL) }
            request.setValue(authorization, forHTTPHeaderField: "Authorization")
        }
        let (bytes, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, http.url == url,
              !(300..<400).contains(http.statusCode), http.mimeType == "application/json",
              bytes.count <= 4_194_304, let text = String(data: bytes, encoding: .utf8)
        else { throw URLError(.badServerResponse) }
        return Reply(status: http.statusCode, text: text)
    }
}
