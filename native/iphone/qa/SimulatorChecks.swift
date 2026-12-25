#if targetEnvironment(simulator) && DEBUG
import UIKit
import WebKit

/// Use only real links and the normal data source. No simulated screen content.
@MainActor
enum SimulatorChecks {
    private static var pressedChoice = false

    // Dispatch the same target/action as a tap. The harness never writes a
    // preference or calls a controller's private navigation methods.
    static func choose(online: UIButton, offline: UIButton, current: ConnectionChoice?, link: URL?) {
        let args = ProcessInfo.processInfo.arguments
        guard args.contains("-CheckTab0"), !pressedChoice else { return }
        let target: UIButton
        if args.contains("-CheckDecline") && current == nil && link == nil {
            target = offline
        } else if args.contains("-CheckReconnect") && current == .offline && link == BridgePolicy.home {
            target = online
        } else if args.contains("-CheckOfflineCopy") && current == .online && link == BridgePolicy.settings {
            target = offline
        } else {
            return
        }
        pressWhenVisible(target, remaining: 50)
    }

    private static func pressWhenVisible(_ target: UIButton, remaining: Int) {
        guard remaining > 0 else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak target] in
            guard let target, !pressedChoice else { return }
            guard target.window != nil, !target.bounds.isEmpty else {
                pressWhenVisible(target, remaining: remaining - 1)
                return
            }
            pressedChoice = true
            target.sendActions(for: .touchUpInside)
        }
    }

    static func visit(_ page: WKWebView, offline: Bool, connection: ConnectionChoice?) {
        let args = ProcessInfo.processInfo.arguments
        guard let index = (0...4).first(where: { args.contains("-CheckTab\($0)") }),
              page.url.map(BridgePolicy.site) == true, connection == ConnectionChoice.read() else { return }
        let saved = args.contains("-CheckOfflineCopy")
        let declined = args.contains("-CheckDecline")
        let reconnect = args.contains("-CheckReconnect")
        if offline && !pressedChoice && ((reconnect && connection == .offline) || (saved && connection == .online)) {
            // The settings URL is part of the bundled app too, so this tests
            // the actual link even before an updated website is deployed.
            let linkAction = """
            (() => {
                document.querySelector('dialog[open] .update-notice-close')?.click();
                const status = document.querySelector('#root>[role=status]');
                const tabs = [...document.querySelectorAll('.app[data-hydrated=true] .bottom-nav a')];
                if (!status?.innerText.includes('오프라인') || tabs.length !== 5 || document.querySelector('dialog[open]')) return 'wait';
                if (\(saved) && !tabs[4].classList.contains('active')) {
                    tabs[4].click();
                    return 'wait';
                }
                const link = \(saved) ? document.querySelector('a[href="/iphone-connection"]') : status.querySelector('a[href="/ko"]');
                if (!link) return 'wait';
                link.click();
                return 'clicked';
            })()
            """
            poll(page, linkAction, remaining: 50)
            return
        }
        if offline && !saved && !declined { return }
        if saved && !offline && page.url?.path != "/service-guide" { return }
        if (declined || reconnect || (saved && offline)) && !pressedChoice { return }
        if offline && connection != .offline { return }
        if !offline && connection != .online { return }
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
            if (hasOfflineBanner !== \(saved || declined)) return 'wait';
            if (\(saved) && !document.querySelector('#root>[role=status]')?.innerText.includes('저장본')) return 'wait';
            return 'ready';
        })()
        """
        poll(page, action, remaining: 50)
    }

    private static func poll(_ page: WKWebView, _ action: String, remaining: Int) {
        guard remaining > 0 else { return }
        page.evaluateJavaScript(action) { [weak page] result, error in
            guard let page, page.window != nil, error == nil, let state = result as? String else { return }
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
