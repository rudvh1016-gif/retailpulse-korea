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
precondition(BridgePolicy.exportType("image/png",bytes:64610) == "png")
precondition(BridgePolicy.exportType("application/json",bytes:33554432) == "json")
precondition(BridgePolicy.exportType("application/json",bytes:33554433) == nil)
precondition(BridgePolicy.exportType("text/html",bytes:10) == nil)
precondition(BridgePolicy.exportType("image/png",bytes:-1) == nil)
let rules = try JSONSerialization.jsonObject(with:Data(BridgePolicy.rules.utf8)) as! [[String:Any]]
precondition(rules.count == 7)
print("Site boundary checks passed.")

let triggers = rules.compactMap { $0["trigger"] as? [String:Any] }
precondition(triggers.contains { ($0["resource-type"] as? [String]) == ["ping"] })
let patterns = triggers.compactMap { $0["url-filter"] as? String }.filter { $0 != ".*" }
for endpoint in ["https://stats.koretaildata.com/x","https://koretaildata.com/cdn-cgi/rum","https://koretaildata.com/g/collect","https://koretaildata.com/api/analytics"] {
    precondition(patterns.contains { endpoint.range(of:$0,options:.regularExpression) != nil })
}
for endpoint in ["https://koretaildata.com/api/live/summary","https://koretaildata.com/api/live/duty-free-exchange","https://koretaildata.com/api/live/duty-free-exchange/recent","https://koretaildata.com/privacy"] {
    precondition(!patterns.contains { endpoint.range(of:$0,options:.regularExpression) != nil })
}
