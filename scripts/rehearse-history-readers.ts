// The raw records never leave this process. Run the actual read functions on
// live data and restored receipts without changing a public binding.
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { readFlightsForDate } from '../app/api/live/flights/route';
import { readPassengerReferenceMonth } from '../lib/passenger-reference-month';
import { summarizePassengerForecast, type AirportForecastAggregateRow } from '../lib/airport-today-summary';
import type { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { hotDays, receiptRows, selectDay, type Row } from '../lib/history-reader';
import { isValidKstDay, shiftKstDay } from '../lib/kst';

type Db = Pick<CloudflareD1RestDatabase,'prepare'|'usageSnapshot'>;
type Role = keyof typeof hotDays;
type Client = Pick<D1Database,'prepare'>;
const counts = () => ({ matched:0, empty:0, missing:0, changed:0 });

function restore(local: DatabaseSync, role: Role, rows: Row[]) {
  const table = role === 'flights' ? 'airport_flights' : 'airport_passenger_forecast';
  const keys = Object.keys(rows[0]);
  if (keys.some(k => !/^[a-z][a-z0-9_]*$/.test(k))) throw Error('HISTORY_INVALID_ROW');
  const columns = keys.map(k => '"'+k+'"').join(',');
  local.exec('CREATE TABLE IF NOT EXISTS '+table+' ('+columns+')');
  const insert = local.prepare('INSERT INTO '+table+' ('+columns+') VALUES ('+keys.map(()=>'?').join(',')+')');
  for (const row of rows) insert.run(...keys.map(k=>row[k]));
}

function passengerSummary(rows:Row[],day:string) {
  const entries = rows.map(r => ({
    terminal:r.terminal, direction:r.direction, isAggregate:r.is_aggregate, targetDate:r.target_date,
    timeBandRaw:r.time_band_raw, targetStartAt:r.target_start_at, targetEndAt:r.target_end_at,
    expectedPassengers:r.expected_passengers, retrievedAt:r.retrieved_at,
  })) as AirportForecastAggregateRow[];
  return (['departure','arrival'] as const).map(direction=>summarizePassengerForecast(entries,day,direction));
}

export async function rehearseReaders(primary:Db, stores:Record<Role,Db>, dates:string[] | Record<Role,string[]>) {
  const selected=Array.isArray(dates)?{flights:dates,passengerForecast:dates}:dates;
  const today=selected.flights[0];
  for (const range of [selected.flights,selected.passengerForecast]) {
    if (!range.length || range[0]!==today || range.length>7 || new Set(range).size!==range.length ||
        !range.every(day=>isValidKstDay(day)&&day<=today)) throw Error('HISTORY_RANGE');
  }
  // An automatic run may have already moved verified expired weather.
  // Reader rehearsal itself must never write a row.
  const baseline=primary.usageSnapshot().rowsWritten;
  const local = new DatabaseSync(':memory:');
  const result = { flights:counts(), passengerForecast:counts(), months:0 };
  const passengers = new Set<string>();
  const checkBudget = () => {
    const usage = primary.usageSnapshot();
    if (usage.rowsRead > 90_000 || usage.rowsWritten!==baseline || usage.unmeasuredStatements) throw Error('HISTORY_BUDGET');
  };
  try {
    // Use the same SQL and LIMIT as the live flight lookup. For a monthly
    // comparison only replace days proven equal above. Other days and transfer
    // references are still read from primary.
    const replay = {prepare:(sql:string)=>({bind:(...params:string[])=>({all:async()=>{
      if (sql.includes('FROM airport_flights')) return {success:true,results:local.prepare(sql).all(...params)};
      if (!sql.includes('FROM airport_passenger_forecast') && !sql.includes('FROM airport_transfer_forecast')) {
        throw Error('HISTORY_INVALID_READER');
      }
      const live = await primary.prepare(sql).bind(...params).all<AirportForecastAggregateRow>();
      checkBudget();
      if (!live.success || sql.includes('FROM airport_transfer_forecast')) return live;
      if (live.results.length >= 1601) throw Error('HISTORY_RANGE');
      const other = live.results.filter(row=>!passengers.has(row.targetDate));
      const restored = local.prepare(sql).all(...params);
      return {success:true,results:[...other,...restored]};
    }})})} as unknown as Client;
    for (const role of ['flights','passengerForecast'] as const) {
      for (const cursor of selected[role]) {
        const day=shiftKstDay(cursor,-hotDays[role]);
        const spec=selectDay(role,day);
        const source=await primary.prepare(spec.sql).bind(...spec.args).all<Row>();
        checkBudget();
        if (!source.success || source.meta?.rows_written !== 0 || source.results.length > 2000 ||
            !Number.isSafeInteger(source.meta.rows_read) || source.meta.rows_read! > 10000) throw Error('HISTORY_READ_FAILED');
        const saved=await receiptRows(stores[role],day,role);
        if (!saved) {
          result[role][source.results.length?'missing':'empty']++;
          continue;
        }
        const byId=new Map(saved.map(row=>[row.id,row]));
        if (source.results.length !== saved.length || !source.results.every(row=>isDeepStrictEqual(row,byId.get(row.id)))) {
          result[role].changed++;
          continue;
        }
        restore(local,role,saved);
        if (role==='flights') {
          const live=await readFlightsForDate(primary as unknown as Client,day,today);
          checkBudget();
          const restored=await readFlightsForDate(replay,day,today);
          // SQLite result rows have null prototypes. Compare their wire values.
          if (!isDeepStrictEqual(JSON.parse(JSON.stringify(live)),JSON.parse(JSON.stringify(restored)))) {
            throw Error('HISTORY_SEARCH_PARITY');
          }
        } else {
          if (!isDeepStrictEqual(passengerSummary(source.results,day),passengerSummary(saved,day))) {
            throw Error('HISTORY_PASSENGER_PARITY');
          }
          passengers.add(day);
        }
        result[role].matched++;
      }
    }
    for (const month of [...new Set([...passengers].map(d=>d.slice(0,7)))].slice(0,2)) {
      const live=await readPassengerReferenceMonth(primary as unknown as Client,month);
      checkBudget();
      const restored=await readPassengerReferenceMonth(replay,month);
      if (!isDeepStrictEqual(live,restored)) throw Error('HISTORY_MONTH_PARITY');
      result.months++;
    }
    return result;
  } finally { local.close(); }
}
