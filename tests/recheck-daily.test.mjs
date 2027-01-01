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

// The collector writes its SUCCESS before the enclosing recovery records its
// unverified result. The ledger trigger advances last_seen again at completion.
async function pendingRecovery(t) {
  const f=await fixture(t), memory=new OperationalMemory(f.db);
  const parts={sourceId:bands,failureClass:'EXECUTION_ERROR',logicalJob:'collect-production.yml',
    contractVersion:observedContract(bands,{schema_version:contracts[bands]})};
  const {fingerprint}= (await memory.incidents(bands))[0];
  const runId='12345-1-2:airport_monthly_stats', start='2026-12-15T23:59:50.000Z', end=day+'T00:00:04.000Z';
  const record=(kind,when,run=runId)=>memory.recordEvent({parts,kind,runId:run,at:when,evidence:'observed'});
  await record('RECOVERY_STARTED',start);
  f.db.raw.prepare(`INSERT INTO operational_recovery_attempts(attempt_id,execution_id,fingerprint,source_id,
    failure_class,contract_version,logical_job,target_date,scheduled_slot,operation,attempt_number,started_at,
    completed_at,outcome,verified,mode) VALUES(?,?,?,?,?,?,?,?,?,'REDISPATCH_SAME_WORKFLOW',2,?,?,'PUBLIC_UNVERIFIED',0,'EXISTING_RUN')`)
    .run(bands+'|'+runId,'execution',fingerprint,bands,parts.failureClass,parts.contractVersion,parts.logicalJob,day,start.slice(0,16),start,end);
  await record('RECOVERY_RESULT',end);
  assert.equal((await memory.incidents(bands))[0].currentState,'DEGRADED');
  return {...f,record,end,read:async()=>(await memory.incidents(bands))[0]};
}

test('a successful collector inside the exact pending recovery can be verified without another collection',async t=>{
  const f=await pendingRecovery(t);
  const before=await f.read();
  assert.equal(before.lastSeen,f.end);
  await f.check();
  assert.equal((await f.read()).currentState,'RESOLVED');
  assert.equal((await f.read()).occurrenceCount,before.occurrenceCount);
  await f.check();
  assert.equal(f.reads(),1);
});

test('wrong, absent, superseded or ambiguous recovery evidence stays unresolved',async t=>{
  for(const change of [
    "DELETE FROM operational_recovery_attempts",
    "UPDATE operational_recovery_attempts SET attempt_id='foreign'",
    "UPDATE operational_recovery_attempts SET started_at='2026-12-16T00:00:03.000Z'",
    "UPDATE operational_recovery_attempts SET mode='CONTROLLED'",
    "UPDATE operational_recovery_attempts SET attempt_number=1",
    "UPDATE operational_recovery_attempts SET contract_version='older'",
    "UPDATE operational_recovery_attempts SET target_date='2026-12-15'",
    "DELETE FROM operational_incident_events WHERE kind='RECOVERY_STARTED'",
  ]) {
    const f=await pendingRecovery(t);
    f.db.raw.exec(change);
    await f.check();
    assert.equal((await f.read()).currentState,'DEGRADED',change);
  }
  for(const kind of ['FAILURE','HUMAN_REVIEW']) {
    const f=await pendingRecovery(t);
    await f.record(kind,at,'race');
    await f.check();
    assert.notEqual((await f.read()).currentState,'RESOLVED');
  }
  const drift=await pendingRecovery(t);
  drift.stats.current.TIME_BAND_PASSENGERS.rows[0].departures++;
  await drift.check();
  assert.equal((await drift.read()).currentState,'DEGRADED');
});

test('a concurrent failure or same-time competing collector prevents closing a pending retry',async t=>{
  const race=await pendingRecovery(t);
  await race.check(undefined,()=>race.db.raw.prepare("INSERT INTO collector_runs(run_id,source_id,started_at,status) VALUES('competing',?,?,'ERROR')").run(bands,at));
  assert.notEqual((await race.read()).currentState,'RESOLVED');
  const late=await pendingRecovery(t);
  await late.check(undefined,()=>late.db.raw.prepare(`INSERT INTO operational_incident_events
    (event_id,fingerprint,source_id,failure_class,contract_version,logical_job,kind,run_id,at,evidence)
    SELECT 'late-failure',fingerprint,source_id,failure_class,contract_version,logical_job,'FAILURE','late',?,'late'
    FROM operational_incidents WHERE source_id=?`).run(late.end,bands));
  assert.equal((await late.read()).currentState,'OPEN');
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

const maintenanceAt=Date.parse(day+'T00:40:00Z');
const owner={
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_RUN_ATTEMPT:'1',
  GITHUB_WORKFLOW_REF:'rudvh1016-gif/retailpulse-korea/.github/workflows/collect-realtime.yml@refs/heads/main',
  RPK_MAINTENANCE_UTC:day+'T00:37Z',
};
const observed={rowsWritten:13118,rowsRead:15000,unmeasuredStatements:0};
const current={rowsWritten:13160,rowsRead:50000};

test('account usage failure, reserved reads and reserved writes remain distinct closed gates',async t=>{
  const f=await fixture(t);
  for(const [usage,reason] of [[null,'ACCOUNT_USAGE_UNAVAILABLE'],[{rowsWritten:0,rowsRead:NaN},'ACCOUNT_USAGE_UNAVAILABLE'],
    [{rowsWritten:39001,rowsRead:0},'WRITE_RESERVE'],[{rowsWritten:0,rowsRead:2950001},'READ_RESERVE']]){
    const result=await f.check(usage);
    assert.equal(result.state,'BUDGET_UNVERIFIED_OR_RESERVED');
    assert.equal(result.reason,reason);
  }
  assert.equal((await f.open()).length,7);
  assert.equal(f.reads(),0);
});

test('scheduled follow-up rejects stale tickets, missing usage and unmeasured or excessive local spend before D1 or public reads',async ()=>{
  const {recheckAfterMaintenance}=await import('../scripts/recheck-daily.ts');
  let requests=0;
  const blocked=()=>{requests++;throw Error('unexpected I/O')};
  const run=(local,usage,env=owner,clock=()=>maintenanceAt)=>recheckAfterMaintenance(
    {prepare:blocked},env,local,async()=>usage,blocked,clock);
  for(const [local,usage,reason] of [[observed,null,'ACCOUNT_USAGE_UNAVAILABLE'],
    [{...observed,unmeasuredStatements:1},current,'LOCAL_USAGE_UNAVAILABLE'],
    [{...observed,rowsRead:-1},current,'LOCAL_USAGE_UNAVAILABLE'],
    [observed,{...current,rowsWritten:26000},'WRITE_RESERVE'],
    [observed,{...current,rowsRead:2940000},'READ_RESERVE']]){
    assert.equal((await run(local,usage)).reason,reason);
  }
  for(const env of [{...owner,GITHUB_RUN_ATTEMPT:'2'},{...owner,GITHUB_WORKFLOW_REF:'manual',RPK_MAINTENANCE_UTC:''}]){
    assert.equal((await run(observed,current,env)).state,'OUTSIDE_WINDOW');
  }
  assert.equal((await run(observed,current,owner,()=>maintenanceAt+90*60000)).state,'OUTSIDE_WINDOW');
  assert.equal(requests,0);
});

test('morning check uses today’s public values, counts remaining incidents and never substitutes the official schedule',async t=>{
  const {recheckAfterMaintenance}=await import('../scripts/recheck-daily.ts');
  const f=await fixture(t);
  f.summary.airport.scheduledBriefing.basis='OFFICIAL_DEPARTURE_SCHEDULE';
  let calls=0;
  const get=async url=>{
    calls++;
    if(url==='https://koretaildata.com/api/live/summary')return Response.json(f.summary);
    assert.equal(url,'https://koretaildata.com/api/live/airport-passenger-stats?month=2026-12');
    return Response.json(f.stats);
  };
  const run=()=>recheckAfterMaintenance(f.db,owner,observed,async()=>current,get,()=>maintenanceAt);
  const first=await run();
  assert.equal(first.state,'CHECKED');
  assert.equal(first.results[schedule],'FALLBACK_NOT_PUBLISHED');
  assert.equal(first.remaining,1);
  assert.deepEqual(await f.open(),[schedule]);
  assert.equal(calls,2);
  f.summary.airport.scheduledBriefing.basis='PARTIAL_SCHEDULE';
  assert.equal((await run()).remaining,0);
  assert.deepEqual(await f.open(),[]);
  assert.equal((await run()).remaining,0);
  assert.equal(calls,3);
  assert.equal(f.db.raw.prepare('SELECT count(*) n FROM operational_incident_events').get().n,14);
});

test('unreachable published values or a window expiring while fetching evidence cannot close an incident',async t=>{
  const {recheckAfterMaintenance}=await import('../scripts/recheck-daily.ts');
  const f=await fixture(t);
  let clock=maintenanceAt;
  const run=get=>recheckAfterMaintenance(f.db,owner,observed,async()=>current,get,()=>clock);
  assert.equal((await run(async()=>new Response(null,{status:503}))).state,'PUBLICATION_UNVERIFIED');
  assert.equal((await run(async()=>{clock+=90*60000;return Response.json(f.summary)})).state,'OUTSIDE_WINDOW');
  assert.equal((await f.open()).length,7);
});

test('late receipt during month comparison is counted in the final ledger read',async t=>{
  const f=await fixture(t);
  const result=await f.check({rowsRead:2950000,rowsWritten:39000},()=>{
    f.db.raw.prepare("INSERT INTO collector_runs(run_id,source_id,started_at,status) VALUES('newer',?,?,'ERROR')").run(bands,now);
  });
  assert.equal(result.results[bands],'RECHECK_LEDGER');
  assert.equal(result.remaining,1);
  assert.deepEqual(await f.open(),[bands]);
});

test('A1 accepts only the exact private glance evidence attached by the producer',async t=>{
  const f=await fixture(t);
  const {AIRPORT_SIDES_VERSION}=await import('../lib/airport-sides.ts');
  const base=f.summary.sources.find(s=>s.sourceId===flight).detail;
  const suffix='; glance-v1 '+AIRPORT_SIDES_VERSION+' 1,0,0,0,0 '+'a'.repeat(64);
  const setDetail=f.db.raw.prepare('UPDATE collector_runs SET detail=? WHERE source_id=?');
  for(const bad of [base+'x'+suffix,base+suffix+'x',base+suffix+suffix,base+suffix.replace('1,0,0','2,0,0'),base+suffix.replace(AIRPORT_SIDES_VERSION,'wrong')]){
    setDetail.run(bad,flight);
    await f.check();
    assert.equal((await f.open()).length,4);
  }
  setDetail.run(base+suffix,flight);
  f.summary.airport.flightScope.T1=0;
  await f.check();
  assert.equal((await f.open()).length,4);
  f.summary.airport.flightScope.T1=1;
  await f.check();
  assert.deepEqual(await f.open(),[]);
});

test('standby must match the entire independently published aggregate while the official schedule stays selected',async t=>{
 const f=await fixture(t);
 const a=f.summary.airport;
 const expected=structuredClone(a.scheduledBriefing);
 a.scheduledBriefing.basis='OFFICIAL_DEPARTURE_SCHEDULE';
 a.scheduled[0].flights=45;
 for(const bad of [{serviceDateKst:'2026-12-15'},{capped:true},{scheduled:[]},{ranking:{}},{basis:'OFFICIAL_DEPARTURE_SCHEDULE'}]){
  a.standbySchedule={...expected,...bad};
  assert.equal((await f.check()).remaining,1);
  assert.deepEqual(await f.open(),[schedule]);
 }
 a.standbySchedule=expected;
 assert.equal((await f.check()).remaining,0);
 assert.equal(a.scheduled[0].flights,45);
 assert.equal((await f.check()).remaining,0);
 assert.equal(f.db.raw.prepare('SELECT count(*) n FROM operational_incident_events').get().n,14);
});

test('facility and route failures stay open until both terminal samples and the stored country month agree',async t=>{
  const f=await fixture(t),db=f.db,memory=new OperationalMemory(db);
  await f.check();
  const facility='INCHEON_FACILITY_DIRECTORY',routes='INCHEON_ROUTE_COUNTRY_PASSENGERS';
  const put=(table,row)=>db.raw.prepare(`INSERT INTO ${table}(${Object.keys(row)}) VALUES(${Object.keys(row).map(()=>'?')})`).run(...Object.values(row));
  for(const sourceId of [facility,routes]){
    const status=sourceId===facility?'LIVE':'OFFICIAL_HISTORICAL';
    const detail=sourceId===facility?'facilities 2; terminals T1:1,T2:1; groups SHOP:2':'verified';
    const schema_version=sourceId===facility?'airport-facility-v1':contracts[bands];
    f.summary.sources.push({sourceId,status,retrievedAt:at,detail});
    put('source_health',{source_id:sourceId,status,last_retrieved_at:at,schema_version,detail,updated_at:at});
    put('collector_runs',{source_id:sourceId,run_id:sourceId+'-latest',started_at:at,finished_at:at,status:'SUCCESS',records_read:2,records_written:2,detail});
    await memory.recordEvent({parts:{sourceId,failureClass:'EXECUTION_ERROR',logicalJob:'collect-production.yml',contractVersion:observedContract(sourceId,{schema_version})},kind:'FAILURE',runId:'old',at:earlier,evidence:'timeout'});
  }
  for(const terminal of ['T1','T2'])put('airport_facility',{facility_id:terminal,terminal,source_id:facility,name_ko:terminal,category_group:'SHOP',retrieved_at:at,schema_version:'airport-facility-v1',quality_status:'VALID',source_hash:'a'.repeat(64)});
  const rows=[{label:'일본',region:'아시아',aggregate:false,departures:11,arrivals:10,total:21,startHour:null,endHour:null}];
  const month={operationId:'ROUTE_COUNTRY_PASSENGERS',month:'2026-11',rows,completeness:'TOTAL_NOT_PROVIDED'};
  put('airport_monthly_stats',{operation_id:month.operationId,month:month.month,payload:JSON.stringify({schemaVersion:contracts[bands],rows,completeness:month.completeness}),retrieved_at:at,source_hash:await sha256(month)});
  const check=valid=>recheckDaily(db,now,f.summary,{rowsRead:10,rowsWritten:1},async url=>{
    const terminal=new URL(url).searchParams.get('terminal');
    if(!terminal)return Response.json({...f.stats,current:{ROUTE_COUNTRY_PASSENGERS:{...month,retrievedAt:at,rows:valid?rows:[]}}});
    return Response.json({mode:'airport-facilities',basis:'OFFICIAL_PUBLISHED_HOURS',scope:{terminal},hasMore:false,facilities:[{terminal,facilityId:terminal,nameKo:valid?terminal:'T1',retrievedAt:at}]});
  });
  assert.equal((await check(false)).remaining,2);
  assert.deepEqual(await f.open(),[facility,routes]);
  const result=await check(true);
  assert.equal(result.remaining,0,JSON.stringify(result));
  assert.deepEqual(await f.open(),[]);
});

test('preserved rows cannot certify a facility refresh without the exact current membership',async t=>{
  const {recordMembership}=await import('../lib/facility-membership.ts');
  const f=await fixture(t), db=f.db;
  await f.check();
  const sourceId='INCHEON_FACILITY_DIRECTORY',schema_version='airport-facility-v1';
  const detail='facilities 2; terminals T1:1,T2:1; groups SHOP:2';
  const put=(table,row)=>db.raw.prepare(`INSERT INTO ${table}(${Object.keys(row)}) VALUES(${Object.keys(row).map(()=>'?')})`).run(...Object.values(row));
  f.summary.sources.push({sourceId,status:'LIVE',retrievedAt:at,detail});
  put('source_health',{source_id:sourceId,status:'LIVE',last_retrieved_at:at,schema_version,detail,updated_at:at});
  put('collector_runs',{source_id:sourceId,run_id:'new-directory',started_at:at,finished_at:at,status:'SUCCESS',records_read:2,records_written:0,detail});
  await new OperationalMemory(db).recordEvent({parts:{sourceId,failureClass:'EXECUTION_ERROR',logicalJob:'collect-production.yml',contractVersion:schema_version},kind:'FAILURE',runId:'old',at:earlier,evidence:'timeout'});
  const members=['T1','T2'].map(terminal=>({terminal,facilityId:terminal,sourceHash:'a'.repeat(64)}));
  for(const row of [...members,{...members[0],facilityId:'old'}])put('airport_facility',{facility_id:row.facilityId,terminal:row.terminal,source_id:sourceId,name_ko:row.facilityId,category_group:'SHOP',retrieved_at:earlier,schema_version,quality_status:'VALID',source_hash:row.sourceHash});
  const check=()=>recheckDaily(db,now,f.summary,{rowsRead:10,rowsWritten:2},async url=>{
    const terminal=new URL(url).searchParams.get('terminal');
    const facilities=(terminal==='T1'?['old','T1']:['T2']).map(id=>({terminal,facilityId:id,nameKo:id,retrievedAt:earlier}));
    return Response.json({mode:'airport-facilities',basis:'OFFICIAL_PUBLISHED_HOURS',scope:{terminal},hasMore:false,facilities});
  });
  assert.equal((await check()).remaining,1);
  await recordMembership(db,at,members);
  db.raw.exec("UPDATE airport_facility SET source_hash='wrong' WHERE facility_id='T2'");
  assert.equal((await check()).remaining,1);
  db.raw.prepare("UPDATE airport_facility SET source_hash=? WHERE facility_id='T2'").run(members[1].sourceHash);
  const result=await check();
  assert.equal(result.remaining,0,JSON.stringify(result));
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM airport_facility').get().n,3);
});

test('public symptoms are separate from recovery and never expose private details',async t=>{
  const f=await fixture(t);
  for(const source of f.summary.sources)source.status=source.sourceId===subway?'STALE':'ERROR';
  f.summary.airport.scheduledBriefing.basis='OFFICIAL_DEPARTURE_SCHEDULE';
  const result=await f.check();
  assert.equal(result.remaining,7);
  assert.equal(result.publicStatus[subway],'STALE');
  assert.equal(result.publicStatus[enrich],'ERROR');
  assert.equal(result.officialScheduleSelected,true);
  assert.equal(result.results[enrich],'NEWER_RECEIPT_UNVERIFIED');
  assert.equal((await f.open()).length,7);
  assert.ok(!JSON.stringify(result).includes('today unique physical'));
});
test('ambiguous or unexpected public data cannot pass as live',async t=>{
  const f=await fixture(t);
  f.summary.sources.push({...f.summary.sources.find(r=>r.sourceId===flight)});
  f.summary.sources.find(r=>r.sourceId===subway).status='sensitive text';
  f.summary.sources=f.summary.sources.filter(r=>r.sourceId!==enrich);
  const r=await f.check();
  assert.equal(r.publicStatus[flight],'DUPLICATE');
  assert.equal(r.publicStatus[enrich],'MISSING');
  assert.equal(r.publicStatus[subway],'UNKNOWN');
  assert.ok(!JSON.stringify(r).includes('sensitive text'));
  assert.ok(r.remaining>=5);
});

test('late scheduled collection gets one bounded reconciliation after the early morning check',async t=>{
 const {recheckAfterCollection}=await import('../scripts/recheck-daily.ts');
 const f=await fixture(t), when=Date.parse(day+'T01:00:00Z');
 const job={GITHUB_EVENT_NAME:'schedule',GITHUB_REF:'refs/heads/main',GITHUB_RUN_ATTEMPT:'1',RPK_HANDOFF:'daily',
   GITHUB_WORKFLOW_REF:'rudvh1016-gif/retailpulse-korea/.github/workflows/collect-production.yml@refs/heads/main'};
 let reads=0;
 const get=async url=>{
   reads++;
   if(url==='https://koretaildata.com/api/live/summary')return Response.json(f.summary);
   assert.equal(url,'https://koretaildata.com/api/live/airport-passenger-stats?month=2026-12');
   return Response.json(f.stats);
 };
 const run=(override={},budget=current,clock=()=>when,local=observed)=>recheckAfterCollection(
   f.db,{...job,...override},when-60000,local,async()=>budget,get,clock);
 for(const env of [{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_REF:'refs/heads/other'},{GITHUB_EVENT_NAME:'workflow_dispatch'},
   {GITHUB_WORKFLOW_REF:'other'},{RPK_HANDOFF:'weather'}])assert.equal((await run(env)).state,'OUTSIDE_WINDOW');
 assert.equal((await run({},current,()=>when+86400000)).state,'OUTSIDE_WINDOW');
 assert.equal((await run({},null)).reason,'ACCOUNT_USAGE_UNAVAILABLE');
 assert.equal((await run({},{...current,rowsWritten:30000})).reason,'WRITE_RESERVE');
 assert.equal((await run({},current,()=>when,{...observed,unmeasuredStatements:1})).reason,'LOCAL_USAGE_UNAVAILABLE');
 assert.equal(reads,0);assert.equal((await f.open()).length,7);
 assert.equal((await run()).remaining,0);assert.equal(reads,2);
 assert.equal((await run()).remaining,0);assert.equal(reads,2);
 assert.equal(f.db.raw.prepare('SELECT count(*) n FROM operational_recovery_attempts').get().n,0);
});
