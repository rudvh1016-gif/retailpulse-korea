import test from 'node:test';
import assert from 'node:assert/strict';
import {glanceFlights} from '../lib/airport-glance';
import {integrationDay, mappedFlight, numberChanges, routeBrief} from '../lib/t2-integration';

const day='2026-12-17';
const at=(d:string)=>Date.parse(d+'T00:00:00+09:00');
const row=(physicalFlightId:string,flightNumber='KE777',airportCode='FUK',hour='06',gate:string|null=null)=>({
 physicalFlightId,flightNumber,airportCode,scheduledAt:day+'T'+hour+':10:00+09:00',
 terminal:'T2',direction:'departure',gate,airlineCode:'아시아나항공',retrievedAt:day+'T01:00:00+09:00',
});
const list=glanceFlights(day,[row('a'),row('a'),row('b','KE909','LHR','10','249'),row('c','LJ123'),
 {...row('d'),status:'cancelled'},{...row('e'),terminal:'T1'},row('f','KE015','LAX')],'T2').departures;

test('T2 notice follows KST including preview, exact early dates and end of monitoring',()=>{
 const before=at('2026-12-16');
 assert.equal(integrationDay(day,before-1),null);
 assert.equal(integrationDay('2026-12-16',before)?.preview,true);
 assert.equal(integrationDay('2026-12-16',at(day)),null);
 for(let d=17;d<=26;d++){
  const key='2026-12-'+d;
  assert.equal(integrationDay(key,at(key))?.early,[17,18,19,23,24,25,26].includes(d));
 }
 assert.equal(integrationDay('2026-12-26',at('2026-12-27')-1)?.early,true);
 assert.equal(integrationDay('2026-12-26',at('2026-12-27')),null);
 assert.equal(integrationDay('2026-12-27',at(day)),null);
 assert.equal(integrationDay(day,NaN),null);
});
test('the shared notice follows the KST window and only the all and T2 scopes',()=>{
 for(const scope of ['all','T2'] as const){
  assert.equal(integrationDay(null,at('2026-12-16')-1,scope),null);
  assert.equal(integrationDay(null,at('2026-12-16'),scope)?.preview,true);
  assert.equal(integrationDay(null,at(day),scope)?.early,true);
  assert.equal(integrationDay(null,at('2026-12-27'),scope),null);
 }
 for(const scope of ['T1','CONCOURSE'] as const){
  assert.equal(integrationDay(null,at(day),scope),null);
  assert.equal(integrationDay(day,at(day),scope),null);
 }
});
test('counts only known operating routes, keeps ties and unassigned gates, never turns missing data into zero',()=>{
 const r=routeBrief(day,list);
 assert.equal(r?.count,2);
 assert.deepEqual(r?.hours,[6,10]);
 assert.equal(r?.peak,1);
 assert.equal(r?.sides.UNVERIFIED,1);
 assert.equal(routeBrief(day,[]),null);
 assert.equal(routeBrief('2026-12-18',list),null);
 assert.equal(routeBrief(day,[...list,{...list[0],flightNumber:'KE111',destination:null,group:'UNKNOWN'}]),null);
});
test('the selected departure has to match both the new operating number and destination',()=>{
 assert.equal(mappedFlight('OZ132',day,list)?.flightNumber,'KE777');
 assert.equal(mappedFlight('OZ521',day,list)?.flightNumber,'KE909');
 assert.equal(mappedFlight('OZ202',day,list)?.flightNumber,'KE015');
 for(const term of ['OZ131','OZ13','OZ1324','OZ104','OZ112','OZ547','OZ1085','KE777','OZ777']){
  assert.equal(mappedFlight(term,day,list),null);
 }
 assert.equal(mappedFlight('OZ132','2026-12-18',list),null);
 assert.equal(mappedFlight('OZ132',day,[{...list.find(x=>x.flightNumber==='KE777')!,building:'T1'}]),null);
 assert.equal(mappedFlight('OZ132',day,glanceFlights(day,[row('g','KE777','KIX')],'T2').departures),null);
 assert.equal(mappedFlight('OZ132',day,[...list,{...list.find(x=>x.flightNumber==='KE777')!,id:'z'}]),null);
});
test('Paris and Istanbul use only published weekdays in this window',()=>{
 function find(d:number,code:string,place:string,old:string){
  const key='2026-12-'+d,flight={...row('f',code,place),scheduledAt:key+'T10:00:00+09:00'};
  return mappedFlight(old,key,glanceFlights(key,[flight],'T2').departures)?.flightNumber;
 }
 assert.equal(find(17,'KE901','CDG','OZ501'),undefined);
 assert.equal(find(18,'KE903','CDG','OZ501'),'KE903');
 assert.equal(find(20,'KE901','CDG','OZ501'),'KE901');
 assert.equal(find(17,'KE955','IST','OZ551'),'KE955');
 assert.equal(find(18,'KE955','IST','OZ551'),undefined);
});
test('the offline reference uses the same dated OZ rules, never a departure count',()=>{
 for(const invalid of ['2026-12-16','2026-12-27','2026-12-18junk'])assert.deepEqual(numberChanges(invalid),[]);
 const seen=new Set<string>();
 for(let d=17;d<=26;d++){
  const date='2026-12-'+d, rows=numberChanges(date);
  const order=rows.map(r=>Number(r.oz.slice(2)));
  assert.deepEqual(order,[...new Set(order)].sort((a,b)=>a-b));
  for(const {oz,ke,iata} of rows){
   seen.add(oz);
   const f={...row('r',ke,iata),scheduledAt:date+'T08:00:00+09:00'};
   assert.equal(mappedFlight(oz,date,glanceFlights(date,[f],'T2').departures)?.flightNumber,ke,oz+' '+iata);
   assert.equal(mappedFlight(oz,date,[]),null);
  }
 }
 assert.equal(seen.size,70);
 assert.equal(numberChanges(day).some(row=>row.oz==='OZ501'),false);
 assert.equal(numberChanges('2026-12-20').find(row=>row.oz==='OZ501')?.ke,'KE901');
});
