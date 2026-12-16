import SwiftUI
import WebKit

@main
struct KoretailApp: App {
    var body: some Scene { WindowGroup { BriefingView() } }
}

/// Never follow even a same-site redirect out of the four read-only routes.
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct BriefingView: UIViewRepresentable {
    @Environment(\.sizeCategory) var sizeCategory

    private static let handlers = ["forecast", "shareBriefing"]
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        for name in Self.handlers {
            config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .page, name: name)
        }
        let web = WKWebView(frame: .zero, configuration: config)
        web.allowsBackForwardNavigationGestures = true
        guard let root = Bundle.main.resourceURL?.appendingPathComponent("Web", isDirectory: true),
              let entry = Bundle.main.url(forResource: "live", withExtension: "html", subdirectory: "Web/worker-preview") else {
            web.loadHTMLString("<html lang='ko'><meta name='viewport' content='width=device-width'><p>앱 화면을 열 수 없습니다.</p></html>", baseURL: nil)
            return web
        }
        context.coordinator.webRoot = root
        web.navigationDelegate = context.coordinator
        web.loadFileURL(entry, allowingReadAccessTo: root)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.applyTextSize(web)
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        for name in handlers {
            web.configuration.userContentController.removeScriptMessageHandler(forName: name, contentWorld: .page)
        }
        coordinator.session.invalidateAndCancel()
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
        var webRoot: URL?
        let session: URLSession = {
            let config = URLSessionConfiguration.ephemeral
            config.httpShouldSetCookies = false
            config.httpCookieStorage = nil
            config.urlCredentialStorage = nil
            config.urlCache = nil
            config.timeoutIntervalForResource = 20
            return URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
        }()

        func applyTextSize(_ web: WKWebView) {
            let size = UIFontMetrics(forTextStyle: .body).scaledValue(for: 16, compatibleWith: web.traitCollection)
            web.evaluateJavaScript("document.documentElement.style.fontSize = '\(size)px'")
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            applyTextSize(webView)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            // reload() can return nil when WebKit lost its navigation item.
            if webView.reload() == nil, let root = webRoot {
                let entry = root.appendingPathComponent("worker-preview/live.html")
                webView.loadFileURL(entry, allowingReadAccessTo: root)
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, let webRoot else { decisionHandler(.cancel); return }
            if action.targetFrame?.isMainFrame == true, BridgePolicy.isLocalPage(url, root: webRoot) {
                decisionHandler(.allow)
                return
            }
            decisionHandler(.cancel)
            guard action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
                  BridgePolicy.canOpenExternally(url) else { return }
            UIApplication.shared.open(url, options: [:]) { [weak webView] opened in
                guard !opened, let presenter = webView?.window?.rootViewController,
                      presenter.presentedViewController == nil else { return }
                let alert = UIAlertController(title: "링크를 열 수 없어요",
                    message: url.scheme == "mailto" ? "문의 주소를 길게 눌러 복사한 뒤 메일 앱에서 보내 주세요." : "기본 브라우저 설정을 확인해 주세요.",
                    preferredStyle: .alert)
                alert.addAction(UIAlertAction(title: "확인", style: .default))
                presenter.present(alert, animated: true)
            }
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                                   replyHandler: @escaping (Any?, String?) -> Void) {
            guard let webRoot, message.frameInfo.isMainFrame, let source = message.frameInfo.request.url,
                  BridgePolicy.isEntryPage(source, root: webRoot), let body = message.body as? String
            else { replyHandler(nil, "잘못된 요청입니다."); return }
            if message.name == "shareBriefing" {
                guard let text = BridgePolicy.shareText(body), let web = message.webView,
                      let presenter = web.window?.rootViewController, presenter.presentedViewController == nil
                else { replyHandler(nil, "공유 화면을 열 수 없습니다."); return }
                let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = web
                sheet.popoverPresentationController?.sourceRect = CGRect(x: web.bounds.midX, y: web.bounds.midY, width: 1, height: 1)
                sheet.completionWithItemsHandler = { _, completed, _, error in
                    if error != nil { replyHandler(nil, "공유하지 못했습니다.") }
                    else { replyHandler(completed, nil) }
                }
                presenter.present(sheet, animated: true)
                return
            }
            guard message.name == "forecast", let url = BridgePolicy.endpoint(body)
            else { replyHandler(nil, "조회할 날짜를 확인해 주세요."); return }
            Task { @MainActor in
                do {
                    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
                    request.setValue("application/json", forHTTPHeaderField: "Accept")
                    let (data, response) = try await session.data(for: request)
                    guard let http = response as? HTTPURLResponse, http.url == url else {
                        replyHandler(["failure": "invalid"], nil)
                        return
                    }
                    if let failure = BridgePolicy.failure(status: http.statusCode, mime: http.mimeType) {
                        replyHandler(["failure": failure], nil)
                        return
                    }
                    guard let json = String(data: data, encoding: .utf8) else { throw URLError(.cannotDecodeContentData) }
                    replyHandler(json, nil)
                } catch let error as URLError {
                    replyHandler(["failure": BridgePolicy.failure(for: error.code)], nil)
                } catch { replyHandler(["failure": "invalid"], nil) }
            }
        }
    }
}
