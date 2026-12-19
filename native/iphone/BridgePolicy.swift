import Foundation

/// Online documents have ordinary WebKit APIs only. Never expose native message handlers.
enum BridgePolicy {
    static let home: URL = {
        let language = Locale.preferredLanguages.first?.prefix(2).lowercased() ?? "ko"
        let path = ["ko","en","zh","ja"].contains(language) ? language : "ko"
        return URL(string: "https://koretaildata.com/"+path)!
    }()
    static func https(_ url: URL) -> Bool {
        url.scheme == "https" && url.host != nil && url.user == nil && url.password == nil && url.port == nil
    }
    static func site(_ url: URL) -> Bool {
        https(url) && url.host == home.host
    }
    static func comparisonFrame(_ url: URL) -> Bool {
        site(url) && ["/airport-period/frame.html","/airport-period/frame-zh.html"].contains(url.path)
    }
    static func canOpenOutside(_ url: URL, from source: URL? = nil) -> Bool {
        if url.scheme == "mailto", let source, site(source), ["/support","/privacy"].contains(source.path) {
            return url.absoluteString.range(of: #"^mailto:[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+[.][a-zA-Z]{2,}$"#, options:.regularExpression) != nil
        }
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
