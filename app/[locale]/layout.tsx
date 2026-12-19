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
  // Staff app launches point at a particular screen. Their Android source
  // parameter isn't a campaign. Keep the public guide available on demand.
  const staff = navigator.userAgent.includes("KORETAILStaff/") || query.get("source") === "staff-app";
  const glanceEntry = path === "/ko" && query.get("entry") === "glance";
  if (glanceEntry) {
    query.delete("entry");
    history.replaceState(history.state, "", location.pathname + (query.toString() ? "?" + query : "") + location.hash);
  }
  if (staff) return;
  const home = path === "/ko" || path === "/ko/airport-glance";
  const params = Array.from(query.keys());
  const isTracking = name => /^(utm_.*|fbclid|gclid|igsh|igshid|ref|source|_gl|n_(media|query|rank|ad.*))$/i.test(name);
  const navigation = performance.getEntriesByType("navigation")[0];
  let from;
  try { from = new URL(document.referrer); } catch {}
  // A new link from another site is a new arrival, even after a prior visit.
  // A reload or a history traversal may retain the original external referrer.
  // Redirects alone cannot distinguish a new visit from a saved or retired URL.
  const arrival = (!navigation || navigation.type === "navigate") &&
    (from ? from.origin !== location.origin : params.some(isTracking));
  if (glanceEntry) {
    // The entry URL alone should not skip the tour for a new recipient.
    // When both storage and the referrer are unavailable, avoid a loop.
    let returning = from?.origin === location.origin && /^\/service-guide(?:\.html)?$/.test(from.pathname);
    try {
      returning = returning || sessionStorage.getItem("koretail:service-guide:session") === "1"
        || localStorage.getItem(key) === "1" || sessionStorage.getItem(key) === "1";
    } catch { returning = true; }
    if ((!returning || arrival) && navigator.onLine) {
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
  if (!arrival) for (const store of stores) {
    try { if (window[store].getItem(key) === "1") return; } catch {}
  }
  if (home && !location.hash && params.every(isTracking)) {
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
