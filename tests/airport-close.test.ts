import {parsePeriod,periodKey,presets,sameWeekdays} from '../lib/t2-period';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { shortDate, change, closeClock, closeHeadline, flightLines, forecastLines, reportFor, type Brief } from '../lib/airport-close';
import { closeDayFromPayload, integrationHoursSQL,readIntegration,integrationSQL,readMonthHours,monthHoursSQL,createCloseReader, closeSQL, hoursSQL, readBrief, readForecast } from '../lib/airport-close-read';
import { dayCounts, dayWindow, partialMetrics, topRoute } from '../lib/close-window';
import { AIRPORT_MONTH_VERSION } from '../lib/airport-monthly-flights';
import { dailyFlightProfile } from '../lib/airport-day-profile';
import { dedupePhysicalFlights } from '../lib/airport-flight-dedupe';
import { shiftKstDay } from '../lib/kst';

const { day, keys } = closeClock('2026-10-02T03:00:00+09:00');
function flightDay(date: string, extraT2 = false) {
  const flight = (id: string, terminal: string, gate: string, codeshare: string | null = null) => ({
    physicalFlightId: id,
    terminal,
    gate,
    codeshare,
    airportCode: '베이징/서우두',
    scheduledAt: date + 'T23:59:00+09:00',
    retrievedAt: date + 'T23:00:00+09:00',
    status: 'departed',
  });
  const rows = dedupePhysicalFlights([
    flight('1', 'T1', '9'),
    flight('2', 'T1', '27'),
    flight('3', 'CONCOURSE', '107'),
    flight('4', 'T2', '274'),
    flight('4', 'T2', '225', 'Y'),
    { ...flight('5', 'T2', '225'), status: 'cancelled' },
    flight('6', 'T2', '250'),
    ...(extraT2 ? [flight('7', 'T2', '274')] : []),
  ]);
  return dailyFlightProfile(rows, date, true);
}
function setup() {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE airport_daily_composition(day TEXT PRIMARY KEY, payload TEXT);
 CREATE TABLE airport_passenger_forecast(direction TEXT,is_aggregate INTEGER,target_date TEXT,terminal TEXT,target_start_at TEXT,target_end_at TEXT,expected_passengers INTEGER);
 CREATE INDEX forecast_idx ON airport_passenger_forecast(direction,is_aggregate,target_date,terminal,target_start_at,target_end_at,expected_passengers);`);
  const store = db.prepare('INSERT OR REPLACE INTO airport_daily_composition VALUES (?,?)');
  for (const date of keys) {
    store.run(date, JSON.stringify({ profile: flightDay(date) }));
    const iso = (hour: number) =>
      hour === 24
        ? shiftKstDay(date, 1) + 'T00:00:00+09:00'
        : date + 'T' + String(hour).padStart(2, '0') + ':00:00+09:00';
    for (const terminal of ['T1', 'T2'])
      for (let h = 23; h >= 0; h--) {
        db.prepare('INSERT INTO airport_passenger_forecast VALUES (?,?,?,?,?,?,?)').run(
          'departure',
          1,
          date,
          terminal,
          iso(h),
          iso(h + 1),
          terminal === 'T1' ? h : 1,
        );
      }
  }
  db.exec('PRAGMA query_only = ON');
  const client = {
    prepare(sql: string) {
      return {
        bind(...args: string[]) {
          return {
            async all() {
              return { success: true, results: db.prepare(sql).all(...args) };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  return {
    db,
    client,
    replace: (text: string) => {
      db.exec('PRAGMA query_only = OFF');
      store.run(day, text);
      db.exec('PRAGMA query_only = ON');
    },
  };
}

test('KST day reopens at 03:00 across weekends, leap day and year boundary', () => {
  const before = closeClock('2027-01-01T02:59:59+09:00');
  assert.equal(before.waiting, true);
  const after = closeClock('2026-12-31T18:00:00Z');
  assert.equal(before.next, Date.parse('2026-12-31T18:00:00Z'));
  assert.deepEqual(after.keys, ['2026-12-31', '2026-12-30', '2026-12-24']);
  assert.equal(after.waiting, false);
  assert.equal(closeClock('2028-03-01T03:00:00+09:00').day, '2028-02-29');
});
test('operating flight once, cancellation omitted, concourse in T1, shared center in both gate comparisons only', async () => {
  const { client, db } = setup();
  const brief = await readBrief(client, keys);
  assert.equal(flightDay(day).cancelled, 1);
  const all = flightLines(brief, 'all');
  assert.equal(all.complete, true);
  assert.deepEqual(
    all.totals.map((t) => t.now),
    [3, 2],
  );
  assert.equal(all.result.now, 5);
  assert.equal(all.routes[0].now, 5);
  assert.deepEqual(
    all.areas.map((g) => g.rows.map((r) => r.now)),
    [
      [2, 1],
      [2, 1],
    ],
  );
  assert.equal(flightLines(brief, 'T2').result.now, 2);
  assert.equal(flightLines(brief, 'T1').result.now, 3);
  assert.match(JSON.stringify(db.prepare('EXPLAIN QUERY PLAN ' + closeSQL).all(...keys)), /SEARCH .*INDEX/);
  assert.match(
    JSON.stringify(db.prepare('EXPLAIN QUERY PLAN ' + hoursSQL).all(...keys)),
    /COVERING INDEX forecast_idx/,
  );
  db.close();
});
test('delayed and malformed source profiles cannot be mistaken for a decline or a final report', async () => {
  const { db, client, replace } = setup();
  const good = flightDay(day);
  for (const invalid of [
    { ...good, day: '2026-07-10' },
    { ...good, complete: false },
    { ...good, unknownBuilding: 1 },
    { ...good, v: 44 },
    { ...good, T2: { ...good.T2, hours: [2] } },
    null,
  ]) {
    replace(JSON.stringify({ profile: invalid }));
    const brief = await readBrief(client, keys);
    assert.equal(flightLines(brief, 'all').result.now, null);
    assert.deepEqual(reportFor(brief, 'all'), []);
  }
  replace('not-json');
  assert.equal((await readBrief(client, keys)).days[0].flights, null);
  replace(JSON.stringify({ profile: { ...good, T2: { ...good.T2, sides: [1, 0, 0, 1] } } }));
  const partial = await readBrief(client, keys);
  assert.equal(flightLines(partial, 'T2').areas[0].rows[0].now, null);
  assert.equal(flightLines(partial, 'T1').complete, true);
  assert.equal(flightLines(partial, 'all').complete, false);
  replace(JSON.stringify({ profile: { ...good, T1: { ...good.T1, destinations: { '': 2 } } } }));
  assert.equal(flightLines(await readBrief(client, keys), 'T1').complete, false);
  db.close();
});
test('24 nonoverlapping forecast intervals, even across midnight. One missing interval voids only the affected terminal and aggregate', async () => {
  const { db, client } = setup();
  const full = await readForecast(client, keys);
  assert.deepEqual(full.days[0].T2, [6, 3, 2, 5, 5, 3]);
  assert.equal(forecastLines(full, 'all')[0].now, 300);
  db.exec(
    "PRAGMA query_only = OFF; DELETE FROM airport_passenger_forecast WHERE terminal='T1' AND target_start_at='" +
      day +
      "T01:00:00+09:00'",
  );
  const cut = await readForecast(client, keys);
  assert.equal(forecastLines(cut, 'all')[0].now, null);
  assert.equal(forecastLines(cut, 'T2')[0].now, 24);
  assert.equal(forecastLines(cut, 'all')[0].week, 300);
  db.exec(
    "INSERT INTO airport_passenger_forecast SELECT * FROM airport_passenger_forecast WHERE terminal='T1' LIMIT 1",
  );
  assert.equal(forecastLines(await readForecast(client, keys), 'T1')[0].now, null);
  db.exec('INSERT INTO airport_passenger_forecast SELECT * FROM airport_passenger_forecast LIMIT 1');
  await assert.rejects(readForecast(client, keys), /FORECAST_UNAVAILABLE/);
  db.close();
});
test('direction, accessible wording, absent and small bases', () => {
  assert.deepEqual(change(9, 12), { tone: 'down', signed: '△ 3', value: -3, verb: '감소', pct: '△ 25%' });
  assert.equal(change(12, 9).signed, '+3');
  assert.equal(change(12, 9).tone, 'up');
  assert.equal(change(11, 11).tone, 'flat');
  assert.equal(change(5, null).signed, '집계 중');
  assert.equal(change(3, 0).pct, null);
  assert.equal(change(262, 261).pct, '+<1%');
  assert.equal(change(261, 262).pct, '△ <1%');
  assert.equal(change(5, 3).pct, null);
  assert.equal(change(0, 10).pct, '△ 100%');
  assert.equal(change(120, 121).tone, 'down');
});
test('all terminals use summed bases, no cross-day mixing or unsubstantiated notes', async () => {
  const { db, client } = setup();
  const base = await readBrief(client, keys);
  const model: Brief = {
    ...base,
    days: base.days.map((item, i) => ({
      ...item,
      flights: {
        T1: { ...item.flights!.T1!, total: [10, 5, 20][i] },
        T2: { ...item.flights!.T2!, total: [35, 25, 30][i] },
      },
    })),
  };
  const words = reportFor(model, 'all')
    .flat()
    .map((v) => v.text)
    .join('');
  assert.match(words, /45편/);
  assert.match(words, /5편\(△ 10%\) 줄었고/);
  assert.match(words, /15편\(\+50%\) 늘었습니다\./);
  assert.doesNotMatch(words, /통합|여객/);
  const withHours = reportFor(model, 'T1', await readForecast(client, keys))
    .flat()
    .map((v) => v.text)
    .join('');
  assert.match(withHours, /276명/);
  const absent = await readBrief(client, [day, keys[1], '2000-01-01']);
  assert.equal(flightLines(absent, 'T2').result.week, null);
  assert.deepEqual(reportFor(absent, 'T2'), []);
  db.close();
});

test('home, both terminal tabs and clipboard use the same short report heading', async () => {
  const { db, client } = setup();
  try {
    const data = await readBrief(client, keys);
    for (const key of ['all', 'T1', 'T2'] as const) {
      const text = reportFor(data, key)
        .map((row) => row.map((part) => part.text).join(''))
        .join('\n\n');
      assert.equal(
        text.split('\n')[0],
        '10월 1일(목) 인천공항 ' + (key === 'all' ? '전체' : key) + ' 출발편 동향 보고',
      );
    }
  } finally {
    db.close();
  }
});

test('warm public reads reuse just the two views and expire on correction, missing data and midnight', async () => {
  const { db, client, replace } = setup();
  try {
    const read = createCloseReader();
    let hits = 0;
    const open = async () => {
      hits++;
      return client;
    };
    const entry = await read('brief', keys, 5000000, open, 0);
    assert.equal(entry.expires, 300000);
    assert.equal(await read('brief', keys, 5000000, open, 299999), entry);
    const hours = await read('hours', keys, 5000000, open, 1);
    assert.equal(hours.expires, 1800001);
    assert.equal(await read('hours', keys, 5000000, open, 500), hours);
    assert.equal(hits, 2);
    replace('not-json');
    const cut = await read('brief', keys, 5000000, open, 300000);
    assert.equal(cut.expires, 330000);
    assert.equal(hits, 3);
    replace(JSON.stringify({ profile: flightDay(day) }));
    const repaired = await read('brief', keys, 330001, open, 330000);
    assert.equal(repaired.expires, 330001);
    assert.equal(hits, 4);
    const tomorrow = keys.map((key) => shiftKstDay(key, 1));
    const rollout = await read('hours', tomorrow, 9000000, open, 400000);
    assert.equal(rollout.result.day, tomorrow[0]);
    assert.equal(rollout.expires, 430000);
    assert.equal(hits, 5);
  } finally {
    db.close();
  }
});

test('a US decline alongside another growing route retains both daily comparisons once', async () => {
  const { db, client } = setup();
  try {
    const data = await readBrief(client, keys);
    data.days.forEach(({ flights }, i) => {
      const terminal = flights!.T2!;
      terminal.countries!.US = [12, 15, 10][i];
      terminal.countries!.JP = [30, 20, 29][i];
      terminal.total += terminal.countries!.US + terminal.countries!.JP;
    });
    const text = reportFor(data, 'T2').map((line) => line.map((part) => part.text).join('')).join('\n');
    assert.equal(text.match(/미국행/g)?.length, 1);
    assert.match(text, /미국행은 12편으로, 지난주 같은 요일보다 2편\(\+20%\) 늘었고, 전날보다 3편\(△ 20%\) 줄었습니다\./);
  } finally {
    db.close();
  }
});

test('the home headline leads with daily departures and groups by terminal or gate area', async () => {
  const { db, client } = setup();
  try {
    const brief = await readBrief(client, keys);
    for (const [i, { flights }] of brief.days.entries()) {
      Object.assign(flights!.T1!, { total: [80, 60, 70][i], east: [28, 25, 27][i], west: [15, 15, 14][i] });
      Object.assign(flights!.T2!, { total: [70, 75, 78][i], east: [32, 28, 30][i], west: [42, 51, 49][i] });
    }
    const headline = (scope: 'all' | 'T1' | 'T2') => closeHeadline(flightLines(brief, scope));
    assert.deepEqual(headline('all'), {
      title: { text: '15편 증가', tone: 'up' },
      details: [
        { label: 'T1', text: '20편 증가', tone: 'up' },
        { label: 'T2', text: '5편 감소', tone: 'down' },
      ],
    });
    assert.deepEqual(headline('T2'), {
      title: { text: '5편 감소', tone: 'down' },
      details: [
        { label: '동편과 중앙', text: '4편 증가', tone: 'up' },
        { label: '서편과 중앙', text: '9편 감소', tone: 'down' },
      ],
    });
    assert.deepEqual(headline('T1').details[1], { label: '서편과 중앙', text: '변동 없음', tone: 'flat' });
    brief.days[1].flights!.T2!.west = null;
    assert.deepEqual(headline('T2').details, []);
    assert.equal(headline('all').details.length, 2);
    brief.days[1].flights = null;
    assert.equal(headline('T1').title, null);
    assert.deepEqual(headline('all').details, []);
  } finally {
    db.close();
  }
});

test('report guides mark each topic just once and remain separate from copyable text', async () => {
  const { db, client } = setup();
  try {
    const brief = await readBrief(client, keys);
    const forecast = await readForecast(client, keys);
    for (const scope of ['all', 'T1', 'T2'] as const) {
      const report = reportFor(brief, scope, forecast);
      assert.deepEqual(report.map((line) => line[0].art).filter(Boolean), ['routes', 'gates', 'passengers']);
      assert.deepEqual(reportFor(brief, scope).map((line) => line[0].art).filter(Boolean), ['routes', 'gates']);
      const copy = report.map((line) => line.map((item) => item.text).join('')).join('\n\n');
      assert.doesNotMatch(copy, /routes|gates|passengers|\.webp/m);
      assert.match(copy, /하루 출발편은 총 [0-9,]+편이었습니다[.]/);
      assert.match(copy, /환승객을 제외한 출국 예상 여객은 [0-9,]+명이었습니다[.]/);
      assert.match(copy, /공동운항편은 한 편으로 집계했습니다[.]/);
      assert.match(copy, /동향 보고\n\n하루 출발편/);
    }
  } finally {
    db.close();
  }
});

test('T2 compares changes, not gate totals, for one year of KST service days after integration', async () => {
  const { db, client } = setup();
  try {
    const data = await readBrief(client, keys);
    const copy = (date: string, east: number, west: number, scope: 'all' | 'T1' | 'T2' = 'T2') => {
      const model = structuredClone(data);
      model.day = date;
      model.days.forEach((item, i) => {
        item.day = shiftKstDay(date, [0, -1, -7][i]);
        Object.assign(item.flights!.T2!, {
          total: 160,
          east: [50 + east, 50, 52][i],
          west: [95 + west, 95, 94][i],
        });
      });
      return reportFor(model, scope).map(line => line.map(part => part.text).join('')).join('\n\n');
    };
    const title = '대한항공과 아시아나항공 통합 후 T2 탑승구 배정';
    for (const date of ['2026-12-17', '2026-12-27', '2027-06-08', '2027-12-16']) {
      const text = copy(date, 7, 2);
      assert.ok(text.includes(title));
      assert.match(text, /전날보다 동편은 7편\(\+14%\), 서편은 2편\(\+2%\) 늘었습니다[.]\n동편이 서편보다 5편 더 늘었습니다/);
      assert.match(text, /지난주 같은 요일과 비교하면 동편은 5편, 서편은 3편 늘었습니다/);
      assert.doesNotMatch(text, /통합으로|동선|탑승수속 위치/);
      assert.equal(copy(date, 7, 2, 'all').split(title).length, 2);
      assert.doesNotMatch(copy(date, 7, 2, 'T1'), /통합 후|T2 탑승구/);
    }
    for (const date of ['2026-12-16', '2027-12-17']) {
      assert.ok(!copy(date, 7, 2).includes(title));
      assert.doesNotMatch(copy(date, 7, 2), /5편 더 늘었습니다/);
      assert.match(copy(date, 7, 2), /지난주 같은 요일과 비교하면 동편은/);
    }
    const during = (east: number, west: number) => copy('2027-04-01', east, west);
    assert.match(during(2, 7), /서편이 동편보다 5편 더 늘었습니다/);
    assert.match(during(-7, -2), /동편이 서편보다 5편 더 줄었습니다/);
    assert.match(during(-2, -7), /서편이 동편보다 5편 더 줄었습니다/);
    assert.match(during(-2, 7), /동편은 2편\(△ 4%\) 줄었고, 서편은 7편\(\+7%\) 늘었습니다/);
    assert.match(during(0, 2), /동편은 변동이 없었고, 서편은 2편\(\+2%\) 늘었습니다/);
    for (const [east, west] of [[0, 0], [2, 2], [-2, -2], [-7, 2], [0, 5]]) {
      assert.doesNotMatch(during(east, west), /더 늘었습니다|더 줄었습니다/);
    }
  } finally {
    db.close();
  }
});

test('monthly passenger means use the covering index, full KST days and separate terminals',async()=>{
 const {db,client}=setup();
 db.exec('PRAGMA query_only=OFF;CREATE INDEX airport_passenger_forecast_month_idx ON airport_passenger_forecast(direction,is_aggregate,target_date,terminal,target_start_at,target_end_at,expected_passengers)');
 const plan=db.prepare('EXPLAIN QUERY PLAN '+monthHoursSQL).all('2026-10-01','2026-10-02');
 assert.match(JSON.stringify(plan),/SEARCH .*COVERING INDEX airport_passenger_forecast_month_idx/);
 assert.doesNotMatch(JSON.stringify(plan),/TEMP B-TREE|SCAN /);
 db.exec(`INSERT INTO airport_passenger_forecast SELECT direction,is_aggregate,'2026-10-02',terminal,datetime(target_start_at,'+1 day'),datetime(target_end_at,'+1 day'),3 FROM airport_passenger_forecast WHERE target_date='2026-10-01'`);
 // UTC conversions have lost the exact local interval markers, so no average is published.
 assert.deepEqual(await readMonthHours(client,'2026-10-02'),{T1:null,T2:null});
 db.exec(`DELETE FROM airport_passenger_forecast WHERE target_date='2026-10-02';
 INSERT INTO airport_passenger_forecast SELECT direction,is_aggregate,'2026-10-02',terminal,replace(target_start_at,'10-01T','10-02T'),CASE WHEN target_end_at LIKE '2026-10-02T%' THEN replace(target_end_at,'10-02T','10-03T') ELSE replace(target_end_at,'10-01T','10-02T') END,3 FROM airport_passenger_forecast WHERE target_date='2026-10-01'`);
 assert.deepEqual((await readMonthHours(client,'2026-10-02')).T2,[12,6,4,10,10,6]);
 db.exec("DELETE FROM airport_passenger_forecast WHERE target_date='2026-10-02' AND terminal='T1'");
 const mix=await readMonthHours(client,'2026-10-02');
 assert.equal(mix.T1,null);assert.equal(mix.T2?.[0],12);
 db.close();
});

test('T2 launch windows count complete KST days, retain the baseline and weight across New Year',async()=>{
 const {db,client}=setup();
 db.exec(`PRAGMA query_only=OFF;
 ALTER TABLE airport_daily_composition ADD COLUMN calculated_at TEXT;
 CREATE INDEX airport_passenger_forecast_month_idx ON airport_passenger_forecast(direction,is_aggregate,target_date,terminal,target_start_at,target_end_at,expected_passengers)`);
 const plan=db.prepare('EXPLAIN QUERY PLAN '+integrationSQL).all('2026-12-01','2026-12-16');
 assert.match(JSON.stringify(plan),/SEARCH airport_daily_composition USING INDEX/);
 const add=db.prepare('INSERT INTO airport_daily_composition VALUES (?,?,?)');
 const hour=db.prepare("INSERT INTO airport_passenger_forecast VALUES ('departure',1,?,'T2',?,?,?)");
 for(let i=0;i<33;i++){
  const date=shiftKstDay('2026-12-01',i),profile=flightDay(date);
  // One day has a third departure with no known gate. Keep both confirmed routes.
  profile.zones!.T2!.integrated=profile.zones!.T2!.routes;
  if(i===20){
   profile.T2.sides[3]++;
   profile.T2.total++;
   profile.T2.hours[23]++;
  }
  const n=i<16?10:i<31?20:40;
  add.run(date,JSON.stringify({profile}),date);
  for(let h=0;h<24;h++){
   const t=(k:number)=>(k===24?shiftKstDay(date,1):date)+'T'+String(k%24).padStart(2,'0')+':00:00+09:00';
   hour.run(date,t(h),t(h+1),n);
  }
 }
 assert.equal(await readIntegration(client,'2026-12-17'),null);
 const rangePlan=db.prepare('EXPLAIN QUERY PLAN '+integrationHoursSQL(2)).all('2026-12-01','2026-12-02');
 assert.match(JSON.stringify(rangePlan),/COVERING INDEX airport_passenger_forecast_month_idx.*target_date=.*terminal=/);
 const first=await readIntegration(client,'2026-12-18');
 assert.equal(first?.windows[0]?.days,1);
 const result=await readIntegration(client,'2026-12-22');
 assert.equal(result?.day,'2026-12-21');
 assert.deepEqual(result?.windows.map(w=>[w?.total,w?.days]),[[11,5],[32,16]]);
 assert.ok(result?.cohort);
 assert.equal(result?.unverifiedGates,1);
 assert.equal(Object.values(result!.windows[0]!.routes).flat().reduce((a,b)=>a+b,0),10);
 assert.deepEqual(result?.forecast.days.map(d=>d.T2?.[0]),[120,60]);
 const chosen=sameWeekdays('2026-12-31','2027-01-01')!;
 assert.deepEqual(chosen,{start:'2026-12-24',before:'2026-12-25',launch:'2026-12-31',end:'2027-01-01'});
 const cross=await readIntegration(client,'2027-01-02',undefined,chosen);
 assert.deepEqual(cross?.windows.map(w=>w?.days),[2,2]);
 assert.deepEqual(cross?.forecast.days.map(d=>d.T2?.[0]),[180,120]);
 assert.equal(cross?.period,periodKey(chosen));
 assert.equal(sameWeekdays('2026-12-21','2026-12-28')?.start,'2026-12-07');
 assert.equal(parsePeriod(periodKey(chosen),'2027-01-01'),null);
 assert.equal(parsePeriod(periodKey({...chosen,before:chosen.launch}),'2027-01-02'),null);
 assert.equal(parsePeriod(periodKey({...chosen,before:'2026-11-31'}),'2027-01-02'),null);
 assert.equal(parsePeriod('2026-11-01,2027-01-02,2027-01-03,2027-01-04','2027-01-05'),null);
 assert.equal(presets('2027-01-01').month.before,'2026-11-30');
 assert.equal(presets('2027-01-02').month.before,'2026-12-31');
 const next=await readIntegration(client,'2027-01-02');
 assert.equal(next?.windows[0]?.days,16);
 assert.equal(next?.forecast.days[0].T2?.[0],127.5);
 db.exec("DELETE FROM airport_passenger_forecast WHERE target_date='2026-12-17';DELETE FROM airport_daily_composition WHERE day='2026-12-02'");
 const partial=await readIntegration(client,'2026-12-22',undefined,{start:'2026-12-01',before:'2026-12-02',launch:'2026-12-17',end:'2026-12-20'});
 assert.equal(partial?.windows[1],null);
 assert.equal(partial?.forecast.days[0].T2,null);
 assert.equal(partial?.windows[0]?.days,4);
 const missing=await readIntegration(client,'2026-12-22');
 assert.equal(missing?.windows[1],null);
 assert.equal(missing?.forecast.days[0].T2,null);
 // A verified full MTD and an intact post-launch segment can recover the baseline.
 const profile=flightDay('2026-12-22');
 const monthlyRollups={version:AIRPORT_MONTH_VERSION,sidesVersion:profile.sidesVersion,destinationsVersion:profile.zoneVersion,
  months:[{month:'2026-12',from:'2026-12-01',through:'2026-12-21',eligibleDays:21,excludedDays:[],
   includedDays:Array.from({length:21},(_,i)=>shiftKstDay('2026-12-01',i)),
   scopes:{T2:{total:43,sides:{EAST:21,WEST:0,CENTER:21,UNVERIFIED:1},destinationSides:{CN:{EAST:21,WEST:0,CENTER:21}}}}}]};
 const update=db.prepare('UPDATE airport_daily_composition SET payload=? WHERE day=?');
 update.run(JSON.stringify({profile,monthlyRollups}),profile.day);
 const restored=await readIntegration(client,'2026-12-22');
 assert.equal(restored?.windows[1]?.total,32);
 assert.equal(restored?.cohort,null);
 const custom={start:'2026-12-02',before:'2026-12-02',launch:'2026-12-20',end:'2026-12-21'};
 const single=await readIntegration(client,'2026-12-22',undefined,custom);
 assert.deepEqual(single?.windows.map(w=>w?.total),[5,2]);
 assert.deepEqual(single?.windows[1]?.routes,{CN:[1,0,1]});
 assert.equal(single?.cohort,null);
 assert.equal(single?.unverifiedGates,1);
 db.exec("DELETE FROM airport_daily_composition WHERE day='2026-12-03'");
 const multiple=await readIntegration(client,'2026-12-22',undefined,custom);
 assert.equal(multiple?.windows[1],null);
 db.close();
});

test('Batam departures resolve to Indonesia and retain the terminal matrix',()=>{
 const profile=dailyFlightProfile(['바탐','BTH'].map((airportCode,i)=>({
  physicalFlightId:String(i),airportCode,terminal:'T1',gate:'23',scheduledAt:day+'T13:00:00+09:00',
  retrievedAt:day+'T08:30:00+09:00',status:'departed',
 })),day,true);
 assert.equal(profile.zones?.T1?.routes.ID?.reduce((a,b)=>a+b,0),2);
});

test('a complete scan with an unassigned departure exposes labelled assigned data only',async()=>{
 const {db,client,replace}=setup();
 try{
  const rows=['T1','T2','CONCOURSE',null].map((terminal,i)=>({
   physicalFlightId:String(i),terminal,gate:['9','250','107',null][i],airportCode:'베이징/서우두',
   scheduledAt:day+'T08:00:00+09:00',retrievedAt:day+'T09:00:00+09:00',status:'scheduled'
  }));
  const profile=dailyFlightProfile(rows,day,true);
  replace(JSON.stringify({profile}));
  const result=(await readBrief(client,keys)).days[0];
  assert.equal(result.flights,null);
  assert.equal(result.assigned?.excluded,1);
  assert.equal(result.assigned?.flights.T1?.total,2);
  assert.equal(result.assigned?.flights.T2?.total,1);
  assert.ok(result.assigned?.flights.T1?.zones);
  assert.ok(result.assigned?.flights.T2?.zones);
  const read=createCloseReader();
  assert.equal((await read('brief',keys,5000000,async()=>client,0)).expires,300000);
  replace(JSON.stringify({profile:{...profile,zones:undefined}}));
  assert.equal((await read('brief',keys,5000000,async()=>client,300000)).expires,330000);
  for(const bad of [{complete:false},{unknownBuilding:-1},{unknownBuilding:1.5}]){
   replace(JSON.stringify({profile:{...profile,...bad}}));
   assert.equal((await readBrief(client,keys)).days[0].assigned,undefined);
  }
 }finally{db.close()}
});

test('legacy 12/24 profile keeps assigned comparisons in all scopes with one bounded read and no inferred routes', async () => {
  const dates = closeClock('2026-12-25T20:50:00+09:00').keys;
  const rows = dates.map((date, i) => {
    const profile = flightDay(date, i === 1);
    // Match the legacy writer. The per-terminal marginals exist, but a single
    // unassigned flight suppressed both route-by-side matrices.
    if (i === 0) {
      profile.unknownBuilding = 1;
      delete profile.zoneVersion;
      delete profile.zones;
    }
    return { day: date, payload: JSON.stringify({ profile }) };
  });
  let reads = 0;
  const client = {
    prepare(sql: string) {
      assert.equal(sql, closeSQL);
      return { bind(...args: string[]) {
        assert.deepEqual(args, dates);
        return { async all() { reads++; return { success: true, results: rows }; } };
      } };
    },
  } as unknown as D1Database;
  const brief = await readBrief(client, dates);
  assert.equal(reads, 1);
  const [current, prior] = brief.days;
  assert.equal(current.flights, null);
  assert.equal(current.issue, undefined);
  assert.equal(current.assigned?.excluded, 1);
  assert.ok(current.assigned);
  const assigned = { ...current, flights: current.assigned.flights };
  assert.equal(assigned.flights.T1?.countries, null);
  assert.equal(assigned.flights.T2?.countries, null);
  for (const [scope, total, east, west] of [['all', 5, 4, 2], ['T1', 3, 2, 1], ['T2', 2, 2, 1]] as const) {
    const metrics = partialMetrics(dayCounts(assigned, scope), dayCounts(prior, scope));
    assert.deepEqual(metrics.map(m => m.now), [total, east, west]);
    const delta = scope === 'T1' ? 0 : -1;
    assert.deepEqual(metrics.map(m => m.delta), [delta, delta, 0]);
    assert.equal(dayWindow(assigned, scope), null);
    assert.equal(topRoute([assigned, prior], scope), null);
    assert.equal(flightLines(brief, scope).result.now, null);
  }
});

test('an absent, unfinished or corrupt close never supplies a fabricated zero or assigned fallback', () => {
  const profile = { ...flightDay(day), unknownBuilding: 1 };
  const json = (patch: object) => JSON.stringify({ profile: { ...profile, ...patch } });
  for (const [payload, issue] of [
    [undefined, 'missing'],
    [json({ complete: false }), 'incomplete'],
    ['not-json', 'invalid'],
    [json({ day: keys[1] }), 'invalid'],
    [json({ unknownBuilding: -1 }), 'invalid'],
    [json({ T2: { ...profile.T2, hours: Array(24).fill(0) } }), 'invalid'],
  ] as const) {
    const result = closeDayFromPayload(day, payload);
    assert.equal(result.day, day);
    assert.equal(result.issue, issue);
    assert.equal(result.flights, null);
    assert.equal(result.assigned, undefined);
  }
});

test('Siem Reap Angkor at the concourse must not blank both terminal country comparisons',()=>{
 const rows=['T1','T2','CONCOURSE','CONCOURSE'].map((terminal,i)=>({
  physicalFlightId:String(i),terminal,gate:['9','250','107','108'][i],
  airportCode:['베이징/서우두','도쿄/나리타','씨엠립 앙코르 국제공항','SAI'][i],
  scheduledAt:day+'T08:00:00+09:00',retrievedAt:day+'T09:00:00+09:00',status:'scheduled'
 }));
 const profile=dailyFlightProfile(rows,day,true);
 const result=closeDayFromPayload(day,JSON.stringify({profile}));
 assert.ok(result.flights?.T1 && result.flights.T2);
 assert.equal(result.flights.T1.countries?.CN,1);
 assert.equal(result.flights.T2.countries?.JP,1);
 assert.equal(result.flights.T1.total,3);
});
import {gateExclusion} from '../lib/airport-close';
import {airportCloseHealth} from '../lib/airport-close-health';

test('missing gates keep totals and verified routes in both terminals and in all',()=>{
 const build=(date:string,missing:boolean,allMissing=false)=>{
  const rows=['T1','T1','CONCOURSE','T2','T2'].map((terminal,i)=>({
    physicalFlightId:String(i),terminal,airportCode:'NRT',
    gate:allMissing&&i!==2||missing&&(i===1||i===4)?null:['9','27','107','274','250'][i],
    scheduledAt:date+'T08:00:00+09:00',retrievedAt:date+'T09:00:00+09:00',status:'scheduled'
  }));
  return JSON.stringify({profile:dailyFlightProfile(rows,date,true)});
 };
 const records=new Map(keys.map((date,i)=>[date,{payload:build(date,i===0)}]));
 const days=keys.map(date=>closeDayFromPayload(date,records.get(date)!.payload));
 for(const scope of ['all','T1','T2'] as const){
  const window=dayWindow(days[0],scope);
  assert.equal(window?.total,scope==='all'?5:scope==='T1'?3:2);
  const verified=scope==='all'?2:1;
  assert.equal(window?.routes.JP.reduce((a,b)=>a+b,0),verified);
  assert.equal(gateExclusion(days,scope),'10/1 탑승구 미확인\u00a0'+verified+'편');
  assert.equal(gateExclusion(days.slice(1),scope),'');
 }
 const health=airportCloseHealth(new Date('2026-10-02T03:00:00+09:00'),records);
 assert.equal(health.status,'REDUCED');
 assert.equal(health.checks[0].issue,'gate_partial');
 assert.equal(health.checks[0].unverifiedGates,2);
 const unknown=closeDayFromPayload(day,build(day,true,true));
 assert.equal(unknown.flights?.T2?.total,2);
 assert.equal(unknown.flights?.T2?.east,null);
 assert.equal(dayWindow(unknown,'all'),null);
});
import { comparisonClock, scheduledDay } from '../lib/airport-close';
import { glanceFlights } from '../lib/airport-glance';

test('전일 비교는 자정에 한국 날짜가 바뀌며 월말 마감과 별도로 오늘, 어제, 전주를 조회한다',()=>{
 assert.deepEqual(comparisonClock('2026-12-31T14:59:59Z').keys,['2026-12-31','2026-12-30','2026-12-24']);
 assert.deepEqual(comparisonClock('2026-12-31T15:00:00Z').keys,['2027-01-01','2026-12-31','2026-12-25']);
 assert.deepEqual(comparisonClock('2028-03-01T12:00:00+09:00').keys,['2028-03-01','2028-02-29','2028-02-23']);
 assert.equal(closeClock('2026-12-31T18:00:00Z').day,'2026-12-31');
});
test('당일 비교는 동일한 실제 운항편을 한 번만 세고 결항과 다른 날짜를 제외한다',()=>{
 const date='2027-01-01',stamp='2027-01-01T01:00:00Z';
 const rows=['T1','CONCOURSE','T2','T2'].map((terminal,i)=>({
  terminal,scheduledAt:date+'T12:00:00+09:00',retrievedAt:stamp,physicalFlightId:'id'+i,
  direction:'departure',flightNumber:'KE'+i,airportCode:'NRT',gate:['25','101','250','251'][i],status:i===3?'cancelled':'scheduled',
 }));
 const live=glanceFlights(date,[...rows,rows[2]],'T2').allDepartures;
 const actual=scheduledDay(date,live,stamp);
 assert.equal(actual?.flights?.T1?.total,2);
 assert.equal(actual?.flights?.T2?.total,1);
 assert.equal(actual?.flights?.T2?.countries?.JP,1);
 const scan={day:date,retrievedAt:stamp,provisional:true as const,totals:{all:4,T1:2,T2:1,CONCOURSE:1}};
 const reconciled=scheduledDay(date,live,stamp,scan);
 assert.equal(reconciled?.flights?.T1?.total,3);
 assert.equal(reconciled?.flights?.T1?.routeCount,2);
 assert.equal(scheduledDay(date,live,stamp,{...scan,day:'2026-12-31'})?.flights?.T1?.total,2);
 assert.equal(scheduledDay(date,live,'2026-12-31T01:00:00Z'),null);
 assert.equal(scheduledDay(date,[],stamp),null);
});

test('report dates use unpadded month and day across year and leap boundaries',()=>{
 for(const [date,label] of [['2027-01-01','1/1'],['2027-01-09','1/9'],['2027-10-01','10/1'],['2026-12-31','12/31'],['2028-02-29','2/29']]){
  assert.equal(shortDate(date),label);
 }
});
