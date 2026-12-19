import Foundation
for input in ["https://koretaildata.com/ko","https://koretaildata.com/ko/airport?terminal=T2","https://koretaildata.com/service-guide.html"] {
    precondition(BridgePolicy.site(URL(string:input)!))
}
for input in ["http://koretaildata.com/ko","https://koretaildata.com.example.org","https://name@koretaildata.com/","file:///private/tmp","javascript:alert(1)","data:text/plain,t","https://koretaildata.com:8080"] {
    precondition(!BridgePolicy.site(URL(string:input)!))
}
let airport = URL(string:"https://www.airport.kr/")!
precondition(BridgePolicy.canOpenOutside(airport, from: BridgePolicy.home))
precondition(!BridgePolicy.canOpenOutside(airport, from:nil))
precondition(!BridgePolicy.canOpenOutside(airport, from:airport))
precondition(!BridgePolicy.canOpenOutside(URL(string:"mailto:anyone@example.org")!,from:BridgePolicy.home))
precondition(!BridgePolicy.canOpenOutside(URL(string:"myapp://other")!,from:BridgePolicy.home))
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
let child = URL(string:"https://koretaildata.com/airport-period/frame.html")!
precondition(BridgePolicy.frameAllowed(child,source:BridgePolicy.home,mainSource:true))
precondition(!BridgePolicy.frameAllowed(child,source:BridgePolicy.home,mainSource:false))
precondition(!BridgePolicy.frameAllowed(child,source:airport,mainSource:true))
precondition(!BridgePolicy.frameAllowed(airport,source:BridgePolicy.home,mainSource:true))
let support = URL(string:"https://koretaildata.com/support")
precondition(BridgePolicy.canOpenOutside(URL(string:"mailto:staff@example.org")!,from:support))
precondition(!BridgePolicy.canOpenOutside(URL(string:"mailto:staff@example.org?bcc=hidden@example.org")!,from:support))
precondition(!BridgePolicy.canOpenOutside(URL(string:"mailto:staff%0A@example.org")!,from:support))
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
let suite = "test.koretail." + UUID().uuidString
let local = UserDefaults(suiteName:suite)!
for key in ["shift.checks","shift.period","shift.area"] { local.set("test",forKey:key) }
local.set(true,forKey:"shift.erasePending")
ShiftChecks.clearSettings(in:local)
for key in ["shift.checks","shift.period","shift.area"] { precondition(local.object(forKey:key) == nil) }
precondition(local.bool(forKey:"shift.erasePending"))
local.removePersistentDomain(forName:suite)
print("Shift settings erased before opening the next session.")

precondition(ShiftChecks.untilMidnight(midnight.addingTimeInterval(-1)) == 1)
precondition(ShiftChecks.untilMidnight(midnight) == 86400)
for corrupted in ["-1","68719476736","abc","|15","15|"] {
    precondition(ShiftChecks(day,0,0,day+"|"+corrupted).count == 0)
}
let name = "Koretail-" + UUID().uuidString
precondition(BridgePolicy.temporaryExport(URL(fileURLWithPath:name+".json")))
precondition(BridgePolicy.temporaryExport(URL(fileURLWithPath:name+".png")))
precondition(!BridgePolicy.temporaryExport(URL(fileURLWithPath:name+".txt")))
precondition(!BridgePolicy.temporaryExport(URL(fileURLWithPath:"Koretail-test.json")))

precondition(BridgePolicy.home.query == "entry=glance")
for area in 0...2 {
    for period in 0...2 {
        let target = BridgePolicy.briefing(ShiftChecks(day, area, period, ""))
        precondition(BridgePolicy.site(target) && target.path == BridgePolicy.home.path)
        precondition(target.query == "insight=briefing")
        precondition(target.fragment == "staff="+["T1","pier","T2"][area]+"."+["open","mid","close"][period])
    }
}
precondition(ShiftChecks.memoRemaining(String(repeating:"가",count:300)) == 0)
precondition(ShiftChecks.memoRemaining(String(repeating:"가",count:301)) == -1)
precondition(ShiftChecks.memoRemaining("🇰🇷") == 299)
print("Direct app launch, shift handoff and memo boundaries passed.")
