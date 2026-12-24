import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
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

test('retention picks the oldest hundred through a bounded covering seek',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE collector_runs(run_id TEXT PRIMARY KEY, started_at TEXT NOT NULL)');
  db.exec(readFileSync('drizzle/0039_collector_expiry.sql','utf8'));
  const sql=readFileSync('lib/collector.ts','utf8').match(/DELETE FROM collector_runs WHERE run_id IN \([^)]*\)/)[0];
  const plan=db.prepare('EXPLAIN QUERY PLAN '+sql).all('2026-11-23').map(r=>r.detail).join(' ');
  assert.match(plan,/SEARCH collector_runs USING COVERING INDEX collector_expiry_idx/);
  assert.doesNotMatch(plan,/SCAN collector_runs|TEMP B-TREE/);
 }finally{db.close()}
});
