import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SqliteD1} from './helpers/operational-sqlite.mjs';
import {measureSource,sourceObservation} from '../lib/operational-evidence.ts';
import {evaluateSource} from '../lib/source-lifecycle.ts';
import {sha256} from '../lib/hash.ts';
import {watchDailyRun,decideDailyRun} from '../scripts/daily-collection-guard.mjs';
import {dispatchScheduledCollection,REALTIME_CRON} from '../lib/realtime-dispatch.ts';
import {departureScope} from '../scripts/check-airport-home.mjs';
import {OperationalMemory} from '../lib/operational-memory.ts';
import {recordExistingCompletion} from '../lib/operational-bookkeeping.ts';
import {summarizeTodayPassengerForecast} from '../lib/airport-today-summary.ts';

const jan='2027-01-01T00:00:00.000Z';
test('a complete accumulated count can differ from the latest scan and cannot identify rows for deletion',()=>{
 const serviceDateKst='2027-01-01',receipt={sourceId:'INCHEON_FLIGHT_DETAIL',status:'LIVE',retrievedAt:jan,
   detail:'recent 2026-12-29..2027-01-01; pages 102; today unique physical 2; changed rows 1'};
 const summary={mode:'live-summary',serviceDateKst,airport:{flightScope:{capped:false,total:3},departuresTrackedToday:3},sources:[receipt]};
 const flights={mode:'live-flights',serviceDateKst,truncated:false,flights:['a','b','c'].map(physicalFlightId=>
   ({direction:'departure',scheduledAt:jan,physicalFlightId}))};
 assert.deepEqual(departureScope(summary,flights,serviceDateKst),{latest:2,stored:3});
 assert.equal(departureScope(summary,{...flights,truncated:true},serviceDateKst),undefined);
 receipt.retrievedAt='2026-12-31T00:00:00Z';
 assert.equal(departureScope(summary,flights,serviceDateKst),undefined);
});
async function monthly(t,operationId,opts={}){
 const db=new SqliteD1(); t.after(()=>db.raw.close());
 const source='INCHEON_'+operationId;
 const detail=opts.detail??'requests 2; stored 0; unchanged 0; months kept 12 (2025-12..2026-11); not published 2026-12';
 const stamp=opts.stamp??jan;
 db.raw.prepare('INSERT INTO collector_runs(run_id,source_id,started_at,finished_at,status,records_read,records_written,detail) VALUES(?,?,?,?,?,0,0,?)')
   .run('run',source,stamp,stamp,opts.status??'NO_DATA',detail);
 db.raw.prepare('INSERT INTO source_health(source_id,status,last_retrieved_at,consecutive_failures,schema_version,detail,updated_at) VALUES(?,?,?,0,?,?,?)')
   .run(source,'OFFICIAL_HISTORICAL',stamp,'incheon-airport-stats-v1',opts.healthDetail??detail,stamp);
 const month=opts.month??'2026-11';
 const rows=[{label:'public',arrivals:4,departures:2,total:6,aggregate:false}];
 const completeness='COMPLETE';
 if(!opts.empty)db.raw.prepare('INSERT INTO airport_monthly_stats(operation_id,month,payload,source_hash,retrieved_at) VALUES (?,?,?,?,?)')
   .run(operationId,month,JSON.stringify({schemaVersion:'incheon-airport-stats-v1',rows,completeness}),
     opts.hash??await sha256({operationId,month,rows,completeness}),'2026-12-10T00:00:00Z');
 const m=await measureSource(db,source,stamp);
 const verdict=evaluateSource(sourceObservation(m,'collect-production.yml',86400000),stamp);
 return {m,verdict};
}
for(const op of ['ROUTE_COUNTRY_PASSENGERS','TIME_BAND_PASSENGERS'])test('January wait checks the correct stored November result for '+op,async t=>{
 const {m,verdict}=await monthly(t,op);
 assert.equal(m.storedRows,1);
 assert.equal(verdict.walk.state,'RECOVERY_PENDING');
 assert.equal(verdict.severity,'DEGRADED');
 assert.match(verdict.walk.trail.at(-1).evidence,/2026-12/);
 assert.equal(m.publicValid,null);
});
test('missing storage, incorrect month, stale evidence, bad hash and provider errors never receive release grace',async t=>{
 for(const opts of [{empty:true},{hash:'x'},{month:'2026-10'},{month:'2026-12'},{stamp:'2027-01-08T15:00:00Z'},
  {detail:'not published 2026-12'},{status:'ERROR'},{healthDetail:'failed'}]){
  const {verdict}=await monthly(t,'ROUTE_COUNTRY_PASSENGERS',opts);
  assert.equal(verdict.severity,'ERROR',JSON.stringify(opts));
 }
});

const ticket='2026-12-31T21:22Z', now=new Date('2026-12-31T21:23Z');
test('a new primary verifies the two full public forecast series and refuses stale, swapped or raced data',async t=>{
 for(const scenario of ['ok','swapped','race','error','future','no-incident']){
  const sourceId='INCHEON_PASSENGER_FORECAST',contractVersion='airport-passenger-forecast-v1';
  const db=new SqliteD1(),memory=new OperationalMemory(db);
  t.after(()=>db.raw.close());
  const stamp=s=>'2026-12-31T00:00:'+s+'.000Z';
  if(scenario!=='no-incident')await memory.recordEvent({parts:{sourceId,contractVersion,logicalJob:'collect-forecast.yml',failureClass:'EXECUTION_ERROR'},
    kind:'FAILURE',runId:'old',at:stamp('01'),evidence:'timeout'});
  db.raw.prepare('INSERT INTO collector_runs(run_id,source_id,started_at,finished_at,status,records_read,records_written,detail) VALUES(?,?,?,?,?,8,8,?)')
    .run('forecast',sourceId,stamp('06'),stamp('07'),'SUCCESS','complete');
  db.raw.prepare('INSERT INTO source_health(source_id,status,last_retrieved_at,consecutive_failures,schema_version,detail,updated_at) VALUES(?,?,?,0,?,?,?)')
    .run(sourceId,'LIVE',stamp('05'),contractVersion,'complete',stamp('08'));
  const days=['2026-12-31','2027-01-01','2027-01-02'];
  const bodies=days.slice(0,2).map((day,i)=>{
    const sample=['T1','T2'].flatMap(terminal=>['00','12'].map(hour=>({
      terminal,direction:'departure',isAggregate:1,targetDate:day,timeBandRaw:hour,targetStartAt:day+'T'+hour+':00:00+09:00',
      targetEndAt:hour==='00'?day+'T12:00:00+09:00':days[i+1]+'T00:00:00+09:00',
      expectedPassengers:hour==='00'?100:200,retrievedAt:stamp('05')})));
    for(const row of sample)db.raw.prepare(`INSERT INTO airport_passenger_forecast
      (id,source_id,record_origin,terminal,direction,zone,is_aggregate,target_date,time_band_raw,target_start_at,
       target_end_at,expected_passengers,retrieved_at,schema_version,quality_status,source_hash) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(day+row.terminal+row.timeBandRaw,sourceId,'OFFICIAL',row.terminal,'departure','all',1,day,row.timeBandRaw,
        row.targetStartAt,row.targetEndAt,row.expectedPassengers,row.retrievedAt,contractVersion,'VALID','a'.repeat(64));
    const s=summarizeTodayPassengerForecast(sample,day);
    return {mode:'live-summary',serviceDateKst:day,generatedAt:stamp(scenario==='future'?'59':'10'),readStatus:{status:'COMPLETE'},
      sources:[{sourceId,status:'LIVE',retrievedAt:stamp('05'),detail:'complete'}],
      airport:{todayExpectedPassengersTotal:s.total,todayExpectedPassengersByTerminal:s.totalByTerminal,
        passengerForecastRetrievedAtByTerminal:s.retrievedAtByTerminal,passengerForecastTimelineByTerminal:s.timelineByTerminal}};
  });
  let calls=0;
  const run=()=>recordExistingCompletion(db,{source:'airport_passenger_forecast',status:'SUCCESS',records:8,mode:'PRIMARY'},
   {runId:'primary',startedAt:stamp('02'),completedAt:stamp('09'),attempt:1},{fetchImpl:async url=>{
    assert.match(url,/^https:\/\/koretaildata\.com\/api\/live\/summary/);
    if(++calls===2){
      if(scenario==='swapped')bodies[1].airport.passengerForecastTimelineByTerminal.T2.reverse();
      if(scenario==='race')db.raw.exec("UPDATE airport_passenger_forecast SET expected_passengers=1");
      if(scenario==='error')throw Error('offline');
    }
    return Response.json(bodies[Number(url.includes('?date='))]);
   }});
  await run();
  if(scenario==='ok')await run();
  assert.equal(calls,scenario==='no-incident'?0:2,scenario);
  assert.equal((await memory.incidents(sourceId))[0]?.currentState==='RESOLVED',scenario==='ok',scenario);
 }
});
const parent={id:12,head_branch:'main',event:'workflow_dispatch',status:'in_progress',
  created_at:'2026-12-31T21:22:40Z',path:'.github/workflows/collect-realtime.yml'};
const page=(key,rows)=>({[key]:rows,total_count:rows.length});
const api=(daily,parents,jobs=[])=>async path=>path.includes('/jobs?')?page('jobs',jobs):
 page('workflow_runs',path.includes('collect-production')?daily:parents);
test('06:22 uses the existing realtime alarm and a late native run sees this earlier recovery',async()=>{
 let sent;
 await dispatchScheduledCollection(REALTIME_CRON,{GITHUB_DISPATCH_TOKEN:'test'},async (url,init)=>{
   sent=JSON.parse(init.body);return new Response(null,{status:204});
 },undefined,Date.parse(ticket));
 assert.equal(sent.inputs.daily_watch_utc,ticket);
 assert.equal(await watchDailyRun(ticket,now,api([],[parent]),12),'MISSING');
 const native={...parent,id:13,event:'schedule',created_at:'2026-12-31T21:25:01Z',path:'.github/workflows/collect-production.yml'};
 assert.equal(await decideDailyRun({id:13,event:'schedule',ticket:'',now:new Date('2026-12-31T21:26Z')},
  api([native],[{...parent,status:'completed'}],[{name:'recover_missing_daily / collect',conclusion:'success'}])),false);
});
test('the later watcher distinguishes verification-only failure from failed collection, never replays either',async()=>{
 const at=new Date('2026-12-31T22:23:00Z'), alarm='2026-12-31T22:22Z';
 const current={...parent,id:24,created_at:at.toISOString()};
 for(const [collect,verify,expected] of [['success','failure','VERIFY_FAILED'],['failure','success','COLLECTION_FAILED'],['success','success','RECOVERY_PRESENT']]){
  const check=api([],[current,{...parent,status:'completed'}],[{name:'recover_missing_daily / collect',conclusion:collect},
   {name:'recover_missing_daily / verify_airport_home',conclusion:verify}]);
  assert.equal(await watchDailyRun(alarm,at,check,24),expected);
  assert.equal(await decideDailyRun({id:24,event:'workflow_dispatch',ticket:alarm,now:at},check),false);
  const native={...parent,id:13,event:'schedule',status:'completed',path:'.github/workflows/collect-production.yml'};
  const normal=api([native],[current],[{name:'collect',conclusion:collect},{name:'verify_airport_home',conclusion:verify}]);
  assert.equal(await watchDailyRun(alarm,at,normal,24),expected==='RECOVERY_PRESENT'?'PRESENT':expected);
 }
});
test('bounded retries alternate standard pools only on a one-shot congestion or target-locked forecast handoff',()=>{
 const yaml=readFileSync('.github/workflows/collect-attempt.yml','utf8');
 const pool=yaml.slice(yaml.indexOf('runs-on:'),yaml.indexOf('timeout-minutes:')).replace(/\s+/g,' ');
 assert.match(pool,/visibility == 'public' && inputs.attempt == 2 &&/);
 assert.match(pool,/handoff_mode == 'realtime' && inputs.a4_max_attempts_per_request == '1'/);
 assert.match(pool,/handoff_mode == 'weather' && inputs.expected_issuance != ''/);
 assert.match(pool,/handoff_mode == 'forecast' && inputs.expected_forecast_date != ''/);
 assert.match(pool,/&& 'ubuntu-24.04-arm' \|\| 'ubuntu-latest'/);
 assert.doesNotMatch(pool,/daily|weekly|attempt == [13]/);
 for(const script of ['collect-airport-midnight-direct','recover-airport-publication']){
  assert.match(readFileSync('scripts/'+script+'.ts','utf8'),/AIRPORT_FETCH:\s*airportFetch\(\)/);
 }
});
