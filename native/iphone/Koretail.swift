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
    private static let noticeKey = "koretail.connection.accepted.1.1"
    private var connection = ConnectionChoice.read()
    private var connectionPanel: UIScrollView?
    private var pageRules: WKContentRuleList?
    private var deviceScript: WKUserScript?
    private var reader: WKWebView?
    private var exports: [ObjectIdentifier:URL] = [:]
    private var showingSaved = false
    private var loadingSavedDocument = false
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
        // A prior refusal still applies. Get a fresh choice before reusing an older online grant.
        if connection == .online && !UserDefaults.standard.bool(forKey: Self.noticeKey) { connection = nil }
        if connection == nil { showConnectionChoices() } else { preparePage() }
    }

    // The first screen is entirely native. No web view or request exists yet.
    private func showConnectionChoices(from link: URL? = nil) {
        guard connectionPanel == nil, presentedViewController == nil else { return }
        let panel = UIScrollView()
        connectionPanel = panel
        panel.backgroundColor = .systemBackground
        panel.accessibilityViewIsModal = true
        panel.contentInsetAdjustmentBehavior = .never
        panel.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(panel)
        let stack = UIStackView()
        stack.axis = .vertical
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        panel.addSubview(stack)
        let safe = view.safeAreaLayoutGuide
        let content = panel.contentLayoutGuide
        NSLayoutConstraint.activate([
            panel.topAnchor.constraint(equalTo: safe.topAnchor), panel.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            panel.leadingAnchor.constraint(equalTo: safe.leadingAnchor), panel.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            stack.topAnchor.constraint(equalTo: content.topAnchor, constant: 24),
            stack.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -24),
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 20),
            stack.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -20),
            stack.widthAnchor.constraint(equalTo: panel.frameLayoutGuide.widthAnchor, constant: -40)
        ])
        func label(_ text: String, _ style: UIFont.TextStyle) -> UILabel {
            let item = UILabel()
            item.font = .preferredFont(forTextStyle: style)
            item.adjustsFontForContentSizeCategory = true
            item.numberOfLines = 0
            item.text = text
            stack.addArrangedSubview(item)
            return item
        }
        let title = label("온라인 이용과 개인정보 국외 이전", .title2)
        title.accessibilityTraits.insert(.header)
        if let connection {
            _ = label(connection == .online ? "현재 온라인 이용에 동의한 상태입니다." : "현재 오프라인으로 사용 중입니다.", .headline)
        }
        _ = label("""
        코리테일은 온라인 화면과 자료를 전달하고 보안과 장애 대응을 위해 Cloudflare, Inc. (privacyquestions@cloudflare.com)에 정보를 전송합니다.

        온라인 화면이나 자료를 요청할 때마다 IP 주소, 요청 시각, 경로와 조회 조건, 기기·브라우저 통신 정보를 HTTPS로 전송합니다.

        미국과 유럽(룩셈부르크 등)에서 처리하며, 접속 지역에 따라 전 세계 전송망을 이용합니다.

        Cloudflare 무료 요금제에서 Workers 진단 로그는 최대 7일, 보안 이벤트와 보안 분석 화면의 기록은 각각 최대 31일 동안 보관됩니다. 그 밖의 보안 기록은 전송과 보안에 필요한 기간 동안 처리합니다.

        동의하지 않아도 기기에 저장한 자료와 로컬 기능을 쓸 수 있습니다. 새 온라인 자료를 받으려면 동의가 필요합니다. 더보기 › 온라인 연결 설정에서 언제든 동의를 철회할 수 있습니다.
        """, .body)
        func button(_ title: String, action: Selector) -> UIButton {
            var style = UIButton.Configuration.tinted()
            style.title = title
            style.titleAlignment = .center
            style.baseForegroundColor = UIColor(red: 0.08, green: 0.23, blue: 0.42, alpha: 1)
            let item = UIButton(configuration: style)
            item.titleLabel?.numberOfLines = 0
            item.heightAnchor.constraint(greaterThanOrEqualToConstant: 50).isActive = true
            item.addTarget(self, action: action, for: .touchUpInside)
            stack.addArrangedSubview(item)
            return item
        }
        _ = button("개인정보처리방침 전문 읽기 · 인터넷 연결 없음", action: #selector(readLocalNotice))
        let online = button("동의하고 온라인 사용", action: #selector(chooseOnline))
        let offline = button(connection == .online ? "동의 철회하고 오프라인 사용" : "동의 안 하고 오프라인 사용",
                             action: #selector(chooseOffline))
        online.heightAnchor.constraint(equalTo: offline.heightAnchor).isActive = true
        UIAccessibility.post(notification: .screenChanged, argument: title)
        #if targetEnvironment(simulator) && DEBUG
        SimulatorChecks.choose(online: online, offline: offline, current: connection, link: link)
        #endif
    }

    @objc private func readLocalNotice() {
        guard presentedViewController == nil else { return }
        guard let text = BridgePolicy.localResource("privacy.txt"), !text.isEmpty else {
            message("앱에 포함된 개인정보처리방침을 열 수 없습니다. 오프라인 사용을 선택할 수 있습니다.")
            return
        }
        let sheet = UIViewController()
        sheet.title = "개인정보처리방침"
        sheet.navigationItem.rightBarButtonItem = UIBarButtonItem(
            barButtonSystemItem: .done, target: self, action: #selector(closeLocalNotice))
        let body = UITextView()
        body.isEditable = false
        body.dataDetectorTypes = []
        body.font = .preferredFont(forTextStyle: .body)
        body.adjustsFontForContentSizeCategory = true
        body.textContainerInset = UIEdgeInsets(top: 16, left: 16, bottom: 32, right: 16)
        body.text = text
        body.selectedRange = NSRange(location: 0, length: 0)
        sheet.view = body
        present(UINavigationController(rootViewController: sheet), animated: true)
    }
    @objc private func closeLocalNotice() { dismiss(animated: true) }
    @objc private func chooseOnline() { selectConnection(.online) }
    @objc private func chooseOffline() { selectConnection(.offline) }

    private func selectConnection(_ next: ConnectionChoice) {
        guard let panel = connectionPanel else { return }
        let previous = connection
        connection = next
        UserDefaults.standard.set(next.rawValue, forKey: ConnectionChoice.key)
        UserDefaults.standard.set(next == .online, forKey: Self.noticeKey)
        panel.removeFromSuperview()
        connectionPanel = nil
        if page == nil {
            preparePage()
        } else if next == .offline && previous == .online {
            // Dispose of the entire online document, including its timers,
            // subframes and back history. Keep the same persistent data store.
            replacePage()
            openSaved()
        } else if next == .online && showingSaved {
            reconnectRequested = true
            start()
        }
    }

    private func preparePage() {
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
            self.pageRules = rules
            self.readTrial { [weak self] payload in
                guard let self else { return }
                let source = "((trial)=>{" + script + "})(" + payload + ")"
                self.deviceScript = WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
                self.replacePage()
                if self.connection == .online { self.start() } else { self.openSaved() }
            }
        }
    }

    private func replacePage() {
        page?.navigationDelegate = nil
        page?.uiDelegate = nil
        page?.stopLoading()
        page?.removeFromSuperview()
        page = nil
        initialRequest = nil
        reconnectRequested = false
        onlineDocument = false
        showingSaved = false
        loadingSavedDocument = false
        guard let pageRules, let deviceScript else { return }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.userContentController.add(pageRules)
        configuration.userContentController.addUserScript(deviceScript)
        configuration.defaultWebpagePreferences.preferredContentMode = .mobile
        let webView = WKWebView(frame: .zero, configuration: configuration)
        page = webView
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = connection == .online
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.backgroundColor = .white
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.insertSubview(webView, belowSubview: progress)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: safe.topAnchor), webView.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: safe.leadingAnchor), webView.trailingAnchor.constraint(equalTo: safe.trailingAnchor)
        ])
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
        guard connection == .online, let page else { return }
        page.allowsBackForwardNavigationGestures = true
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
        openSaved()
    }

    private func openSaved() {
        progress.stopAnimating()
        guard let html = BridgePolicy.localResource("offline.html") else {
            message("저장된 화면을 열 수 없습니다. 인터넷에 연결하고 다시 시도해 주세요.")
            return
        }
        initialRequest = nil
        reconnectRequested = false
        onlineDocument = false
        showingSaved = true
        loadingSavedDocument = true
        // This URL is the security origin for localStorage only. The bundle
        // has a default-deny CSP, including connect-src 'none'.
        page.loadHTMLString(html, baseURL: BridgePolicy.home)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === page else { return }
        loadingSavedDocument = false
        progress.stopAnimating()
        initialRequest = nil
        reconnectRequested = false
        onlineDocument = !showingSaved
        #if targetEnvironment(simulator) && DEBUG
        SimulatorChecks.visit(webView, offline: showingSaved, connection: connection)
        if ProcessInfo.processInfo.arguments.contains("-CheckMobileLayout") {
            webView.evaluateJavaScript("document.querySelector('.update-notice-close')?.click()")
            webView.evaluateJavaScript("setTimeout(()=>document.querySelector('.update-notice-close')?.click(),1000)")
        }
        if ProcessInfo.processInfo.arguments.contains("-CheckOfflineCopy") && onlineDocument {
            DispatchQueue.main.asyncAfter(deadline: .now()+5) { [weak self, weak webView] in
                guard let self, let webView, webView === self.page, self.connection == .online else { return }
                self.onlineDocument = false
                self.offline(URLError(.notConnectedToInternet))
            }
        }
        #endif
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard webView === page else { return }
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
        guard webView === page else { return }
        onlineDocument = false
        offline(error)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === page else { return }
        onlineDocument = false
        if showingSaved || connection != .online { openSaved() } else { start() }
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard webView === page, let url = action.request.url else {
            decisionHandler(.cancel); return
        }
        if action.targetFrame?.isMainFrame == false {
            decisionHandler(connection == .online && BridgePolicy.allowsFrame(url, in:webView.url) ? .allow : .cancel)
            return
        }
        let direct = BridgePolicy.directLink(url, from: webView.url, activated: action.navigationType == .linkActivated,
                                             mainSource: action.sourceFrame.isMainFrame)
        if url == BridgePolicy.settings || url == BridgePolicy.supportMail {
            decisionHandler(.cancel)
            guard direct else { return }
            if url == BridgePolicy.settings { showConnectionChoices(from: url) } else { confirmMail() }
            return
        }
        if action.shouldPerformDownload && action.sourceFrame.isMainFrame &&
            action.sourceFrame.request.url.map(BridgePolicy.site) == true &&
            url.absoluteString.hasPrefix("blob:https://koretaildata.com/") {
            decisionHandler(.download)
            return
        }
        if loadingSavedDocument && action.navigationType == .other &&
            (url == BridgePolicy.home || url.absoluteString == "about:blank") {
            decisionHandler(.allow)
            return
        }
        if showingSaved && action.navigationType == .linkActivated && action.sourceFrame.isMainFrame &&
            url.absoluteString == "https://koretaildata.com/privacy/iphone" {
            decisionHandler(.cancel)
            readLocalNotice()
            return
        }
        if connection != .online {
            decisionHandler(.cancel)
            if showingSaved && direct && url == BridgePolicy.home {
                showConnectionChoices(from: url)
            } else if action.navigationType == .linkActivated && BridgePolicy.site(url) {
                message("이 페이지는 인터넷 연결이 필요합니다. 화면 위의 ‘다시 연결’을 눌러 주세요.")
            }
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
            openOutside(url)
        } else if action.targetFrame?.isMainFrame == true && !onlineDocument && !showingSaved {
            // A captive portal can redirect the launch request outside our site.
            // A cancelled navigation by itself would leave the spinner running.
            offline(URLError(.unsupportedURL))
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard webView === page else { decisionHandler(.cancel); return }
        if loadingSavedDocument && response.isForMainFrame &&
            (response.response.url == BridgePolicy.home || response.response.url?.absoluteString == "about:blank") {
            decisionHandler(response.canShowMIMEType ? .allow : .cancel)
            return
        }
        guard connection == .online else { decisionHandler(.cancel); return }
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
    private func confirmMail() {
        guard presentedViewController == nil, connectionPanel == nil else { return }
        let text = """
        메일 앱을 열어도 문의가 전송되지 않습니다. 직접 메일을 보낼 때만 발신 주소·표시 이름·내용·첨부파일이 Google LLC의 Gmail로 전송됩니다.

        미국·대만·싱가포르·아일랜드·네덜란드·덴마크·핀란드 등 Google 데이터센터에서 처리될 수 있습니다.

        문의와 회신에만 쓰며 처리가 끝나면 운영자 메일함과 휴지통에서 지체 없이 삭제합니다. Google의 삭제 절차는 보통 약 2개월이며 백업에는 최대 6개월간 남을 수 있습니다. 메일을 보내지 않아도 앱을 쓸 수 있습니다.

        Google 개인정보 보호 고객센터
        https://support.google.com/policies/troubleshooter/7575787?hl=ko
        """
        let alert = UIAlertController(title: "메일로 문의", message: text, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "취소", style: .cancel))
        alert.addAction(UIAlertAction(title: "동의하고 메일 앱 열기", style: .default) { [weak self] _ in
            self?.openOutside(BridgePolicy.supportMail)
        })
        present(alert, animated: true)
    }
    private func openOutside(_ url: URL) {
        guard BridgePolicy.canOpenOutside(url) else { return }
        UIApplication.shared.open(url, options: [:]) { [weak self] opened in
            if !opened { self?.message("링크를 열 수 없습니다. 연결할 앱이 설치되어 있는지 확인해 주세요.") }
        }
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
