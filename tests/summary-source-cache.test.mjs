import test from 'node:test';
import assert from 'node:assert/strict';
import { readSummaryGroups } from '../lib/summary-source-cache.ts';

function fixture(){
 const clock={now:Date.parse('2026-12-23T06:00:00Z'),kstToday:'2026-12-23',serviceDate:'2026-12-23',kstHourStart:'15'};
 const memory=new Map();
 const scope={origin:'https://example.com/api/live/summary',includeSeoul:false,cache:{
  match:async key=>memory.get(key.url)?.clone(),put:async(key,r)=>memory.set(key.url,r)
 }};
 const health=['INCHEON_PASSENGER_FORECAST','INCHEON_FLIGHT_DETAIL','INCHEON_DUTY_FREE_ACTUAL','INCHEON_SCHEDULED_DUTY_FREE','KMA_VILAGE_FCST','SEOUL_SUBWAY_RIDERSHIP']
   .map(sourceId=>({sourceId,status:'LIVE',retrievedAt:'2026-12-23T00:00:00Z'}));
 const groups=Object.fromEntries(['sources','congestionRows','passengerForecastRows','historicalFlightCounts','monthToDateRows','scheduledRows','flightRows','weatherRows','subwayRows'].map(k=>[k,[k]]));
 const calls=[];
 const client={batch:async keys=>{
   calls.push(keys);
   return keys.map(k=>({results:k==='sources'?health:[{key:k}]}));
 }};
 return {read:(max=46,single=false)=>readSummaryGroups(client,groups,max,clock,scope,single),health,clock,scope,calls};
}

test('only version-matched inputs are reused, live checks and queues always read',async()=>{
 const {read,health,clock,calls}=fixture();
 const cold=await read(),warm=await read();
 assert.deepEqual(warm.rows,cold.rows);
 assert.deepEqual(calls[1],['sources','congestionRows']);
 health[1].status='ERROR';
 assert.equal((await read()).statementsAttempted,4);
 assert.deepEqual(calls.at(-1),['historicalFlightCounts','flightRows']);
 health[1].status='LIVE';
 await read();
 clock.kstHourStart='16';
 await read();
 assert.deepEqual(calls.at(-1),['weatherRows']);
 clock.now+=21600000;
 assert.equal((await read()).statementsAttempted,9);
 clock.kstToday='2026-12-24';
 assert.equal((await read()).statementsAttempted,9);
 clock.serviceDate='2026-12-22';
 assert.equal((await read()).statementsAttempted,9);
});

test('month shape, missing health, rejected cache and D1 limits fail safely',async()=>{
 const {read,health,scope,calls}=fixture();
 await read();
 await read(46,true);
 assert.deepEqual(calls.at(-1),['sources','congestionRows','monthToDateRows']);
 health[0].retrievedAt=null;
 const limited=await read(2);
 assert.deepEqual(limited.skippedGroups,['passengerForecastRows','monthToDateRows']);
 assert.deepEqual(limited.rows.passengerForecastRows,[]);
 await read();
 assert.deepEqual(calls.at(-1),['passengerForecastRows','monthToDateRows']);
 scope.cache.match=scope.cache.put=async()=>{throw Error('cache unavailable')};
 assert.equal((await read()).statementsAttempted,9);
});

test('expired inputs, clock rollback and incomplete fresh reads do not replace live checks',async()=>{
 const {read,clock,health,scope,calls}=fixture();
 await read();
 clock.now+=899999;
 assert.equal((await read()).statementsAttempted,2);
 clock.now++;
 assert.equal((await read()).statementsAttempted,9);
 clock.now--;
 assert.equal((await read()).statementsAttempted,9);
 health[0].retrievedAt='2026-12-24T00:00:00Z';
 await read();
 assert.deepEqual(calls.at(-1),['passengerForecastRows','monthToDateRows']);
 scope.cache.match=async()=>Response.json({flightRows:{version:null,at:clock.now,rows:[{key:'invalid'}]}});
 health[1].status='ERROR';
 assert.deepEqual((await read()).rows.flightRows,[{key:'flightRows'}]);
});
