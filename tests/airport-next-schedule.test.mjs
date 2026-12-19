import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {SqliteD1} from './helpers/operational-sqlite.mjs';
import {reserveAirportRequestBudget} from '../lib/airport-request-budget.ts';
import {readNextSchedule, runNextSchedule, nextScheduleContext} from '../lib/airport-next-schedule.ts';
const now = '2026-12-31T12:07:00.000Z';
const target = '2027-01-01';
const env = {
  ENABLE_PRODUCTION_COLLECTOR:'true',RPK_CENTRAL_RECOVERY_OWNER_APPROVED:'true',RPK_CENTRAL_RECOVERY_RUNTIME_ENABLED:'true',
  GITHUB_REPOSITORY:'rudvh1016-gif/retailpulse-korea',GITHUB_REF:'refs/heads/main',
  GITHUB_WORKFLOW_REF:'rudvh1016-gif/retailpulse-korea/.github/workflows/collect-realtime.yml@refs/heads/main',
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_JOB:'airport_tomorrow_recovery',GITHUB_WORKFLOW:'Collect Realtime Signals',
  GITHUB_RUN_ID:'1',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:'a'.repeat(40),RPK_A1_NEXT_DATE:target,DATA_GO_KR_SERVICE_KEY:'mock',
};
const records = ['P01','P02','P03'].map((terminalId,i)=>({
  terminalId, fid:'fixture-'+i,flightId:'KE'+(100+i),scheduleDatetime:'20270101100'+i,airline:'KE',airport:'NRT',remark:'정상',
}));
function fixture(t) {
  t.mock.timers.enable({apis:['Date'],now:Date.parse(now)});
  const db = new SqliteD1();
  t.after(()=>db.raw.close());
  db.raw.prepare("INSERT INTO source_health(source_id,status,schema_version) VALUES('INCHEON_FLIGHT_DETAIL','LIVE','airport-v1')").run();
  const calls=[];
  const response = items=>({response:{header:{resultCode:'00'},body:{totalCount:items.length,items}}});
  const deps={db, env, now:()=>new Date().toISOString(),
    readSnapshot:async()=>({complete:true,active:[],early:[]}),
    fetcher:async(url,opts)=>{calls.push({url,opts});return response(records);}};
  const run = overrides=>runNextSchedule({...deps,...overrides});
  const budget = ()=>db.raw.prepare("SELECT status,records_read FROM collector_runs WHERE source_id='INCHEON_FLIGHT_REQUEST_BUDGET'").all();
  const dateRow=()=>db.raw.prepare("SELECT payload,retrieved_at FROM airport_departure_schedule WHERE service_date=?").get(target);
  const writes=()=>db.raw.prepare('SELECT total_changes() AS count').get().count;
  return {db,calls,response,run,budget,dateRow,writes};
}
test('pre-midnight context rejects reruns, stale candidates, non-main jobs and the midnight window',()=>{
  assert.equal(nextScheduleContext(env,now),target);
  for(const iso of ['2026-12-31T11:59:59Z','2026-12-31T14:30:00Z','2026-12-31T15:00:00Z','invalid'])
    assert.equal(nextScheduleContext(env,iso),null);
  for(const [k,v] of Object.entries({ENABLE_PRODUCTION_COLLECTOR:'false',GITHUB_RUN_ATTEMPT:'2',
    GITHUB_WORKFLOW_REF:'other.yml',GITHUB_REPOSITORY:'other',GITHUB_REF:'refs/heads/other',RPK_A1_NEXT_DATE:'2027-01-02',GITHUB_JOB:'collect'}))
    assert.equal(nextScheduleContext({...env,[k]:v},now),null);
});
test('a single complete scan stores only D+1, proves counts, and a healthy check incurs no additional calls or writes',async t=>{
  const {db,run,calls,budget,writes}=fixture(t);
  assert.equal((await readNextSchedule(db,target,now)).state,'MISSING');
  const witness = await run({env:{...env,GITHUB_JOB:'airport_today_coverage',RPK_A1_NEXT_DATE:undefined,DATA_GO_KR_SERVICE_KEY:undefined}});
  assert.equal(witness.state,'ELIGIBLE');
  assert.equal(calls.length,0);
  assert.equal(budget().length,0);
  const result=await run();
  assert.equal(result.state,'RECOVERED');
  assert.equal(result.providerRequests,1);
  assert.deepEqual(result.coverage,{serviceDate:target,state:'READY',retrievedAt:now,total:3,T1:1,CONCOURSE:1,T2:1,unknown:0});
  assert.equal(db.raw.prepare("SELECT count(*) AS n FROM airport_flights").get().n,0);
  assert.equal(db.raw.prepare("SELECT count(*) AS n FROM airport_departure_schedule").get().n,1);
  assert.equal(budget()[0].status,'SETTLED');
  assert.equal(budget()[0].records_read,1);
  const before=writes();
  assert.equal((await run()).state,'READY');
  assert.equal(calls.length,1);
  assert.equal(writes(),before);
});
test('a single-terminal or wrong-day response does not open another attempt',async t=>{
  const {db,run,response,budget}=fixture(t);
  const result=await run({fetcher:async()=>response([records[0],{...records[2],scheduleDatetime:'202701021031'}])});
  assert.equal(result.state,'INCOMPLETE_PROVIDER_SCHEDULE');
  assert.equal((await readNextSchedule(db,target,now)).state,'MISSING');
  assert.equal((await run()).state,'ATTEMPT_ALREADY_RESERVED');
  assert.equal(budget().length,1);
});
test('missing concourse alone prevents replacing the held schedule',async t=>{
  const {run,response,dateRow}=fixture(t);
  const result=await run({fetcher:async()=>response([records[0],records[2]])});
  assert.equal(result.state,'INCOMPLETE_PROVIDER_SCHEDULE');
  assert.equal(dateRow(),undefined);
});
test('a failed complete scan counts actual attempts once and does not log a service key',async t=>{
  const {run,budget}=fixture(t);
  const result=await run({fetcher:async()=>({response:{header:{resultCode:'mock'}}})});
  assert.equal(result.state,'SCAN_FAILED');
  assert.equal(result.providerRequests,1);
  assert.doesNotMatch(JSON.stringify(result),/mock/);
  assert.equal(budget()[0].records_read,1);
  assert.equal((await run()).state,'ATTEMPT_ALREADY_RESERVED');
});
test('inactive flags, concurrent production, missing ownership or source quota block recovery before any provider call',async t=>{
  const {run,db,budget,calls}=fixture(t);
  for (const mod of [{RPK_CENTRAL_RECOVERY_OWNER_APPROVED:'false'},{RPK_CENTRAL_RECOVERY_RUNTIME_ENABLED:'false'}])
    assert.equal((await run({env:{...env,...mod}})).state,'DORMANT');
  assert.equal((await run({readSnapshot:async()=>({complete:true,active:[{}]})})).state,'ORIGINAL_RUN_ACTIVE');
  assert.equal((await run({readSnapshot:async()=>({complete:false,active:[]})})).state,'ORIGINAL_RUN_ACTIVE');
  db.raw.exec("UPDATE source_health SET detail='httpStatus=429'");
  assert.equal((await run()).state,'SOURCE_BLOCKED');
  assert.equal(budget().length,0);
  assert.equal(calls.length,0);
});
test('an extra 125 calls are protected for the next midnight both at preflight and atomic admission',async t=>{
  const {db,run,budget,calls}=fixture(t);
  for (const [i,n] of [125,125,1].entries()) assert.equal(await reserveAirportRequestBudget(db,now,n,'spent'+i),true);
  assert.equal((await run()).state,'INSUFFICIENT_BUDGET');
  assert.equal(await reserveAirportRequestBudget(db,now,125,'guarded',125),false);
  assert.equal(calls.length,0);
  assert.equal(budget().length,3);
  assert.equal(await reserveAirportRequestBudget(db,now,125,'midnight'),true);
});
test('date identity, duplicate physical flights, bad clocks and failed storage cannot pass as ready',async t=>{
  const {run,db,dateRow}=fixture(t);
  await run();
  const {payload}=dateRow();
  const rows=JSON.parse(payload);
  for (const [data,stamp] of [[rows,'invalid'],[rows,'1'],[rows,'2027-01-01T00:00:00Z'],[[...rows,rows[0]],now],
    [[{...rows[0],scheduledTime:'12:27'},...rows.slice(1)],now],[[{...rows[0],terminal:'x'},...rows.slice(1)],now]]) {
    db.raw.prepare('UPDATE airport_departure_schedule SET payload=?,retrieved_at=?').run(JSON.stringify(data),stamp);
    assert.equal((await readNextSchedule(db,target,now)).state,'UNVERIFIED');
  }
  for(const missing of ['T1','T2','CONCOURSE']){
    db.raw.prepare('UPDATE airport_departure_schedule SET payload=?,retrieved_at=?').run(JSON.stringify(rows.filter(row=>row.terminal!==missing)),now);
    assert.equal((await readNextSchedule(db,target,now)).state,'PARTIAL');
  }
  db.raw.exec('DROP TABLE airport_departure_schedule');
  await assert.rejects(readNextSchedule(db,target,now));
});
test('one existing witness exposes only a date to an isolated production collector job',()=>{
  const {load}=createRequire(import.meta.url)('js-yaml');
  const workflow=load(readFileSync('.github/workflows/collect-realtime.yml','utf8'));
  const job=workflow.jobs.airport_tomorrow_recovery;
  assert.equal(workflow.on.schedule,undefined);
  assert.equal(job.needs,'airport_today_coverage');
  assert.deepEqual(job.concurrency,{group:'production-collector','cancel-in-progress':false});
  assert.deepEqual(job.permissions,{contents:'read',actions:'read'});
  assert.match(job.if,/github\.run_attempt == '1'/);
  assert.match(job.if,/a1_next_date != ''/);
  assert.doesNotMatch(JSON.stringify(workflow.jobs.airport_today_coverage),/DATA_GO_KR/);
  assert.equal(job.steps.at(-1).env.RPK_A1_NEXT_DATE,'${{ needs.airport_today_coverage.outputs.a1_next_date }}');
});
test('same service date claims are atomic and survive a runner disappearing mid-scan',async t=>{
  const {db,run,calls}=fixture(t);
  const id='a1-next-schedule-'+target;
  const outcomes=await Promise.all([1,2].map(()=>reserveAirportRequestBudget(db,now,125,id,125)));
  assert.equal(outcomes.filter(Boolean).length,1);
  assert.equal((await run()).state,'ATTEMPT_ALREADY_RESERVED');
  assert.equal(calls.length,0);
});
test('terminal missing on disk is rechecked after admission and repaired without touching other dates',async t=>{
  const {run,db,calls,dateRow}=fixture(t);
  const {normalizeAirportFlight}=await import('../lib/source-adapters.ts');
  const {persistDepartureSchedule}=await import('../lib/departure-schedule.ts');
  await persistDepartureSchedule(db,target,[await normalizeAirportFlight(records[0],'departure',now),await normalizeAirportFlight(records[2],'departure',now)]);
  assert.equal((await readNextSchedule(db,target,now)).state,'PARTIAL');
  db.raw.prepare('INSERT INTO airport_departure_schedule VALUES (?,?,?)').run('2026-12-31','[]',now);
  const result=await run();
  assert.equal(result.state,'RECOVERED');
  assert.equal(calls.length,1);
  assert.equal(JSON.parse(dateRow().payload).length,3);
  assert.equal(db.raw.prepare("SELECT payload FROM airport_departure_schedule WHERE service_date='2026-12-31'").get().payload,'[]');
});
test('a provider failure after reservation does not mark a partial source scan as ready',async t=>{
  const {run,budget,dateRow}=fixture(t);
  const result=await run({fetcher:async()=>({response:{header:{resultCode:'00'},body:{items:records,totalCount:1000}}})});
  assert.equal(result.state,'SCAN_FAILED');
  assert.equal(budget()[0].records_read,1);
  assert.equal(dateRow(),undefined);
});
test('a disappeared D1 insert is detected after saving and cannot claim a successful prefetch',async t=>{
  const {db,run,budget}=fixture(t);
  db.raw.exec('CREATE TRIGGER ignore_d1 BEFORE INSERT ON airport_departure_schedule BEGIN SELECT RAISE(IGNORE); END');
  assert.equal((await run()).state,'STORAGE_UNVERIFIED');
  assert.equal(budget().length,1);
});
