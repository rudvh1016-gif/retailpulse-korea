import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {SqliteD1} from './helpers/operational-sqlite.mjs';
import {collectDutyFreeExim, readEximCsv} from '../scripts/duty-free-reference.ts';
import {
  claimDutyFreeEximAttempt, readDutyFreeEximSnapshot, saveDutyFreeEximSuccess,
  unavailableDutyFreeEximSnapshot,
} from '../lib/duty-free-exim-store.ts';
import {dutyFreeCoverage, dutyFreeDatedPresentation, dutyFreeSources} from '../lib/duty-free-exchange.ts';

const migration=readFileSync(new URL('../drizzle/0039_duty_free_exim.sql',import.meta.url),'utf8');
function database(t) {
  const db=new SqliteD1(':memory:',false);
  t.after(()=>db.raw.close());
  db.raw.exec(migration);
  return db;
}
const midnight=Date.parse('2026-12-31T15:00:00Z');
const csv=(day,rate='1334.809')=>[
  '환율정보','기준일 : '+day,
  '통화,국명,전신환(송금)받으실때,전신환(송금)보내실때,매매기준율,장부가격,서울외국환중개 매매기준율,서울외국환중개 장부가격',
  rate===null?'해당일('+day+')의 환율정보가 존재하지 않습니다.':'USD,미국 달러,0,0,1399,1399,'+rate+',1334',
].join('\n');
const at=ms=>()=>new Date(ms);
const load=(db,ms,read)=>collectDutyFreeExim(db,{now:at(ms),read}).then(([row])=>row);
const writes=db=>db.raw.prepare('SELECT total_changes() AS n').get().n;

test('only the first invocation per KST sale day writes, even with overlapping jobs',async t=>{
  const db=database(t);
  const empty=await readDutyFreeEximSnapshot(db,new Date(midnight));
  assert.equal(empty.sources[0].lastAttemptStatus,'NEVER');
  assert.equal(empty.sources[0].observation,null);
  assert.equal(unavailableDutyFreeEximSnapshot(new Date(midnight)).sources[0].errorCode,'STORAGE_UNAVAILABLE');
  let calls=0;
  const read=async day=>{
    calls++;
    assert.equal(day,'2026-12-31');
    const concurrent=await load(db,midnight+1000,async()=>{calls++;return '';});
    assert.equal(concurrent.status,'SKIPPED_NOT_DUE');
    return csv(day);
  };
  const result=await load(db,midnight,read);
  assert.equal(result.status,'SUCCESS');
  assert.equal(result.changedRows,1);
  const after=writes(db);
  assert.equal(after,3);
  for(const ms of [midnight+900_000,midnight+3_600_000,midnight+86_399_999]){
    const retry=await load(db,ms,read);
    assert.equal(retry.status,'SKIPPED_NOT_DUE');
    assert.equal(retry.providerRequests,0);
  }
  assert.equal(calls,1);
  assert.equal(writes(db),after);
  const snapshot=await readDutyFreeEximSnapshot(db,new Date(midnight));
  assert.deepEqual(snapshot.sources[0].observation,{
    vendor:'koreaexim',serviceDateKst:'2027-01-01',publicationDateKst:'2026-12-31',
    currency:'USD',krwPerUnit:1334.8,verifiedAt:new Date(midnight).toISOString(),
    sourceUrl:dutyFreeSources.koreaexim,scope:'DUTY_FREE_REFERENCE',verified:true,dateEvidence:'PREVIOUS_PUBLICATION',
  });
  assert.equal(dutyFreeCoverage(snapshot,midnight)[0].state,'CURRENT');
  assert.equal(snapshot.sources[0].nextAttemptAt,new Date(midnight+86_400_000).toISOString());
  assert.ok(db.calls.every(sql=>!sql.includes('duty_free_exchange_')));
});

test('holiday lookback keeps the actual publication and verification days on both sides of midnight',async t=>{
  const db=database(t);
  const read=async d=>csv(d,d==='2026-12-31'?'1334.8':null);
  await load(db,midnight+86_399_999,read);
  const next=midnight+86_400_000;
  const stale=await readDutyFreeEximSnapshot(db,new Date(next));
  assert.equal(dutyFreeCoverage(stale,next)[0].state,'LAST_GOOD');
  assert.equal(stale.sources[0].observation.serviceDateKst,'2027-01-01');
  const result=await load(db,next,read);
  assert.equal(result.providerRequests,2);
  assert.equal(result.changedRows,1);
  const snapshot=await readDutyFreeEximSnapshot(db,new Date(next));
  assert.equal(snapshot.sources[0].observation.serviceDateKst,'2027-01-02');
  assert.deepEqual(dutyFreeDatedPresentation(snapshot,next).map(r=>[r.serviceDateKst,r.publicationDateKst,r.current]),[
    ['2027-01-01','2026-12-31',false],['2027-01-02','2026-12-31',true],
  ]);
  assert.equal((await readDutyFreeEximSnapshot(db,new Date(next+2*86_400_000))).sources[0].observation,null);
});

test('a response crossing midnight cannot be relabeled or delay the new day',async t=>{
  const db=database(t);
  let ms=midnight-1000;
  const [first]=await collectDutyFreeExim(db,{now:()=>new Date(ms),read:async d=>{ms=midnight;return csv(d);}});
  assert.equal(first.errorCode,'EXIM_DATE_ROLLOVER');
  assert.equal(db.raw.prepare('SELECT count(*) n FROM duty_free_exim_daily').get().n,0);
  assert.equal((await load(db,midnight,async d=>csv(d))).status,'SUCCESS');
});

test('network errors retain yesterday with sanitized diagnostics and a durable retry budget',async t=>{
  const db=database(t);
  await load(db,midnight-1000,async d=>csv(d));
  let count=0;
  const broken=async()=>{count++;throw Error('private provider details');};
  const failed=await load(db,midnight,broken);
  assert.equal(failed.status,'ERROR');
  assert.equal(failed.providerRequests,1);
  const stale=await readDutyFreeEximSnapshot(db,new Date(midnight));
  assert.doesNotMatch(JSON.stringify([failed,stale]),/private provider details/);
  assert.equal(stale.sources[0].observation.verifiedAt,new Date(midnight-1000).toISOString());
  assert.equal(stale.sources[0].nextAttemptAt,new Date(midnight+900_000).toISOString());
  assert.equal((await load(db,midnight+899_999,broken)).providerRequests,0);
  assert.equal((await load(db,midnight+900_000,broken)).status,'ERROR');
  assert.equal((await load(db,midnight+3_600_000,broken)).status,'ERROR');
  assert.equal((await load(db,midnight+7_199_999,broken)).providerRequests,0);
  assert.equal(count,3);
  assert.equal((await load(db,midnight+7_200_000,async d=>csv(d))).status,'SUCCESS');
});

test('malformed and blocked responses stop the search, throttle and Retry-After survive a restart',async t=>{
  for(const [status,retry,delay] of [[403,null,86400],[406,null,86400],[429,'1',3600],[503,'7200',7200],[200,null,86400]]){
    const db=database(t);
    const read=d=>readEximCsv(d,async()=>new Response('unexpected HTML',{status,headers:retry?{'Retry-After':retry}:{}}));
    const result=await load(db,midnight,read);
    assert.equal(result.providerRequests,1);
    assert.equal(result.status,[429,503].includes(status)?'ERROR':'BLOCKED');
    const snapshot=await readDutyFreeEximSnapshot(db,new Date(midnight));
    assert.equal(snapshot.sources[0].nextAttemptAt,new Date(midnight+delay*1000).toISOString());
    assert.equal((await load(db,midnight+delay*1000-1,read)).providerRequests,0);
    assert.equal(snapshot.sources[0].observation,null);
  }
});

test('an expired lease cannot overwrite its replacement or turn missing storage into a bank request',async t=>{
  const db=database(t);
  assert.equal(await claimDutyFreeEximAttempt(db,new Date(midnight),'first'),true);
  assert.equal(await claimDutyFreeEximAttempt(db,new Date(midnight+180_000),'early'),false);
  const now=new Date(midnight+900_000);
  assert.equal(await claimDutyFreeEximAttempt(db,now,'owner'),true);
  const ref={day:'2027-01-01',publication:'2026-12-31',calculated:1334.8};
  assert.equal(await saveDutyFreeEximSuccess(db,ref,now,'first'),false);
  assert.equal(await saveDutyFreeEximSuccess(db,ref,now,'owner'),true);
  db.raw.exec(migration);
  assert.equal(db.raw.prepare('SELECT count(*) n FROM duty_free_exim_daily').get().n,1);
  const absent=new SqliteD1(':memory:',false);
  t.after(()=>absent.raw.close());
  let calls=0;
  const failed=await load(absent,midnight,async()=>{calls++;return '';});
  assert.equal(failed.status,'ERROR');
  assert.equal(calls,0);
  await assert.rejects(readDutyFreeEximSnapshot(absent,now));
});

test('storage rejects misdated evidence, malformed dates and nonpositive values',t=>{
  const db=database(t);
  const insert=db.raw.prepare('INSERT INTO duty_free_exim_daily VALUES (?,?,?,?)');
  const verified=new Date(midnight).toISOString();
  for(const [day,published,value] of [['2027-01-02','2026-12-31',1334],['2027-01-01','2027-01-01',1334],
    ['2027-01-01','2026-12-21',1334],['2027-01-01','2026-12-32',1334],['2027-01-01','2026-12-31',0]]){
    assert.throws(()=>insert.run(day,published,value,verified));
  }
});
