import SwiftUI
import WebKit

@main
struct KoretailApp: App {
    var body: some Scene { WindowGroup { BriefingView() } }
}

struct BriefingView: UIViewRepresentable {
    @Environment(\.sizeCategory) var sizeCategory
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: "forecast")
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        guard let root = Bundle.main.resourceURL?.appendingPathComponent("Web"),
              let entry = Bundle.main.url(forResource: "live", withExtension: "html", subdirectory: "Web/worker-preview") else {
            web.loadHTMLString("<html lang='ko'><p>앱 화면을 열 수 없습니다.</p></html>", baseURL: nil)
            return web
        }
        web.loadFileURL(entry, allowingReadAccessTo: root)
        return web
    }
    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.applyTextSize(web)
    }
    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "forecast", contentWorld: .page)
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
        func applyTextSize(_ web: WKWebView) {
            let size = UIFontMetrics(forTextStyle: .body).scaledValue(for: 16, compatibleWith: web.traitCollection)
            web.evaluateJavaScript("document.documentElement.style.fontSize = '\(size)px'")
        }
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            applyTextSize(webView)
        }
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            if url.isFileURL, let root = Bundle.main.resourceURL,
               url.standardizedFileURL.path.hasPrefix(root.appendingPathComponent("Web/").path + "/") ||
               url.standardizedFileURL.path == root.appendingPathComponent("Web/worker-preview/live.html").path {
                decisionHandler(.allow)
                return
            }
            if action.navigationType == .linkActivated, (url.scheme == "https" || url.absoluteString == "mailto:gaeo1016@gmail.com") {
                UIApplication.shared.open(url)
            }
            decisionHandler(.cancel)
        }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                                   replyHandler: @escaping (Any?, String?) -> Void) {
            guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
                  let path = message.body as? String,
                  ["/api/live/duty-free-exchange","/api/live/airport-passenger-stats"].contains(path) || path.range(of: #"^/api/live/summary\?date=\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil,
                  let url = URL(string: "https://koretaildata.com" + path)
            else { replyHandler(nil, "조회할 날짜를 확인해 주세요."); return }
            Task { @MainActor in
                do {
                    let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
                    let (data, response) = try await URLSession.shared.data(for: request)
                    guard let http = response as? HTTPURLResponse, http.statusCode == 200,
                          let json = String(data: data, encoding: .utf8) else { throw URLError(.badServerResponse) }
                    replyHandler(json, nil)
                } catch { replyHandler(nil, "예보를 불러올 수 없습니다.") }
            }
        }
    }
}
