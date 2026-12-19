// This is a UI hint only. Android Custom Tabs keep their original navigation
// entry when SPA routes change. Never persist it in normal browser settings.
export function inStaffApp(): boolean {
  if (typeof window === "undefined") return false;
  if (window.navigator?.userAgent?.includes("KORETAILStaff/")) return true;
  const url = window.performance?.getEntriesByType?.("navigation")?.[0]?.name || window.location?.href;
  if (!url) return false;
  try {
    return new URL(url).searchParams.get("source") === "staff-app";
  } catch {
    return false;
  }
}

// The static introduction starts a new document. Carry the Android hint on
// navigation only, without changing the URL copied by the public share button.
export function markStaffGuide(event: MouseEvent) {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>('a[href="/service-guide.html"]');
  if (link) link.search = "?source=staff-app";
}
