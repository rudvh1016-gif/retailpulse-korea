import { exhausted, type ReadGroupsResult } from './d1-read-batch';
import { hotDays, settledReceipt, type AirportRole, type Reader, type Row } from './history-reader';
import { isValidKstDay, shiftKstDay } from './kst';

export type HistoryLookup = (role: AirportRole) => Promise<Reader | undefined>;

// Bindings are optional. Staging, a rollback or a missing binding keeps the
// existing unavailable state. Never use a provider credential from a Worker.
async function lookup(role: AirportRole) {
  const { env } = await import('cloudflare:workers');
  const bindings = env as typeof env & { FLIGHTS_HISTORY_DB?: D1Database; PASSENGERS_HISTORY_DB?: D1Database };
  const { FLIGHTS_HISTORY_DB: flights, PASSENGERS_HISTORY_DB: passengers } = bindings;
  if (flights === passengers) return;
  const db = role === 'flights' ? flights : passengers;
  if (db && db !== env.DB) return db;
}

async function snapshot(role: AirportRole, day: string, now: number, load: HistoryLookup = lookup) {
  try {
    if (!isValidKstDay(day) || !Number.isFinite(now) ||
        shiftKstDay(day,hotDays[role]) > new Date(now).toISOString().slice(0,10)) return null;
    const db = await load(role);
    return db && await settledReceipt(db,role,day,now);
  } catch { return null; }
}

function flight(r: Row) {
  return { physicalFlightId:r.physical_flight_id, terminal:r.terminal, gate:r.gate,
    scheduledAt:r.scheduled_at, status:r.status, retrievedAt:r.retrieved_at };
}

// Match the board's explicit SQL projection, including its overflow sentinel.
// No internal column, compressed payload, hash or recovery token is public.
export async function flightFallback(error: unknown, day: string, now: number, load?: HistoryLookup) {
  const copy = !exhausted(error) && await snapshot('flights',day,now,load);
  if (!copy) throw error;
  const rows = copy.rows.map(r => ({ ...flight(r), flightNumber:r.flight_number, airlineCode:r.airline_code,
    airportCode:r.airport_code, direction:r.direction, aircraftSubtype:r.aircraft_subtype,
    aircraftRegNo:r.aircraft_reg_no, checkinCounter:r.checkin_counter }))
    .sort((a,b) => a.scheduledAt! < b.scheduledAt! ? -1 : a.scheduledAt! > b.scheduledAt! ? 1 :
      a.flightNumber! < b.flightNumber! ? -1 : a.flightNumber! > b.flightNumber! ? 1 : 0);
  return { basis:'COLLECTED_FLIGHT_RECORDS', dayRelation:'PAST', terminalFallbacks:{},
    flights:rows.slice(0,1200), truncated:rows.length>1200,
    retrievedAt:rows.slice(0,1201).map(row=>String(row.retrievedAt)).sort().at(-1),
    archiveFallback:{ freshness:'STALE', archivedAt:copy.archivedAt } };
}

// Successful empty days (including withdrawals), corrections, account quota
// failures and skipped statements never trigger a secondary database read.
// Restore only the selected day. Never project it onto a comparison date.
export async function recoverSummaryDay(result: ReadGroupsResult<string>, day: string, now: number,
  load?: HistoryLookup) {
  if (result.mode !== 'isolated' || result.skippedGroups.length || !result.failedGroups.length) return;
  const evidence: Partial<Record<AirportRole,string>> = {};
  const missing = (group:string) => result.failedGroups.includes(group) && !result.rows[group]?.length;
  const read = (role: AirportRole) => snapshot(role,day,now,async name => {
    if (result.statementsAttempted >= 50) return;
    const db = await (load ?? lookup)(name);
    if (db) { result.statementsAttempted++; result.roundTrips++; }
    return db;
  });
  if (missing('flightRows')) {
    const copy = await read('flights');
    const flights = copy?.rows.filter(r=>r.direction==='departure');
    if (copy && flights?.length) {
      result.rows.flightRows = flights.map(r=>({ ...flight(r), operatingFlight:r.flight_number }));
      evidence.flights = copy.archivedAt;
    }
  }
  if (missing('passengerForecastRows')) {
    const copy = await read('passengerForecast');
    const aggregates = copy?.rows.filter(r=>r.is_aggregate===1);
    if (copy && aggregates?.length && aggregates.length <= 96) {
      result.rows.passengerForecastRows = aggregates.map(r=>({
        terminal:r.terminal, direction:r.direction, isAggregate:r.is_aggregate, targetDate:r.target_date,
        timeBandRaw:r.time_band_raw, targetStartAt:r.target_start_at, targetEndAt:r.target_end_at,
        expectedPassengers:r.expected_passengers, retrievedAt:r.retrieved_at,
      })).sort((a,b)=>String(a.direction).localeCompare(String(b.direction)) ||
        String(a.targetStartAt).localeCompare(String(b.targetStartAt)) || String(a.terminal).localeCompare(String(b.terminal)));
      evidence.passengerForecast = copy.archivedAt;
    }
  }
  if (Object.keys(evidence).length) return { freshness:'STALE', day, archivedAt:evidence };
}
