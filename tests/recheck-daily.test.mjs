import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SqliteD1} from './helpers/operational-sqlite.mjs';
import {OperationalMemory} from '../lib/operational-memory.ts';
import {measureSource, airportPublicationExpectation, observedContract} from '../lib/operational-evidence.ts';
import {publicAreaIds} from '../lib/areas.ts';
import {SUBWAY_AREA_STATIONS,SEOUL_SUBWAY_MAPPING_VERSION} from '../lib/subway-ridership.ts';
import {summarizeSubwayTrend} from '../lib/subway-trend.ts';
import {summarizeScheduledBriefing} from '../lib/scheduled-briefing.ts';
import {lookupAirline} from '../lib/airline-country.ts';
import {sha256} from '../lib/hash.ts';
import {recheckDaily} from '../scripts/recheck-daily.ts';

const day='2026-12-16', at=day+'T00:00:00.000Z', now=day+'T00:10:00.000Z', earlier='2026-12-06T00:00:00.000Z';
const flight='INCHEON_FLIGHT_DETAIL', enrich='INCHEON_DUTY_FREE_ACTUAL', schedule='INCHEON_SCHEDULED_DUTY_FREE';
const bands='INCHEON_TIME_BAND_PASSENGERS', subway='SEOUL_SUBWAY_RIDERSHIP';
const contracts={[flight]:'airport-flight-v1',[enrich]:'airport-a2-enrichment-v1',[schedule]:'airport-schedule-v1',
  [bands]:'incheon-airport-stats-v1',[subway]:'seoul-subway-ridership-v1'};
async function fixture(t) {
  const db=new SqliteD1(), memory=new OperationalMemory(db), sources=[], areas={}, airport={};
  t.after(()=>db.raw.close());
  const put=(table,row)=>db.raw.prepare(`INSERT INTO ${table}(${Object.keys(row)}) VALUES(${Object.keys(row).map(()=>'?')})`).run(...Object.values(row));
  for (const [sourceId,schema_version] of Object.entries(contracts)) {
    const status=sourceId===bands?'OFFICIAL_HISTORICAL':'LIVE';
    const detail=sourceId===flight?'recent 2026-12-13..2026-12-16; today unique physical 1;':sourceId===subway?'latest 2026-12-14; changed rows 4':'verified';
    sources.push({sourceId,status,retrievedAt:at,detail});
    put('source_health',{source_id:sourceId,status,last_retrieved_at:at,schema_version,detail,updated_at:at});
    put('collector_runs',{source_id:sourceId,run_id:sourceId+'-latest',started_at:at,finished_at:at,status:'SUCCESS',records_read:1,records_written:1,detail});
    for (const failureClass of [flight,enrich].includes(sourceId)?['EXECUTION_ERROR','HUMAN_REVIEW_REQUIRED']:['EXECUTION_ERROR']) {
      await memory.recordEvent({parts:{sourceId,failureClass,logicalJob:'collect-production.yml',contractVersion:observedContract(sourceId,{schema_version})},
        kind:'FAILURE',runId:'failed',at:earlier,evidence:'failed'});
    }
  }
  put('airport_flights',{id:'a',source_id:flight,physical_flight_id:'one',record_origin:'LIVE',direction:'departure',flight_number:'KE123',
    terminal:'T1',gate:'20',status:'OK',scheduled_at:day+'T10:00:00+09:00',event_at:at,retrieved_at:at,freshness:'LIVE',
    schema_version:contracts[flight],quality_status:'VALID',source_hash:'a'.repeat(64),a2_source_hash:'b'.repeat(64)});
  const expected=airportPublicationExpectation(await measureSource(db,flight,now,{airportRecovery:true}));
  Object.assign(airport,{departuresTrackedToday:expected.total,departuresTrackedTodayRetrievedAt:expected.retrievedAt,
    departuresTrackedTodayByTerminal:expected.terminals,flightScope:{...expected.scope,capped:false}});
  const row={terminal:'T1',operatingFlight:'KE123',weekdays:'["WED"]',scheduledTime:'10:00',validFrom:day,validTo:day,retrievedAt:at};
  put('airport_scheduled_flights',{physical_schedule_id:'sched',source_id:schedule,season:'winter',valid_from:day,valid_to:day,
    weekdays:row.weekdays,flight_number:row.operatingFlight,terminal:'T1',scheduled_time:'10:00',retrieved_at:at,
    schema_version:contracts[schedule],quality_status:'VALID',source_hash:'f'.repeat(64)});
  airport.scheduledBriefing=summarizeScheduledBriefing([row],day,lookupAirline);
  airport.scheduled=airport.scheduledBriefing.scheduled;
  for(const area of publicAreaIds){
    const st=SUBWAY_AREA_STATIONS[area][0];
    const referenceDate='2026-12-14';
    put('seoul_subway_ridership',{id:area,source_id:subway,dataset_id:'OA-22723',record_origin:'OFFICIAL_DAILY',area,reference_date:referenceDate,
      station_number:st.stationNumber,station_code:st.stationCode,station_name:st.stationName,line_name:st.lineName,boarding_count:10,alighting_count:20,
      mapping_version:SEOUL_SUBWAY_MAPPING_VERSION,retrieved_at:at,schema_version:contracts[subway],quality_status:'VALID',source_hash:'s'});
    const trend=summarizeSubwayTrend(area,[{...st,sourceId:subway,datasetId:'OA-22723',recordOrigin:'OFFICIAL_DAILY',area,referenceDate,boardingCount:10,
      alightingCount:20,mappingVersion:SEOUL_SUBWAY_MAPPING_VERSION,retrievedAt:at,qualityStatus:'VALID'}]);
    areas[area]={subwayRidership:{...trend.latest,trend:trend.trend}};
  }
  const rows=Array.from({length:24},(_,startHour)=>({startHour,endHour:startHour+1,label:String(startHour),aggregate:false,region:null,arrivals:1,departures:2,total:3}));
  const month={operationId:'TIME_BAND_PASSENGERS',month:'2026-11',rows,completeness:'TOTAL_NOT_PROVIDED'};
  put('airport_monthly_stats',{operation_id:month.operationId,month:month.month,payload:JSON.stringify({schemaVersion:contracts[bands],rows,completeness:month.completeness}),
    retrieved_at:at,source_hash:await sha256(month)});
  const summary={mode:'live-summary',readStatus:{status:'COMPLETE'},generatedAt:now,serviceDateKst:day,airport,areas,sources};
  const stats={status:'READY',requestedMonth:'2026-12',current:{TIME_BAND_PASSENGERS:{...month,retrievedAt:at}}};
  let reads=0;
  const check=(usage={rowsRead:100,rowsWritten:20},race=()=>{})=>recheckDaily(db,now,summary,usage,async url=>{
    assert.equal(url,'https://koretaildata.com/api/live/airport-passenger-stats?month=2026-12');
    reads++;race();return Response.json(stats);
  });
  const open=async()=> (await memory.incidents()).filter(i=>i.currentState!=='RESOLVED').map(i=>i.sourceId).sort();
  return {db,summary,stats,check,open,reads:()=>reads};
}

test('seven historical cases close only from newer exact observations, without deleting evidence or counting twice',async t=>{
  const f=await fixture(t);
  assert.equal((await f.open()).length,7);
  await f.check();
  assert.deepEqual(await f.open(),[]);
  await f.check();
  assert.equal(f.reads(),1);
  assert.equal(f.db.raw.prepare('SELECT count(*) n FROM operational_incident_events').get().n,14);
  assert.equal(f.db.raw.prepare('SELECT count(*) n FROM operational_recovery_attempts').get().n,0);
});
test('public drift in every projection, old receipts, or unverified usage cannot clear the ledger',async t=>{
  const f=await fixture(t);
  for(const usage of [null,{rowsRead:3_000_001,rowsWritten:0},{rowsRead:0,rowsWritten:39_500}])await f.check(usage);
  assert.equal(f.reads(),0);
  f.summary.airport.flightScope.T2=5;
  f.summary.areas.hongdae.subwayRidership.alightingCount++;
  f.summary.airport.scheduledBriefing.basis='OFFICIAL_DEPARTURE_SCHEDULE';
  f.stats.current.TIME_BAND_PASSENGERS.rows[0].arrivals++;
  await f.check();
  assert.equal((await f.open()).length,7);
});
test('a newer failed run blocks a stale success, and missing enrichment never borrows flight verification',async t=>{
  const f=await fixture(t);
  f.db.raw.exec("UPDATE airport_flights SET a2_source_hash=NULL");
  f.summary.sources.find(s=>s.sourceId===subway).retrievedAt=earlier;
  await f.check(undefined,()=>f.db.raw.prepare("INSERT INTO collector_runs(run_id,source_id,started_at,status) VALUES('later',?,?,'ERROR')").run(bands,now));
  assert.deepEqual(await f.open(),[bands,enrich,enrich,subway].sort());
});
