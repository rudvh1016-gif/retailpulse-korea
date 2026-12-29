import {isValidSummaryRefreshPayload} from '../lib/summary-refresh-policy.ts';
import assert from "node:assert/strict";
import { readdirSync, readFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import { summarizeLiveSummary, availabilityPeriod } from "../app/api/live/summary/route.ts";
import { readFlightsForDate } from '../app/api/live/flights/route.ts';
import { SUMMARY_CACHE_CONTROL, SUMMARY_NO_STORE } from "../lib/summary-cache-policy.ts";
import { CONTENT_API_ROBOTS_TAG } from "../lib/crawl-policy.ts";
import { kstDayBounds, kstDayOf, kstHourStartIsoOf, kstNowIsoOf, relateKstDay, shiftKstDay } from "../lib/kst.ts";

/**
 * Production, 2026-09-04: an uncached /api/live/summary took 3.5–4.2 s
 * (site-smoke run 33836136846) while a cache HIT took ~65 ms and the whole
 * path read ~2,500 indexed rows. The route was awaiting 18 D1 calls one
 * after another; each is a Worker → D1 round trip. This test pins the read
 * path to ONE round trip against a real SQLite schema, and proves the
 * isolation the old chain gave — a broken statement becomes an empty block,
 * never a degraded page — survives the batching.
 */

/** A D1 double over node:sqlite that counts Worker → D1 requests. */
class LocalD1Statement {
  values = [];
  constructor(database, sql, trips) { this.database = database; this.sql = sql; this.trips = trips; }
  bind(...values) { this.values = values; return this; }
  execute() { return this.database.prepare(this.sql).all(...this.values); }
  async all() {
    this.trips.push({ kind: "all", sql: this.sql.slice(0, 40) });
    return { success: true, results: this.execute(), meta: {} };
  }
}

class LocalD1Database {
  trips = [];
  constructor(database) { this.database = database; }
  prepare(sql) { return new LocalD1Statement(this.database, sql, this.trips); }
  async batch(statements) {
    this.trips.push({ kind: "batch", count: statements.length });
    // A D1 batch is atomic: any failing statement rejects the whole batch.
    const results = statements.map((statement) => statement.execute());
    return results.map((rows) => ({ success: true, results: rows, meta: {} }));
  }
}

const migrations = readdirSync("drizzle").filter((file) => file.endsWith(".sql")).sort().map((file) => join("drizzle", file));

function openDatabase(name) {
  const databasePath = join(tmpdir(), `rpk-summary-trips-${name}-${process.pid}.db`);
  const database = new DatabaseSync(databasePath);
  for (const file of migrations) database.exec(readFileSync(file, "utf8").replaceAll("--> statement-breakpoint", ""));
  return { database, databasePath };
}

const GENERATED_AT = "2026-09-04T04:15:34.979Z";

function clockFor(generatedAt = GENERATED_AT) {
  const kstToday = kstDayOf(generatedAt);
  return {
    generatedAt,
    now: Date.parse(generatedAt),
    kstNowIso: kstNowIsoOf(generatedAt),
    kstToday,
    kstHourStart: kstHourStartIsoOf(generatedAt),
    serviceDate: kstToday,
    dayRelation: relateKstDay(kstToday, kstToday),
    dayStartAt: kstDayBounds(kstToday).startAt,
  };
}

test('independent regional cache reads start together and still use one bounded D1 batch', async () => {
  const keys = [];
  let release;
  const gate = new Promise(resolve => {release = resolve;});
  const cache = {
    async match(key) { keys.push(new URL(key.url).pathname); await gate; },
    async put() {},
  };
  const {database,databasePath} = openDatabase("cache-wave");
  try {
    const client = new LocalD1Database(database);
    const read = summarizeLiveSummary(client,clockFor(),{includeSeoul:false,origin:"https://example.com",cache});
    await new Promise(resolve => setImmediate(resolve));
    const started = keys.length;
    release();
    assert.equal((await read).status,200);
    assert.equal(started,2);
    assert.equal(new Set(keys).size,2);
    assert.equal(client.trips.length,1);
  } finally { database.close(); unlinkSync(databasePath); }
});

function seed(database) {
  database.prepare(`INSERT INTO source_health (source_id, status, last_event_at, last_retrieved_at, schema_version, detail)
    VALUES ('SEOUL_CITYDATA_PPLTN', 'LIVE', '2026-09-04T12:40:00+09:00', '2026-09-04T04:11:05.638Z', 'v1', 'areas ok 3/3')`).run();
  database.prepare(`INSERT INTO seoul_realtime_area (id, source_id, record_origin, area, area_code, area_name, congestion_level,
    congestion_label, population_min, population_max, observed_at, retrieved_at, freshness, schema_version, quality_status, source_hash)
    VALUES ('r1', 'SEOUL_CITYDATA_PPLTN', 'LIVE', 'myeongdong', 'POI001', '명동', 3, '약간 붐빔', 23000, 25000,
      '2026-09-04T13:10:00+09:00', '2026-09-04T04:11:05.638Z', 'LIVE', 'v1', 'VALID', 'h1')`).run();

  const subwayInsert = database.prepare(`INSERT INTO seoul_subway_ridership (
    id, source_id, dataset_id, record_origin, area, reference_date,
    station_code, station_number, station_name, line_name,
    boarding_count, alighting_count, mapping_version, retrieved_at,
    schema_version, quality_status, source_hash
  ) VALUES (?, 'SEOUL_SUBWAY_RIDERSHIP', 'OA-22723', 'OFFICIAL_DAILY', 'myeongdong', ?,
    '0424', '424', '명동', '4호선', ?, ?, 'oa-22723-area-stations-2026-09-02-v1',
    '2026-09-04T00:00:00.000Z', 'seoul-subway-ridership-v1', 'VALID', ?)`);
  Array.from({ length: 29 }, (_, delta) => {
    const date = shiftKstDay("2026-09-03", -delta);
    const alighting = delta === 0 ? 1_124 : 1_000;
    subwayInsert.run(`subway-${date}`, date, alighting - 100, alighting, `hash-${date}`);
  });
}

test('A4 source failure and future clocks retain evidence without current winners or extra reads',async()=>{
  const {database,databasePath}=openDatabase('checkpoint-status');
  try{
    const at='2026-09-04T04:10:00.000Z';
    const health=database.prepare(`INSERT INTO source_health (source_id,status,last_event_at,last_retrieved_at,schema_version,detail) VALUES (?,?,?,?, 'v1','test')`);
    health.run('INCHEON_DEPARTURE_CONGESTION','LIVE',at,at);
    health.run('INCHEON_DEPARTURE_CONGESTION_T2','ERROR',at,at);
    const insert=database.prepare(`INSERT INTO airport_congestion (id,source_id,record_origin,terminal,zone,wait_time_minutes,waiting_count,observed_at,retrieved_at,freshness,schema_version,quality_status,source_hash) VALUES (?,?,'LIVE',?,?,?,100,?,?,'LIVE','v1','VALID',?)`);
    insert.run('t1','INCHEON_DEPARTURE_CONGESTION','T1','DG2_E',15,at,at,'h1');
    insert.run('t2','INCHEON_DEPARTURE_CONGESTION_T2','T2','DG1_A',60,at,at,'h2');
    const client=new LocalD1Database(database),body=await (await summarizeLiveSummary(client,clockFor())).json();
    assert.equal(client.trips.length,1);assert.equal(client.trips[0].count,29);
    assert.equal(body.airport.congestion.find(row=>row.terminal==='T1').collectionStatus,'LIVE');
    const failed=body.airport.congestion.find(row=>row.terminal==='T2');
    assert.equal(failed.collectionStatus,'FAILED');assert.equal(failed.freshness,'STALE');
    assert.equal(failed.waitTimeMinutes,60);assert.equal(failed.observedAt,at);
    assert.ok(body.airport.currentBusiestDepartureHallByTerminal.T1);
    assert.equal(body.airport.currentBusiestDepartureHallByTerminal.T2,undefined);
    const future='2026-09-04T04:16:00.000Z';
    database.prepare('UPDATE airport_congestion SET observed_at=? WHERE terminal=?').run(future,'T1');
    const second=new LocalD1Database(database),futureBody=await (await summarizeLiveSummary(second,clockFor())).json();
    assert.equal(second.trips.length,1);assert.equal(futureBody.airport.congestion.find(row=>row.terminal==='T1').collectionStatus,'UNKNOWN');
    assert.equal(futureBody.airport.currentBusiestDepartureHallByTerminal.T1,undefined);
    assert.equal(futureBody.airport.congestion.find(row=>row.terminal==='T1').observedAt,future);
  }finally{database.close();unlinkSync(databasePath);}
});

test("the whole summary read path is one D1 round trip, and the payload is a cacheable live summary", async () => {
  const { database, databasePath } = openDatabase("one-trip");
  try {
    seed(database);
    const client = new LocalD1Database(database);
    const response = await summarizeLiveSummary(client, clockFor());
    const body = await response.json();

    assert.equal(body.mode, "live-summary");
    assert.equal(client.trips.length, 1, `expected one D1 request, saw ${JSON.stringify(client.trips)}`);
    assert.equal(client.trips[0].kind, "batch");
    // 25 block statements + 3 month CTEs + 1 schedule-date range.
    // 2026-09-14: month-to-date added two of those block statements — this
    // month's range and the previous month's same span. They are bounded range
    // seeks that ride the SAME batch, which is the property this test exists to
    // hold: a new figure on the screen must not cost a new round trip.
    // 2026-09-29: the east/west departure-hall components add one indexed
    // statement to the same batch.
    assert.equal(client.trips[0].count, 29);
    assert.equal(body.holidays[0].source,'KASA_ANNUAL');
    assert.equal(body.holidays[0].retrievedAt,null);

    assert.equal(body.areas.myeongdong.realtime.congestionLabel, "약간 붐빔");
    assert.equal(body.areas.myeongdong.realtime.freshness, "LIVE");
    assert.equal(body.areas.myeongdong.subwayRidership.referenceDate, "2026-09-03");
    assert.equal(body.areas.myeongdong.subwayRidership.alightingCount, 1_124);
    assert.equal(body.areas.myeongdong.subwayRidership.trend.previousDay.changeTenthsPercent, 124);
    assert.equal(body.areas.myeongdong.subwayRidership.trend.sameWeekdayLastWeek.changeTenthsPercent, 124);
    assert.equal(body.areas.myeongdong.subwayRidership.trend.recentSevenDayAverage.changeTenthsPercent, 124);
    assert.equal(body.areas.myeongdong.subwayRidership.trend.fourWeekSameWeekdayAverage.changeTenthsPercent, 124);
    assert.deepEqual(body.dateAvailability.seoulObserved, ["2026-09-04"], "the per-day probes still feed the picker");
    assert.deepEqual(body.dateAvailability.airportFlights, []);
    assert.equal(response.headers.get("cache-control"), SUMMARY_CACHE_CONTROL,
      "real area data from the batched path is admitted to the edge cache exactly as before");
  } finally {
    database.close();
    unlinkSync(databasePath);
  }
});

test("a broken statement is explicit degraded data, never cached as absence, and retries stay within 50 statements", async () => {
  const { database, databasePath } = openDatabase("isolated");
  try {
    seed(database);
    // Simulate one table the migration set no longer matches. The batch is
    // atomic, so it rejects as a whole; the fallback must recover every other
    // block on its own rather than answering degraded.
    database.exec("DROP TABLE tourism_events");
    const client = new LocalD1Database(database);
    const response = await summarizeLiveSummary(client, clockFor());
    const body = await response.json();

    assert.equal(body.mode, "degraded", "a failed read must not masquerade as an absent source");
    assert.deepEqual(body.areas.myeongdong.events, []);
    assert.equal(body.areas.myeongdong.realtime.congestionLabel, "약간 붐빔");
    assert.equal(response.headers.get("cache-control"), SUMMARY_NO_STORE);
    assert.equal(body.readStatus.status,'DEGRADED');
    assert.ok(body.readStatus.failedGroups.includes('eventRows'));
    assert.ok(body.readStatus.skippedGroups.length>0);
    assert.equal(body.readStatus.statementsAttempted,50);
    assert.equal(client.trips.reduce((n,trip)=>n+(trip.kind==='batch'?trip.count:1),0),50);
    const withStandby=new LocalD1Database(database);
    const reserved=[];
    const standby=await summarizeLiveSummary(withStandby,clockFor(),{includeSeoul:true,readA4Shard:async terminal=>{
      reserved.push(terminal);
      return {state:'ok',rows:[]};
    }});
    assert.deepEqual(reserved.sort(),['T1','T2']);
    assert.equal((await standby.json()).readStatus.statementsAttempted,46);
    assert.equal(response.headers.get("x-robots-tag"), CONTENT_API_ROBOTS_TAG,
      "robots.txt lets crawlers fetch this so pages render; the tag keeps the JSON itself out of results");

    assert.equal(client.trips[0].kind, "batch", "the single batch is tried first");
    // Then one concurrent wave: one request per group, not the old serial chain.
    // 26 groups since month-to-date added its own (2026-09-14); the property
    // being held is that the fallback stays ONE wave, not that it never grows.
    assert.ok(client.trips.length <= 1 + 21);
  } finally {
    database.close();
    unlinkSync(databasePath);
  }
});

test('month availability reaches held past and future dates with bounded indexed probes and explicit source checks', async t => {
  const {database,databasePath}=openDatabase('availability-month');
  try {
    seed(database);
    database.exec(`INSERT INTO seoul_realtime_area SELECT 'old-month', source_id, record_origin, area, area_code, area_name, congestion_level, congestion_label, population_min, population_max, '2026-07-01T13:10:00+09:00', retrieved_at, freshness, schema_version, quality_status, 'old-month-hash' FROM seoul_realtime_area WHERE id='r1'`);
    const schedule=JSON.stringify([{physicalFlightId:'KE1',terminal:'T2',operatingFlight:'KE1',scheduledTime:'08:00'}]);
    database.prepare('INSERT INTO airport_departure_schedule VALUES (?,?,?)').run('2026-09-20',schedule,'2026-09-04T04:00:00Z');
    database.prepare(`INSERT INTO source_health (source_id,status,last_retrieved_at,schema_version,detail) VALUES ('INCHEON_FLIGHT_DETAIL','LIVE','2026-09-04T04:00:00Z','v1','complete')`).run();
    const client=new LocalD1Database(database),prepared=[];
    const prepare=client.prepare.bind(client);client.prepare=sql=>{const s=prepare(sql);prepared.push(s);return s;};
    const body=await (await summarizeLiveSummary(client,{...clockFor(),availabilityMonth:'2026-07'})).json();
    assert.deepEqual(body.dateAvailability.seoulObserved,['2026-07-01']);
    assert.equal(body.dateAvailability.month,'2026-07');
    assert.equal(body.dateAvailability.startDate,'2026-07-01');
    assert.equal(body.dateAvailability.endDate,'2026-07-31');
    assert.equal(body.dateAvailability.checkedAt.airportFlights,'2026-09-04T04:00:00Z');
    assert.equal(client.trips.length,1);
    assert.equal(client.trips[0].count,29);
    assert.ok(client.trips[0].count<=50,'one batch must also stay within the Free invocation query limit');
    const probes=prepared.filter(s=>s.sql.startsWith('WITH requested_days'));
    assert.equal(probes.length,3);
    for(const s of probes) {
      const plans=database.prepare(`EXPLAIN QUERY PLAN ${s.sql}`).all(...s.values).map(r=>r.detail).join('\n');
      assert.match(plans,/SEARCH .*USING/);
      assert.doesNotMatch(plans,/SCAN (airport_flights|airport_passenger_forecast|seoul_realtime_area)/);
      assert.ok(s.values.length<=62,'at most two binds for each of 31 dates');
      assert.ok(s.execute().length<=31);
    }
    const future=await (await summarizeLiveSummary(new LocalD1Database(database),{...clockFor(),serviceDate:'2026-09-20',dayRelation:'FUTURE',dayStartAt:'2026-09-20T00:00:00+09:00'})).json();
    assert.deepEqual(future.dateAvailability.airportDepartureSchedule,['2026-09-20']);
    assert.equal(future.airport.scheduledBriefing.basis,'OFFICIAL_DEPARTURE_SCHEDULE');
    assert.equal(future.airport.scheduledBriefing.ranking.all.totalFlights,1);
    assert.equal(future.airport.departuresTrackedToday,null);
    assert.equal(future.airport.todayExpectedPassengersTotal,null);
    assert.deepEqual(future.airport.congestion,[]);
    assert.equal(future.airport.remainingExpectedPassengers,null);
    t.diagnostic('INTERNAL_ESTIMATE: largest month uses 29 statements vs old 88, 1 D1 round trip; 3 bounded VALUES CTEs return <=31 rows/source, use <=62 binds/query; schedule query <=31 rows. Only fixed month CTE rows are scanned; source history uses indexes. Billed D1 rows/CPU require production meta.');
  } finally {database.close();unlinkSync(databasePath);}
});

test('availability validates months and keeps leap years bounded',()=>{
  assert.deepEqual(availabilityPeriod('2024-02','2026-09-04'),{month:'2024-02',startDate:'2024-02-01',endDate:'2024-02-29'});
  for(const invalid of ['2026-13','2026-00','2026-1','2026-09-01',"2026-09' OR 1=1",'garbage']) assert.equal(availabilityPeriod(invalid,'2026-09-04').month,'2026-09');
});

test('flight board reads only the selected recorded day through a date index', async()=>{
  const {database,databasePath}=openDatabase('flight-day');
  try {
    const insert=database.prepare(`INSERT INTO airport_flights
      (id,source_id,record_origin,direction,flight_number,terminal,gate,status,scheduled_at,event_at,retrieved_at,freshness,schema_version,quality_status,source_hash,physical_flight_id)
      VALUES (?,'INCHEON_FLIGHT_DETAIL','LIVE','departure',?,'T2','250','on_time',?,?,'2026-09-04T04:00:00Z','LIVE','v1','VALID',?,?)`);
    for(const [id,date] of [['KE1','2026-08-01'],['KE2','2026-09-04']]) insert.run(id,id,`${date}T08:00:00+09:00`,`${date}T08:00:00+09:00`,id,id);
    database.exec(`INSERT INTO airport_congestion (id,source_id,record_origin,terminal,zone,wait_time_minutes,waiting_count,observed_at,retrieved_at,freshness,schema_version,quality_status,source_hash)
      VALUES ('current','INCHEON_CONGESTION','LIVE','T2','1',10,100,'2026-09-04T13:00:00+09:00','2026-09-04T04:00:00Z','LIVE','v1','VALID','congestion')`);
    const client=new LocalD1Database(database),prepared=[];
    const prepare=client.prepare.bind(client);client.prepare=sql=>{const s=prepare(sql);prepared.push(s);return s;};
    const body=await readFlightsForDate(client,'2026-08-01','2026-09-04');
    assert.equal(body.basis,'COLLECTED_FLIGHT_RECORDS');assert.deepEqual(body.flights.map(r=>r.flightNumber),['KE1']);
    assert.deepEqual(prepared[0].values,['2026-08-01','2026-08-02']);
    const plan=database.prepare(`EXPLAIN QUERY PLAN ${prepared[0].sql}`).all(...prepared[0].values).map(r=>r.detail).join('\n');
    assert.match(plan,/SEARCH airport_flights USING INDEX/);assert.doesNotMatch(plan,/SCAN airport_flights/);
    const past=await (await summarizeLiveSummary(client,{...clockFor(),serviceDate:'2026-08-01',dayRelation:'PAST',dayStartAt:'2026-08-01T00:00:00+09:00'})).json();
    assert.equal(past.airport.departuresTrackedToday,1);
    assert.deepEqual(past.airport.congestion,[]);
    assert.deepEqual(past.airport.scheduled,[]);
    assert.equal(past.airport.remainingExpectedPassengers,null);
    const missing=await (await summarizeLiveSummary(client,{...clockFor(),serviceDate:'2026-08-02',dayRelation:'PAST',dayStartAt:'2026-08-02T00:00:00+09:00'})).json();
    assert.equal(missing.airport.departuresTrackedToday,null);
    assert.deepEqual((await readFlightsForDate(client,'2026-08-02','2026-09-04')).flights,[]);
  } finally {database.close();unlinkSync(databasePath);}
});

test("an empty database is still a well-formed live summary that the cache refuses", async () => {
  const { database, databasePath } = openDatabase("empty");
  try {
    const client = new LocalD1Database(database);
    const response = await summarizeLiveSummary(client, clockFor());
    const body = await response.json();
    assert.equal(body.mode, "live-summary");
    assert.deepEqual(body.sources, []);
    assert.equal(response.headers.get("cache-control"), SUMMARY_NO_STORE,
      "no evidence of data means no-store, exactly as before the batching");
    assert.equal(response.headers.get("x-robots-tag"), CONTENT_API_ROBOTS_TAG);
    assert.equal(client.trips.length, 1);
  } finally {
    database.close();
    unlinkSync(databasePath);
  }
});


test("population comparisons require exact local time, source, schema and valid quality", async () => {
  const { database, databasePath } = openDatabase("comparisons");
  try {
    seed(database);
    database.exec(`INSERT INTO seoul_realtime_area SELECT 'baseline', source_id, record_origin, area, area_code, area_name, congestion_level, congestion_label, 10000, 10000, '2026-08-28T13:10:00+09:00', retrieved_at, freshness, schema_version, quality_status, 'baseline-hash' FROM seoul_realtime_area WHERE id='r1'`);
    const read = async () => (await (await summarizeLiveSummary(new LocalD1Database(database), clockFor())).json()).areas.myeongdong.realtime.comparisons;
    let changes = await read();
    assert.ok(Math.abs(changes[7].minPercent - 130) < 0.0001);
    assert.equal(changes[28], null);
    for (const [column, value, original] of [["schema_version", "different", "v1"], ["source_id", "other", "SEOUL_CITYDATA_PPLTN"], ["quality_status", "INVALID", "VALID"], ["observed_at", "2026-08-28T13:15:00+09:00", "2026-08-28T13:10:00+09:00"]]) {
      database.prepare(`UPDATE seoul_realtime_area SET ${column}=? WHERE id='baseline'`).run(value);
      assert.equal((await read())[7], null, column);
      database.prepare(`UPDATE seoul_realtime_area SET ${column}=? WHERE id='baseline'`).run(original);
    }
  } finally { database.close(); unlinkSync(databasePath); }
});

test('selected dates never reuse the latest Seoul realtime population as yesterday or tomorrow', async () => {
  const {database,databasePath}=openDatabase('selected-seoul');
  try {
    seed(database);
    for(const serviceDate of ['2026-09-03','2026-09-05']) {
      const clock={...clockFor(),serviceDate,dayRelation:serviceDate<'2026-09-04'?'PAST':'FUTURE',dayStartAt:`${serviceDate}T00:00:00+09:00`};
      const body=await (await summarizeLiveSummary(new LocalD1Database(database),clock)).json();
      for(const area of ['myeongdong','hongdae','seongsu']) {
        assert.equal(body.areas[area].realtime,null);
        assert.deepEqual(body.areas[area].observedSeries,[]);
      }
    }
  } finally {database.close();unlinkSync(databasePath);}
});

test('stored recent observations reach the existing chart with their original ranges and times', async () => {
  const {database,databasePath}=openDatabase('observed-series');
  try {
    seed(database);
    database.exec(`INSERT INTO seoul_realtime_area SELECT 'earlier', source_id, record_origin, area, area_code, area_name, congestion_level, congestion_label, 21000, 24000, '2026-09-04T12:55:00+09:00', retrieved_at, freshness, schema_version, quality_status, 'earlier-hash' FROM seoul_realtime_area WHERE id='r1'`);
    for(const [id,column,value,at] of [
      ['wrong-schema','schema_version','other','12:56'],
      ['wrong-zone','area_code','other','12:57'],
      ['invalid','quality_status','INVALID','12:58'],
      ['wrong-source','source_id','other','12:59'],
      ['forecast-row','record_origin','FORECAST','13:00'],
      ['old-day','observed_at','2026-09-03T13:10:00+09:00','13:01'],
    ]) {
      database.exec(`INSERT INTO seoul_realtime_area SELECT '${id}', source_id, record_origin, area, area_code, area_name, congestion_level, congestion_label, 1, 2, '2026-09-04T${at}:00+09:00', retrieved_at, freshness, schema_version, quality_status, '${id}' FROM seoul_realtime_area WHERE id='r1'`);
      database.prepare(`UPDATE seoul_realtime_area SET ${column}=? WHERE id=?`).run(value,id);
    }
    const body=await (await summarizeLiveSummary(new LocalD1Database(database),clockFor())).json();
    assert.deepEqual(body.areas.myeongdong.observedSeries.map(row=>[row.observedAt,row.populationMin,row.populationMax]),[
      ['2026-09-04T12:55:00+09:00',21000,24000],
      ['2026-09-04T13:10:00+09:00',23000,25000],
    ]);
  } finally {database.close();unlinkSync(databasePath);}
});

test('observation history uses indexed six-hour bounds, caps rows, and never adds a D1 round trip', async () => {
  const {database,databasePath}=openDatabase('observed-cap');
  try {
    seed(database);
    const insert=database.prepare(`INSERT INTO seoul_realtime_area SELECT ?, source_id, record_origin, area, area_code, area_name, congestion_level, congestion_label, population_min, population_max, ?, retrieved_at, freshness, schema_version, quality_status, ? FROM seoul_realtime_area WHERE id='r1'`);
    for(let i=1;i<=90;i++) insert.run(`history-${i}`,kstNowIsoOf(new Date(Date.parse('2026-09-04T04:10:00Z')-i*300000).toISOString()),`h-${i}`);
    insert.run('future','2026-09-04T13:20:00+09:00','future-hash');
    const client=new LocalD1Database(database), prepared=[];
    const prepare=client.prepare.bind(client);
    client.prepare=sql=>{const statement=prepare(sql);prepared.push(statement);return statement;};
    const body=await (await summarizeLiveSummary(client,clockFor('2026-09-04T04:10:00Z'))).json();
    const rows=body.areas.myeongdong.observedSeries;
    assert.equal(rows.length,73);
    assert.equal(rows[0].observedAt,'2026-09-04T07:10:00+09:00');
    assert.equal(rows.at(-1).observedAt,'2026-09-04T13:10:00+09:00');
    assert.equal(client.trips.length,1);
    const history=prepared.find(statement=>statement.sql.includes('ORDER BY observed_at DESC LIMIT 73'));
    const plan=database.prepare(`EXPLAIN QUERY PLAN ${history.sql}`).all(...history.values).map(row=>row.detail).join('\n');
    assert.equal((plan.match(/SEARCH seoul_realtime_area USING INDEX seoul_realtime_area_(?:area_observed_idx|observed_unique)/g)??[]).length,4,plan);
    assert.doesNotMatch(plan,/SCAN seoul_realtime_area/);
  } finally {database.close();unlinkSync(databasePath);}
});

test("a day with no collected flight is never compared as -100% against a past day", async () => {
  const { database, databasePath } = openDatabase("no-false-minus-100");
  try {
    seed(database);
    const columns = database.prepare("PRAGMA table_info(airport_flights)").all();
    const insert = database.prepare(`INSERT INTO airport_flights (${columns.map((c) => c.name).join(",")}) VALUES (${columns.map(() => "?").join(",")})`);
    const flight = (id, scheduledAt) => insert.run(...columns.map((column) => {
      if (column.name === "id") return id;
      if (column.name === "scheduled_at") return scheduledAt;
      if (column.name === "direction") return "departure";
      if (column.name === "terminal") return "T1";
      if (column.name === "physical_flight_id") return id;
      if (column.name === "flight_number") return id.toUpperCase();
      return /INT|REAL|NUM/i.test(column.type) ? 0 : `${column.name}`;
    }));
    const base = clockFor();
    // Three collected departures a week earlier, so a comparison would have a baseline.
    for (const n of [1, 2, 3]) flight(`past${n}`, `${shiftKstDay(base.kstToday, -7)}T0${n + 5}:00:00+09:00`);
    const summaryFor = async (clock) => (await (await summarizeLiveSummary(new LocalD1Database(database), clock)).json()).airport.periodComparisons.all[7];

    // Tomorrow: nothing is collected for a future day.
    const tomorrow = shiftKstDay(base.kstToday, 1);
    const future = await summaryFor({ ...base, serviceDate: tomorrow, dayRelation: "FUTURE", dayStartAt: kstDayBounds(tomorrow).startAt });
    assert.equal(future.flightRecords, null, "a future day has no collected flights to compare");
    assert.equal(future.composition, null);

    // Today before the first scan: same.
    const beforeScan = await summaryFor(base);
    assert.equal(beforeScan.flightRecords, null, "today before its first scan is not zero flights");

    // Once flights are collected the comparison is back.
    for (const n of [1, 2]) flight(`today${n}`, `${base.kstToday}T0${n + 5}:00:00+09:00`);
    const afterScan = await summaryFor(base);
    assert.ok(afterScan.flightRecords, "with collected flights the comparison returns");
    assert.ok(afterScan.flightRecords.minPercent > -100, "2 of 3 is a real change, not -100%");
  } finally {
    database.close();
    unlinkSync(databasePath);
  }
});

test('a selected past Seoul day returns its own retained observations and baseline, never today', async () => {
  const database = new DatabaseSync(':memory:');
  try {
    for (const file of migrations) database.exec(readFileSync(file, 'utf8').replaceAll('--> statement-breakpoint', ''));
    const insert = database.prepare(`INSERT INTO seoul_realtime_area
      (id,source_id,record_origin,area,area_code,area_name,congestion_level,congestion_label,population_min,population_max,observed_at,retrieved_at,freshness,schema_version,quality_status,source_hash)
      VALUES (?,?,'LIVE','seongsu','POI068','성수',1,'여유',?,?,?,'2026-10-09T00:00:00Z','LIVE','seoul-realtime-v1',?,?)`);
    for (const [id,at,min,max,quality,source] of [
      ['baseline','2026-10-01T23:50:00+09:00',1000,1500,'VALID','SEOUL_CITYDATA_PPLTN'],
      ['early','2026-10-08T09:00:00+09:00',10000,12000,'VALID','SEOUL_CITYDATA_PPLTN'],
      ['last','2026-10-08T23:50:00+09:00',0,500,'VALID','SEOUL_CITYDATA_PPLTN'],
      ['invalid','2026-10-08T23:55:00+09:00',100,200,'INVALID','SEOUL_CITYDATA_PPLTN'],
      ['other-source','2026-10-08T23:59:00+09:00',100,200,'VALID','OTHER_SOURCE'],
      ['midnight','2026-10-09T00:00:00+09:00',30000,40000,'VALID','SEOUL_CITYDATA_PPLTN'],
      ['now','2026-10-09T09:00:00+09:00',60000,70000,'VALID','SEOUL_CITYDATA_PPLTN'],
    ]) insert.run(id,source,min,max,at,quality,id);
    const client=new LocalD1Database(database),prepared=[];
    const prepare=client.prepare.bind(client);client.prepare=sql=>{const statement=prepare(sql);prepared.push(statement);return statement;};
    const clock={...clockFor('2026-10-09T00:30:00Z'),serviceDate:'2026-10-08',dayRelation:'PAST',dayStartAt:'2026-10-08T00:00:00+09:00'};
    const body=await (await summarizeLiveSummary(client,clock)).json();
    const seongsu=body.areas.seongsu;
    assert.equal(body.serviceDateKst,'2026-10-08');
    assert.equal(seongsu.realtime.observedAt,'2026-10-08T23:50:00+09:00');
    assert.equal(seongsu.realtime.populationMin,0);assert.equal(seongsu.realtime.populationMax,500);
    assert.equal(seongsu.realtime.freshness,'STALE');
    assert.equal(seongsu.realtime.comparisons['7'].baselineAt,'2026-10-01T23:50:00+09:00');
    assert.deepEqual(seongsu.observedSeries.map(row=>row.observedAt),['2026-10-08T09:00:00+09:00','2026-10-08T23:50:00+09:00']);
    assert.deepEqual(seongsu.realtimeForecast,[]);
    assert.equal(client.trips.length,1);assert.equal(client.trips[0].kind,'batch');assert.ok(client.trips[0].count<50);
    const queries=prepared.filter(s=>s.sql.includes('FROM seoul_realtime_area')&&s.sql.includes('ORDER BY observed_at DESC LIMIT'));
    for(const statement of queries){
      const plan=database.prepare('EXPLAIN QUERY PLAN '+statement.sql).all(...statement.values).map(row=>row.detail).join('\n');
      assert.match(plan,/SEARCH seoul_realtime_area USING INDEX/);assert.doesNotMatch(plan,/SCAN seoul_realtime_area/);
    }
    const today=await (await summarizeLiveSummary(new LocalD1Database(database),clockFor('2026-10-09T00:30:00Z'))).json();
    assert.equal(today.areas.seongsu.realtime.observedAt,'2026-10-09T09:00:00+09:00');
    assert.deepEqual(today.areas.seongsu.observedSeries.map(row=>row.observedAt),['2026-10-09T09:00:00+09:00']);
    const missing=await (await summarizeLiveSummary(new LocalD1Database(database),{...clock,serviceDate:'2026-10-07',dayStartAt:'2026-10-07T00:00:00+09:00'})).json();
    assert.equal(missing.areas.seongsu.realtime,null);assert.deepEqual(missing.areas.seongsu.observedSeries,[]);
    const future=await (await summarizeLiveSummary(new LocalD1Database(database),{...clock,serviceDate:'2026-10-10',dayStartAt:'2026-10-10T00:00:00+09:00',dayRelation:'FUTURE'})).json();
    assert.equal(future.areas.seongsu.realtime,null);assert.deepEqual(future.areas.seongsu.observedSeries,[]);
  } finally { database.close(); }
});
test('future selections skip both unused raw flight history scans; present and past keep them',async()=>{
 const {database,databasePath}=openDatabase('unused-future-history');
 try {
  seed(database);
  for(const delta of [-1,0,1,7]){
   const clock=clockFor(),serviceDate=shiftKstDay(clock.kstToday,delta);
   Object.assign(clock,{serviceDate,dayRelation:relateKstDay(serviceDate,clock.kstToday),dayStartAt:kstDayBounds(serviceDate).startAt});
   const client=new LocalD1Database(database),prepared=[];
   const prepare=client.prepare.bind(client);
   client.prepare=sql=>{prepared.push(sql);return prepare(sql);};
   const response=await summarizeLiveSummary(client,clock),body=await response.json();
   const counts=prepared.filter(sql=>sql.includes('AS baselineDate'));
   assert.equal(counts.length,delta>0?0:2);
   assert.equal(client.trips.length,1);
   if(delta>0)for(const scope of ['all','T1','T2'])for(const days of [7,28])assert.equal(body.airport.periodComparisons[scope][days].flightRecords,null);
   assert.equal(body.readStatus.status,'COMPLETE');
  }
 } finally {database.close();unlinkSync(databasePath);}
});

test('default-off A4 shard reader keeps per-terminal isolation and unrelated summary evidence',async()=>{
 const {database,databasePath}=openDatabase('a4-overflow-shadow');
 try{
  seed(database);
  const {normalizeAirportCongestionT2}=await import('../lib/source-adapters');
  const client=new LocalD1Database(database);
  const prev='2026-09-04T04:09:00.000Z', at='2026-09-04T13:10:00+09:00', got='2026-09-04T04:11:00.000Z';
  const health=database.prepare("INSERT INTO source_health (source_id,status,last_event_at,last_retrieved_at,schema_version,detail) VALUES (?, 'LIVE', ?, ?, 'v1', 'fixture')");
  health.run('INCHEON_DEPARTURE_CONGESTION',prev,prev);
  health.run('INCHEON_DEPARTURE_CONGESTION_T2',at,got);
  database.prepare("INSERT INTO airport_congestion (id,source_id,record_origin,terminal,zone,wait_time_minutes,waiting_count,observed_at,retrieved_at,freshness,schema_version,quality_status,source_hash) VALUES ('last-good','INCHEON_DEPARTURE_CONGESTION','LIVE','T1','DG2_E',15,100,?,?,'LIVE','v1','VALID','h1')").run(prev,prev);
  const row=await normalizeAirportCongestionT2({terminalId:'P03',gateId:'DG2_A',waitTime:'60+',waitLength:'12',occurtime:at},got);
  const scope={includeSeoul:true,readA4Shard:async terminal=>terminal==='T2'?{state:'ok',rows:[row]}:{state:'error'}};
  const response=await summarizeLiveSummary(client,clockFor(),scope);
  const body=await response.json();
  assert.equal(body.mode,'live-summary');
  assert.equal(body.readStatus.status,'DEGRADED');
  assert.equal(response.headers.get('cache-control'),SUMMARY_NO_STORE);
  assert.equal(isValidSummaryRefreshPayload(body,null),true);
  assert.equal(client.trips.length,1);
  assert.deepEqual(body.readStatus.failedGroups,['congestionRows']);
  assert.ok(body.areas.myeongdong);
  const t1=body.airport.congestion.find(x=>x.terminal==='T1'),t2=body.airport.congestion.find(x=>x.terminal==='T2');
  assert.equal(t1.collectionStatus,'UNKNOWN');
  assert.equal(t1.freshness,'STALE');
  assert.equal(t2.collectionStatus,'LIVE');
  assert.equal(t2.waitTimeMinutes,null);
  assert.equal(t2.waitTimeRaw,'60+');
  assert.equal(body.airport.currentBusiestDepartureHallByTerminal.T1,undefined);
  database.prepare("UPDATE source_health SET status='ERROR' WHERE source_id='INCHEON_DEPARTURE_CONGESTION'").run();
  const withFailure=await (await summarizeLiveSummary(client,clockFor(),scope)).json();
  assert.equal(withFailure.airport.congestion.find(x=>x.terminal==='T1').collectionStatus,'FAILED');
  assert.equal(isValidSummaryRefreshPayload(withFailure,null),true);
  database.exec('DROP TABLE airport_flights');
  const critical=await summarizeLiveSummary(client,clockFor(),scope);
  const criticalBody=await critical.json();
  assert.equal(criticalBody.mode,'degraded');
  assert.equal(isValidSummaryRefreshPayload(criticalBody,null),false);
  assert.equal(critical.headers.get('cache-control'),SUMMARY_NO_STORE);
 }finally{database.close();unlinkSync(databasePath);}
});

test("regional history saves both baselines and past MTD, never the selected day's data", async () => {
  const {database,databasePath} = openDatabase("regional-history");
  try {
    const clock = clockFor();
    const indexes = database.prepare("PRAGMA index_list(airport_flights)").all();
    assert.ok(indexes.some(i => i.name === "airport_flights_physical_unique" && i.unique === 1));
    const flights = database.prepare(`INSERT INTO airport_flights
      (id,source_id,record_origin,direction,flight_number,terminal,gate,status,scheduled_at,event_at,retrieved_at,freshness,schema_version,quality_status,source_hash,physical_flight_id)
      VALUES (?,'INCHEON_FLIGHT_DETAIL','LIVE','departure',?,?,'250','on_time',?,?,?,'LIVE','v1','VALID',?,?)`);
    const forecasts = database.prepare(`INSERT INTO airport_passenger_forecast
      (id,source_id,record_origin,terminal,direction,zone,is_aggregate,target_date,time_band_raw,target_start_at,target_end_at,
       expected_passengers,retrieved_at,schema_version,quality_status,source_hash)
      VALUES (?,'INCHEON_PASSENGER_FORECAST','LIVE',?,'departure','ALL',1,?,'00-24',?,?,10,?,'v1','VALID',?)`);
    for (const terminal of ["T1","T2","Concourse"]) {
      for (const offset of [0,-7,-28]) {
        const day = shiftKstDay(clock.serviceDate,offset), id = terminal + day;
        const at = day+"T08:00:00+09:00";
        flights.run(id,id,terminal,at,at,GENERATED_AT,id,id);
      }
      if (terminal === "Concourse") continue;
      for (const month of ["08","09"]) for (const d of [1,2,3,4]) {
        const day = "2026-"+month+"-0"+d, id = terminal+day;
        forecasts.run(id,terminal,day,day+"T00:00:00+09:00",shiftKstDay(day,1)+"T00:00:00+09:00",GENERATED_AT,id);
      }
    }
    const client = new LocalD1Database(database);
    // D1 returns JSON objects. node:sqlite gives each row a null prototype.
    const batch = client.batch.bind(client);
    client.batch = async statements => JSON.parse(JSON.stringify(await batch(statements)));
    const entries = new Map();
    const cache = {
      async match(key) {return entries.get(key.url)?.clone();},
      async put(key,response) {entries.set(key.url,response);},
    };
    const scope = {includeSeoul:false,origin:"https://example.com/api/live/summary?ignored=1",cache};
    const read = async (time=clock,options=scope) => (await summarizeLiveSummary(client,time,options)).json();
    const ref = await read(clock,{includeSeoul:false});
    const cold = await read();
    assert.deepEqual(cold,ref);
    assert.equal(entries.size,1);
    const [key,value] = [...entries][0];
    const stored = await value.clone().json();
    assert.equal(stored.flights.length,6);
    assert.equal(cold.airport.periodComparisons.all[7].flightRecords.baselineMin,3);
    assert.equal(cold.airport.periodComparisons.T1[7].flightRecords.baselineMin,1);
    assert.equal(stored.totals[clock.serviceDate],undefined);
    assert.equal(Object.keys(stored.totals).length,7);
    assert.equal(cold.airport.monthToDate.all.current.total,80);
    const warm = await read();
    assert.equal(warm.readStatus.statementsAttempted,cold.readStatus.statementsAttempted-3);
    assert.deepEqual({...warm,readStatus:cold.readStatus},cold);
    database.exec("UPDATE airport_passenger_forecast SET expected_passengers=25 WHERE target_date='2026-09-04'");
    const updated = await read();
    assert.equal(updated.airport.monthToDate.all.current.total,110);
    assert.equal(updated.airport.monthToDate.all.previous.total,80);
    assert.equal(updated.airport.todayExpectedPassengersTotal,50);
    assert.equal((await read({...clock,now:clock.now+3600000})).readStatus.statementsAttempted,cold.readStatus.statementsAttempted);
    const yesterday = {...clock,dayRelation:"PAST",serviceDate:"2026-09-03",dayStartAt:"2026-09-03T00:00:00+09:00"};
    assert.deepEqual(await read(yesterday),await read(yesterday,{includeSeoul:false}));
    entries.set(key,Response.json({...stored,day:"2026-09-03"}));
    assert.equal((await read()).readStatus.statementsAttempted,cold.readStatus.statementsAttempted);
    entries.set(key,Response.json({...stored,totals:{},flights:stored.flights.slice(0,3)}));
    assert.equal((await read()).readStatus.statementsAttempted,cold.readStatus.statementsAttempted);
    const brokenCache = {
      async match(){throw new Error("regional miss");},
      async put(){throw new Error("unavailable");},
    };
    assert.deepEqual(await read(clock,{...scope,cache:brokenCache}),await read(clock,{includeSeoul:false}));
    entries.clear();
    database.exec("DELETE FROM airport_passenger_forecast WHERE target_date='2026-08-01' AND terminal='T1'");
    assert.equal((await read()).airport.monthToDate.all.previous.total,null);
    assert.equal((await entries.get(key).clone().json()).totals,undefined);
    assert.equal((await read()).airport.monthToDate.T1.previous.total,null);
    entries.clear();
    database.exec("DROP TABLE airport_flights");
    assert.equal((await read()).readStatus.status,"DEGRADED");
    assert.equal(entries.size,0);
  } finally {database.close();unlinkSync(databasePath);}
});

test('standby publication reuses the same bounded query and never replaces official flights',async()=>{
  const {database,databasePath}=openDatabase('standby-summary');
  try {
    seed(database);
    const read=async()=>{
      const client=new LocalD1Database(database);
      const response=await (await summarizeLiveSummary(client,clockFor())).json();
      assert.equal(client.trips.length,1);
      return response.airport;
    };
    const day=clockFor().serviceDate, at='2026-09-04T04:00:00Z';
    database.prepare('INSERT INTO airport_departure_schedule VALUES (?,?,?)').run(day,
      JSON.stringify([{physicalFlightId:'KE1',terminal:'T2',operatingFlight:'KE1',scheduledTime:'08:00'}]),at);
    const before=await read();
    assert.equal(before.scheduledBriefing.basis,'OFFICIAL_DEPARTURE_SCHEDULE');
    assert.equal(before.standbySchedule,undefined);
    database.prepare(`INSERT INTO airport_scheduled_flights
      (physical_schedule_id,source_id,season,valid_from,valid_to,weekdays,flight_number,terminal,scheduled_time,
       retrieved_at,schema_version,quality_status,source_hash)
      VALUES ('partial','INCHEON_SCHEDULED_DUTY_FREE','summer',?,?,'["FRI"]','OZ123','T1','09:15',?,'airport-schedule-v1','VALID',?)`)
      .run(day,day,at,'a'.repeat(64));
    const after=await read();
    assert.deepEqual(after.scheduledBriefing,before.scheduledBriefing);
    assert.deepEqual(after.scheduled,before.scheduled);
    assert.equal(after.standbySchedule.scheduled[0].firstTime,'09:15');
    assert.equal(after.standbySchedule.scheduled[0].terminal,'T1');
    database.prepare('DELETE FROM airport_departure_schedule WHERE service_date=?').run(day);
    const fallback=await read();
    assert.equal(fallback.standbySchedule,undefined);
    assert.deepEqual(fallback.scheduledBriefing,after.standbySchedule);
  } finally {database.close();unlinkSync(databasePath);}
});
