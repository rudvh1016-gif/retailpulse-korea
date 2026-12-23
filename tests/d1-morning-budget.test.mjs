import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';
import {build} from 'esbuild';
import {Miniflare} from './helpers/miniflare.mjs';

test('local workerd bills bounded weather rotation and reuses only complete historical comparisons', async t => {
  const bundle = await build({stdin:{resolveDir:process.cwd(),loader:'ts',contents:`
    import {summarizeLiveSummary} from './app/api/live/summary/route.ts';
    import {regionalCache} from './lib/summary-history-cache.ts';
    export default {async fetch(request,env){
      let reads=0,writes=0;
      const client={prepare:q=>env.DB.prepare(q),batch:async statements=>{
        const batch=await env.DB.batch(statements);
        for(const {meta} of batch){reads+=meta.rows_read;writes+=meta.rows_written;}
        return batch;
      }};
      const time={generatedAt:'2026-12-15T00:00:00.000Z',now:Date.parse('2026-12-15T00:00:00Z'),
        kstToday:'2026-12-15',serviceDate:'2026-12-15',dayRelation:'TODAY',dayStartAt:'2026-12-15T00:00:00+09:00',
        kstHourStart:'2026-12-15T09:00:00+09:00',kstNowIso:'2026-12-15T09:00:00+09:00'};
      const response=await summarizeLiveSummary(client,time,{includeSeoul:false,cache:regionalCache(),origin:request.url});
      return Response.json({reads,writes,summary:await response.json()});
    }};
  `},bundle:true,write:false,format:'esm',platform:'browser',external:['cloudflare:workers','node:*']});
  const mf = new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-05-22',
    compatibilityFlags:['nodejs_compat'],d1Databases:['DB']});
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB');
  for (const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()) {
    for (const part of readFileSync('drizzle/'+file,'utf8').split('--> statement-breakpoint')) {
      if (part.trim()) await db.prepare(part).run();
    }
  }

  const sql = readFileSync('lib/collector.ts','utf8').match(/`(DELETE FROM weather_forecast[^`]+)`/)[1];
  const rotate = async (area,statement) => {
    await db.prepare(`WITH RECURSIVE t(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM t WHERE i<12120)
      INSERT INTO weather_forecast(id,source_id,area,issued_at,target_at,retrieved_at,schema_version,quality_status,source_hash)
      SELECT (CASE WHEN i<=120 THEN 'w1:' ELSE 'old:' END)||?1||':'||i,'KMA',?1,
        CASE WHEN i<=120 THEN printf('2026-12-%02d',10+(i-1)/40) ELSE '2026-10-01' END,i,'r','v1','VALID','h'
        FROM t`).bind(area).run();
    const prefix='w1:'+area+':';
    const result=await db.prepare(statement).bind(prefix,prefix+'~','KMA',area,'0','KMA',area,'2026-12-12','2026-12-12','KMA',area).run();
    assert.equal(result.meta.changes,40);
    return result.meta;
  };
  const before=await rotate('a',sql.replace(' NOT INDEXED',''));
  const after=await rotate('b',sql);
  t.diagnostic('W1 reads '+before.rows_read+' -> '+after.rows_read);
  assert.equal(before.rows_written,after.rows_written);
  assert.ok(after.rows_read<500 && after.rows_read*10<before.rows_read);

  await db.prepare(`WITH RECURSIVE t(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM t WHERE i<1500)
    INSERT INTO airport_flights(id,source_id,record_origin,direction,flight_number,terminal,gate,status,scheduled_at,
      event_at,retrieved_at,freshness,schema_version,quality_status,source_hash,physical_flight_id)
    SELECT i,'A1','LIVE','departure','KE'||i,CASE i%3 WHEN 0 THEN 'T1' WHEN 1 THEN 'T2' ELSE 'Concourse' END,
      '1','on_time',(CASE WHEN i<=500 THEN '2026-12-15' WHEN i<=1000 THEN '2026-12-08' ELSE '2026-11-17' END)||'T08:00:00+09:00',
      '2026-12-14T23:00:00Z','2026-12-14T23:00:00Z','LIVE','v1','VALID',i,i FROM t`).run();
  await db.prepare(`WITH RECURSIVE days(d) AS (VALUES('2026-11-01') UNION ALL SELECT date(d,'+1 day') FROM days WHERE d<'2026-12-15'),
    hours(h) AS (VALUES(0) UNION ALL SELECT h+1 FROM hours WHERE h<23), terminals(k) AS (VALUES('T1'),('T2'))
    INSERT INTO airport_passenger_forecast SELECT d||k||h,'A5','OFFICIAL_FORECAST',k,'departure','ALL',1,d,h,
      d||printf('T%02d:00:00+09:00',h),CASE WHEN h=23 THEN date(d,'+1 day')||'T00:00:00+09:00'
      ELSE d||printf('T%02d:00:00+09:00',h+1) END,1,'2026-12-14T23:00:00Z','v1','VALID',d||k||h
      FROM days,hours,terminals`).run();
  const read=async()=> (await mf.dispatchFetch('https://local.test/api/live/summary')).json();
  const cold=await read(),warm=await read();
  t.diagnostic('summary reads '+cold.reads+' -> '+warm.reads);
  assert.equal(cold.summary.readStatus.status,'COMPLETE');
  assert.equal(cold.summary.airport.monthToDate.all.current.total,15*48);
  assert.equal(cold.summary.airport.periodComparisons.all[7].flightRecords.baselineMin,500);
  assert.equal(warm.summary.readStatus.statementsAttempted,cold.summary.readStatus.statementsAttempted-3);
  assert.deepEqual({...warm.summary,readStatus:cold.summary.readStatus},cold.summary);
  assert.equal(cold.writes+warm.writes,0);
  assert.ok(warm.reads>0 && warm.reads*2<cold.reads);

  for(const id of ['INCHEON_PASSENGER_FORECAST','INCHEON_FLIGHT_DETAIL','INCHEON_DUTY_FREE_ACTUAL']){
    await db.prepare("INSERT INTO source_health(source_id,status,last_retrieved_at,schema_version) VALUES(?,'LIVE','2026-12-14T23:00:00Z','v1')").bind(id).run();
  }
  const first=await read(),second=await read();
  t.diagnostic('same-generation summary reads '+first.reads+' -> '+second.reads);
  assert.deepEqual({...second.summary,readStatus:first.summary.readStatus},first.summary);
  assert.ok(second.reads<first.reads/2);
  await db.prepare("UPDATE source_health SET last_retrieved_at='2026-12-14T23:30:00Z' WHERE source_id='INCHEON_FLIGHT_DETAIL'").run();
  const refreshed=await read();
  assert.ok(refreshed.reads>=second.reads+500);
  assert.equal(first.writes+second.writes+refreshed.writes,0);
  const purge=readFileSync('lib/collector.ts','utf8').match(/DELETE FROM collector_runs WHERE run_id IN \([^)]*\)/)[0];
  await db.prepare(`WITH RECURSIVE t(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM t WHERE i<34060)
    INSERT INTO collector_runs(run_id,source_id,started_at,status) SELECT i,'fixture',printf('%05d',i),'SUCCESS' FROM t`).run();
  const purged=await db.prepare(purge).bind('10000').run();
  t.diagnostic('retention reads '+purged.meta.rows_read+' writes '+purged.meta.rows_written);
  assert.equal(purged.meta.changes,100);
  assert.ok(purged.meta.rows_read<1000);
});
