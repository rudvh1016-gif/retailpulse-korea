import type { Lang } from '../app/retailpulse-data';

export type SiteShareResult = 'shared' | 'cancelled' | 'copied' | 'manual';
type ShareBrowser = {
  share?: (data: ShareData) => Promise<void>;
  clipboard?: { writeText: (text: string) => Promise<void> };
};

/** Share the public service introduction, never this device's filters or personal settings. */
export function siteShareUrl(origin: string, lang: Lang): string {
  // Cloudflare serves the clean URL. The local vinext server only serves the file.
  const guide = new URL(origin).protocol === "https:" ? "/service-guide" : "/service-guide.html";
  return new URL(lang === "ko" ? guide : `/${lang}/about`, origin).href;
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
