import SwiftUI
import WebKit

@main
struct KoretailApp: App {
    var body: some Scene {
        WindowGroup {
            MobileWeb().background(Color.white.ignoresSafeArea()).preferredColorScheme(.light)
        }
    }
}

private struct MobileWeb: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> SiteController { SiteController() }
    func updateUIViewController(_ controller: SiteController, context: Context) {}
}

@MainActor
final class SiteController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private var page: WKWebView!
    private var reader: WKWebView?
    private var exports: [ObjectIdentifier:URL] = [:]
    private var showingSaved = false
    private var onlineDocument = false
    private var initialRequest: WKNavigation?
    private var retriedLaunch = false
    private var reconnectRequested = false
    private let progress = UIActivityIndicatorView(style: .medium)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        progress.center = view.center
        progress.autoresizingMask = [.flexibleLeftMargin,.flexibleRightMargin,.flexibleTopMargin,.flexibleBottomMargin]
        view.addSubview(progress)
        progress.startAnimating()
        WKContentRuleListStore.default().compileContentRuleList(
            forIdentifier: "KoretailPrivateReads2", encodedContentRuleList: BridgePolicy.rules
        ) { [weak self] rules, error in
            #if DEBUG
            if let error { print("WebKit privacy controls", error.localizedDescription) }
            #endif
            guard let self else { return }
            guard let rules, let script = BridgePolicy.localResource("device.js") else {
                self.progress.stopAnimating()
                self.message("앱을 준비할 수 없습니다. 앱을 다시 열어 주세요.")
                return
            }
            let configuration = WKWebViewConfiguration()
            configuration.userContentController.add(rules)
            configuration.defaultWebpagePreferences.preferredContentMode = .mobile
            let page = WKWebView(frame: .zero, configuration: configuration)
            self.page = page
            page.navigationDelegate = self
            page.uiDelegate = self
            page.allowsBackForwardNavigationGestures = true
            page.scrollView.contentInsetAdjustmentBehavior = .never
            page.scrollView.backgroundColor = .white
            page.translatesAutoresizingMaskIntoConstraints = false
            self.view.insertSubview(page, belowSubview: self.progress)
            let safe = self.view.safeAreaLayoutGuide
            NSLayoutConstraint.activate([
                page.topAnchor.constraint(equalTo: safe.topAnchor), page.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
                page.leadingAnchor.constraint(equalTo: safe.leadingAnchor), page.trailingAnchor.constraint(equalTo: safe.trailingAnchor)
            ])
            self.readTrial { [weak self] payload in
                guard let self else { return }
                let source = "((trial)=>{" + script + "})(" + payload + ")"
                page.configuration.userContentController.addUserScript(WKUserScript(
                    source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
                self.start()
            }
        }
    }

    // Only the first trial stored data in a file origin. Read its own known keys
    // locally, without native network requests, credentials or editing the source.
    private func readTrial(_ done: @escaping (String) -> Void) {
        guard Bundle.main.bundleIdentifier?.hasPrefix("com.koretaildata.privatecheck.") == true,
              let entry = Bundle.main.url(forResource:"live", withExtension:"html", subdirectory:"Web/worker-preview")
        else { done("{}"); return }
        let legacy = WKWebView()
        reader = legacy
        let loader = TrialReader { [weak self] value in
            self?.reader?.navigationDelegate = nil
            self?.reader = nil
            self?.loader = nil
            done(value)
        }
        self.loader = loader
        legacy.navigationDelegate = loader
        legacy.loadFileURL(entry, allowingReadAccessTo: entry.deletingLastPathComponent())
        DispatchQueue.main.asyncAfter(deadline: .now()+3) { [weak loader] in loader?.finish("{}") }
    }
    private var loader: TrialReader?

    private func start() {
        showingSaved = false
        var request = URLRequest(url: BridgePolicy.home)
        request.timeoutInterval = 16
        initialRequest = page.load(request)
    }
    private func offline(_ error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        progress.stopAnimating()
        if onlineDocument {
            message("이 페이지를 열 수 없습니다. 연결을 확인한 뒤 다시 시도해 주세요.")
            return
        }
        if showingSaved {
            // A policy cancellation may issue another failure callback while
            // the bundled page is opening. Only alert on a user retry.
            guard reconnectRequested else { return }
            reconnectRequested = false
            message("연결하지 못했습니다. 저장된 화면을 계속 사용할 수 있습니다.")
            return
        }
        guard let html = BridgePolicy.localResource("offline.html") else {
            message("저장된 화면을 열 수 없습니다. 인터넷에 연결하고 다시 시도해 주세요.")
            return
        }
        initialRequest = nil
        reconnectRequested = false
        showingSaved = true
        page.loadHTMLString(html, baseURL: BridgePolicy.home)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        progress.stopAnimating()
        initialRequest = nil
        reconnectRequested = false
        onlineDocument = !showingSaved
        #if targetEnvironment(simulator) && DEBUG
        SimulatorChecks.visit(webView, offline: showingSaved)
        if ProcessInfo.processInfo.arguments.contains("-CheckMobileLayout") {
            webView.evaluateJavaScript("document.querySelector('.update-notice-close')?.click()")
            webView.evaluateJavaScript("setTimeout(()=>document.querySelector('.update-notice-close')?.click(),1000)")
        }
        if ProcessInfo.processInfo.arguments.contains("-CheckOfflineCopy") && onlineDocument {
            DispatchQueue.main.asyncAfter(deadline: .now()+5) { [weak self] in
                self?.onlineDocument = false
                self?.offline(URLError(.notConnectedToInternet))
            }
        }
        #endif
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // Retry the original safe GET once. A disconnected device opens its
        // local copy immediately. Never reload a draft, form or export here.
        if let first = initialRequest, navigation === first, !showingSaved, !onlineDocument,
           BridgePolicy.retryFirstLoad(error, alreadyRetried: retriedLaunch) {
            retriedLaunch = true
            start()
            return
        }
        offline(error)
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        onlineDocument = false
        offline(error)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        onlineDocument = false
        start()
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else {
            decisionHandler(.cancel); return
        }
        if action.targetFrame?.isMainFrame == false {
            decisionHandler(BridgePolicy.allowsFrame(url, in:webView.url) ? .allow : .cancel)
            return
        }
        if action.shouldPerformDownload && action.sourceFrame.isMainFrame &&
            action.sourceFrame.request.url.map(BridgePolicy.site) == true &&
            url.absoluteString.hasPrefix("blob:https://koretaildata.com/") {
            decisionHandler(.download)
            return
        }
        if BridgePolicy.site(url) {
            if showingSaved && action.navigationType == .linkActivated { reconnectRequested = true }
            if action.targetFrame == nil {
                decisionHandler(.cancel)
                if action.navigationType == .linkActivated { webView.load(action.request) }
            } else {
                decisionHandler(.allow)
            }
            return
        }
        if showingSaved && url.absoluteString == "about:blank" { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated && BridgePolicy.canOpenOutside(url) {
            UIApplication.shared.open(url, options: [:]) { [weak self] opened in
                if !opened { self?.message("링크를 열 수 없습니다. 연결할 앱이 설치되어 있는지 확인해 주세요.") }
            }
        } else if action.targetFrame?.isMainFrame == true && !onlineDocument && !showingSaved {
            // A captive portal can redirect the launch request outside our site.
            // A cancelled navigation by itself would leave the spinner running.
            offline(URLError(.unsupportedURL))
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if !response.isForMainFrame {
            let allowed = response.response.url.map { BridgePolicy.allowsFrame($0, in:webView.url) } ?? false
            decisionHandler(allowed && response.canShowMIMEType ? .allow : .cancel)
            return
        }
        if let http = response.response as? HTTPURLResponse {
            guard let url = http.url, BridgePolicy.site(url), response.canShowMIMEType,
                  http.statusCode == 200 || http.statusCode == 304 else {
                decisionHandler(.cancel)
                offline(URLError(.badServerResponse))
                return
            }
            // A failed reconnect must leave the existing draft and tab intact.
            showingSaved = false
        }
        decisionHandler(response.canShowMIMEType ? .allow : .cancel)
    }
    private func message(_ text: String, then: @escaping () -> Void = {}) {
        guard presentedViewController == nil else { then(); return }
        let alert = UIAlertController(title:"코리테일",message:text,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"확인",style:.default) { _ in then() })
        present(alert,animated:true)
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        self.message(message,then:completionHandler)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard presentedViewController == nil else { completionHandler(false); return }
        let alert = UIAlertController(title:"코리테일",message:message,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"취소",style:.cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title:"확인",style:.default) { _ in completionHandler(true) })
        present(alert,animated:true)
    }
}

// The system sheet is the only place a locally generated file can leave the app.
extension SiteController: WKDownloadDelegate {
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction,
                 didBecome download: WKDownload) {
        download.delegate = self
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard let ext = BridgePolicy.exportType(response.mimeType, bytes: response.expectedContentLength),
              response.url?.absoluteString.hasPrefix("blob:https://koretaildata.com/") == true else {
            completionHandler(nil)
            return
        }
        let dest = FileManager.default.temporaryDirectory.appendingPathComponent("Koretail-" + UUID().uuidString + "." + ext)
        exports[ObjectIdentifier(download)] = dest
        completionHandler(dest)
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let file = exports.removeValue(forKey:ObjectIdentifier(download)) else { return }
        guard presentedViewController == nil else { try? FileManager.default.removeItem(at:file); return }
        let share = UIActivityViewController(activityItems:[file], applicationActivities:nil)
        share.popoverPresentationController?.sourceView = view
        share.completionWithItemsHandler = { _,_,_,_ in try? FileManager.default.removeItem(at:file) }
        present(share,animated:true)
    }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if let file = exports.removeValue(forKey:ObjectIdentifier(download)) { try? FileManager.default.removeItem(at:file) }
        message("파일을 저장하지 못했습니다. 다시 시도해 주세요.")
    }
}

private final class TrialReader: NSObject, WKNavigationDelegate {
    private var reply: ((String) -> Void)?
    init(_ reply: @escaping (String) -> Void) { self.reply = reply }
    func finish(_ value: String) {
        let callback = reply
        reply = nil
        callback?(value)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView.url?.isFileURL == true else { finish("{}"); return }
        let query = """
        JSON.stringify(Object.fromEntries(['koretail-worker-preview-preferences-v1','koretail-business-v1',
          'koretail-writer-team-v1','koretail-writer-office-v1'].map(key=>[key,localStorage.getItem(key)])))
        """
        webView.evaluateJavaScript(query) { [weak self] result, _ in
            guard let json = result as? String, json.utf8.count < 524288,
                  let object = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String:Any],
                  let bytes = try? JSONSerialization.data(withJSONObject: object) else { self?.finish("{}");return }
            self?.finish(String(decoding: bytes, as: UTF8.self))
        }
    }
}
