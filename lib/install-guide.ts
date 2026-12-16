/**
 * "앱처럼 설치하기" — the home-screen install guide.
 *
 * KORETAIL is a web app. Installing it adds a real home-screen icon that
 * opens full screen with no address bar; on Android the browser builds a
 * WebAPK so it appears in the app drawer and app switcher like any other
 * app. It is NOT a Play Store or App Store application, and nothing here
 * says otherwise — a reader who expects a store download and finds a
 * browser menu has been misled, so the guide says what this is in its
 * first sentence.
 *
 * The steps are deliberately written with an "or" for the wording that
 * differs by browser version (Chrome shows "앱 설치" on a site it can
 * install as a WebAPK and "홈 화면에 추가" otherwise). Naming only one
 * label would make the guide wrong for half its readers, and this file
 * cannot detect the reader's browser version.
 *
 * Copy only — no DOM, no platform detection beyond a user-agent reading —
 * so every string can be tested without a browser.
 */
export type InstallLang = "ko" | "en" | "zh" | "ja";

/** Which section to open first. Never used to hide the others. */
export type InstallPlatform = "ios" | "android" | "desktop";

export type InstallSectionKey = "android-chrome" | "android-samsung" | "ios-safari" | "desktop";

export interface InstallStep {
  /** The action, short enough to follow while holding the phone. */
  action: string;
  /** Where to look, in the reader's own words. Null when the action is complete on its own. */
  detail: string | null;
}

export interface InstallSection {
  key: InstallSectionKey;
  platform: InstallPlatform;
  /** "갤럭시 · 크롬" */
  heading: string;
  steps: InstallStep[];
  /** A caveat that belongs to this browser only. Null when there is none. */
  note: string | null;
}

export interface InstallQuestion {
  question: string;
  answer: string;
}

export interface InstallGuide {
  /** Header button label. */
  buttonLabel: string;
  title: string;
  /** What installing actually does, and what it is not. */
  intro: string;
  benefits: string[];
  /** Label for the one-tap install button, shown only when the browser offers it. */
  promptLabel: string;
  promptNote: string;
  /** Shown instead of everything else when already running installed. */
  installedTitle: string;
  installedBody: string;
  sections: InstallSection[];
  questionsTitle: string;
  questions: InstallQuestion[];
  closeLabel: string;
  /** What the reader should see when it worked. */
  doneTitle: string;
  doneBody: string;
}

const GUIDE: Record<InstallLang, InstallGuide> = {
  ko: {
    buttonLabel: "앱처럼 설치",
    title: "앱처럼 설치하기",
    intro: "앱스토어 없이 홈 화면에 추가하는 웹앱이에요",
    benefits: [
      "홈 화면 아이콘을 한 번 눌러 바로 열립니다",
      "주소창과 탭이 사라져 화면을 더 넓게 씁니다",
      "즐겨찾기를 찾아 들어가지 않아도 됩니다",
      "설치해도 계정 가입이나 결제는 없습니다",
    ],
    promptLabel: "지금 설치하기",
    promptNote: "설치 창이 열리지 않으면 아래 메뉴를 이용하세요",
    installedTitle: "이미 설치되어 있습니다",
    installedBody: "지금 설치된 앱으로 보고 계십니다. 다시 설치할 필요는 없습니다. 삭제하려면 홈 화면 아이콘을 길게 눌러 제거하시면 됩니다.",
    sections: [
      {
        key: "android-chrome",
        platform: "android",
        heading: "갤럭시 · 크롬",
        steps: [
          { action: "주소창 옆 점 세 개 누르기", detail: null },
          { action: "홈 화면에 추가 선택", detail: "앱 설치가 바로 보이면 눌러도 돼요" },
          { action: "설치 누르기", detail: "바로가기 만들기만 보이면 홈 화면에 링크를 추가할 수 있어요" },
        ],
        note: null,
      },
      {
        key: "android-samsung",
        platform: "android",
        heading: "갤럭시 · 삼성 인터넷",
        steps: [
          { action: "아래쪽 세 줄 메뉴 누르기", detail: null },
          { action: "현재 페이지 추가 선택", detail: "버전에 따라 페이지 추가로 표시돼요" },
          { action: "홈 화면을 누른 뒤 추가", detail: null },
        ],
        note: null,
      },
      {
        key: "ios-safari",
        platform: "ios",
        heading: "아이폰 · 사파리",
        steps: [
          { action: "사파리 메뉴에서 공유 선택", detail: "주소창 옆 세 줄이나 점 세 개를 누르세요" },
          { action: "홈 화면에 추가", detail: "없으면 공유 목록 맨 아래 동작 편집에서 추가하세요" },
          { action: "웹 앱으로 열기 선택 후 추가", detail: "스위치가 없으면 바로 추가를 누르세요" },
        ],
        note: "카카오톡이나 인스타그램에서 열었다면 주소를 복사해 사파리에서 여세요",
      },
      {
        key: "desktop",
        platform: "desktop",
        heading: "컴퓨터 · 크롬 / 엣지",
        steps: [
          { action: "주소창 오른쪽 설치 아이콘 선택", detail: null },
          { action: "아이콘이 없으면 점 세 개 누르기", detail: "크롬은 전송, 저장 및 공유에서 페이지를 앱으로 설치를 선택하세요" },
          { action: "설치 선택", detail: "엣지는 앱 메뉴에서 이 사이트를 앱으로 설치를 선택하세요" },
        ],
        note: null,
      },
    ],
    questionsTitle: "자주 하는 질문",
    questions: [
      { question: "설치 메뉴가 안 보여요", answer: "카카오톡이나 인스타그램에서 열었다면 주소를 복사해 사파리나 크롬으로 열어 주세요" },
      { question: "비용이 드나요?", answer: "가입이나 결제 없이 무료로 이용할 수 있어요" },
      { question: "오프라인에서도 되나요?", answer: "자료를 불러오려면 인터넷 연결이 필요해요" },
      { question: "어떻게 지우나요?", answer: "홈 화면에서 아이콘을 길게 눌러 삭제하세요. 저장한 설정은 브라우저의 사이트 데이터에서 지울 수 있어요" },
    ],
    closeLabel: "닫기",
    doneTitle: "설치 확인",
    doneBody: "홈 화면의 KORETAIL 아이콘을 누르면 열려요",
  },
  en: {
    buttonLabel: "Install app",
    title: "Install like an app",
    intro: "Add this web app to your home screen without an App Store download.",
    benefits: [
      "Opens in one tap from your home screen",
      "No address bar or tabs, so more of the screen is the data",
      "No hunting through bookmarks",
      "No account and no payment, before or after",
    ],
    promptLabel: "Install now",
    promptNote: "This button appears only when your current browser can install directly. If you do not see it, follow the steps below.",
    installedTitle: "Already installed",
    installedBody: "You are looking at the installed app right now, so there is nothing to do. To remove it, press and hold the home-screen icon and delete it.",
    sections: [
      {
        key: "android-chrome",
        platform: "android",
        heading: "Galaxy / Android · Chrome",
        steps: [
          { action: "Open koretaildata.com in Chrome", detail: "A page opened inside another app (KakaoTalk, Instagram) cannot install. Use that app's menu to open it in a browser first." },
          { action: "Tap ⋮ at the top right", detail: "The three vertical dots at the end of the address bar." },
          { action: "Tap \"Install app\"", detail: "If the menu has no \"Install app\", tap \"Add to Home screen\" instead. One of the two is always there." },
          { action: "Tap \"Install\" to confirm", detail: "If it offers to rename the app, leave the name as it is." },
        ],
        note: null,
      },
      {
        key: "android-samsung",
        platform: "android",
        heading: "Galaxy · Samsung Internet",
        steps: [
          { action: "Open koretaildata.com in Samsung Internet", detail: null },
          { action: "Tap the menu button (three lines) at the bottom of the screen", detail: "Samsung Internet keeps its menu at the bottom." },
          { action: "Tap \"Add page to\"", detail: "Some versions show a download-style icon instead." },
          { action: "Choose \"Home screen\"", detail: "Choose Home screen, not Bookmarks — only Home screen creates the icon." },
        ],
        note: "Newer versions show an install icon directly in the address bar; tapping that is enough.",
      },
      {
        key: "ios-safari",
        platform: "ios",
        heading: "iPhone · Safari",
        steps: [
          { action: "Open Share in Safari", detail: "Tap the lines or dots beside the address bar." },
          { action: "Add to Home Screen", detail: "Missing? Scroll to Edit Actions at the bottom of the share sheet." },
          { action: "Turn on Open as Web App and tap Add", detail: "If there is no switch, tap Add." },
        ],
        note: "In a messaging app? Copy the link and open it in Safari.",
      },
      {
        key: "desktop",
        platform: "desktop",
        heading: "Computer · Chrome / Edge",
        steps: [
          { action: "Click the install icon at the right of the address bar", detail: "A small screen with a downward arrow." },
          { action: "No icon? Open ⋮, then \"Cast, save and share\", then \"Install page as app\"", detail: "In Edge: open ···, then \"Apps\", then \"Install this site as an app\"." },
          { action: "Click \"Install\"", detail: null },
        ],
        note: null,
      },
    ],
    questionsTitle: "If you get stuck",
    questions: [
      { question: "There is no \"Install app\" in the menu", answer: "Use \"Add to Home screen\" — the result is the same. If neither is there, you are probably inside another app's browser; reopen the page in Chrome or Safari." },
      { question: "Does installing cost anything?", answer: "No. KORETAIL is free, and installing involves no sign-up, no payment and no ads. It uses almost no storage." },
      { question: "Does it work offline?", answer: "An internet connection is needed to load data. Observations, official forecasts and historical statistics have different reference times and refresh intervals; check each metric's source and timestamp." },
      { question: "How do I remove it?", answer: "Press and hold the home-screen icon and choose Delete or Uninstall. Removing the icon does not necessarily clear site settings or records stored in your browser. Manage those through the browser's site-data settings." },
    ],
    closeLabel: "Close",
    doneTitle: "How to tell it worked",
    doneBody: "You should see a KORETAIL icon on your home screen. Tap it: if there is no address bar across the top, it is installed as an app.",
  },
  zh: {
    buttonLabel: "安装为应用",
    title: "像应用一样安装",
    intro: "直接添加到主屏幕，无需从应用商店下载。",
    benefits: [
      "从主屏幕一键打开",
      "没有地址栏和标签页，屏幕可以完整用来看数据",
      "不必再从书签里翻找",
      "无需注册，也没有任何付费",
    ],
    promptLabel: "立即安装",
    promptNote: "只有当前浏览器支持直接安装时才会出现此按钮。若未出现，请按下面的步骤操作。",
    installedTitle: "已经安装完成",
    installedBody: "您正在使用已安装的应用，无需重复安装。如需删除，长按主屏幕图标后删除即可。",
    sections: [
      {
        key: "android-chrome",
        platform: "android",
        heading: "三星 / 安卓 · Chrome",
        steps: [
          { action: "用 Chrome 打开 koretaildata.com", detail: "在 KakaoTalk、Instagram 等应用内打开的页面无法安装，请先选择「用浏览器打开」。" },
          { action: "点击右上角 ⋮（三个点）", detail: "位于地址栏右端的竖排三点。" },
          { action: "点击「安装应用」", detail: "如果菜单里没有「安装应用」，请点击「添加到主屏幕」，两者必有其一。" },
          { action: "再点击一次「安装」确认", detail: "若弹出可修改名称的窗口，保持原样直接安装即可。" },
        ],
        note: null,
      },
      {
        key: "android-samsung",
        platform: "android",
        heading: "三星 · 三星浏览器",
        steps: [
          { action: "用三星浏览器打开 koretaildata.com", detail: null },
          { action: "点击屏幕下方的菜单按钮（三条横线）", detail: "三星浏览器的菜单在屏幕下方。" },
          { action: "点击「添加当前页面」", detail: "部分版本显示为下载样式的图标。" },
          { action: "选择「主屏幕」", detail: "必须选「主屏幕」而不是「书签」，才会生成图标。" },
        ],
        note: "较新的版本会直接在地址栏显示安装图标，点击该图标即可。",
      },
      {
        key: "ios-safari",
        platform: "ios",
        heading: "iPhone · Safari",
        steps: [
          { action: "在 Safari 菜单中选择共享", detail: "轻点地址栏旁的菜单或三个点。" },
          { action: "添加到主屏幕", detail: "如未显示，请在共享列表底部选择编辑操作。" },
          { action: "打开作为网页 App 打开，然后轻点添加", detail: "如无开关，请直接轻点添加。" },
        ],
        note: "在其他应用内打开时，请复制网址并在 Safari 中打开。",
      },
      {
        key: "desktop",
        platform: "desktop",
        heading: "电脑 · Chrome / Edge",
        steps: [
          { action: "点击地址栏右端的安装图标", detail: "显示为屏幕与向下箭头组合的小图标。" },
          { action: "没有图标时，依次点击 ⋮、「投放、保存和共享」、「将页面安装为应用」", detail: "Edge 依次点击 ···、「应用」、「将此站点安装为应用」。" },
          { action: "点击「安装」", detail: null },
        ],
        note: null,
      },
    ],
    questionsTitle: "常见卡住的地方",
    questions: [
      { question: "菜单里没有「安装应用」", answer: "点击「添加到主屏幕」即可，结果相同。若两者都没有，通常是在其他应用内置浏览器中，请用 Chrome 或 Safari 重新打开。" },
      { question: "安装需要收费吗？", answer: "不需要。KORETAIL 免费使用，安装过程没有注册、付费或广告，也几乎不占存储空间。" },
      { question: "没有网络也能看吗？", answer: "加载资料需要联网。观测、官方预测和历史统计的基准时间与更新周期不同，请查看各指标的来源和时间。" },
      { question: "想要删除", answer: "长按主屏幕上的图标，选择删除或卸载。移除图标不一定会清除浏览器保存的网站设置或记录，可在浏览器的网站数据设置中管理。" },
    ],
    closeLabel: "关闭",
    doneTitle: "如何确认安装成功",
    doneBody: "主屏幕上出现 KORETAIL 图标即表示成功。点击图标后，如果顶部没有地址栏，就说明已作为应用安装。",
  },
  ja: {
    buttonLabel: "アプリとして追加",
    title: "アプリのようにインストール",
    intro: "ストアからのダウンロード不要でホーム画面に追加できます。",
    benefits: [
      "ホーム画面から一度のタップで開けます",
      "アドレスバーとタブが消え、画面を広く使えます",
      "ブックマークを探す必要がありません",
      "登録も支払いもありません",
    ],
    promptLabel: "今すぐインストール",
    promptNote: "このボタンは、お使いのブラウザが直接インストールに対応している場合のみ表示されます。表示されないときは以下の手順どおりに進めてください。",
    installedTitle: "すでにインストール済みです",
    installedBody: "現在インストール済みのアプリで表示しています。再インストールの必要はありません。削除する場合はホーム画面のアイコンを長押ししてください。",
    sections: [
      {
        key: "android-chrome",
        platform: "android",
        heading: "Galaxy / Android · Chrome",
        steps: [
          { action: "Chrome で koretaildata.com を開きます", detail: "KakaoTalk や Instagram の中で開いた画面ではインストールできません。先に「ブラウザで開く」を選んでください。" },
          { action: "右上の ⋮（点三つ）をタップします", detail: "アドレスバー右端の縦三点です。" },
          { action: "「アプリをインストール」をタップします", detail: "メニューにない場合は「ホーム画面に追加」をタップしてください。どちらかは必ずあります。" },
          { action: "もう一度「インストール」をタップします", detail: "名前を変更できる画面が出たら、そのままインストールを押して構いません。" },
        ],
        note: null,
      },
      {
        key: "android-samsung",
        platform: "android",
        heading: "Galaxy · Samsung Internet",
        steps: [
          { action: "Samsung Internet で koretaildata.com を開きます", detail: null },
          { action: "画面下のメニューボタン（横三本線）をタップします", detail: "Samsung Internet はメニューが画面下にあります。" },
          { action: "「現在のページを追加」をタップします", detail: "バージョンによってはダウンロード型のアイコンで表示されます。" },
          { action: "「ホーム画面」を選びます", detail: "「ブックマーク」ではなく「ホーム画面」を選ばないとアイコンはできません。" },
        ],
        note: "新しいバージョンではアドレスバーにインストールアイコンが直接表示されます。その場合はそれをタップするだけで完了です。",
      },
      {
        key: "ios-safari",
        platform: "ios",
        heading: "iPhone · Safari",
        steps: [
          { action: "Safari のメニューで共有を選択", detail: "アドレスバー横のメニューをタップします。" },
          { action: "ホーム画面に追加", detail: "見つからないときは共有メニューの一番下のアクションを編集から追加します。" },
          { action: "Web アプリとして開くをオンにして追加", detail: "スイッチがなければ追加をタップします。" },
        ],
        note: "アプリ内ではリンクをコピーし、Safari で開いてください。",
      },
      {
        key: "desktop",
        platform: "desktop",
        heading: "パソコン · Chrome / Edge",
        steps: [
          { action: "アドレスバー右端のインストールアイコンをクリックします", detail: "画面と下向き矢印が重なった形です。" },
          { action: "アイコンがない場合は ⋮ から「キャスト、保存、共有」を開き「ページをアプリとしてインストール」を押します", detail: "Edge は ··· から「アプリ」を開き「このサイトをアプリとしてインストール」を押します。" },
          { action: "「インストール」をクリックします", detail: null },
        ],
        note: null,
      },
    ],
    questionsTitle: "つまずきやすいところ",
    questions: [
      { question: "メニューに「アプリをインストール」がありません", answer: "「ホーム画面に追加」で同じ結果になります。どちらも無い場合は他アプリ内のブラウザの可能性が高いので、Chrome または Safari で開き直してください。" },
      { question: "インストールに費用はかかりますか", answer: "かかりません。KORETAIL は無料で、登録・支払い・広告はありません。容量もほとんど使いません。" },
      { question: "オフラインでも見られますか", answer: "資料の読み込みにはインターネット接続が必要です。観測・公式予測・過去統計は基準時刻と更新間隔が異なるため、各指標の出典と時刻を確認してください。" },
      { question: "削除したいです", answer: "ホーム画面のアイコンを長押しして削除またはアンインストールを選んでください。アイコンを削除しても、ブラウザに保存されたサイト設定や記録が消えるとは限りません。ブラウザのサイトデータ設定で管理できます。" },
    ],
    closeLabel: "閉じる",
    doneTitle: "うまくいったかの確認",
    doneBody: "ホーム画面に KORETAIL のアイコンができていれば成功です。タップして上部にアドレスバーが無ければ、アプリとしてインストールされています。",
  },
};

export function installGuide(lang: InstallLang): InstallGuide {
  return GUIDE[lang];
}

/** Choose the initial device tab. Readers can switch to any device. */
export function detectInstallPlatform(userAgent: string, touchPoints = 0): InstallPlatform {
  const ua = userAgent.toLowerCase();
  // iPadOS in desktop mode uses a Mac user agent.
  if (/iphone|ipad|ipod/.test(ua) || (ua.includes("macintosh") && touchPoints > 1)) return "ios";
  if (/android/.test(ua)) return "android";
  return "desktop";
}

/** Sections with the reader's own platform first, everything else after. */
export function orderedSections(guide: InstallGuide, platform: InstallPlatform, userAgent = ""): InstallSection[] {
  const current = guide.sections.filter((section) => section.platform === platform);
  if (platform === "android" && /SamsungBrowser/i.test(userAgent)) current.reverse();
  return [
    ...current,
    ...guide.sections.filter((section) => section.platform !== platform),
  ];
}
