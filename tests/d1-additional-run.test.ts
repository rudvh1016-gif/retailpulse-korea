import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { AIRPORT_STATS_SCHEMA_VERSION } from '../lib/airport-monthly-stats';
import { sha256 } from '../lib/hash';
import { additionalRoles } from '../lib/d1-additional-roles';
import { runAdditionalRoles } from '../lib/d1-additional-run';
import { historyStores, verifiedInventory } from '../lib/d1-free-reserve';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { fetchOnce } from '../scripts/d1-maintenance';
import { SqliteD1 } from './helpers/operational-sqlite.mjs';

const id=(n:number)=>'01234567-aaaa-abcd-a19f-'+String(n).padStart(12,'0');
const names=[
  'retailpulse-korea-production','retailpulse-korea-production-overflow',...Object.values(historyStores),
  'koretail-reserve-qa','retailpulse-korea-preview','retailpulse-korea-a4-verification-primary',
  'retailpulse-korea-a4-verification-overflow','koretail-private',
];
const utcDay='2026-12-19';

// Exercise the production adapter, migrations, probes, approval, source selection,
// transactional DDL + insert and read-back against ten isolated local databases.
async function fixture(t:TestContext) {
  t.mock.timers.enable({apis:['Date'],now:Date.parse(utcDay+'T00:37Z')});
  const dbs=names.map((_,i)=>i===0?new SqliteD1().raw:new DatabaseSync(':memory:'));
  t.after(()=>dbs.forEach(db=>db.close()));
  dbs[7].exec('CREATE TABLE a4_pointer(id);CREATE TABLE a4_cutover(id);CREATE TABLE collector_runs(id);'+
    'CREATE TABLE source_health(id);CREATE TABLE airport_congestion(id)');
  dbs[8].exec('CREATE TABLE a4_generation(id)');
  dbs[9].exec('CREATE TABLE private_catalog(id);INSERT INTO private_catalog VALUES(7)');
  dbs[0].exec(`
    INSERT INTO airport_daily_composition VALUES('2026-12-14',
      '{"profile":{"v":1,"day":"2026-12-14","complete":true,"T1":{"destinations":{"KIX":1},"total":1},
      "CONCOURSE":{"total":0,"destinations":{}},"T2":{"total":0,"destinations":{}}}}','hash','now');
    INSERT INTO airport_forecast_versions VALUES
      ('v1','one','a','T1','departure','2026-12-14T13:00:00+09:00',34,'a','b');
    INSERT INTO airport_transfer_forecast VALUES
      ('transfer','2026-12-14','T2',10,'ARRIVAL_TRANSFER_SECURITY',NULL,'now','h','OFFICIAL_FORECAST','1'),
      ('transfer','2026-12-14','T1',0,'ARRIVAL_TRANSFER_SECURITY',NULL,'now','h','OFFICIAL_FORECAST','1');
    INSERT INTO collector_runs VALUES
      ('excluded','INCHEON_FLIGHT_DETAIL','2026-12-14T04:00:00Z',NULL,'SUCCESS',3,2,NULL,'excluded');
  `);
  const month='2026-10',completeness='COMPLETE';
  const rows=[{label:'합계',region:null,arrivals:3,departures:4,total:7,aggregate:true,startHour:null,endHour:null}];
  for(const operationId of ['ROUTE_COUNTRY_PASSENGERS','TIME_BAND_PASSENGERS']) {
    dbs[0].prepare('INSERT INTO airport_monthly_stats VALUES(?,?,?,?,?)').run(operationId,month,
      JSON.stringify({schemaVersion:AIRPORT_STATS_SCHEMA_VERSION,rows,completeness}),
      await sha256({operationId,month,rows,completeness}),'2026-11-20T01:00:00.000Z');
  }
  const list=names.map((name,n)=>({name,uuid:id(n),file_size:4096}));
  const state={writes:[] as number[],queries:[] as number[],lost:-1,failed:-1,unknown:-1,full:-1,http:0};
  t.mock.method(globalThis,'fetch',async (input:RequestInfo|URL,init?:RequestInit)=>{
    const uuid=String(input).split('/').at(-2);
    const n=list.findIndex(entry=>entry.uuid===uuid);
    assert.ok(n===0||n>=5);
    const db=dbs[n];
    const {batch}=JSON.parse(String(init?.body)) as {batch:{sql:string;params:string[]}[]};
    db.exec('BEGIN');
    const result=[];
    try {
      for(const {sql,params} of batch) {
        state.queries.push(n);
        const changes=Number(!sql.startsWith('SELECT'));
        if(changes) {
          assert.ok(n>=5);
          assert.match(sql,/^(CREATE TABLE|INSERT INTO) kt_role_history_v1\b/);
          state.writes.push(n);
          if(n===state.failed&&sql.startsWith('INSERT'))throw Error('private_catalog insert failed');
        }
        const results=db.prepare(sql).all(...params);
        result.push({success:true,results,meta:{rows_read:results.length,changes,
          size_after:state.full===n?418_000_000:32768,rows_written:state.unknown===n?undefined:changes}});
      }
      db.exec('COMMIT');
    } catch(error) {
      db.exec('ROLLBACK');
      throw error;
    }
    if(n===state.lost&&batch.some(({sql})=>sql.startsWith('INSERT'))) {
      if(state.http)return new Response('private_catalog unavailable',{status:state.http});
      throw Error('private_catalog reply lost');
    }
    return Response.json({success:true,result});
  });
  const opts={
    inventory:verifiedInventory({success:true,result:list},id(0),id(1)),
    primary:id(0),overflow:id(1),utcDay,apply:true,automatic:false,rowsRead:100,rowsWritten:50,
    database:(uuid:string)=>new CloudflareD1RestDatabase('local',uuid,'local',fetchOnce),
  };
  return {state,opts,dbs};
}

test('all ten identities require separate approval and initial manual creation, then auto verifies without writing',async t=>{
  const {state,opts,dbs}=await fixture(t);
  const review=await runAdditionalRoles(opts);
  assert.equal(review.status,'REVIEW_REQUIRED');
  assert.ok(review.pin);
  assert.deepEqual(review.roles,[]);
  const mismatch=await runAdditionalRoles({...opts,approvedPin:'f'.repeat(64)});
  assert.equal(mismatch.status,'PIN_MISMATCH');
  assert.ok(!state.queries.includes(0));
  const approved={...opts,approvedPin:review.pin};
  const dry=await runAdditionalRoles({...approved,apply:false});
  assert.equal(dry.status,'DRY_RUN');
  assert.equal(dry.roles.length,5);
  const auto=await runAdditionalRoles({...approved,automatic:true});
  assert.equal(auto.status,'PARTIAL');
  assert.equal(auto.roles.length,5);
  assert.ok(auto.roles.every(r=>r.status==='BOOTSTRAP_REQUIRED'));
  assert.deepEqual(state.writes,[]);

  const first=await runAdditionalRoles(approved);
  assert.equal(first.status,'COMPLETE');
  assert.equal(first.counts.copied,5);
  assert.deepEqual(first.roles.map(r=>r.role),additionalRoles);
  assert.ok(first.usage.reservedBytes>0 && first.usage.reservedBytes<=5_000_000);
  assert.equal(first.usage.rowsWritten,10);
  assert.deepEqual(state.writes,[5,5,6,6,7,7,8,8,9,9]);
  for(const [index,role] of additionalRoles.entries()){
    const rows=dbs[index+5].prepare('SELECT role FROM kt_role_history_v1').all();
    assert.deepEqual(rows.map(r=>r.role),[role]);
  }
  const second=await runAdditionalRoles({...approved,automatic:true});
  assert.equal(second.status,'COMPLETE');
  assert.equal(second.counts.verified,5);
  assert.equal(second.usage.rowsWritten,0);
  assert.equal(second.usage.reservedBytes,0);
  assert.equal(state.writes.length,10);
  assert.equal(dbs[9].prepare('SELECT id FROM private_catalog').get()?.id,7);
  assert.doesNotMatch(JSON.stringify([review,mismatch,dry,auto,first,second]),
    /private_catalog|retailpulse-korea|koretail-|01234567-aaaa|a4_generation|INCHEON_FLIGHT_DETAIL|excluded/);
});

test('defer before any probe for invalid counters, insufficient daily headroom or storage reserve',async t=>{
  const {opts,state}=await fixture(t);
  const result=opts.inventory.list.map(row=>({...row,file_size:410_000_000}));
  for(const values of [{rowsRead:NaN},{rowsWritten:-1},{rowsRead:2_900_001},{rowsWritten:39_341},
    {inventory:verifiedInventory({success:true,result},opts.primary,opts.overflow)}]) {
    const report=await runAdditionalRoles({...opts,...values});
    assert.equal(report.status,'DEFERRED_BUDGET');
    assert.deepEqual(report.usage,{rowsRead:0,rowsWritten:0,reservedBytes:0});
  }
  assert.deepEqual(state.queries,[]);
});

test('reject tampered input, UTC day drift and impending daily rollover before querying',async t=>{
  const {opts,state}=await fixture(t);
  for(const values of [{utcDay:'2026-02-30'},{apply:'false' as unknown as boolean},
    {automatic:0 as unknown as boolean},{inventory:{...opts.inventory,used:0}}]) {
    await assert.rejects(runAdditionalRoles({...opts,...values}),/HISTORY_INVALID_TARGET/);
  }
  await assert.rejects(runAdditionalRoles({...opts,utcDay:'2026-12-18'}),/HISTORY_BILLING_DAY_CHANGED/);
  t.mock.timers.setTime(Date.parse(utcDay+'T23:55:01Z'));
  await assert.rejects(runAdditionalRoles(opts),/HISTORY_BILLING_DAY_CHANGED/);
  assert.deepEqual(state.queries,[]);
});

test('unmetered probe, measured capacity or unsafe final target blocks every write',async t=>{
  const {opts,state,dbs}=await fixture(t);
  const approved={...opts,approvedPin:(await runAdditionalRoles(opts)).pin};
  state.unknown=5;
  await assert.rejects(runAdditionalRoles(approved),/HISTORY_BUDGET/);
  state.unknown=-1;
  state.full=9;
  assert.equal((await runAdditionalRoles(approved)).status,'AT_CAPACITY');
  assert.ok(!state.queries.includes(0));
  state.full=-1;
  dbs[9].exec('CREATE VIEW kt_role_history_v1 AS SELECT 1');
  await assert.rejects(runAdditionalRoles(approved),/HISTORY_UNSAFE_SCHEMA/);
  assert.deepEqual(state.writes,[]);
});

test('an incomplete T1/T2 pair never creates a placeholder or changes the preexisting catalog',async t=>{
  const {opts,state,dbs}=await fixture(t);
  const approvedPin=(await runAdditionalRoles(opts)).pin;
  dbs[0].exec("DELETE FROM airport_transfer_forecast WHERE terminal='T2'");
  const report=await runAdditionalRoles({...opts,approvedPin});
  assert.equal(report.status,'PARTIAL');
  assert.equal(report.counts.copied,4);
  assert.equal(report.counts.empty,1);
  assert.equal(report.roles.find(r=>r.role==='transfer')?.status,'EMPTY');
  assert.ok(!state.writes.includes(9));
  assert.equal(dbs[9].prepare('SELECT id FROM private_catalog').get()?.id,7);
});

test('a damaged official hash stops all writes, a legitimately incomplete publication only skips its role',async t=>{
  const {opts,state,dbs}=await fixture(t);
  const approvedPin=(await runAdditionalRoles(opts)).pin;
  const operationId='ROUTE_COUNTRY_PASSENGERS',month='2026-10',completeness='TOTAL_NOT_PROVIDED';
  const row=dbs[0].prepare('SELECT payload FROM airport_monthly_stats WHERE operation_id=?').get(operationId);
  const {rows}=JSON.parse(String(row?.payload));
  dbs[0].prepare('UPDATE airport_monthly_stats SET payload=? WHERE operation_id=?')
    .run(JSON.stringify({schemaVersion:AIRPORT_STATS_SCHEMA_VERSION,rows,completeness}),operationId);
  await assert.rejects(runAdditionalRoles({...opts,approvedPin}),/SOURCE_UNVERIFIED/);
  assert.equal(state.writes.length,0);
  dbs[0].prepare('UPDATE airport_monthly_stats SET source_hash=? WHERE operation_id=?')
    .run(await sha256({operationId,month,rows,completeness}),operationId);
  const report=await runAdditionalRoles({...opts,approvedPin});
  assert.equal(report.status,'PARTIAL');
  assert.equal(report.counts.copied,4);
  assert.equal(report.roles.find(r=>r.role==='official')?.status,'EMPTY');
  assert.ok(!state.writes.includes(6));
});

for(const failure of ['failed','lost'] as const) {
  test('stop on '+failure+' insert acknowledgement, resume manually without duplicates',async t=>{
    const {opts,state,dbs}=await fixture(t);
    const approved={...opts,approvedPin:(await runAdditionalRoles(opts)).pin};
    state[failure]=5;
    await assert.rejects(runAdditionalRoles(approved),{message:'HISTORY_ADDITIONAL_UNVERIFIED'});
    assert.deepEqual(state.writes,[5,5]);
    const committed=failure==='lost'?1:0;
    assert.equal(dbs[5].prepare("SELECT count(*) n FROM sqlite_master WHERE name='kt_role_history_v1'").get()?.n,committed);
    state[failure]=-1;
    const retry=await runAdditionalRoles(approved);
    assert.equal(retry.status,'COMPLETE');
    assert.equal(retry.counts.verified,committed);
    assert.equal(retry.counts.copied,5-committed);
    assert.equal(dbs[5].prepare('SELECT count(*) n FROM kt_role_history_v1').get()?.n,1);
  });
}

for(const status of [429,503]) {
  test('maintenance fetchOnce prevents replay on HTTP '+status+' after a commit',async t=>{
    const {opts,state}=await fixture(t);
    const approvedPin=(await runAdditionalRoles(opts)).pin;
    state.lost=5;
    state.http=status;
    await assert.rejects(runAdditionalRoles({...opts,approvedPin}),{message:'HISTORY_ADDITIONAL_UNVERIFIED'});
    assert.deepEqual(state.writes,[5,5]);
  });
}

test('after approval auto appends a fresh transfer pair, but never overwrites a changed day',async t=>{
  const {opts,dbs,state}=await fixture(t);
  const approvedPin=(await runAdditionalRoles(opts)).pin;
  assert.equal((await runAdditionalRoles({...opts,approvedPin})).status,'COMPLETE');
  const auto={...opts,approvedPin,automatic:true};
  dbs[0].exec(`INSERT INTO airport_transfer_forecast VALUES
    ('transfer','2026-12-18','T2',8,'ARRIVAL_TRANSFER_SECURITY',NULL,'now','h','OFFICIAL_FORECAST','1'),
    ('transfer','2026-12-18','T1',9,'ARRIVAL_TRANSFER_SECURITY',NULL,'now','h','OFFICIAL_FORECAST','1')`);
  const next=await runAdditionalRoles(auto);
  assert.equal(next.status,'COMPLETE');
  assert.deepEqual(next.counts,{copied:1,verified:4,empty:0,review:0});
  assert.deepEqual(state.writes.slice(10),[9]);
  const receipts=()=>dbs[9].prepare('SELECT day,sha FROM kt_role_history_v1 ORDER BY day').all();
  const original=receipts();
  assert.deepEqual(original.map(row=>row.day),['2026-12-14','2026-12-18']);
  dbs[0].exec("UPDATE airport_transfer_forecast SET expected_transfer_passengers=10 WHERE service_date='2026-12-18'");
  const correction=await runAdditionalRoles(auto);
  assert.equal(correction.status,'PARTIAL');
  assert.equal(correction.counts.review,1);
  assert.equal(correction.usage.rowsWritten,0);
  assert.deepEqual(receipts(),original);
});
