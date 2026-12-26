import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { CloudflareD1RestDatabase } from '../lib/d1-rest';
import { receiptRows, type Row } from '../lib/history-reader';
import { distributeCongestion, hasLegacyReserve, rehearseCongestion } from '../lib/legacy-congestion-history';
import { shiftKstDay } from '../lib/kst';

const today = '2026-12-26', tomorrow = '2026-12-27', old = '2026-09-01', next = '2026-09-02';
const usage = {rowsRead:2_800_000,rowsWritten:7_500};
const options = (day = today, automatic = false) => ({
  today:day, copy:true, automatic, usage, now:()=>day+'T00:38:00Z',
  checkpoint:async()=>({usage,bookmark:'recovery-point'}),
});

function fixture() {
  const source = new DatabaseSync(':memory:'), store = new DatabaseSync(':memory:');
  for (const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()) {
    source.exec(readFileSync('drizzle/'+file,'utf8'));
  }
  store.exec('CREATE TABLE airport_history_v1(day TEXT PRIMARY KEY NOT NULL,role TEXT NOT NULL,n INTEGER NOT NULL,sha TEXT NOT NULL,payload TEXT NOT NULL,saved_at TEXT NOT NULL,recovery TEXT)');
  const remote = (sqlDb:DatabaseSync) => new CloudflareD1RestDatabase('test','isolated','test',async (_url,init)=>{
    const {batch} = JSON.parse(String(init?.body)) as {batch:{sql:string;params:(number|string)[]}[]};
    sqlDb.exec('BEGIN');
    try {
      const result=batch.map(({sql,params})=>{
        const results=sqlDb.prepare(sql).all(...params);
        const changes=/^\s*(INSERT|DELETE)\b/i.test(sql)?Number(sqlDb.prepare('SELECT changes() AS n').get()?.n):0;
        return {results,success:true,meta:{size_after:50000,changes,rows_written:changes*(sqlDb===source?4:2),rows_read:results.length}};
      });
      sqlDb.exec('COMMIT');
      return Response.json({success:true,result});
    } catch(error) {
      sqlDb.exec('ROLLBACK');
      throw error;
    }
  });
  const primary=remote(source), archive=remote(store);
  const insert=source.prepare('INSERT INTO airport_congestion VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  function add(id:string, day:string, terminal='T1', zone='A', sourceId='A4', time='09:00:00', retrieved=day+'T09:01:00+09:00') {
    insert.run(id,sourceId,'API',terminal,zone,terminal==='T1'?null:39,12,day+'T'+time+'+09:00',retrieved,'LIVE','v1','OK','hash','운영 전');
  }
  const ids=()=>source.prepare('SELECT id FROM airport_congestion ORDER BY id').all().map(r=>r.id);
  const rows=()=>source.prepare('SELECT * FROM airport_congestion ORDER BY id').all() as Row[];
  const run=(opt:Parameters<typeof distributeCongestion>[2]=options())=>distributeCongestion(primary,archive,opt);
  return {primary,archive,source,store,add,ids,rows,run};
}

test('congestion preview and repeated manual copies preserve every field and never authorize same-day deletes', async()=>{
  const f=fixture();
  for (const t of ['T1','T2'])for(const z of ['A','B']) f.add(t+z,old,t,z);
  f.add('earlier',old,'T1','A','A4','08:59:00');
  const original=f.rows();
  assert.equal((await f.run({...options(),copy:false})).status,'PREVIEW');
  assert.equal(f.archive.usageSnapshot().rowsWritten,0);
  assert.equal((await f.run()).status,'COPIED');
  const writes=f.archive.usageSnapshot().rowsWritten;
  assert.equal((await f.run()).status,'MATCH');
  assert.equal((await f.run(options(today,true))).moved,0);
  assert.equal(f.archive.usageSnapshot().rowsWritten,writes);
  assert.equal(f.primary.usageSnapshot().rowsWritten,0);
  const decoded=await receiptRows(f.archive,'congestion/'+old,'congestion');
  assert.deepEqual(decoded,original.map(r=>({...r})));
  assert.deepEqual(f.rows(),original);
  assert.throws(()=>rehearseCongestion([...original,original[0]]),/INVALID_ROW/);
});

test('a different UTC day moves exactly one verified partition and preserves both terminal hot rows and recovery evidence', async()=>{
  const f=fixture();
  for (const t of ['T1','T2']) {
    f.add('a'+t,old,t);
    f.add('b'+t,next,t);
    f.add('h'+t,today,t);
  }
  const original=f.rows().slice(0,2).map(r=>({...r}));
  await f.run();
  assert.equal((await f.run(options(tomorrow,false))).moved,0);
  const r=await f.run(options(tomorrow,true));
  assert.equal(r.status,'MOVED');
  assert.equal(r.moved,2);
  assert.deepEqual(f.ids(),['bT1','bT2','hT1','hT2']);
  assert.deepEqual(await receiptRows(f.archive,'congestion/'+old,'congestion'),original);
  assert.equal(f.store.prepare("SELECT recovery FROM airport_history_v1 WHERE day=?").get('congestion-move/'+old)?.recovery,'recovery-point');
  assert.equal((await f.run(options(tomorrow,true))).moved,0);
  assert.deepEqual(f.ids(),['bT1','bT2','hT1','hT2']);
  assert.equal((await f.run(options('2026-12-28',true))).moved,2);
  assert.deepEqual(f.ids(),['hT1','hT2']);
});

test('never move the latest observation of a zone, source or terminal, nor the newest retrieved row',async()=>{
  const f=fixture();
  f.add('safe',old);
  f.add('last-source',old,'T1','A','A4-other');
  f.add('last-zone',old,'T1','B');
  f.add('last-terminal',old,'T2','A');
  f.add('latest-retrieved',old,'T1','A','A4','10:00:00','2026-12-26T11:00:00+09:00');
  f.add('newer',today);
  await f.run();
  const r=await f.run(options(tomorrow,true));
  assert.equal(r.status,'PARTIAL_RETAINED');
  assert.equal(r.moved,1);
  assert.deepEqual(f.ids(),['last-source','last-terminal','last-zone','latest-retrieved','newer']);
  assert.equal((await receiptRows(f.archive,'congestion/'+old,'congestion'))?.length,5);
});

test('corrections before a move or between verification and delete remain intact in primary',async()=>{
  for(const timing of ['before','race']) {
    const f=fixture();
    f.add('old',old);f.add('new',today);
    await f.run();
    const update=()=>f.source.exec("UPDATE airport_congestion SET wait_time_raw='현장 정정' WHERE id='old'");
    if(timing==='before')update();
    else {
      const batch=f.primary.batch.bind(f.primary);
      f.primary.batch=statements=>{ update();return batch(statements); };
    }
    const r=await f.run(options(tomorrow,true));
    assert.equal(r.moved,0);
    assert.equal(r.status,timing==='before'?'CORRECTION_REVIEW':'PARTIAL_RETAINED');
    assert.deepEqual(f.ids(),['new','old']);
    assert.equal(f.rows()[1].wait_time_raw,'현장 정정');
    assert.equal((await receiptRows(f.archive,'congestion/'+old,'congestion'))?.[0].wait_time_raw,'운영 전');
  }
});

test('a lost delete response cannot replay that partition, even the next UTC day',async()=>{
  const f=fixture();
  f.add('old',old);f.add('new',today);
  await f.run();
  let attempts=0;
  f.primary.batch=async()=>{attempts++;throw Error('unconfirmed');};
  await assert.rejects(f.run(options(tomorrow,true)),/unconfirmed/);
  for(const day of [tomorrow,'2026-12-28'])assert.equal((await f.run(options(day,true))).status,'NO_BACKLOG');
  assert.equal(attempts,1);
  assert.deepEqual(f.ids(),['new','old']);
});

test('a retained checkpoint does not block another day or allow a second move in the same UTC slot', async()=>{
  const f=fixture();
  f.add('held',old,'T2','rare');f.add('safe',old);f.add('next',next);f.add('hot',today);
  await f.run();
  assert.equal((await f.run(options(tomorrow,true))).status,'PARTIAL_RETAINED');
  assert.equal((await f.run(options(tomorrow,true))).status,'ALREADY_CLAIMED');
  assert.deepEqual(f.ids(),['held','hot','next']);
  assert.equal((await f.run(options('2026-12-28',true))).status,'MOVED');
  assert.deepEqual(f.ids(),['held','hot']);
});

test('the full 2,000-row boundary spans batches without skipping adjacent IDs or coalescing identical values',async()=>{
  const f=fixture();
  for(let i=0;i<2000;i++){
    const at=new Date(i*1000).toISOString().slice(11,19);
    f.add('old'+i,old,'T1','A','A4',at);
  }
  f.add('hot',today);
  const original=f.rows().filter(r=>r.id!=='hot').map(r=>({...r}));
  await f.run();
  assert.equal((await f.run(options(tomorrow,true))).moved,2000);
  assert.deepEqual(f.ids(),['hot']);
  assert.deepEqual(await receiptRows(f.archive,'congestion/'+old,'congestion'),original);
  assert.equal(f.primary.usageSnapshot().rowsWritten,2000*4);
});

test('rolling hot boundary, source and account reserves, fresh usage and bookmark are all enforced',async()=>{
  assert.equal(hasLegacyReserve(usage),true);
  const bad=[null,{...usage,rowsRead:2_800_001},{...usage,rowsWritten:7_501},{...usage,rowsRead:-1},{...usage,rowsWritten:NaN}];
  for (const u of bad) assert.equal(hasLegacyReserve(u),false);
  const f=fixture();
  f.add('boundary',shiftKstDay(today,-56));f.add('new',today);
  assert.equal((await f.run()).status,'NO_BACKLOG');
  f.add('old',old);
  assert.equal((await f.run({...options(today,true),usage:{...usage,rowsWritten:7_501}})).status,'DEFERRED_BUDGET');
  assert.equal(f.archive.usageSnapshot().rowsWritten,0);
  await f.run();
  for(const checkpoint of [{usage:null,bookmark:'ok'},{usage,bookmark:''},{usage:{...usage,rowsRead:2_800_001},bookmark:'ok'}]){
    assert.equal((await f.run({...options(tomorrow,true),checkpoint:async()=>checkpoint})).status,'DEFERRED_RESERVE');
  }
  assert.equal(f.primary.usageSnapshot().rowsWritten,0);
  assert.deepEqual(f.ids(),['boundary','new','old']);
});

test('schema drift, corrupt archive and shifted billing day all stop before any source mutation',async()=>{
  for (const fault of ['schema','archive','day']) {
    const f=fixture();
    f.add('old',old);f.add('new',today);await f.run();
    if(fault==='schema')f.source.exec('CREATE TRIGGER unexpected AFTER DELETE ON airport_congestion BEGIN SELECT 1; END;');
    if(fault==='archive')f.store.exec("UPDATE airport_history_v1 SET sha='bad'");
    const opt=options(tomorrow,true);
    if(fault==='day')opt.now=()=>today+'T23:59:59Z';
    await assert.rejects(f.run(opt),/UNVERIFIED|BAD_DIGEST/);
    assert.deepEqual(f.ids(),['new','old']);
  }
});

test('2,001 same-day rows are never silently truncated into a partial archive',async()=>{
  const f=fixture();
  for(let i=0;i<2001;i++)f.add('old'+i,old,'T1','zone'+i);
  assert.equal((await f.run()).status,'DEFERRED_OVERSIZE');
  assert.equal(f.ids().length,2001);
  assert.equal(f.archive.usageSnapshot().rowsWritten,0);
});
