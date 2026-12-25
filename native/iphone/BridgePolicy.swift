import Foundation

// Only an explicit, current choice can enable the network. A new notice can
// use a new key without interpreting an older decision as permission.
enum ConnectionChoice: String {
    case online, offline
    static let key = "koretail.connection.v1"
    static func read(from defaults: UserDefaults = .standard) -> ConnectionChoice? {
        defaults.string(forKey: key).flatMap { ConnectionChoice(rawValue: $0) }
    }
}

/// Online documents have ordinary WebKit APIs only. Never expose native message handlers.
enum BridgePolicy {
    static let home = URL(string: "https://koretaildata.com/ko")!
    static let settings = URL(string: "https://koretaildata.com/iphone-connection")!
    static let supportMail = URL(string: "mailto:gaeo1016@gmail.com")!
    static func directLink(_ url: URL, from page: URL?, activated: Bool, mainSource: Bool) -> Bool {
        guard activated, mainSource, let page, site(page) else { return false }
        return url == settings || url == home || url == supportMail
    }
    static func https(_ url: URL) -> Bool {
        url.scheme == "https" && url.host != nil && url.user == nil && url.password == nil && url.port == nil
    }
    static func retryFirstLoad(_ error: Error, alreadyRetried: Bool) -> Bool {
        let failure = error as NSError
        guard !alreadyRetried, failure.domain == NSURLErrorDomain else { return false }
        return [NSURLErrorTimedOut, NSURLErrorNetworkConnectionLost, NSURLErrorCannotConnectToHost,
                NSURLErrorDNSLookupFailed].contains(failure.code)
    }
    static func site(_ url: URL) -> Bool {
        https(url) && url.host == home.host
    }
    // The commute tools use srcdoc. Period comparison uses two same-origin
    // documents whose production URLs redirect to extensionless paths.
    static func allowsFrame(_ url: URL, in page: URL?) -> Bool {
        guard let page, site(page) else { return false }
        if url.absoluteString == "about:srcdoc" || url.absoluteString == "about:blank" { return true }
        return site(url) && ["/airport-period/frame.html", "/airport-period/frame",
                             "/airport-period/frame-zh.html", "/airport-period/frame-zh"].contains(url.path)
    }
    static func canOpenOutside(_ url: URL) -> Bool {
        if url == supportMail { return true }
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
