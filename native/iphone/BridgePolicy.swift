import Foundation

/// Online documents have ordinary WebKit APIs only. Never expose native message handlers.
enum BridgePolicy {
    static let home = URL(string: "https://koretaildata.com/ko")!
    static func https(_ url: URL) -> Bool {
        url.scheme == "https" && url.host != nil && url.user == nil && url.password == nil && url.port == nil
    }
    static func site(_ url: URL) -> Bool {
        https(url) && url.host == home.host
    }
    static func canOpenOutside(_ url: URL) -> Bool {
        if url.absoluteString == "mailto:gaeo1016@gmail.com" { return true }
        return https(url) && !site(url)
    }
    static func exportType(_ type: String?, bytes: Int64) -> String? {
        guard (0...33_554_432).contains(bytes) else { return nil }
        switch type {
        case "image/png": return "png"
        case "application/json": return "json"
        default: return nil
        }
    }
    static let rules = #"""
    [
     {"trigger":{"url-filter":".*","load-type":["third-party"]},"action":{"type":"block"}},
     {"trigger":{"url-filter":".*","resource-type":["ping"]},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https?://([a-z0-9-]+[.])+koretaildata[.]com[:/]","resource-type":["script","image","raw","ping"]},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https://koretaildata[.]com/cdn-cgi/rum"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https://koretaildata[.]com/g/collect"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https://koretaildata[.]com/collect"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https://koretaildata[.]com/api/analytics"},"action":{"type":"block"}}
    ]
    """#
    static func localResource(_ name: String) -> String? {
        guard let url = Bundle.main.resourceURL?.appendingPathComponent("Web/" + name) else { return nil }
        return try? String(contentsOf: url, encoding: .utf8)
    }
}
