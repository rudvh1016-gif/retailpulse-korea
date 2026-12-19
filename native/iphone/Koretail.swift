import SwiftUI
import WebKit

@main
struct KoretailApp: App {
    init() { BridgePolicy.removeAbandonedExports() }

    var body: some Scene {
        WindowGroup {
            StaffRoot().tint(Color(red:0.02,green:0.35,blue:0.80))
                .background(Color.white.ignoresSafeArea()).preferredColorScheme(.light)
        }
    }
}

private struct StaffRoot: View {
    // If the OS closes the process mid-reset, finish before starting another website session.
    @AppStorage("shift.erasePending") private var erasing = false
    @State private var briefing: URL?

    var body: some View {
        if erasing {
            ProgressView(AppText.erasing).onAppear {
                ShiftChecks.clearSettings(in:.standard)
                BridgePolicy.removeAbandonedExports()
                WKWebsiteDataStore.default().removeData(
                    ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast
                ) {
                    erasing = false
                }
            }
        } else {
            VStack(spacing:0) {
                ShiftBoard(openBriefing:{ briefing = $0 },clearAppData:{
                    briefing = nil
                    erasing = true
                })
                MobileWeb(briefing:$briefing)
            }
        }
    }
}

private struct MobileWeb: UIViewControllerRepresentable {
    @Binding var briefing: URL?
    func makeUIViewController(context: Context) -> SiteController { SiteController() }
    func updateUIViewController(_ controller: SiteController, context: Context) {
        guard let target = briefing else { return }
        // Clear the one-use intent outside SwiftUI's update cycle, including for repeated selections.
        DispatchQueue.main.async {
            guard briefing == target else { return }
            briefing = nil
            controller.openBriefing(target)
        }
    }
    static func dismantleUIViewController(_ controller: SiteController, coordinator: ()) { controller.dispose() }
}

@MainActor
final class SiteController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private var page: WKWebView!
    private var reader: WKWebView?
    private var exports: [ObjectIdentifier:URL] = [:]
    private var disposed = false
    private var loadingOffline: Task<Void,Never>?
    private var readyForRequests = false
    private var pendingBriefing: URL?
    private var currentEntry = BridgePolicy.home

    func dispose() {
        disposed = true
        loadingOffline?.cancel()
        for webView in [page,reader].compactMap({ $0 }) {
            webView.navigationDelegate = nil
            webView.uiDelegate = nil
            webView.stopLoading()
            webView.configuration.userContentController.removeAllUserScripts()
            webView.removeFromSuperview()
        }
        page = nil
        reader = nil
        loader = nil
        for file in exports.values { try? FileManager.default.removeItem(at:file) }
        exports.removeAll()
    }

    private var showingSaved = false
    private var onlineDocument = false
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
            guard let self, !self.disposed else { return }
            guard let rules, let script = BridgePolicy.localResource("device.js") else {
                self.progress.stopAnimating()
                self.message(AppText.setupError)
                return
            }
            let configuration = WKWebViewConfiguration()
            configuration.userContentController.add(rules)
            configuration.defaultWebpagePreferences.preferredContentMode = .mobile
            configuration.applicationNameForUserAgent = "KORETAILStaff/1.0"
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
                guard let self, !self.disposed else { return }
                let source = "((trial)=>{" + script + "})(" + payload + ")"
                page.configuration.userContentController.addUserScript(WKUserScript(
                    source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
                self.readyForRequests = true
                #if targetEnvironment(simulator) && DEBUG
                if ProcessInfo.processInfo.arguments.contains("-CheckSavedOffline") {
                    // Only the simulator supplies this local fixture. Never load a remote document.
                    let url = FileManager.default.temporaryDirectory.appendingPathComponent("qa-summary.json")
                    guard let data = try? Data(contentsOf:url), data.count < 600000 else { return }
                    let seed = "localStorage.setItem('koretail-device-forecast-v2',atob('\(data.base64EncodedString())'))"
                    page.configuration.userContentController.addUserScript(WKUserScript(
                        source:seed,injectionTime:.atDocumentStart,forMainFrameOnly:true))
                    self.offline(URLError(.notConnectedToInternet))
                    return
                }
                if ProcessInfo.processInfo.arguments.contains("-CheckColdOffline") {
                    self.offline(URLError(.notConnectedToInternet))
                    return
                }
                #endif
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

    func openBriefing(_ target: URL) {
        guard !disposed, BridgePolicy.site(target) else { return }
        pendingBriefing = target
        if readyForRequests { start() }
    }
    private func start() {
        loadingOffline?.cancel()
        showingSaved = false
        currentEntry = pendingBriefing ?? BridgePolicy.home
        pendingBriefing = nil
        progress.startAnimating()
        var request = URLRequest(url: currentEntry)
        request.timeoutInterval = 10
        page.load(request)
    }
    private func offline(_ error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        progress.stopAnimating()
        if onlineDocument {
            // Do not discard a live form when a second navigation fails.
            guard !disposed, presentedViewController == nil else { return }
            let prompt = UIAlertController(title:"KORETAIL",message:AppText.unavailable,preferredStyle:.alert)
            prompt.addAction(UIAlertAction(title:AppText.cancel,style:.cancel))
            prompt.addAction(UIAlertAction(title:AppText.openOffline,style:.default) { [weak self] _ in
                guard let self, !self.disposed else { return }
                self.onlineDocument = false
                self.offline(error)
            })
            present(prompt,animated:true)
            return
        }
        guard !showingSaved else { message(AppText.offlineError); return }
        showingSaved = true
        progress.startAnimating()
        loadingOffline = Task { [weak self] in
            let html = await Task.detached(priority:.userInitiated) {
                BridgePolicy.localResource("offline.html")
            }.value
            guard let self, !Task.isCancelled, !self.disposed, self.showingSaved else { return }
            guard let html else {
                self.progress.stopAnimating()
                self.message(AppText.offlineError)
                return
            }
            self.page.loadHTMLString(html,baseURL:self.currentEntry)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        progress.stopAnimating()
        onlineDocument = !showingSaved
        #if targetEnvironment(simulator) && DEBUG
        let savedCheck = ProcessInfo.processInfo.arguments.contains("-CheckSavedOffline")
        if (savedCheck || ProcessInfo.processInfo.arguments.contains("-CheckColdOffline")) && showingSaved {
            DispatchQueue.main.asyncAfter(deadline:.now()+3) { [weak webView] in
                let query = """
                Boolean(document.querySelector('#root > [role=status] a[href="/ko?entry=glance"]')) &&
                  document.querySelectorAll('.app[data-hydrated=true] .bottom-nav a').length === 5 &&
                  /KST/.test(document.querySelector('#root > [role=status]').innerText) === \(savedCheck)
                """
                webView?.evaluateJavaScript(query) { value, _ in
                    guard value as? Bool == true else { return }
                    let marker = FileManager.default.temporaryDirectory.appendingPathComponent(savedCheck ? "saved-ready" : "offline-ready")
                    try? Data("ready".utf8).write(to:marker)
                }
            }
        }
        if ProcessInfo.processInfo.arguments.contains("-CheckMobileLayout") {
            webView.evaluateJavaScript("document.querySelector('.update-notice-close')?.click()")
            webView.evaluateJavaScript("setTimeout(()=>document.querySelector('.update-notice-close')?.click(),1000)")
        }
        if ProcessInfo.processInfo.arguments.contains("-CheckOfflineCopy") && onlineDocument {
            DispatchQueue.main.asyncAfter(deadline: .now()+5) { [weak self] in
                guard self?.disposed == false else { return }
                self?.onlineDocument = false
                self?.offline(URLError(.notConnectedToInternet))
            }
        }
        #endif
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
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
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == false {
            let permitted = BridgePolicy.frameAllowed(url, source: action.sourceFrame.request.url,
                                                      mainSource: action.sourceFrame.isMainFrame)
            decisionHandler(permitted ? .allow : .cancel)
            return
        }
        if !action.sourceFrame.isMainFrame {
            decisionHandler(.cancel); return
        }
        if action.shouldPerformDownload && action.sourceFrame.isMainFrame &&
            action.sourceFrame.request.url.map(BridgePolicy.site) == true &&
            url.absoluteString.hasPrefix("blob:https://koretaildata.com/") {
            decisionHandler(.download)
            return
        }
        if BridgePolicy.site(url) {
            if action.targetFrame == nil {
                decisionHandler(.cancel)
                if action.navigationType == .linkActivated {
                    showingSaved = false
                    webView.load(action.request)
                }
            } else {
                if action.navigationType == .linkActivated && showingSaved { showingSaved = false }
                decisionHandler(.allow)
            }
            return
        }
        if showingSaved && url.absoluteString == "about:blank" { decisionHandler(.allow); return }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated && BridgePolicy.canOpenOutside(url, from: action.sourceFrame.request.url) {
            UIApplication.shared.open(url,options:[:]) { [weak self] opened in
                if !opened { self?.message(AppText.openError) }
            }
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        // A response may have followed a redirect. Recheck the final URL before showing it.
        let finalURL = response.response.url
        let local = showingSaved && (finalURL == nil || finalURL?.absoluteString == "about:blank")
        let allowed = response.isForMainFrame
            ? finalURL.map(BridgePolicy.site) == true || local
            : finalURL.map(BridgePolicy.comparisonFrame) == true
        let status = (response.response as? HTTPURLResponse)?.statusCode ?? 200
        guard allowed, response.canShowMIMEType, (200...299).contains(status) || status == 304 else {
            decisionHandler(.cancel)
            if response.isForMainFrame { offline(URLError(.badServerResponse)) }
            return
        }
        decisionHandler(.allow)
    }
    // An explicitly selected still photo in Travel records uses the system file picker.
    // Do not let any web document open a live camera or microphone stream.
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(.deny)
    }
    private func message(_ text: String, then: @escaping () -> Void = {}) {
        guard !disposed, presentedViewController == nil else { then(); return }
        let alert = UIAlertController(title:"KORETAIL",message:text,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:AppText.okay,style:.default) { _ in then() })
        present(alert,animated:true)
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard frame.isMainFrame else { completionHandler(); return }
        self.message(message,then:completionHandler)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame, presentedViewController == nil else { completionHandler(false); return }
        let alert = UIAlertController(title:"KORETAIL",message:message,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:AppText.cancel,style:.cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title:AppText.okay,style:.default) { _ in completionHandler(true) })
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
        guard !disposed, let ext = BridgePolicy.exportType(response.mimeType, bytes: response.expectedContentLength),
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
        message(AppText.exportError)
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
