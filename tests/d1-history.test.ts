import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { scheduledWeatherDay, encodeHistory, historyBudget, readHistory, storeDay } from '../lib/d1-history';

import { compareRange, receiptRows } from '../lib/history-reader';
import { coverageDates, earlierDates, checkHistoryStore, historyMode, distributePartition, placement, weatherPreview, type Partition } from '../lib/history-distribution';
import { shiftKstDay } from '../lib/kst';
import { readFlightsForDate } from '../app/api/live/flights/route';
import { readPassengerReferenceMonth } from '../lib/passenger-reference-month';
import { SqliteD1 } from './helpers/operational-sqlite.mjs';
import { rehearseReaders } from '../scripts/rehearse-history-readers';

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

const budget = () => ({ usage: {rowsRead:100,rowsWritten:10}, archiveWrites:0,
  accountBytes:600_000_000, utcDay:new Date().toISOString().slice(0,10) });

function roleFixture() {
  const primary = fixture();
  const stores = {flights:fixture(),passengerForecast:fixture(),weather:fixture()};
  for (const [role,store] of Object.entries(stores)) {
    store.sqlite.exec('CREATE TABLE airport_history_v1(day TEXT PRIMARY KEY,role TEXT,n INTEGER,sha TEXT,payload TEXT,saved_at TEXT,recovery TEXT)');
    const receipt = encodeHistory([{id:'original'}]);
    store.sqlite.prepare("INSERT INTO airport_history_v1(day,role,n,sha,payload) VALUES('2026-01-01',?,1,?,?)")
      .run(role,receipt.sha,receipt.payload);
  }
  const day = shiftKstDay(today,-56);
  const passenger = shiftKstDay(today,-90);
  primary.sqlite.exec(`
    INSERT INTO airport_daily_composition VALUES('${day}','{"profile":"KR"}','h','a');
    INSERT INTO airport_monthly_stats VALUES('ROUTE_COUNTRY_PASSENGERS','2026-11','{"routes":["ICN"]}','h','a'),
    ('TIME_BAND_PASSENGERS','2026-11','{"band":0}','h2','a');
    INSERT INTO operational_usage_daily(day,source_id,executions) VALUES('2026-12-07','KMA_VILAGE_FCST',1);
    INSERT INTO collector_runs(run_id,source_id,started_at,status) VALUES('run','KMA_VILAGE_FCST','2026-12-07T11:00:00Z','SUCCESS');
    INSERT INTO airport_flights
      (id,source_id,record_origin,direction,flight_number,status,scheduled_at,event_at,retrieved_at,freshness,schema_version,quality_status,source_hash)
      VALUES('f','A1','API','departure','KE001','OK','${day}T13:00:00+09:00','a','a','LIVE','v1','OK','hash');
    INSERT INTO airport_passenger_forecast
      (id,source_id,record_origin,terminal,direction,zone,is_aggregate,target_date,time_band_raw,target_start_at,target_end_at,
      expected_passengers,retrieved_at,schema_version,quality_status,source_hash)
      VALUES('p','A5','API','T1','departure','ALL',1,'${passenger}','01','01','02',103,'a','v1','OK','hash');
  `);
  return {primary,stores,day,passenger};
}

test('six partitions round-trip through Web streams, never change originals or overwrite a correction', async () => {
  const {primary,stores} = roleFixture();
  const grant = budget();
  for (const name of Object.keys(placement) as Partition[]) {
    const db = stores[placement[name]].db;
    const before = db.usageSnapshot().rowsWritten;
    const dry = await distributePartition(primary.db,db,name,today);
    assert.equal(dry.status,'DRY_RUN');
    assert.equal(db.usageSnapshot().rowsWritten,before);
    assert.equal((await distributePartition(primary.db,db,name,today,grant)).status,'COPIED');
    assert.equal((await distributePartition(primary.db,db,name,today,grant)).status,'VERIFIED');
    assert.equal(db.usageSnapshot().rowsWritten,before+1);
    const proof = await receiptRows(db,dry.key,name);
    assert.equal(proof?.length,name==='official'?2:1);
  }
  assert.equal(grant.archiveWrites,6);
  primary.sqlite.exec("UPDATE airport_monthly_stats SET payload='{}'");
  assert.equal((await distributePartition(primary.db,stores.passengerForecast.db,'official',today,grant)).status,'CORRECTION_REVIEW');
  assert.equal(primary.db.usageSnapshot().rowsWritten,0);
  assert.equal(primary.sqlite.prepare('SELECT COUNT(*) n FROM airport_forecast_versions').get()?.n,1);
});

test('real date search and passenger comparison readers agree after restore, with missing and changed days falling back', async () => {
  const {primary,stores,day,passenger} = roleFixture();
  const restored = new SqliteD1();
  primary.sqlite.exec("UPDATE airport_passenger_forecast SET is_aggregate=0, zone='other'");
  for (const terminal of ['T1','T2']) {
    for (const db of [primary.sqlite,restored.raw]) {
      db.prepare("INSERT INTO airport_transfer_forecast VALUES('transfer',?,?,10,'ARRIVAL_TRANSFER_SECURITY',NULL,'a','hash','OFFICIAL_FORECAST','v1')")
        .run(passenger,terminal);
    }
    for (let h=0; h<24; h++) {
      const at = (hr:number) => hr===24 ? shiftKstDay(passenger,1)+'T00:00:00+09:00' :
        passenger+'T'+String(hr).padStart(2,'0')+':00:00+09:00';
      primary.sqlite.prepare(`INSERT INTO airport_passenger_forecast
        (id,source_id,record_origin,terminal,direction,zone,is_aggregate,target_date,time_band_raw,target_start_at,target_end_at,
        expected_passengers,retrieved_at,schema_version,quality_status,source_hash)
        VALUES(?,'A5','API',?,'departure','ALL',1,?,?,?,?,?,'a','v1','OK','hash')`)
        .run(terminal+h,terminal,passenger,String(h),at(h),at(h+1),terminal==='T1'?100:50);
    }
  }
  for (const role of ['flights','passengerForecast'] as const) {
    const target = stores[role];
    await distributePartition(primary.db,target.db,role,today,budget());
    const key = role === 'flights' ? day : passenger;
    const statuses = [];
    const table = role === 'flights' ? 'airport_flights' : 'airport_passenger_forecast';
    for await (const part of compareRange(primary.db,target.db,role,shiftKstDay(key,-1),shiftKstDay(key,1),today)) {
      statuses.push(part.status);
      for (const row of part.rows) {
        restored.raw.prepare(`INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(()=>'?').join(',')})`).run(...Object.values(row));
      }
    }
    assert.deepEqual(statuses,['MISSING','MATCH','HOT']);
  }
  const live = primary.db as unknown as D1Database;
  const recovered = restored as unknown as D1Database;
  assert.deepEqual(JSON.parse(JSON.stringify(await readFlightsForDate(live,day,today))),
    JSON.parse(JSON.stringify(await readFlightsForDate(recovered,day,today))));
  const month = await readPassengerReferenceMonth(recovered,passenger.slice(0,7));
  assert.deepEqual(await readPassengerReferenceMonth(live,passenger.slice(0,7)),month);
  assert.equal(month.all.observedDays?.[0].departures,3600);
  assert.equal(month.T1.observedDays?.[0].departures,2400);
  assert.equal(month.T2.observedDays?.[0].departures,1200);
  const rehearsal=await rehearseReaders(primary.db,{
    flights:stores.flights.db,passengerForecast:stores.passengerForecast.db,
  },[today]);
  assert.equal(rehearsal.months,1);
  assert.equal(rehearsal.passengerForecast.matched,1);
  assert.equal(rehearsal.flights.matched,1);
  primary.sqlite.exec("UPDATE airport_flights SET status='corrected'");
  for await (const part of compareRange(primary.db,stores.flights.db,'flights',day,day,today)) {
    assert.equal(part.status,'CORRECTED');
    assert.equal(part.rows[0].status,'corrected');
  }
  stores.flights.sqlite.exec("UPDATE airport_history_v1 SET sha='bad'");
  for await (const part of compareRange(primary.db,stores.flights.db,'flights',day,day,today)) {
    assert.equal(part.status,'INVALID_ARCHIVE');
    assert.equal(part.rows[0].status,'corrected');
  }
  await assert.rejects(compareRange(primary.db,stores.flights.db,'flights',day,today,today).next(),/HISTORY_RANGE/);
});

test('unknown or exhausted budgets, wrong stores and ambiguous responses stop copies, legacy preview stays read-only', async () => {
  const {primary,stores} = roleFixture();
  const write = (grant:Parameters<typeof distributePartition>[4]) =>
    distributePartition(primary.db,stores.flights.db,'composition',today,grant);
  for (const override of [{usage:null},{usage:{rowsRead:3000001,rowsWritten:0}},{accountBytes:4_000_000_000},{archiveWrites:491}]) {
    await assert.rejects(write({...budget(),...override}),/BUDGET/);
  }
  await assert.rejects(distributePartition(primary.db,stores.weather.db,'official',today,budget()),/STORE_UNAVAILABLE/);
  weather(primary.sqlite,'stale','T2','2026-10-01T12:00:00+09:00');
  const preview = await weatherPreview(primary.db,stores.weather.db,today);
  assert.equal(preview.receiptCoversSource,false);
  assert.equal(preview.deletionApproved,false);
  assert.equal(primary.db.usageSnapshot().rowsWritten,0);
  assert.equal(stores.weather.db.usageSnapshot().rowsWritten,0);
  const db = stores.flights.db;
  const execute = db.execute.bind(db);
  let attempts = 0;
  db.execute = async batch => {
    const results = await execute(batch);
    if (batch.some(stmt=>stmt.sql.startsWith('INSERT'))) { attempts++; throw Error('ambiguous'); }
    return results;
  };
  await assert.rejects(write(budget()),/ambiguous/);
  assert.equal(attempts,1);
  assert.equal((await write(budget())).status,'VERIFIED');
  assert.equal(attempts,1);
});

test('legacy maintenance cannot retire rolling fallback or a still useful target', async () => {
  const { db, sqlite } = fixture();
  weather(sqlite,'w1:T1:previous','T1');
  weather(sqlite,'still-useful','T1',issued,today+'T03:00:00+09:00');
  weather(sqlite,'new','T1',today+'T09:00:00+09:00');
  assert.equal((await storeDay(db,fixture().db,'weather',today,'bookmark',12000)).moved,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM weather_forecast').get()?.n,3);
});

test('manual distribute cannot delete weather and inspection cannot write', () => {
  assert.deepEqual(historyMode('workflow_dispatch','distribute'), {copy:true, retireWeather:false});
  assert.deepEqual(historyMode('workflow_dispatch','inspect'), {copy:false, retireWeather:false});
  assert.deepEqual(historyMode('schedule','distribute'), {copy:true, retireWeather:true});
  assert.throws(() => historyMode('pull_request','distribute'), /HISTORY_MAIN_ONLY/);
  assert.throws(() => historyMode('workflow_dispatch',undefined), /HISTORY_INVALID_OPERATION/);
});

test('preflight requires a valid dated receipt in the matching unmodified store', async () => {
  const source = fixture(), archive = fixture();
  weather(source.sqlite,'legacy','T1');
  await storeDay(source.db,archive.db,'weather',today);
  const before = archive.db.usageSnapshot().rowsWritten;
  await checkHistoryStore(archive.db,'weather');
  await assert.rejects(checkHistoryStore(archive.db,'flights'),/HISTORY_STORE_UNAVAILABLE/);
  archive.sqlite.exec('CREATE TRIGGER unsafe AFTER INSERT ON airport_history_v1 BEGIN SELECT 1; END;');
  await assert.rejects(checkHistoryStore(archive.db,'weather'),/HISTORY_STORE_UNAVAILABLE/);
  archive.sqlite.exec("DROP TRIGGER unsafe; UPDATE airport_history_v1 SET sha='wrong'");
  await assert.rejects(checkHistoryStore(archive.db,'weather'),/HISTORY_BAD_DIGEST/);
  assert.equal(archive.db.usageSnapshot().rowsWritten,before);
  assert.equal(source.db.usageSnapshot().rowsWritten,0);
});

test('scheduled weather catches up one expired legacy date and cannot process a second on replay', async () => {
  const {db,sqlite} = fixture(), archive = fixture();
  const current = new Date().toISOString().slice(0,10);
  const oldest = shiftKstDay(current,-40);
  const due = shiftKstDay(current,-15);
  weather(sqlite,'expired','T1',oldest+'T09:00:00+09:00');
  weather(sqlite,'due','T1',due+'T09:00:00+09:00');
  weather(sqlite,'new','T1',current+'T09:00:00+09:00');
  weather(sqlite,'fallback','T2',oldest+'T09:00:00+09:00');
  const seed = fixture();
  weather(seed.sqlite,'prior','T1',shiftKstDay(current,-50)+'T09:00:00+09:00');
  await storeDay(seed.db,archive.db,'weather',shiftKstDay(current,-35));
  archive.sqlite.exec("UPDATE airport_history_v1 SET saved_at='2020-01-01'");
  const candidate = await scheduledWeatherDay(db,archive.db,current);
  assert.equal(candidate,oldest);
  const saved = await storeDay(db,archive.db,'weather',current,'book',12000,candidate!);
  assert.equal(saved.moved,1);
  assert.equal((await readHistory(archive.db,'weather',oldest))?.count,2);
  assert.equal(await scheduledWeatherDay(db,archive.db,current),null);
  assert.deepEqual(sqlite.prepare('SELECT id FROM weather_forecast ORDER BY id').all().map(x=>x.id),['due','fallback','new']);
  await assert.rejects(storeDay(db,archive.db,'weather',current,'book',12000,current),/INVALID_TARGET/);
  await assert.rejects(storeDay(db,archive.db,'flights',current,undefined,0,oldest),/INVALID_TARGET/);
});

test('catch-up uses a stable six-day slice across retries, even at a month boundary', async () => {
  const {primary,stores} = roleFixture();
  const flights = stores.flights.db;
  stores.flights.sqlite.exec("DELETE FROM airport_history_v1 WHERE day='2026-01-01'");
  await storeDay(primary.db,flights,'flights',shiftKstDay(today, -51));
  const initial = await earlierDates(flights,today);
  assert.equal(initial.length,6);
  assert.equal(initial[0],shiftKstDay(today,-1));
  assert.equal(initial.at(-1),shiftKstDay(today,-6));
  const first = shiftKstDay(today,-56);
  stores.flights.sqlite.prepare("UPDATE airport_history_v1 SET saved_at=? WHERE day=?").run(today+'T12:00Z',first);
  assert.deepEqual(await earlierDates(flights,today),initial);
  assert.deepEqual(await earlierDates(flights,shiftKstDay(today,1)),initial);
  await assert.rejects(earlierDates(flights,'2026-13-01'), /INVALID_TARGET/);
  assert.equal(primary.db.usageSnapshot().rowsWritten,0);
});

test('a catch-up grant cannot consume the storage reserve or authorize a future date', async () => {
  const {primary,stores} = roleFixture();
  const grant = {...budget(),remainingBytes:0};
  const target = stores.flights.db;
  const result = await distributePartition(primary.db,target,'composition',today,grant);
  assert.equal(result.status,'DEFERRED_STORAGE_RESERVE');
  assert.equal(target.usageSnapshot().rowsWritten,0);
  await assert.rejects(distributePartition(primary.db,target,'composition',shiftKstDay(grant.utcDay,1),grant),/INVALID_TARGET/);
});

test('archive rehearsal executes the production flight lookup and both passenger directions, rejecting a correction', async () => {
  const {primary,stores,day,passenger}=roleFixture();
  for (const name of ['flights','passengerForecast'] as const) {
    await distributePartition(primary.db,stores[name].db,name,today,budget());
  }
  const readers = { flights:stores.flights.db, passengerForecast:stores.passengerForecast.db };
  const parity=await rehearseReaders(primary.db,readers,[today,shiftKstDay(today,-1)]);
  assert.deepEqual(parity.flights,{matched:1,empty:1,missing:0,changed:0});
  assert.deepEqual(parity.passengerForecast,parity.flights);
  assert.equal(parity.months,1);
  primary.sqlite.prepare("UPDATE airport_flights SET status='updated' WHERE scheduled_at>=?").run(day);
  primary.sqlite.prepare("DELETE FROM airport_passenger_forecast WHERE target_date=?").run(passenger);
  const corrected=await rehearseReaders(primary.db,readers,[today]);
  assert.equal(corrected.flights.changed,1);
  assert.equal(corrected.passengerForecast.changed,1);
  assert.equal(corrected.months,0);
  assert.equal(primary.db.usageSnapshot().rowsWritten,0);
});

test('manual weather processing has an independent, explicit operation and no copy permission', () => {
  assert.deepEqual(historyMode('workflow_dispatch','retire-weather'),{copy:false,retireWeather:true});
  assert.throws(()=>historyMode('schedule','retire-weather'),/INVALID_OPERATION/);
  const workflow = readFileSync('.github/workflows/distribute-history.yml','utf8');
  assert.match(workflow,/options: \[inspect, distribute, retire-weather, preview-extra, copy-extra\]/);
  assert.match(workflow,/default: inspect/);
  assert.match(workflow,/group: production-collector/);
  assert.doesNotMatch(workflow,/cron:/);
});

test('a retained weather day does not block moving the next expired date into its own store', async () => {
  const {primary,stores} = roleFixture();
  const archive=stores.weather;
  const now = new Date().toISOString().slice(0,10);
  const pinned=shiftKstDay(now,-42), next=shiftKstDay(now,-41);
  weather(primary.sqlite,'kept','T2',pinned+'T09:00:00+09:00');
  weather(primary.sqlite,'ready','T1',next+'T09:00:00+09:00');
  weather(primary.sqlite,'live','T1',now+'T09:00:00+09:00');
  await storeDay(primary.db,archive.db,'weather',shiftKstDay(pinned,15));
  archive.sqlite.exec("UPDATE airport_history_v1 SET saved_at='2020-01-01'");
  const candidate=await scheduledWeatherDay(primary.db,archive.db,now);
  assert.equal(candidate,next);
  assert.equal((await storeDay(primary.db,archive.db,'weather',now,'book',12000,candidate!)).moved,1);
  assert.equal(await scheduledWeatherDay(primary.db,archive.db,now),null);
  assert.deepEqual(primary.sqlite.prepare('SELECT id FROM weather_forecast ORDER BY id').all().map(x=>x.id),['kept','live']);
  assert.equal((await readHistory(archive.db,'weather',next))?.count,1);
});

test('weather catch-up skips more than eight retained dates without jumping to the cutoff or retrying a move', async () => {
  const primary = fixture(), archive = fixture();
  const now = new Date().toISOString().slice(0,10);
  const pending = shiftKstDay(now,-21), due = shiftKstDay(now,-15);
  for (let i=0; i<12; i++) {
    // Sparse copy-only days stay in primary. Empty days in between have no receipt.
    const day = shiftKstDay(now,-50+i*2);
    weather(primary.sqlite,'kept'+i,'T1',day+'T09:00:00+09:00');
    await storeDay(primary.db,archive.db,'weather',shiftKstDay(day,15));
  }
  archive.sqlite.exec("UPDATE airport_history_v1 SET saved_at='2020-01-01'");
  weather(primary.sqlite,'live','T1',now+'T09:00:00+09:00');
  assert.equal(await scheduledWeatherDay(primary.db,archive.db,now),null);
  weather(primary.sqlite,'pending','T1',pending+'T09:00:00+09:00');
  weather(primary.sqlite,'due','T1',due+'T09:00:00+09:00');
  const candidate = await scheduledWeatherDay(primary.db,archive.db,now);
  assert.equal(candidate,pending);
  assert.equal(primary.db.usageSnapshot().rowsWritten,0);
  const saved = await storeDay(primary.db,archive.db,'weather',now,'book',12000,candidate!);
  assert.equal(saved.moved,1);
  assert.equal(await scheduledWeatherDay(primary.db,archive.db,now),null);
  assert.equal(primary.sqlite.prepare("SELECT COUNT(*) AS n FROM weather_forecast WHERE id LIKE 'kept%'").get()?.n,12);
  assert.equal(await readHistory(archive.db,'weather',due),null);
  assert.equal(await scheduledWeatherDay(primary.db,archive.db,shiftKstDay(now,1)),due);
});

test('weather catch-up stops when the receipt list could be truncated or contains a wrong role', async () => {
  const primary = fixture(), archive = fixture();
  const now = new Date().toISOString().slice(0,10);
  for (const offset of [-24,-23,-22]) {
    const day = shiftKstDay(now,offset);
    weather(primary.sqlite,'retained'+offset,'T1',day+'T09:00:00+09:00');
    await storeDay(primary.db,archive.db,'weather',shiftKstDay(day,15));
  }
  archive.sqlite.exec("UPDATE airport_history_v1 SET saved_at='2020-01-01'");
  const written = archive.db.usageSnapshot().rowsWritten;
  const measured = archive.db.usageSnapshot.bind(archive.db);
  const initial = measured().rowsRead;
  // One read for the oldest receipt, one left to list two remaining keys.
  archive.db.usageSnapshot = () => ({...measured(),rowsRead:4998+measured().rowsRead-initial});
  await assert.rejects(scheduledWeatherDay(primary.db,archive.db,now), /HISTORY_BUDGET/);
  archive.db.usageSnapshot = measured;
  archive.sqlite.prepare("UPDATE airport_history_v1 SET role='flights' WHERE day=?").run(shiftKstDay(now,-22));
  await assert.rejects(scheduledWeatherDay(primary.db,archive.db,now), /HISTORY_INVALID_TARGET/);
  assert.equal(archive.db.usageSnapshot().rowsWritten,written);
  assert.equal(primary.db.usageSnapshot().rowsWritten,0);
});

test('backfill repairs a gap in either store without expanding the daily range or writing during selection', async () => {
  const {stores}=roleFixture();
  const first=shiftKstDay(today,-12);
  for (const role of ['flights','passengerForecast'] as const) {
    const target=stores[role].sqlite;
    target.exec('DELETE FROM airport_history_v1');
    const offset=role==='flights'?56:90;
    for (let i=0;i<=12;i++) {
      if (i===(role==='flights'?2:7)) continue;
      target.prepare('INSERT INTO airport_history_v1(day,role,saved_at) VALUES(?,?,?)')
        .run(shiftKstDay(today,-offset-i),role,first);
    }
  }
  const readers={flights:stores.flights.db,passengerForecast:stores.passengerForecast.db};
  const dates=await coverageDates(readers,today);
  assert.equal(dates.length,6);
  assert.equal(new Set(dates).size,6);
  for (const i of [2,7,13]) assert.ok(dates.includes(shiftKstDay(today,-i)));
  stores.flights.sqlite.prepare('INSERT INTO airport_history_v1(day,role,saved_at) VALUES(?,?,?)')
    .run(shiftKstDay(today,-58),'flights',today+'T01:00Z');
  assert.deepEqual(await coverageDates(readers,today),dates);
  assert.equal(readers.flights.usageSnapshot().rowsWritten+readers.passengerForecast.usageSnapshot().rowsWritten,0);
  await assert.rejects(coverageDates({ ...readers,passengerForecast:readers.flights },today),/INVALID_TARGET/);
});
