import { isValidKstDay, kstDayBounds, shiftKstDay } from './kst';
import type { HistoryRole } from './d1-free-reserve';

export type Row = Record<string, string | number | null>;
export type Reader = {
  prepare(sql:string): { bind(...values:unknown[]): Pick<D1PreparedStatement,'all'> };
};
type AirportRole = Exclude<HistoryRole, 'weather'>;
export const hotDays = { flights: 56, passengerForecast: 90 } as const;

export function selectDay(role: HistoryRole, day: string) {
  const { startAt, endAt } = kstDayBounds(day);
  if (role === 'passengerForecast') return {
    sql: 'SELECT * FROM airport_passenger_forecast INDEXED BY airport_passenger_forecast_target_idx WHERE target_date = ? LIMIT 2001',
    args: [day],
  };
  if (role === 'flights') return {
    sql: "SELECT * FROM airport_flights INDEXED BY airport_flights_direction_scheduled_idx WHERE direction IN ('departure','arrival') AND scheduled_at >= ? AND scheduled_at < ? LIMIT 2001",
    args: [startAt, endAt],
  };
  return {
    sql: 'SELECT * FROM weather_forecast INDEXED BY weather_forecast_issued_area_idx WHERE issued_at >= ? AND issued_at < ? LIMIT 2001',
    args: [startAt, endAt],
  };
}

interface Receipt { role: string; n: number; sha: string; payload: string }

// Worker-compatible decoder. Bound compressed and expanded sizes before parsing.
// No node:zlib, Buffer or archive recovery tokens on the serving path.
export async function decodeReceipt(row: Receipt, role: string): Promise<Row[]> {
  if (row.role !== role || !Number.isSafeInteger(row.n) || row.n < 1 || row.n > 2000 ||
      row.payload.length > 850_000) throw Error('HISTORY_BAD_HEADER');
  const bytes = Uint8Array.from(atob(row.payload), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const output = new Uint8Array(3_000_000);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length + length > output.length) throw Error('HISTORY_OVERSIZE');
      output.set(value, length);
      length += value.length;
    }
  } finally {
    await reader.cancel();
  }
  const data = output.subarray(0, length);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  if (Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') !== row.sha) throw Error('HISTORY_BAD_DIGEST');
  const { keys, values } = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(data));
  if (!Array.isArray(keys) || !keys.includes('id') || keys.length !== new Set(keys).size ||
      keys.some(k => typeof k !== 'string' || !/^[a-z][a-z0-9_]*$/.test(k)) ||
      !Array.isArray(values) || values.length !== row.n) throw Error('HISTORY_BAD_SHAPE');
  const ids = new Set<string>();
  return values.map((v: unknown) => {
    if (!Array.isArray(v) || v.length !== keys.length ||
        v.some(x => x !== null && typeof x !== 'string' && !Number.isFinite(x))) throw Error('HISTORY_INVALID_ROW');
    const record = Object.fromEntries(keys.map((k,i) => [k,v[i]]));
    if (!record.id || typeof record.id !== 'string' || ids.has(record.id)) throw Error('HISTORY_INVALID_ID');
    ids.add(record.id);
    return record;
  });
}

export async function receiptRows(db: Reader, key: string, role: string) {
  const r = await db.prepare('SELECT role,n,sha,payload FROM airport_history_v1 WHERE day=?').bind(key).all<Receipt>();
  if (!r.success || !r.results || r.results.length > 1 || r.meta?.rows_written !== 0 ||
      !Number.isSafeInteger(r.meta.rows_read) || r.meta.rows_read! > 16) throw Error('HISTORY_READ_FAILED');
  return r.results.length ? decodeReceipt(r.results[0], role) : null;
}

// Shadow only: primary remains authoritative for corrections, missing receipts,
// withdrawn rows and malformed archives. Compare all columns, not just row counts.
// Stream one date at a time to bound memory for cross-month comparisons.
export async function* compareRange(primary: Reader, archive: Reader, role: AirportRole,
  start: string, end: string, today: string, verifyHot = false) {
  if (![start,end,today].every(isValidKstDay) || start > end || end > today ||
      end > shiftKstDay(start,30) || !Object.hasOwn(hotDays, role)) throw Error('HISTORY_RANGE');
  const cutoff = shiftKstDay(today,-hotDays[role]);
  let reads = 0;
  for (let day = start; day <= end; day = shiftKstDay(day,1)) {
    const spec = selectDay(role,day);
    const source = await primary.prepare(spec.sql).bind(...spec.args).all<Row>();
    if (!source.success || !source.results || source.results.length > 2000 || source.meta?.rows_written !== 0 ||
        !Number.isSafeInteger(source.meta.rows_read) || source.meta.rows_read! > 10000 ||
        (reads += source.meta.rows_read!) > 90000) throw Error('HISTORY_SOURCE_UNVERIFIED');
    const rows = source.results;
    if (day > cutoff && !verifyHot) {
      yield { day, rows, status: 'HOT' };
      continue;
    }
    let saved;
    try { saved = await receiptRows(archive,day,role); }
    catch { yield { day, rows, status: 'INVALID_ARCHIVE' }; continue; }
    if (!saved) { yield { day, rows, status: 'MISSING' }; continue; }
    const byId = new Map(saved.map(r => [r.id,r]));
    const parity = rows.length === saved.length && rows.every(r => {
      const copy = byId.get(r.id);
      return copy && Object.keys(copy).length === Object.keys(r).length && Object.keys(r).every(k => copy[k] === r[k]);
    });
    yield { day, rows: parity ? rows.map(r => byId.get(r.id)!) : rows, status: parity ? 'MATCH' : 'CORRECTED' };
  }
}
