import { appendFileSync } from "node:fs";
import { dailyAirportRecovery, collectionHandoff, weatherAttemptLimit } from "../lib/congestion-retry";
import { kstDate } from "../lib/airport-today";
import { safeSourceFailureDetail } from "../lib/source-adapters";
import { collectAirportComposition } from "../lib/airport-composition-history";
import { runPopulationPredictions } from "../lib/population-predictions";
import { refreshCommercialMonths } from '../lib/commercial-monthly-store';
/**
 * Selectable Production collector runner.
 *
 * Recurring/scheduled collection stays gated behind ENABLE_PRODUCTION_COLLECTOR
 * and separate owner approval. This script is deliberately source-agnostic:
 * RPK_PRODUCTION_SOURCES names which sources run, each one reusing its
 * existing verified collector (lib/collector.ts, lib/airport-today.ts) via
 * lib/production-runner.ts. Sources run sequentially and one source's
 * failure never blocks another's run.
 *
 * A1 (`airport_recent`) additionally enforces a same-day quota guard: if a
 * COMPLETE verified recent-history A1 run (collectAirportFlightsToday, the
 * D-3..today bounded scan) already succeeded for the current KST service
 * date, this makes ZERO provider calls and reports
 * SKIPPED_ALREADY_COMPLETE_TODAY. A legacy first-page-only success never
 * satisfies this guard. See lib/airport-today.ts:hasCompleteA1RecentHistoryToday.
 */
import { latestKmaIssuance, pruneOperationalHistory } from "../lib/collector";
import { fetchOnce } from "./d1-maintenance";
import { airportFetch } from "./airport-transport";
import { CloudflareD1RestDatabase } from "../lib/d1-rest";
import {
  attentionNotices,
  hasProductionSourceFailure,
  dailyFlightFallback,
  PRODUCTION_SOURCE_NAMES,
  runSelectedProductionSources,
  type ProductionSourceName,
} from "../lib/production-runner";
import { productionA4Overflow, resolveProductionDatabaseConfig } from "./production-database";
import { createForeignPurposeMobilitySource } from "./foreign-purpose-mobility-source";
import { recordExistingCompletion } from '../lib/operational-bookkeeping';

if (process.env.ENABLE_PRODUCTION_COLLECTOR !== "true") {
  throw new Error("production_collector_not_enabled");
}

/**
 * One GitHub Actions annotation. Messages are built only from secret-free
 * status fields; the workflow-command escaping keeps them on one line.
 */
function annotate(level: "warning" | "error", title: string, message: string): void {
  const data = (value: string) => value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const property = (value: string) => data(value).replace(/:/g, "%3A").replace(/,/g, "%2C");
  console.log(`::${level} title=${property(title)}::${data(message)}`);
}

// The account/database are always the pinned wrangler config values, never a
// CLOUDFLARE_ACCOUNT_ID secret. See scripts/production-database.ts.
const config = resolveProductionDatabaseConfig("production");
const { accountId, databaseId, apiToken } = config;

const requested = (process.env.RPK_PRODUCTION_SOURCES ?? "airport_recent")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

const unknown = requested.filter((name) => !PRODUCTION_SOURCE_NAMES.includes(name as ProductionSourceName));
if (unknown.length) throw new Error(`unknown_sources_${unknown.join("_")}`);
if (!requested.length) throw new Error("no_sources_selected");

// An ambiguous W1 commit must not be replayed by the transport.
const database = new CloudflareD1RestDatabase(accountId, databaseId, apiToken,
  requested.some(source => source === "weather" || source === "weather_recovery") ? fetchOnce : fetch);
const overflow = requested.some(source => source === 'airport_congestion' || source === 'airport_congestion_t2')
  ? productionA4Overflow(config) : undefined;
const attempt = Math.max(1, Number(process.env.RPK_OPERATIONAL_ATTEMPT) || 1);
const mode = process.env.RPK_HANDOFF;
const env = {
  AIRPORT_FETCH: airportFetch(),
  KMA_ATTEMPT_LIMIT: mode === "weather" ? weatherAttemptLimit(requested[0], attempt) : undefined,
  A1_SHARED_REQUEST_BUDGET: true,
  DB: database as unknown as D1Database,
  A4_OVERFLOW_DB: overflow as unknown as D1Database | undefined,
  // Individual collectors report NEEDS_KEY for their own source when a key
  // is absent; a source that does not need a given key must still run.
  DATA_GO_KR_SERVICE_KEY: process.env.DATA_GO_KR_SERVICE_KEY?.trim() || undefined,
  SEOUL_OPEN_DATA_KEY: process.env.SEOUL_OPEN_DATA_KEY?.trim() || undefined,
  FOREIGN_PURPOSE_SOURCE: createForeignPurposeMobilitySource(),
  retainChangeHistory: process.env.RPK_RETAIN_FLIGHT_CHANGE_HISTORY === "true",
  // Each scan reserves up to 125 within the shared rolling 500-request ceiling.
  A1_MAX_REQUESTS: Number.isSafeInteger(Number(process.env.RPK_A1_MAX_REQUESTS)) && Number(process.env.RPK_A1_MAX_REQUESTS) > 0
    ? Number(process.env.RPK_A1_MAX_REQUESTS)
    : undefined,
  // The one window a day that refreshes today's scan rather than skipping it,
  // so gate assignments published after the early run still reach the screen.
  A1_REFRESH_RETRY: process.env.RPK_A1_REFRESH_RETRY === "true",
  A1_RESCAN_TODAY: process.env.RPK_A1_RESCAN_TODAY === "true",
  A1_EXPECTED_TARGET_DATE: process.env.RPK_A1_EXPECTED_TARGET_DATE || undefined,
  // Only the serialized primary realtime cycle opts in to connection handoff.
  A4_STOP_ON_INITIAL_CONNECT_TIMEOUT: process.env.RPK_A4_STOP_ON_INITIAL_CONNECT_TIMEOUT === "true",
  // Set only by the A4 fresh-runner retry, which must never consume the quota
  // the next normal 15-minute cycle needs. Unset here means the normal ladder.
  A4_MAX_ATTEMPTS_PER_REQUEST:
    Number.isSafeInteger(Number(process.env.RPK_A4_MAX_ATTEMPTS_PER_REQUEST)) && Number(process.env.RPK_A4_MAX_ATTEMPTS_PER_REQUEST) > 0
      ? Number(process.env.RPK_A4_MAX_ATTEMPTS_PER_REQUEST)
      : undefined,
};

const results = [];
const collectionNow = new Date();
const { baseDate, baseTime } = latestKmaIssuance(collectionNow);
const issuance = baseDate + baseTime;
if (mode === "weather" && attempt > 1 && issuance !== process.env.RPK_EXPECTED_ISSUANCE) {
  throw new Error("weather_retry_issuance_changed");
}
if (mode === "forecast" && attempt > 1 && kstDate(collectionNow) !== process.env.RPK_EXPECTED_FORECAST_DATE) {
  throw new Error("forecast_retry_date_changed");
}
if(mode==='daily' && attempt>1 && kstDate(collectionNow)!==env.A1_EXPECTED_TARGET_DATE){
  throw new Error('daily_retry_date_changed');
}
const usage = () => {
  const primary = database.usageSnapshot(), shard = overflow?.usageSnapshot();
  return {
    rowsRead: primary.rowsRead + (shard?.rowsRead ?? 0),
    rowsWritten: primary.rowsWritten + (shard?.rowsWritten ?? 0),
    unmeasuredStatements: primary.unmeasuredStatements + (shard?.unmeasuredStatements ?? 0),
  };
};
for (const source of requested) {
  const startedAt = new Date().toISOString(), before = usage();
  const [result] = await runSelectedProductionSources(env, [source], collectionNow);
  results.push(result);
  const completedAt = new Date().toISOString(), after = usage();
  // Bookkeeping is outside the collector result. Failure never causes an extra provider retry.
  try {
    const runId = `${process.env.GITHUB_RUN_ID ?? crypto.randomUUID()}-${process.env.GITHUB_RUN_ATTEMPT ?? '1'}-${attempt}:${source}`;
    const measured = after.unmeasuredStatements === before.unmeasuredStatements;
    const memory = await recordExistingCompletion(env.DB, result, {runId, startedAt, completedAt, attempt,
      rowsRead: measured ? after.rowsRead-before.rowsRead : null,
      rowsWritten: measured ? after.rowsWritten-before.rowsWritten : null}, {a4Overflow:env.A4_OVERFLOW_DB});
    console.log(JSON.stringify({operationalMemory: memory.state, source, sourceCount: memory.sourceCount}));
  } catch {
    console.error(JSON.stringify({operationalMemory:'UNKNOWN',source,reason:'bookkeeping failed; collector result preserved; human review required'}));
  }
}
for (const result of results) {
  // One structured, secret-free line per source. `providerRequests: 0` beside
  // SKIPPED_ALREADY_HEALTHY is the proof that a recovery window cost nothing;
  // `lastGoodPreserved` is the proof that a failed attempt destroyed nothing.
  console.log(JSON.stringify({
    source: result.source,
    mode: result.mode ?? "PRIMARY",
    status: result.status,
    changedRows: result.records,
    ...(result.providerRequests === undefined ? {} : { providerRequests: result.providerRequests }),
    ...(result.sourceHealth === undefined ? {} : { sourceHealth: result.sourceHealth }),
    ...(result.lastGoodPreserved === undefined ? {} : { lastGoodPreserved: result.lastGoodPreserved }),
    ...(result.trackedToday === undefined ? {} : { trackedToday: result.trackedToday }),
    ...(result.pagesFetched === undefined ? {} : { pagesFetched: result.pagesFetched }),
    ...(result.detail ? { detail: result.detail } : {}),
  }));
}

// Only delegate classified failures to a required successor. Keep the failed
// attempt in D1 and the structured logs. Context and maintenance errors still fail.
const output = process.env.GITHUB_OUTPUT;
const earlyPair = !mode && requested.length === 2 && requested.join(',') === 'airport_recent,airport_enrichment';
const outcomes = mode === 'daily' || earlyPair
  ? await dailyFlightFallback(results, env.DB, collectionNow, mode === 'daily') : results;
const retrySources = mode === 'daily' ? dailyAirportRecovery(outcomes, attempt) : '';
const handoff = output && (mode === 'daily' ? (retrySources ? 'true' : '') : collectionHandoff(mode, outcomes, attempt));
const delegatedSources = new Set((mode === 'realtime' ? handoff || '' : retrySources).split(',').filter(Boolean));
const departures = outcomes.find(r => r.source === 'airport_recent');
if (departures && process.env.GITHUB_STEP_SUMMARY) {
  const retained = departures.lastGoodPreserved ? ' · 당일 정상본 보존, 갱신 지연' : '';
  const supplement = outcomes.find(r => r.source === 'airport_enrichment');
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `### 출발편 · ${kstDate(collectionNow)} KST\n주 수집 ${departures.status}${retained} · 요청 ${departures.providerRequests ?? '미확인'}회\n\n` +
    (supplement ? `보완 수집 ${supplement.status}\n\n` : '') + (handoff ? '별도 실행 환경에서 재확인 예정\n' : ''));
}
if (handoff && output) {
  const target = mode === "weather" ? issuance : kstDate(collectionNow);
  if (mode === 'daily') {
    // Never fill a missing list with a full departure scan.
    appendFileSync(output, `recovery_sources=${retrySources}\n`);
    // If a same-day A1 fallback was not verified, keep that failure visible.
    // A delegated retry of a different source must not clear the primary alarm.
    if (hasProductionSourceFailure(outcomes.filter(r => !delegatedSources.has(r.source)))) process.exitCode = 1;
  }
  appendFileSync(output, `handoff=${handoff}\ntarget=${target}\n`);
} else if (hasProductionSourceFailure(outcomes)) {
  process.exitCode = 1;
}
for (const notice of attentionNotices(outcomes)) {
  const delegated = handoff && (delegatedSources.size ? delegatedSources.has(notice.title.split(' ')[0]) : notice.level === 'error');
  annotate(delegated ? "warning" : notice.level, notice.title,
    delegated ? `${notice.message} — retry pending on a fresh runner` : notice.message);
}
// A retry must actually repair the failure. A skipped reservation, partial
// response or empty provider result is not a successful repair.
if (!handoff && attempt > 1 && mode && outcomes.some(r =>
  !(mode === 'daily' && r.source === 'airport_recent' && r.status === 'PARTIAL' && r.lastGoodPreserved && r.transientFetchFailure) &&
  r.status !== "SUCCESS" && !(r.status === "SKIPPED_ALREADY_HEALTHY" &&
    (r.source === "weather_recovery" || r.source === "airport_passenger_forecast_recovery"))
)) {
  annotate("error", "Collection retry", "The requested recovery did not complete.");
  process.exitCode = 1;
}

// Bounded maintenance, decoupled from which sources ran this invocation.
// This only prunes the optional flight change-history log (empty unless
// RPK_RETAIN_FLIGHT_CHANGE_HISTORY=true) and old collector_runs metadata —
// it never touches airport_flights, so accumulated A1 history is preserved.
const now = new Date();
if ((now.getUTCHours() + 9) % 24 === 3) {
  const prunedRows = await pruneOperationalHistory(database as unknown as D1Database, now);
  console.log(JSON.stringify({ maintenance: "retention", prunedRows }));
  if (requested.includes('airport_congestion') && env.A4_OVERFLOW_DB) {
    try {
      const {pruneA4Overflow} = await import('../lib/a4-overflow-retention');
      const removed=await pruneA4Overflow(env.DB,env.A4_OVERFLOW_DB,now);
      console.log(JSON.stringify({maintenance:'airport_congestion_history',removed}));
    } catch {
      annotate('warning','Airport congestion history','The bounded retention operation could not be verified.');
    }
  }
}

// Additional user-authorized context stays in the existing runner; no duplicate scheduler.
if (!env.A1_REFRESH_RETRY && requested.includes("airport_recent") && !(mode === "daily" && attempt > 1)) {
  try { console.log(JSON.stringify({context:'commercial_months',...await refreshCommercialMonths(env.DB)})); }
  catch { console.error(JSON.stringify({context:'commercial_months',status:'ERROR',lastGoodPreserved:true})); process.exitCode=1; }
}
// A successful repair must also update the close comparison from stored rows.
// Never repeat commercial refresh or rebuild after a refused reservation.
if (requested.includes("airport_recent") && (
  (!env.A1_REFRESH_RETRY && !(mode === "daily" && attempt > 1)) || departures?.status === 'SUCCESS'
)) {
  try { console.log(JSON.stringify({context:'airport_composition',...await collectAirportComposition(env.DB)})); }
  catch (error) {
    console.error(JSON.stringify({context:'airport_composition',status:"ERROR",lastGoodPreserved:true,detail:safeSourceFailureDetail(error)}));
    process.exitCode=1;
  }
}
if (requested.includes("seoul_realtime")) {
  try { console.log(JSON.stringify({context:"population_predictions",...await runPopulationPredictions(env.DB)})); }
  catch { console.error(JSON.stringify({context:"population_predictions",status:"ERROR",lastGoodPreserved:true})); process.exitCode=1; }
}

// Post-collection bookkeeping must never start another collection or mask a failure.
if (mode === 'daily' && attempt === 1 && process.env.GITHUB_EVENT_NAME === 'schedule' &&
    results.length === requested.length && results.every(r => r.status === 'SUCCESS') && !process.exitCode) {
  try {
    const {recheckAfterCollection} = await import('./recheck-daily');
    const {accountUsage} = await import('./d1-maintenance');
    const postCollectionRecheck = await recheckAfterCollection(env.DB, process.env, collectionNow.getTime(),
      usage(), () => accountUsage(collectionNow.toISOString().slice(0,10), config));
    console.log(JSON.stringify({postCollectionRecheck}));
  } catch {
    console.warn(JSON.stringify({postCollectionRecheck:{state:'UNVERIFIED'}}));
  }
}
