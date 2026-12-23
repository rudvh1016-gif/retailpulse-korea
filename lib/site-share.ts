import type { Lang } from '../app/retailpulse-data';

export type SiteShareResult = 'shared' | 'cancelled' | 'copied' | 'manual';
type ShareBrowser = {
  share?: (data: ShareData) => Promise<void>;
  clipboard?: { writeText: (text: string) => Promise<void> };
};

// Cloudflare serves the extensionless page. Local vinext serves the HTML file.
// Use the build origin for identical links in server HTML and hydrated navigation.
export function guidePath(origin: string | undefined) {
  return origin?.trim().startsWith("https://") ? "/service-guide" : "/service-guide.html";
}

export const serviceGuidePath = guidePath(process.env.NEXT_PUBLIC_SITE_ORIGIN);

/** Share the public service introduction, never this device's filters or personal settings. */
export function siteShareUrl(origin: string, lang: Lang): string {
  return new URL(lang === "ko" ? guidePath(origin) : `/${lang}/about`, origin).href;
}

export async function copySiteLink(url: string, browser: ShareBrowser): Promise<SiteShareResult> {
  try {
    if (!browser.clipboard?.writeText) return 'manual';
    await browser.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'manual';
  }
}

/** Called directly from a click so native sharing retains transient activation. */
export async function shareSiteLink(data: ShareData & { url: string }, browser: ShareBrowser): Promise<SiteShareResult> {
  if (typeof browser.share === 'function') {
    try {
      await browser.share(data);
      return 'shared';
    } catch (error) {
      // Dismissing the system sheet must not silently overwrite the clipboard.
      if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') return 'cancelled';
    }
  }
  return copySiteLink(data.url, browser);
}
