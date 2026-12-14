import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { historyBudget, readHistory, storeDay } from '../lib/d1-history';

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync('drizzle').filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync('drizzle/' + file, 'utf8'));
  }
  const db = new CloudflareD1RestDatabase('test', 'isolated', 'test', async (_url, init) => {
    const { batch } = JSON.parse(String(init?.body)) as { batch: { sql: string; params: (string | number)[] }[] };
    sqlite.exec('BEGIN');
    try {
      const result = batch.map(({ sql, params }) => {
        const results = sqlite.prepare(sql).all(...params);
        const mutates = /^(INSERT|DELETE) /i.test(sql);
        const changes = mutates ? Number(sqlite.prepare('SELECT changes() AS n').get()?.n) : 0;
        return { results, success: true, meta: { size_after: 50000, changes, rows_written: changes, rows_read: results.length } };
      });
      sqlite.exec('COMMIT');
      return Response.json({ result, success: true });
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  });
  return { sqlite, db };
}

const today = '2026-12-12';
const issued = '2026-11-27T09:00:00+09:00';
function weather(sqlite: DatabaseSync, id: string, area: string, at = issued, target = issued) {
  sqlite.prepare(`INSERT INTO weather_forecast
    (id,source_id,area,issued_at,target_at,retrieved_at,temperature_tenth_c,condition_code,schema_version,quality_status,source_hash)
    VALUES(?, 'W1', ?, ?, ?, ?, -43, '바람', 'v1', 'OK', 'hash')`).run(id,area,at,target,at);
}

test('only official bounded usage opens the daily D1 history budget', () => {
  assert.equal(historyBudget(null), false);
  assert.equal(historyBudget({rowsWritten:39501,rowsRead:0}), false);
  assert.equal(historyBudget({rowsWritten:0,rowsRead:3000001}), false);
  assert.equal(historyBudget({rowsWritten:-1,rowsRead:1}), false);
  assert.equal(historyBudget({rowsWritten:39500,rowsRead:3000000}), true);
});

test('lossless weather move checks digest and original values, retains newest per area across a provider outage', async () => {
  const { db, sqlite } = fixture(), archive = fixture();
  weather(sqlite,'old','T1');
  weather(sqlite,'stale-but-latest','T2');
  weather(sqlite,'now','T1','2026-12-12T09:00:00+09:00');
  const r = await storeDay(db,archive.db,'weather',today,'bookmark',12000);
  assert.deepEqual(r, { role:'weather', day:'2026-11-27', n:2, moved:1, status:'PARTIAL_RETAINED' });
  assert.deepEqual(sqlite.prepare('SELECT id FROM weather_forecast ORDER BY id').all().map(x=>x.id),['now','stale-but-latest']);
  const proof = await readHistory(archive.db,'weather',r.day);
  assert.equal(proof?.recovery,'bookmark');
  assert.match(proof!.raw,/바람/);
  assert.match(proof!.raw,/-43/);
  assert.match(proof!.raw,/null/);
  assert.equal((await storeDay(db,archive.db,'weather',today,'second',12000)).status,'RETAINED_SUBSET');
  sqlite.exec("UPDATE weather_forecast SET humidity_percent=42 WHERE id='stale-but-latest'");
  await assert.rejects(storeDay(db,archive.db,'weather',today,'second',12000), /SOURCE_CHANGED/);
  archive.sqlite.exec("UPDATE airport_history_v1 SET sha='broken'");
  await assert.rejects(readHistory(archive.db,'weather',r.day),/BAD_DIGEST/);
});

test('never delete a changed weather value, trigger target, or rows without a recovery point', async () => {
  const {db,sqlite} = fixture();
  weather(sqlite,'old','T1');
  weather(sqlite,'new','T1','2026-11-29T09:00:00+09:00');
  const r = await storeDay(db,fixture().db,'weather',today);
  assert.equal(r.moved,0);
  assert.equal((await storeDay(db,fixture().db,'weather',today,'book',5)).status, 'VERIFIED_COPY_ONLY');
  const batch = db.batch.bind(db);
  db.batch = (statements) => {
    sqlite.exec("UPDATE weather_forecast SET humidity_percent = 77 WHERE id = 'old'");
    return batch(statements);
  };
  assert.equal((await storeDay(db,fixture().db,'weather',today,'book',12000)).moved,0);
  sqlite.exec('CREATE TRIGGER unsafe AFTER DELETE ON weather_forecast BEGIN SELECT 1; END;');
  await assert.rejects(storeDay(db,fixture().db,'weather',today,'book',12000),/UNSAFE_SCHEMA/);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM weather_forecast').get()?.n,2);
});

test('flight and passenger copies stay available to date navigation and never rewrite an existing receipt', async () => {
  const {db,sqlite} = fixture();
  sqlite.exec(`INSERT INTO airport_flights
    (id,source_id,record_origin,direction,flight_number,status,scheduled_at,event_at,retrieved_at,freshness,schema_version,quality_status,source_hash)
    VALUES('f','A1','API','departure','KE001','OK','2026-12-07T13:00:00+09:00','a','a','LIVE','v1','OK','hash');
    INSERT INTO airport_passenger_forecast
    (id,source_id,record_origin,terminal,direction,zone,is_aggregate,target_date,time_band_raw,target_start_at,target_end_at,
    expected_passengers,retrieved_at,schema_version,quality_status,source_hash)
    VALUES('p','A5','API','T1','departure','ALL',1,'2026-12-07','01','01','02',103,'a','v1','OK','hash')`);
  for (const role of ['flights','passengerForecast'] as const) {
    const archive = fixture();
    const result = await storeDay(db,archive.db,role,today,'book',12000);
    assert.equal(result.n,1);
    assert.equal(result.moved,0);
    const before = archive.db.usageSnapshot().rowsWritten;
    assert.equal((await storeDay(db,archive.db,role,today)).status,'ALREADY_VERIFIED');
    assert.equal(archive.db.usageSnapshot().rowsWritten,before);
  }
  assert.equal(db.usageSnapshot().rowsWritten,0);
  await assert.rejects(storeDay(db,db,'weather',today),/INVALID_TARGET/);
});

test('over-limit day fails before writing anything', async () => {
  const {db,sqlite} = fixture(), archive = fixture();
  for (let i=0;i<=2000;i++) weather(sqlite,'r'+i,'T1',issued,'target'+i);
  await assert.rejects(storeDay(db,archive.db,'weather',today,'book',12000),/SOURCE_UNVERIFIED/);
  assert.equal(archive.db.usageSnapshot().rowsWritten,0);
});
