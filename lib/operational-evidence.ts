/** Bounded read-only evidence. No provider calls, and no hot public-route imports. */
import { readAirportTodayCoverage } from './airport-today-coverage';
import { flightScopeCounts } from './flight-scope';
import { summarizeTodayTopGate, summarizeTodayTopGateByTerminal, type AirportTodayFlightRow } from './airport-today-summary';
import { publicAreaIds } from './areas';
import { buildCoverageContext } from './data-coverage';
import { readRequiredForecastCoverage } from './collector';
import { expectedWeatherIssuedAt } from './collection-recovery';
import { summarizeTodayPassengerForecast, type AirportForecastAggregateRow } from './airport-today-summary';
import { resolveDiagnosticSourceIds } from './production-diagnostics';
import { STORE_DYNAMICS_MAPPING_VERSION } from './store-dynamics';
import { SEOUL_SUBWAY_MAPPING_VERSION } from './subway-ridership';
import { FOREIGN_PURPOSE_MAPPING_VERSION } from './foreign-purpose-mobility';
import { SEOUL_FOREIGN_MAPPING_VERSION } from './seoul-foreign';
import { SEOUL_REALTIME_STALE_MINUTES } from './seoul-freshness';
import { verifyRecovery, type RecoveryVerification } from './recovery-orchestration';
import type { SourceObservation } from './source-lifecycle';
import { FACILITY_REFRESH_DAYS } from './airport-facilities';
import type { FailureState } from './operational-states';
import { createWitnessedA4Reader } from './a4-overflow-public-read';
import type { A4Pointer } from './a4-overflow-publication';
import { AIRPORT_STATS_SCHEMA_VERSION, AIRPORT_STATS_WINDOW_MONTHS, LAST_PUBLICATION_CHECK_DAY } from './airport-monthly-stats';
import { decodeAirportStatsMonth, previousMonthOf, type StoredAirportMonth } from './airport-monthly-stats-read';
import { sha256 } from './hash';

export type EvidenceRow=Record<string,unknown>;
export interface SourceMeasurement extends RecoveryVerification {
  sourceId:string; contractVersion:string; runId:string|null; observedAt:string;
  run: EvidenceRow|null; health:EvidenceRow|null; storedRows:number|null;
  storageReadFailed:boolean; coverage:'COMPLETE'|'PARTIAL'|'UNKNOWN';
  failureClass:FailureState|null; detail:string; sample:EvidenceRow[];
  a4Pointer?:A4Pointer;
  publicationPending?:string;
}
const MAPPINGS:Record<string,string>={SEOUL_STORE_DYNAMICS:STORE_DYNAMICS_MAPPING_VERSION,
  SEOUL_SUBWAY_RIDERSHIP:SEOUL_SUBWAY_MAPPING_VERSION,SEOUL_FOREIGN_PURPOSE_MOBILITY:FOREIGN_PURPOSE_MAPPING_VERSION,
  SEOUL_SHORT_STAY_FOREIGN_LIVING_POPULATION:SEOUL_FOREIGN_MAPPING_VERSION};
export function observedContract(sourceId:string, health:EvidenceRow|null):string {
  const version=health?.schema_version;
  if(typeof version!=='string'||!version||version==='unavailable'||version==='UNKNOWN_CONTRACT') return 'UNKNOWN_CONTRACT';
  // Mapping is a part of identity where a canonical mapping already exists.
  return version+(MAPPINGS[sourceId]?`:${MAPPINGS[sourceId]}`:'');
}
export function sourceIdsForRun(source:string):string[] {
  if(source==='airport_passenger_forecast_recovery')source='airport_passenger_forecast';
  if(source==='weather_recovery')source='weather';
  return resolveDiagnosticSourceIds(source);
}
export function canonicalOperationalJob(sourceId:string):string {
  // One source's primary and recovery share a logical job/budget.
  if(sourceId==='INCHEON_PASSENGER_FORECAST')return 'collect-forecast.yml';
  if(sourceId==='KMA_VILAGE_FCST')return 'collect-weather.yml';
  if(['SEOUL_CITYDATA_PPLTN','SEOUL_CITYDATA_CMRCL','INCHEON_DEPARTURE_CONGESTION','INCHEON_DEPARTURE_CONGESTION_T2'].includes(sourceId))return 'collect-realtime.yml';
  if(['SEOUL_ESTIMATED_SALES','SEOUL_STORE_DYNAMICS'].includes(sourceId))return 'collect-sales.yml';
  if(sourceId==='INCHEON_TRANSFER_FORECAST')return 'collect-transfer.yml';
  return 'collect-production.yml';
}
async function rows(db:D1Database,sql:string,params:unknown[]=[]):Promise<EvidenceRow[]> {
  const result=await db.prepare(sql).bind(...params).all<EvidenceRow>();
  if(!result.success)throw new Error('operational_read_failed');
  if(!Array.isArray(result.results))throw new Error('operational_rows_unmeasured');
  return result.results;
}
const validTime=(value:unknown)=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const safeNumber=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)&&value>=0;

/**
 * Report-only Seoul clocks from the already-read bounded sample. No extra read,
 * raw payload, provider URL, or persisted incident/collector field is exposed.
 * Missing/invalid clocks remain null, never inspection time or a zero age.
 */
export function sourceFreshnessEvidence(measurement:Pick<SourceMeasurement,'sourceId'|'observedAt'|'sample'>) {
  if(!['SEOUL_CITYDATA_PPLTN','SEOUL_CITYDATA_CMRCL'].includes(measurement.sourceId))return null;
  const checkedAt=Date.parse(measurement.observedAt);
  return {
    staleAfterMinutes:SEOUL_REALTIME_STALE_MINUTES,
    areas:publicAreaIds.map(area=>{
      const row=measurement.sample.find(sample=>sample.area===area);
      const observed=validTime(row?.observed_at)?Date.parse(String(row!.observed_at)):null;
      return {area,observedAt:observed===null?null:new Date(observed).toISOString(),
        ageMinutes:observed===null||!Number.isFinite(checkedAt)?null:(checkedAt-observed)/60_000};
    }),
  };
}

// Full A1 projection is opt-in for the one admitted recovery child, never routine health polling.
// Only a same-day, zero-write publisher response with an intact previous
// month can qualify. This never proves the missing month's publication.
async function monthlyEvidence(db:D1Database, output:SourceMeasurement, day:string) {
  const {run,health,sourceId,observedAt}=output;
  const operation=sourceId.slice('INCHEON_'.length);
  const expected=previousMonthOf(day.slice(0,7)), prior=previousMonthOf(expected);
  const row=await db.prepare(`SELECT operation_id AS operationId,month,payload,source_hash AS digest,retrieved_at AS retrievedAt
    FROM airport_monthly_stats WHERE operation_id=? AND month BETWEEN ? AND ? ORDER BY month DESC LIMIT 1`)
    .bind(operation,prior,expected).first<StoredAirportMonth & {digest:string}>();
  output.storedRows=row?1:0;
  if(!row)return;
  output.sample=[{month:row.month,retrieved_at:row.retrievedAt}];
  const decoded=decodeAirportStatsMonth(row);
  const payload=decoded&&JSON.parse(row.payload);
  output.storageValid=!!decoded && decoded.rows.length>0 && row.operationId===operation &&
    payload.schemaVersion===AIRPORT_STATS_SCHEMA_VERSION && payload.completeness===decoded.completeness &&
    validTime(row.retrievedAt) && Date.parse(row.retrievedAt)<=Date.parse(observedAt) &&
    await sha256({operationId:operation,month:row.month,rows:decoded.rows,completeness:decoded.completeness})===row.digest;
  if(!output.storageValid || row.month!==prior || Number(day.slice(8))>LAST_PUBLICATION_CHECK_DAY ||
    output.contractVersion!==AIRPORT_STATS_SCHEMA_VERSION || health?.status!=='OFFICIAL_HISTORICAL' ||
    health.consecutive_failures!==0 || run?.status!=='NO_DATA' || run.records_read!==0 || run.records_written!==0 ||
    run.detail!==health.detail || typeof run.detail!=='string')return;
  const clocks=[run.started_at,run.finished_at,health.last_retrieved_at,health.updated_at];
  if(!clocks.every(clock=>validTime(clock)&&Date.parse(String(clock))<=Date.parse(observedAt)&&
    buildCoverageContext(String(clock)).kstToday===day) || Date.parse(String(run.started_at))>Date.parse(String(run.finished_at)))return;
  const receipt=/^requests [12]; stored 0; unchanged 0; months kept (\d+) \((\d{4}-\d\d)\.\.(\d{4}-\d\d)\); not published (\d{4}-\d\d)$/.exec(run.detail);
  if(!receipt || receipt[3]!==prior || receipt[4]!==expected || Number(receipt[1])!==AIRPORT_STATS_WINDOW_MONTHS-1)return;
  let first=prior;
  for(let i=1;i<Number(receipt[1]);i++)first=previousMonthOf(first);
  if(receipt[2]===first)output.publicationPending=expected;
}

export async function measureSource(db:D1Database,sourceId:string,nowIso:string,options:{airportRecovery?:boolean;a4Overflow?:D1Database}={}):Promise<SourceMeasurement> {
  const [run,health]=await Promise.all([
    db.prepare('SELECT run_id,status,started_at,finished_at,records_read,records_written,detail FROM collector_runs WHERE source_id=? ORDER BY started_at DESC LIMIT 1').bind(sourceId).first<EvidenceRow>(),
    db.prepare('SELECT * FROM source_health WHERE source_id=?').bind(sourceId).first<EvidenceRow>(),
  ]);
  const output:SourceMeasurement={sourceId,contractVersion:observedContract(sourceId,health),runId:run?String(run.run_id):null,observedAt:nowIso,
    run,health,storedRows:null,storageReadFailed:false,coverage:'UNKNOWN',dataValid:null,storageValid:null,publicValid:null,
    failureClass:null,detail:'coverage/publication not measured for this source',sample:[]};
  const context=buildCoverageContext(nowIso), now=Date.parse(nowIso);
  try {
    if(sourceId==='INCHEON_FLIGHT_DETAIL'&&options.airportRecovery===true) {
      const coverage=await readAirportTodayCoverage(db,nowIso);
      const tomorrow=new Date(Date.parse(context.kstToday+'T00:00:00Z')+86400000).toISOString().slice(0,10);
      output.sample=await rows(db,`SELECT physical_flight_id AS physicalFlightId, terminal, gate, a2_source_hash,
        retrieved_at AS retrievedAt, scheduled_at AS scheduledAt, schema_version, quality_status
        FROM airport_flights WHERE direction='departure' AND scheduled_at>=? AND scheduled_at<? LIMIT 2000`,[context.kstToday,tomorrow]);
      // Same bounded projection as public summary. A capped slice cannot prove full publication.
      output.storedRows=output.sample.length;
      output.storageValid=coverage.state==='CURRENT'&&output.sample.length>0&&output.sample.length<2000;
      output.coverage=output.storageValid?'COMPLETE':'PARTIAL';
      // PARTIAL terminal/gate metadata is legitimate; never invent a terminal.
      const valid=output.sample.every(row=>typeof row.physicalFlightId==='string'&&!!row.physicalFlightId&&
        validTime(row.scheduledAt)&&String(row.scheduledAt).slice(0,10)===context.kstToday&&
        validTime(row.retrievedAt)&&Date.parse(String(row.retrievedAt))<=now&&
        typeof row.schema_version==='string'&&!!row.schema_version&&row.schema_version!=='unavailable'&&
        ['VALID','PARTIAL'].includes(String(row.quality_status)));
      output.dataValid=output.storageValid&&valid&&health?.status==='LIVE';
      output.failureClass=!valid?'INVALID_PAYLOAD':!output.storageValid?'PARTIAL_DATA':null;
    } else if(sourceId==='SEOUL_CITYDATA_PPLTN'||sourceId==='SEOUL_CITYDATA_CMRCL') {
      const population=sourceId==='SEOUL_CITYDATA_PPLTN';
      const table=population?'seoul_realtime_area':'seoul_realtime_commercial';
      output.sample=(await Promise.all(publicAreaIds.map(area=>rows(db,`SELECT * FROM ${table}
        WHERE source_id=? AND area=? AND observed_at<=? ORDER BY observed_at DESC LIMIT 1`,[sourceId,area,context.kstNowIso])))).flat();
      const valid=output.sample.every(row=>row.quality_status==='VALID'&&validTime(row.observed_at)&&
        (population?safeNumber(row.population_min)&&safeNumber(row.population_max)&&Number(row.population_max)>=Number(row.population_min):true));
      const current=output.sample.every(row=>now-Date.parse(String(row.observed_at))<=SEOUL_REALTIME_STALE_MINUTES*60_000);
      output.storedRows=output.sample.length; output.storageValid=output.sample.length===publicAreaIds.length;
      output.coverage=output.storageValid?'COMPLETE':'PARTIAL';output.dataValid=valid&&current&&output.storageValid;
      output.failureClass=!valid?'INVALID_PAYLOAD':!current?'STALE':!output.storageValid?'PARTIAL_DATA':null;
    } else if(sourceId==='KMA_VILAGE_FCST') {
      const {issuedAt}=expectedWeatherIssuedAt(new Date(nowIso));
      output.sample=(await Promise.all(publicAreaIds.map(area=>rows(db,`SELECT * FROM weather_forecast WHERE area=? AND issued_at=? AND target_at>=?
        ORDER BY target_at LIMIT 1`,[area,issuedAt,context.kstHourStartIso])))).flat();
      output.storedRows=output.sample.length;output.storageValid=output.sample.length===publicAreaIds.length;
      output.coverage=output.storageValid?'COMPLETE':'PARTIAL';
      output.dataValid=output.storageValid&&output.sample.every(row=>row.source_id===sourceId&&row.quality_status==='VALID'&&validTime(row.target_at));
      output.failureClass=output.dataValid?null:output.storageValid?'INVALID_PAYLOAD':'PARTIAL_DATA';
    } else if(sourceId==='INCHEON_PASSENGER_FORECAST') {
      const coverage=await readRequiredForecastCoverage(db,new Date(nowIso));
      if(coverage.readFailed)throw new Error('coverage_read_failed');
      output.sample=await rows(db,`SELECT id,source_id,schema_version,quality_status,terminal,direction,is_aggregate AS isAggregate,target_date AS targetDate,
        time_band_raw AS timeBandRaw,target_start_at AS targetStartAt,target_end_at AS targetEndAt,
        expected_passengers AS expectedPassengers,retrieved_at AS retrievedAt
        FROM airport_passenger_forecast INDEXED BY airport_passenger_forecast_month_idx
        WHERE target_date IN (?,?) AND direction='departure' AND is_aggregate=1
        ORDER BY target_date,target_start_at,terminal LIMIT 192`,[context.kstToday,new Date(Date.parse(context.kstToday+'T00:00:00Z')+86400000).toISOString().slice(0,10)]);
      output.storedRows=output.sample.length;output.storageValid=coverage.days.every(day=>day.coverage==='COMPLETE');
      output.coverage=output.storageValid?'COMPLETE':'PARTIAL';output.dataValid=coverage.completeAndCurrent;
      output.failureClass=output.dataValid?null:output.storageValid?'STALE':'PARTIAL_DATA';
    } else if(sourceId==='INCHEON_DEPARTURE_CONGESTION'||sourceId==='INCHEON_DEPARTURE_CONGESTION_T2') {
      const terminal=sourceId.endsWith('_T2')?'T2':'T1';
      output.sample=await rows(db,`SELECT * FROM airport_congestion WHERE terminal=? AND source_id=?
        AND observed_at=(SELECT MAX(observed_at) FROM airport_congestion WHERE terminal=? AND source_id=?) LIMIT 30`,[terminal,sourceId,terminal,sourceId]);
      let current = true;
      if (options.a4Overflow) {
        const publication = await createWitnessedA4Reader(db,options.a4Overflow)(terminal);
        const legacyAt = output.sample.length ? Date.parse(String(output.sample[0].observed_at)) : -Infinity;
        if (publication.state==='error' && (!publication.pointer || Date.parse(publication.pointer.observedAt)>legacyAt)) {
          throw new Error('a4_storage_unverified');
        }
        if (publication.state==='ok' && publication.pointer && Date.parse(publication.pointer.observedAt)>legacyAt) {
          output.a4Pointer=publication.pointer;
          current=publication.current===true && run?.run_id===`a4-overflow-v1:${publication.pointer.digest}`
            && health?.last_retrieved_at===publication.rows[0]?.retrievedAt && health?.status==='LIVE';
          output.sample=publication.rows.map(row=>({
            source_id:row.sourceId,record_origin:row.recordOrigin,terminal:row.terminal,zone:row.zone,
            wait_time_minutes:row.waitTimeMinutes,wait_time_raw:row.waitTimeRaw,waiting_count:row.waitingCount,
            observed_at:row.observedAt,retrieved_at:row.retrievedAt,freshness:row.freshness,
            schema_version:row.schemaVersion,quality_status:row.qualityStatus,source_hash:row.sourceHash,
          }));
        }
      }
      output.storedRows=output.sample.length;output.storageValid=output.sample.length>0;
      output.dataValid=current&&output.storageValid&&output.sample.every(row=>row.quality_status==='VALID'&&validTime(row.observed_at)
        &&now-Date.parse(String(row.observed_at))>=0&&now-Date.parse(String(row.observed_at))<=35*60_000);
      // This proves the stored reported checkpoints, not that the provider covers all gates.
      output.coverage='UNKNOWN';output.failureClass=output.dataValid?null:output.storageValid?'STALE':'PARTIAL_DATA';
    } else {
      // Presence is only a storage witness, not proof of complete coverage/validity.
      // Each query has an existing indexed scope. Unsupported publication stays UNKNOWN.
      const probes:Record<string,[string,unknown[]]>={
        INCHEON_FLIGHT_DETAIL:[`SELECT physical_flight_id,scheduled_at,schema_version,quality_status FROM airport_flights WHERE direction='departure' AND scheduled_at>=? AND scheduled_at<? LIMIT 1`,[context.kstToday,context.kstToday+'T99']],
        INCHEON_DUTY_FREE_ACTUAL:[`SELECT physical_flight_id,a2_source_hash FROM airport_flights WHERE direction='departure' AND scheduled_at>=? AND scheduled_at<? AND a2_source_hash IS NOT NULL LIMIT 1`,[context.kstToday,context.kstToday+'T99']],
        INCHEON_FACILITY_DIRECTORY:[`SELECT facility_id,schema_version,quality_status FROM airport_facility WHERE terminal='T1' LIMIT 1`,[]],
        INCHEON_SCHEDULED_DUTY_FREE:[`SELECT physical_schedule_id,schema_version,quality_status FROM airport_scheduled_flights WHERE valid_from<=? AND valid_to>=? LIMIT 1`,[context.kstToday,context.kstToday]],
        KTO_TOURAPI_EVENT:[`SELECT content_id,schema_version,quality_status FROM tourism_events WHERE event_end>=? LIMIT 1`,[context.kstToday]],
        SEOUL_ESTIMATED_SALES:[`SELECT quarter_code,schema_version,quality_status FROM seoul_estimated_sales WHERE area='hongdae' ORDER BY quarter_code DESC LIMIT 1`,[]],
        SEOUL_STORE_DYNAMICS:[`SELECT quarter_code,schema_version,quality_status,mapping_version FROM seoul_store_dynamics WHERE area='hongdae' AND source_id=? AND mapping_version=? ORDER BY quarter_code DESC LIMIT 1`,[sourceId,STORE_DYNAMICS_MAPPING_VERSION]],
        SEOUL_SHORT_STAY_FOREIGN_LIVING_POPULATION:[`SELECT reference_at,schema_version,quality_status FROM seoul_foreign_presence_area WHERE source_id=? AND mapping_version=? LIMIT 1`,[sourceId,SEOUL_FOREIGN_MAPPING_VERSION]],
        SEOUL_FOREIGN_PURPOSE_MOBILITY:[`SELECT reference_date,schema_version,quality_status FROM seoul_foreign_purpose_mobility WHERE source_id=? AND mapping_version=? AND area='hongdae' ORDER BY reference_date DESC LIMIT 1`,[sourceId,FOREIGN_PURPOSE_MAPPING_VERSION]],
        SEOUL_SUBWAY_RIDERSHIP:[`SELECT reference_date,schema_version,quality_status FROM seoul_subway_ridership WHERE area='hongdae' AND mapping_version=? ORDER BY reference_date DESC LIMIT 1`,[SEOUL_SUBWAY_MAPPING_VERSION]],
      };
      const probe=probes[sourceId];
      if(sourceId==='INCHEON_ROUTE_COUNTRY_PASSENGERS'||sourceId==='INCHEON_TIME_BAND_PASSENGERS'){
        await monthlyEvidence(db,output,context.kstToday);
      }else if(probe) {
        output.sample=await rows(db,...probe);output.storedRows=output.sample.length;
        // Empty current events/seasonal/reference slices do not prove storage failure.
        output.storageValid=output.sample.length?true:null;
      }
    }
    if(output.storedRows!==null)output.detail=`bounded current-scope read=${output.storedRows}; coverage=${output.coverage}; data=${output.dataValid}; storage=${output.storageValid}; publication=UNKNOWN`;
  } catch {output.storageReadFailed=true;output.storageValid=null;output.dataValid=null;output.detail='storage probe unavailable; no missing coverage inferred';output.failureClass=null;}
  if(output.contractVersion==='UNKNOWN_CONTRACT') {
    const versions=[...new Set(output.sample.map(row=>row.schema_version).filter((value):value is string=>typeof value==='string'&&value!=='unavailable'))];
    if(versions.length===1)output.contractVersion=observedContract(sourceId,{schema_version:versions[0]});
  }
  const knownCompletion=validTime(run?.finished_at)&&Date.parse(String(run?.finished_at))<=now&&
    ['OK','SUCCESS','COMPLETE','COMPLETED','SKIPPED_ALREADY_HEALTHY','SKIPPED_ALREADY_COMPLETE_TODAY','SKIPPED_FRESH'].includes(String(run?.status));
  if(output.dataValid===true&&(!knownCompletion||!validTime(health?.last_retrieved_at)||Date.parse(String(health?.last_retrieved_at))>now))output.dataValid=null;
  // A process error cannot be erased by old readable rows. Only stable, structured facts qualify.
  if((run&&['ERROR','NEEDS_KEY'].includes(String(run.status)))||health?.status==='ERROR'||health?.status==='MISSING') {
    output.dataValid=false;
    const detail=String(health?.detail??run?.detail??'');
    output.failureClass=run?.status==='NEEDS_KEY'||/failureClass=(?:AUTH|SCHEMA)|httpStatus=(?:401|403)|causeCode=D1_/.test(detail)
      ?'HUMAN_REVIEW_REQUIRED':/failureClass=(?:NETWORK|TIMEOUT)|httpStatus=(?:429|5\d\d)/.test(detail)?'EXECUTION_ERROR':'HUMAN_REVIEW_REQUIRED';
    output.detail=`collector status=${run?.status??'UNKNOWN'}; deterministic failure=${output.failureClass}; ${output.detail}`;
  } else if(run&&String(run.status)==='PARTIAL') {output.dataValid=false;output.failureClass='PARTIAL_DATA';}
  return output;
}

/** The exact A1 projection used by verification and its secret-free diagnostics. */
export function airportPublicationExpectation(measurement:SourceMeasurement) {
  if(measurement.sourceId!=='INCHEON_FLIGHT_DETAIL'||measurement.storageValid!==true||measurement.dataValid!==true||
    !measurement.sample.length||measurement.sample.length>=2000)return null;
  const flights=measurement.sample as unknown as AirportTodayFlightRow[];
  const total=summarizeTodayTopGate(flights);
  return {total:total.departuresTrackedToday,retrievedAt:total.retrievedAt,
    terminals:Object.fromEntries(Object.entries(summarizeTodayTopGateByTerminal(flights)).map(([key,value])=>[key,value.departuresTrackedToday])),
    scope:flightScopeCounts(flights)};
}

/** Exact KORETAIL projection comparison. HTTP success alone never sets publicValid. */
export function matchPublicEvidence(measurement:SourceMeasurement,body:unknown):boolean|null {
  if(!body||typeof body!=='object')return null;
  const summary=body as {mode?:string;serviceDateKst?:string;areas?:Record<string,Record<string,unknown>>;airport?:Record<string,unknown>};
  if(summary.mode!=='live-summary'||summary.serviceDateKst!==buildCoverageContext(measurement.observedAt).kstToday)return null;
  if(measurement.storageValid!==true)return null;
  if(!measurement.sample.length)return null;
  const matches=(actual:unknown,expected:EvidenceRow,fields:Record<string,string>)=>{
    if(!actual||typeof actual!=='object')return false;
    return Object.entries(fields).every(([published,stored])=>(actual as EvidenceRow)[published]===expected[stored]);
  };
  if(measurement.sourceId==='INCHEON_FLIGHT_DETAIL') {
    const expected=airportPublicationExpectation(measurement);
    if(!expected)return null;
    const actual=summary.airport;
    const counts=actual?.departuresTrackedTodayByTerminal as EvidenceRow|undefined;
    const publishedScope=actual?.flightScope as EvidenceRow|undefined;
    return actual?.departuresTrackedToday===expected.total&&
      actual?.departuresTrackedTodayRetrievedAt===expected.retrievedAt&&
      !!counts&&Object.keys(counts).length===Object.keys(expected.terminals).length&&
      Object.entries(expected.terminals).every(([terminal,value])=>counts[terminal]===value)&&
      publishedScope?.capped===false&&Object.entries(expected.scope).every(([key,value])=>publishedScope[key]===value);
  }
  if(measurement.sourceId==='SEOUL_CITYDATA_PPLTN'||measurement.sourceId==='SEOUL_CITYDATA_CMRCL') {
    const population=measurement.sourceId==='SEOUL_CITYDATA_PPLTN';
    return measurement.sample.every(row=>matches(summary.areas?.[String(row.area)]?.[population?'realtime':'commercial'],row,
      population?{observedAt:'observed_at',populationMin:'population_min',populationMax:'population_max',schemaVersion:'schema_version',areaCode:'area_code'}:
        {observedAt:'observed_at',paymentAmountMin:'payment_amount_min',paymentAmountMax:'payment_amount_max',schemaVersion:'schema_version'}));
  }
  if(measurement.sourceId==='KMA_VILAGE_FCST')return measurement.sample.every(row=>{
    const weather=summary.areas?.[String(row.area)]?.weather;
    return Array.isArray(weather)&&weather.some(actual=>matches(actual,row,{issuedAt:'issued_at',targetAt:'target_at',temperatureTenthC:'temperature_tenth_c',precipitationProbability:'precipitation_probability'}));
  });
  if(measurement.sourceId==='INCHEON_PASSENGER_FORECAST') {
    // Today only. Tomorrow is intentionally not verified by today's endpoint.
    // The source requires BOTH days; use explicit dated public evidence to finish the full check.
    const expected=summarizeTodayPassengerForecast(measurement.sample.filter(row=>row.targetDate===summary.serviceDateKst) as unknown as AirportForecastAggregateRow[],summary.serviceDateKst!);
    if(summary.airport?.todayExpectedPassengersTotal!==expected.total||
      JSON.stringify(summary.airport?.todayExpectedPassengersByTerminal)!==JSON.stringify(expected.totalByTerminal))return false;
    return null;
  }
  if(measurement.sourceId.startsWith('INCHEON_DEPARTURE_CONGESTION')) {
    const congestion=summary.airport?.congestion;
    return Array.isArray(congestion)&&measurement.sample.every(row=>congestion.some(actual=>matches(actual,row,
      {terminal:'terminal',zone:'zone',observedAt:'observed_at',waitingCount:'waiting_count',waitTimeMinutes:'wait_time_minutes'})));
  }
  return null;
}
export async function readPublicSummary(fetchImpl:typeof fetch=fetch):Promise<unknown> {
  // Fixed own-origin read, no authenticated provider URL and no cache-busting poll.
  const response=await fetchImpl('https://koretaildata.com/api/live/summary',{signal:AbortSignal.timeout(15000),redirect:'error'});
  if(!response.ok)throw new Error(`public_summary_http_${response.status}`);
  return response.json();
}
export interface PublicEvidenceBundle {today:unknown;tomorrow:unknown}
export async function readPublicEvidence(nowIso:string,fetchImpl:typeof fetch=fetch):Promise<PublicEvidenceBundle> {
  const today=await readPublicSummary(fetchImpl);
  const tomorrow=new Date(Date.parse(buildCoverageContext(nowIso).kstToday+'T00:00:00Z')+86400000).toISOString().slice(0,10);
  const response=await fetchImpl(`https://koretaildata.com/api/live/summary?date=${tomorrow}`,{signal:AbortSignal.timeout(15000),redirect:'error'});
  return {today,tomorrow:response.ok?await response.json():null};
}
export function matchPublicBundle(measurement:SourceMeasurement,bundle:PublicEvidenceBundle):boolean|null {
  if(measurement.sourceId!=='INCHEON_PASSENGER_FORECAST')return matchPublicEvidence(measurement,bundle.today);
  if(measurement.storageValid!==true)return null;
  const days=[...new Set(measurement.sample.map(row=>String(row.targetDate)))].sort();
  if(days.length!==2)return null;
  for(const [index,body] of [bundle.today,bundle.tomorrow].entries()) {
    if(!body||typeof body!=='object')return null;
    const summary=body as {mode?:string;serviceDateKst?:string;airport?:Record<string,unknown>};
    if(summary.mode!=='live-summary'||summary.serviceDateKst!==days[index])return null;
    const expected=summarizeTodayPassengerForecast(measurement.sample.filter(row=>row.targetDate===days[index]) as unknown as AirportForecastAggregateRow[],days[index]);
    const actual=summary.airport?.todayExpectedPassengersByTerminal as Record<string,unknown>|undefined;
    const actualTimes=summary.airport?.passengerForecastRetrievedAtByTerminal as Record<string,unknown>|undefined;
    if(expected.coverage.all!=='COMPLETE'||summary.airport?.todayExpectedPassengersTotal!==expected.total||
      ['T1','T2'].some(terminal=>actual?.[terminal]!==expected.totalByTerminal[terminal]||actualTimes?.[terminal]!==expected.retrievedAtByTerminal[terminal]))return false;
    // Matching totals alone cannot detect a swapped hour: compare the full terminal timelines too.
    const timelines=summary.airport?.passengerForecastTimelineByTerminal as Record<string,unknown>|undefined;
    if(['T1','T2'].some(terminal=>JSON.stringify(timelines?.[terminal])!==JSON.stringify(expected.timelineByTerminal[terminal])))return false;
  }
  return true;
}
export function verifyPublicMeasurement(measurement:SourceMeasurement,bundle:PublicEvidenceBundle):void {
  measurement.publicValid=matchPublicBundle(measurement,bundle);
  if(measurement.publicValid===false&&measurement.dataValid===true&&measurement.storageValid===true)measurement.failureClass='PUBLICATION_MISMATCH';
  measurement.detail=measurement.detail.replace('publication=UNKNOWN',`publication=${measurement.publicValid===null?'UNKNOWN':measurement.publicValid}`);
}
export function sourceObservation(measurement:SourceMeasurement,job:string,interval:number|null):SourceObservation {
  const {run,health}=measurement;
  const age=Date.parse(measurement.observedAt)-Date.parse(String(run?.started_at));
  const unrecorded=!run&&['INCHEON_TRANSFER_FORECAST','KASI_PUBLIC_HOLIDAYS'].includes(measurement.sourceId);
  const facilityRefresh=measurement.sourceId==='INCHEON_FACILITY_DIRECTORY'&&run?.status==='SUCCESS'&&health?.status==='LIVE'
    &&Number.isFinite(age)&&age>=0&&age<FACILITY_REFRESH_DAYS*86400000;
  const runEvidenceUnavailableReason=unrecorded
    ?`collector_runs is not instrumented for ${measurement.sourceId}; source_health=${health?.status??'UNKNOWN'}; inspect workflow execution separately`
    :facilityRefresh?`facility refresh window is ${FACILITY_REFRESH_DAYS} days; provider-free daily skips do not update collector_runs; latest invocation is unverified`:undefined;
  return {sourceId:measurement.sourceId,job,enablement:'SCHEDULE_DEFINED',expectedIntervalMs:interval,
    runEvidenceUnavailableReason,
    lastRun:run?{status:String(run.status),startedAt:String(run.started_at),finishedAt:run.finished_at as string|null,
      recordsRead:Number(run.records_read),recordsWritten:Number(run.records_written),detail:null}:null,
    health:health?{status:String(health.status),lastRetrievedAt:health.last_retrieved_at as string|null,consecutiveFailures:Number(health.consecutive_failures)}:null,
    storedRows:measurement.storedRows,storageReadFailed:measurement.storageReadFailed,coverage:measurement.coverage,
    legitimateSkipStatuses:measurement.publicationPending?['NO_DATA']:undefined,
    payloadProof:measurement.publicationPending?
      {valid:false,failure:'RECOVERY_PENDING',detail:`Awaiting publication of ${measurement.publicationPending}. Prior month verified in storage.`}:
      {valid:measurement.dataValid,failure:measurement.failureClass??'UNKNOWN',detail:measurement.detail},
    collectionFailure:measurement.failureClass,
    // Inspection time is NOT provider publication time. Exact original timestamps
    // are checked in the projection matcher; never relabel now as publishedAt.
    published:measurement.publicValid===null?null:{present:measurement.publicValid,asOf:null}};
}
export const fullyVerified=(measurement:RecoveryVerification)=>verifyRecovery(measurement).verified;
