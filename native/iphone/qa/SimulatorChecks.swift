#if targetEnvironment(simulator) && DEBUG
import WebKit

/// Use only real links and the normal data source. No simulated screen content.
@MainActor
enum SimulatorChecks {
    static func visit(_ page: WKWebView, offline: Bool) {
        let args = ProcessInfo.processInfo.arguments
        guard let index = (0...4).first(where: { args.contains("-CheckTab\($0)") }),
              page.url.map(BridgePolicy.site) == true else { return }
        let saved = args.contains("-CheckOfflineCopy")
        if offline && !saved { return }
        if saved && !offline && page.url?.path != "/service-guide" { return }
        let action = """
        (() => {
            if (location.pathname.startsWith('/service-guide')) {
                document.querySelector('a.go[href="/ko"]')?.click();
                return 'guide';
            }
            document.querySelector('dialog[open] .update-notice-close')?.click();
            const tabs = [...document.querySelectorAll('.app[data-hydrated=true] .bottom-nav a')];
            if (tabs.length !== 5 || document.querySelector('dialog[open]')) return 'wait';
            const tab = tabs[\(index)];
            if (!tab.classList.contains('active')) {
                tab.click();
                return 'wait';
            }
            if (document.documentElement.scrollWidth > innerWidth + 1) return 'overflow';
            const hasOfflineBanner = document.querySelector('#root>[role=status]')?.innerText.includes('오프라인') ?? false;
            if (hasOfflineBanner !== \(saved)) return 'wait';
            if (\(saved) && !document.querySelector('#root>[role=status]')?.innerText.includes('저장본')) return 'wait';
            return 'ready';
        })()
        """
        poll(page, action, remaining: 50)
    }

    private static func poll(_ page: WKWebView, _ action: String, remaining: Int) {
        guard remaining > 0 else { return }
        page.evaluateJavaScript(action) { [weak page] result, error in
            guard let page, error == nil, let state = result as? String else { return }
            if state == "ready" {
                guard page.window?.rootViewController?.presentedViewController == nil else { return }
                let marker = FileManager.default.temporaryDirectory.appendingPathComponent("tab-ready")
                try? Data("ready".utf8).write(to: marker, options: .atomic)
            } else if state == "wait" {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                    poll(page, action, remaining: remaining - 1)
                }
            }
        }
    }
}
#endif
