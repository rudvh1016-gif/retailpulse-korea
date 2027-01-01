import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {readDutyFreeRecent,DUTY_FREE_RECENT_SQL} from '../lib/duty-free-recent-store.ts';
import {recentDutyFreeDates,validDutyFreeRecent} from '../lib/duty-free-recent.ts';
import {dutyFreeSources} from '../lib/duty-free-exchange.ts';
const now=new Date('2026-10-28T05:00:00Z');
function fixture(t){const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());for(const migration of ['0022_duty_free_exchange.sql','0024_duty_free_exchange_daily.sql','0039_duty_free_exim.sql'])sql.exec(readFileSync(new URL(`../drizzle/${migration}`,import.meta.url),'utf8'));const db={prepare(text){return {bind(...args){return {async all(){return {success:true,results:sql.prepare(text).all(...args)};}};}};}};const insert=(date,rate,vendor='shilla',url=dutyFreeSources.shilla,evidence='CURRENT_WIDGET',verifiedAt=`${date}T01:00:00Z`)=>sql.prepare(`INSERT INTO duty_free_exchange_daily VALUES (?,?,'USD',?, ?,?,'INTERNET_SHOP',?,'hash')`).run(vendor,date,rate,verifiedAt,url,evidence);return {sql,db,insert};}
test('recent window is seven exact KST dates across month/year/leap boundaries',()=>{
 assert.deepEqual(recentDutyFreeDates('2027-01-03'),['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']);assert.ok(recentDutyFreeDates('2028-03-01').includes('2028-02-29'));assert.equal(recentDutyFreeDates('2026-02-30'),null);
});
test('bounded existing-store read preserves precision, genuine gaps and source contract without writes',async t=>{
 const {db,sql,insert}=fixture(t);insert('2026-10-22',1400.25);insert('2026-10-28',1332.1);insert('2026-10-29',9999);insert('2026-10-21',8888);insert('2026-10-23',7777,'shinsegae');insert('2026-10-24',6666,'shilla','https://example.com');
 const before=sql.prepare('SELECT COUNT(*) n FROM duty_free_exchange_daily').get().n,result=await readDutyFreeRecent(db,now);assert.equal(validDutyFreeRecent(result),true);assert.equal(result.days.length,7);assert.equal(result.observedDays,2);assert.deepEqual(result.days.map(d=>d.krwPerUsd),[1400.25,null,null,null,null,null,1332.1]);assert.equal(result.fullDayApplicabilityVerified,false);assert.equal(sql.prepare('SELECT COUNT(*) n FROM duty_free_exchange_daily').get().n,before);
 const plan=sql.prepare(`EXPLAIN QUERY PLAN ${DUTY_FREE_RECENT_SQL}`).all(result.start,result.end,dutyFreeSources.shilla,result.start,result.end);assert.ok(plan.some(r=>/SEARCH duty_free_exchange_daily USING INDEX/.test(r.detail)));assert.ok(plan.some(r=>/SEARCH duty_free_exim_daily USING INDEX/.test(r.detail)));assert.ok(!plan.some(r=>/SCAN duty_free_(?:exchange|exim)_daily/.test(r.detail)));
});
test('empty storage remains seven nulls; failure is not empty data',async t=>{const {db}=fixture(t),result=await readDutyFreeRecent(db,now);assert.equal(result.observedDays,0);assert.equal(result.missingDates.length,7);assert.ok(result.days.every(d=>d.krwPerUsd===null));await assert.rejects(()=>readDutyFreeRecent({prepare(){return {bind(){return {all:async()=>({success:false})};}};}},now),/D1_READ_FAILED/);});
test('explicit next-day announcement keeps its true date and current-widget mismatch fails',async t=>{const {db,insert}=fixture(t);insert('2026-10-28',1333.45,'shilla',dutyFreeSources.shilla,'EXPLICIT_SOURCE_DATE','2026-10-27T13:00:00Z');assert.equal((await readDutyFreeRecent(db,now)).days[6].krwPerUsd,1333.45);});
test('invalid daily evidence fails instead of corrupting coverage',async t=>{const {db,insert}=fixture(t);insert('2026-10-28',1333.45,'shilla',dutyFreeSources.shilla,'CURRENT_WIDGET','2026-10-27T01:00:00Z');await assert.rejects(()=>readDutyFreeRecent(db,now),/INVALID_OBSERVATION/);});
test('DTO rejects reordered, forged, missing-metadata and zero observations without throwing',async t=>{const {db,insert}=fixture(t);insert('2026-10-28',1332.1);const good=await readDutyFreeRecent(db,now);for(const change of [d=>{d.days.reverse();},d=>{d.days[6].krwPerUsd=0;},d=>{d.currency='JPY';},d=>{d.sourceUrl='https://example.com';},d=>{d.days[0].verifiedAt=now.toISOString();},d=>{d.observedDays=7;},d=>{d.generatedAt='2026-10-27T01:00:00Z';},d=>{d.days[0]=null;},d=>{d.asOfDateKst='2026-99-99';}]){const bad=structuredClone(good);change(bad);assert.doesNotThrow(()=>validDutyFreeRecent(bad));assert.equal(validDutyFreeRecent(bad),false);}});
test('bank publication wins each overlapping service day, with provenance and no copied gaps',async t=>{
 const {db,sql,insert}=fixture(t),at=new Date('2027-01-02T03:00:00Z');
 insert('2026-12-31',1310.31);insert('2027-01-01',9999);
 const bank=sql.prepare('INSERT INTO duty_free_exim_daily(service_date_kst,publication_date_kst,krw_per_unit,first_verified_at) VALUES (?,?,?,?)');
 bank.run('2027-01-01','2026-12-31',1300.25,'2026-12-31T15:00:00Z');
 bank.run('2027-01-03','2026-12-31',1200.1,'2027-01-03T01:00:00Z');
 const data=await readDutyFreeRecent(db,at);
 assert.equal(validDutyFreeRecent(data),true);assert.equal(data.vendor,'mixed');assert.equal(data.scope,'MIXED');assert.equal(data.sourceUrl,null);
 assert.equal(data.observedDays,2);assert.deepEqual(data.days.map(d=>d.krwPerUsd),[null,null,null,null,1310.31,1300.25,null]);
 assert.equal(data.days[4].vendor,'shilla');assert.equal(data.days[4].dateEvidence,'CURRENT_WIDGET');
 assert.equal(data.days[5].vendor,'koreaexim');assert.equal(data.days[5].publicationDateKst,'2026-12-31');assert.equal(data.days[5].dateEvidence,'PREVIOUS_PUBLICATION');
 for(const change of [
  d=>{d.vendor='shilla';d.sourceUrl=dutyFreeSources.shilla;d.scope='INTERNET_SHOP';},
  d=>{d.sourceUrl=dutyFreeSources.koreaexim;},d=>{delete d.days[4].vendor;},d=>{d.days[6].vendor='koreaexim';},
  d=>{d.days[4].publicationDateKst='2026-12-30';},d=>{d.days[5].vendor='shilla';},d=>{d.days[5].dateEvidence='CURRENT_WIDGET';},
  d=>{delete d.days[5].publicationDateKst;},d=>{d.days[5].publicationDateKst='2027-01-01';},
  d=>{d.days[5].publicationDateKst='2026-12-21';},d=>{d.days[5].verifiedAt='2026-12-31T14:59:59Z';}
 ]){const bad=structuredClone(data);change(bad);assert.equal(validDutyFreeRecent(bad),false,String(change));}
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM duty_free_exchange_daily').get().n,2);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM duty_free_exim_daily').get().n,2);
});
test('bank-only week keeps service dates separate when the publication date repeats',async t=>{
 const {db,sql}=fixture(t);
 for(const day of ['01','02'])sql.prepare('INSERT INTO duty_free_exim_daily(service_date_kst,publication_date_kst,krw_per_unit,first_verified_at) VALUES (?,?,?,?)')
  .run('2027-01-'+day,'2026-12-31',1321.2,'2027-01-'+day+'T00:00:00Z');
 const data=await readDutyFreeRecent(db,new Date('2027-01-02T03:00:00Z'));
 assert.equal(validDutyFreeRecent(data),true);assert.equal(data.vendor,'koreaexim');assert.equal(data.scope,'DUTY_FREE_REFERENCE');
 assert.equal(data.sourceUrl,dutyFreeSources.koreaexim);assert.equal(data.observedDays,2);
 assert.deepEqual(data.days.slice(-2).map(row=>row.publicationDateKst),['2026-12-31','2026-12-31']);
 assert.equal(validDutyFreeRecent({...data,sourceUrl:dutyFreeSources.shilla}),false);
});
test('cached Shilla-only responses remain valid without row-level vendor fields',async t=>{
 const {db,insert}=fixture(t);insert('2026-10-28',1332.1);const data=await readDutyFreeRecent(db,now);
 for(const day of data.days){delete day.vendor;delete day.publicationDateKst;}
 assert.equal(data.vendor,'shilla');assert.equal(validDutyFreeRecent(data),true);
});
