/** Move the *second* page-one request only. The original admission stays open,
 * with its unique cross-day lock, until the final verdict. No new admission. */
import type { OperationalMemory } from './operational-memory';
import type { ProductionSourceResult } from './production-runner';
import { A1_SOURCE, A1_RECOVERY_WORKFLOW } from './airport-midnight-recovery';
import { initialA1ConnectTimeout } from './airport-recovery-protection';
import { kstDayOf } from './kst';

export const WAITING = 'A1_CONNECT_RETRY_RESERVED';
export const SETTLE = 'A1_CONNECT_SETTLEMENT_ONLY';
const READY = 'A1_CONNECT_RETRY_READY';
const RECEIPTED = `mode='CONTROLLED' AND completed_at IS NULL AND verified=0
  AND scheduled_slot='00:07' AND operation='REDISPATCH_SAME_WORKFLOW'
  AND failure_class='MISSED_RUN' AND contract_version='airport-v1'
  AND EXISTS(SELECT 1 FROM operational_incident_events e
    WHERE e.event_id=a.fingerprint||'|RECOVERY_STARTED|'||substr(a.attempt_id,length(a.execution_id)+2)||'-receipt'
    AND e.fingerprint=a.fingerprint AND e.source_id=a.source_id AND e.logical_job=a.logical_job
    AND e.kind='RECOVERY_STARTED' AND e.run_id=substr(a.attempt_id,length(a.execution_id)+2)||'-receipt')`;

export async function deferConnection(memory: OperationalMemory, attempt: string, result: ProductionSourceResult) {
  if (result.status !== 'ERROR' || result.providerRequests !== 1 || result.records !== 0 ||
      result.trackedToday !== 0 || result.pagesFetched !== 0 || result.executionUncertain !== false ||
      !result.a1ReservationId || !initialA1ConnectTimeout(result.detail)) return false;
  // A measured first request must also have settled in the ordinary shared ledger.
  const update = await memory.db.prepare(`UPDATE operational_recovery_attempts AS a
    SET outcome=?,provider_requests=1 WHERE attempt_id=? AND source_id=? AND logical_job=?
    AND outcome='RECOVERY_STARTED' AND provider_requests IS NULL AND ${RECEIPTED}
    AND EXISTS(SELECT 1 FROM collector_runs WHERE run_id=? AND source_id='INCHEON_FLIGHT_REQUEST_BUDGET'
      AND status='SETTLED' AND records_read=1 AND records_written=0)
    AND EXISTS(SELECT 1 FROM source_health WHERE source_id=a.source_id AND status='ERROR' AND detail=?)`)
    .bind(READY,attempt,A1_SOURCE,A1_RECOVERY_WORKFLOW,result.a1ReservationId,result.detail).run();
  return update.success && update.meta?.changes===1;
}

export type Handoff = { attemptId:string; day:string; started:string; runId:string };
export async function readHandoff(memory: OperationalMemory): Promise<Handoff | null> {
  const row = await memory.db.prepare(`SELECT attempt_id AS attemptId, target_date AS day, started_at AS started,
    substr(attempt_id,length(execution_id)+2) AS runId FROM operational_recovery_attempts a
    WHERE source_id=? AND logical_job=? AND outcome=? AND provider_requests=1 AND ${RECEIPTED}`)
    .bind(A1_SOURCE,A1_RECOVERY_WORKFLOW,READY).first<Handoff>();
  if (!row || !/^a1-direct-[1-9]\d*-1-airport_midnight_recovery-collect-[a-f0-9]{40}$/.test(row.runId) ||
      !Number.isFinite(Date.parse(row.started)) || kstDayOf(row.started)!==row.day) return null;
  return row;
}

export function handoffWindow(row:Handoff, at:string) {
  const age = Date.parse(at) - Date.parse(row.started);
  if (!Number.isFinite(age) || age < 10 * 60_000) return 'WAIT';
  if (age >= 45 * 60_000 || row.day!==kstDayOf(at) || Date.parse(at)>=Date.parse(row.day+'T06:00:00+09:00')) return SETTLE;
  return WAITING;
}

/** Only a proven, settled timeout can transfer. A crash *after* this compare-
 * and-set can never be reclaimed, by a later slot, a rerun or an age test. */
export async function claimHandoff(memory: OperationalMemory, row:Handoff) {
  const update = await memory.db.prepare(`UPDATE operational_recovery_attempts AS a
    SET outcome='A1_CONNECT_RETRY_CLAIMED' WHERE attempt_id=? AND source_id=? AND logical_job=?
    AND outcome=? AND provider_requests=1 AND target_date=? AND ${RECEIPTED}`)
    .bind(row.attemptId,A1_SOURCE,A1_RECOVERY_WORKFLOW,READY,row.day).run();
  return update.success && update.meta?.changes===1;
}
