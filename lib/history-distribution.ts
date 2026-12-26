import { encodeHistory, historyBudget } from './d1-history';
import { maintenanceLimits } from './d1-maintenance-guard';
import type { CloudflareD1RestDatabase } from './d1-rest';
import { decodeReceipt, receiptRecord, receiptRows, selectDay, hotDays, type Row } from './history-reader';
import { isValidKstDay, shiftKstDay } from './kst';
import { resolveDiagnosticSourceIds, DIAGNOSTIC_SOURCE_NAMES } from './production-diagnostics';

type Db = Pick<CloudflareD1RestDatabase,'prepare'|'usageSnapshot'>;
export const placement = {
  flights: 'flights', passengerForecast: 'passengerForecast',
  composition: 'flights', official: 'passengerForecast',
  usage: 'weather', collector: 'weather',
} as const;
export type Partition = keyof typeof placement;

export function historyMode(event: string | undefined, operation: string | undefined, dailyWindow = false) {
  if (event !== 'schedule' && event !== 'workflow_dispatch') throw Error('HISTORY_MAIN_ONLY');
  if (dailyWindow && (event !== 'workflow_dispatch' || operation !== 'distribute')) throw Error('HISTORY_INVALID_OPERATION');
  if (event === 'workflow_dispatch' && operation === 'retire-weather') {
    return { copy:false, retireWeather:true };
  }
  if (operation !== 'distribute' && operation !== 'inspect') throw Error('HISTORY_INVALID_OPERATION');
  const copy = operation === 'distribute';
  return { copy, retireWeather:copy && (dailyWindow || event === 'schedule') };
}

export async function checkHistoryStore(target: Db, store: typeof placement[Partition]) {
  // Require a pre-existing receipt from this exact store and an unmodified table.
  const probe = await target.prepare(`SELECT day,role FROM airport_history_v1
    WHERE day < '9999-12-31' AND day GLOB '????-??-??' AND NOT EXISTS
      (SELECT 1 FROM sqlite_master WHERE tbl_name='airport_history_v1' AND type='trigger')
    ORDER BY day DESC LIMIT 1`).all<{day:string;role:string}>();
  if (!probe.success || probe.results[0]?.role !== store || probe.meta?.rows_written !== 0 ||
      !probe.meta.size_after || probe.meta.size_after + 2_000_000 >= 420_000_000 ||
      target.usageSnapshot().unmeasuredStatements || target.usageSnapshot().rowsRead > 10000) {
    throw Error('HISTORY_STORE_UNAVAILABLE');
  }
  const key = probe.results[0].day;
  if (!isValidKstDay(key) || !await receiptRows(target,key,store)) throw Error('HISTORY_STORE_UNAVAILABLE');
}

// Use only previous UTC days as the cursor. A rerun of this job, or a
// subsequent inspection, must cover exactly the same range as the first run.
// Day range on the receipt primary key excludes operations and composition.
export async function earlierDates(flights: Db, today: string) {
  if (!isValidKstDay(today)) throw Error('HISTORY_INVALID_TARGET');
  const cutoff = shiftKstDay(today,-hotDays.flights);
  const target = await flights.prepare(`SELECT day FROM airport_history_v1
    WHERE day >= ? AND day <= ? AND role='flights' AND saved_at < ?
    ORDER BY day LIMIT 1`).bind(shiftKstDay(cutoff,-365),cutoff,today).all<{day:string}>();
  if (!target.success || target.meta?.rows_written !== 0 || flights.usageSnapshot().unmeasuredStatements ||
      flights.usageSnapshot().rowsRead > 10000) throw Error('HISTORY_READ_FAILED');
  const first = target.results[0]?.day ?? cutoff;
  if (!isValidKstDay(first) || first > cutoff) throw Error('HISTORY_INVALID_TARGET');
  const anchor = shiftKstDay(first,hotDays.flights);
  return Array.from({length:6},(_,i)=>shiftKstDay(anchor,-1-i));
}

// Spend at most one of the existing six cursors per store on missing dates.
// Ignore receipts written today so a retry visits the same keys. Rotate across
// gaps so a date without source records cannot starve other missing days.
export async function coverageDates(stores:Record<keyof typeof hotDays,Db>, today:string) {
  if (stores.flights===stores.passengerForecast) throw Error('HISTORY_INVALID_TARGET');
  const older=await earlierDates(stores.flights,today);
  const repair=new Set<string>();
  for (const role of ['flights','passengerForecast'] as const) {
    const db=stores[role], cutoff=shiftKstDay(today,-hotDays[role]);
    const result=await db.prepare(`SELECT day FROM airport_history_v1
      WHERE day BETWEEN ? AND ? AND role=? AND saved_at<? ORDER BY day LIMIT 367`)
      .bind(shiftKstDay(cutoff,-365),cutoff,role,today).all<{day:string}>();
    if (!result.success || result.meta?.rows_written!==0 || result.results.length>366 ||
        db.usageSnapshot().unmeasuredStatements || db.usageSnapshot().rowsRead>10000 ||
        result.results.some(r=>!isValidKstDay(r.day))) throw Error('HISTORY_READ_FAILED');
    const seen=new Set(result.results.map(r=>r.day));
    const start=result.results[0]?.day;
    if (!start) continue;
    const gaps:string[]=[];
    for (let i=1;i<=365;i++) {
      const day=shiftKstDay(cutoff,-i);
      if (day<=start) break;
      if (!seen.has(day)) gaps.push(shiftKstDay(today,-i));
    }
    if (gaps.length) repair.add(gaps[Math.floor(Date.parse(today)/86400000)%gaps.length]);
  }
  return [...new Set([...repair,...older])].slice(0,6);
}

// A receipt cursor alone eventually points before the airport opened its
// dataset. Probe one indexed key per calendar day, independently per role.
// Presence counts are not proof of row or reader parity.
export async function airportCoverage(primary: Db, archive: Db, role: keyof typeof hotDays, today: string) {
  if (primary === archive || !isValidKstDay(today) || !Object.hasOwn(hotDays,role)) throw Error('HISTORY_INVALID_TARGET');
  const end=shiftKstDay(today,-hotDays[role]), start=shiftKstDay(end,-365);
  const probe=role==='flights'
    ? `SELECT 1 FROM airport_flights INDEXED BY airport_flights_direction_scheduled_idx
       WHERE direction IN ('departure','arrival') AND scheduled_at >= d.day || 'T00:00:00+09:00'
       AND scheduled_at < date(d.day,'+1 day') || 'T00:00:00+09:00'`
    : `SELECT 1 FROM airport_passenger_forecast INDEXED BY airport_passenger_forecast_target_idx
       WHERE target_date=d.day`;
  const source=await primary.prepare(`WITH RECURSIVE days(day) AS (
    SELECT ? UNION ALL SELECT date(day,'+1 day') FROM days WHERE day < ? LIMIT 366
  ) SELECT day FROM days d WHERE EXISTS (${probe}) ORDER BY day LIMIT 366`)
    .bind(start,end).all<{day:string}>();
  const receipts=await archive.prepare(`SELECT day,saved_at FROM airport_history_v1
    WHERE day BETWEEN ? AND ? AND role=? ORDER BY day LIMIT 367`)
    .bind(start,end,role).all<{day:string;saved_at:string}>();
  for(const r of [source,receipts]) {
    if (!r.success || r.meta?.rows_written!==0 || !Number.isSafeInteger(r.meta.rows_read) || r.meta.rows_read!>5000 ||
        r.results.length>366 || r.results.some(x=>!isValidKstDay(x.day)||x.day<start||x.day>end)) throw Error('HISTORY_READ_FAILED');
  }
  if ([primary,archive].some(db=>db.usageSnapshot().unmeasuredStatements || db.usageSnapshot().rowsRead>10000)) {
    throw Error('HISTORY_BUDGET');
  }
  const days=source.results.map(r=>r.day);
  const saved=new Map(receipts.results.map(r=>[r.day,r.saved_at]));
  const coveredDays=days.filter(d=>saved.has(d)).length;
  // The cutoff is always checked separately. Ignore receipts written today
  // when planning work so retries cannot consume another six copy slots.
  const older=days.filter(d=>d<end);
  const gaps=older.filter(d=>!saved.has(d)||saved.get(d)!>=today);
  const selected=new Set(gaps.slice(0,6));
  if (older.length) {
    selected.add(older[0]);
    const offset=Math.floor(Date.parse(today)/86400000)*5%older.length;
    for (let i=0;i<older.length && selected.size<6;i++) selected.add(older[(offset+i)%older.length]);
  }
  return { role,start,end,firstSource:days[0]??null,lastSource:days.at(-1)??null,
    sourceDays:days.length,coveredDays,missingDays:days.length-coveredDays,receiptOnlyDays:saved.size-coveredDays,
    cursors:[...selected].slice(0,6).map(d=>shiftKstDay(d,hotDays[role])) };
}

// Reuse the existing receipt format. Namespaced keys never collide with bare
// YYYY-MM-DD keys. No schema change, new binding, or replacement of prior data.
function partition(name: Partition, today: string) {
  if (!isValidKstDay(today) || !Object.hasOwn(placement,name)) throw Error('HISTORY_INVALID_TARGET');
  if (name === 'flights' || name === 'passengerForecast') {
    const key = shiftKstDay(today, -hotDays[name]);
    return { key, ...selectDay(name,key), identity:'id' };
  }
  const day = shiftKstDay(today, name === 'composition' ? -56 : -5);
  const key = name + '/' + day;
  if (name === 'composition') return { key, args:[day], identity:'day',
    sql:'SELECT * FROM airport_daily_composition WHERE day=? LIMIT 2' };
  if (name === 'official') {
    const month = shiftKstDay(today.slice(0,7) + '-01',-1).slice(0,7);
    return { key:'official/' + month, args:[month], identity:'operation_id',
      sql:'SELECT * FROM airport_monthly_stats WHERE month=? LIMIT 3' };
  }
  if (name === 'usage') return { key, args:[day], identity:'source_id',
    sql:'SELECT * FROM operational_usage_daily WHERE day=? LIMIT 2001' };
  const ids = resolveDiagnosticSourceIds(DIAGNOSTIC_SOURCE_NAMES.join(','));
  return { key, identity:'run_id', args:[...ids, day, shiftKstDay(day,1)],
    sql:`SELECT * FROM collector_runs INDEXED BY collector_source_start_unique
      WHERE source_id IN (${ids.map(()=>'?').join(',')}) AND started_at>=? AND started_at<? LIMIT 2001` };
}

type CopyBudget = {
  usage: { rowsRead:number; rowsWritten:number } | null;
  accountBytes: number;
  utcDay: string;
  archiveWrites: number;
  remainingBytes?: number;
};

// A dry run has no grant. The only writer call site is the existing
// production-collector job, after account, target, lock and release checks.
export async function distributePartition(primary: Db, target: Db, name: Partition, today: string,
  grant?: CopyBudget) {
  if (primary === target || (grant && today > grant.utcDay)) throw Error('HISTORY_INVALID_TARGET');
  const spec = partition(name,today);
  const store = placement[name];
  const base = { name, store, key: spec.key };
  const source = await primary.prepare(spec.sql).bind(...spec.args).all<Row>();
  if (!source.success || source.meta?.rows_written !== 0 || !Number.isSafeInteger(source.meta.rows_read)
      || source.meta.rows_read! > 10000 || source.results.length > 2000 || primary.usageSnapshot().unmeasuredStatements
      || primary.usageSnapshot().rowsRead > 90000) throw Error('HISTORY_SOURCE_UNVERIFIED');
  const prior = await receiptRecord(target,spec.key,name);
  if (!source.results.length && !prior) return { ...base, status:'EMPTY', n:0 };
  const rows = source.results.map(row => {
    const id = row[spec.identity];
    if (typeof id !== 'string' || !id) throw Error('HISTORY_INVALID_ROW');
    return spec.identity === 'id' ? row : { ...row, id: spec.key + '/' + id };
  });
  const encoded = rows.length ? encodeHistory(rows) : null;
  const report = { ...base, n:rows.length, payloadBytes:encoded?.payload.length ?? 0 };
  const same = (saved: Row[]) => !!encoded && JSON.stringify(saved.map(row => encoded.keys.map(k => row[k]))) === JSON.stringify(encoded.values)
    && saved.every(row => Object.keys(row).length === encoded.keys.length);
  let marker: 'settled' | 'withdrawn' | undefined;
  if (prior) {
    const match = encoded?.sha === prior.sha && same(prior.rows);
    const status = match ? 'VERIFIED' : 'CORRECTION_REVIEW';
    if (!grant || (name !== 'flights' && name !== 'passengerForecast')) return { ...report, status };
    if (match && Date.parse(prior.savedAt) >= Date.parse(today)) return { ...report, status };
    marker = match ? 'settled' : 'withdrawn';
  } else if (!encoded || !same(await decodeReceipt({ ...encoded, role:name, n:rows.length }, name))) {
    throw Error('HISTORY_VERIFY_FAILED');
  }
  if (!grant) return { ...report, status:'DRY_RUN' };
  // Never replace a T-5 receipt. A later exact match gets a tiny proof;
  // a correction permanently vetoes that digest, even if a proof exists.
  const key = marker ? [marker,name,spec.key,prior!.sha].join('/') : spec.key;
  const existingMarker = async () => {
    const check = await target.prepare('SELECT role,n,sha,saved_at FROM airport_history_v1 WHERE day=? LIMIT 1')
      .bind(key).all<{role:string;n:number;sha:string;saved_at:string}>();
    if (!check.success || check.meta?.rows_written!==0 || !Number.isSafeInteger(check.meta.rows_read) ||
        check.meta.rows_read!>16 || target.usageSnapshot().unmeasuredStatements) throw Error('HISTORY_READ_FAILED');
    const proof=check.results[0];
    if (proof && (proof.role!==marker || proof.sha!==prior!.sha || proof.n!==prior!.rows.length ||
        !(Date.parse(proof.saved_at)>=Date.parse(today)))) throw Error('HISTORY_VERIFY_FAILED');
    return !!proof;
  };
  if (marker && await existingMarker()) return { ...report, status:marker==='settled'?'VERIFIED':'CORRECTION_REVIEW' };
  if (!historyBudget(grant.usage) || !maintenanceLimits(grant.usage,grant.accountBytes).allowCopies ||
      !Number.isSafeInteger(grant.archiveWrites) || grant.archiveWrites < 0 || grant.archiveWrites > 490 ||
      target.usageSnapshot().unmeasuredStatements) throw Error('HISTORY_BUDGET');
  // Include conservative SQLite page and key overhead. All writes share
  // one grant, including backfill. Never spend this reserve on retries.
  const bytes = (marker ? 0 : Buffer.byteLength(encoded!.payload)) + 32_768;
  if (grant.remainingBytes !== undefined) {
    if (!Number.isSafeInteger(grant.remainingBytes) || grant.remainingBytes < bytes) {
      return { ...report, status:'DEFERRED_STORAGE_RESERVE' };
    }
    grant.remainingBytes -= bytes;
  }
  await checkHistoryStore(target,store);
  const now = new Date().toISOString();
  if (!isValidKstDay(grant.utcDay) || !now.startsWith(grant.utcDay) || now.slice(11,16) >= '23:55') {
    throw Error('HISTORY_BILLING_DAY_CHANGED');
  }
  const saved = marker
    ? await target.prepare(`INSERT OR IGNORE INTO airport_history_v1(day,role,n,sha,payload,saved_at)
      SELECT ?,?,n,sha,'',? FROM airport_history_v1 WHERE day=? AND role=? AND n=? AND sha=?`)
      .bind(key,marker,now,spec.key,name,prior!.rows.length,prior!.sha).run()
    : await target.prepare(`INSERT OR IGNORE INTO airport_history_v1(day,role,n,sha,payload,saved_at)
      VALUES(?,?,?,?,?,?)`).bind(spec.key,name,rows.length,encoded!.sha,encoded!.payload,now).run();
  if (!saved.success || saved.meta?.changes !== 1 || !saved.meta.size_after || saved.meta.size_after >= 420_000_000 ||
      !Number.isSafeInteger(saved.meta.rows_written) || saved.meta.rows_written! > 10 ||
      target.usageSnapshot().unmeasuredStatements) throw Error('HISTORY_COMMIT_UNVERIFIED');
  grant.archiveWrites += saved.meta.rows_written!;
  if (marker) {
    if (!await existingMarker()) throw Error('HISTORY_VERIFY_FAILED');
    return { ...report, status:marker==='settled'?'SETTLED_VERIFIED':'CORRECTION_REVIEW' };
  }
  const proof = await receiptRows(target,spec.key,name);
  if (!proof || !same(proof)) throw Error('HISTORY_VERIFY_FAILED');
  return { ...report, status:'COPIED' };
}

// Locate one legacy issuance day by index. The candidate count is not an
// authorization to remove rows. Never return a recovery token or a raw value.
export async function weatherPreview(primary: Db, archive: Db, today: string) {
  if (!isValidKstDay(today)) throw Error('HISTORY_INVALID_TARGET');
  const first = await primary.prepare(`SELECT issued_at FROM weather_forecast INDEXED BY weather_forecast_issued_area_idx
    WHERE issued_at < ? ORDER BY issued_at LIMIT 1`).bind(shiftKstDay(today,-15)).all<{issued_at:string}>();
  if (!first.success || first.meta?.rows_written !== 0) throw Error('HISTORY_READ_FAILED');
  if (!first.results.length) return { status:'NO_BACKLOG' };
  const day = first.results[0].issued_at.slice(0,10);
  if (!isValidKstDay(day)) throw Error('HISTORY_INVALID_TARGET');
  const spec = selectDay('weather',day);
  const source = await primary.prepare(spec.sql).bind(...spec.args).all<Row>();
  if (!source.success || source.meta?.rows_written !== 0 || source.results.length > 2000 ||
      primary.usageSnapshot().unmeasuredStatements || primary.usageSnapshot().rowsRead > 90000) throw Error('HISTORY_SOURCE_UNVERIFIED');
  const proof = await receiptRows(archive,day,'weather');
  const saved = new Map(proof?.map(r => [r.id,r]));
  const parity = source.results.every(row => {
    const copy = saved.get(row.id);
    return copy && Object.keys(copy).length === Object.keys(row).length && Object.keys(row).every(k => copy[k] === row[k]);
  });
  return { status:'PREVIEW_ONLY', day, n:source.results.length, writeBound:source.results.length * 6,
    receiptCoversSource:!!proof && parity, deletionApproved:false };
}
