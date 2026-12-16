import Foundation

/// Keep the bundled reader separate from external Safari pages. Only the reader
/// can request a public dataset or show the system share sheet.
enum BridgePolicy {
    private static let entry = "worker-preview/live.html"
    private static let pages = [
        entry, "worker-iphone/support.html", "worker-iphone/privacy.html", "worker-iphone/licenses.html"
    ]

    private static func matches(_ url: URL, _ file: String, in root: URL) -> Bool {
        guard url.isFileURL, (url.host ?? "").isEmpty, url.query == nil else { return false }
        return url.standardizedFileURL.path == root.appendingPathComponent(file).standardizedFileURL.path
    }

    static func isLocalPage(_ url: URL, root: URL) -> Bool {
        pages.contains { matches(url, $0, in: root) }
    }

    static func isEntryPage(_ url: URL, root: URL) -> Bool {
        matches(url, entry, in: root)
    }

    static func canOpenExternally(_ url: URL) -> Bool {
        switch url.absoluteString {
        case "mailto:gaeo1016@gmail.com",
             "https://www.shilladfs.com/estore/kr/ko/",
             "https://www.data.go.kr/data/15095066/openapi.do",
             "https://www.data.go.kr/data/15161098/openapi.do":
            return true
        default:
            guard url.scheme == "https", url.host == "koretaildata.com",
                  url.port == nil, url.user == nil, url.password == nil,
                  let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath,
                  !path.contains("%"), !path.contains("//"),
                  !path.split(separator: "/").contains(where: { $0 == "." || $0 == ".." })
            else { return false }
            return path == "/shopping-report/" || ["/ko", "/en", "/ja", "/zh"].contains {
                path == $0 || path.hasPrefix($0 + "/")
            }
        }
    }

    static func endpoint(_ path: String) -> URL? {
        let dated = ["/api/live/summary?date=", "/api/live/flights?date="]
        switch path {
        case "/api/live/duty-free-exchange", "/api/live/airport-passenger-stats":
            break
        default:
            guard let prefix = dated.first(where: { path.hasPrefix($0) }),
                  path.utf8.count == prefix.utf8.count + 10 else { return nil }
            let day = String(path.dropFirst(prefix.count))
            let parser = DateFormatter()
            parser.locale = Locale(identifier: "en_US_POSIX")
            parser.calendar = Calendar(identifier: .gregorian)
            parser.timeZone = TimeZone(secondsFromGMT: 0)
            parser.dateFormat = "yyyy-MM-dd"
            parser.isLenient = false
            guard !day.hasPrefix("0000"), let date = parser.date(from: day),
                  parser.string(from: date) == day else { return nil }
        }
        return URL(string: "https://koretaildata.com" + path)
    }

    static func shareText(_ body: String) -> String? {
        let text = body.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, text.utf16.count <= 1200 else { return nil }
        return text
    }
}

extension BridgePolicy {
    // WKWebView connectivity hints cannot identify a failed URLSession read.
    static func failure(for code: URLError.Code) -> String {
        switch code {
        case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff: return "offline"
        case .timedOut, .networkConnectionLost, .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed: return "network"
        default: return "invalid"
        }
    }

    static func failure(status: Int, mime: String?) -> String? {
        if status == 511 || (300..<400).contains(status) || (status == 200 && mime == "text/html") { return "portal" }
        if status == 429 { return "limited" }
        if status == 408 || (500..<600).contains(status) { return "server" }
        return status == 200 && mime == "application/json" ? nil : "invalid"
    }
}
