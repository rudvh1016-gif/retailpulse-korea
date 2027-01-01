import test from 'node:test';
import assert from 'node:assert/strict';
import { SqliteD1 } from './helpers/operational-sqlite.mjs';
import { publicAreaIds } from '../lib/areas.ts';
import { OperationalMemory } from '../lib/operational-memory.ts';
import { recordExistingCompletion } from '../lib/operational-bookkeeping.ts';

const source='KMA_VILAGE_FCST',schema='kma-vilage-fcst-v2',run='actual-weather';
const day='2025-12-16', at=t=>day+'T11:'+t+'.000Z';
const issued=day+'T20:00:00+09:00',target=day+'T21:00:00+09:00';
const detail='mode=RECOVERY; grids ok 4/4; requests 4; base 202512162000; changed rows 16; storage writes 16';
const parts={sourceId:source,failureClass:'PARTIAL_DATA',logicalJob:'collect-weather.yml',contractVersion:schema};
async function fixture(t,pending=true) {
  const db=new SqliteD1(),memory=new OperationalMemory(db);
  t.after(()=>db.raw.close());
  if(pending)await memory.recordEvent({parts,kind:'FAILURE',runId:'old',at:at('31:12'),evidence:'expected issuance absent'});
  db.raw.prepare('INSERT INTO collector_runs(run_id,source_id,started_at,finished_at,status,records_read,records_written,detail) VALUES(?,?,?,?,?,?,?,?)')
    .run(run,source,at('40:10'),at('40:11'),'SUCCESS',4,16,detail);
  db.raw.prepare('INSERT INTO source_health(source_id,status,last_retrieved_at,consecutive_failures,schema_version,detail,updated_at) VALUES(?,?,?,?,?,?,?)')
    .run(source,'LIVE',at('40:09'),0,schema,detail,at('40:12'));
  const body={mode:'live-summary',readStatus:{status:'COMPLETE'},serviceDateKst:day,generatedAt:at('40:14'),
    sources:[{sourceId:source,status:'LIVE',retrievedAt:at('40:09'),detail}],areas:{}};
  for(const area of publicAreaIds) {
    db.raw.prepare(`INSERT INTO weather_forecast(id,source_id,area,issued_at,target_at,retrieved_at,temperature_tenth_c,
      precipitation_probability,condition_code,schema_version,quality_status,source_hash) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(area,source,area,issued,target,at('40:09'),50,60,'rain',schema,'VALID','a'.repeat(64));
    body.areas[area]={weather:[{area,issuedAt:issued,targetAt:target,temperatureTenthC:50,precipitationProbability:60,conditionCode:'rain'}]};
  }
  const result={source:'weather_recovery',status:'SUCCESS',records:16,mode:'RECOVERY',providerRequests:4};
  const context={runId:'scheduled-40',startedAt:at('40:00'),completedAt:at('40:13'),attempt:1};
  const calls=[];
  const observe=(onRead=()=>Response.json(body))=>recordExistingCompletion(db,result,context,
    {fetchImpl:async url=>{calls.push(url);return onRead();}});
  const incident=async()=> (await memory.incidents(source)).find(x=>x.failureClass==='PARTIAL_DATA');
  return {db,body,result,context,calls,incident,observe};
}

test('a new primary closes a prior weather transport error only with a current public receipt',async t=>{
  for(const change of ['current','stale','race']){
    const f=await fixture(t,false), memory=new OperationalMemory(f.db);
    const issue={...parts,failureClass:'EXECUTION_ERROR'};
    await memory.recordEvent({parts:issue,kind:'FAILURE',runId:'network',at:at('31:12'),evidence:'timeout'});
    Object.assign(f.result,{source:'weather',mode:'PRIMARY'});
    await f.observe(()=>{
      if(change==='stale')f.body.generatedAt=at('39:12');
      if(change==='race')f.db.raw.exec("UPDATE source_health SET status='ERROR'");
      return Response.json(f.body);
    });
    assert.equal(f.calls.length,1);
    assert.equal((await memory.incidents(source))[0].currentState==='RESOLVED',change==='current',change);
  }
});

test('the scheduled weather repair and an attempt-two handoff can verify an earlier execution error without rewriting it',async t=>{
  for(const retry of [false,true]){
    const f=await fixture(t,false),memory=new OperationalMemory(f.db);
    await memory.recordEvent({parts:{...parts,failureClass:'EXECUTION_ERROR'},kind:'FAILURE',runId:'old',at:at('31:12'),evidence:'timeout'});
    if(retry){
      Object.assign(f.result,{source:'weather',mode:'PRIMARY'});
      f.context.attempt=2;
    }
    await f.observe();
    assert.equal(f.calls.length,1);
    assert.equal((await memory.incidents(source))[0].currentState,'RESOLVED');
    assert.equal(f.db.raw.prepare('SELECT verified FROM operational_recovery_attempts').get().verified,0);
    assert.equal(f.db.raw.prepare("SELECT count(*) n FROM operational_incident_events WHERE kind='FAILURE'").get().n,1);
  }
});

test('a 20:31 gap closes only with four current published weather readings and a preserved failure',async t=>{
  const f=await fixture(t);
  await f.observe();
  assert.deepEqual(f.calls,['https://koretaildata.com/api/live/summary']);
  assert.equal((await f.incident()).currentState,'RESOLVED');
  assert.equal((await f.incident()).occurrenceCount,1);
  await f.observe();
  assert.equal(f.calls.length,1);
  assert.equal(f.db.raw.prepare("SELECT COUNT(*) n FROM operational_incident_events WHERE kind='HEALTHY'").get().n,1);
  assert.equal(f.db.raw.prepare('SELECT count(*) n FROM operational_recovery_attempts').get().n,1);
});

test('weather recheck skips healthy ledgers, invalid rows, failed runs and outdated receipts without public I/O',async t=>{
  const quiet=await fixture(t,false);
  await quiet.observe();
  assert.equal(quiet.calls.length,0);
  for(const sql of ["DELETE FROM weather_forecast WHERE area='hongdae'","UPDATE source_health SET status='STALE'",
    "UPDATE collector_runs SET status='ERROR'","UPDATE weather_forecast SET issued_at='2025-12-16T17:00:00+09:00'",
    "UPDATE weather_forecast SET retrieved_at='2025-12-16T09:22:00.000Z'"]) {
    const f=await fixture(t);
    f.db.raw.exec(sql);await f.observe();
    assert.equal(f.calls.length,0,sql);
    assert.notEqual((await f.incident()).currentState,'RESOLVED',sql);
  }
});

test('weather cache lag, mismatched values, interrupted reads and newer evidence do not clear a warning',async t=>{
  for(const change of [
    f=>{f.body.generatedAt=at('31:12')},f=>{f.body.sources[0].retrievedAt=at('30:00')},
    f=>{f.body.areas.hongdae.weather[0].temperatureTenthC++},f=>{f.body.areas.hongdae.weather[0].conditionCode='clear'},
    f=>{f.body.readStatus.status='PARTIAL'},f=>{f.body.areas.hongdae.weather.push(f.body.areas.hongdae.weather[0])},
    f=>{f.db.raw.exec("UPDATE weather_forecast SET temperature_tenth_c=123 WHERE area='hongdae'")},
    f=>{f.db.raw.exec("UPDATE operational_incidents SET current_state='OPEN',last_seen='2025-12-16T11:40:15.000Z'")},
    f=>{f.db.raw.exec("UPDATE source_health SET status='ERROR'")},
    f=>{f.db.raw.prepare('INSERT INTO collector_runs(run_id,source_id,started_at,status) VALUES(?,?,?,?)').run('later',source,at('40:14'),'ERROR')},
    ()=>{throw Error('no response')},
  ]) {
    const f=await fixture(t);
    await f.observe(()=>{change(f);return Response.json(f.body)});
    assert.equal(f.calls.length,1);
    assert.notEqual((await f.incident()).currentState,'RESOLVED',String(change));
  }
});

test('a delayed publication can be verified by the next no-request recovery, without falsifying the original attempt',async t=>{
  const f=await fixture(t);
  await f.observe(()=>new Response(null,{status:503}));
  assert.notEqual((await f.incident()).currentState,'RESOLVED');
  Object.assign(f.context,{runId:'next-check',startedAt:at('48:01'),completedAt:at('48:02')});
  Object.assign(f.result,{status:'SKIPPED_ALREADY_HEALTHY',providerRequests:0,records:0});
  await f.observe();
  assert.equal((await f.incident()).currentState,'RESOLVED');
  assert.equal(f.calls.length,2);
  assert.equal(f.db.raw.prepare('SELECT verified FROM operational_recovery_attempts ORDER BY started_at LIMIT 1').get().verified,0);
});
