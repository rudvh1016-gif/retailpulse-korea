/** Optional follow-up in existing record and morning maintenance jobs. No collection, retry or scheduler. */
import {readMembership} from '../lib/facility-membership';
import { isDeepStrictEqual } from 'node:util';
import { readA1CardEvidence } from '../lib/a1-current-snapshot';
import { publicAreaIds } from '../lib/areas';
import { lookupAirline } from '../lib/airline-country';
import { AIRPORT_STATS_SCHEMA_VERSION } from '../lib/airport-monthly-stats';
import { decodeAirportStatsMonth, type StoredAirportMonth } from '../lib/airport-monthly-stats-read';
import { dailyMaintenance } from './d1-maintenance';
import { historyBudget } from '../lib/d1-history';
import { sha256 } from '../lib/hash';
import { kstDayOf, shiftKstDay } from '../lib/kst';
import { canonicalOperationalJob, fullyVerified, measureSource, matchPublicEvidence, readPublicSummary, type SourceMeasurement } from '../lib/operational-evidence';
import { summarizeScheduledBriefing, type ScheduledBriefingRow } from '../lib/scheduled-briefing';
import { SEOUL_SUBWAY_MAPPING_VERSION, SUBWAY_AREA_STATIONS } from '../lib/subway-ridership';
import { summarizeSubwayTrend, SUBWAY_TREND_WINDOW_DAYS } from '../lib/subway-trend';

const flight = 'INCHEON_FLIGHT_DETAIL', enrich = 'INCHEON_DUTY_FREE_ACTUAL', schedule = 'INCHEON_SCHEDULED_DUTY_FREE';
const routes = 'INCHEON_ROUTE_COUNTRY_PASSENGERS', facility = 'INCHEON_FACILITY_DIRECTORY';
const bands = 'INCHEON_TIME_BAND_PASSENGERS', subway = 'SEOUL_SUBWAY_RIDERSHIP';
const schemas: Record<string,string> = {
  [flight]: 'airport-flight-v1', [enrich]: 'airport-a2-enrichment-v1', [schedule]: 'airport-schedule-v1',
  [routes]: AIRPORT_STATS_SCHEMA_VERSION, [facility]: 'airport-facility-v1', [bands]: AIRPORT_STATS_SCHEMA_VERSION, [subway]: 'seoul-subway-ridership-v1',
};
type Row = Record<string, unknown>;
type PublicSummary = {mode?:string; readStatus?:{status?:string}; serviceDateKst?:string; generatedAt?:string;
  airport?:Row; areas?:Record<string,Row>; sources?:Row[]};
type Pending = {fingerprint:string; source_id:string; contract_version:string; last_seen:string; current_state:string};
type Usage = {rowsRead:number; rowsWritten:number};
const time = (value:unknown) => typeof value==='string' ? Date.parse(value) : NaN;

// airport-today appends a private card witness only to collector_runs.
// Keep the ENTIRE public detail and require exactly one current, valid witness.
function matchesReceipt(m:SourceMeasurement) {
  const raw=m.run?.detail, published=m.health?.detail;
  if(typeof raw!=='string'||typeof published!=='string'||!published.trim()) return false;
  if(raw===published) return true;
  if(m.sourceId!==flight || !raw.startsWith(published+'; glance-v1 ') ||
     raw.indexOf('; glance-v1 ')!==published.length || raw.lastIndexOf('; glance-v1 ')!==published.length) return false;
  const expected=Number(/today unique physical (\d+);/.exec(published)?.[1]);
  return expected===m.sample.length && !!readA1CardEvidence(raw,expected);
}

function freshReceipt(m:SourceMeasurement, summary:PublicSummary, day:string) {
  const {sourceId:id,run,health}=m;
  const matches=summary.sources?.filter(row=>row.sourceId===id);
  if (!run || !health || !m.runId || matches?.length!==1 || run.status!=='SUCCESS' || m.failureClass ||
    health.schema_version!==schemas[id] || health.consecutive_failures!==0 ||
    health.status!==(id===bands||id===routes?'OFFICIAL_HISTORICAL':'LIVE') || !matchesReceipt(m)) return false;
  const published=matches[0], retrieved=time(health.last_retrieved_at), generated=time(summary.generatedAt);
  return published.status===health.status && published.detail===health.detail && published.retrievedAt===health.last_retrieved_at &&
    retrieved>=Date.parse(day+'T00:00:00+09:00') && retrieved<=generated &&
    time(run.started_at)<=time(run.finished_at) && time(run.finished_at)<=generated &&
    time(health.updated_at)<=generated && generated<=time(m.observedAt);
}

async function matchMonthly(id:string, db:D1Database, day:string, summary:PublicSummary, get:typeof fetch) {
  const month=shiftKstDay(day.slice(0,7)+'-01',-1).slice(0,7);
  const op=id===routes?'ROUTE_COUNTRY_PASSENGERS':'TIME_BAND_PASSENGERS';
  const stored=await db.prepare(`SELECT operation_id AS operationId,month,payload,source_hash AS digest,retrieved_at AS retrievedAt
    FROM airport_monthly_stats WHERE operation_id=? AND month=? LIMIT 1`)
    .bind(op,month).first<StoredAirportMonth & {digest:string}>();
  if (!stored || !(time(stored.retrievedAt)<=time(summary.generatedAt)) || JSON.parse(stored.payload).schemaVersion!==schemas[bands]) return false;
  const value=decodeAirportStatsMonth(stored);
  if (!value) return false;
  const {operationId,rows,completeness}=value;
  const intervals=rows.filter(row=>row.aggregate===false);
  if(operationId!==op || !intervals.length || stored.digest!==await sha256({operationId,month,rows,completeness})) return false;
  if(id===routes) {
    if(!intervals.every(row=>row.label.trim() && Number.isSafeInteger(row.departures) && Number.isSafeInteger(row.arrivals))) return false;
  } else if (intervals.length!==24 || !intervals.every((_,hour)=>intervals.some(row=>row.startHour===hour && row.endHour===hour+1 &&
    row.label.trim() && Number.isSafeInteger(row.departures) && Number.isSafeInteger(row.arrivals)))) return false;
  const requested=day.slice(0,7);
  const response=await get('https://koretaildata.com/api/live/airport-passenger-stats?month='+requested,
    {signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!response.ok)return false;
  const data=await response.json() as {status?:string;requestedMonth?:string;current?:Row};
  return data.status==='READY' && data.requestedMonth===requested && isDeepStrictEqual(data.current?.[op],value);
}

// Compare both main terminal counts and a bounded public sample. No provider call.
async function matchDirectory(db:D1Database, detail:string, stamp:string, get:typeof fetch) {
  const coverage=/^facilities (\d+); terminals ([^;]+);/.exec(detail);
  if(!coverage || Number(coverage[1])<2) return false;
  const members=await readMembership(db,stamp,Number(coverage[1]),facility,schemas[facility]);
  for(const terminal of ['T1','T2']) {
    const expected=Number(coverage[2].split(',').find(pair=>pair.startsWith(terminal+':'))?.split(':')[1]);
    if(!Number.isSafeInteger(expected)||expected<1||expected>Number(coverage[1])) return false;
    const count=await db.prepare('SELECT COUNT(*) AS n FROM airport_facility WHERE terminal=? AND source_id=? AND schema_version=?')
      .bind(terminal,facility,schemas[facility]).first<{n:number}>();
    if(!count || count.n<expected) return false;
    // Legacy receipts must still match the entire stored directory exactly.
    if(members ? members.filter(row=>row.terminal===terminal).length!==expected : count.n!==expected) return false;
    const limit=members?60:1;
    const response=await get('https://koretaildata.com/api/airport/facilities?terminal='+terminal+'&limit='+limit,
      {signal:AbortSignal.timeout(10000),redirect:'error'});
    if(!response.ok)return false;
    const data=await response.json() as {mode?:string;basis?:string;scope?:Row;facilities?:Row[];hasMore?:boolean};
    const sample=data.facilities?.find(item=>!members || members.some(row=>row.terminal===terminal && row.facilityId===item.facilityId));
    if(data.mode!=='airport-facilities'||data.basis!=='OFFICIAL_PUBLISHED_HOURS'||data.scope?.terminal!==terminal||
      data.hasMore!==(count.n>limit)||data.facilities?.length!==Math.min(count.n,limit)||sample?.terminal!==terminal||
      typeof sample.facilityId!=='string'||!sample.facilityId||typeof sample.nameKo!=='string'||!sample.nameKo.trim()) return false;
    const row=await db.prepare(`SELECT name_ko AS nameKo,retrieved_at AS retrievedAt FROM airport_facility
      WHERE facility_id=? AND terminal=? AND source_id=? AND schema_version=? AND quality_status='VALID'`)
      .bind(sample.facilityId,terminal,facility,schemas[facility]).first<Row>();
    if(!row || row.nameKo!==sample.nameKo || time(row.retrievedAt)!==time(sample.retrievedAt)) return false;
  }
  return true;
}

async function matchSubway(db:D1Database, day:string, summary:PublicSummary, detail:string) {
  const latest=/\blatest (\d{4}-\d{2}-\d{2})\b/.exec(detail)?.[1];
  if (!latest || latest<shiftKstDay(day,-7) || latest>=day) return false;
  for (const area of publicAreaIds) {
    const station=SUBWAY_AREA_STATIONS[area][0];
    const result=await db.prepare(`SELECT source_id AS sourceId,dataset_id AS datasetId,record_origin AS recordOrigin,area,
      reference_date AS referenceDate,station_code AS stationCode,station_number AS stationNumber,station_name AS stationName,
      line_name AS lineName,boarding_count AS boardingCount,alighting_count AS alightingCount,retrieved_at AS retrievedAt,
      mapping_version AS mappingVersion,quality_status AS qualityStatus FROM seoul_subway_ridership
      WHERE area=? AND mapping_version=? AND reference_date<=? AND station_code=? AND station_number=? AND station_name=?
      AND line_name=? AND source_id=? AND dataset_id='OA-22723' AND record_origin='OFFICIAL_DAILY' AND quality_status='VALID'
      AND schema_version=? ORDER BY reference_date DESC LIMIT ?`).bind(area,SEOUL_SUBWAY_MAPPING_VERSION,day,
        station.stationCode,station.stationNumber,station.stationName,station.lineName,subway,schemas[subway],SUBWAY_TREND_WINDOW_DAYS).all<Row>();
    if (!result.success || !result.results?.length || result.results.some(row=>!(time(row.retrievedAt)<=time(summary.generatedAt)))) return false;
    const trend=summarizeSubwayTrend(area,result.results);
    if (!trend || trend.latest.referenceDate!==latest ||
      !isDeepStrictEqual(summary.areas?.[area]?.subwayRidership,{...trend.latest,trend:trend.trend})) return false;
  }
  return true;
}

async function matchSchedule(db:D1Database, day:string, summary:PublicSummary) {
  // Never use primary figures as evidence of a standby schedule.
  const primary=summary.airport?.scheduledBriefing as Row;
  const standby=primary?.basis==='OFFICIAL_DEPARTURE_SCHEDULE';
  const published=standby ? summary.airport?.standbySchedule as Row : primary;
  if (published?.basis!=='PARTIAL_SCHEDULE') return false;
  if (standby && (primary.serviceDateKst!==day || primary.capped!==false ||
      !Array.isArray(primary.scheduled) || !primary.scheduled.length ||
      !isDeepStrictEqual(primary.scheduled,summary.airport?.scheduled))) return false;
  const result=await db.prepare(`SELECT terminal,COALESCE(master_flight_number,flight_number) AS operatingFlight,
    scheduled_time AS scheduledTime,weekdays,valid_from AS validFrom,valid_to AS validTo,retrieved_at AS retrievedAt,
    schema_version,quality_status,source_id FROM airport_scheduled_flights WHERE valid_from<=? AND valid_to>=?
    ORDER BY scheduled_time,physical_schedule_id LIMIT 2001`).bind(day,day).all<ScheduledBriefingRow & Row>();
  if (!result.success || !result.results?.length || result.results.length>2000 ||
    !result.results.every(row=>row.source_id===schedule && row.schema_version===schemas[schedule] &&
      ['VALID','PARTIAL'].includes(String(row.quality_status)) && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(row.scheduledTime) &&
      Array.isArray(JSON.parse(row.weekdays)) && time(row.retrievedAt)<=time(summary.generatedAt))) return false;
  const expected=summarizeScheduledBriefing(result.results,day,lookupAirline);
  return expected.scheduled.length>0 && isDeepStrictEqual(published,expected)
    && (standby || isDeepStrictEqual(summary.airport?.scheduled,expected.scheduled));
}

// Re-read admission at the event INSERT. A newer failure or competing run must
// win even if it arrived while the public request was in flight.
function healthyEvent(db:D1Database, pending:Pending, m:SourceMeasurement, now:string) {
  const id=m.sourceId, run=m.run!, health=m.health!;
  const cutoff=new Date(Math.min(time(run.started_at),time(health.last_retrieved_at))).toISOString();
  // A recovery result advances last_seen after its collector committed. Only
  // the corresponding attempt and both event receipts can prove this order.
  // Check at insert time so a concurrent failure cannot be closed by old data.
  return db.prepare(`INSERT INTO operational_incident_events
    (event_id,fingerprint,source_id,failure_class,contract_version,logical_job,kind,run_id,at,evidence,verified,last_good_at)
    SELECT ?,fingerprint,source_id,failure_class,contract_version,logical_job,'HEALTHY',?,?,?,1,?
    FROM operational_incidents WHERE fingerprint=? AND last_seen=? AND current_state IN ('OPEN','DEGRADED')
    AND (last_seen<? OR (current_state='DEGRADED' AND EXISTS (
      SELECT 1 FROM operational_incident_events e
      JOIN operational_recovery_attempts a ON a.attempt_id=e.source_id||'|'||e.run_id
      JOIN operational_incident_events b ON b.event_id=e.fingerprint||'|RECOVERY_STARTED|'||e.run_id
      WHERE e.fingerprint=operational_incidents.fingerprint AND e.at=operational_incidents.last_seen
        AND e.kind='RECOVERY_RESULT' AND e.verified=0 AND e.source_id=operational_incidents.source_id
        AND a.fingerprint=e.fingerprint AND a.source_id=e.source_id AND a.target_date=?
        AND a.mode='EXISTING_RUN' AND a.operation='REDISPATCH_SAME_WORKFLOW' AND a.verified=0 AND a.attempt_number=2
        AND a.logical_job='collect-production.yml' AND a.contract_version=operational_incidents.contract_version
        AND a.failure_class=operational_incidents.failure_class
        AND b.kind='RECOVERY_STARTED' AND b.at=a.started_at AND b.fingerprint=e.fingerprint AND b.run_id=e.run_id
        AND a.started_at<=? AND a.completed_at=e.at AND a.completed_at>=?
        AND NOT EXISTS (SELECT 1 FROM operational_incident_events conflict WHERE conflict.fingerprint=e.fingerprint
          AND conflict.at>=MIN(?,a.started_at) AND conflict.kind IN ('FAILURE','HUMAN_REVIEW'))
    )))
    AND EXISTS (SELECT 1 FROM source_health WHERE source_id=? AND updated_at=? AND status=? AND last_retrieved_at=?
      AND schema_version=? AND consecutive_failures=0 AND detail=?)
    AND EXISTS (SELECT 1 FROM collector_runs WHERE source_id=? AND run_id=? AND started_at=? AND finished_at=? AND status='SUCCESS' AND detail=?)
    AND NOT EXISTS (SELECT 1 FROM collector_runs WHERE source_id=? AND (started_at>? OR (started_at=? AND run_id<>?)))
    ON CONFLICT(event_id) DO NOTHING`).bind(pending.fingerprint+'|HEALTHY|'+m.runId,m.runId,now,
      'Daily source rechecked: newer successful receipt, bounded storage and current public projection agree',now,
      pending.fingerprint,pending.last_seen,cutoff,kstDayOf(now),run.started_at,run.finished_at,cutoff,
      id,health.updated_at,health.status,health.last_retrieved_at,health.schema_version,health.detail,
      id,m.runId,run.started_at,run.finished_at,run.detail,id,run.started_at,run.started_at,m.runId);
}

function budgetReason(usage:Usage|null) {
  if (!usage || ![usage.rowsRead,usage.rowsWritten].every(n=>Number.isSafeInteger(n) && n>=0)) return 'ACCOUNT_USAGE_UNAVAILABLE';
  if (usage.rowsRead>2_950_000) return 'READ_RESERVE';
  if (usage.rowsWritten>39_000) return 'WRITE_RESERVE';
  return historyBudget(usage) ? null : 'HISTORY_RESERVE';
}

// Account analytics may lag behind the just committed cleanup. Count that
// job's observed spend again rather than risk charging from a stale sample.
export async function recheckAfterMaintenance(db:D1Database, env:NodeJS.ProcessEnv,
  local:Usage & {unmeasuredStatements:number}, readUsage:()=>Promise<Usage|null>,
  get:typeof fetch=fetch, clock:()=>number=Date.now) {
  const inWindow=()=>{
    try {return dailyMaintenance(env,clock());} catch {return false;}
  };
  return boundedRecheck(db,local,readUsage,get,inWindow,clock);
}

// A scheduled collection may finish after maintenance. Never re-run the collector
// or broaden its permissions. Use the same evidence and account reserves.
export async function recheckAfterCollection(db:D1Database, env:NodeJS.ProcessEnv, started:number,
  local:Usage & {unmeasuredStatements:number}, readUsage:()=>Promise<Usage|null>,
  get:typeof fetch=fetch, clock:()=>number=Date.now) {
  const inWindow=()=>{
    const now=clock();
    return env.GITHUB_EVENT_NAME==='schedule' && env.GITHUB_REF==='refs/heads/main' &&
      env.GITHUB_WORKFLOW_REF==='rudvh1016-gif/retailpulse-korea/.github/workflows/collect-production.yml@refs/heads/main' &&
      env.GITHUB_RUN_ATTEMPT==='1' && env.RPK_HANDOFF==='daily' &&
      Number.isFinite(now) && now>=started && now-started<30*60000 &&
      Math.floor(now/86400000)===Math.floor(started/86400000) &&
      kstDayOf(new Date(now).toISOString())===kstDayOf(new Date(started).toISOString());
  };
  return boundedRecheck(db,local,readUsage,get,inWindow,clock);
}

async function boundedRecheck(db:D1Database,local:Usage & {unmeasuredStatements:number},
  readUsage:()=>Promise<Usage|null>,get:typeof fetch,inWindow:()=>boolean,clock:()=>number) {
  if (!inWindow()) return {state:'OUTSIDE_WINDOW'};
  if (local.unmeasuredStatements!==0 || ![local.rowsRead,local.rowsWritten].every(n=>Number.isSafeInteger(n) && n>=0))
    return {state:'BUDGET_UNVERIFIED_OR_RESERVED',reason:'LOCAL_USAGE_UNAVAILABLE'};
  const account=await readUsage();
  const reason=budgetReason(account);
  if (!account || reason) return {state:'BUDGET_UNVERIFIED_OR_RESERVED',reason};
  const usage={
    rowsRead:account.rowsRead+local.rowsRead,rowsWritten:account.rowsWritten+local.rowsWritten,
  };
  if (!inWindow()) return {state:'OUTSIDE_WINDOW'};
  return recheckDaily(db,new Date(clock()).toISOString(),undefined,usage,get,inWindow,clock);
}

function readPending(db:D1Database) {
  return db.prepare(`SELECT fingerprint,source_id,contract_version,last_seen,current_state FROM operational_incidents
    WHERE logical_job='collect-production.yml' AND source_id IN (?,?,?,?,?,?,?) AND current_state IN ('OPEN','DEGRADED')
    AND failure_class IN ('EXECUTION_ERROR','HUMAN_REVIEW_REQUIRED') ORDER BY fingerprint LIMIT 17`)
    .bind(flight,enrich,schedule,bands,subway,routes,facility).all<Pending>();
}

export async function recheckDaily(db:D1Database, now:string, body:unknown, usage:Usage|null,
  get:typeof fetch=fetch, inWindow:()=>boolean=()=>true, clock:()=>number=Date.now) {
  const day=kstDayOf(now);
  const results:Record<string,string>={};
  const reason=budgetReason(usage);
  if (reason) return {state:'BUDGET_UNVERIFIED_OR_RESERVED',reason};
  const pending=await readPending(db);
  if(!pending.success || !pending.results || pending.results.length>16) return {state:'LEDGER_UNVERIFIED'};
  if(!pending.results.length) return {state:'CHECKED',results,remaining:0};
  // The deployment already read its summary. Only morning maintenance needs a new one.
  if (body===undefined) {
    try {body=await readPublicSummary(get);} catch {return {state:'PUBLICATION_UNVERIFIED'};}
    now=new Date(clock()).toISOString();
  }
  if (!inWindow()) return {state:'OUTSIDE_WINDOW'};
  const summary=body as PublicSummary;
  if (summary?.mode!=='live-summary'||summary.serviceDateKst!==day||summary.readStatus?.status!=='COMPLETE'||
      !Array.isArray(summary.sources)) return {state:'PUBLICATION_UNVERIFIED'};
  // Public visibility is not evidence of incident resolution. Never log raw provider payloads.
  const publicStatus:Record<string,string>={};
  const officialScheduleSelected=(summary.airport?.scheduledBriefing as Row|undefined)?.basis==='OFFICIAL_DEPARTURE_SCHEDULE';
  let flights:SourceMeasurement|undefined;
  for (const id of new Set(pending.results.map(row=>row.source_id))) {
    const rows=summary.sources.filter(row=>row?.sourceId===id);
    const status=rows[0]?.status;
    publicStatus[id]=!rows.length?'MISSING':rows.length>1?'DUPLICATE':
      typeof status==='string' && ['LIVE','OFFICIAL_HISTORICAL','ERROR','STALE'].includes(status)?status:'UNKNOWN';
    results[id]='NEWER_RECEIPT_UNVERIFIED';
    try {
      if(id===flight || id===enrich) flights??=await measureSource(db,flight,now,{airportRecovery:true});
      const m=id===flight ? flights! : await measureSource(db,id,now);
      const eligible=pending.results.filter(row=>row.source_id===id && row.contract_version===m.contractVersion && (
        (time(row.last_seen)<time(m.run?.started_at) && time(row.last_seen)<time(m.health?.last_retrieved_at)) ||
        (row.current_state==='DEGRADED' && time(row.last_seen)>=time(m.run?.finished_at) && time(row.last_seen)<=time(now))));
      if (!eligible.length || canonicalOperationalJob(id)!=='collect-production.yml' || !freshReceipt(m,summary,day)) continue;
      results[id]='PROJECTION_UNVERIFIED';
      if(id===flight || id===enrich) {
        const a1=flights!;
        const expected=Number(/today unique physical (\d+);/.exec(String(a1.run?.detail))?.[1]);
        if(!freshReceipt(a1,summary,day) || a1.sample.length!==expected || a1.sample.some(row=>row.schema_version!==schemas[flight]) ||
           !fullyVerified({...a1,publicValid:matchPublicEvidence(a1,summary)})) continue;
        // A2 enriches the same physical flights. Its own stored hash and public
        // source receipt are required in addition to A1's complete projection.
        if(id===enrich) results[id]='ENRICHMENT_UNVERIFIED';
        if(id===enrich && (!m.storageValid || !a1.sample.some(row=>typeof row.a2_source_hash==='string' && /^[a-f0-9]{64}$/.test(row.a2_source_hash)))) continue;
      } else if (id===schedule) {
        if ((summary.airport?.scheduledBriefing as Row)?.basis==='OFFICIAL_DEPARTURE_SCHEDULE' && !summary.airport?.standbySchedule) {
          results[id]='FALLBACK_NOT_PUBLISHED';
          continue;
        }
        if(!await matchSchedule(db,day,summary)) continue;
      } else if (id===subway) {
        if(!await matchSubway(db,day,summary,String(m.run?.detail))) continue;
      } else if (id===facility) {
        if(!m.storageValid || !await matchDirectory(db,String(m.run?.detail),String(m.health?.last_retrieved_at),get)) continue;
      } else if ((id!==bands && id!==routes) || !await matchMonthly(id,db,day,summary,get)) continue;
      if (!inWindow()) return {state:'OUTSIDE_WINDOW',results};
      const saved=await db.batch(eligible.map(row=>healthyEvent(db,row,m,now)));
      results[id]=saved.length===eligible.length && saved.every(r=>r.success && r.meta?.changes===1) ? 'VERIFIED' : 'RECHECK_LEDGER';
    } catch {
      // Never retry an ambiguous D1 response or suppress other sources.
      results[id]='UNVERIFIED';
    }
  }
  const after=await readPending(db);
  if(!after.success || !after.results || after.results.length>16) return {state:'LEDGER_UNVERIFIED',results};
  return {state:'CHECKED',results,publicStatus,officialScheduleSelected,remaining:after.results.length};
}
