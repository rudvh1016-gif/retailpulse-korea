import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { selectDay, type Row } from './history-reader';
import { isValidKstDay, shiftKstDay } from './kst';
import { archiveLimit, archiveMargin } from './d1-maintenance-guard';
import type { HistoryRole } from './d1-free-reserve';
import type { CloudflareD1RestDatabase } from './d1-rest';

type Db = Pick<CloudflareD1RestDatabase, 'prepare' | 'batch' | 'usageSnapshot'>;
const tables = { flights: 'airport_flights', passengerForecast: 'airport_passenger_forecast', weather: 'weather_forecast' };
const limit = 2000;
const schema = `CREATE TABLE IF NOT EXISTS airport_history_v1 (
  day TEXT PRIMARY KEY NOT NULL, role TEXT NOT NULL, n INTEGER NOT NULL, sha TEXT NOT NULL,
  payload TEXT NOT NULL, saved_at TEXT NOT NULL, recovery TEXT
)`;
const digest = (data: string) => createHash('sha256').update(data).digest('hex');

// Always reserve 40,000 for Seoul even if analytics lag and leave 20,000
// for live writes. Permit archive-only writes if the weather move won't fit.
export function historyBudget(usage: { rowsWritten: number; rowsRead: number } | null) {
  return !!usage && Number.isSafeInteger(usage.rowsWritten) && usage.rowsWritten >= 0 && usage.rowsWritten <= 39_500 &&
    Number.isSafeInteger(usage.rowsRead) && usage.rowsRead >= 0 && usage.rowsRead <= 3_000_000;
}

export function historyDate(role: HistoryRole, today: string) {
  return shiftKstDay(today, role === 'weather' ? -15 : -5);
}

export function encodeHistory(rows: Row[]) {
  const keys = Object.keys(rows[0]).sort();
  if (!keys.includes('id') || keys.some(k => !/^[a-z][a-z0-9_]*$/.test(k))
      || new Set(rows.map(r => r.id)).size !== rows.length
      || rows.some(row => typeof row.id !== 'string' || !row.id || keys.length !== Object.keys(row).length ||
        keys.some(k => row[k] !== null && typeof row[k] !== 'string' && !Number.isFinite(row[k])))) {
    throw Error('HISTORY_INVALID_ROW');
  }
  rows.sort((a,b) => a.id! < b.id! ? -1 : a.id === b.id ? 0 : 1);
  const values = rows.map(row => keys.map(k => row[k]));
  const raw = JSON.stringify({ keys, values });
  const payload = gzipSync(raw).toString('base64');
  if (Buffer.byteLength(raw) > 3_000_000 || payload.length > 850_000) throw Error('HISTORY_OVERSIZE');
  return { raw, payload, sha: digest(raw), keys, values };
}

export async function readHistory(db: Db, role: HistoryRole, day: string) {
  const result = await db.prepare('SELECT role,n,sha,payload,recovery FROM airport_history_v1 WHERE day=?').bind(day)
    .all<{ role: string; n: number; sha: string; payload: string; recovery: string | null }>();
  if (!result.success || result.meta?.rows_written !== 0 || result.results.length > 1) throw Error('HISTORY_READ_FAILED');
  const row = result.results[0];
  if (!row) return null;
  const raw = gunzipSync(Buffer.from(row.payload, 'base64'), { maxOutputLength: 3_000_000 }).toString();
  if (row.role !== role || digest(raw) !== row.sha || JSON.parse(raw).values.length !== row.n) throw Error('HISTORY_BAD_DIGEST');
  return { raw, count: row.n, recovery: row.recovery };
}

// A missed daily run must not strand an older issuance forever. Under the
// existing production lock, the immutable receipt also records the UTC slot.
// Never try a second deletion after a partial or ambiguous commit.
export async function scheduledWeatherDay(primary: Db, target: Db, today: string) {
  if (!isValidKstDay(today) || primary === target) throw Error('HISTORY_INVALID_TARGET');
  const due = historyDate('weather',today);
  const first = await primary.prepare(`SELECT issued_at FROM weather_forecast INDEXED BY weather_forecast_issued_area_idx
    WHERE issued_at < ? ORDER BY issued_at LIMIT 1`).bind(shiftKstDay(due,1)).all<{issued_at:string}>();
  if (!first.success || first.meta?.rows_written !== 0 || primary.usageSnapshot().unmeasuredStatements) {
    throw Error('HISTORY_READ_FAILED');
  }
  if (!first.results.length) return null;
  const oldest = first.results[0].issued_at.slice(0,10);
  if (!isValidKstDay(oldest) || oldest > due) throw Error('HISTORY_INVALID_TARGET');
  const claimed = await target.prepare(`SELECT 1 FROM airport_history_v1
    WHERE role='weather' AND saved_at>=? LIMIT 1`).bind(today).all();
  if (!claimed.success || claimed.meta?.rows_written !== 0 || target.usageSnapshot().unmeasuredStatements ||
      target.usageSnapshot().rowsRead > 5000) throw Error('HISTORY_READ_FAILED');
  if (claimed.results.length) return null;
  const retained = await readHistory(target,'weather',oldest);
  if (target.usageSnapshot().unmeasuredStatements || target.usageSnapshot().rowsRead > 5000) throw Error('HISTORY_READ_FAILED');
  if (!retained) return oldest;
  if (oldest === due) return null;

  // A receipt (including a partial or copy-only move) excludes that day forever.
  // Look up only its key, skipping runs of retained dates without fetching their
  // payloads. Never interpret a truncated receipt list as a gap.
  const remaining = 5000 - target.usageSnapshot().rowsRead;
  if (remaining < 1) throw Error('HISTORY_BUDGET');
  const receipts = await target.prepare(`SELECT day,role FROM airport_history_v1
    WHERE day > ? AND day <= ? ORDER BY day LIMIT ?`).bind(oldest,due,remaining).all<{day:string;role:string}>();
  if (!receipts.success || receipts.meta?.rows_written !== 0 || target.usageSnapshot().unmeasuredStatements ||
      target.usageSnapshot().rowsRead > 5000) throw Error('HISTORY_READ_FAILED');
  if (receipts.results.length >= remaining) throw Error('HISTORY_BUDGET');
  const gaps: [string,string][] = [];
  let from = shiftKstDay(oldest,1);
  for (const { day,role } of receipts.results) {
    if (role !== 'weather' || !isValidKstDay(day) || day < from || day > due) throw Error('HISTORY_INVALID_TARGET');
    if (day > from) gaps.push([from,day]);
    from = shiftKstDay(day,1);
  }
  if (from <= due) gaps.push([from,shiftKstDay(due,1)]);
  if (!gaps.length) return null;
  // One indexed first-row lookup per uncovered interval. An interval with no
  // source records contributes NULL, so a later backlog is still reachable.
  const next = await primary.prepare(`SELECT MIN((
    SELECT issued_at FROM weather_forecast INDEXED BY weather_forecast_issued_area_idx
    WHERE issued_at >= json_extract(g.value,'$[0]') AND issued_at < json_extract(g.value,'$[1]')
    ORDER BY issued_at LIMIT 1
  )) AS issued_at FROM json_each(?) g`).bind(JSON.stringify(gaps)).all<{issued_at:string|null}>();
  if (!next.success || next.meta?.rows_written !== 0 || next.results.length !== 1 ||
      primary.usageSnapshot().unmeasuredStatements || primary.usageSnapshot().rowsRead > 90_000) throw Error('HISTORY_READ_FAILED');
  if (next.results[0].issued_at === null) return null;
  const candidate = next.results[0].issued_at.slice(0,10);
  if (!isValidKstDay(candidate) || !gaps.some(([start,end]) => start <= candidate && candidate < end)) {
    throw Error('HISTORY_INVALID_TARGET');
  }
  return candidate;
}

export async function storeDay(primary: Db, target: Db, role: HistoryRole, today: string, bookmark?: string, moveBudget = 0, catchUpDay?: string) {
  if (!isValidKstDay(today) || primary === target || !Object.hasOwn(tables,role)) throw Error('HISTORY_INVALID_TARGET');
  // The same KST date is used for all retries on a given UTC billing day.
  const due = historyDate(role,today);
  if (catchUpDay !== undefined && (role !== 'weather' || !bookmark ||
      !isValidKstDay(catchUpDay) || catchUpDay > due)) throw Error('HISTORY_INVALID_TARGET');
  const day = catchUpDay ?? due;
  const spec = selectDay(role, day);
  const source = await primary.prepare(spec.sql).bind(...spec.args).all<Row>();
  if (!source.success || source.meta?.rows_written !== 0 || !Number.isSafeInteger(source.meta?.rows_read) ||
    source.meta!.rows_read! > 10_000 || source.results.length > limit) throw Error('HISTORY_SOURCE_UNVERIFIED');
  const n = source.results.length;
  if (!n) return { role, day, n, moved: 0, status: 'NO_SOURCE_ROWS' };
  const encoded = encodeHistory(source.results);
  const setup = await target.prepare(schema).run();
  if (!setup.success || !setup.meta?.size_after || setup.meta.size_after + archiveMargin >= archiveLimit
    || target.usageSnapshot().unmeasuredStatements) throw Error('HISTORY_ARCHIVE_FULL');
  const prior = await readHistory(target,role,day);
  if (prior) {
    // A previous run may have retained the newest issuance in a single
    // area. A replay may verify that subset, but it must never delete it.
    if (role === 'weather' && prior.count > n) {
      const receipt = JSON.parse(prior.raw);
      const saved = new Set(receipt.values.map((row: unknown[]) => JSON.stringify(row)));
      if (JSON.stringify(receipt.keys) === JSON.stringify(encoded.keys) &&
          encoded.values.every(row => saved.has(JSON.stringify(row)))) {
        return { role, day, n, moved: 0, status: 'RETAINED_SUBSET' };
      }
    }
    if (prior.raw !== encoded.raw) throw Error('HISTORY_SOURCE_CHANGED');
    return { role, day, n, moved: 0, status: 'ALREADY_VERIFIED' };
  }
  // Never replace an earlier receipt. Re-read and decompress the committed value.
  const save = await target.prepare(`INSERT OR IGNORE INTO airport_history_v1(day,role,n,sha,payload,saved_at,recovery)
    VALUES(?,?,?,?,?,?,?)`).bind(day,role,n,encoded.sha,encoded.payload,new Date().toISOString(),bookmark ?? null).run();
  const proof = await readHistory(target,role,day);
  if (target.usageSnapshot().unmeasuredStatements || primary.usageSnapshot().unmeasuredStatements ||
      !save.success || !save.meta?.size_after || save.meta.size_after >= archiveLimit || proof?.raw !== encoded.raw || proof.count !== n) throw Error('HISTORY_VERIFY_FAILED');
  // Airport rows are still served through the date picker and historical comparisons.
  // Only expired weather can leave primary. Never modify the immutable forecast ledger.
  if (role !== 'weather' || !bookmark || proof.recovery !== bookmark || save.meta?.changes !== 1) {
    return { role, day, n, moved: 0, status: 'VERIFIED' };
  }
  if (!Number.isSafeInteger(moveBudget) || moveBudget < n * 6) {
    return { role, day, n, moved: 0, status: 'VERIFIED_COPY_ONLY' };
  }
  const structure = await primary.prepare(`SELECT type,tbl_name,sql FROM sqlite_master
    WHERE tbl_name='weather_forecast' OR (type='table' AND lower(sql) LIKE '%references%weather_forecast%')`)
    .all<{type:string;tbl_name:string;sql:string}>();
  if (!structure.success || structure.results.some(r => r.type === 'trigger' || r.tbl_name !== 'weather_forecast')
    || !structure.results.some(r => r.type === 'table') || structure.results.filter(r => r.type === 'index').length > 4) {
    throw Error('HISTORY_UNSAFE_SCHEMA');
  }
  // Compare every column in the DELETE itself, including NULLs. The newest
  // issuance in each area is pinned even when a provider has gone offline.
  if (primary.usageSnapshot().unmeasuredStatements || target.usageSnapshot().rowsWritten > 150) {
    throw Error('HISTORY_BUDGET');
  }
  const fields = encoded.keys.map((key,i) => `w."${key}" IS json_extract(j.value,'$[${i}]')`).join(' AND ');
  const id = encoded.keys.indexOf('id');
  const sql = `DELETE FROM weather_forecast WHERE rowid IN (
    SELECT w.rowid FROM json_each(?) AS j CROSS JOIN weather_forecast w
    WHERE w.id=json_extract(j.value,'$[${id}]') AND ${fields}
    AND substr(w.id,1,3) <> 'w1:'
    AND w.target_at < ?
    AND w.issued_at < (SELECT MAX(l.issued_at) FROM weather_forecast l WHERE l.area=w.area)
  )`;
  const parts = [];
  for (let i=0; i<n; i+=50) parts.push(primary.prepare(sql).bind(JSON.stringify(encoded.values.slice(i,i+50)),today));
  const result = await primary.batch(parts);
  if (result.length !== parts.length || result.some(r => !r.success || !Number.isSafeInteger(r.meta?.changes)
    || !Number.isSafeInteger(r.meta?.rows_written))) throw Error('HISTORY_MOVE_UNVERIFIED');
  const moved = result.reduce((sum,r) => sum + r.meta!.changes!,0);
  if (moved > n || result.reduce((sum,r) => sum + r.meta!.rows_written!,0) > n*6) throw Error('HISTORY_BUDGET');
  return { role, day, n, moved, status: moved === n ? 'MOVED' : 'PARTIAL_RETAINED' };
}
