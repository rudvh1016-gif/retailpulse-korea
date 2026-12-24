import { readAircraftFields, presentAircraftFields, type AircraftFields } from './aircraft-fields';
import type { CanonicalRecord, QualityStatus, SourceStatus } from "./contracts";
import { sha256 } from "./hash";
import { isValidKstDay } from "./kst";
import {
  parseKmaAmount,
  parseKmaInteger,
  parseKmaTenths,
  parsePrecipitationTypeCode,
  parseSkyCode,
} from "./kma-categories";

/** A provider signal is always one of the fixed tokens below, never provider text. */
/** A refused field as `name:shape`, never its value (see describeFieldShape). */
const SCHEMA_FIELD = /^[A-Za-z]{1,32}:(?:missing|empty|digits|text\d{1,3}|number|boolean|object)$/;
const PROVIDER_SIGNAL = /^(?:RESULT_\d{1,4}|FORBIDDEN|UNAUTHORIZED|API_NOT_FOUND|QUOTA_EXCEEDED|HTML_PAGE|EMPTY_BODY|UNRECOGNIZED_BODY)$/;

export class SourceFetchError extends Error {
  public readonly attempts: number;
  public readonly elapsedMs: number;
  public readonly retryExhausted: boolean;
  public readonly retryDeferred: boolean;
  /** What the provider's error body said, as one token from `classifyProviderBody`. */
  public readonly providerSignal?: string;
  /** Which field a SCHEMA refusal was about, and its shape (never the value). */
  public readonly schemaField?: string;
  /** Last failed attempt only; BEFORE_HEADERS does not prove a connection failure. */
  public readonly responsePhase?: "BEFORE_HEADERS" | "BODY";
  public readonly timeoutMs?: number;

  constructor(
    public readonly code: "TIMEOUT" | "HTTP" | "MALFORMED_JSON" | "SCHEMA" | "NETWORK",
    public readonly status?: number,
    /** Connection-layer cause (ENOTFOUND, ECONNRESET, ...) when the platform reports one. */
    public readonly causeCode?: string,
    context: { attempts?: number; elapsedMs?: number; retryExhausted?: boolean; retryDeferred?: boolean; providerSignal?: string; schemaField?: string; responsePhase?: "BEFORE_HEADERS" | "BODY"; timeoutMs?: number } = {},
  ) {
    super(causeCode ? `${code}_${causeCode}` : code);
    this.name = "SourceFetchError";
    if (context.responsePhase === "BEFORE_HEADERS" || context.responsePhase === "BODY") this.responsePhase = context.responsePhase;
    if (Number.isFinite(context.timeoutMs)) this.timeoutMs = Math.max(1, Math.min(Math.trunc(context.timeoutMs!), 60_000));
    this.attempts = Math.max(1, Math.trunc(context.attempts ?? 1));
    this.elapsedMs = Math.max(0, Math.trunc(context.elapsedMs ?? 0));
    this.retryExhausted = context.retryExhausted === true;
    this.retryDeferred = context.retryDeferred === true;
    if (context.providerSignal && PROVIDER_SIGNAL.test(context.providerSignal)) this.providerSignal = context.providerSignal;
    if (context.schemaField && SCHEMA_FIELD.test(context.schemaField)) this.schemaField = context.schemaField;
  }
}

/**
 * Reduces a provider error body to one fixed token, so a failure can say WHY
 * the provider refused without ever echoing what it sent.
 *
 * A data.go.kr refusal can arrive as an HTTP 401/403 from the shared gateway,
 * as the legacy `OpenAPI_ServiceResponse` XML (`returnReasonCode` 30 = key not
 * registered for this service, 31 = expired, 20 = access denied, 22 = daily
 * quota), or as the provider's own `resultCode`. Telling those apart is what
 * separates "the owner must apply for this API" from "the key expired" from
 * "the gateway is down". Only numeric codes and a few fixed phrases are read;
 * the body itself — which can echo the request URL and so the service key —
 * is never returned, logged or stored.
 */
export function classifyProviderBody(text: string): string {
  const sample = text.slice(0, 4_096);
  const code = /<returnReasonCode>\s*(\d{1,4})\s*<\/returnReasonCode>/i.exec(sample)?.[1]
    ?? /<resultCode>\s*(\d{1,4})\s*<\/resultCode>/i.exec(sample)?.[1]
    ?? /"resultCode"\s*:\s*"?(\d{1,4})"?/.exec(sample)?.[1];
  if (code) return `RESULT_${code}`;
  if (/<html|<!doctype\s+html/i.test(sample)) return "HTML_PAGE";
  const trimmed = sample.trim();
  if (!trimmed) return "EMPTY_BODY";
  if (trimmed.length <= 120) {
    if (/^forbidden\.?$/i.test(trimmed)) return "FORBIDDEN";
    if (/^unauthori[sz]ed\.?$/i.test(trimmed)) return "UNAUTHORIZED";
    if (/^api not found\.?$/i.test(trimmed)) return "API_NOT_FOUND";
    if (/quota/i.test(trimmed)) return "QUOTA_EXCEEDED";
  }
  return "UNRECOGNIZED_BODY";
}

/**
 * data.go.kr common result codes, shared by KMA, KASI and the airport APIs.
 * 20 access denied · 21 key temporarily disabled · 30 key not registered for
 * this service · 31 key expired · 32 unregistered IP · 33 unsigned call.
 * None of these is fixed by asking again; each needs the account owner.
 */
const AUTH_RESULT_CODES = new Set(["20", "21", "30", "31", "32", "33"]);
/** 22: the daily request limit is used up. Asking again only repeats the refusal. */
const QUOTA_RESULT_CODES = new Set(["22", "23"]);
/** 03: NODATA_ERROR — the provider answered, and had no rows for the request. */
const NO_DATA_RESULT_CODES = new Set(["03"]);

function resultCodeClass(code: string | undefined): "AUTH" | "QUOTA" | "NO_DATA" | null {
  if (!code) return null;
  if (AUTH_RESULT_CODES.has(code)) return "AUTH";
  if (QUOTA_RESULT_CODES.has(code)) return "QUOTA";
  if (NO_DATA_RESULT_CODES.has(code)) return "NO_DATA";
  return null;
}

function providerSignalClass(signal: string | undefined): "AUTH" | "QUOTA" | "NO_DATA" | null {
  if (!signal) return null;
  if (signal === "QUOTA_EXCEEDED") return "QUOTA";
  return resultCodeClass(/^RESULT_(\d{1,4})$/.exec(signal)?.[1]);
}

/** Platform error codes are uppercase identifiers; anything else is not echoed. */
const NETWORK_CAUSE_CODE = /^[A-Z][A-Z0-9_]{1,39}$/;

/**
 * Walks the error's cause chain for the platform's own code so operational
 * detail records the real reason (ENOTFOUND, ECONNRESET, UND_ERR_CONNECT_TIMEOUT)
 * instead of a generic label.
 */
function networkCauseCode(error: unknown): string | undefined {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && NETWORK_CAUSE_CODE.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * Only a real client-side abort is a TIMEOUT. Every other fetch rejection is
 * a connection-layer failure, which previously reported the same "TIMEOUT"
 * label — that made a DNS/TCP/TLS failure indistinguishable from a slow
 * provider and pointed diagnosis at the timeout budget instead of the
 * network. Classification only; retry behaviour is unchanged, because
 * NETWORK carries no HTTP status and so takes the same branch TIMEOUT did.
 */
export function classifySourceFetchFailure(error: unknown): SourceFetchError {
  if (error instanceof SourceFetchError) return error;
  if (error instanceof Error && error.name === "AbortError") return new SourceFetchError("TIMEOUT");
  return new SourceFetchError("NETWORK", undefined, networkCauseCode(error));
}

export interface FetchOfficialJsonOptions {
  timeoutMs?: number;
  /** Add safe phase diagnostics without changing request/retry policy. */
  diagnoseResponsePhase?: boolean;
  /** Backwards-compatible number of retries. Prefer maxAttempts for new policies. */
  retries?: number;
  maxAttempts?: number;
  /** Opt in only when the caller already owns a bounded fresh-runner fallback. */
  stopOnInitialConnectTimeout?: boolean;
  retryDelayMs?: number;
  retryDelaysMs?: readonly number[];
  jitterMs?: number;
  maxRetryAfterMs?: number;
  /** Test seams; Production callers use the platform defaults. */
  fetchImpl?: typeof fetch;
  sleep?: (delayMs: number) => Promise<void>;
  random?: () => number;
  nowMs?: () => number;
}

/**
 * Low-call data.go.kr sources get a recovery window long enough to outlive a
 * short shared-gateway incident. Healthy calls still make exactly one
 * request. Four total attempts span roughly 57 seconds before jitter, while
 * remaining strictly bounded.
 */
export const DATA_GO_KR_LOW_CALL_POLICY = Object.freeze({
  timeoutMs: 30_000,
  maxAttempts: 4,
  retryDelaysMs: [2_000, 10_000, 45_000] as const,
  jitterMs: 500,
  maxRetryAfterMs: 60_000,
});

/**
 * A4-T2 can legitimately page up to three times. Three attempts per page keep
 * its absolute 96-runs/day ceiling at 864 calls while still spanning a
 * tens-of-seconds gateway incident.
 */
export const DATA_GO_KR_PAGED_POLICY = Object.freeze({
  timeoutMs: 30_000,
  maxAttempts: 3,
  retryDelaysMs: [5_000, 30_000] as const,
  jitterMs: 500,
  maxRetryAfterMs: 60_000,
});

/** Allow the transport's ~10s connect failure to surface before the client deadline. */
export const KMA_GRID_RETRY_POLICY = Object.freeze({
  timeoutMs: 15_000,
  maxAttempts: 3,
  retryDelaysMs: [5_000, 30_000] as const,
  jitterMs: 500,
  maxRetryAfterMs: 60_000,
});

const MAX_SOURCE_ATTEMPTS = 4;
const MAX_RETRY_DELAY_MS = 60_000;

export function isTransientSourceFailure(error: SourceFetchError): boolean {
  // A body that names an auth or quota refusal is never transient, whatever
  // HTTP status carried it: asking again repeats the same refusal.
  const signalled = providerSignalClass(error.providerSignal);
  if (signalled !== null) return false;
  if (error.code === "NETWORK" || error.code === "TIMEOUT") return true;
  return error.code === "HTTP" && error.status !== undefined && error.status >= 500 && error.status < 600;
}

function retryAfterDelayMs(value: string | null, nowMs: number): number | null {
  if (!value?.trim()) return null;
  const seconds = Number(value.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1_000;
  const at = Date.parse(value);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, at - nowMs);
}

export function boundedRetryDelayMs(
  baseDelayMs: number,
  options: { retryAfter?: string | null; jitterMs?: number; maxRetryAfterMs?: number; random?: () => number; nowMs?: number } = {},
): number {
  const retryAfter = retryAfterDelayMs(options.retryAfter ?? null, options.nowMs ?? Date.now());
  const boundedBase = Math.max(0, retryAfter ?? baseDelayMs);
  const maxDelay = Math.max(0, Math.min(options.maxRetryAfterMs ?? MAX_RETRY_DELAY_MS, MAX_RETRY_DELAY_MS));
  const jitterLimit = Math.max(0, Math.min(options.jitterMs ?? 0, 1_000));
  const random = Math.max(0, Math.min((options.random ?? Math.random)(), 0.999999));
  const jitter = Math.floor(random * (jitterLimit + 1));
  return Math.min(boundedBase + jitter, maxDelay);
}

export function withFetchContext(
  error: SourceFetchError,
  attempts: number,
  elapsedMs: number,
  retryExhausted: boolean,
): SourceFetchError {
  return new SourceFetchError(error.code, error.status, error.causeCode, {
    attempts, elapsedMs, retryExhausted, providerSignal: error.providerSignal, schemaField: error.schemaField,
    responsePhase: error.responsePhase, timeoutMs: error.timeoutMs,
  });
}

async function readProviderSignal(response: Response): Promise<string | undefined> {
  try {
    return classifyProviderBody(await response.text());
  } catch {
    return undefined;
  }
}

/**
 * Secret-safe bounded JSON request policy shared by official providers.
 * Only connection/timeout and HTTP 5xx are retryable. HTTP 429 stops the run's
 * request (no early retry or fresh runner). Successful
 * malformed JSON and deterministic schema/auth failures never retry.
 */
export async function fetchOfficialJson(url: URL, options: FetchOfficialJsonOptions = {}): Promise<unknown> {
  return fetchOfficialJsonWithRecheck(url, options);
}

/** Private hook: only the T1 wrapper below may recheck a known incomplete payload. */
async function fetchOfficialJsonWithRecheck(
  url: URL,
  options: FetchOfficialJsonOptions,
  incompletePayload?: (payload: unknown) => SourceFetchError | null,
): Promise<unknown> {
  const timeoutMs = Math.max(1, Math.min(options.timeoutMs ?? 8_000, 60_000));
  const requestedAttempts = options.maxAttempts ?? ((options.retries ?? 1) + 1);
  const maxAttempts = Math.max(1, Math.min(Math.trunc(requestedAttempts), MAX_SOURCE_ATTEMPTS));
  const legacyDelayMs = Math.max(0, Math.min(options.retryDelayMs ?? 250, 2_000));
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((delayMs: number) => new Promise<void>((resolve) => setTimeout(resolve, delayMs)));
  const random = options.random ?? Math.random;
  const nowMs = options.nowMs ?? Date.now;
  const startedAt = nowMs();

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let failure: SourceFetchError | null = null;
    let payloadRecheck = false;
    let receivedHeaders = false;
    let retryAfter: string | null = null;
    try {
      const response = await fetchImpl(url, { signal: controller.signal, headers: { accept: "application/json" } });
      receivedHeaders = true;
      if (!response.ok) {
        retryAfter = response.headers.get("retry-after");
        // The body is read only to name the refusal (classifyProviderBody); it
        // is never kept, so a body that echoes the request URL cannot leak.
        throw new SourceFetchError("HTTP", response.status, undefined, {
          providerSignal: await readProviderSignal(response),
        });
      }
      let text: string;
      try {
        text = await response.text();
      } catch (error) {
        // Headers can arrive before the body times out or the connection drops.
        // Transport failures still use the same bounded retry policy as a
        // failure before headers arrive.
        if (controller.signal.aborted) throw new SourceFetchError("TIMEOUT");
        throw error;
      }
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        // Only a JSON syntax error is permanent. A data.go.kr refusal sent as
        // XML with HTTP 200 is named by its code instead of just "malformed".
        throw new SourceFetchError("MALFORMED_JSON", undefined, undefined, {
          providerSignal: classifyProviderBody(text),
        });
      }
      const incomplete = incompletePayload?.(payload);
      if (!incomplete) return payload;
      // This consumes the SAME request ladder as transport retries, not a
      // second nested ladder. No invalid payload ever reaches canonical writes.
      payloadRecheck = true;
      throw incomplete;
    } catch (error) {
      failure = classifySourceFetchFailure(error);
      if (options.diagnoseResponsePhase && (failure.code === "TIMEOUT" || failure.code === "NETWORK")) {
        failure = new SourceFetchError(failure.code, failure.status, failure.causeCode, {
          ...failure, responsePhase: receivedHeaders ? "BODY" : "BEFORE_HEADERS", timeoutMs,
        });
      }
    } finally {
      clearTimeout(timer);
    }

    // Only the first connection attempt, before any HTTP response. Body/read
    // failures and later failures retain the normal bounded ladder. The source
    // still fails visibly; the existing caller decides whether to start its
    // single fresh runner. This does not assert that the egress is the cause.
    if (options.stopOnInitialConnectTimeout === true && attempt === 0 && !receivedHeaders
      && failure!.code === "NETWORK" && failure!.causeCode === "UND_ERR_CONNECT_TIMEOUT") {
      throw withFetchContext(failure!, 1, nowMs() - startedAt, false);
    }

    const retryable = payloadRecheck || isTransientSourceFailure(failure!);
    const exhausted = retryable && attempt === maxAttempts - 1;
    // A runner handoff must not bypass a cooldown on the final request.
    if (exhausted && (retryAfterDelayMs(retryAfter, nowMs()) ?? 0) > 0) {
      throw new SourceFetchError(failure!.code, failure!.status, failure!.causeCode, {
        ...failure, attempts: attempt + 1, elapsedMs: nowMs() - startedAt, retryExhausted: true, retryDeferred: true,
      });
    }
    if (!retryable || exhausted) {
      throw withFetchContext(failure!, attempt + 1, nowMs() - startedAt, exhausted);
    }

    const baseDelay = options.retryDelaysMs?.[attempt] ?? (legacyDelayMs * (2 ** attempt));
    // A local wait ceiling is not permission to retry before the provider's
    // cooldown ends. Leave this request failed for a later collection window.
    const maxWait = Math.max(0, Math.min(options.maxRetryAfterMs ?? MAX_RETRY_DELAY_MS, MAX_RETRY_DELAY_MS));
    const providerWait = retryAfterDelayMs(retryAfter, nowMs());
    if (providerWait !== null && providerWait > maxWait) {
      throw new SourceFetchError(failure!.code, failure!.status, failure!.causeCode, {
        attempts: attempt + 1, elapsedMs: nowMs() - startedAt, retryDeferred: true,
        providerSignal: failure!.providerSignal,
      });
    }
    const delay = boundedRetryDelayMs(baseDelay, {
      retryAfter,
      jitterMs: options.jitterMs,
      maxRetryAfterMs: options.maxRetryAfterMs,
      random,
      nowMs: nowMs(),
    });
    await sleep(delay);
  }
  throw new SourceFetchError("HTTP", undefined, undefined, { attempts: maxAttempts, elapsedMs: nowMs() - startedAt, retryExhausted: true });
}

/**
 * T1 has returned every gate without its waiting-person count. Recheck
 * only that exact shape: success envelope, 1..50 T1 rows, valid gate/time,
 * and every count absent/null. Partial, empty, malformed, auth and quota
 * answers retain their existing behavior. The strict normalizer is unchanged.
 */
function t1UnreportedWaitLength(payload: unknown): SourceFetchError | null {
  const root = payload as { response?: { header?: { resultCode?: unknown }; body?: { items?: unknown } } } | null;
  if (root?.response?.header?.resultCode !== "00") return null;
  const container = root.response.body?.items;
  const value = Array.isArray(container) ? container
    : container && typeof container === "object" ? (container as { item?: unknown }).item : undefined;
  const items = Array.isArray(value) ? value : value && typeof value === "object" ? [value] : [];
  if (items.length === 0 || items.length > 50) return null;
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    if (record.waitLength != null || record.waitlength != null) return null;
    try {
      if (requiredString(record, ["terminalId", "terminalid"]) !== "P01") return null;
      requiredString(record, ["gateId", "gateid"]);
      normalizeKstTimestamp(requiredString(record, ["occurtime", "occurTime"]));
    } catch { return null; }
  }
  return new SourceFetchError("SCHEMA", undefined, "T1_WAIT_LENGTH_UNREPORTED", { schemaField: "waitLength:missing" });
}

/** Same four-attempt budget; a one-attempt fresh runner cannot grow another ladder. */
export async function fetchAirportCongestionJson(url: URL, options: FetchOfficialJsonOptions = {}): Promise<unknown> {
  return fetchOfficialJsonWithRecheck(url, options, t1UnreportedWaitLength);
}

const SAFE_INTERNAL_CAUSE_CODE = /^[A-Za-z][A-Za-z0-9_.:-]{0,79}$/;

/**
 * The one failure vocabulary every collector reports in `failureClass=`.
 *
 * Three answers must never collapse into one, because each needs a different
 * response: AUTH (the key may not use this service — an owner action, never a
 * retry), NO_DATA (the provider answered and had no rows — keep last-good, look
 * again at the next scheduled window), and TIMEOUT/NETWORK (the request never
 * completed — the only class, with HTTP 5xx, that is normally retried). HTTP
 * 429 stops without retry. The T1 all-counts-missing exception is separate. QUOTA is
 * the daily limit (code 22), which a retry cannot lift either.
 *
 * HTTP 401/403 stay visible as `httpStatus=` beside AUTH, so every existing
 * reader of `httpStatus=403` keeps working.
 */
export function sourceFailureClass(error: unknown): string {
  if (error instanceof SourceFetchError) {
    if (error.code === "HTTP" && (error.status === 401 || error.status === 403)) return "AUTH";
    const signalled = providerSignalClass(error.providerSignal);
    if (signalled === "AUTH" || signalled === "QUOTA") return signalled;
    if (signalled === "NO_DATA" && error.code === "MALFORMED_JSON") return "NO_DATA";
    return error.code;
  }
  const causeCode = internalCauseCode(error);
  const resultClass = resultCodeClass(/(?:^|_)RESULT_(\d{1,4})(?:_PAGE_\d+)?$/.exec(causeCode)?.[1]);
  if (resultClass) return resultClass;
  return /SERVICE_KEY/.test(causeCode)
    ? "AUTH"
    : causeCode.includes("NO_DATA") || causeCode.endsWith("_EMPTY")
      ? "NO_DATA"
    : causeCode.includes("PROVIDER")
      ? "PROVIDER"
      : causeCode.includes("SCHEMA") || causeCode.includes("CONTRACT")
      ? "SCHEMA"
      : "VALIDATION";
}

function internalCauseCode(error: unknown): string {
  const raw = error instanceof Error ? error.message : "collector_error";
  return SAFE_INTERNAL_CAUSE_CODE.test(raw)
    ? raw.toUpperCase().replace(/[.:-]/g, "_")
    : "COLLECTOR_ERROR";
}

/** Converts an exception to bounded operational detail without echoing URLs or secrets. */
export function safeSourceFailureDetail(error: unknown): string {
  if (error instanceof SourceFetchError) {
    const parts = [
      `failureClass=${sourceFailureClass(error)}`,
      ...(error.causeCode ? [`causeCode=${error.causeCode}`] : []),
      ...(error.status === undefined ? [] : [`httpStatus=${error.status}`]),
      `attempts=${error.attempts}`,
      `elapsedMs=${Math.min(error.elapsedMs, 3_600_000)}`,
      `retryExhausted=${error.retryExhausted}`,
      ...(error.retryDeferred ? ["retryDeferred=true"] : []),
      ...(error.providerSignal ? [`providerSignal=${error.providerSignal}`] : []),
      ...(error.schemaField ? [`schemaField=${error.schemaField}`] : []),
      ...(error.responsePhase ? [`responsePhase=${error.responsePhase}`, `timeoutMs=${error.timeoutMs}`] : []),
    ];
    return parts.join(" ");
  }
  return `failureClass=${sourceFailureClass(error)} causeCode=${internalCauseCode(error)} attempts=1 elapsedMs=0 retryExhausted=false`;
}

function requiredString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  throw new SourceFetchError("SCHEMA");
}

function optionalString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function normalizeKstTimestamp(value: string): string {
  const compact = value.replace(/\D/g, "");
  if (compact.length === 12 || compact.length === 14) {
    const year = compact.slice(0, 4);
    const month = compact.slice(4, 6);
    const day = compact.slice(6, 8);
    const hour = compact.slice(8, 10);
    const minute = compact.slice(10, 12);
    const second = compact.length === 14 ? compact.slice(12, 14) : "00";
    const normalized = `${year}-${month}-${day}T${hour}:${minute}:${second}+09:00`;
    if (!Number.isNaN(Date.parse(normalized))) return normalized;
  }
  if (!Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  throw new SourceFetchError("SCHEMA");
}

export interface CanonicalAirportFlight extends CanonicalRecord, AircraftFields {
  physicalFlightId: string;
  upstreamFid: string | null;
  direction: "departure" | "arrival";
  flightNumber: string;
  masterFlightNumber: string | null;
  codeshare: string | null;
  airlineCode: string | null;
  airportCode: string | null;
  terminal: "T1" | "T2" | "CONCOURSE" | null;
  gate: string | null;
  checkinCounter: string | null;
  status: "scheduled" | "on_time" | "delayed" | "cancelled" | "unknown";
  scheduledAt: string;
  changedAt: string | null;
}

export async function normalizeAirportFlight(raw: unknown, direction: "departure" | "arrival", retrievedAt: string, sourceId = "INCHEON_FLIGHT_DETAIL"): Promise<CanonicalAirportFlight> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SourceFetchError("SCHEMA");
  const record = raw as Record<string, unknown>;
  const marketingFlightNumber = requiredString(record, ["flightId", "flight_id", "fltNo"]);
  const scheduledAt = normalizeKstTimestamp(requiredString(record, ["scheduleDateTime", "scheduleDatetime", "scheduledAt"]));
  const masterFlightNumber = optionalString(record, ["masterFlightId"]);
  const flightNumber = masterFlightNumber ?? marketingFlightNumber;
  const rawTerminal = optionalString(record, ["terminalId", "terminalid", "terminal", "terminalNo"]);
  // A1 official terminalid P02 is the boarding concourse, even before a gate is assigned.
  // Preserve that source building; never turn it into a passenger-hall estimate.
  const terminal: "T1" | "T2" | "CONCOURSE" | null = ["P01", "T1", "1"].includes(rawTerminal ?? "") ? "T1" : ["P03", "T2", "2"].includes(rawTerminal ?? "") ? "T2" : rawTerminal === "P02" ? "CONCOURSE" : null;
  const rawStatus = optionalString(record, ["remark", "status", "flightStatus"])?.toLowerCase() ?? "";
  const status = rawStatus.includes("cancel") || rawStatus.includes("결항") ? "cancelled" : rawStatus.includes("delay") || rawStatus.includes("지연") ? "delayed" : rawStatus.includes("on time") || rawStatus.includes("정상") ? "on_time" : rawStatus ? "scheduled" : "unknown";
  const changedValue = optionalString(record, ["estimatedDateTime", "estimatedDatetime", "changedDateTime", "changedAt"]);
  const changedAt = changedValue ? normalizeKstTimestamp(changedValue) : null;
  const qualityStatus: QualityStatus = terminal ? "VALID" : "PARTIAL";
  const freshness: SourceStatus = "LIVE";
  const physicalFlightId = await sha256({
    direction,
    serviceDate: scheduledAt.slice(0, 10),
    operatingFlight: masterFlightNumber ?? flightNumber,
    scheduledTime: scheduledAt.slice(11, 16),
  });
  const aircraft = sourceId === "INCHEON_FLIGHT_DETAIL" ? readAircraftFields(record) : {aircraftSubtype: null, aircraftRegNo: null};
  const semanticRecord = {
    sourceId,
    physicalFlightId,
    upstreamFid: optionalString(record, ["fid"]),
    direction,
    flightNumber,
    masterFlightNumber,
    codeshare: optionalString(record, ["codeshare"]),
    airlineCode: optionalString(record, ["airline", "airlineCode"]),
    airportCode: optionalString(record, ["airport", "airportCode", "airportcode"]),
    terminal,
    gate: optionalString(record, ["gateNumber", "gate", "gateNo", "gatenumber"]),
    checkinCounter: optionalString(record, ["chkinRange", "chkinrange", "checkinCounter"]),
    status,
    scheduledAt,
    changedAt,
    ...presentAircraftFields(aircraft),
  } as const;
  return {
    sourceId,
    recordOrigin: "LIVE",
    physicalFlightId,
    upstreamFid: semanticRecord.upstreamFid,
    direction,
    flightNumber,
    masterFlightNumber,
    codeshare: semanticRecord.codeshare,
    airlineCode: semanticRecord.airlineCode,
    airportCode: semanticRecord.airportCode,
    terminal,
    gate: semanticRecord.gate,
    checkinCounter: semanticRecord.checkinCounter,
    status,
    scheduledAt,
    changedAt,
    eventAt: changedAt ?? scheduledAt,
    publishedAt: null,
    retrievedAt,
    freshness,
    ...aircraft,
    schemaVersion: "airport-flight-v1",
    qualityStatus,
    // Collection timestamps and unknown upstream fields must not turn an
    // unchanged flight into a new semantic version.
    sourceHash: await sha256(semanticRecord),
  };
}

export interface CanonicalScheduledAirportFlight {
  sourceId: string;
  physicalScheduleId: string;
  upstreamFid: string | null;
  season: string;
  validFrom: string;
  validTo: string;
  weekdays: string[];
  flightNumber: string;
  masterFlightNumber: string | null;
  codeshare: string | null;
  airline: string | null;
  airlineCode: string | null;
  airport: string | null;
  airportCode: string | null;
  terminal: "T1" | "T2" | null;
  scheduledTime: string;
  retrievedAt: string;
  schemaVersion: string;
  qualityStatus: QualityStatus;
  sourceHash: string;
}

/** A3 schedule rows are kept separate from actual/current operations. */
export async function normalizeScheduledAirportFlight(raw: unknown, retrievedAt: string): Promise<CanonicalScheduledAirportFlight> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SourceFetchError("SCHEMA");
  const record = raw as Record<string, unknown>;
  const flightNumber = requiredString(record, ["flightId"]);
  const rawTerminal = optionalString(record, ["terminalId"]);
  const terminal: "T1" | "T2" | null = ["P01", "T1", "1"].includes(rawTerminal ?? "") ? "T1" : ["P03", "T2", "2"].includes(rawTerminal ?? "") ? "T2" : null;
  const time = requiredString(record, ["st"]).replace(/\D/g, "").padStart(4, "0");
  if (!/^\d{4}$/.test(time)) throw new SourceFetchError("SCHEMA");
  const weekdayFields = [["ynMon", "MON"], ["ynTue", "TUE"], ["ynWed", "WED"], ["ynThu", "THU"], ["ynFri", "FRI"], ["ynSat", "SAT"], ["ynSun", "SUN"]] as const;
  const weekdays = weekdayFields.filter(([key]) => optionalString(record, [key]) === "Y").map(([, day]) => day);
  const semantic = {
    sourceId: "INCHEON_SCHEDULED_DUTY_FREE",
    season: requiredString(record, ["season"]),
    validFrom: normalizeYyyymmdd(requiredString(record, ["firstdate"])),
    validTo: normalizeYyyymmdd(requiredString(record, ["lastdate"])),
    weekdays,
    flightNumber,
    masterFlightNumber: optionalString(record, ["masterFlightId"]),
    codeshare: optionalString(record, ["codeshare"]),
    airline: optionalString(record, ["airline"]),
    airlineCode: optionalString(record, ["airlineCode"]),
    airport: optionalString(record, ["airport"]),
    airportCode: optionalString(record, ["airportCode"]),
    terminal,
    scheduledTime: `${time.slice(0, 2)}:${time.slice(2)}`,
  };
  return {
    ...semantic,
    physicalScheduleId: await sha256({ season: semantic.season, operatingFlight: semantic.masterFlightNumber ?? flightNumber, terminal, scheduledTime: semantic.scheduledTime }),
    upstreamFid: optionalString(record, ["fid"]),
    retrievedAt,
    schemaVersion: "airport-schedule-v1",
    qualityStatus: terminal && weekdays.length ? "VALID" : "PARTIAL",
    sourceHash: await sha256(semantic),
  };
}

export function redactServiceKey(value: string): string {
  return value.replace(/([?&](?:serviceKey|KEY|key)=)[^&]+/gi, "$1[REDACTED]");
}

/** Redact a Seoul open-data key that rides in the URL path. */
export function redactSeoulUrl(value: string): string {
  return value.replace(/(openapi\.seoul\.go\.kr:8088\/)[^/]+/gi, "$1[REDACTED]");
}

function requiredNumericString(record: Record<string, unknown>, keys: string[]): number {
  const value = Number(requiredString(record, keys).replaceAll(",", ""));
  if (!Number.isFinite(value)) throw new SourceFetchError("SCHEMA");
  return value;
}

/** Seoul citydata KST minute timestamps → explicit-offset ISO string. */
function normalizeKstMinuteTime(value: string): string {
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/)
    ?? trimmed.match(/^(\d{4})(\d{2})(\d{2}) (\d{2})(\d{2})$/);
  if (!match) throw new SourceFetchError("SCHEMA");
  const normalized = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? "00"}+09:00`;
  if (Number.isNaN(Date.parse(normalized))) throw new SourceFetchError("SCHEMA");
  return normalized;
}

// Official Seoul congestion labels, orderable for the product.
const congestionLevels: Record<string, number> = { "여유": 1, "보통": 2, "약간 붐빔": 3, "붐빔": 4 };

export interface CanonicalSeoulRealtime extends CanonicalRecord {
  area: string;
  areaCode: string;
  areaName: string;
  congestionLevel: number;
  congestionLabel: string;
  populationMin: number;
  populationMax: number;
  observedAt: string;
}

export interface CanonicalSeoulForecast {
  sourceId: string;
  area: string;
  issuedAt: string;
  targetAt: string;
  congestionLevel: number;
  congestionLabel: string;
  populationMin: number;
  populationMax: number;
  retrievedAt: string;
  schemaVersion: string;
  qualityStatus: QualityStatus;
  sourceHash: string;
}

/**
 * S1 — Seoul real-time city data (citydata_ppltn). One record per area call.
 * The 12-hour FCST_PPLTN block is Seoul's own published forecast and is
 * returned separately so it is never stored as an observation.
 */
export async function normalizeSeoulRealtime(
  raw: unknown,
  area: string,
  retrievedAt: string,
): Promise<{ observed: CanonicalSeoulRealtime; forecasts: CanonicalSeoulForecast[] }> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SourceFetchError("SCHEMA");
  const record = raw as Record<string, unknown>;
  const congestionLabel = requiredString(record, ["AREA_CONGEST_LVL"]);
  const congestionLevel = congestionLevels[congestionLabel];
  if (!congestionLevel) throw new SourceFetchError("SCHEMA");
  const observedAt = normalizeKstMinuteTime(requiredString(record, ["PPLTN_TIME"]));
  const populationMin = requiredNumericString(record, ["AREA_PPLTN_MIN"]);
  const populationMax = requiredNumericString(record, ["AREA_PPLTN_MAX"]);
  const replaced = optionalString(record, ["REPLACE_YN"]) === "Y";
  const semanticRecord = {
    sourceId: "SEOUL_CITYDATA_PPLTN",
    area,
    areaCode: requiredString(record, ["AREA_CD"]),
    areaName: requiredString(record, ["AREA_NM"]),
    congestionLevel,
    congestionLabel,
    populationMin,
    populationMax,
    observedAt,
  } as const;

  const rawForecasts = record.FCST_PPLTN;
  const forecastItems = optionalString(record, ["FCST_YN"]) === "Y" && Array.isArray(rawForecasts) ? rawForecasts : [];
  const forecasts: CanonicalSeoulForecast[] = [];
  for (const item of forecastItems) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const label = optionalString(entry, ["FCST_CONGEST_LVL"]);
    const level = label ? congestionLevels[label] : undefined;
    const time = optionalString(entry, ["FCST_TIME"]);
    if (!label || !level || !time) continue;
    const targetAt = normalizeKstMinuteTime(time);
    const semanticForecast = {
      sourceId: "SEOUL_CITYDATA_PPLTN",
      area,
      issuedAt: observedAt,
      targetAt,
      congestionLevel: level,
      congestionLabel: label,
      populationMin: requiredNumericString(entry, ["FCST_PPLTN_MIN"]),
      populationMax: requiredNumericString(entry, ["FCST_PPLTN_MAX"]),
    } as const;
    forecasts.push({
      ...semanticForecast,
      retrievedAt,
      schemaVersion: "seoul-realtime-forecast-v1",
      qualityStatus: "VALID",
      sourceHash: await sha256(semanticForecast),
    });
  }

  return {
    observed: {
      ...semanticRecord,
      recordOrigin: "LIVE",
      eventAt: observedAt,
      publishedAt: observedAt,
      retrievedAt,
      freshness: "LIVE",
      schemaVersion: "seoul-realtime-v1",
      qualityStatus: replaced ? "PARTIAL" : "VALID",
      sourceHash: await sha256(semanticRecord),
    },
    forecasts,
  };
}

export interface CanonicalSeoulRealtimeCommercial extends CanonicalRecord {
  area: string;
  areaCode: string;
  areaName: string;
  commercialLevel: string;
  paymentCount: number | null;
  paymentAmountMin: number | null;
  paymentAmountMax: number | null;
  observedAt: string;
}

function optionalCommercialNumber(record: Record<string, unknown>, key: string): number | null {
  const raw = record[key];
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string" && (!raw.trim() || raw.trim() === "*")) return null;
  if (typeof raw !== "string" && typeof raw !== "number") throw new SourceFetchError("SCHEMA");
  const value = Number(typeof raw === "string" ? raw.replaceAll(",", "").trim() : raw);
  if (!Number.isFinite(value) || value < 0) throw new SourceFetchError("SCHEMA");
  return value;
}

/**
 * OA-21285 LIVE_CMRCL_STTS — Shinhan Card domestic-consumer payment activity.
 * Optional payment fields may be suppressed; null means unavailable, never 0.
 */
export async function normalizeSeoulRealtimeCommercial(
  rawCitydata: unknown,
  area: string,
  retrievedAt: string,
): Promise<CanonicalSeoulRealtimeCommercial> {
  if (!rawCitydata || typeof rawCitydata !== "object" || Array.isArray(rawCitydata)) throw new SourceFetchError("SCHEMA");
  const citydata = rawCitydata as Record<string, unknown>;
  const rawCommercial = citydata.LIVE_CMRCL_STTS;
  if (!rawCommercial || typeof rawCommercial !== "object" || Array.isArray(rawCommercial)) throw new SourceFetchError("SCHEMA");
  const commercial = rawCommercial as Record<string, unknown>;
  if (!Array.isArray(commercial.CMRCL_RSB)) throw new SourceFetchError("SCHEMA");

  const paymentCount = optionalCommercialNumber(commercial, "AREA_SH_PAYMENT_CNT");
  const paymentAmountMin = optionalCommercialNumber(commercial, "AREA_SH_PAYMENT_AMT_MIN");
  const paymentAmountMax = optionalCommercialNumber(commercial, "AREA_SH_PAYMENT_AMT_MAX");
  if (paymentAmountMin !== null && paymentAmountMax !== null && paymentAmountMin > paymentAmountMax) {
    throw new SourceFetchError("SCHEMA");
  }
  const observedAt = normalizeKstMinuteTime(requiredString(commercial, ["CMRCL_TIME"]));
  const semanticRecord = {
    sourceId: "SEOUL_CITYDATA_CMRCL",
    area,
    areaCode: requiredString(citydata, ["AREA_CD"]),
    areaName: requiredString(citydata, ["AREA_NM"]),
    commercialLevel: requiredString(commercial, ["AREA_CMRCL_LVL"]),
    paymentCount,
    paymentAmountMin,
    paymentAmountMax,
    observedAt,
  } as const;
  const qualityStatus: QualityStatus = paymentCount === null || paymentAmountMin === null || paymentAmountMax === null
    ? "PARTIAL"
    : "VALID";

  return {
    ...semanticRecord,
    recordOrigin: "LIVE",
    eventAt: observedAt,
    publishedAt: observedAt,
    retrievedAt,
    freshness: "LIVE",
    schemaVersion: "seoul-realtime-commercial-v1",
    qualityStatus,
    sourceHash: await sha256(semanticRecord),
  };
}

export interface CanonicalEstimatedSales {
  sourceId: string;
  recordOrigin: "OFFICIAL_HISTORICAL";
  area: string;
  quarterCode: string;
  tradeAreaCode: string;
  tradeAreaName: string | null;
  industryCode: string;
  industryName: string | null;
  salesAmount: number;
  salesCount: number | null;
  retrievedAt: string;
  freshness: SourceStatus;
  schemaVersion: string;
  qualityStatus: QualityStatus;
  sourceHash: string;
}

/**
 * S3 — 서울시 상권분석서비스 추정매출-상권 (VwsmTrdarSelngQq). Quarterly
 * modelled estimates; recordOrigin stays OFFICIAL_HISTORICAL and the value is
 * never presented as live or foreign sales.
 */
export async function normalizeEstimatedSales(raw: unknown, area: string, retrievedAt: string): Promise<CanonicalEstimatedSales> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SourceFetchError("SCHEMA");
  const record = raw as Record<string, unknown>;
  const readNumber = (keys: string[]): number | null => {
    for (const key of keys) {
      const value = record[key];
      if (typeof value === "number" && Number.isFinite(value)) return value;
      if (typeof value === "string" && value.trim() && Number.isFinite(Number(value.replaceAll(",", "")))) {
        return Number(value.replaceAll(",", ""));
      }
    }
    return null;
  };
  const salesAmount = readNumber(["THSMON_SELNG_AMT"]);
  if (salesAmount === null) throw new SourceFetchError("SCHEMA");
  const semanticRecord = {
    sourceId: "SEOUL_ESTIMATED_SALES",
    area,
    quarterCode: requiredString(record, ["STDR_YYQU_CD"]),
    tradeAreaCode: requiredString(record, ["TRDAR_CD"]),
    tradeAreaName: optionalString(record, ["TRDAR_CD_NM"]),
    industryCode: requiredString(record, ["SVC_INDUTY_CD"]),
    industryName: optionalString(record, ["SVC_INDUTY_CD_NM"]),
    salesAmount,
    salesCount: readNumber(["THSMON_SELNG_CO"]),
  } as const;
  return {
    ...semanticRecord,
    recordOrigin: "OFFICIAL_HISTORICAL",
    retrievedAt,
    freshness: "OFFICIAL_HISTORICAL",
    schemaVersion: "seoul-estimated-sales-v1",
    qualityStatus: "VALID",
    sourceHash: await sha256(semanticRecord),
  };
}

export interface CanonicalWeatherForecast {
  sourceId: string;
  area: string;
  issuedAt: string;
  targetAt: string;
  precipitationProbability: number | null;
  temperatureTenthC: number | null;
  conditionCode: string | null;
  humidityPercent: number | null;
  windSpeedTenthMps: number | null;
  dailyMinTemperatureTenthC: number | null;
  dailyMaxTemperatureTenthC: number | null;
  precipitationAmountRaw: string | null;
  precipitationAmountKind: string | null;
  precipitationAmountTenthMm: number | null;
  snowAmountRaw: string | null;
  snowAmountKind: string | null;
  snowAmountTenthCm: number | null;
  skyCode: string | null;
  precipitationTypeCode: string | null;
  retrievedAt: string;
  schemaVersion: string;
  qualityStatus: QualityStatus;
  sourceHash: string;
}

function kmaConditionCode(sky: string | null, pty: string | null): string | null {
  if (pty && pty !== "0") {
    if (pty === "3" || pty === "6" || pty === "7") return "snow";
    if (pty === "4" || pty === "5") return "shower";
    return "rain";
  }
  if (sky === "1") return "clear";
  if (sky === "3") return "cloudy";
  if (sky === "4") return "overcast";
  return null;
}

/**
 * W1 — KMA 단기예보 (getVilageFcst). Items arrive one category per row; this
 * groups them into one canonical row per forecast target hour, preserving the
 * issue time separately from the target time.
 */
export async function normalizeWeatherForecast(items: unknown[], area: string, retrievedAt: string): Promise<CanonicalWeatherForecast[]> {
  const buckets = new Map<string, Record<string, string>>();
  let baseDate = "";
  let baseTime = "";
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const category = optionalString(record, ["category"]);
    const fcstDate = optionalString(record, ["fcstDate"]);
    const fcstTime = optionalString(record, ["fcstTime"]);
    const fcstValue = optionalString(record, ["fcstValue"]);
    baseDate = optionalString(record, ["baseDate"]) ?? baseDate;
    baseTime = optionalString(record, ["baseTime"]) ?? baseTime;
    if (!category || !fcstDate || !fcstTime || fcstValue === null) continue;
    const key = `${fcstDate}${fcstTime}`;
    const bucket = buckets.get(key) ?? {};
    bucket[category] = fcstValue;
    buckets.set(key, bucket);
  }
  if (!baseDate || !baseTime) throw new SourceFetchError("SCHEMA");
  const issuedAt = normalizeKstTimestamp(`${baseDate}${baseTime}`);
  const results: CanonicalWeatherForecast[] = [];
  for (const [key, values] of [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const targetAt = normalizeKstTimestamp(key);
    const pop = values.POP !== undefined && Number.isFinite(Number(values.POP)) ? Number(values.POP) : null;
    const temp = values.TMP !== undefined && Number.isFinite(Number(values.TMP)) ? Math.round(Number(values.TMP) * 10) : null;
    // Every field below is read out of the SAME response. No category here
    // triggers another provider request; the collector's request count is
    // decided by the grid loop, not by how much of each payload is used.
    const precipitation = parseKmaAmount(values.PCP ?? null);
    const snow = parseKmaAmount(values.SNO ?? null);
    const semanticRecord = {
      sourceId: "KMA_VILAGE_FCST",
      area,
      issuedAt,
      targetAt,
      precipitationProbability: pop,
      temperatureTenthC: temp,
      conditionCode: kmaConditionCode(values.SKY ?? null, values.PTY ?? null),
      humidityPercent: parseKmaInteger(values.REH ?? null),
      windSpeedTenthMps: parseKmaTenths(values.WSD ?? null),
      // TMN and TMX are published only at the hours KMA states them, so most
      // target hours legitimately carry neither.
      dailyMinTemperatureTenthC: parseKmaTenths(values.TMN ?? null),
      dailyMaxTemperatureTenthC: parseKmaTenths(values.TMX ?? null),
      precipitationAmountRaw: precipitation?.raw ?? null,
      precipitationAmountKind: precipitation?.kind ?? null,
      precipitationAmountTenthMm: precipitation?.exact === null || precipitation === null
        ? null
        : Math.round(precipitation.exact * 10),
      snowAmountRaw: snow?.raw ?? null,
      snowAmountKind: snow?.kind ?? null,
      snowAmountTenthCm: snow?.exact === null || snow === null ? null : Math.round(snow.exact * 10),
      skyCode: parseSkyCode(values.SKY ?? null),
      precipitationTypeCode: parsePrecipitationTypeCode(values.PTY ?? null),
    } as const;
    results.push({
      ...semanticRecord,
      retrievedAt,
      // Hash the publication, including enriched values, independently of retrieval time.
      schemaVersion: "kma-vilage-fcst-v2",
      qualityStatus: pop === null && temp === null ? "PARTIAL" : "VALID",
      sourceHash: await sha256(semanticRecord),
    });
  }
  return results;
}

export interface CanonicalTourismEvent {
  sourceId: string;
  recordOrigin: "LIVE";
  area: string;
  contentId: string;
  title: string;
  address: string | null;
  lat: string | null;
  lng: string | null;
  distanceM: number | null;
  eventStart: string;
  eventEnd: string | null;
  /** Official service classification codes as sent (cat1 > cat2 > cat3). */
  categoryTopCode: string | null;
  categoryGroupCode: string | null;
  categoryCode: string | null;
  addressDetail: string | null;
  tel: string | null;
  publishedAt: string | null;
  retrievedAt: string;
  freshness: SourceStatus;
  schemaVersion: string;
  qualityStatus: QualityStatus;
  sourceHash: string;
}

/** Official detailCommon2 fields for one contentId. Nothing here is derived. */
export interface TourismEventDetail {
  overview: string | null;
  homepage: string | null;
  address: string | null;
  addressDetail: string | null;
  tel: string | null;
  categoryCode: string | null;
}

const OVERVIEW_MAX_CHARS = 800;

/**
 * Deterministic cleanup of an official HTML-ish text field: tags become
 * spaces, a handful of entities are decoded, whitespace collapses, and the
 * result is cut at a word boundary. Nothing is added or rephrased.
 */
export function cleanOfficialText(value: unknown, maxChars = OVERVIEW_MAX_CHARS): string | null {
  if (typeof value !== "string") return null;
  let text = value
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  if (text.length > maxChars) {
    const cut = text.slice(0, maxChars);
    const boundary = cut.lastIndexOf(" ");
    text = `${(boundary > maxChars * 0.6 ? cut.slice(0, boundary) : cut).trim()}…`;
  }
  return text;
}

/** TourAPI sends the homepage as an anchor tag; keep only the URL it points at. */
function officialHomepageUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const href = /href\s*=\s*["']([^"']+)["']/i.exec(value)?.[1] ?? value.trim();
  return /^https?:\/\//i.test(href) ? href : null;
}

/**
 * detailCommon2 item → the fields the product may show. A payload that is not
 * a detail item (or has none of the fields) yields null rather than a guess.
 */
export function normalizeTourismEventDetail(raw: unknown): TourismEventDetail | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const detail: TourismEventDetail = {
    overview: cleanOfficialText(record.overview),
    homepage: officialHomepageUrl(record.homepage),
    address: optionalString(record, ["addr1"]),
    addressDetail: optionalString(record, ["addr2"]),
    tel: optionalString(record, ["tel"]),
    categoryCode: optionalString(record, ["cat3"]),
  };
  return Object.values(detail).some((value) => value !== null) ? detail : null;
}

function normalizeYyyymmdd(value: string): string {
  const compact = value.replace(/\D/g, "");
  if (compact.length < 8) throw new SourceFetchError("SCHEMA");
  const normalized = `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
  if (Number.isNaN(Date.parse(normalized))) throw new SourceFetchError("SCHEMA");
  return normalized;
}

/**
 * T1 — TourAPI festival/event row from locationBasedList2/searchFestival2.
 * An event is context only: existence is not attendance and never demand.
 */
export async function normalizeTourismEvent(raw: unknown, area: string, retrievedAt: string): Promise<CanonicalTourismEvent> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SourceFetchError("SCHEMA");
  const record = raw as Record<string, unknown>;
  const rawDistance = optionalString(record, ["dist"]);
  const distanceM = rawDistance !== null && Number.isFinite(Number(rawDistance)) ? Math.round(Number(rawDistance)) : null;
  const modified = optionalString(record, ["modifiedtime"]);
  const eventStart = optionalString(record, ["eventstartdate"]);
  const eventEnd = optionalString(record, ["eventenddate"]);
  const semanticRecord = {
    sourceId: "KTO_TOURAPI_EVENT",
    area,
    contentId: requiredString(record, ["contentid"]),
    title: requiredString(record, ["title"]),
    address: optionalString(record, ["addr1"]),
    lat: optionalString(record, ["mapy"]),
    lng: optionalString(record, ["mapx"]),
    distanceM,
    eventStart: eventStart ? normalizeYyyymmdd(eventStart) : null,
    eventEnd: eventEnd ? normalizeYyyymmdd(eventEnd) : null,
    // Already in the list response; storing them costs no request.
    categoryTopCode: optionalString(record, ["cat1"]),
    categoryGroupCode: optionalString(record, ["cat2"]),
    categoryCode: optionalString(record, ["cat3"]),
    addressDetail: optionalString(record, ["addr2"]),
    tel: optionalString(record, ["tel"]),
  } as const;
  if (!semanticRecord.eventStart) throw new SourceFetchError("SCHEMA");
  return {
    ...semanticRecord,
    eventStart: semanticRecord.eventStart,
    recordOrigin: "LIVE",
    publishedAt: modified ? normalizeKstTimestamp(modified) : null,
    retrievedAt,
    freshness: "LIVE",
    schemaVersion: "tourapi-event-v1",
    qualityStatus: semanticRecord.lat && semanticRecord.lng ? "VALID" : "PARTIAL",
    sourceHash: await sha256(semanticRecord),
  };
}

export interface CanonicalAirportCongestion {
  sourceId: string;
  recordOrigin: "LIVE";
  terminal: "T1" | "T2";
  zone: string;
  waitTimeMinutes: number | null;
  /**
   * Raw provider wait-time string. The provider can return a lower-bound form
   * such as "60+" (60 minutes or more, A4-T2's official 매우혼잡 case); that
   * value is preserved here and NEVER coerced into a false-exact
   * `waitTimeMinutes`. Only a plain non-negative integer string becomes an
   * exact `waitTimeMinutes`.
   */
  waitTimeRaw: string | null;
  waitingCount: number;
  observedAt: string;
  retrievedAt: string;
  freshness: SourceStatus;
  schemaVersion: string;
  qualityStatus: QualityStatus;
  sourceHash: string;
}

/** Shared by A4-T1 and A4-T2: only an exact integer string becomes a numeric wait time. */
function parseWaitTime(rawWait: string | null): { minutes: number | null; raw: string | null } {
  if (rawWait === null) return { minutes: null, raw: null };
  const minutes = /^\d+$/.test(rawWait) ? Number(rawWait) : null;
  return { minutes, raw: rawWait };
}

/** The shape of a field as received, never its value: what a SCHEMA refusal can safely report. */
export function describeFieldShape(record: Record<string, unknown>, keys: string[]): string {
  const value = keys.map((key) => record[key]).find((candidate) => candidate !== undefined);
  if (value === undefined || value === null) return "missing";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "empty";
    return /^\d[\d,]*$/.test(trimmed) ? "digits" : `text${Math.min(trimmed.length, 999)}`;
  }
  return typeof value === "number" || typeof value === "boolean" ? typeof value : "object";
}

/** Reads one A4 checkpoint field; a SCHEMA refusal names the field and its shape. */
function checkpointField<T>(record: Record<string, unknown>, keys: string[], read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof SourceFetchError && error.code === "SCHEMA" && !error.schemaField)
      throw new SourceFetchError("SCHEMA", undefined, undefined, { schemaField: `${keys[0]}:${describeFieldShape(record, keys)}` });
    throw error;
  }
}

/**
 * A4-T1 — departure-hall checkpoint congestion (제1여객터미널, `15148225`).
 * Checkpoint waiting counts are a demand-flow proxy only; they are never
 * duty-free visitors or store traffic.
 */
export async function normalizeAirportCongestion(raw: unknown, retrievedAt: string): Promise<CanonicalAirportCongestion> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SourceFetchError("SCHEMA");
  const record = raw as Record<string, unknown>;
  const terminalKeys = ["terminalId", "terminalid"];
  const rawTerminal = checkpointField(record, terminalKeys, () => requiredString(record, terminalKeys));
  const terminal = rawTerminal === "P01" || rawTerminal === "T1" ? "T1" : null;
  if (!terminal) throw new SourceFetchError("SCHEMA", undefined, undefined, { schemaField: `terminalId:${describeFieldShape(record, terminalKeys)}` });
  const { minutes: waitTimeMinutes, raw: waitTimeRaw } = parseWaitTime(optionalString(record, ["waitTime", "waittime"]));
  const gateKeys = ["gateId", "gateid"], lengthKeys = ["waitLength", "waitlength"], timeKeys = ["occurtime", "occurTime"];
  const semanticRecord = {
    sourceId: "INCHEON_DEPARTURE_CONGESTION",
    terminal,
    zone: checkpointField(record, gateKeys, () => requiredString(record, gateKeys)),
    waitTimeMinutes,
    waitTimeRaw,
    // An empty or missing count is "not reported", never 0: the row is refused, not stored as zero.
    waitingCount: checkpointField(record, lengthKeys, () => requiredNumericString(record, lengthKeys)),
    observedAt: checkpointField(record, timeKeys, () => normalizeKstTimestamp(requiredString(record, timeKeys))),
  } as const;
  return {
    ...semanticRecord,
    recordOrigin: "LIVE",
    retrievedAt,
    freshness: "LIVE",
    schemaVersion: "airport-congestion-v1",
    qualityStatus: "VALID",
    sourceHash: await sha256(semanticRecord),
  };
}

/** Official documented A4-T2 gate IDs (departure-gate checkpoint groups). */
const A4_T2_GATE_IDS = new Set(["DG1_A", "DG1_B", "DG1_C", "DG1_D", "DG2_A", "DG2_B", "DG2_C", "DG2_D"]);
// JSON providers sometimes vary only the representation of an integer.
// Do not coerce nulls, fractions, negative counts or absence into a reported zero.
function t2WaitingCount(record: Record<string, unknown>, keys: string[]): number {
  const raw = record.waitLength ?? record.waitlength;
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) return raw;
  const digits = requiredString(record, keys);
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(digits)) throw new SourceFetchError('SCHEMA');
  const count = Number(digits.replaceAll(',', ''));
  if (!Number.isSafeInteger(count)) throw new SourceFetchError('SCHEMA');
  return count;
}

function t2ObservationTime(record: Record<string, unknown>, keys: string[]): string {
  const value = requiredString(record, keys);
  // Already normalized observations have an explicit offset. Respect it before
  // trying the provider's compact, offset-free KST form.
  if (/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    const time = Date.parse(value);
    if (!Number.isFinite(time) || !isValidKstDay(value.slice(0, 10))) throw new SourceFetchError('SCHEMA');
    return new Date(time).toISOString();
  }
  // The documented compact times are KST. Date.parse accepts impossible
  // calendar days by rolling into the following month and 24:00 as tomorrow.
  if (!/^\d{8}(?:[01]\d|2[0-3])[0-5]\d(?:[0-5]\d)?$/.test(value)) throw new SourceFetchError('SCHEMA');
  const iso = normalizeKstTimestamp(value);
  if (!isValidKstDay(iso.slice(0, 10))) throw new SourceFetchError('SCHEMA');
  return iso;
}

/**
 * A4-T2 — 출국장 혼잡도 제2여객터미널 조회 (`15161098`,
 * statusOfDepartureCongestionT2/getDepartureCongestionT2). This is a
 * genuinely separate dataset from A4-T1 (`15148225`), not a `terminalId`
 * value on the T1 endpoint. The official response's `terminalId` is always
 * `"P03"` meaning Terminal 2 — it is NOT a `gateId`. The guide's own sample
 * request using `gateId=P03` is a documented inconsistency in the official
 * doc and must never be copied; valid `gateId` values are `DG1_A..DG1_D` /
 * `DG2_A..DG2_D` (see docs/DATA_SOURCES.md). `waitTime` can be a "60+"
 * lower-bound string; see `parseWaitTime`.
 */
export async function normalizeAirportCongestionT2(raw: unknown, retrievedAt: string): Promise<CanonicalAirportCongestion> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SourceFetchError("SCHEMA");
  const record = raw as Record<string, unknown>;
  const terminalKeys = ["terminalId", "terminalid"];
  const gateKeys = ["gateId", "gateid"], lengthKeys = ["waitLength", "waitlength"], timeKeys = ["occurtime", "occurTime"];
  const rawTerminal = checkpointField(record, terminalKeys, () => requiredString(record, terminalKeys));
  if (rawTerminal !== "P03") throw new SourceFetchError("SCHEMA", undefined, undefined, { schemaField: `terminalId:${describeFieldShape(record, terminalKeys)}` });
  const zone = checkpointField(record, gateKeys, () => requiredString(record, gateKeys));
  const rawWait = record.waitTime ?? record.waittime;
  const { minutes: waitTimeMinutes, raw: waitTimeRaw } = parseWaitTime(
    typeof rawWait === "number" && Number.isSafeInteger(rawWait) && rawWait >= 0
      ? String(rawWait) : optionalString(record, ["waitTime", "waittime"]),
  );
  const semanticRecord = {
    sourceId: "INCHEON_DEPARTURE_CONGESTION_T2",
    terminal: "T2" as const,
    zone,
    waitTimeMinutes,
    waitTimeRaw,
    waitingCount: checkpointField(record, lengthKeys, () => t2WaitingCount(record, lengthKeys)),
    observedAt: checkpointField(record, timeKeys, () => t2ObservationTime(record, timeKeys)),
  } as const;
  return {
    ...semanticRecord,
    recordOrigin: "LIVE",
    retrievedAt,
    freshness: "LIVE",
    schemaVersion: "airport-congestion-t2-v1",
    // An undocumented gateId is stored honestly rather than dropped, but
    // flagged PARTIAL so it is never silently treated as fully verified.
    qualityStatus: A4_T2_GATE_IDS.has(zone) ? "VALID" : "PARTIAL",
    sourceHash: await sha256(semanticRecord),
  };
}

/** Official A5 field -> (terminal, direction, zone, isAggregate) map. V5.0 field names only; never the pre-V5.0 aliases. */
const A5_FIELDS = [
  { key: "t1dg1", terminal: "T1", direction: "departure", isAggregate: false },
  { key: "t1dg2", terminal: "T1", direction: "departure", isAggregate: false },
  { key: "t1dg3", terminal: "T1", direction: "departure", isAggregate: false },
  { key: "t1dg4", terminal: "T1", direction: "departure", isAggregate: false },
  { key: "t1dg5", terminal: "T1", direction: "departure", isAggregate: false },
  { key: "t1dg6", terminal: "T1", direction: "departure", isAggregate: false },
  { key: "t1dgsum1", terminal: "T1", direction: "departure", isAggregate: true },
  { key: "t1eg1", terminal: "T1", direction: "arrival", isAggregate: false },
  { key: "t1eg2", terminal: "T1", direction: "arrival", isAggregate: false },
  { key: "t1eg3", terminal: "T1", direction: "arrival", isAggregate: false },
  { key: "t1eg4", terminal: "T1", direction: "arrival", isAggregate: false },
  { key: "t1egsum1", terminal: "T1", direction: "arrival", isAggregate: true },
  { key: "t2dg1", terminal: "T2", direction: "departure", isAggregate: false },
  { key: "t2dg2", terminal: "T2", direction: "departure", isAggregate: false },
  // Official field is t2dgsum2 (not t2dgsum1) — do not "correct" it to look symmetrical with t1dgsum1.
  { key: "t2dgsum2", terminal: "T2", direction: "departure", isAggregate: true },
  { key: "t2eg1", terminal: "T2", direction: "arrival", isAggregate: false },
  { key: "t2eg2", terminal: "T2", direction: "arrival", isAggregate: false },
  { key: "t2egsum1", terminal: "T2", direction: "arrival", isAggregate: true },
] as const satisfies ReadonlyArray<{ key: string; terminal: "T1" | "T2"; direction: "departure" | "arrival"; isAggregate: boolean }>;

/** A finite, non-negative official numeric value; missing/negative/NaN is dropped, never coerced to 0. Explicit 0/0.0 is preserved. */
function parseA5Count(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

/**
 * A5 rows carry a reason code instead of a bare SCHEMA label.
 *
 * Production run 33344958504 normalized 46 of 50 provider rows and rejected
 * 4 with an indistinguishable "SCHEMA", which cannot say which field failed
 * or why. Reasons are fixed uppercase constants derived from the field name
 * only — provider content is never echoed — and MISSING is kept distinct
 * from TYPE so a numeric `adate`/`atime` is diagnosable without another
 * provider call. Acceptance is unchanged: exactly the non-empty strings
 * requiredString already accepted.
 */
function requiredA5String(record: Record<string, unknown>, key: "adate" | "atime"): string {
  const value = record[key];
  const field = key.toUpperCase();
  if (value === undefined || value === null) throw new SourceFetchError("SCHEMA", undefined, `A5_${field}_MISSING`);
  if (typeof value !== "string") throw new SourceFetchError("SCHEMA", undefined, `A5_${field}_TYPE`);
  if (!value.trim()) throw new SourceFetchError("SCHEMA", undefined, `A5_${field}_MISSING`);
  return value.trim();
}

/**
 * A5 `atime` is an hourly interval such as "09_10" or "23_24", not an
 * instantaneous observation. The final band of a KST day must resolve to
 * next-day 00:00, never an invalid same-day "24:00".
 *
 * The provider writes that final band as `"23_00"` — the clock wrapping past
 * midnight — as well as `"23_24"`. Production evidence (2026-08-31 diagnostic):
 * every day stored exactly 23 of 24 bands, ending at 23:00, while the
 * collector reported one `SCHEMA_A5_ATIME_END_HOUR` rejection per request.
 * Rejecting the wrap form cost the last band of every single day, which in
 * turn made `evaluateTerminalCoverage` permanently PARTIAL and hid the daily
 * total, the peak and the timeline behind "확인 불가".
 *
 * `23_00` is accepted because it is unambiguous: a band that starts at 23:00
 * and ends at hour 00 can only end at the following midnight. A `00` end hour
 * after any other start (`05_00`) stays rejected — that would be a backwards
 * or day-long interval, and inventing a meaning for it would fabricate data.
 */
function parseA5TimeBand(adate: string, atime: string): { targetDate: string; targetStartAt: string; targetEndAt: string } {
  const dateMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(adate.trim());
  if (!dateMatch) throw new SourceFetchError("SCHEMA", undefined, "A5_ADATE_FORMAT");
  const targetDate = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
  const bandMatch = /^(\d{2})_(\d{2})$/.exec(atime.trim());
  if (!bandMatch) throw new SourceFetchError("SCHEMA", undefined, "A5_ATIME_FORMAT");
  const startHour = Number(bandMatch[1]);
  const rawEndHour = Number(bandMatch[2]);
  if (!Number.isInteger(startHour) || startHour < 0 || startHour > 23) throw new SourceFetchError("SCHEMA", undefined, "A5_ATIME_START_HOUR");
  // Normalize the midnight wrap before range-checking, so the day's last band
  // is kept instead of being discarded as an out-of-range end hour.
  const endHour = rawEndHour === 0 && startHour === 23 ? 24 : rawEndHour;
  if (!Number.isInteger(endHour) || endHour < 1 || endHour > 24) throw new SourceFetchError("SCHEMA", undefined, "A5_ATIME_END_HOUR");
  const targetStartAt = `${targetDate}T${String(startHour).padStart(2, "0")}:00:00+09:00`;
  let targetEndAt: string;
  if (endHour === 24) {
    // Pure KST calendar-date arithmetic (never through a UTC instant, which
    // would silently pick the wrong calendar day near a +09:00 boundary).
    const nextDay = new Date(Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]) + 1)).toISOString().slice(0, 10);
    targetEndAt = `${nextDay}T00:00:00+09:00`;
  } else {
    targetEndAt = `${targetDate}T${String(endHour).padStart(2, "0")}:00:00+09:00`;
  }
  if (Number.isNaN(Date.parse(targetStartAt)) || Number.isNaN(Date.parse(targetEndAt))) throw new SourceFetchError("SCHEMA", undefined, "A5_TIME_BAND_UNPARSEABLE");
  return { targetDate, targetStartAt, targetEndAt };
}

export interface CanonicalAirportPassengerForecastRow {
  sourceId: string;
  recordOrigin: "FORECAST";
  terminal: "T1" | "T2";
  direction: "departure" | "arrival";
  zone: string;
  isAggregate: boolean;
  targetDate: string;
  timeBandRaw: string;
  targetStartAt: string;
  targetEndAt: string;
  expectedPassengers: number;
  retrievedAt: string;
  schemaVersion: string;
  qualityStatus: QualityStatus;
  sourceHash: string;
}

/**
 * A5 — 승객예고-출·입국장별 (`15095066`, OpenAPI 활용가이드 V5.0,
 * passgrAnncmt/getPassgrAnncmt). This is FORECAST/EXPECTED passenger data,
 * never an actual observed queue — it must never be written into
 * `airport_congestion`. One provider row bundles every T1/T2
 * departure/arrival field for one hourly `atime` band; this expands that row
 * into one canonical row per official field, tagging the provider's own
 * total fields (`t1dgsum1`, `t1egsum1`, `t2dgsum2`, `t2egsum1`) with
 * `isAggregate=true` so downstream summation can use the official total OR
 * sum components, but never both (double-count prevention).
 */
export async function normalizeAirportPassengerForecastRow(raw: unknown, retrievedAt: string): Promise<CanonicalAirportPassengerForecastRow[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SourceFetchError("SCHEMA", undefined, "A5_ROW_NOT_OBJECT");
  const record = raw as Record<string, unknown>;
  const adate = requiredA5String(record, "adate");
  const atimeRaw = requiredA5String(record, "atime");
  const { targetDate, targetStartAt, targetEndAt } = parseA5TimeBand(adate, atimeRaw);
  const results: CanonicalAirportPassengerForecastRow[] = [];
  for (const field of A5_FIELDS) {
    const expectedPassengers = parseA5Count(record[field.key]);
    // Missing or malformed/negative individual fields are dropped, not
    // fabricated as zero and not allowed to abort the whole time band.
    if (expectedPassengers === null) continue;
    const semanticRecord = {
      sourceId: "INCHEON_PASSENGER_FORECAST",
      terminal: field.terminal,
      direction: field.direction,
      zone: field.key,
      isAggregate: field.isAggregate,
      targetDate,
      timeBandRaw: atimeRaw,
      targetStartAt,
      targetEndAt,
      expectedPassengers,
    } as const;
    results.push({
      ...semanticRecord,
      recordOrigin: "FORECAST",
      retrievedAt,
      schemaVersion: "airport-passenger-forecast-v1",
      qualityStatus: "VALID",
      sourceHash: await sha256(semanticRecord),
    });
  }
  return results;
}
