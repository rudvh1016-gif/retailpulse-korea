// Run with BridgePolicy.swift on the host. Not a member of the app target.
import Foundation

let host = "https://koretaildata.com"
let summary = "/api/live/summary?date="
let flights = "/api/live/flights?date="
for path in [summary + "2028-02-29", flights + "2026-12-13", "/api/live/duty-free-exchange", "/api/live/airport-passenger-stats"] {
    precondition(BridgePolicy.endpoint(path)?.absoluteString == host + path)
}
for path in [flights + "2027-02-29", flights + "2026-12-13&search=test", flights + "2026-12-13#",
             summary + "2027-02-29", summary + "2026-13-12", summary + "2026-12-12\n",
             summary + "2026-01-01&shift=07", summary + "２０２６-01-01", summary + "0000-01-01",
             "/api/live/airport-passenger-stats?month=2026-09", "//example.com", "/api/live/flights"] {
    precondition(BridgePolicy.endpoint(path) == nil)
}

let root = URL(fileURLWithPath: "/Example.app/Web", isDirectory: true)
let live = root.appendingPathComponent("worker-preview/live.html")
let help = root.appendingPathComponent("worker-iphone/support.html")
precondition(BridgePolicy.isLocalPage(live, root: root))
precondition(BridgePolicy.isLocalPage(help, root: root))
precondition(BridgePolicy.isEntryPage(live, root: root))
precondition(!BridgePolicy.isEntryPage(help, root: root))
precondition(!BridgePolicy.isLocalPage(root.appendingPathComponent("../Info.plist"), root: root))
precondition(!BridgePolicy.isLocalPage(root.appendingPathComponent("worker-preview/index.html"), root: root))
precondition(!BridgePolicy.isLocalPage(URL(string: "https://example.org/worker-preview/live.html")!, root: root))
precondition(!BridgePolicy.isLocalPage(URL(string: "file://other/Example.app/Web/worker-preview/live.html")!, root: root))

for link in [host + "/en/airport", host + "/ko/business?place=airport", host + "/shopping-report/",
             host + "/ja", host + "/zh/airport-prepare#arrival-allowances",
             "https://www.shilladfs.com/estore/kr/ko/", "https://www.data.go.kr/data/15095066/openapi.do",
             "mailto:gaeo1016@gmail.com"] {
    precondition(BridgePolicy.canOpenExternally(URL(string: link)!))
}
for link in [host + "/api/live/summary", host + "/ko/../admin", host + "/ko/%2e%2e/admin",
             host + ".example.org/en", host + ":444/ko", "http://koretaildata.com/ko",
             "https://user@koretaildata.com/ko", "https://www.shilladfs.com/other", "mailto:someone@example.com",
             "https://www.data.go.kr/data/15161098/openapi.do?other", "tel:123", "javascript:void(0)"] {
    precondition(!BridgePolicy.canOpenExternally(URL(string: link)!))
}
precondition(BridgePolicy.shareText(" \n T2 근무 예보 \n") == "T2 근무 예보")
precondition(BridgePolicy.shareText("    ") == nil)
precondition(BridgePolicy.shareText(String(repeating: "가", count: 1200)) != nil)
precondition(BridgePolicy.shareText(String(repeating: "가", count: 1201)) == nil)
print("Bridge policies passed")

// No response body, credentials or redirect location crosses the bridge.
precondition(BridgePolicy.failure(for: .notConnectedToInternet) == "offline")
precondition(BridgePolicy.failure(for: .timedOut) == "network")
precondition(BridgePolicy.failure(for: .networkConnectionLost) == "network")
precondition(BridgePolicy.failure(for: .serverCertificateUntrusted) == "invalid")
for code in [302, 307, 511, 200] {
    precondition(BridgePolicy.failure(status: code, mime: "text/html") == "portal")
}
precondition(BridgePolicy.failure(status: 429, mime: "text/html") == "limited")
precondition(BridgePolicy.failure(status: 502, mime: "text/html") == "server")
precondition(BridgePolicy.failure(status: 403, mime: "application/json") == "invalid")
precondition(BridgePolicy.failure(status: 200, mime: "application/json") == nil)
