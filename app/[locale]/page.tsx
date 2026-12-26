import type { Metadata } from "next";
import { summaryStartScript } from "../../lib/summary-start";
import { notFound } from "next/navigation";
import RetailPulseApp from "../retailpulse-app";
import {AirportFocusGlance as AirportGlancePreview} from "../airport-focus-production";
import { buildMetadata, pageStructuredData, seoLocales, type SeoLocale } from "../seo-config";


/**
 * No shell-font preload on the home, unlike travel-records and airport-news.
 * On a throttled phone it competed with the scripts that hydrate the page;
 * without it the page is interactive about 0.5 s sooner and the brand face,
 * still requested by the stylesheet with `font-display: swap`, arrives about
 * 0.3 s later (owner decision, 2026-10-13).
 */
export function generateStaticParams() { return seoLocales.map((locale) => ({ locale })); }

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!seoLocales.includes(locale as SeoLocale)) return {};
  return buildMetadata(locale as SeoLocale);
}

export default async function LocaleHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!seoLocales.includes(locale as SeoLocale)) notFound();
  return <>
    <script dangerouslySetInnerHTML={{ __html: summaryStartScript }} />
    <RetailPulseApp initialLang={locale as SeoLocale} initialRoute initialView="airport-glance" initialScope="airport-home" AirportGlance={AirportGlancePreview} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(pageStructuredData(locale as SeoLocale)) }} />
  </>;
}
