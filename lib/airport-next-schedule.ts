// Actions only. A held D+1 schedule is not an observation of the next day's departures.
import { readDepartureSchedule, persistDepartureSchedule, schedulePayload } from './departure-schedule';
import { sha256 } from './hash';
import { isValidKstDay, kstDayOf, shiftKstDay } from './kst';
import { airportMidnightRecoveryActivation, type AirportRunSnapshot } from './airport-midnight-recovery';
import { airportMidnightSourceBlocked } from './airport-recovery-protection';
import { airportRequestBudgetAvailable, reserveAirportRequestBudget, settleAirportRequestBudget } from './airport-request-budget';
import { fetchA1DeparturesForDate } from './airport-today';

const ceiling = 125;
const midnightHoldback = 125;
const witnessJob = 'airport_today_coverage';
const repairJob = 'airport_tomorrow_recovery';
type Environment = Record<string, string | undefined>;
type Snapshot = {payload:string; retrievedAt:string};
type Dependencies = {
  db:D1Database; env:Environment; now:()=>string;
  readSnapshot:(nowIso:string)=>Promise<AirportRunSnapshot>;
  fetcher:NonNullable<Parameters<typeof fetchA1DeparturesForDate>[2]>;
};

export function nextScheduleContext(env: Environment, nowIso: string) {
  if (!Number.isFinite(Date.parse(nowIso)) || env.ENABLE_PRODUCTION_COLLECTOR !== 'true' ||
      env.GITHUB_REPOSITORY !== 'rudvh1016-gif/retailpulse-korea' || env.GITHUB_REF !== 'refs/heads/main' ||
      env.GITHUB_WORKFLOW_REF !== 'rudvh1016-gif/retailpulse-korea/.github/workflows/collect-realtime.yml@refs/heads/main' ||
      env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.GITHUB_WORKFLOW !== 'Collect Realtime Signals' ||
      env.GITHUB_RUN_ATTEMPT !== '1' || !/^[1-9]\d*$/.test(env.GITHUB_RUN_ID ?? '') || !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '')) return null;
  const today = kstDayOf(nowIso);
  const target = shiftKstDay(today,1);
  // The 20-minute job must be clear of the midnight repair window, even if it queues.
  if (Date.parse(nowIso) < Date.parse(today+'T21:00:00+09:00') || Date.parse(nowIso) >= Date.parse(today+'T23:30:00+09:00')) return null;
  if (env.GITHUB_JOB === witnessJob && !env.RPK_A1_NEXT_DATE) return target;
  return env.GITHUB_JOB === repairJob && env.RPK_A1_NEXT_DATE === target ? target : null;
}

async function checkSchedule(snapshot:Snapshot,serviceDate:string,nowIso:string) {
  const unknown = {state:'UNVERIFIED',serviceDate} as const;
  const {retrievedAt}=snapshot;
  if (typeof retrievedAt!=='string' || !isValidKstDay(retrievedAt.slice(0,10)) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+09:00)$/.test(retrievedAt) ||
      !Number.isFinite(Date.parse(retrievedAt)) || Date.parse(retrievedAt)>Date.parse(nowIso) ||
      kstDayOf(retrievedAt)>=serviceDate) return unknown;
  const rows=readDepartureSchedule(snapshot,serviceDate);
  if (!rows.length) return unknown;
  const counts={T1:0,CONCOURSE:0,T2:0,unknown:0};
  const ids=new Set<string>();
  for(const {physicalFlightId:id,operatingFlight,scheduledTime,terminal,status} of rows) {
    // Recreate the existing canonical A1 identity. The schedule payload omits the date.
    if (!operatingFlight.trim() || ids.has(id) || status==='cancelled' ||
        id!==await sha256({direction:'departure',serviceDate,operatingFlight,scheduledTime})) return unknown;
    ids.add(id);
    if(terminal==='T1' || terminal==='CONCOURSE' || terminal==='T2') counts[terminal]++;
    else if(terminal===null) counts.unknown++;
    else return unknown;
  }
  return {serviceDate,state:counts.T1 && counts.CONCOURSE && counts.T2 ? 'READY' : 'PARTIAL',retrievedAt,total:rows.length,...counts} as const;
}

export async function readNextSchedule(db:D1Database,serviceDate:string,nowIso:string) {
  const result=await db.prepare('SELECT payload,retrieved_at AS retrievedAt FROM airport_departure_schedule WHERE service_date=? LIMIT 1')
    .bind(serviceDate).run<Snapshot>();
  if (!result.success || !Array.isArray(result.results) || result.results.length>1) throw new Error('D1_SCHEDULE_READ_UNVERIFIED');
  if (!result.results.length) return {state:'MISSING',serviceDate} as const;
  return checkSchedule(result.results[0],serviceDate,nowIso);
}

/** One read-only decision and, only when needed, the same decision again under production-collector. */
export async function runNextSchedule({db,env,now,readSnapshot,fetcher}:Dependencies) {
  const start=now();
  const target=nextScheduleContext(env,start);
  if(!target) return {state:'OUTSIDE_CONTEXT',providerRequests:0};
  const coverage=await readNextSchedule(db,target,start);
  const stop=(state:string)=>({state,coverage,providerRequests:0});
  if(coverage.state==='READY' || coverage.state==='UNVERIFIED') return stop(coverage.state);
  if(!airportMidnightRecoveryActivation(start,env).allowed) return stop('DORMANT');
  const id='a1-next-schedule-'+target;
  if(await db.prepare('SELECT run_id FROM collector_runs WHERE run_id=?').bind(id).first()) return stop('ATTEMPT_ALREADY_RESERVED');
  if(await airportMidnightSourceBlocked(db)) return stop('SOURCE_BLOCKED');
  if(!await airportRequestBudgetAvailable(db,start,ceiling,midnightHoldback)) return stop('INSUFFICIENT_BUDGET');
  const snapshot=await readSnapshot(start);
  if(!snapshot.complete || snapshot.active.length) return stop('ORIGINAL_RUN_ACTIVE');
  if(env.GITHUB_JOB===witnessJob) return stop('ELIGIBLE');
  const key=env.DATA_GO_KR_SERVICE_KEY?.trim();
  if(!key) return stop('KEY_UNAVAILABLE');
  const at=now();
  if(nextScheduleContext(env,at)!==target) return stop('WINDOW_CLOSED');
  // The date-keyed reservation is durable after a crash, even after unused requests are released.
  if(!await reserveAirportRequestBudget(db,at,ceiling,id,midnightHoldback)) return stop('RESERVATION_DENIED');
  let issued=0;
  let stage='SCAN_FAILED';
  try {
    const scan=await fetchA1DeparturesForDate(key,kstDayOf(at),(url,options)=>{
      issued++;
      return fetcher(url,options);
    },{maxRequests:ceiling});
    const rows=scan.tomorrowRecords;
    const checked=now();
    if(kstDayOf(checked)!==kstDayOf(at)) return {state:'DATE_CHANGED',coverage,providerRequests:issued};
    if(!rows.length || (await checkSchedule({payload:schedulePayload(target,rows),retrievedAt:rows[0].retrievedAt},target,checked)).state!=='READY')
      return {state:'INCOMPLETE_PROVIDER_SCHEDULE',coverage,providerRequests:issued};
    stage='STORAGE_UNVERIFIED';
    const writes=await persistDepartureSchedule(db,target,rows);
    const stored=await readNextSchedule(db,target,now());
    return {state:stored.state==='READY'?'RECOVERED':stage,coverage:stored,providerRequests:issued,...writes};
  } catch {
    // Never log a provider body, URL or credential. Keep the durable date reservation.
    return {state:stage,coverage,providerRequests:issued};
  } finally {
    await settleAirportRequestBudget(db,id,issued);
  }
}
