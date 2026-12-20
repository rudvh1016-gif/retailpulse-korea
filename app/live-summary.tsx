"use client";
// The official summary reader shared by every screen, with the two small pieces
// every screen's frame shows from it (the load message and the header date chip).
// Moved verbatim from ./live-signals, which re-exports all four, so the home and
// the other screens that show no Seoul signals do not download those with it.
import { useEffect, useState } from "react";
import type { Lang } from "./retailpulse-data";
import type { LiveSummary } from "./live-signals";
import { kstDay } from "../lib/demand-presentation";
import { shortensSummaryRecheck } from "../lib/summary-recheck";
import { readStoredJson } from "../lib/read-stored-json";
import { isValidSummaryRefreshPayload, summaryRefreshDelay, summaryFailureDelay } from "../lib/summary-refresh-policy";

// Rechecks use only the existing summary read API. Each date/month shares one
// request; an unsuccessful refresh keeps the previous payload and source times.
type SummaryCacheEntry = { value: LiveSummary | null; recheckAt: number; failures: number };
const summaryCache = new Map<string, SummaryCacheEntry>();
const summaryPending = new Map<string, Promise<LiveSummary | null>>();
let initialSummaryDay: string | undefined;
let initialServerDay: string | undefined;
const SUMMARY_RECHECK_MS = { empty: 60_000, partial: 120_000, normal: 300_000 };

function summaryKey(date: string | null, month?: string): string {
  // The device day only invalidates the cache. The undated request still lets
  // the server decide today, including the first paint and midnight rollover.
  // A fixed date changes from future to today to past even if its service
  // date never changes. Pending requests and last-good rows share this epoch.
  return `${date ?? "__today__"}:${kstDay(new Date().toISOString())}|${month ?? ""}`;
}

export function nextKstMidnight(now: number): number {
  return Date.parse(`${kstDay(new Date(now).toISOString())}T00:00:00+09:00`) + 86_400_000;
}

function summaryRecheckDelay(value: LiveSummary | null): number {
  if (!value) return SUMMARY_RECHECK_MS.empty;
  const airport = value.airport;
  const hasAirportData = airport.todayExpectedPassengersTotal != null
    || airport.departuresTrackedToday != null
    || airport.passengerForecastTimeline?.length || airport.passengerForecast?.length
    || airport.arrivalForecast?.todayExpectedPassengersTotal != null
    || airport.arrivalForecast?.passengerForecastTimeline?.length
    || airport.scheduled?.length || airport.congestion?.length || airport.transferForecast?.length;
  const hasAreaData = Object.values(value.areas).some(area => area && (
    area.realtime || area.realtimeForecast?.length || area.observedSeries?.length || area.weather?.length
  ));
  if (!hasAirportData && !hasAreaData) return SUMMARY_RECHECK_MS.empty;
  if (airport.forecastCoverage?.all !== "COMPLETE"
    || airport.arrivalForecast?.forecastCoverage?.all !== "COMPLETE"
    // Only a source collected within the hour can recover before the next normal
    // re-check; a daily or weekly source in error keeps the normal 5 minutes.
    || value.sources?.some(shortensSummaryRecheck)) {
    return SUMMARY_RECHECK_MS.partial;
  }
  return SUMMARY_RECHECK_MS.normal;
}

async function loadSummary(date: string | null, month: string | undefined, key: string): Promise<LiveSummary | null> {
  const cached = summaryCache.get(key);
  if (cached) {
    summaryCache.delete(key);
    summaryCache.set(key, cached);
    if (cached.recheckAt > Date.now()) return cached.value;
  }
  let pending = summaryPending.get(key);
  if (!pending) {
    const query = new URLSearchParams();
    if(date)query.set("date",date);
    const day = kstDay(new Date(Date.now()).toISOString());
    initialSummaryDay ??= day;
    // Preserve the first server preload and separate browser caches only at
    // a day boundary. The edge ignores this hint and still owns server today.
    const rolled = day !== initialSummaryDay;
    // Never share a pending request across midnight. If the refresh fails,
    // only an already-loaded selection for the same service date and month
    // may be shown with its original timestamps and a visible failure notice.
    const previousDay = kstDay(new Date(Date.now() - 86_400_000).toISOString());
    const previous = date && rolled && !cached
      ? summaryCache.get(`${date}:${previousDay}|${month ?? ""}`)?.value : undefined;
    const lastGood = cached?.value ?? (previous?.serviceDateKst === date ? previous : null);
    if (rolled) query.set("_day", day);
    if (month) query.set("month", month);
    // toString(), not .size: URLSearchParams.size only exists in Chrome 113+, Firefox 112+ and Safari 17+.
    const queryText = query.toString();
    const url = `/api/live/summary${queryText ? `?${queryText}` : ""}`;
    // Keep the first request preload-compatible. Rechecks bypass only the
    // browser's stale copy; the gateway preserves the shared edge-cache TTL.
    pending = Promise.resolve().then(async () => {
      const payload = await readStoredJson<unknown>(url, {
        headers: { accept: "application/json" }, cache: cached ? "no-cache" : "default",
      });
      if (!isValidSummaryRefreshPayload(payload, date)) throw new Error("SUMMARY_INVALID_RESPONSE");
      const value = payload as LiveSummary;
      // Never silently carry a known pre-midnight server response across
      // the boundary. A delayed cache gets the normal bounded failure retry.
      if (!rolled) initialServerDay ??= value.todayKst;
      // The device may have a different calendar year. Require the server
      // date to advance by the elapsed KST days, using its own first date.
      const elapsedDaysMs = Date.parse(day) - Date.parse(initialSummaryDay!);
      const expected = Date.parse(initialServerDay ?? initialSummaryDay!) + elapsedDaysMs;
      if (rolled && Date.parse(value.todayKst) < expected) throw new Error("SUMMARY_STALE_DAY");
      const now = Date.now();
      // A malformed/future cached clock must not pin the page forever.
      if (lastGood && Date.parse(lastGood.generatedAt) <= now
        && Date.parse(value.generatedAt) < Date.parse(lastGood.generatedAt)) {
        throw new Error("SUMMARY_OLDER_RESPONSE");
      }
      const delay = summaryRefreshDelay(value, now, summaryRecheckDelay(value));
      // Do not mutate provider values or clocks when clearing browser status.
      const retained = { ...value };
      delete retained.clientRefresh;
      summaryCache.set(key, { value: retained, failures: 0,
        recheckAt: Math.min(now + delay, nextKstMidnight(now)) });
      return retained;
    }).catch(() => {
      const now = Date.now();
      const failures = Math.min((cached?.failures ?? 0) + 1, 4);
      const retained = lastGood
        ? { ...lastGood, clientRefresh: { failedAt: new Date(now).toISOString() } }
        : null;
      summaryCache.set(key, { value: retained, failures,
        recheckAt: Math.min(now + summaryFailureDelay(failures), nextKstMidnight(now)) });
      return retained;
    }).finally(() => {
      // Malformed 200s, timeout/body failures and synchronous loader errors
      // must never poison the shared pending slot and permanently stop retries.
      summaryPending.delete(key);
      trimSummaryCache();
    });
    summaryPending.set(key, pending);
  }
  return pending;
}

type SummaryState = { key: string; value: LiveSummary | null | undefined };
type SummaryListener = (state: SummaryState) => void;
const watchers = new Map<string, { listeners: Set<SummaryListener>; stop: () => void }>();
const MAX_IDLE_SUMMARIES = 8;

function trimSummaryCache() {
  // Keep recent selections for back navigation. Never evict a mounted card's
  // last good data or a snapshot being refreshed.
  if (summaryCache.size <= MAX_IDLE_SUMMARIES) return;
  const idle = [...summaryCache.keys()].filter(key => !watchers.has(key) && !summaryPending.has(key));
  for (const key of idle.slice(0, -MAX_IDLE_SUMMARIES)) summaryCache.delete(key);
}

// All cards on a given date share one timer and one set of resume listeners.
function watchSummary(date: string | null, availabilityMonth: string | undefined, key: string, listener: SummaryListener) {
  const unsubscribe = () => {
    const watcher = watchers.get(key);
    if (!watcher || !watcher.listeners.delete(listener) || watcher.listeners.size) return;
    watcher.stop();
    watchers.delete(key);
    trimSummaryCache();
  };
  const existing = watchers.get(key);
  if (existing) {
    existing.listeners.add(listener);
    listener({key, value: summaryCache.get(key)?.value});
    return unsubscribe;
  }
  const listeners = new Set([listener]);
  const notify = (state: SummaryState) => { for (const receive of listeners) receive(state); };
  let active = true;
  let refreshing = false;
  let retryNotBefore = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = (due = Infinity) => {
    clearTimeout(timer);
    if (!active || document.visibilityState === "hidden") return;
    const now = Date.now();
    timer = setTimeout(refresh, Math.max(1, Math.min(nextKstMidnight(now), due) - now));
  };
  const refresh = () => {
    clearTimeout(timer);
    if (!active || document.visibilityState === "hidden") return;
    // Midnight takes priority over an old retry deadline or pending request.
    const currentKey = summaryKey(date, availabilityMonth);
    if (currentKey !== key) {
      notify({ key: currentKey, value: summaryCache.get(currentKey)?.value });
      return;
    }
    if (refreshing) { schedule(); return; }
    if (retryNotBefore > Date.now()) { schedule(retryNotBefore); return; }
    refreshing = true;
    schedule();
    void loadSummary(date, availabilityMonth, key).then(value => {
      retryNotBefore = 0;
      if (!active) return;
      const latestKey = summaryKey(date, availabilityMonth);
      // A response started before midnight or a date switch must never
      // replace the new selection, even if that older response arrives last.
      if (latestKey !== key) {
        notify({ key: latestKey, value: summaryCache.get(latestKey)?.value });
        return;
      }
      notify({ key, value });
    }).catch(() => {
      // Defensive boundary: even an unexpected cache/policy exception must
      // release this hook's in-flight guard and leave a future retry possible.
      retryNotBefore = Date.now() + SUMMARY_RECHECK_MS.normal;
    }).finally(() => {
      refreshing = false;
      schedule(Math.max(retryNotBefore, summaryCache.get(key)?.recheckAt ?? Date.now() + SUMMARY_RECHECK_MS.empty));
    });
  };
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("online", refresh);
  window.addEventListener("focus", refresh);
  window.addEventListener("pageshow", refresh);
  watchers.set(key, { listeners, stop() {
    active = false;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("online", refresh);
    window.removeEventListener("focus", refresh);
    window.removeEventListener("pageshow", refresh);
  } });
  refresh();
  return unsubscribe;
}

/**
 * Loads the official summary for a service date.
 *
 * `date` is null for "whatever today is in KST", which keeps the first paint
 * free of any date the client had to guess before the server answered.
 */
export function useLiveSummary(date: string | null = null, availabilityMonth?: string): LiveSummary | null | undefined {
  const key = summaryKey(date, availabilityMonth);
  const [state, setState] = useState<SummaryState>(() => ({ key, value: summaryCache.get(key)?.value }));
  // Switching dates must not leave the previous day's numbers on screen for a
  // frame. The state is adjusted during render rather than in an effect, which
  // React handles without a second pass and without cascading renders.
  if (state.key !== key) setState({ key, value: summaryCache.get(key)?.value });
  useEffect(() => watchSummary(date, availabilityMonth, key, next => {
    setState(previous => previous.key === next.key && previous.value === next.value ? previous : next);
  }), [date, availabilityMonth, key]);
  return state.key === key ? state.value : undefined;
}

export function LiveLoadMessage({ loading, lang }: { loading: boolean; lang: Lang }) {
  return <p className="airport-empty-line" role="status" aria-live="polite" aria-busy={loading}>{(loading
    ? { ko: "로딩 중, 잠시 기다려주세요.", en: "Loading, please wait.", zh: "正在加载，请稍候。", ja: "読み込み中です。しばらくお待ちください。" }
    : { ko: "자료를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.", en: "Could not load data. Please refresh shortly.", zh: "未能加载资料，请稍后刷新。", ja: "データを取得できませんでした。しばらくして再読み込みしてください。" })[lang]}</p>;
}


export function airportLocale(lang: Lang): string {
  return lang === "ko" ? "ko-KR" : lang === "zh" ? "zh-CN" : lang === "ja" ? "ja-JP" : "en-GB";
}

/**
 * The header date chip.
 *
 * It shows the KST day the data on screen belongs to, taken from the server's
 * own answer. Nothing is rendered before that answer arrives, because a date
 * invented on the client is exactly the kind of value this product must not
 * put on screen.
 */
export function KstTodayChip({ lang, date = null }: { lang: Lang; date?: string | null }) {
  const summary = useLiveSummary(date);
  if (!summary?.serviceDateKst) return null;
  const parsed = new Date(`${summary.serviceDateKst}T12:00:00+09:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const label = new Intl.DateTimeFormat(airportLocale(lang), {
    timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short",
  }).format(parsed);
  return <span className="kst-chip" title={`${summary.serviceDateKst} (Asia/Seoul)`}>{label} · KST</span>;
}
