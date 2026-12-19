import type { ReactNode } from 'react';

// Run before the dashboard, preserving the requested document and its URL for
// every deep link. The initial Korean home opens the full interactive tour.
const firstVisit = String.raw`(() => {
  const path = location.pathname.replace(/\/$/, "");
  const publicPage = /^\/(ko|en|zh|ja)(\/(airport(-glance|-countries|-prepare|-news)?|business|more|about))?$/.test(path);
  if (!publicPage && !/^\/ko\/airport-guides\/(departure-wait|monthly-passengers)$/.test(path)) return;
  const stores = ["localStorage", "sessionStorage"];
  const key = "koretail:service-guide:entered";
  const tour = location.hostname === "koretaildata.com" ? "/service-guide" : "/service-guide.html";
  const query = new URLSearchParams(location.search);
  if (path === "/ko" && query.get("entry") === "glance") {
    query.delete("entry");
    history.replaceState(history.state, "", location.pathname + (query.toString() ? "?" + query : "") + location.hash);
    // The entry URL alone should not skip the tour for a new recipient.
    // When both storage and the referrer are unavailable, avoid a loop.
    let returning = false;
    try {
      const from = new URL(document.referrer);
      returning = from.origin === location.origin && /^\/service-guide(?:\.html)?$/.test(from.pathname);
    } catch {}
    try {
      returning = returning || sessionStorage.getItem("koretail:service-guide:session") === "1"
        || localStorage.getItem(key) === "1" || sessionStorage.getItem(key) === "1";
    } catch { returning = true; }
    if (!returning && navigator.onLine) {
      location.replace(tour);
      return;
    }
    for (const store of stores) {
      try {
        window[store].setItem(key, "1");
        if (window[store].getItem(key) === "1") break;
      } catch {}
    }
    try { sessionStorage.setItem("koretail:service-guide:session", "1"); } catch {}
    return;
  }
  if (!navigator.onLine) return;
  for (const store of stores) {
    try { if (window[store].getItem(key) === "1") return; } catch {}
  }
  const home = path === "/ko" || path === "/ko/airport-glance";
  const tracking = Array.from(query.keys()).every(name => /^(utm_.*|fbclid|gclid|igsh|igshid|ref|source|_gl)$/i.test(name));
  if (home && !location.hash && tracking) {
    location.replace(tour);
    return;
  }
  const root = document.documentElement;
  root.dataset.koretailIntro = "pending";
  const script = document.createElement("script");
  script.src = "/guide/welcome.js";
  const release = () => {
    if (root.dataset.koretailIntro === "pending") delete root.dataset.koretailIntro;
  };
  const timeout = setTimeout(release, 4000);
  script.onload = script.onerror = () => { clearTimeout(timeout); release(); };
  document.head.appendChild(script);
})();`;

export default function LocaleLayout({children}: {children: ReactNode}) {
  return <>
    <style>{`html[data-koretail-intro="pending"] #koretail-arrival::before {
      content:""; position:fixed; inset:0; z-index:2147483647;
      background:#f4f7fb url(/kori-mark-20261216.webp) center / 76px no-repeat;
    }`}</style>
    <div id="koretail-arrival" />
    <script dangerouslySetInnerHTML={{__html: firstVisit}} />
    {children}
  </>;
}
