import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { airportCoverage } from '../lib/history-distribution';
import { encodeHistory } from '../lib/d1-history';
import { rehearseReaders } from '../scripts/rehearse-history-readers';
import { shiftKstDay } from '../lib/kst';
import { SqliteD1 } from './helpers/operational-sqlite.mjs';

const today='2026-12-26';

function fixture() {
  const {raw}=new SqliteD1();
  raw.exec('CREATE TABLE airport_history_v1(day TEXT PRIMARY KEY,role TEXT,saved_at TEXT,n INTEGER,sha TEXT,payload TEXT)');
  const plans:string[]=[];
  const db=new CloudflareD1RestDatabase('test','local','test',async(_url,init)=>{
    const {batch}=JSON.parse(String(init?.body)) as {batch:{sql:string;params:string[]}[]};
    return Response.json({success:true,result:batch.map(({sql,params})=>{
      const explain=raw.prepare('EXPLAIN QUERY PLAN '+sql).all(...params);
      plans.push(...explain.map(r=>String(r.detail)));
      const results=raw.prepare(sql).all(...params);
      return {success:true,results,meta:{rows_read:results.length,rows_written:0}};
    })});
  });
  const flight=raw.prepare(`INSERT INTO airport_flights
    (id,source_id,record_origin,direction,flight_number,status,scheduled_at,event_at,retrieved_at,freshness,schema_version,quality_status,source_hash)
    VALUES(?,'A1','API','departure','KE001','OK',?,'a','a','LIVE','v1','OK','hash')`);
  const passenger=raw.prepare(`INSERT INTO airport_passenger_forecast
    (id,source_id,record_origin,terminal,direction,zone,is_aggregate,target_date,time_band_raw,target_start_at,target_end_at,
    expected_passengers,retrieved_at,schema_version,quality_status,source_hash)
    VALUES(?,'A5','API','T1','departure','ALL',1,?,'01','01','02',103,'a','v1','OK','hash')`);
  const receipt=raw.prepare('INSERT INTO airport_history_v1(day,role,saved_at) VALUES(?,?,?)');
  return {db,raw,plans,flight,passenger,receipt};
}

test('real dates replace the empty pre-history slice independently for both stores', async()=>{
  const primary=fixture(), flights=fixture(), passengers=fixture();
  for(let i=0;i<12;i++) {
    const f=shiftKstDay('2026-08-27',i), p=shiftKstDay('2026-08-31',i);
    primary.flight.run(f,f+'T00:00:00+09:00');
    primary.passenger.run(p,p);
    if(i!==4)flights.receipt.run(f,'flights','2026-12-25');
    if(i!==8)passengers.receipt.run(p,'passengerForecast','2026-12-25');
  }
  primary.flight.run('hot','2026-11-01T00:00:00+09:00');
  primary.passenger.run('hot','2026-09-28');
  const f=await airportCoverage(primary.db,flights.db,'flights',today);
  const p=await airportCoverage(primary.db,passengers.db,'passengerForecast',today);
  for(const [plan,first,gap,offset] of [[f,'2026-08-27','2026-08-31',56],[p,'2026-08-31','2026-09-08',90]] as const) {
    assert.equal(plan.sourceDays,12);
    assert.equal(plan.coveredDays,11);
    assert.equal(plan.missingDays,1);
    const days=plan.cursors.map(c=>shiftKstDay(c,-offset));
    assert.equal(new Set(days).size,6);
    assert.ok(days.includes(first));
    assert.ok(days.includes(gap));
    assert.ok(days.every(d=>d>=first&&d<=shiftKstDay(first,11)));
  }
  flights.receipt.run('2026-08-31','flights',today+'T02:00Z');
  const again=await airportCoverage(primary.db,flights.db,'flights',today);
  assert.equal(again.missingDays,0);
  assert.deepEqual(again.cursors,f.cursors);
  assert.equal(primary.db.usageSnapshot().rowsWritten,0);
  assert.ok(primary.plans.some(s=>/SEARCH airport_flights (?:EXISTS )?USING COVERING INDEX airport_flights_direction_scheduled_idx/.test(s)));
  assert.ok(primary.plans.some(s=>/SEARCH airport_passenger_forecast (?:EXISTS )?USING COVERING INDEX airport_passenger_forecast_target_idx/.test(s)));
  assert.ok(!primary.plans.some(s=>s.includes('SCAN airport_')));
  for(const x of [primary,flights,passengers])x.raw.close();
});

test('sparse data, empty sources, withdrawn dates and invalid inputs do not authorize copies or invent dates',async()=>{
  const primary=fixture(), archive=fixture();
  const day='2026-08-27';
  archive.receipt.run(day,'flights','2026-12-24');
  const plan=await airportCoverage(primary.db,archive.db,'flights',today);
  assert.equal(plan.sourceDays,0);
  assert.equal(plan.receiptOnlyDays,1);
  assert.deepEqual(plan.cursors,[]);
  await assert.rejects(airportCoverage(primary.db,primary.db,'flights',today), /INVALID_TARGET/);
  await assert.rejects(airportCoverage(primary.db,archive.db,'flights','2026-02-31'), /INVALID_TARGET/);
  primary.raw.close();archive.raw.close();
});

test('reader replay verifies different historical intervals and caps restored month comparisons at two',async()=>{
  const source=fixture(), flights=fixture(), passengers=fixture();
  const readers={flights:flights.db,passengerForecast:passengers.db};
  const f='2026-08-27';
  source.flight.run(f,f+'T12:00:00+09:00');
  const flight=encodeHistory(JSON.parse(JSON.stringify(source.raw.prepare('SELECT * FROM airport_flights').all())));
  flights.raw.prepare('INSERT INTO airport_history_v1 VALUES(?,?,?,1,?,?)').run(f,'flights',today,flight.sha,flight.payload);
  const dates=['2026-07-31','2026-08-31','2026-09-01'];
  for (const day of dates) {
    source.passenger.run(day,day);
    const p=encodeHistory(JSON.parse(JSON.stringify(source.raw.prepare('SELECT * FROM airport_passenger_forecast WHERE target_date=?').all(day))));
    passengers.raw.prepare('INSERT INTO airport_history_v1 VALUES(?,?,?,1,?,?)').run(day,'passengerForecast',today,p.sha,p.payload);
  }
  const samples={flights:[today,shiftKstDay(f,56)],passengerForecast:[today,...dates.map(d=>shiftKstDay(d,90))]};
  const result=await rehearseReaders(source.db,readers,samples);
  assert.equal(result.flights.matched,1);
  assert.equal(result.passengerForecast.matched,3);
  assert.equal(result.months,2);
  assert.equal(source.db.usageSnapshot().rowsWritten,0);
  await assert.rejects(rehearseReaders(source.db,readers,{...samples,flights:[today,today]}),/HISTORY_RANGE/);
  for(const x of [source,flights,passengers])x.raw.close();
});
