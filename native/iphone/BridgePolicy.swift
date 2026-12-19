import Foundation

/// Online documents have ordinary WebKit APIs only. Never expose native message handlers.
enum BridgePolicy {
    static let home: URL = {
        let language = Locale.preferredLanguages.first?.prefix(2).lowercased() ?? "ko"
        let path = ["ko","en","zh","ja"].contains(language) ? language : "ko"
        return URL(string: "https://koretaildata.com/"+path+"?entry=glance")!
    }()
    // Only the area and shift enums go into the fragment. No dates, notes or identifiers.
    static func briefing(_ shift: ShiftChecks) -> URL {
        let area = ["T1","pier","T2"][shift.area]
        let period = ["open","mid","close"][shift.period]
        var url = URLComponents(url:home,resolvingAgainstBaseURL:false)!
        url.query = "insight=briefing"
        url.fragment = "staff=\(area).\(period)"
        return url.url!
    }
    static func https(_ url: URL) -> Bool {
        url.scheme == "https" && url.host != nil && url.user == nil && url.password == nil && url.port == nil
    }
    static func site(_ url: URL) -> Bool {
        https(url) && url.host == home.host
    }
    static func comparisonFrame(_ url: URL) -> Bool {
        site(url) && ["/airport-period/frame.html","/airport-period/frame-zh.html"].contains(url.path)
    }
    static func frameAllowed(_ url: URL, source: URL?, mainSource: Bool) -> Bool {
        mainSource && source.map(site) == true && comparisonFrame(url)
    }
    static func canOpenOutside(_ url: URL, from source: URL?) -> Bool {
        guard let source, site(source) else { return false }
        if url.scheme == "mailto", ["/support","/privacy"].contains(source.path) {
            return url.absoluteString.range(of: #"^mailto:[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+[.][a-zA-Z]{2,}$"#, options:.regularExpression) != nil
        }
        return https(url) && !site(url)
    }
    static func exportType(_ type: String?, bytes: Int64) -> String? {
        guard (0...33_554_432).contains(bytes) else { return nil }
        switch type {
        case "image/png": return "png"
        case "application/json": return "json"
        default: return nil
        }
    }
    static func temporaryExport(_ url: URL) -> Bool {
        let stem = url.deletingPathExtension().lastPathComponent
        return ["json","png"].contains(url.pathExtension) && stem.hasPrefix("Koretail-")
            && UUID(uuidString:String(stem.dropFirst("Koretail-".count))) != nil
    }
    static func removeAbandonedExports() {
        // A terminated share sheet cannot call its normal completion handler.
        let manager = FileManager.default
        let files = try? manager.contentsOfDirectory(at:manager.temporaryDirectory,includingPropertiesForKeys:[])
        for file in files ?? [] where temporaryExport(file) {
            try? manager.removeItem(at:file)
        }
    }
    static let rules = #"""
    [
     {"trigger":{"url-filter":".*","load-type":["third-party"]},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https://koretaildata[.]com/cdn-cgi/rum"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https://koretaildata[.]com/g/collect"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https://koretaildata[.]com/collect"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https://koretaildata[.]com/api/analytics"},"action":{"type":"block"}}
    ]
    """#
    static func localResource(_ name: String) -> String? {
        guard let url = Bundle.main.resourceURL?.appendingPathComponent("Web/" + name) else { return nil }
        return try? String(contentsOf: url, encoding: .utf8)
    }
}

enum AppText {
    static func localized(_ ko: String, _ en: String, _ zh: String, _ ja: String) -> String {
        switch BridgePolicy.home.lastPathComponent {
        case "en": return en
        case "zh": return zh
        case "ja": return ja
        default: return ko
        }
    }
    static let preview = localized("인계 미리보기", "Preview handover", "交接预览", "引き継ぎのプレビュー")
    static let memoTitle = localized("특이사항", "Notes", "备注", "連絡事項")
    static let note = localized("인계 메모 (선택)", "Handover note (optional)", "交接备注（可选）", "引き継ぎメモ（任意）")
    static let noteHint = localized(
        "메모는 인계 내용에 포함되며 이 화면을 닫거나 한국 시간 자정이 되면 지워집니다. 개인정보는 적지 마세요.",
        "Your note is included when sharing. It clears when you close this sheet or at midnight in Korea. Leave out personal data.",
        "分享时会包含备注。关闭此页或到韩国时间午夜后备注将清除。请勿填写个人信息。",
        "メモは共有内容に含まれます。この画面を閉じるか韓国時間の午前0時に消去されます。個人情報は入力しないでください。")
    static let discard = localized("메모 지우고 나가기","Discard notes and leave","放弃备注并退出","メモを削除して閉じる")
    static let discardWarning = localized(
        "모든 구역과 근무조의 인계 메모가 지워집니다. 체크한 항목은 그대로 남습니다.",
        "This clears handover notes for every area and shift. Your checklist stays saved.",
        "这将清除所有区域和班次的交接备注，已勾选的项目会保留。",
        "全エリア・全シフトの引き継ぎメモが消えます。チェックした項目は残ります。")
    static let keepEditing = localized("계속 작성","Keep editing","继续编辑","編集を続ける")
    static let overLimit = localized("공유하려면 300자 이내로 줄여 주세요.","Shorten your note to 300 characters to share.","分享前请将备注缩短至300字以内。","共有するには300文字以内にしてください。")
    static let erase = localized("앱 데이터 모두 지우기", "Clear all app data", "清除所有应用数据", "アプリの全データを消去")
    static let scope = localized(
        "이 앱에 저장된 근무 설정, 체크 목록, 인계·보고 양식과 기록, 예보를 지웁니다. 복구할 수 없습니다. Safari와 이미 공유한 파일은 그대로 남습니다.",
        "Permanently deletes shift settings, checklists, handover and report forms, entries and forecasts saved in this app. Safari and files already shared are unaffected.",
        "将永久删除本应用内保存的班次设置、清单、交接与报告模板、记录和预报。Safari 和已分享的文件不受影响。",
        "このアプリの勤務設定、チェックリスト、引き継ぎ・報告書の書式と記録、予報を削除します。復元できません。Safari と共有済みファイルには影響しません。")
    static let erasing = localized("앱 데이터를 지우고 있습니다", "Clearing app data", "正在清除应用数据", "データを消去中")
    static let okay = localized("확인","OK","确定","確認")
    static let cancel = localized("취소","Cancel","取消","キャンセル")
    static let setupError = localized("앱을 다시 열어 주세요.", "Please reopen the app.", "请重新打开应用。", "アプリを開き直してください。")
    static let openError = localized("링크를 열 수 없습니다. 연결 상태와 기본 앱을 확인해 주세요.", "Unable to open the link. Check your connection and default app.", "无法打开链接。请检查网络和默认应用。", "リンクを開けません。接続と既定のアプリを確認してください。")
    static let unavailable = localized(
        "페이지를 열 수 없습니다. 오프라인 화면으로 이동하면 작성 중인 내용이 사라질 수 있습니다.",
        "Page unavailable. Opening the offline view may discard unsaved changes.",
        "无法打开页面。进入离线页面可能会丢失未保存的内容。",
        "ページを開けません。オフライン画面に移動すると未保存の内容が失われる場合があります。")
    static let openOffline = localized("오프라인으로 열기","Open offline","离线打开","オフラインで開く")
    static let offlineError = localized("저장된 화면을 열 수 없습니다. 인터넷에 연결하고 다시 시도해 주세요.", "Unable to open the saved view. Reconnect and try again.", "无法打开保存的页面。请联网后重试。", "保存した画面を開けません。ネットワークに接続して再試行してください。")
    static let exportError = localized("파일을 저장하지 못했습니다. 다시 시도해 주세요.", "Could not save the file. Try again.", "文件保存失败。请重试。", "ファイルを保存できません。もう一度お試しください。")
}
