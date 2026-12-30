import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import { DAILY_RECOVERY_SOURCES, dailyAirportRecovery, collectionHandoff, weatherAttemptLimit } from '../lib/congestion-retry.ts';

const a4 = ['airport_congestion','airport_congestion_t2'];
const timeout = source => ({source, status:'ERROR', providerRequests:1, detail:'failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT attempts=1'});
const success = source => ({source, status:'SUCCESS'});

test('handoff requires a complete result set and covers every failed terminal',()=>{
 const [t1,t2]=a4.map(timeout);
 assert.equal(collectionHandoff('realtime',[t1,t2],1),a4.join(','));
 assert.equal(collectionHandoff('realtime',[success(a4[0]),t2],1),a4[1]);
 assert.equal(collectionHandoff('realtime',[{...t1,status:'PARTIAL',detail:'incomplete page'},t2],1),a4[1]);
 for(const results of [[t1],[t1,t1],[t1,{...t2,providerRequests:undefined}],[t1,{...t2,status:'NEEDS_KEY'}],[t1,{...t2,detail:'failureClass=AUTH'}],
   [t1,{...t2,detail:t2.detail+' retryDeferred=true'}],a4.map(success)]) {
   assert.equal(collectionHandoff('realtime',results,1),'');
 }
 assert.equal(collectionHandoff('realtime',[t1,t2],2),'');
 assert.equal(collectionHandoff(undefined,[t1,t2],1),'');
});

test('weather redistributes the existing primary budget and terminates both ladders',()=>{
 for(const [source,limits] of [['weather',[2,1]],['weather_recovery',[2,2,3]]]){
   assert.deepEqual(limits.map((_,i)=>weatherAttemptLimit(source,i+1)),limits);
   for(const attempt of [1,2,3]){
     const row={source,status:'ERROR',providerRequests:2,detail:'grids ok 0/1; failed grid 60,127: failureClass=TIMEOUT'};
     assert.equal(collectionHandoff('weather',[row],attempt),attempt<limits.length?'true':'');
     for(const detail of ['failureClass=AUTH','failureClass=HTTP httpStatus=429','failureClass=TIMEOUT retryDeferred=true','failureClass=SCHEMA','']) {
       assert.equal(collectionHandoff('weather',[{...row,detail:'grids ok 0/1; '+detail}],attempt),'');
     }
   }
 }
});

test('daily restart is restricted to the exact pre-storage population change',()=>{
 const row={source:'airport_recent',status:'ERROR',detail:'failureStage=FETCH failureClass=VALIDATION causeCode=A1_TODAY_POPULATION_CHANGED_PAGE_75 attempts=1 elapsedMs=0 retryExhausted=false'};
 assert.equal(collectionHandoff('daily',[row,success('airport_enrichment')],1),'true');
 assert.equal(collectionHandoff('daily',[row,timeout('airport_enrichment')],1),'');
 assert.equal(collectionHandoff('daily',[row],2),'');
 assert.equal(collectionHandoff('daily',[{...row,detail:row.detail.replace('FETCH','STORE')}],1),'');
 assert.equal(collectionHandoff('daily',[timeout('airport_recent')],1),'');
 const drift={...row,records:0};
 const subway={...timeout('subway_ridership'),records:0,detail:'failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT attempts=2 elapsedMs=21000 retryExhausted=true'};
 assert.equal(dailyAirportRecovery([drift,subway],1),'airport_recent,subway_ridership');
 assert.equal(dailyAirportRecovery([drift,{...subway,status:'NEEDS_KEY'}],1),'airport_recent');
 assert.equal(dailyAirportRecovery([drift,subway],2),'');
 for(const change of [{records:1},{executionUncertain:true}]){
   assert.equal(dailyAirportRecovery([{...drift,...change}],1),'');
 }
});

test('A5 delegates only a completely failed, transient first or second attempt', () => {
  const failed = 'failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT attempts=2';
  for (const [source, dates] of [['airport_passenger_forecast', ['0', '1']], ['airport_passenger_forecast_recovery', ['1']]]) {
    const detail = `mode=PRIMARY; selectdates ${dates}; requests 4; normalized rows 0; changed rows 0; storage writes 0; coverage unavailable; failed ${dates.map(d => 'selectdate=' + d + ': ' + failed).join(' | ')}`;
    const row = { source, detail, status: 'ERROR', providerRequests: 4 };
    for (const attempt of [1, 2, 3]) {
      assert.equal(collectionHandoff('forecast', [row], attempt), attempt < 3 ? 'true' : '');
    }
    assert.equal(collectionHandoff('forecast', [row, row], 1), '');
    for (const change of [{ source: 'weather' }, { providerRequests: 0 }, { status: 'PARTIAL' },
      { detail: detail.replace('rows 0', 'rows 24') }, { detail: detail.replace('storage writes 0', 'storage writes 1') },
      { detail: detail.replace(failed, 'unknown') }, { detail: detail.replace(failed, 'failureClass=AUTH') },
      { detail: detail.replace(failed, 'failureClass=HTTP httpStatus=429') },
      { detail: detail.replace('unavailable', 'd1ReadFailed=true') }, { detail: detail + ' retryDeferred=true' },
      { detail: detail + ' | row: invalid' }, { detail: detail.replace('selectdate=1', 'selectdate=0') }]) {
      assert.equal(collectionHandoff('forecast', [{ ...row, ...change }], 1), '', JSON.stringify(change));
    }
  }
});

test('daily retries isolate providers and leave non-delegated failures fatal',async()=>{
 const {hasProductionSourceFailure}=await import('../lib/production-runner.ts');
 const failed=source=>({...timeout(source),records:0,detail:'failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT attempts=2 elapsedMs=21000 retryExhausted=true'});
 const airport=failed('airport_scheduled'), subway=failed('subway_ridership');
 for(const [rows,want] of [
   [[airport,{...subway,providerRequests:2}],airport.source],
   [[{...subway,status:'NEEDS_KEY'},airport],airport.source],
   [[subway,{...airport,detail:'failureClass=HTTP httpStatus=429'}],subway.source],
   [[subway,{...airport,executionUncertain:true}],subway.source],
   [[airport,{...subway,records:1}],airport.source],
 ]){
   const retry=dailyAirportRecovery(rows,1);
   assert.equal(retry,want);
   assert.equal(hasProductionSourceFailure(rows.filter(r=>!retry.split(',').includes(r.source))),true);
   assert.equal(dailyAirportRecovery(rows,2),'');
 }
 assert.equal(dailyAirportRecovery([airport,subway,subway],1),'');
 assert.equal(dailyAirportRecovery([airport,failed('unknown')],1),'');
 assert.equal(dailyAirportRecovery([airport,{...failed('airport_enrichment'),detail:'failureClass=AUTH'}],1),'');
});

test('daily shared outage uses one new runner, keeps healthy sources and rejects unsafe retries',()=>{
 const detail='failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT attempts=4 elapsedMs=76692 retryExhausted=true';
 const failed=source=>({source,records:0,status:'ERROR',detail});
 const monthly=['ROUTE_COUNTRY_PASSENGERS','TIME_BAND_PASSENGERS'].map(name=>name+': ERROR; requests 2; stored 0; unchanged 0; months kept 13 (2025-11..2026-11); failed 2026-11 NETWORK issue=UND_ERR_CONNECT_TIMEOUT retryExhausted').join(' || ');
 const rows=[{...failed('airport_recent'),transientFetchFailure:true},failed('airport_enrichment'),
   {...failed('airport_facilities'),providerRequests:2,detail:detail.replace('attempts=4','attempts=2')+'; provider requests 2'},failed('airport_scheduled'),
   success('subway_ridership'),{...failed('airport_monthly_stats'),detail:monthly}];
 assert.equal(dailyAirportRecovery(rows,1),'airport_enrichment,airport_facilities,airport_scheduled,airport_monthly_stats');
 // Dec 27: the Seoul endpoint timed out on the same runner as all airport feeds.
 const subway={...failed('subway_ridership'),providerRequests:1,detail:detail.replace('attempts=4','attempts=2')};
 const outage=rows.map(r=>r.source===subway.source?subway:r);
 assert.equal(dailyAirportRecovery(outage,1),'airport_enrichment,airport_facilities,airport_scheduled,subway_ridership,airport_monthly_stats');
 assert.equal(dailyAirportRecovery([subway],1),'subway_ridership');
 assert.equal(dailyAirportRecovery(outage,2),'');
 for(const change of [{providerRequests:0},{providerRequests:2},{records:1},{detail:'failureClass=AUTH'},{detail:'failureClass=HTTP httpStatus=429'}]){
   assert.equal(dailyAirportRecovery([{...subway,...change}],1),'');
 }
 // The independent realtime owner, with its own cooldown and rolling budget,
 // handles transient A1 failures even when all five sources were offline.
 assert.equal(dailyAirportRecovery([rows[0]],1),'');
 assert.equal(dailyAirportRecovery([rows[0],{...rows[0]},rows[1]],1),'');
 assert.equal(dailyAirportRecovery([rows[1],success('airport_enrichment')],1),'');
 assert.equal(dailyAirportRecovery([{...rows[0],executionUncertain:true},rows[1]],1),'');
 assert.equal(dailyAirportRecovery([{...rows[0],transientFetchFailure:false},rows[1]],1),'');
 assert.equal(dailyAirportRecovery(rows,2),'');
 assert.equal(dailyAirportRecovery([success('airport_recent'),rows[1]],1),'airport_enrichment');
 for(const bad of [{records:1},{status:'NEEDS_KEY'},{executionUncertain:true},{detail:'failureClass=HTTP httpStatus=429'},
   {source:'subway_ridership'},{detail:'failureClass=AUTH'},{detail:'failureClass=NO_DATA'},
   {source:'airport_monthly_stats',detail:monthly.replace('NETWORK','SCHEMA')}]){
   assert.equal(dailyAirportRecovery([rows[0],{...rows[1],...bad}],1),'');
 }
});

test('a missing daily source list never defaults to a second full departure scan',()=>{
 const flow=readFileSync(new URL('../.github/workflows/collect-production.yml',import.meta.url),'utf8');
 assert.deepEqual(flow.match(/RPK_PRODUCTION_SOURCES: (\S+)/)[1].split(','),['airport_recent',...DAILY_RECOVERY_SOURCES]);
 assert.ok(flow.includes("needs.collect.outputs.recovery_sources != ''"));
 assert.ok(flow.includes('sources: ${{ needs.collect.outputs.recovery_sources }}'));
 assert.ok(flow.includes('a1_expected_target_date: ${{ needs.collect.outputs.target }}'));
 assert.ok(flow.includes('a1_max_requests: "125"'));
});

test('home verification checks API data, not pre-hydration HTML or workflow status',async()=>{
 const {checkHome}=await import('../scripts/check-airport-home.mjs');
 const day='2026-12-26';
 const airport={forecastCoverage:{all:'COMPLETE',byTerminal:{T1:'COMPLETE',T2:'COMPLETE'}},
   todayExpectedPassengersTotal:42,todayExpectedPassengersByTerminal:{T1:0,T2:42},
   flightScope:{total:2,T1:1,T2:1,capped:false},departuresTrackedToday:2,departuresTrackedTodayByTerminal:{T1:1,T2:1}};
 const summary={mode:'live-summary',serviceDateKst:day,todayKst:day,airport};
 const flights={mode:'live-flights',serviceDateKst:day,truncated:false,
   flights:['T1','T2'].map(terminal=>({terminal,direction:'departure',scheduledAt:day+'T12:00:00+09:00',airportCode:'NRT'}))};
 assert.deepEqual(checkHome(summary,flights,day),[]);
 for(const bad of [{departuresTrackedToday:2.1},{flightScope:{...airport.flightScope,capped:true}},{departuresTrackedToday:3}]){
   assert.ok(checkHome({...summary,airport:{...airport,...bad}},flights,day).includes('DEPARTURES'));
 }
 assert.deepEqual(checkHome(summary,{...flights,flights:flights.flights.map(r=>({...r,direction:'arrival'}))},day),['T1_DESTINATIONS','T2_DESTINATIONS']);
 assert.ok(checkHome({...summary,airport:{...airport,todayExpectedPassengersTotal:41}},flights,day).includes('PASSENGER_SUM'));
 assert.ok(checkHome({...summary,readStatus:{status:'DEGRADED'}},flights,day).includes('SUMMARY_DEGRADED'));
 assert.deepEqual(checkHome(summary,{...flights,flights:flights.flights.slice(1)},day),['T1_DESTINATIONS']);
 assert.ok(checkHome({...summary,airport:{}},flights,day).includes('PASSENGERS'));
 assert.ok(checkHome(undefined,undefined,day).includes('FLIGHT_WINDOW'));
 assert.ok(checkHome(summary,flights,'2026-12-27').includes('SUMMARY_DATE'));
});

test('home observer covers the two closed days across year boundaries and never fabricates unassigned totals',async()=>{
 const {checkClose,periodicSlot}=await import('../scripts/check-airport-home.mjs');
 const terminal={total:1,east:1,west:0,zones:{routes:{CN:[1,0,0]}}};
 const flights={T1:terminal,T2:{...terminal}};
 const report={day:'2027-01-01',waiting:false,days:[{day:'2027-01-01',flights},{day:'2026-12-31',assigned:{flights,excluded:1}}]};
 assert.deepEqual(checkClose(report,'2027-01-02'),[]);
 assert.deepEqual(checkClose(report,'2027-01-03'),['CLOSE_DATE']);
 delete flights.T2.zones;
 assert.deepEqual(checkClose(report,'2027-01-02'),['2027-01-01_T2_ZONES','2026-12-31_T2_ZONES']);
 flights.T2.zones=terminal.zones;
 report.days[1].assigned.excluded=0;
 assert.equal(checkClose(report,'2027-01-02').length,2);
 const slots=Array.from({length:96},(_,i)=>Date.parse('2026-12-26T00:07:00+09:00')+i*900000).filter(periodicSlot);
 assert.equal(slots.length,7);
 assert.equal(slots[0],Date.parse('2026-12-26T05:07:00+09:00'));
});

test('public probe only repeats transient GETs once and stops on rate limits',async()=>{
 const {readPublic}=await import('../scripts/check-airport-home.mjs');
 for(const status of [403,429,500,503]){
  let calls=0;
  const request=async()=>++calls===1?new Response(null,{status}):Response.json({ok:true});
  const pending=readPublic('summary',request,async()=>{});
  if(status<500)await assert.rejects(pending);
  else assert.deepEqual(await pending,{ok:true});
  assert.equal(calls,status<500?1:2);
 }
 let calls=0;
 await assert.rejects(readPublic('summary',async()=>{calls++;throw new TypeError()},async()=>{}));
 assert.equal(calls,2);
});

test('pre-close review checks the whole feed including concourse but never assigns an unknown destination',async()=>{
 const {unreviewedDepartures}=await import('../scripts/check-airport-home.mjs');
 const day='2026-12-26';
 const row={direction:'departure',terminal:'CONCOURSE',scheduledAt:day+'T10:00:00+09:00'};
 const flights=['씨엠립  앙코르 국제공항','sai','오사카/ 간사이','미등록',null].map(airportCode=>({...row,airportCode}));
 flights.push({...row,direction:'arrival'},{...row,scheduledAt:'2026-12-27T10:00:00+09:00'});
 assert.equal(unreviewedDepartures({flights},day),2);
});
