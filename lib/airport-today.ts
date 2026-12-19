import { initialA1ConnectTimeout } from './airport-recovery-protection';
import {a1CardEvidence} from './a1-current-snapshot';
import {retainOperatingFlight} from './airport-flight-dedupe';
import {reserveAirportRequestBudget,settleAirportRequestBudget} from './airport-request-budget';
import { prepareDepartureSchedules } from './departure-schedule';
import { isValidKstDay } from './kst';
import { writeSourceHealth, writeCollectorStatus } from "./collector";
import { buildDataGoKrUrl } from "./data-go-kr.mjs";
import { describeWrites, NO_D1_WRITES, runD1Batches, type D1WriteCounts } from "./d1-write-counts";
import {
  fetchOfficialJson,
  classifySourceFetchFailure,
  isTransientSourceFailure,
  safeSourceFailureDetail,
  normalizeAirportFlight,
  type CanonicalAirportFlight,
} from "./source-adapters";

const SOURCE_ID = "INCHEON_FLIGHT_DETAIL";
const ENDPOINT = "https://apis.data.go.kr/B551177/statusOfAllFltDeOdp/getFltDeparturesDeOdp";

/**
 * A1 returns a dated population when called without its optional time
 * filters. The portal confirms date/time filtering exists, but the exact
 * parameter names are not present in the public metadata we have verified.
 * Until those names are verified, do not guess them: scan bounded 100-row
 * pages and persist the official recent-history window from D-3 through the
 * requested KST service date. All explicitly dated future A1 rows in that same
 * complete response are retained as replaceable schedule snapshots. The old
 * D-3..D+6 comment was not a verified or guaranteed publication horizon;
 * they never enter observed airport_flights history. A3 is only a partial fallback.
 *
 * Offline/default scans support at most 150 pages and 300 request attempts.
 * Production entry points cap each job at 125, and reserve a shared rolling
 * 24-hour ceiling of 500 before any request. Retain another 30 minutes for
 * job duration. A failed complete scan never replaces last-good data.
 */
export const A1_TODAY_PAGE_SIZE = 100;
export const A1_TODAY_MAX_PAGES = 150;
/** Documented ceiling of one primary scan: every page once, plus one retry each. */
export const A1_TODAY_DEFAULT_MAX_REQUESTS = A1_TODAY_MAX_PAGES * 2;

interface AirportTodayEnv {
  DB?: D1Database;
  DATA_GO_KR_SERVICE_KEY?: string;
  /**
   * Hard per-scan budget including retries. Production uses at most 125 and
   * the shared ledger prevents concurrent/manual jobs exceeding 500 within
   * the conservative rolling window. Exhaustion preserves last-good rows.
   */
  A1_MAX_REQUESTS?: number;
  /** Production callers reserve their scan ceiling atomically before any provider request. */
  A1_SHARED_REQUEST_BUDGET?: boolean;
  /** The direct midnight child may move its one page-one retry to a fresh runner. */
  A1_DIRECT_FIRST_PAGE?: 'initial' | 'continuation';
  /** One window a day rescans even when today is already recorded; see production-runner. */
  A1_RESCAN_TODAY?: boolean;
}

interface A1Body {
  items?: unknown[] | { item?: unknown[] | unknown };
  totalCount?: number | string;
}

interface A1Envelope {
  response?: {
    header?: { resultCode?: string; resultMsg?: string };
    body?: A1Body;
  };
}

export interface A1TodayFetchResult {
  targetDate: string;
  windowStartDate: string;
  pagesFetched: number;
  /** Provider requests actually issued, retries included. */
  requestsIssued: number;
  totalCount: number;
  sourceRowsInRange: number;
  sourceRowsForDate: number;
  trackedToday: number;
  records: CanonicalAirportFlight[];
  tomorrowRecords: CanonicalAirportFlight[];
  futureRecords: CanonicalAirportFlight[];
}

export interface A1TodayCollectionResult {
  status: string;
  records: number;
  trackedToday: number;
  pagesFetched: number;
  /** Exact attempts issued by this collector, including failed attempts/retries. */
  providerRequests: number;
  detail?: string;
  /** A persistence failure may have committed some writes; never auto-recollect it. */
  executionUncertain?: boolean;
  /** Internal receipt for a first-page connect timeout only. */
  a1ReservationId?: string;
}

type OfficialFetcher = (url: URL, options?: { timeoutMs?: number; retries?: number; retryDelayMs?: number }) => Promise<unknown>;

export function kstDate(now = new Date()): string {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

function compactDate(isoDate: string): string {
  return isoDate.replaceAll("-", "");
}

function shiftIsoDate(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function pageItems(body: A1Body | undefined): unknown[] {
  const raw = body?.items;
  if (Array.isArray(raw)) return raw;
  const nested = raw?.item;
  if (Array.isArray(nested)) return nested;
  return nested ? [nested] : [];
}

function scheduledDateOf(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = (raw as Record<string, unknown>).scheduleDatetime;
  if (typeof value !== "string" && typeof value !== "number") return null;
  const digits = String(value).replace(/\D/g, "");
  const date = `${digits.slice(0,4)}-${digits.slice(4,6)}-${digits.slice(6,8)}`;
  return digits.length >= 8 && isValidKstDay(date) ? digits.slice(0, 8) : null;
}

function totalCountOf(body: A1Body | undefined): number {
  const value = Number(body?.totalCount);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function assertSuccess(payload: unknown, pageNo: number): A1Body {
  const root = payload as A1Envelope;
  const resultCode = root?.response?.header?.resultCode;
  if (resultCode !== "00") throw new Error(`a1_today_result_${String(resultCode ?? "missing")}_page_${pageNo}`);
  const body = root?.response?.body;
  if (!body || typeof body !== "object") throw new Error(`a1_today_schema_page_${pageNo}`);
  return body;
}

/**
 * Read the complete bounded A1 population in provider-safe pages,
 * then retain D-3 through the requested KST service date. This deliberately scans
 * every declared page so correctness does not depend on undocumented sort
 * order. Calls are sequential to avoid a provider request burst. A page gets
 * at most one retry because the provider has shown intermittent ~10s aborts.
 */
export async function fetchA1DeparturesForDate(
  serviceKey: string,
  targetDate: string,
  fetcher: OfficialFetcher = fetchOfficialJson,
  options: { maxRequests?: number; sleep?: (ms: number) => Promise<void>;
    directFirstPage?: AirportTodayEnv['A1_DIRECT_FIRST_PAGE'] } = {},
): Promise<A1TodayFetchResult> {
  const targetYmd = compactDate(targetDate);
  if (!isValidKstDay(targetDate)) throw new Error("a1_today_invalid_target_date");
  const future = new Map<string, CanonicalAirportFlight>();
  const windowStartDate = shiftIsoDate(targetDate, -3);
  const windowStartYmd = compactDate(windowStartDate);
  const maxRequests = Math.max(1, Math.min(Math.trunc(options.maxRequests ?? A1_TODAY_DEFAULT_MAX_REQUESTS), A1_TODAY_DEFAULT_MAX_REQUESTS));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let requestsIssued = 0;
  let declaredTotal = 0;
  let totalPages = 0;
  let sourceRowsInRange = 0;
  let sourceRowsForDate = 0;
  let rowsFetched = 0;
  const seenSourceRows = new Set<string>();
  const unique = new Map<string, CanonicalAirportFlight>();
  const retrievedAt = new Date().toISOString();

  // One page, at most one retry after a failure, every attempt counted
  // against the request budget BEFORE it is issued. The retry lives here
  // rather than inside the fetcher so the count is exact, not an estimate.
  const fetchPage = async (url: URL, pageNo: number): Promise<unknown> => {
    for (let attempt = 0; ; attempt += 1) {
      if (requestsIssued >= maxRequests) throw new Error(`a1_today_request_budget_${maxRequests}_page_${pageNo}`);
      requestsIssued += 1;
      const initial = pageNo === 1 && attempt === 0 && options.directFirstPage === 'initial';
      try {
        return await fetcher(url, { timeoutMs: 30_000, retries: 0,
          ...(initial ? { diagnoseResponsePhase: true, stopOnInitialConnectTimeout: true } : {}) });
      } catch (error) {
        if (pageNo === 1 && (options.directFirstPage === 'continuation' ||
          (initial && initialA1ConnectTimeout('failureStage=FETCH ' + safeSourceFailureDetail(error))))) throw error;
        if (attempt >= 1 || !isTransientSourceFailure(classifySourceFetchFailure(error))) throw error;
        // Allow a short gateway outage to recover without adding requests.
        await sleep(20_000);
      }
    }
  };

  for (let pageNo = 1; ; pageNo += 1) {
    if (pageNo > A1_TODAY_MAX_PAGES) throw new Error("a1_today_page_bound_exceeded");
    const url = buildDataGoKrUrl(ENDPOINT, serviceKey, {
      type: "json",
      numOfRows: String(A1_TODAY_PAGE_SIZE),
      pageNo: String(pageNo),
    });
    const payload = await fetchPage(url, pageNo);
    const body = assertSuccess(payload, pageNo);
    const items = pageItems(body);

    if (pageNo === 1) {
      declaredTotal = totalCountOf(body);
      if (!declaredTotal) throw new Error("a1_today_missing_total_count");
      totalPages = Math.ceil(declaredTotal / A1_TODAY_PAGE_SIZE);
      if (totalPages > A1_TODAY_MAX_PAGES) {
        throw new Error(`a1_today_population_exceeds_bound_${totalPages}`);
      }
    }

    if (totalCountOf(body) !== declaredTotal) throw new Error(`a1_today_population_changed_page_${pageNo}`);
    if (items.length !== Math.min(A1_TODAY_PAGE_SIZE, declaredTotal - rowsFetched)) {
      throw new Error(`a1_today_incomplete_page_${pageNo}`);
    }
    rowsFetched += items.length;

    for (const item of items) {
      const serviceDate = scheduledDateOf(item);
      if (!serviceDate) throw new Error(`a1_today_missing_schedule_date_page_${pageNo}`);
      // A repeated page can otherwise match totalCount while omitting rows.
      const raw = item as Record<string, unknown>;
      const sourceKey = JSON.stringify([raw.flightId, raw.scheduleDatetime, raw.fid]);
      if (seenSourceRows.has(sourceKey)) throw new Error(`a1_today_duplicate_source_row_page_${pageNo}`);
      seenSourceRows.add(sourceKey);
      if (serviceDate > targetYmd) {
        const record = await normalizeAirportFlight(item, "departure", retrievedAt);
        retainOperatingFlight(future, record);
        continue;
      }
      if (serviceDate < windowStartYmd || serviceDate > targetYmd) continue;
      sourceRowsInRange += 1;
      if (serviceDate === targetYmd) sourceRowsForDate += 1;
      const record = await normalizeAirportFlight(item, "departure", retrievedAt);
      retainOperatingFlight(unique, record);
    }

    if (pageNo >= totalPages) break;
  }

  const records = [...unique.values()];
  return {
    targetDate,
    windowStartDate,
    requestsIssued,
    pagesFetched: totalPages,
    totalCount: declaredTotal,
    sourceRowsInRange,
    sourceRowsForDate,
    trackedToday: records.filter((record) => record.scheduledAt.slice(0, 10) === targetDate).length,
    records,
    futureRecords: [...future.values()],
    tomorrowRecords: [...future.values()].filter(record => record.scheduledAt.slice(0,10) === shiftIsoDate(targetDate, 1)),
  };
}

async function persistTodayFlights(db: D1Database | undefined, records: CanonicalAirportFlight[]): Promise<D1WriteCounts> {
  if (!db || !records.length) return NO_D1_WRITES;
  const statements = records.map((record) => db.prepare(`INSERT INTO airport_flights (
      id, source_id, record_origin, direction, flight_number, airline_code,
      airport_code, terminal, gate, checkin_counter, status, scheduled_at,
      changed_at, event_at, published_at, retrieved_at, freshness,
      schema_version, quality_status, source_hash, physical_flight_id,
      upstream_fid, master_flight_number, codeshare, aircraft_subtype, aircraft_reg_no
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(physical_flight_id) DO UPDATE SET
      airline_code = excluded.airline_code,
      airport_code = excluded.airport_code,
      terminal = excluded.terminal,
      gate = excluded.gate,
      checkin_counter = excluded.checkin_counter,
      status = excluded.status,
      changed_at = excluded.changed_at,
      event_at = excluded.event_at,
      published_at = excluded.published_at,
      retrieved_at = excluded.retrieved_at,
      freshness = excluded.freshness,
      schema_version = excluded.schema_version,
      quality_status = excluded.quality_status,
      source_hash = excluded.source_hash,
      upstream_fid = excluded.upstream_fid,
      master_flight_number = excluded.master_flight_number,
      codeshare = excluded.codeshare,
      aircraft_subtype = excluded.aircraft_subtype,
      aircraft_reg_no = excluded.aircraft_reg_no
    WHERE airport_flights.source_hash <> excluded.source_hash`)
    .bind(
      record.physicalFlightId,
      record.sourceId,
      record.recordOrigin,
      record.direction,
      record.flightNumber,
      record.airlineCode,
      record.airportCode,
      record.terminal,
      record.gate,
      record.checkinCounter,
      record.status,
      record.scheduledAt,
      record.changedAt,
      record.eventAt,
      record.publishedAt,
      record.retrievedAt,
      record.freshness,
      record.schemaVersion,
      record.qualityStatus,
      record.sourceHash,
      record.physicalFlightId,
      record.upstreamFid,
      record.masterFlightNumber,
      record.codeshare,
      record.aircraftSubtype ?? null,
      record.aircraftRegNo ?? null,
    ));

  return runD1Batches(db, statements);
}

async function recordSuccess(
  db: D1Database | undefined,
  fetched: A1TodayFetchResult,
  changedRows: D1WriteCounts,
): Promise<string> {
  const finishedAt = new Date().toISOString();
  const eventAt = fetched.records.reduce<string | null>((latest, record) => {
    if (!latest || record.scheduledAt > latest) return record.scheduledAt;
    return latest;
  }, null);
  const retrievedAt = fetched.records[0]?.retrievedAt ?? finishedAt;
  const futureDates = [...new Set(fetched.futureRecords.map(record => record.scheduledAt.slice(0,10)))].sort();
  const detail = `recent ${fetched.windowStartDate}..${fetched.targetDate}; future scheduled ${fetched.futureRecords.length} dates ${futureDates[0] ?? 'none'}..${futureDates.at(-1) ?? 'none'}; pages ${fetched.pagesFetched}; requests ${fetched.requestsIssued}; population ${fetched.totalCount}; range rows ${fetched.sourceRowsInRange}; today source rows ${fetched.sourceRowsForDate}; today unique physical ${fetched.trackedToday}; range unique physical ${fetched.records.length}; ${describeWrites(changedRows)}`;
  if (!db) return detail;
  // Optional derived evidence must not invalidate a verified collection or
  // change the bounded operational detail published through source_health.
  const cardEvidence = await a1CardEvidence(fetched).catch(() => null);
  const retainedDetail = cardEvidence && detail.length+cardEvidence.length<=500 ? detail+cardEvidence : detail.slice(0,500);

  await db.prepare(`INSERT INTO source_health (
      source_id, status, last_event_at, last_published_at, last_retrieved_at,
      consecutive_failures, schema_version, detail, updated_at
    ) VALUES (?, 'LIVE', ?, NULL, ?, 0, ?, ?, ?)
    ON CONFLICT(source_id) DO UPDATE SET
      status = 'LIVE',
      last_event_at = COALESCE(excluded.last_event_at, source_health.last_event_at),
      last_retrieved_at = excluded.last_retrieved_at,
      consecutive_failures = 0,
      schema_version = excluded.schema_version,
      detail = excluded.detail,
      updated_at = excluded.updated_at`)
    .bind(SOURCE_ID, eventAt, retrievedAt, fetched.records[0]?.schemaVersion ?? "airport-v1", detail.slice(0, 500), finishedAt)
    .run();

  await db.prepare(`INSERT INTO collector_runs (
      run_id, source_id, started_at, finished_at, status,
      records_read, records_written, detail
    ) VALUES (?, ?, ?, ?, 'SUCCESS', ?, ?, ?)`)
    .bind(
      crypto.randomUUID(),
      SOURCE_ID,
      retrievedAt,
      finishedAt,
      fetched.totalCount,
      changedRows.changedRows,
      retainedDetail,
    )
    .run();
  return detail;
}

const RECENT_HISTORY_DETAIL_PREFIX = "recent ";
const RECENT_HISTORY_TARGET_DATE_PATTERN = /^recent \d{4}-\d{2}-\d{2}\.\.(\d{4}-\d{2}-\d{2});/;

interface CollectorRunDetailRow {
  detail?: unknown;
}

/**
 * A1 same-day quota guard. Returns true only when a previously SUCCESSFUL
 * run of this verified bounded recent-history scan (`collectAirportFlightsToday`,
 * via `recordSuccess` below) already covered the given KST target date.
 *
 * `recordSuccess` always writes a `collector_runs.detail` starting with
 * "recent {windowStart}..{targetDate};". The legacy first-page-only path
 * (`collectAirportFlights` in lib/collector.ts) writes a differently shaped
 * "normalized N; changed rows N; storage writes N" detail and therefore
 * never matches this
 * pattern — a shallow legacy success can never satisfy this guard. Reads
 * the most recent successful runs only, so this stays a small bounded query.
 */
/** Shared read protocol implemented by both Worker D1 and the Actions REST adapter. */
export interface A1HistoryReadDatabase {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      run(): Promise<{ results?: unknown[] }>;
    };
  };
}

export async function hasCompleteA1RecentHistoryToday(
  db: A1HistoryReadDatabase | undefined,
  targetDate: string,
): Promise<boolean> {
  if (!db) return false;
  const result = (await db
    .prepare(`SELECT detail FROM collector_runs WHERE source_id = ? AND status = 'SUCCESS' ORDER BY started_at DESC LIMIT 10`)
    .bind(SOURCE_ID)
    .run()) as unknown as { results?: CollectorRunDetailRow[] };
  const rows = result.results ?? [];
  return rows.some((row) => {
    const detail = typeof row.detail === "string" ? row.detail : "";
    if (!detail.startsWith(RECENT_HISTORY_DETAIL_PREFIX)) return false;
    return RECENT_HISTORY_TARGET_DATE_PATTERN.exec(detail)?.[1] === targetDate;
  });
}

/** Publication pending is not a new collection failure or a new observation. */
async function recordA1PublicationPending(db:D1Database|undefined,detail:string) {
 if(!db)return;
 await db.prepare(`INSERT INTO source_health (source_id,status,consecutive_failures,schema_version,detail,updated_at)
  VALUES (?, 'STALE', 0, 'unavailable', ?, ?)
  ON CONFLICT(source_id) DO UPDATE SET status='STALE',detail=excluded.detail,updated_at=excluded.updated_at`)
  .bind(SOURCE_ID,detail.slice(0,500),new Date().toISOString()).run();
}

export async function collectAirportFlightsToday(
  env: AirportTodayEnv,
  now = new Date(),
  fetcher: OfficialFetcher = fetchOfficialJson,
): Promise<A1TodayCollectionResult> {
  if (!env.DATA_GO_KR_SERVICE_KEY) {
    await writeSourceHealth(env.DB, SOURCE_ID, "MISSING", "DATA_GO_KR_SERVICE_KEY is not configured");
    return { status: "NEEDS_KEY", records: 0, trackedToday: 0, pagesFetched: 0, providerRequests: 0 };
  }

  const targetDate = kstDate(now);
  const directFirstPage = env.A1_SHARED_REQUEST_BUDGET ? env.A1_DIRECT_FIRST_PAGE : undefined;
  const ceiling = directFirstPage === 'continuation' ? 124 : 125;
  const maxRequests=env.A1_SHARED_REQUEST_BUDGET?Math.min(ceiling,env.A1_MAX_REQUESTS??125):env.A1_MAX_REQUESTS;
  const reservationId=crypto.randomUUID();let issued=0;
  if(env.A1_SHARED_REQUEST_BUDGET){
    let reserved=false;try{reserved=!!env.DB&&await reserveAirportRequestBudget(env.DB,now.toISOString(),maxRequests!,reservationId);}catch{/* Unknown budget never permits a provider request. */}
    if(!reserved)return {status:'SKIPPED_REQUEST_BUDGET',records:0,trackedToday:0,pagesFetched:0,providerRequests:0,detail:'A1 rolling-24h reservation unavailable; providerRequests=0; last-good rows preserved'};
  }
  let failureStage: 'FETCH' | 'STORE' = 'FETCH';
  try {
    const fetched = await fetchA1DeparturesForDate(env.DATA_GO_KR_SERVICE_KEY, targetDate, (url,options)=>{issued++;return fetcher(url,options);}, { maxRequests, directFirstPage });
    failureStage = 'STORE';
    if (!fetched.trackedToday) {
      // A complete, successful external response can precede today's publication.
      // Keep observed records and their clocks; independently retain valid future
      // schedules without interpreting the absence as zero or a transport failure.
      const schedules = prepareDepartureSchedules(env.DB, targetDate, fetched.futureRecords);
      const written = env.DB ? await runD1Batches(env.DB, schedules) : NO_D1_WRITES;
      const detail = `targetDate=${targetDate}; NOT_YET_PUBLISHED; requests ${fetched.requestsIssued}; future schedule writes ${written.changedRows}; observed last-good rows preserved`;
      await writeCollectorStatus(env.DB, SOURCE_ID, 'NOT_YET_PUBLISHED', detail, fetched.totalCount, written.changedRows);
      await recordA1PublicationPending(env.DB, detail);
      return { status:'NOT_YET_PUBLISHED', records:written.changedRows, trackedToday:0, pagesFetched:fetched.pagesFetched, providerRequests:issued, detail };
    }
    const scheduleStatements = prepareDepartureSchedules(env.DB, targetDate, fetched.futureRecords);
    const changedRows = await persistTodayFlights(env.DB, fetched.records);
    const scheduleWrites = env.DB ? await runD1Batches(env.DB, scheduleStatements) : NO_D1_WRITES;
    changedRows.changedRows += scheduleWrites.changedRows;
    changedRows.storageWrites += scheduleWrites.storageWrites;
    const detail = await recordSuccess(env.DB, fetched, changedRows);
    return {
      status: "SUCCESS",
      records: changedRows.changedRows,
      trackedToday: fetched.trackedToday,
      pagesFetched: fetched.pagesFetched,
      providerRequests: issued,
      detail,
    };
  } catch (error) {
    const detail = `failureStage=${failureStage} ${safeSourceFailureDetail(error)}`;
    console.error("airport_today_collector_failed", { sourceId: SOURCE_ID, error: detail.slice(0, 200) });
    // A failed refresh changes health, never the last-good rows or timestamps.
    await writeCollectorStatus(env.DB, SOURCE_ID, "ERROR", detail);
    await writeSourceHealth(env.DB, SOURCE_ID, "ERROR", detail);
    return { status: "ERROR", records: 0, trackedToday: 0, pagesFetched: 0, providerRequests: issued,
      executionUncertain: failureStage === 'STORE', detail,
      ...(directFirstPage === 'initial' && issued === 1 && initialA1ConnectTimeout(detail)
        ? { a1ReservationId: reservationId } : {}) };
  } finally {
    if(env.A1_SHARED_REQUEST_BUDGET&&env.DB){try{await settleAirportRequestBudget(env.DB,reservationId,issued);}catch{/* Keep the full reservation if the ledger cannot confirm the exact count. */}}
  }
}
