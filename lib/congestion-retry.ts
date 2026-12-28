/**
 * Which A4 sources — if any — earn one fresh runner this cycle.
 *
 * Why this exists
 * ───────────────
 * PR #189 added a fresh-runner retry to `collect-realtime.yml` gated on
 * `needs.collect.result == 'failure'`. A job result is a single bit for the
 * WHOLE job, and that job collects T1, T2 and `seoul_realtime` together. So
 * the gate fired on any failure at all: Seoul failing alone, an auth error, a
 * schema change, a D1 write problem, or T1 failing while T2 was fine — every
 * one of those re-requested BOTH airport datasets. That spends a provider
 * quota on a problem a second runner cannot fix.
 *
 * The evidence the retry was built on is narrower than the gate was. Measured
 * on Production over 14.7 h / 120 runs, every A4 failure was
 * `failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT retryExhausted=true`
 * while `seoul_realtime` succeeded from the SAME runner at the same moment.
 * A fresh runner is a fresh egress address, and that is the only thing it
 * fixes. This function narrows the gate back to exactly that case.
 *
 * It reads THIS cycle's own per-source result lines. A past incident is never
 * evidence about this run: a source with no result line in this log is
 * `RESULT_UNKNOWN` and is not retried, because "we could not tell" must never
 * spend a request.
 */

/** The only two sources a fresh runner may ever re-request from here. */
export const RETRYABLE_A4_SOURCES = ["airport_congestion", "airport_congestion_t2"] as const;
export type RetryableA4Source = (typeof RETRYABLE_A4_SOURCES)[number];

/** Why a source was or was not given a fresh runner. Every source gets one. */
export type RetryVerdict =
  | "RETRY_FRESH_RUNNER"
  | "NOT_AN_A4_SOURCE"
  | "RESULT_UNKNOWN"
  | "ALREADY_HEALTHY"
  | "FAILED_FOR_ANOTHER_REASON";

export interface SourceDecision {
  source: string;
  verdict: RetryVerdict;
  detail: string;
}

export interface RetryDecision {
  /** Sources to pass to collect-attempt.yml, in a stable order. Possibly empty. */
  sources: RetryableA4Source[];
  decisions: SourceDecision[];
}

interface ResultLine {
  source: string;
  status: string;
  detail?: string;
  providerRequests?: number;
}

/**
 * The collector prints one JSON object per line, and more than one kind:
 * `{"operationalMemory":…}` bookkeeping lines carry a `source` too. Only the
 * lines that carry a `status` are collection results.
 */
export function parseCollectorResults(log: string): ResultLine[] {
  const results: ResultLine[] = [];
  for (const line of log.split(/\r?\n/)) {
    const start = line.indexOf("{");
    if (start < 0) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line.slice(start));
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object") continue;
    const record = parsed as Record<string, unknown>;
    if (typeof record.source !== "string" || typeof record.status !== "string") continue;
    results.push({
      source: record.source,
      status: record.status,
      detail: typeof record.detail === "string" ? record.detail : undefined,
      providerRequests: typeof record.providerRequests === "number" ? record.providerRequests : undefined,
    });
  }
  return results;
}

/** Reuse the existing A5 job ladder only for a classified transient failure.
 * PARTIAL is repaired by the D1-targeted :53 window; a healthy day is not
 * repeated here. Throttling/deferred cooldowns never earn a fresh runner.
 */
export function shouldRetryForecast(log: string): boolean {
  const result = parseCollectorResults(log).filter((item) =>
    item.source === "airport_passenger_forecast" || item.source === "airport_passenger_forecast_recovery",
  ).at(-1);
  return classifiedTransientFailure(result);
}

/**
 * The W1 recovery ladder (collect-weather-recovery.yml) used to start a fresh
 * runner after ANY failed attempt. On 2026-10-14 14:25 KST (run 38516560664)
 * that meant two more jobs and twelve more KMA requests after a resultCode 03
 * (NO_DATA) — a provider answer a new egress address cannot change. Only this
 * attempt's own classified transient failure (connect/timeout, HTTP 5xx) earns
 * the next job; NO_DATA, AUTH, QUOTA, SCHEMA, 429 cooldowns and unknown logs
 * do not.
 */
export function shouldRetryWeather(log: string): boolean {
  const result = parseCollectorResults(log).filter((item) =>
    item.source === "weather" || item.source === "weather_recovery",
  ).at(-1);
  return classifiedTransientFailure(result);
}

/** A1 success plus a context failure (e.g. holidays 403) never repeats A1/A2. */
export function airportPopulationChanged(result: {status: string; detail?: string | null}): boolean {
  return result.status === 'ERROR' && /^failureStage=FETCH failureClass=VALIDATION causeCode=A1_TODAY_POPULATION_CHANGED_PAGE_[1-9]\d* attempts=1 elapsedMs=0 retryExhausted=false$/.test(result.detail ?? '');
}

export function shouldRetryAirport(log: string): boolean {
  const result = parseCollectorResults(log).filter((item) => item.source === "airport_recent").at(-1);
  return !!result?.detail?.includes("failureStage=FETCH") && (classifiedTransientFailure(result) ||
    airportPopulationChanged(result));
}

/** Publication is checked on the two existing jobs, spaced apart, within the same KST early window.
 * This is a successful complete scan with no target-day rows, not a transient failure.
 * The unchanged atomic rolling request budget remains authoritative for each check.
 */
export function shouldRecheckAirportPublication(log: string, now = new Date()): boolean {
  const result = parseCollectorResults(log).filter((item) => item.source === 'airport_recent').at(-1);
  if (result?.status !== 'NOT_YET_PUBLISHED') return false;
  const detail = /^targetDate=(\d{4}-\d{2}-\d{2}); NOT_YET_PUBLISHED; requests (\d+); future schedule writes \d+; observed last-good rows preserved$/.exec(result.detail ?? '');
  const local = new Date(now.getTime() + 9 * 3_600_000);
  return !!detail && Number.isFinite(local.getTime()) && local.getUTCHours() < 3
    && detail[1] === local.toISOString().slice(0,10) && Number(detail[2]) >= 1 && Number(detail[2]) <= 125;
}

export function classifiedTransientFailure(result: ResultLine | undefined): boolean {
  if (result?.status !== "ERROR" || !result.detail
    || result.detail.includes("retryDeferred=true") || result.detail.includes("row:")) return false;
  const failures = [...result.detail.matchAll(/failureClass=([A-Za-z0-9_]+)(.*?)(?=failureClass=|$)/g)];
  return failures.length > 0 && failures.every(([, kind, context]) =>
    kind === "NETWORK" || kind === "TIMEOUT" || (kind === "HTTP" && /httpStatus=5\d\d\b/.test(context)),
  );
}

/**
 * Is this failure the one a different egress address actually fixes?
 *
 * T1 nests its failure inside a longer sentence ("… ; failed P01:
 * failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT …") while T2 reports
 * the bare detail, so both are scanned for every occurrence. EVERY classified
 * failure in the line must be the connect timeout: a detail carrying one
 * connect timeout and one auth error is a source with more than one problem,
 * and re-requesting it would not fix the other.
 */
export function isFreshRunnerFailure(detail: string | undefined): boolean {
  if (!detail || detail.includes("retryDeferred=true")) return false;
  const classes = [...detail.matchAll(/failureClass=([A-Za-z0-9_]+)/g)].map((match) => match[1]);
  const causes = [...detail.matchAll(/causeCode=([A-Za-z0-9_]+)/g)].map((match) => match[1]);
  if (classes.length === 0 || causes.length === 0) return false;
  return classes.length === causes.length && classes.every((value) => value === "NETWORK")
    && causes.every((value) => value === "UND_ERR_CONNECT_TIMEOUT");
}

/**
 * Decides from one cycle's collector output.
 *
 * Later lines win, so a source that failed and was then collected
 * successfully within the same log is already recovered and is not retried.
 * An old healthy value still sitting in D1 is NOT recovery and is never
 * consulted here — only this cycle's own outcome is.
 */
export function decideCongestionRetry(log: string): RetryDecision {
  const results = parseCollectorResults(log);
  const latest = new Map<string, ResultLine>();
  for (const result of results) latest.set(result.source, result);

  const decisions: SourceDecision[] = [];
  const sources: RetryableA4Source[] = [];

  for (const [source, result] of latest) {
    if (!(RETRYABLE_A4_SOURCES as readonly string[]).includes(source)) {
      decisions.push({ source, verdict: "NOT_AN_A4_SOURCE", detail: `status ${result.status}; a fresh runner is only ever spent on the congestion pair` });
    }
  }

  for (const source of RETRYABLE_A4_SOURCES) {
    const result = latest.get(source);
    if (!result) {
      decisions.push({ source, verdict: "RESULT_UNKNOWN", detail: "no result line for this source in this cycle; a request is never spent on a guess" });
      continue;
    }
    // SUCCESS, PARTIAL and every SKIPPED_* are outcomes a second runner
    // cannot improve. PARTIAL kept some rows; re-requesting risks spending a
    // request to change nothing.
    if (result.status !== "ERROR") {
      decisions.push({ source, verdict: "ALREADY_HEALTHY", detail: `status ${result.status}` });
      continue;
    }
    if (!isFreshRunnerFailure(result.detail)) {
      decisions.push({ source, verdict: "FAILED_FOR_ANOTHER_REASON", detail: result.detail ?? "ERROR with no classified detail" });
      continue;
    }
    decisions.push({ source, verdict: "RETRY_FRESH_RUNNER", detail: result.detail ?? "" });
    sources.push(source);
  }

  return { sources, decisions };
}

/**
 * The weekly Seoul quarter checks (collect-sales.yml) that may earn a fresh
 * runner. On 2026-10-11 (run 38099853388) estimated sales and Store Dynamics
 * both died on their FIRST request with a ~10 s TCP connect timeout from one
 * runner, while another runner reached openapi.seoul.go.kr about 30 s later —
 * the per-runner egress failure a new runner fixes and a retry inside the same
 * job does not.
 *
 * Only that signature qualifies: status ERROR, every failure a NETWORK connect
 * timeout, and exactly one provider request made by THIS source. Auth errors,
 * HTTP 403/429, quota and every Seoul result code (reported as VALIDATION or
 * HTTP), a timeout after the connection opened, and a connect timeout after
 * this source had already been answered are not it, and earn nothing. The gate
 * is per source: one source succeeding on the runner does not stop the other's
 * first-request connect timeout from earning its bounded retry.
 */
export const RETRYABLE_WEEKLY_SEOUL_SOURCES = ["seoul_sales", "store_dynamics"] as const;
export type RetryableWeeklySeoulSource = (typeof RETRYABLE_WEEKLY_SEOUL_SOURCES)[number];

export function decideWeeklySeoulRetry(log: string): { sources: RetryableWeeklySeoulSource[]; decisions: SourceDecision[] } {
  const latest = new Map<string, ResultLine>();
  for (const result of parseCollectorResults(log)) latest.set(result.source, result);
  const sources: RetryableWeeklySeoulSource[] = [];
  const decisions: SourceDecision[] = [];
  for (const source of RETRYABLE_WEEKLY_SEOUL_SOURCES) {
    const result = latest.get(source);
    if (!result) {
      decisions.push({ source, verdict: "RESULT_UNKNOWN", detail: "no result line for this source in this attempt; a request is never spent on a guess" });
    } else if (result.status === "SUCCESS" || result.status === "PARTIAL" || result.status.startsWith("SKIPPED_")) {
      decisions.push({ source, verdict: "ALREADY_HEALTHY", detail: `status ${result.status}` });
    } else if (result.status === "ERROR" && isFreshRunnerFailure(result.detail) && result.providerRequests === 1) {
      sources.push(source);
      decisions.push({ source, verdict: "RETRY_FRESH_RUNNER", detail: result.detail ?? "" });
    } else {
      // NEEDS_KEY lands here too: a missing key is a failure, never "healthy".
      decisions.push({ source, verdict: "FAILED_FOR_ANOTHER_REASON", detail: `status ${result.status}; ${result.detail ?? "no detail"}; providerRequests ${result.providerRequests ?? "unknown"}` });
    }
  }
  return { sources, decisions };
}

/** Per grid. Primary still spends at most three requests across both runners. */
export function weatherAttemptLimit(source: string, attempt: number): 1 | 2 | 3 {
  if (source === 'weather') return attempt === 1 ? 2 : 1;
  return attempt < 3 ? 2 : 3;
}

/**
 * A nonempty output delegates the remaining work to a required job.
 * Read typed results before printing, never infer success from a log or old data.
 */
export const DAILY_RECOVERY_SOURCES = [
  'airport_enrichment', 'airport_facilities', 'airport_scheduled', 'subway_ridership', 'airport_monthly_stats',
] as const;
type DailyResult = ResultLine & {
  records: number; executionUncertain?: boolean; transientFetchFailure?: boolean;
};

// Keep mixed failures on one credential fail-closed, without cancelling
// independent work on the other provider. The caller still fails unhandled errors.
export function dailyAirportRecovery(rows: readonly DailyResult[], attempt: number) {
  if (attempt !== 1 || new Set(rows.map(r => r.source)).size !== rows.length) return '';
  const allow: readonly string[] = DAILY_RECOVERY_SOURCES;
  if (rows.some(r => r.source !== 'airport_recent' && !allow.includes(r.source))) return '';
  const airport = rows.filter(r => r.source !== 'subway_ridership');
  const subway = rows.filter(r => r.source === 'subway_ridership');
  const restart = airport.some(r => r.source === 'airport_recent' && r.records === 0 && !r.executionUncertain)
    && collectionHandoff('daily', airport, attempt);
  const retry = new Set([...dailyProviderRetry(airport), ...dailyProviderRetry(subway)]);
  return [...(restart ? ['airport_recent'] : []), ...allow.filter(name => retry.has(name))].join(',');
}

function dailyProviderRetry(rows: readonly DailyResult[]): string[] {
  const retry: string[] = [];
  for (const row of rows) {
    if (row.status === 'NEEDS_KEY' || row.executionUncertain) return [];
    if (row.status !== 'ERROR') continue;
    if (row.records !== 0) return [];
    // A1 already has an independent recovery after 20 minutes. A second
    // immediate scan would compete with its rolling budget and midnight reserve.
    if (row.source === 'airport_recent') {
      if (row.transientFetchFailure) continue;
      return [];
    }
    // Only restart Seoul on its first station request, before any batch progress.
    if (row.source === 'subway_ridership' && row.providerRequests !== 1) return [];
    if (row.source === 'airport_monthly_stats') {
      const parts=row.detail?.split(' || ')??[];
      if(parts.length!==2||!['ROUTE_COUNTRY_PASSENGERS','TIME_BAND_PASSENGERS'].every(name=>
        parts.some(part=>part.startsWith(name+': ERROR;')&&/; stored 0; unchanged 0;/.test(part)&&
          /; failed [0-9]{4}-[0-9]{2} NETWORK issue=UND_ERR_(CONNECT_TIMEOUT|SOCKET) retryExhausted$/.test(part))))return [];
    } else {
      const match = /^failureClass=NETWORK causeCode=UND_ERR_(?:CONNECT_TIMEOUT|SOCKET) attempts=([1-9]\d*) elapsedMs=\d+ retryExhausted=true(?:; provider requests (\d+))?$/.exec(row.detail ?? '');
      if (!match) return [];
      // Only a failed first facility page can consume every request so far.
      if (row.source === 'airport_facilities') {
        if (row.providerRequests !== Number(match[1]) || match[2] !== match[1]) return [];
      } else if (match[2] !== undefined) return [];
    }
    retry.push(row.source);
  }
  return retry;
}

export function collectionHandoff(mode: string | undefined, results: readonly ResultLine[], attempt: number): string {
  if (mode === 'forecast') {
    const [row] = results;
    if (results.length !== 1 || (attempt !== 1 && attempt !== 2) ||
      !['airport_passenger_forecast', 'airport_passenger_forecast_recovery'].includes(row.source) ||
      !(row.providerRequests && row.providerRequests > 0) || !classifiedTransientFailure(row) ||
      !row.detail?.includes('; normalized rows 0; changed rows 0; storage writes 0;') ||
      row.detail.includes('d1ReadFailed=true')) return '';
    // A recovery may only have requested one day. Every requested day must
    // have failed transiently, including when an unclassified failure is mixed in.
    const dates = /; selectdates (0,1|0|1);/.exec(row.detail)?.[1].split(',');
    const failures = row.detail.split('; failed ')[1]?.split(' | ');
    return dates && failures?.length === dates.length && failures.every((failure, i) =>
      failure.startsWith(`selectdate=${dates[i]}: failureClass=`)) ? 'true' : '';
  }
  if (mode === 'weather' && results.length === 1 && (results[0].providerRequests ?? 0) > 0 &&
    results[0].detail?.includes('grids ok 0/') && classifiedTransientFailure(results[0])) {
    const source = results[0].source;
    return (source === 'weather' && attempt === 1) ||
      (source === 'weather_recovery' && (attempt === 1 || attempt === 2)) ? 'true' : '';
  }
  if (attempt !== 1) return '';
  if (mode === 'daily') {
    const failures = results.filter(r => r.status === 'ERROR' || r.status === 'NEEDS_KEY');
    return failures.length === 1 && failures[0].source === 'airport_recent' &&
      airportPopulationChanged(failures[0]) ? 'true' : '';
  }
  if (mode !== 'realtime' || results.length !== RETRYABLE_A4_SOURCES.length) return '';
  const retry = [];
  for (const source of RETRYABLE_A4_SOURCES) {
    const row = results.find(r => r.source === source);
    if (row?.status === 'SUCCESS' || row?.status === 'PARTIAL') continue;
    if (row?.status !== 'ERROR' || row.providerRequests !== 1 || !isFreshRunnerFailure(row.detail)) return '';
    retry.push(source);
  }
  return retry.join(',');
}
