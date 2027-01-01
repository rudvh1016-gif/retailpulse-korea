import {
  dutyFreeSources, kstExchangeDate, nextKstExchangeMidnight, shiftExchangeDate, verifiedDutyFreeObservation,
  type DutyFreeAttemptStatus, type DutyFreeExchangeSnapshot,
} from './duty-free-exchange';

type Store = Pick<D1Database, 'prepare' | 'batch'>;
type Reference = {day: string; publication: string; calculated: number};
type Stored = {
  status: DutyFreeAttemptStatus | null; attempt_at: string | null; next_due_at: string | null; error_code: string | null;
  service_date_kst: string | null; publication_date_kst: string | null; krw_per_unit: number | null;
  first_verified_at: string | null;
};

const HOUR = 3_600_000;
const LEASE = 120_000;
function retryDelay(now: Date) {
  const start = nextKstExchangeMidnight(now.getTime()) - 24 * HOUR;
  return now.getTime() - start < HOUR ? 15 * 60_000 : HOUR;
}

// Record the next eligible attempt before HTTP, including when a runner dies mid-download.
export async function claimDutyFreeEximAttempt(db: Store, now: Date, leaseId: string) {
  const at = now.toISOString(), day = kstExchangeDate(now.getTime());
  const result = await db.prepare(`INSERT INTO duty_free_exim_attempt
    (id,attempt_at,status,next_due_at,lease_id,lease_until)
    SELECT 1,?,'RUNNING',?,?,?
    WHERE NOT EXISTS (SELECT 1 FROM duty_free_exim_daily WHERE service_date_kst=?)
    ON CONFLICT(id) DO UPDATE SET attempt_at=excluded.attempt_at,status='RUNNING',error_code=NULL,
      next_due_at=excluded.next_due_at,lease_id=excluded.lease_id,lease_until=excluded.lease_until
    WHERE duty_free_exim_attempt.next_due_at<=? AND duty_free_exim_attempt.lease_until<=?`)
    .bind(at,new Date(now.getTime()+retryDelay(now)).toISOString(),leaseId,
      new Date(now.getTime()+LEASE).toISOString(),day,at,at).run();
  if (!result.success || typeof result.meta?.changes !== 'number') throw Error('D1_CLAIM_UNMEASURED');
  return result.meta.changes === 1;
}

// A late runner cannot replace a verified rate or finish a newer runner's lease.
export async function saveDutyFreeEximSuccess(db: Store, ref: Reference, now: Date, leaseId: string) {
  const at = now.toISOString();
  if (ref.day !== kstExchangeDate(now.getTime())) throw Error('EXIM_DATE_ROLLOVER');
  const next = new Date(nextKstExchangeMidnight(now.getTime())).toISOString();
  const results = await db.batch([
    db.prepare(`INSERT INTO duty_free_exim_daily
      (service_date_kst,publication_date_kst,krw_per_unit,first_verified_at)
      SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM duty_free_exim_attempt
        WHERE id=1 AND lease_id=? AND lease_until>? AND date(attempt_at,'+9 hours')=?)
      ON CONFLICT(service_date_kst) DO NOTHING`)
      .bind(ref.day,ref.publication,ref.calculated,at,leaseId,at,ref.day),
    db.prepare(`UPDATE duty_free_exim_attempt SET status='SUCCESS',next_due_at=?,error_code=NULL,
      lease_id=NULL,lease_until='' WHERE id=1 AND lease_id=? AND EXISTS
      (SELECT 1 FROM duty_free_exim_daily WHERE service_date_kst=? AND first_verified_at=?)`)
      .bind(next,leaseId,ref.day,at),
  ]);
  if (results.length !== 2 || results.some(r=>!r.success || typeof r.meta?.changes !== 'number')) throw Error('D1_SAVE_FAILED');
  return results[0].meta?.changes === 1 && results[1].meta?.changes === 1;
}

export async function saveDutyFreeEximFailure(
  db: Store, now: Date, leaseId: string, code: string, blocked: boolean, retryAfterAt: string | null,
) {
  if (!/^[A-Z0-9_]{1,64}$/.test(code)) throw Error('INVALID_ERROR_CODE');
  const delay = blocked ? 24*HOUR : code==='HTTP_429' ? HOUR : code==='EXIM_DATE_ROLLOVER' ? 0 : retryDelay(now);
  const next = new Date(Math.max(now.getTime()+delay,retryAfterAt ? Date.parse(retryAfterAt) : 0)).toISOString();
  const result = await db.prepare(`UPDATE duty_free_exim_attempt SET status=?,error_code=?,next_due_at=?,
    lease_id=NULL,lease_until='' WHERE id=1 AND lease_id=?`)
    .bind(blocked?'BLOCKED':'ERROR',code,next,leaseId).run();
  if (!result.success) throw Error('D1_FAILURE_SAVE_FAILED');
  return result.meta?.changes === 1;
}

export function unavailableDutyFreeEximSnapshot(now: Date): DutyFreeExchangeSnapshot {
  return {
    mode:'duty-free-exchange',collectionMode:'AUTOMATED',generatedAt:now.toISOString(),
    todayKst:kstExchangeDate(now.getTime())!,
    sources:[{vendor:'koreaexim',observation:null,observations:[],lastAttemptAt:null,
      lastAttemptStatus:'NEVER',errorCode:'STORAGE_UNAVAILABLE',nextAttemptAt:null}],
  };
}

// One indexed read. Missing today may expose yesterday under its own date only.
export async function readDutyFreeEximSnapshot(db: Pick<D1Database,'prepare'>, now: Date): Promise<DutyFreeExchangeSnapshot> {
  const snapshot = unavailableDutyFreeEximSnapshot(now);
  const query = await db.prepare(`SELECT a.status,a.attempt_at,a.next_due_at,a.error_code,
    d.service_date_kst,d.publication_date_kst,d.krw_per_unit,d.first_verified_at
    FROM (SELECT 1 AS id) AS anchor LEFT JOIN duty_free_exim_attempt a ON a.id=anchor.id
    LEFT JOIN duty_free_exim_daily d ON d.service_date_kst BETWEEN ? AND ?
    ORDER BY d.service_date_kst DESC LIMIT 2`)
    .bind(shiftExchangeDate(snapshot.todayKst,-1),snapshot.todayKst).all<Stored>();
  if (!query.success) throw Error('D1_READ_FAILED');
  const rows = query.results ?? [], attempt = rows[0];
  const observations = rows.flatMap(row=>{
    const observation = verifiedDutyFreeObservation({
      vendor:'koreaexim',currency:'USD',scope:'DUTY_FREE_REFERENCE',sourceUrl:dutyFreeSources.koreaexim,
      verified:true,serviceDateKst:row.service_date_kst,publicationDateKst:row.publication_date_kst,
      krwPerUnit:row.krw_per_unit,verifiedAt:row.first_verified_at,dateEvidence:'PREVIOUS_PUBLICATION',
    },now.getTime());
    return observation ? [observation] : [];
  });
  const time = (value: string | null)=>value && Number.isFinite(Date.parse(value)) ? value : null;
  snapshot.sources[0] = {
    vendor:'koreaexim',observation:observations[0]??null,observations,
    lastAttemptAt:time(attempt?.attempt_at),lastAttemptStatus:attempt?.status??'NEVER',
    errorCode:attempt?.error_code && /^[A-Z0-9_]{1,64}$/.test(attempt.error_code) ? attempt.error_code : null,
    nextAttemptAt:time(attempt?.next_due_at),
  };
  return snapshot;
}
