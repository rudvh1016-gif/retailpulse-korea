import test from 'node:test';
import assert from 'node:assert/strict';
import {gateSnapshot} from '../lib/commute-data';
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
