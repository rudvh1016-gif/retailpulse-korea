import assert from 'node:assert/strict';
import test from 'node:test';
import { collectWeatherForecasts } from '../lib/collector';
import { SqliteD1 } from './helpers/operational-sqlite.mjs';

test('KST window rotates only new W1 publications, repairs changes and keeps a failed grid recoverable', async t => {
  const db = new SqliteD1();
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; db.raw.close(); });
  const targets = ['202612120100','202612131600','202612141200','202612150000'];
  const collect = (base: string, temp = '11', selected = targets, now = '2026-12-13T14:50:00+09:00') => {
    globalThis.fetch = async () => Response.json({ response: { header: { resultCode: '00' },
      body: { items: { item: selected.flatMap(at => ['TMP','POP'].map(category => ({
        baseDate: '20261213', baseTime: base, fcstDate: at.slice(0,8), fcstTime: at.slice(8),
        category, fcstValue: category === 'TMP' ? temp : '0',
      }))) } } } });
    return collectWeatherForecasts({ DB: db as unknown as D1Database, DATA_GO_KR_SERVICE_KEY: 'fixture' },
      new Date(now), { grids: [{ nx: 60, ny: 127, areas: ['myeongdong'] }] });
  };
  const rows = () => db.raw.prepare('SELECT * FROM weather_forecast ORDER BY issued_at, target_at').all();
  db.raw.exec("INSERT INTO weather_forecast(id,source_id,area,issued_at,target_at,retrieved_at,schema_version,quality_status,source_hash) VALUES('legacy','KMA_VILAGE_FCST','myeongdong','2026-11-01','2026-11-01','old','v1','VALID','h')");
  assert.equal((await collect('0800')).records, 2);
  const first = rows();
  assert.equal((await collect('0800')).records, 0);
  assert.deepEqual(rows(), first);
  assert.equal((await collect('0800','-5')).records, 2);
  assert.equal(rows()[1].temperature_tenth_c, -50);
  await collect('1100');
  await collect('1400');
  assert.deepEqual(rows().map(r => String(r.issued_at).slice(11,13)), ['', '11','11','14','14']);
  const good = rows();
  for (const bad of [await collect('1700','1',[]), await collect('1100'), await collect('1700','1',[targets[1]])]) {
    assert.notEqual(bad.status, 'SUCCESS');
  }
  assert.deepEqual(rows(), good);
  await collect('2300','9',targets,'2026-12-13T15:01:00Z');
  assert.deepEqual(rows().slice(1).map(r => String(r.target_at).slice(0,10)), ['2026-12-14','2026-12-14','2026-12-15']);
  assert.equal(rows()[0].id, 'legacy');
});

test('all 48 hourly targets and rotation commit together or roll back together', async t => {
  const db = new SqliteD1();
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; db.raw.close(); });
  const item = Array.from({length:48}, (_, i) => ({
    baseDate:'20261212', baseTime:'2300', fcstDate:i < 24 ? '20261213' : '20261214',
    fcstTime:String(i % 24).padStart(2,'0') + '00',
  })).flatMap(row => ['TMP','POP'].map(category => ({ ...row, category, fcstValue:'0' })));
  globalThis.fetch = async () => Response.json({response:{header:{resultCode:'00'},body:{items:{item}}}});
  const run = () => collectWeatherForecasts({DB:db as unknown as D1Database, DATA_GO_KR_SERVICE_KEY:'fixture'},
    new Date('2026-12-13T00:03:00+09:00'), { grids:[{nx:60,ny:127,areas:['myeongdong']}] });
  db.raw.exec(`CREATE TRIGGER reject_late BEFORE INSERT ON weather_forecast
    WHEN NEW.target_at >= '2026-12-14T23' BEGIN SELECT RAISE(ABORT,'late'); END;`);
  await assert.rejects(run(), /late/);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM weather_forecast').get()?.n, 0);
  db.raw.exec('DROP TRIGGER reject_late');
  assert.equal((await run()).records, 48);
  assert.equal((await run()).records, 0);
});

test('weather rotation seeks managed IDs and rowids instead of scanning the entire area', async t => {
  const db = new SqliteD1();
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; db.raw.close(); });
  const item = ['TMP','POP'].map(category=>({baseDate:'20261213',baseTime:'0800',
    fcstDate:'20261213',fcstTime:'1200',category,fcstValue:'10'}));
  globalThis.fetch = async () => Response.json({response:{header:{resultCode:'00'},body:{items:{item}}}});
  await collectWeatherForecasts({DB:db as unknown as D1Database, DATA_GO_KR_SERVICE_KEY:'fixture'},
    new Date('2026-12-13T08:45:00+09:00'), {grids:[{nx:60,ny:127,areas:['myeongdong']}]});
  const sql = db.calls.find((s:string)=>s.startsWith('DELETE FROM weather_forecast'));
  assert.ok(sql);
  const steps = db.raw.prepare('EXPLAIN QUERY PLAN '+sql).all(...Array(10).fill('x'))
    .map(row=>String(row.detail));
  assert.match(steps[0], /INTEGER PRIMARY KEY .rowid=/);
  assert.ok(steps.some(step=>step.includes('id>? AND id<?')));
  assert.ok(steps.every(step=>!step.includes('SCAN weather_forecast')));
});
