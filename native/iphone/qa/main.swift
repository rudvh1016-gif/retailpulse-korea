import Foundation
for input in ["https://koretaildata.com/ko","https://koretaildata.com/ko/airport?terminal=T2","https://koretaildata.com/service-guide.html"] {
    precondition(BridgePolicy.site(URL(string:input)!))
}
for input in ["http://koretaildata.com/ko","https://koretaildata.com.example.org","https://name@koretaildata.com/","file:///private/tmp","javascript:alert(1)","data:text/plain,t","https://koretaildata.com:8080"] {
    precondition(!BridgePolicy.site(URL(string:input)!))
}
precondition(BridgePolicy.canOpenOutside(URL(string:"https://www.airport.kr/")!))
precondition(!BridgePolicy.canOpenOutside(URL(string:"mailto:anyone@example.org")!))
precondition(!BridgePolicy.canOpenOutside(URL(string:"myapp://other")!))
for input in ["about:srcdoc", "about:blank", "https://koretaildata.com/airport-period/frame.html?view=rhythm",
              "https://koretaildata.com/airport-period/frame", "https://koretaildata.com/airport-period/frame-zh.html",
              "https://koretaildata.com/airport-period/frame-zh?view=country"] {
    precondition(BridgePolicy.allowsFrame(URL(string:input)!, in:BridgePolicy.home))
    precondition(!BridgePolicy.allowsFrame(URL(string:input)!, in:URL(string:"https://example.org")!))
}
for input in ["https://example.org/airport-period/frame", "https://koretaildata.com/ko",
              "https://koretaildata.com/airport-period/frame-other", "data:text/plain,t", "file:///tmp/test"] {
    precondition(!BridgePolicy.allowsFrame(URL(string:input)!, in:BridgePolicy.home))
}
precondition(BridgePolicy.exportType("image/png",bytes:64610) == "png")
precondition(BridgePolicy.exportType("application/json",bytes:33554432) == "json")
precondition(BridgePolicy.exportType("application/json",bytes:33554433) == nil)
precondition(BridgePolicy.exportType("text/html",bytes:10) == nil)
precondition(BridgePolicy.exportType("image/png",bytes:-1) == nil)
let rules = try JSONSerialization.jsonObject(with:Data(BridgePolicy.rules.utf8)) as! [[String:Any]]
precondition(rules.count == 8)
for failure in [URLError.Code.timedOut, .networkConnectionLost, .cannotConnectToHost, .dnsLookupFailed] {
    precondition(BridgePolicy.retryFirstLoad(URLError(failure), alreadyRetried: false))
    precondition(!BridgePolicy.retryFirstLoad(URLError(failure), alreadyRetried: true))
}
for failure in [URLError.Code.notConnectedToInternet, .cancelled, .badServerResponse, .serverCertificateUntrusted] {
    precondition(!BridgePolicy.retryFirstLoad(URLError(failure), alreadyRetried: false))
}
print("Site boundary and first-load retry checks passed.")

let triggers = rules.compactMap { $0["trigger"] as? [String:Any] }
precondition(triggers.contains { ($0["resource-type"] as? [String]) == ["ping"] })
let patterns = triggers.compactMap { $0["url-filter"] as? String }.filter { $0 != ".*" }
for endpoint in ["https://stats.koretaildata.com/x","https://koretaildata.com/cdn-cgi/rum","https://koretaildata.com/g/collect","https://koretaildata.com/api/analytics","https://koretaildata.com/api/live/duty-free-exchange","https://koretaildata.com/api/live/duty-free-exchange/recent"] {
    precondition(patterns.contains { endpoint.range(of:$0,options:.regularExpression) != nil })
}
for endpoint in ["https://koretaildata.com/api/live/summary","https://koretaildata.com/api/live/flights","https://koretaildata.com/privacy","https://koretaildata.com/support"] {
    precondition(!patterns.contains { endpoint.range(of:$0,options:.regularExpression) != nil })
}
