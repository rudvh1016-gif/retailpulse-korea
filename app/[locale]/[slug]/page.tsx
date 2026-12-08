import { airportOnlyDestination } from "../../airport-only-routes";
import type { Metadata } from "next";
import { preload } from "react-dom";
import { notFound,permanentRedirect } from "next/navigation";
import RetailPulseApp from "../../retailpulse-app";
import { AirportFocusStatus as AirportView } from "../../airport-focus-production";
import {AirportFocusGlance as AirportGlancePreview} from "../../airport-focus-production";
import {AirportPreparation} from "../../airport-preparation-production";
import { IndustryGuide } from "../../industry-guide";
import { BusinessPrep } from "../../business-prep";
import { AreaCurrentBrief, DateNavigator, TodaySignals } from "../../live-signals";
import { ConsumptionView, WhereToView } from "../../seoul-comparison";
import { loadAirportTravelSnapshot } from "../../../lib/airport-travel-snapshot-server";
import { loadTodayAnswer } from "../../../lib/today-answer-server";
import { buildMetadata, pageStructuredData, seoLocales, standaloneSeoSlugs, type SeoLocale, type SeoSlug } from "../../seo-config";

/**
 * Starts the summary request from the HTML head, so it overlaps the JS
 * download instead of waiting for hydration. Every view mounts a summary
 * reader (the KST date chip in the top bar at least), so the fetch is never
 * wasted; `crossorigin` makes the preload match the client's `fetch()`
 * (mode "cors", credentials "same-origin") so the browser reuses it rather
 * than requesting twice.
 */
function preloadLiveSummary() {
  preload("/api/live/summary", { as: "fetch", crossOrigin: "anonymous" });
}

const areaSlugs = ["myeongdong", "hongdae", "seongsu", "itaewon"] as const;

export function generateStaticParams() {
  return seoLocales.flatMap((locale) => standaloneSeoSlugs.map((slug) => ({ locale, slug })));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string; slug: string }> }): Promise<Metadata> {
  const { locale, slug } = await params;
  if (!seoLocales.includes(locale as SeoLocale) || !standaloneSeoSlugs.includes(slug as typeof standaloneSeoSlugs[number])) return {};
  const destination = airportOnlyDestination(locale, slug);
  if (destination) return buildMetadata(locale as SeoLocale, slug === "business" ? "airport-prepare" : undefined);
  return buildMetadata(locale as SeoLocale, slug as SeoSlug);
}

export default async function LocalePage({ params, searchParams }: { params: Promise<{ locale: string; slug: string }>; searchParams?: Promise<{ date?: string | string[] }> }) {
  const { locale, slug } = await params;
  if (!seoLocales.includes(locale as SeoLocale)) notFound();
  const retiredDestination = airportOnlyDestination(locale, slug)
    ? airportOnlyDestination(locale, slug, (await searchParams)?.date)
    : null;
  if (retiredDestination) permanentRedirect(retiredDestination);
  if (!standaloneSeoSlugs.includes(slug as typeof standaloneSeoSlugs[number])) notFound();
  const isArea = areaSlugs.includes(slug as typeof areaSlugs[number]);
  const view = isArea ? "today" : slug as "airport-countries" | "airport-prepare" | "airport-glance" | "where-to" | "consumption" | "forecast" | "airport" | "business" | "about" | "more";
  const area = isArea ? slug as typeof areaSlugs[number] : "myeongdong";
  preloadLiveSummary();
  // Only the pages whose question this answers pay for the read.
  const [todayAnswer, initialTravelSnapshot] = await Promise.all([
    isArea || slug === "airport" ? loadTodayAnswer() : null,
    slug === "airport" || slug === "airport-glance" ? loadAirportTravelSnapshot() : null,
  ]);
  return <>
    <RetailPulseApp initialLang={locale as SeoLocale} initialView={view} initialArea={area} initialRoute initialScope={isArea ? "area" : "home"} todayAnswer={todayAnswer} initialTravelSnapshot={initialTravelSnapshot?.snapshot} initialTravelAt={initialTravelSnapshot?.asOf} AirportView={slug === "airport" ? AirportView : undefined} AirportGlance={slug === "airport-glance" ? AirportGlancePreview : undefined} AirportPreparation={slug === "airport-prepare" ? AirportPreparation : undefined} IndustryGuide={slug === "business" ? IndustryGuide : undefined} BusinessPrep={slug === "business" ? BusinessPrep : undefined} TodaySignals={isArea ? TodaySignals : undefined} DateNavigator={slug === "business" ? DateNavigator : undefined} AreaCurrentBrief={slug === "business" ? AreaCurrentBrief : undefined} WhereToView={slug === "where-to" ? WhereToView : undefined} ConsumptionView={slug === "consumption" ? ConsumptionView : undefined} />
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(pageStructuredData(locale as SeoLocale, slug as SeoSlug)) }} />
  </>;
}
