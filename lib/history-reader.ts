import { isValidKstDay, kstDayBounds, shiftKstDay } from './kst';
import type { HistoryRole } from './d1-free-reserve';

export type Row = Record<string, string | number | null>;
export type Reader = {
  prepare(sql:string): { bind(...values:unknown[]): Pick<D1PreparedStatement,'all'> };
};
export type AirportRole = Exclude<HistoryRole, 'weather'>;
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

export async function receiptRecord(db: Reader, key: string, role: string) {
  const r = await db.prepare('SELECT role,n,sha,payload,saved_at FROM airport_history_v1 WHERE day=?')
    .bind(key).all<Receipt & {saved_at:string}>();
  if (!r.success || !r.results || r.results.length > 1 || r.meta?.rows_written !== 0 ||
      !Number.isSafeInteger(r.meta.rows_read) || r.meta.rows_read! > 16) throw Error('HISTORY_READ_FAILED');
  const record=r.results[0];
  return record ? {rows:await decodeReceipt(record,role), savedAt:record.saved_at, sha:record.sha} : null;
}

export async function receiptRows(db: Reader, key: string, role: string) {
  return (await receiptRecord(db,key,role))?.rows ?? null;
}

// Serving errors only. A successful empty primary day can mean a withdrawal.
// A T-5 snapshot needs a later byte-for-byte primary match. A detected
// withdrawal or correction vetoes the original and its proof permanently.
export async function settledReceipt(db: Reader, role: AirportRole, day: string, now: number) {
  if (!isValidKstDay(day) || !Number.isFinite(now) || !Object.hasOwn(hotDays, role)) return null;
  const eligible = Date.parse(shiftKstDay(day, hotDays[role]) + 'T00:00:00Z');
  if (now < eligible) return null;
  const result = await db.prepare(`SELECT a.day,a.role,a.n,a.sha,a.payload,a.saved_at,p.saved_at AS confirmed_at
    FROM airport_history_v1 a LEFT JOIN airport_history_v1 p
      ON p.day='settled/'||a.role||'/'||a.day||'/'||a.sha AND p.role='settled' AND p.n=a.n AND p.sha=a.sha
    WHERE a.day=? AND a.role=? AND NOT EXISTS (SELECT 1 FROM airport_history_v1 v
      WHERE v.day='withdrawn/'||a.role||'/'||a.day||'/'||a.sha) LIMIT 1`)
    .bind(day,role).all<Receipt & {day:string;saved_at:string;confirmed_at?:string}>();
  const copy = result.results?.[0];
  if (!result.success || result.results?.length !== 1 || !copy || copy.day !== day ||
      result.meta?.rows_written !== 0 || !Number.isSafeInteger(result.meta.rows_read) ||
      result.meta.rows_read! < 1 || result.meta.rows_read! > 16) return null;
  const saved = Date.parse(copy.saved_at);
  const confirmed = Date.parse(copy.confirmed_at ?? copy.saved_at);
  if (!Number.isFinite(saved) || !Number.isFinite(confirmed) || confirmed < saved || confirmed < eligible || confirmed > now) return null;
  const rows = await decodeReceipt(copy,role);
  const valid = rows.every(r => {
    const stamp = typeof r.retrieved_at === 'string' ? Date.parse(r.retrieved_at) : NaN;
    if (!Number.isFinite(stamp) || stamp > saved || !['departure','arrival'].includes(String(r.direction))) return false;
    if (role === 'flights') return typeof r.flight_number === 'string' && !!r.flight_number &&
      typeof r.scheduled_at === 'string' && r.scheduled_at.startsWith(day + 'T') &&
      Number.isFinite(Date.parse(r.scheduled_at)) && r.scheduled_at.endsWith('+09:00');
    return r.target_date === day && (r.is_aggregate === 0 || r.is_aggregate === 1) &&
      (r.terminal === 'T1' || r.terminal === 'T2') && typeof r.zone === 'string' &&
      typeof r.time_band_raw === 'string' && typeof r.target_start_at === 'string' &&
      typeof r.target_end_at === 'string' && Date.parse(r.target_start_at) < Date.parse(r.target_end_at) &&
      typeof r.expected_passengers === 'number' && r.expected_passengers >= 0;
  });
  return valid ? { rows, archivedAt: copy.saved_at } : null;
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
