import UIKit
import WebKit

final class OfflineBridge: NSObject, WKScriptMessageHandlerWithReply {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        replyHandler(["failure": "offline"], nil)
    }
}

@MainActor
final class IPhoneReleaseProbe {
    private let web: WKWebView
    private var failures = 0
    init(web: WKWebView) { self.web = web }
    func log(_ message: String) {
        guard let folder else { return }
        let file = folder.appendingPathComponent("results.log")
        let previous = (try? String(contentsOf: file, encoding: .utf8)) ?? ""
        try? (previous + message + "\n").write(to:file,atomically:true,encoding:.utf8)
    }
    func failed(_ label: String) { failures += 1; log("IPHONE_FAIL " + label) }
    func start() async {
        do { try await testInstalledRelease() } catch { failed(String(describing:error)) }
        try? String(failures).write(to:folder.appendingPathComponent("complete"),atomically:true,encoding:.utf8)
    }
    private var folder: URL!
    private func value(_ expression: String) async throws -> String {
        let result = try await web.evaluateJavaScript("String(" + expression + ")")
        return result as? String ?? ""
    }
    private func run(_ statement: String) async throws {
        _ = try await web.evaluateJavaScript("(()=>{" + statement + ";return true})()")
    }
    private func check(_ expression: String, _ label: String, seconds: Int = 15) async throws -> Bool {
        for _ in 0..<(seconds * 4) {
            if (try? await value(expression)) == "true" {
                log("IPHONE_OK \(label)")
                return true
            }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        let state = try? await value("JSON.stringify({hash:location.hash,title:document.querySelector('h1')?.innerText,tab:document.querySelector('[aria-current=page]')?.textContent,peak:document.getElementById('peak')?.innerText,notice:document.getElementById('state')?.innerText})")
        failed("\(label) · \(state ?? "")")
        return false
    }
    private func command(_ name: String) async throws {
        let done = folder.appendingPathComponent(name + ".done")
        try name.write(to: folder.appendingPathComponent("request"), atomically: true, encoding: .utf8)
        for _ in 0..<200 {
            if FileManager.default.fileExists(atPath: done.path) { return }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        throw NSError(domain: "review.capture", code: 1, userInfo: [NSLocalizedDescriptionKey: name])
    }
    private func select(_ tab: String) async throws {
        try await run("document.querySelector('[data-tab=\"\(tab)\"]').click()")
    }
    func testInstalledRelease() async throws {
        folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("iphone-review")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for _ in 0..<100 {
            if (try? await value("document.getElementById('title') !== null")) == "true" { break }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        guard try await check("document.getElementById('title').textContent==='인천공항 한눈에'", "first-launch-no-account") else { return }
        let viewport = try await value("innerWidth")
        log("IPHONE_VIEWPORT \(viewport)")
        if let width = Int(viewport), width < 400 {
            _ = try await check("document.documentElement.scrollWidth<=innerWidth", "compact-layout")
            try await command("small-home")
            return
        }
        for place in ["T1", "CONCOURSE", "T2"] {
            try await run("document.getElementById('edit').click();document.getElementById('shift-place').value='\(place)';const full=document.getElementById('all-day');if(full.checked)full.click();document.getElementById('open').value='07:00';document.getElementById('close').value='15:00';document.querySelector('#settings button[type=submit]').click()")
            _ = try await check("document.documentElement.dataset.place==='\(place)' && document.getElementById('shift-hours').textContent==='07:00–15:00'", "shift-\(place)")
        }
        _ = try await check("document.getElementById('peak').innerText.length>0 && !document.getElementById('peak').innerText.includes('불러오는 중')","settled-forecast",seconds:35)
        for (tab, title, panel, shot) in [("work","인천공항 한눈에","forecast","01-home"),("airport","공항현황","airport","02-terminal"),("countries","국가별 흐름","countries-panel","03-countries"),("guide","내 근무 브리핑","guide","04-briefing")] {
            try await select(tab)
            let active = try await check("document.querySelector('[aria-current=page]').dataset.tab==='\(tab)' && document.getElementById('title').textContent==='\(title)' && !document.getElementById('\(panel)').hidden","tab-\(tab)")
            if active {
                if tab == "airport" {
                    try await run("document.getElementById('to-hours').click()")
                    _ = try await check("document.getElementById('hours-sheet').open && document.querySelectorAll('#hours tbody tr').length===8 && !document.getElementById('hours').hidden","eight-hour-table")
                    try await run("document.getElementById('hours-sheet').close()")
                }
                if tab == "countries" {
                    _ = try await check("!document.getElementById('route-date').innerText.includes('불러오는 중')","settled-monthly-data",seconds:35)
                }
                try await run("window.scrollTo(0,0)")
                try await Task.sleep(nanoseconds: 450_000_000)
                try await command(shot)
            }
        }
        try await select("work")
        try await run("document.querySelector('.shift-launch [data-go=guide]').click()")
        _ = try await check("document.querySelector('[aria-current=page]').dataset.tab==='guide' && document.getElementById('title').textContent==='내 근무 브리핑' && !document.getElementById('guide').hidden", "home-briefing-shortcut")
        try await select("work")
        try await run("document.getElementById('flight-open').click()")
        if try await check("document.getElementById('flight-sheet').open && document.querySelector('#flight-results .flight')!==null", "live-flight-index", seconds: 30) {
            try await run("const field=document.getElementById('flightquery'); field.value='도쿄'; field.dispatchEvent(new Event('input',{bubbles:true})); field.blur()")
            _ = try await check("document.getElementById('flight-results').textContent.includes('도쿄')", "destination-search")
            try await Task.sleep(nanoseconds: 700_000_000)
            try await command("05-search")
        }
        try await run("document.getElementById('flight-sheet').close()")
        try await select("guide")
        // Verify UIKit presentation on the installed simulator app. No activity
        // is selected and the sheet is never included in the store screenshots.
        if try await check("!document.getElementById('share').disabled", "share-available") {
            try await run("document.getElementById('share').click()")
            var presented = false
            for _ in 0..<40 {
                try await Task.sleep(nanoseconds: 250_000_000)
                if let sheet = web.window?.rootViewController?.presentedViewController as? UIActivityViewController,
                   sheet.viewIfLoaded?.window != nil, !sheet.isBeingPresented {
                    presented = true
                    sheet.dismiss(animated: false)
                    log("IPHONE_OK native-share-sheet")
                    break
                }
            }
            if !presented { failed("Native share sheet did not open") }
        }
        var left = false
        let token = NotificationCenter.default.addObserver(forName:UIApplication.willResignActiveNotification, object:nil,queue:.main) { _ in left = true }
        // The host brings the installed app back after allowing the system browser to open.
        try "external".write(to:folder.appendingPathComponent("request"),atomically:true,encoding:.utf8)
        try await run("document.querySelector('#guide a[href*=shilladfs]').click()")
        try await command("external")
        NotificationCenter.default.removeObserver(token)
        if !left { failed("External browser did not take focus") }
        _ = try await check("document.querySelector('[aria-current=page]').dataset.tab==='guide'","return-from-browser")
        try await select("work")
        let controller = web.configuration.userContentController
        if let live = web.navigationDelegate as? WKScriptMessageHandlerWithReply {
            controller.removeScriptMessageHandler(forName:"forecast",contentWorld:.page)
            controller.addScriptMessageHandler(OfflineBridge(),contentWorld:.page,name:"forecast")
            try await run("window.dispatchEvent(new Event('online'))")
            _ = try await check("document.getElementById('state').innerText.includes('저장본') && document.getElementById('state').dataset.failure==='offline'","native-transport-failure-saved")
            controller.removeScriptMessageHandler(forName:"forecast",contentWorld:.page)
            controller.addScriptMessageHandler(live,contentWorld:.page,name:"forecast")
            try await run("window.dispatchEvent(new Event('online'))")
            _ = try await check("document.getElementById('state').innerText==='' && document.querySelector('#peak.time')!==null","native-transport-recovery",seconds:35)
        } else { failed("Live bridge missing") }
        try await run("document.querySelector('#notice').open=true;document.querySelector('#notice a[href*=support]').click()")
        if try await check("document.querySelector('h1')?.textContent==='도움말 및 문의'","offline-support") {
            try await run("document.querySelector('a[href=\"privacy.html\"]').click()")
            if try await check("document.querySelector('h1')?.textContent==='개인정보 처리 안내'","offline-privacy") {
                try await run("document.querySelector('a[href*=live]').click()")
            }
        }
        guard try await check("document.querySelector('html').dataset.place==='T2'","retained-shift-after-return") else { return }
        let normal = try await value("parseFloat(getComputedStyle(document.documentElement).fontSize)")
        try await command("appearance")
        _ = try await check("matchMedia('(prefers-color-scheme:dark)').matches && parseFloat(getComputedStyle(document.documentElement).fontSize)>\(normal)","dark-and-larger-text")
        _ = try await check("document.querySelector('.shell').getBoundingClientRect().bottom <= document.querySelector('nav').getBoundingClientRect().top+1 && document.querySelector('#shift-hours').scrollWidth <= document.querySelector('#shift-hours').clientWidth+1 && document.querySelector('#shift-hours').offsetHeight < parseFloat(getComputedStyle(document.querySelector('#shift-hours')).lineHeight)*1.5","large-hours-and-menu")
        try await command("dark-large")
        _ = try await check("document.querySelectorAll('nav a').length===4 && [...document.querySelectorAll('nav a')].every(a=>a.innerText.trim().length>0) && document.querySelector('#prefs[aria-labelledby]')!==null","accessible-tab-and-dialog-names")
        // Invoke the same delegate callback without forcing a real memory
        // crash. A new JS context, the stored preference and a rendered
        // forecast must all be present before this check can pass.
        try await run("window.beforeTermination = true")
        web.navigationDelegate?.webViewWebContentProcessDidTerminate?(web)
        _ = try await check("!window.beforeTermination && document.documentElement.dataset.place==='T2' && document.querySelector('#peak.time')!==null","web-content-reload",seconds:35)
    }
}
