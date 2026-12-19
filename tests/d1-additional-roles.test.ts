import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AIRPORT_STATS_SCHEMA_VERSION } from '../lib/airport-monthly-stats';
import { sha256 } from '../lib/hash';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { additionalRoles, loadAdditionalRole } from '../lib/d1-additional-roles';
import { SqliteD1 } from './helpers/operational-sqlite.mjs';

function fixture(readCount?:number) {
  const sql=new SqliteD1().raw;
  const db=new CloudflareD1RestDatabase('local','local','local',async (_url,init)=>{
    const {batch}=JSON.parse(String(init?.body)) as {batch:{sql:string;params:string[]}[]};
    const result=batch.map(({sql:query,params})=>{
      assert.match(query,/^SELECT /);
      const plan=sql.prepare('EXPLAIN QUERY PLAN '+query).all(...params);
      assert.ok(plan.some(p=>String(p.detail).includes('SEARCH ')),JSON.stringify(plan));
      assert.ok(!plan.some(p=>/^SCAN (airport_|collector_runs)/.test(String(p.detail))),JSON.stringify(plan));
      const results=sql.prepare(query).all(...params);
      return {success:true,results,meta:{rows_written:0,rows_read:readCount??results.length}};
    });
    return Response.json({success:true,result});
  });
  return {db,sql};
}
async function insertMonthly(sql:ReturnType<typeof fixture>['sql'],month:string,op:'route'|'hour',
  completeness='COMPLETE',empty=false) {
  const hourly=op==='hour';
  const operationId=hourly?'TIME_BAND_PASSENGERS':'ROUTE_COUNTRY_PASSENGERS';
  const rows=empty?[]:[{label:hourly?'10:00–11:00':'일본',region:null,arrivals:4,departures:5,total:9,
    aggregate:false,startHour:hourly?10:null,endHour:hourly?11:null}];
  const hash=await sha256({operationId,month,rows,completeness});
  sql.prepare('INSERT INTO airport_monthly_stats VALUES(?,?,?,?,?)').run(operationId,month,
    JSON.stringify({schemaVersion:AIRPORT_STATS_SCHEMA_VERSION,rows,completeness}),hash,'2026-12-03T01:00:00.000Z');
}
const day='2026-12-19',past='2026-12-14';
const emptyTerminal={total:0,destinations:{}};
function profile(total:number) {
  return JSON.stringify({profile:{v:1,day:past,complete:true,T1:{destinations:{KIX:1,NRT:1},total},
    CONCOURSE:emptyTerminal,T2:emptyTerminal},private:'excluded'});
}

test('dated recovery slices skip gaps, skip in-progress days and never copy free-form operational details',async()=>{
  const {db,sql}=fixture();
  sql.prepare("INSERT INTO airport_daily_composition VALUES(?,?,'hash','now')").run(past,profile(2));
  sql.exec(`
    INSERT INTO airport_daily_composition VALUES('2026-12-18','{"profile":{"complete":false}}','h','now');
    INSERT INTO airport_forecast_versions VALUES
      ('v1','one','a','T1','departure','2026-12-14T13:00:00+09:00',34,'a','b'),
      ('v2','one','b','T1','departure','2026-12-14T13:00:00+09:00',30,'c','d'),
      ('future','one','c','T1','departure','2026-12-19T01:00:00+09:00',11,'c','d');
    INSERT INTO airport_transfer_forecast VALUES
      ('transfer','2026-12-14','T2',10,'ARRIVAL_TRANSFER_SECURITY',NULL,'now','h','OFFICIAL_FORECAST','1'),
      ('transfer','2026-12-14','T1',0,'ARRIVAL_TRANSFER_SECURITY',NULL,'now','h','OFFICIAL_FORECAST','1'),
      ('transfer','2026-12-18','T1',9,'ARRIVAL_TRANSFER_SECURITY',NULL,'now','h','OFFICIAL_FORECAST','1');
    INSERT INTO collector_runs VALUES
      ('excluded1','INCHEON_FLIGHT_DETAIL','2026-12-14T04:00:00Z',NULL,'SUCCESS',3,2,NULL,'excluded'),
      ('excluded2','INCHEON_FLIGHT_DETAIL','2026-12-14T05:00:00Z',NULL,'ERROR',3,0,'excluded',NULL),
      ('excluded3','foreign','2026-12-18T05:00:00Z',NULL,'SUCCESS',9,9,NULL,NULL);
  `);
  await insertMonthly(sql,'2026-10','route');
  await insertMonthly(sql,'2026-10','hour');
  await insertMonthly(sql,'2026-11','route');
  const routes=await loadAdditionalRole(db,'routes',day);
  assert.equal(routes.sourceDay,past);
  assert.deepEqual(routes.rows.map(r=>r.id),['T1/KIX','T1/NRT']);
  assert.doesNotMatch(JSON.stringify(routes),/excluded/);
  const forecasts=await loadAdditionalRole(db,'forecast',day);
  assert.equal(forecasts.sourceDay,past);
  assert.deepEqual(forecasts.rows.map(r=>r.id),['v1','v2']);
  const official=await loadAdditionalRole(db,'official',day);
  assert.equal(official.sourceDay,'2026-10-31');
  assert.equal(official.rows.length,2);
  const transfer=await loadAdditionalRole(db,'transfer',day);
  assert.equal(transfer.sourceDay,past);
  assert.deepEqual(transfer.rows.map(r=>r.expected_transfer_passengers),[0,10]);
  const operations=await loadAdditionalRole(db,'operations',day);
  assert.deepEqual(operations,{sourceDay:past,rows:[{id:'INCHEON_FLIGHT_DETAIL',runs:2,successes:1,records_read:6,records_written:2}]});
  assert.equal(db.usageSnapshot().rowsWritten,0);
});

test('empty, out-of-window and partial sources cannot create placeholders',async()=>{
  const {db,sql}=fixture();
  sql.exec(`INSERT INTO airport_transfer_forecast VALUES
    ('transfer','2026-12-18','T1',8,'ARRIVAL_TRANSFER_SECURITY',NULL,'now','h','OFFICIAL_FORECAST','1');
    INSERT INTO airport_forecast_versions VALUES('too-old','one','a','T1','departure','2026-10-14',2,'a','b');`);
  for (const role of additionalRoles) assert.deepEqual((await loadAdditionalRole(db,role,day)).rows,[]);
  await assert.rejects(loadAdditionalRole(db,'official','2026-02-30'),/INVALID_TARGET/);
});

test('invalid totals, unmeasured reads and truncated days fail closed',async()=>{
  const {db,sql}=fixture();
  sql.prepare("INSERT INTO airport_daily_composition VALUES(?,?,'hash','now')").run(past,profile(3));
  await assert.rejects(loadAdditionalRole(db,'routes',day),/SOURCE_UNVERIFIED/);
  for (const n of [-1,10_001]) await assert.rejects(loadAdditionalRole(fixture(n).db,'forecast',day),/SOURCE_UNVERIFIED/);
  sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<2001)
    INSERT INTO airport_forecast_versions SELECT 'v'||i,'one','a','T1','departure','2026-12-14',2,'a','b' FROM n`);
  await assert.rejects(loadAdditionalRole(db,'forecast',day),/SOURCE_UNVERIFIED/);
});

test('both monthly operations need nonempty complete rows and original collector evidence',async()=>{
  for (const [status,empty] of [['TOTAL_NOT_PROVIDED',false],['COMPLETE',true]] as const) {
    const {sql,db}=fixture();
    await insertMonthly(sql,'2026-11','route');
    await insertMonthly(sql,'2026-11','hour',status,empty);
    assert.deepEqual(await loadAdditionalRole(db,'official',day),{sourceDay:'2026-11-30',rows:[]});
  }
  for (const damage of ["source_hash='h'","retrieved_at='now'","retrieved_at='2026-11-02T00:00:00.000Z'",
    "payload=json_set(payload,'$.schemaVersion','other')","payload=json_set(payload,'$.rows[0].total',123)",
    "month='2026-10'"]) {
    const {sql,db}=fixture();
    await insertMonthly(sql,'2026-11','route');
    await insertMonthly(sql,'2026-11','hour');
    sql.exec('UPDATE airport_monthly_stats SET '+damage);
    await assert.rejects(loadAdditionalRole(db,'official',day),/SOURCE_UNVERIFIED/);
  }
});
