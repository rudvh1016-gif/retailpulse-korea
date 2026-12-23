import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SqliteD1} from './helpers/operational-sqlite.mjs';
import {collectAirportFlightEnrichment} from '../lib/collector.ts';
import {normalizeAirportFlight} from '../lib/source-adapters.ts';

test('one A2 window skips three older days, updates at most 100 and verifies unchanged non-first matches',async t=>{
 const db=new SqliteD1();
 t.after(()=>db.raw.close());
 const at='2026-12-31T15:01:00Z';
 t.mock.timers.enable({apis:['Date'],now:Date.parse(at)});
 const row=(date,i)=>({flightId:'KE'+i,scheduleDateTime:date+'0010',terminalId:'P01',airportCode:'IST'});
 const items=['20261229','20261230','20261231','20270101','20270102'].flatMap(day=>Array.from({length:500},(_,i)=>row(day,i)));
 const fetchMock=t.mock.method(globalThis,'fetch',async()=>Response.json({response:{header:{resultCode:'00'},body:{items}}}));
 const run=()=>collectAirportFlightEnrichment({DB:db,DATA_GO_KR_SERVICE_KEY:'fixture'});
 assert.equal((await run()).status,'ERROR');
 for(const [date,i] of [['20261231',2],['20270101',2],['20270101',100],['20270102',2]]){
  const record=await normalizeAirportFlight(row(date,i),'departure',at);
  db.raw.prepare(`INSERT INTO airport_flights(id,source_id,physical_flight_id,record_origin,direction,flight_number,terminal,status,scheduled_at,event_at,retrieved_at,freshness,schema_version,quality_status,source_hash)
    VALUES (?,'INCHEON_FLIGHT_DETAIL',?,'LIVE','departure',?,'T1','OK',?,?,?,'LIVE','airport-flight-v1','VALID',?)`)
    .run(date+i,record.physicalFlightId,'KE'+i,record.scheduledAt,at,at,record.sourceHash);
 }
 const first=await run();
 assert.equal(first.status,'SUCCESS',first.detail);
 assert.equal(first.records,1);
 assert.match(first.detail,/compared 100;/);
 assert.deepEqual(db.raw.prepare('SELECT id FROM airport_flights WHERE a2_source_hash IS NOT NULL').all().map(r=>r.id),['202701012']);
 const again=await run();
 assert.equal(again.status,'SUCCESS',again.detail);
 assert.equal(again.records,0);
 assert.equal(fetchMock.mock.calls.length,3);
 assert.equal(db.calls.filter(sql=>sql.startsWith('UPDATE airport_flights')).length,300);
});
