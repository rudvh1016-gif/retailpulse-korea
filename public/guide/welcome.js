// Show a compact, localized introduction without leaving the requested page.
// The shopping report uses the same entry point independently of the app.
(() => {
  const mount = document.getElementById("koretail-arrival");
  const root = document.documentElement;
  const shopping = location.pathname.startsWith("/shopping-report");
  if (!shopping && root.dataset.koretailIntro !== "pending") return;
  const stores = ["localStorage", "sessionStorage"];
  const key = "koretail:service-guide:entered";
  if (!mount || mount.shadowRoot || !navigator.onLine || !window.HTMLDialogElement) {
    delete root.dataset.koretailIntro;
    return;
  }
  function entered() {
    return stores.some((store) => {
      try { return window[store].getItem(key) === "1"; } catch { return false; }
    });
  }
  // App pages have already checked the referrer and navigation type. The
  // standalone shopping report does not pass through the app layout.
  if (shopping && entered()) {
    const navigation = performance.getEntriesByType("navigation")[0];
    if (navigation && navigation.type !== "navigate") return;
    let from;
    try { from = new URL(document.referrer); } catch {}
    const tagged = Array.from(new URLSearchParams(location.search).keys())
      .some(name => /^(utm_.*|fbclid|gclid|igsh|igshid|ref|source|_gl|n_(media|query|rank|ad.*))$/i.test(name));
    if (from ? from.origin === location.origin : !tagged) return;
  }
  const copy = {
    ko: ["코리테일 서비스 소개", "인천공항 한눈에", "터미널별 출국장 대기시간과 시간대별 예상 승객 수, 목적지별 출발편을 확인하세요.", "이 페이지 계속 보기", "공항 한눈에", "서비스 소개 자세히"],
    en: ["Welcome to KORETAIL", "Incheon Airport at a glance", "Check departure wait times by terminal, hourly passenger forecasts and flights by destination.", "Continue to this page", "Airport overview"],
    ja: ["KORETAIL のご紹介", "仁川空港をひと目で", "ターミナル別の出国待ち時間、時間帯別の旅客予測、目的地別の出発便を確認できます。", "このページを開く", "空港の概要"],
    zh: ["认识 KORETAIL", "仁川机场一览", "查看各航站楼的出境等候时间、每小时旅客人数预测和各目的地的出发航班。", "继续浏览此页", "机场概览"],
  };
  const lang = root.lang.split("-")[0];
  const [label, title, text, enter, glance, more] = copy[lang] || copy.ko;
  const home = "/" + (["en","ja","zh"].includes(lang) ? lang : "ko");
  const isHome = location.pathname.replace(/\/$/, "") === home && !location.search && !location.hash;
  const shadow = mount.attachShadow({mode: "open"});
  // Only the fixed labels above are interpolated. No URL or stored visitor
  // data is copied into the introduction, tracking parameters or markup.
  shadow.innerHTML = `
    <style>
      dialog{color:#15253b;background:white;border:0;padding:0;width:min(412px,calc(100% - 32px));max-width:none;max-height:calc(100% - 38px);border-radius:23px;box-shadow:0 12px 46px #0e234125;overscroll-behavior:contain;text-align:left;font:500 16px/1.55 "KORETAIL Sans Variable","Pretendard Variable",system-ui,sans-serif;word-break:keep-all;letter-spacing:-.025em}
      dialog::backdrop{background:#f2f6fbf7}
      section{padding:22px 25px 24px}
      header{display:flex;align-items:center;gap:10px;font-size:20px;font-weight:775;letter-spacing:-.04em;margin-bottom:18px}
      img{display:block}strong{color:#1452ac;font-size:14px;font-weight:650}
      h2{margin:5px 0 10px;font-size:27px;line-height:1.24;letter-spacing:-.04em}
      p{margin:0 0 22px;color:#46586e}
      button,a{display:block;box-sizing:border-box;font:inherit;font-size:15px;font-weight:630;text-align:center;cursor:pointer}
      button{width:100%;padding:13px 8px;border:none;color:white;background:#0b4ebc;border-radius:12px}
      nav{display:flex;justify-content:center;gap:19px;flex-wrap:wrap;margin-top:9px}
      a{color:#174e94;text-decoration:none;padding:10px 0}
      :focus-visible{outline:3px solid #317ad9;outline-offset:3px}
      @media(max-height:520px){section{padding:14px 21px}header{margin-bottom:6px}}
    </style>
    <dialog data-nosnippet aria-labelledby="welcome-heading" aria-describedby="welcome-about">
      <section>
        <header><img width="44" height="44" src="/kori-welcome-20261216.webp" alt="">KORETAIL</header>
        <strong>${label}</strong><h2 id="welcome-heading">${title}</h2><p id="welcome-about">${text}</p>
        <button type="button">${isHome ? glance : enter}</button>
        ${isHome ? "" : `<nav><a href="${home === "/ko" ? "/ko?entry=glance" : home}">${glance}</a>${more ? '<a href="' + (location.hostname === "koretaildata.com" ? "/service-guide" : "/service-guide.html") + '">'+more+'</a>' : ""}</nav>`}
      </section>
    </dialog>`;
  const dialog = shadow.querySelector("dialog");
  function complete() {
    if (root.dataset.koretailIntro === "complete") return;
    for (const store of stores) {
      try {
        window[store].setItem(key, "1");
        if (window[store].getItem(key) === "1") break;
      } catch {}
    }
    try { sessionStorage.setItem("koretail:service-guide:session", "1"); } catch {}
    root.dataset.koretailIntro = "complete";
  }
  dialog.querySelector("button").addEventListener("click", () => dialog.close());
  dialog.querySelector("nav a")?.addEventListener("click", () => {
    complete();
    dialog.close();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && dialog.open && entered()) dialog.close();
  });
  dialog.addEventListener("close", complete);
  dialog.showModal();
  root.dataset.koretailIntro = "open";
})();
