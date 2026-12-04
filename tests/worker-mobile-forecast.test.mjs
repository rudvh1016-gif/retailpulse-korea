import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../public/worker-preview/worker-data.js';
const {readForecast, loadDay} = globalThis.KoretailWorkerData;
const day = '2026-12-04', current = '2026-12-04T10:00:00+09:00';
const shift = {open:'07:00',close:'11:00'};
function sample() {
  const start = Date.parse(day+'T00:00:00+09:00');
  const timeline = Array.from({length:24}, (_,hour) => ({
    targetStartAt:new Date(start+hour*3600000).toISOString(), targetEndAt:new Date(start+(hour+1)*3600000).toISOString(),
    expectedPassengers:[8,12].includes(hour) ? 71 : hour===10 ? 71 : hour
  }));
  return {serviceDateKst:day,generatedAt:current,airport:{serviceDateKst:day,forecastCoverage:{byTerminal:{T1:'COMPLETE',T2:'COMPLETE'}},
    passengerForecastTimelineByTerminal:{T1:timeline,T2:structuredClone(timeline)},passengerForecastRetrievedAtByTerminal:{
      T1:'2026-12-04T05:00:00+09:00',T2:'2026-12-04T06:00:00+09:00'}}};
}
const read = (data, h=shift, scope='T2') => readForecast(data,day,scope,h,current);
const ok = data => async () => ({ok:true,json:async()=>data});
const offline = async () => { throw new Error('offline'); };
function storage() { const values=new Map();return {getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)}; }

test('exact terminal, shift, time and tied peak periods',()=>{
 const x=sample(), result=read(x);assert.equal(result.status,'ready');assert.deepEqual(result.peaks,[8,10]);assert.equal(result.bands.length,4);
 assert.deepEqual(read(x,{open:'07:30',close:'10:30'}).bands.map(b=>b.hour),[8,9]);
 assert.equal(read(x,null,'CONCOURSE').asOf,x.airport.passengerForecastRetrievedAtByTerminal.T1);
 assert.equal(read(x,shift,'all').status,'missing');
 assert.equal(read(x,{open:'21:00',close:'05:00'}).status,'short');
});
test('date, source completeness, partial reads, retrieval freshness and no false zero',()=>{
 let x=sample();x.serviceDateKst='2026-12-05';assert.equal(read(x).status,'missing');
 x=sample();x.airport.forecastCoverage.byTerminal.T2='UNAVAILABLE';assert.equal(read(x).status,'missing');
 x=sample();x.readStatus={failedGroups:['passengerForecastRows']};assert.equal(read(x).status,'failed');
 x=sample();x.readStatus={failedGroups:['congestionRows']};assert.equal(read(x).status,'ready');
 x=sample();x.airport.passengerForecastRetrievedAtByTerminal.T2='2026-12-03T03:59:59+09:00';assert.equal(read(x).status,'stale');
 x=sample();x.airport.passengerForecastRetrievedAtByTerminal.T2='2026-12-04T10:01:00+09:00';assert.equal(read(x).status,'stale');
 for(const v of [null,-1,undefined,NaN,'20']){x=sample();x.airport.passengerForecastTimelineByTerminal.T2[8].expectedPassengers=v;assert.equal(read(x).status,'partial');}
 x=sample();x.airport.passengerForecastTimelineByTerminal.T2.splice(8,1);assert.equal(read(x).status,'partial');
 x=sample();x.airport.passengerForecastTimelineByTerminal.T2.push(x.airport.passengerForecastTimelineByTerminal.T2[8]);assert.equal(read(x).status,'partial');
 x=sample();x.airport.passengerForecastTimelineByTerminal.T2.forEach(b=>b.expectedPassengers=0);assert.equal(read(x).status,'flat');assert.deepEqual(read(x).peaks,[]);
});
test('fresh snapshot on first success, cached same-date result when offline; no cross-date carry',async()=>{
 const store=storage(), opts={storage:store,now:current}, summary=sample();
 const live=await loadDay(day,{...opts,fetcher:ok(summary)});assert.equal(live.status,'live');
 const saved=await loadDay(day,{...opts,fetcher:offline});assert.equal(saved.status,'saved');assert.equal(saved.savedAt,new Date(current).toISOString());assert.equal(read(saved.summary).status,'ready');
 assert.equal((await loadDay('2026-12-07',{...opts,fetcher:offline})).status,'error');
 assert.equal((await loadDay(day,{...opts,fetcher:ok({...summary,serviceDateKst:'2026-12-07'})})).status,'saved');
 summary.airport.forecastCoverage.byTerminal={T1:'COMPLETE'};const missing=await loadDay(day,{...opts,fetcher:ok(summary)});
 assert.equal(missing.status,'live');assert.equal(read(missing.summary).status,'missing');assert.equal(read((await loadDay(day,{...opts,fetcher:offline})).summary).status,'ready');
});
test('abort is never silently transformed into a successful cache response; failed storage optional',async()=>{
 const store=storage(), opts={storage:store,now:current};
 await loadDay(day,{...opts,fetcher:ok(sample())});
 await assert.rejects(loadDay(day,{...opts,fetcher:async()=>{const e=new Error();e.name='AbortError';throw e;}}),{name:'AbortError'});
 const bad={getItem(){throw Error('disabled');},setItem(){throw Error('disabled');}};
 assert.equal((await loadDay(day,{...opts,storage:bad,fetcher:ok(sample())})).status,'live');
 await assert.rejects(loadDay('2026-02-30',opts),RangeError);
});
test('A4 selected date, terminal, source checkpoint, latest timestamp and wait basis',()=>{
 const {readCheckpoint} = globalThis.KoretailWorkerData;
 const x=sample(), make=(zone,observedAt,waitTimeRaw,terminal='T1')=>({zone,observedAt,waitTimeRaw,terminal,waitTimeMinutes:null,freshness:'LIVE',collectionStatus:'LIVE'});
 const recent='2026-12-04T09:55:00+09:00';
 x.airport.congestion=[make('DG2_W',recent,'12'), make('DG3_E',recent,'60+'),make('DG4_W','2026-12-04T09:53:00+09:00','80'),make('DG1_E',recent,'90'),make('GATE_4',recent,'100'),make('DG2_A',recent,'50','T2')];
 const read=(place='CONCOURSE')=>readCheckpoint(x,day,place,current);
 assert.deepEqual([read().scope,read().zone,read().minutes,read().lowerBound],['T1','3E',60,true]);assert.equal(read('T2').minutes,50);
 x.airport.congestion.push(make('DG3_E',recent,'9'));assert.equal(read().zone,'2W');
 x.airport.congestion=[make('DG2_W','2026-12-04T09:39:59+09:00','12'),make('DG4_E','2026-12-04T10:55:00+09:00','56')];
 assert.deepEqual([read().status,read().minutes,read().observedAt],['last',null,'2026-12-04T09:39:59+09:00']);
 x.airport.congestion=[make('DG2_W',recent,'-1'),make('DG2_E',recent,'미운영')];assert.equal(read().status,'missing');
 x.airport.congestion=[make('DG2_W',recent,'0')];assert.equal(read().minutes,0);
 x.airport.congestion[0].collectionStatus='FAILED';assert.equal(read().status,'missing');
 assert.equal(readCheckpoint(x,'2026-12-05','T1',current).status,'upcoming');
 assert.equal(readCheckpoint(x,'2026-12-03','T2',current).status,'missing');
});
