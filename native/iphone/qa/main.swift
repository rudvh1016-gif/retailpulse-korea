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
precondition(rules.count == 5)
print("Site boundary checks passed.")
for frame in ["frame.html","frame-zh.html"] {
    precondition(BridgePolicy.comparisonFrame(URL(string:"https://koretaildata.com/airport-period/\(frame)?mode=overview")!))
}
for path in ["https://example.org/airport-period/frame.html","https://koretaildata.com/ko","https://koretaildata.com/airport-period/run.js"] {
    precondition(!BridgePolicy.comparisonFrame(URL(string:path)!))
}
let support = URL(string:"https://koretaildata.com/support")
precondition(BridgePolicy.canOpenOutside(URL(string:"mailto:staff@example.org")!,from:support))
precondition(!BridgePolicy.canOpenOutside(URL(string:"mailto:staff@example.org?bcc=hidden@example.org")!,from:support))
let midnight = ISO8601DateFormatter().date(from:"2026-12-17T15:00:00Z")!
let day = ShiftChecks.today(midnight)
precondition(day == "2026/12/18" && ShiftChecks.today(midnight.addingTimeInterval(-1)) == "2026/12/17")
var record = ""
for i in 0..<9 {
    for j in 0..<4 {
        let checks = ShiftChecks(day,i/3,i%3,record)
        precondition(checks.count == j && !checks.done(j))
        record = checks.toggling(j)
    }
}
record = ShiftChecks(day,1,2,record).resetting()
for i in 0..<9 {
    precondition(ShiftChecks(day,i/3,i%3,record).count == (i == 5 ? 0 : 4))
    precondition(ShiftChecks("2026/12/19",i/3,i%3,record).count == 0)
}
print("Frame allowlist, contact and shift checks passed.")
