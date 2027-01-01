import test from 'node:test';
import assert from 'node:assert/strict';
import {gateSnapshot,commuteGates} from '../lib/commute-data';
import {commutePresets} from '../lib/shift-presets';

const day='2026-01-01';
function load(gate:string,hour:number){
 return {serviceDateKst:day,retrievedAt:day+'T0'+hour+':15:00+09:00',flights:[
 {physicalFlightId:'a',flightNumber:'KE1',scheduledAt:day+'T06:45:00+09:00',gate,terminal:'T2',airportCode:'NRT',direction:'departure'},
 {physicalFlightId:'b',flightNumber:'KE2',scheduledAt:day+'T07:45:00+09:00',gate,terminal:'T2',airportCode:'NRT',direction:'departure',status:'cancelled'}]};
}
test('Only compare matching departures on distinct collections of the same day',()=>{
 let state:string|null=null;
 const local={getItem:()=>state,setItem:(_:string,value:string)=>{state=value;}};
 assert.equal(gateSnapshot(day,{...load('209',1),retrievedAt:'2025-12-31T14:59:00Z'},local).ok,false);
 const first=gateSnapshot(day,load('209',1),local);
 assert.equal(first.late.length,1);assert.equal(first.previous,'');assert.deepEqual(first.early,[]);
 assert.equal(gateSnapshot(day,load('209',1),local).previous,'');
 for(let i=0;i<2;i++){
  const next=gateSnapshot(day,load('210',2),local);
  assert.equal(next.late[0][1],210);assert.equal(next.early[0][1],209);
 }
 assert.equal(gateSnapshot(day,load('209',1),local).ok,false);
 assert.equal(gateSnapshot(day,{...load('209',3),truncated:true},local).ok,false);
 assert.equal(gateSnapshot('2026-01-02',load('209',3),local).ok,false);
 assert.equal(gateSnapshot(day,undefined,local).ok,false);
 assert.equal(gateSnapshot(day,load('',3),local).early.length,0);
});
test('Approved shifts keep half-hour boundaries',()=>{
 assert.deepEqual(commutePresets,[['오픈','06:30','15:30'],['미들','09:00','18:00'],['마감','12:30','21:30']]);
});

test('A timetable with incidental gate fields can inform route shares but not gate counts or the next baseline',()=>{
 let state:string|null=null;
 const storage={getItem:()=>state,setItem:(_:string,value:string)=>{state=value;}};
 const timetable=gateSnapshot(day,{...load('209',1),basis:'OFFICIAL_DEPARTURE_SCHEDULE'},storage);
 assert.equal(timetable.ok,true);
 assert.equal(timetable.late.length,1);
 assert.ok('gatePending' in timetable&&timetable.gatePending);
 assert.equal(state,null);
 const absent=gateSnapshot(day,load('',1),storage);
 assert.ok('gatePending' in absent&&absent.gatePending);
 assert.equal(state,null);
 state=JSON.stringify({day,current:{at:load('209',1).retrievedAt,gates:{'["KE1","06:45","NRT"]':209}}});
 const records=gateSnapshot(day,{...load('211',2),basis:'COLLECTED_FLIGHT_RECORDS'},storage);
 assert.equal(records.previous,'');
 assert.equal(records.early.length,0);
});

test('The store picker uses every mapped gate, including unassigned gates and the T2 291 exception',()=>{
 const expected=(lo:number,hi:number,skip:number[])=>Array.from({length:hi-lo+1},(_,i)=>lo+i).filter(n=>!skip.includes(n));
 assert.deepEqual(commuteGates.T1,expected(1,50,[4,13,44]));
 assert.deepEqual(commuteGates.T2,expected(208,291,[228,229,244,271,272]));
 assert.deepEqual(commuteGates.CONCOURSE,expected(101,132,[116,120]));
});

test('calculator uses only current bank evidence, even if the old seven-day shop response is cached',async()=>{
 const {loadCommute}=await import('../app/commute-load');
 const {recentFxFixture}=await import('../e2e/duty-free-recent-fixture');
 const {kstExchangeDate}=await import('../lib/duty-free-exchange');
 const {validDutyFreeRecent}=await import('../lib/duty-free-recent');
 const now=new Date(), date=kstExchangeDate(now.getTime())!;
 for(const archiveDays of [7,6,0]){
  const recent=recentFxFixture(date,[1400,1401,1402,1403,1404,1405,1334.8],archiveDays);
  recent.generatedAt=now.toISOString();
  recent.days[6].verifiedAt=now.toISOString();
  assert.ok(validDutyFreeRecent(recent));
  const result=await loadCommute('brief',recent,true);
  assert.equal(result.krw,archiveDays===7?null:1334.8);
  assert.equal(result.days.length,7);
 }
});
