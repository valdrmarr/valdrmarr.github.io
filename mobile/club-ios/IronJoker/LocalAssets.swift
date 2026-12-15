import Foundation
import WebKit

// The web origin never needs permission to read the filesystem. Only the
// bundled www folder is served, without an HTTP listener or a local port.
final class LocalAssets: NSObject, WKURLSchemeHandler {
    static let mime = [
        "html": "text/html", "css": "text/css", "js": "text/javascript",
        "json": "application/json", "txt": "text/plain", "svg": "image/svg+xml",
        "ttf": "font/ttf", "woff": "font/woff", "woff2": "font/woff2",
        "webp": "image/webp", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png",
        "mp3": "audio/mpeg", "wav": "audio/wav", "m4a": "audio/mp4"
    ]
    static func file(_ url: URL) -> URL? {
        guard Club.local(url), let root = Bundle.main.resourceURL?.appendingPathComponent("www") else {
            return nil
        }
        let parts = url.path.split(separator: "/")
        guard parts.allSatisfy({ !$0.hasPrefix(".") && !$0.contains("\\") && !$0.contains("\0") }) else {
            return nil
        }
        var path = parts.joined(separator: "/")
        if path.isEmpty { path = "index.html" }
        if path == "game" { path = "game/index.html" }
        let file = root.appendingPathComponent(path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), mime[file.pathExtension] != nil else { return nil }
        return file
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard task.request.httpMethod == "GET", let url = task.request.url,
              let file = Self.file(url), let type = Self.mime[file.pathExtension],
              let bytes = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let headers = ["Content-Type": type, "Content-Length": String(bytes.count),
                       "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff"]
        guard let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                             headerFields: headers) else {
            task.didFailWithError(URLError(.cannotParseResponse))
            return
        }
        task.didReceive(response)
        task.didReceive(bytes)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        // Each read is memory-mapped and delivered synchronously in start().
    }
}
