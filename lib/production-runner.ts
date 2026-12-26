import {airportRefreshDue} from './airport-refresh-retry';
import { SEOUL_ENABLED, isSeoulOnlySource, SEOUL_DISABLED_RESULT } from "./product-scope";
/**
 * Safe, explicitly selectable Production collection runner.
 *
 * This module reuses each source's existing verified collector — it never
 * duplicates source/provider logic. Sources run sequentially in the given
 * order (never concurrently), which keeps provider calls staggered instead
 * of bursty. One source throwing or returning ERROR/NEEDS_KEY never stops
 * the remaining selected sources from running.
 *
 * Source name -> KORETAIL internal source mapping:
 *   airport_recent              A1     collectAirportFlightsToday (verified D-3..today scan)
 *   airport_enrichment          A2     collectAirportFlightEnrichment
 *   airport_facilities          A2-F   collectAirportFacilities (terminal facility directory)
 *   airport_scheduled           A3     collectScheduledAirportFlights
 *   airport_congestion          A4-T1  collectAirportCongestion
 *   airport_congestion_t2       A4-T2  collectAirportCongestionT2
 *   airport_passenger_forecast  A5     collectAirportPassengerForecast
 *   seoul_realtime               S1    collectSeoulRealtime
 *   seoul_foreign                 S2   collectSeoulForeignPresence
 *   foreign_purpose_mobility      S4   collectForeignPurposeMobility
 *   subway_ridership              S5   collectSeoulSubwayRidership
 *   seoul_sales                   S3   collectEstimatedSales
 *   store_dynamics                B1   collectStoreDynamics
 *   weather                       W1   collectWeatherForecasts
 *   events                        T1   collectTourismEvents
 *   airport_monthly_stats         A6   collectAirportMonthlyStats (15095071 route-country and 15095070 time-band passengers, monthly)
 *
 * Two sources are RECOVERY variants of an existing source rather than new
 * sources: `airport_passenger_forecast_recovery` and `weather_recovery`. They
 * read Production D1 first, make ZERO provider requests when the required
 * coverage is already healthy, and otherwise re-request only what is missing.
 * See lib/collection-recovery.ts for why the repair is a second short window
 * instead of a longer retry loop inside the primary job.
 */
import { collectAirportFacilities } from "./airport-facilities";
import { collectAirportFlightsToday, hasCompleteA1RecentHistoryToday, kstDate } from "./airport-today";
import { airportMidnightSourceBlocked } from './airport-recovery-protection';
import { collectAirportMonthlyStats } from "./airport-monthly-stats";
import {
  collectAirportCongestion,
  collectAirportCongestionT2,
  collectAirportFlightEnrichment,
  collectAirportPassengerForecast,
  collectEstimatedSales,
  collectForeignPurposeMobility,
  collectScheduledAirportFlights,
  collectSeoulForeignPresence,
  collectSeoulRealtime,
  collectSeoulSubwayRidership,
  collectStoreDynamics,
  collectTourismEvents,
  collectWeatherForecasts,
  type CollectorEnv,
} from "./collector";
import {
  describeForecastPlan,
  describeWeatherPlan,
  planForecastRecovery,
  planWeatherRecovery,
  SKIPPED_ALREADY_HEALTHY,
  type CollectionMode,
} from "./collection-recovery";
import { safeSourceFailureDetail } from "./source-adapters";

export interface ProductionSourceOutcome {
  status: string;
  records: number;
  detail?: string;
  trackedToday?: number;
  pagesFetched?: number;
  /** PRIMARY or RECOVERY, so a log line states which window produced it. */
  mode?: CollectionMode;
  /** Requests that actually reached the provider. 0 proves a free skip. */
  providerRequests?: number;
  /** A thrown execution or partial persistence cannot authorize automatic recollection. */
  executionUncertain?: boolean;
  transientFetchFailure?: boolean;
  /** What the run set source_health to. */
  sourceHealth?: string;
  /** True when stored rows were left intact by a failed attempt. */
  lastGoodPreserved?: boolean;
}

export type ProductionRunner = (env: CollectorEnv, now: Date) => Promise<ProductionSourceOutcome>;

/** Explicit status reported when the A1 same-day guard skips a run without any provider calls. */
export const SKIPPED_ALREADY_COMPLETE_TODAY = "SKIPPED_ALREADY_COMPLETE_TODAY";

export { SKIPPED_ALREADY_HEALTHY } from "./collection-recovery";

const DEFAULT_RUNNERS = {
  /*
   * The same-day guard is what makes an extra A1 window free — and it is also
   * what would freeze the day at whatever the first scan saw.
   *
   * A1 now runs early (00:07 KST) so today's departures are on screen near
   * the KST date change (scheduler delays remain possible). But gate assignments firm up during the day: a scan
   * that early can record flights whose gate the airport has not published
   * yet, and the busiest-gate ranking is exactly what the reader came for.
   * With the guard alone, the later window would skip and the day would keep
   * the early, gate-poor picture until tomorrow.
   *
   * So one window a day asks to rescan regardless. It is not a blind repeat:
   * it carries its own request ceiling, it writes changed-only, and every
   * other window still skips at zero cost once the day is recorded.
   */
  airport_recent: async (env: CollectorEnv, now: Date): Promise<ProductionSourceOutcome> => {
    const targetDate = kstDate(now);
    if (env.A1_EXPECTED_TARGET_DATE && env.A1_EXPECTED_TARGET_DATE !== targetDate)
      return { status: 'SKIPPED_RECOVERY_DATE_MISMATCH', records: 0, providerRequests: 0 };
    if (!env.A1_RESCAN_TODAY && await hasCompleteA1RecentHistoryToday(env.DB, targetDate)) {
      return { status: SKIPPED_ALREADY_COMPLETE_TODAY, records: 0, providerRequests: 0 };
    }
    // Native early/daily may have failed with auth/429 while this fallback waited.
    // Recheck at execution time; the shared concurrency group alone cannot stop that retry.
    if (env.A1_REFRESH_RETRY) {
      // Re-read inside production-collector after queueing. Never replay a resolved failure.
      if (!env.DB || !env.A1_SHARED_REQUEST_BUDGET || env.A1_MAX_REQUESTS !== 125
        || env.A1_EXPECTED_TARGET_DATE !== targetDate || !await airportRefreshDue(env.DB,now.toISOString()))
        return { status: 'SKIPPED_RECOVERY_SOURCE_PROTECTED', records: 0, providerRequests: 0 };
    } else if (env.A1_EXPECTED_TARGET_DATE && await airportMidnightSourceBlocked(env.DB))
      return { status: 'SKIPPED_RECOVERY_SOURCE_PROTECTED', records: 0, providerRequests: 0 };
    return collectAirportFlightsToday(env, now);
  },
  airport_enrichment: (env: CollectorEnv) => collectAirportFlightEnrichment(env),
  /**
   * A2 facility directory. Reference data that changes slowly, so the
   * collector itself skips without a provider request when a successful run
   * is recent enough; a daily selection therefore costs nothing on most days.
   */
  airport_facilities: async (env: CollectorEnv, now: Date): Promise<ProductionSourceOutcome> => {
    const result = await collectAirportFacilities(env, now);
    return {
      status: result.status,
      records: result.records,
      detail: result.detail,
      providerRequests: result.providerRequests ?? 0,
      lastGoodPreserved: true,
    };
  },
  airport_scheduled: (env: CollectorEnv) => collectScheduledAirportFlights(env),
  airport_congestion: (env: CollectorEnv) => collectAirportCongestion(env),
  airport_congestion_t2: (env: CollectorEnv) => collectAirportCongestionT2(env),
  airport_passenger_forecast: async (env: CollectorEnv, now: Date): Promise<ProductionSourceOutcome> => {
    const result = await collectAirportPassengerForecast(env, { now });
    return {
      status: result.status,
      records: result.records,
      mode: "PRIMARY",
      providerRequests: result.providerRequests ?? 0,
      sourceHealth: result.sourceHealth,
      lastGoodPreserved: result.lastGoodPreserved,
      detail: result.detail,
    };
  },
  /**
   * A5 repair window. Reads D1 first: a day that is COMPLETE and was collected
   * within this hour is not re-requested, so a recovery after a healthy
   * primary makes no provider request at all.
   */
  airport_passenger_forecast_recovery: async (env: CollectorEnv, now: Date): Promise<ProductionSourceOutcome> => {
    const plan = await planForecastRecovery(env.DB, now);
    const planned = describeForecastPlan(plan);
    if (!plan.missingSelectdates.length) {
      return {
        status: SKIPPED_ALREADY_HEALTHY, records: 0, mode: "RECOVERY", providerRequests: 0,
        lastGoodPreserved: plan.hasUsableLastGood, detail: `mode=RECOVERY; ${planned}`,
      };
    }
    const result = await collectAirportPassengerForecast(env, {
      selectdates: plan.missingSelectdates,
      mode: "RECOVERY",
      hasUsableLastGood: plan.hasUsableLastGood,
      now,
    });
    return {
      status: result.status,
      records: result.records,
      mode: "RECOVERY",
      providerRequests: result.providerRequests ?? 0,
      sourceHealth: result.sourceHealth,
      // The collector re-reads storage after writing, so its answer is the
      // one that reflects reality at the end of the run.
      lastGoodPreserved: result.lastGoodPreserved ?? plan.hasUsableLastGood,
      detail: `${planned}; ${result.detail ?? ""}`.trim(),
    };
  },
  seoul_realtime: (env: CollectorEnv) => collectSeoulRealtime(env),
  seoul_foreign: (env: CollectorEnv, now: Date) => collectSeoulForeignPresence(env, now),
  foreign_purpose_mobility: (env: CollectorEnv, now: Date) => collectForeignPurposeMobility(env, now),
  subway_ridership: (env: CollectorEnv, now: Date) => collectSeoulSubwayRidership(env, now),
  seoul_sales: (env: CollectorEnv, now: Date) => collectEstimatedSales(env, now),
  store_dynamics: (env: CollectorEnv, now: Date) => collectStoreDynamics(env, now),
  weather: (env: CollectorEnv, now: Date) => collectWeatherForecasts(env, now),
  /**
   * W1 repair window. A grid whose areas already hold the expected KMA
   * issuance is not re-requested, so a recovery after a healthy primary makes
   * no provider request at all.
   */
  weather_recovery: async (env: CollectorEnv, now: Date): Promise<ProductionSourceOutcome> => {
    const plan = await planWeatherRecovery(env.DB, now);
    const planned = describeWeatherPlan(plan);
    if (!plan.missingGrids.length) {
      return {
        status: SKIPPED_ALREADY_HEALTHY, records: 0, mode: "RECOVERY", providerRequests: 0,
        lastGoodPreserved: plan.hasUsableLastGood, detail: `mode=RECOVERY; ${planned}`,
      };
    }
    const result = await collectWeatherForecasts(env, now, {
      grids: plan.missingGrids,
      mode: "RECOVERY",
      hasUsableLastGood: plan.hasUsableLastGood,
    });
    return {
      status: result.status,
      records: result.records,
      mode: "RECOVERY",
      providerRequests: result.providerRequests ?? 0,
      sourceHealth: result.sourceHealth,
      lastGoodPreserved: plan.hasUsableLastGood,
      detail: `${planned}; ${result.detail ?? ""}`.trim(),
    };
  },
  events: (env: CollectorEnv, now: Date) => collectTourismEvents(env, now),
  airport_monthly_stats: (env: CollectorEnv, now: Date) => collectAirportMonthlyStats(env, now),
} as const satisfies Record<string, ProductionRunner>;

export type ProductionSourceName = keyof typeof DEFAULT_RUNNERS;

export const PRODUCTION_SOURCE_NAMES = Object.keys(DEFAULT_RUNNERS) as ProductionSourceName[];

export function isProductionSourceName(value: string): value is ProductionSourceName {
  return Object.prototype.hasOwnProperty.call(DEFAULT_RUNNERS, value);
}

export interface ProductionSourceResult extends ProductionSourceOutcome {
  source: string;
  detail?: string;
}

export function hasProductionSourceFailure(results: readonly ProductionSourceResult[]): boolean {
  return results.some((result) => result.status === "ERROR" || result.status === "NEEDS_KEY");
}

// Retain source errors in the ledger. Only daily scans may fall back after a transient primary failure.
// Last-good is a same-KST-day complete scan, never merely a nonempty table.
export async function dailyFlightFallback(results: ProductionSourceResult[], db: CollectorEnv['DB'], now: Date, allowRetained = true) {
  const primary = results.find(r => r.source === 'airport_recent');
  if (!primary) return results;
  const transient = allowRetained && primary.status === 'ERROR' && primary.transientFetchFailure === true && !primary.executionUncertain;
  if (transient && !await hasCompleteA1RecentHistoryToday(db, kstDate(now)).catch(() => false)) return results;
  if (!transient && primary.status !== 'SUCCESS' && primary.status !== SKIPPED_ALREADY_COMPLETE_TODAY) return results;
  return results.map(r => {
    if (r === primary && transient) return {...r, status:'PARTIAL', lastGoodPreserved:true, sourceHealth:'ERROR'};
    if (r.source === 'airport_enrichment' && r.status === 'ERROR' && !r.executionUncertain && !r.records &&
        /^failureClass=NO_DATA causeCode=AIRPORT_A2_NO_DATA\b/.test(r.detail ?? ''))
      return {...r, status:'NO_DATA', lastGoodPreserved:true, sourceHealth:'ERROR'};
    return r;
  });
}

export interface AttentionNotice {
  level: "warning" | "error";
  title: string;
  /** Secret-free: status, health, preserved flag and failure-class counts only. */
  message: string;
}

/**
 * What a run must announce even when its badge is green.
 *
 * PARTIAL and NO_DATA do not fail the job — a provider answering "no rows"
 * (KMA resultCode 03) or one grid of four missing is not a broken collector,
 * and failing the job would only start a fresh-runner retry that cannot change
 * the provider's answer. But a green run is not "all data is fine": each such
 * source is named here with what it did to source_health, so the partial
 * failure stays visible in the Actions UI instead of only in D1.
 */
export function attentionNotices(results: readonly ProductionSourceResult[]): AttentionNotice[] {
  return results.flatMap((result): AttentionNotice[] => {
    const failing = result.status === "ERROR" || result.status === "NEEDS_KEY";
    if (!failing && result.status !== "PARTIAL" && result.status !== "NO_DATA") return [];
    const counts = new Map<string, number>();
    for (const match of (result.detail ?? "").matchAll(/failureClass=([A-Z_]+)/g)) {
      counts.set(match[1], (counts.get(match[1]) ?? 0) + 1);
    }
    const classes = [...counts].map(([name, count]) => `${name}x${count}`).join(" ") || "unclassified";
    return [{
      level: failing ? "error" : "warning",
      title: `${result.source} ${result.status}`,
      message: `${result.source}: ${result.status}; sourceHealth=${result.sourceHealth ?? "unreported"}; `
        + `lastGoodPreserved=${result.lastGoodPreserved ?? (result.detail?.includes("retainedSnapshot=UNVERIFIED") ? "unverified" : "unreported")}; failures ${classes}`,
    }];
  });
}

/**
 * Runs exactly the selected sources, once each, in the given order.
 *
 * `runners` defaults to the real collectors and only needs overriding in
 * tests. An unknown source name reports ERROR without touching any other
 * requested source. A thrown error from one source is caught and reported
 * as ERROR so it can never corrupt or block the remaining sources.
 */
export async function runSelectedProductionSources(
  env: CollectorEnv,
  sourceNames: readonly string[],
  now: Date = new Date(),
  runners: Partial<Record<ProductionSourceName, ProductionRunner>> = DEFAULT_RUNNERS,
): Promise<ProductionSourceResult[]> {
  const results: ProductionSourceResult[] = [];
  for (const source of sourceNames) {
    if (!SEOUL_ENABLED && isSeoulOnlySource(source)) {
      results.push({ source, ...SEOUL_DISABLED_RESULT });
      continue;
    }
    if (!isProductionSourceName(source) || !runners[source]) {
      results.push({ source, status: "ERROR", records: 0, detail: "unknown_source" });
      continue;
    }
    try {
      const outcome = await runners[source](env, now);
      results.push({ source, ...outcome });
    } catch (error) {
      results.push({
        source,
        status: "ERROR",
        records: 0,
        detail: safeSourceFailureDetail(error),
        ...(source === 'airport_recent' ? { executionUncertain: true } : {}),
      });
    }
  }
  return results;
}
