import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedHours,missingPanels} from '../lib/airport-panel-health.mjs';
import {recoverPanel} from '../lib/recover-panel';

test('six numeric buckets or unknown per terminal, never an empty zero total',()=>{
 const row={T1:[0,1,2,3,4,5],T2:null};
 const data={day:'2026-12-26',days:[row,row,row]};
 assert.deepEqual(checkedHours(data),data.days);
 for(const T1 of [[],[0,1,2,3,4,-1],[0,1,2,3,4,null],{},undefined])
  assert.deepEqual(checkedHours({...data,days:[row,{T1,T2:row.T1},row]})?.[1],{T1:null,T2:row.T1});
 assert.equal(checkedHours({...data,days:[null,null,null]}),null);
});
test('panel retry stops after two retries, recovers on reconnect, and cancels on close',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const win=new EventTarget(),doc=Object.assign(new EventTarget(),{hidden:false});
 let calls=0;
 const stop=recoverPanel(async()=>++calls===4,win,doc);
 const advance=async(ms:number)=>{await Promise.resolve();await Promise.resolve();t.mock.timers.tick(ms);};
 await advance(6000);assert.equal(calls,2);
 await advance(33000);assert.equal(calls,3);
 await advance(600000);assert.equal(calls,3);
 doc.hidden=true;win.dispatchEvent(new Event('online'));assert.equal(calls,3);
 doc.hidden=false;doc.dispatchEvent(new Event('visibilitychange'));assert.equal(calls,4);
 await advance(600000);win.dispatchEvent(new Event('online'));assert.equal(calls,4);
 stop();
 const cancel=recoverPanel(async()=>{calls++;return false},win,doc);
 await advance(1);cancel();await advance(60000);win.dispatchEvent(new Event('online'));assert.equal(calls,5);
});

test('public monitor distinguishes zero from stale, absent, malformed and wrong-day readings',()=>{
 const now=Date.parse('2026-12-27T15:00:00+09:00');
 const congestion=['T1','T2'].map(terminal=>({terminal,zone:terminal==='T1'?'DG2_E':'DG1_A',freshness:'LIVE',collectionStatus:'LIVE',observedAt:new Date(now).toISOString(),waitTimeMinutes:0}));
 const summary={airport:{congestion}};
 const hours={day:'2026-12-26',days:Array.from({length:3},()=>({T1:Array(6).fill(0),T2:Array(6).fill(1)}))};
 const recent={currency:'USD',asOfDateKst:'2026-12-27',days:Array.from({length:7},(_,i)=>({date:'2026-12-'+(21+i),krwPerUsd:1}))};
 assert.deepEqual(missingPanels(summary,hours,recent,now),[]);
 assert.deepEqual(missingPanels(summary,hours,recent,now+1200001),['T1_CHECKPOINT','T2_CHECKPOINT']);
 congestion[0].collectionStatus='FAILED';
 hours.days[0].T2=[];
 recent.days[6].date='2026-12-26';
 assert.deepEqual(missingPanels(summary,hours,recent,now),['T1_CHECKPOINT','T2_HOURS','DUTY_FREE_TODAY']);
 assert.equal(missingPanels(null,null,null,now).length,5);
});

test('authorization and rate limits stop retries',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const win=new EventTarget(),doc=Object.assign(new EventTarget(),{hidden:false});
 for(const status of [403,429]){
  let calls=0;
  const cancel=recoverPanel(async()=>{calls++;throw Object.assign(Error(),{status})},win,doc);
  await Promise.resolve();t.mock.timers.tick(60000);win.dispatchEvent(new Event('online'));
  assert.equal(calls,1);cancel();
 }
});

test('monthly averages keep their decimal precision and cannot be used as daily totals',()=>{
 const mean=[1.5,0,2.9,4.4,10,2],pair={T1:null,T2:mean};
 assert.deepEqual(checkedHours({days:[pair,pair]},true)?.[0].T2,mean);
 assert.equal(checkedHours({days:[pair,pair,pair]}),null);
});
