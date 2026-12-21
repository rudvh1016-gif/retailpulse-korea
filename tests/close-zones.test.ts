import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { dailyFlightProfile } from '../lib/airport-day-profile';
import { closeClock, monthNotes, reportFor, zoneNotes } from '../lib/airport-close';
import { readBrief, readForecast, readMonthZones, monthZoneSQL, baseZoneSQL } from '../lib/airport-close-read';
import { dailyZones, tracking } from '../lib/close-zones';
import { shiftKstDay } from '../lib/kst';

const day='2026-12-31';
const keys=closeClock('2027-01-01T03:00:00+09:00').keys;
function seed(){
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE airport_daily_composition(day TEXT PRIMARY KEY,payload TEXT);CREATE TABLE airport_passenger_forecast(terminal,target_date,target_start_at,target_end_at,expected_passengers,direction,is_aggregate)');
 const insert=db.prepare('INSERT INTO airport_daily_composition VALUES (?,?)');
 for(let i=-60;i<=0;i++){
  const date=shiftKstDay(day,i);
  const row=(id:string,gate:string,airportCode:string,terminal='T2')=>({
   scheduledAt:date+'T09:30:00+09:00',physicalFlightId:id,status:'departed',airportCode,gate,terminal,
   operatingFlight:date<'2026-12-17'?'OZ123':'KE123',retrievedAt:date+'T10:45:00+09:00'
  });
  const rows=[row('east','274',i?'NRT':'PEK'),row('west','225',i?'PEK':'NRT'),
   row('centre','250','BKK'),row('t1','25','NRT','T1'),row('con','107','NRT','CONCOURSE')];
  if(!i)rows.push(row('extra','250','BKK'));
  const profile=dailyFlightProfile(rows,date,true);
  insert.run(date,JSON.stringify({profile}));
 }
 const client={prepare(sql:string){return {bind(...keys:string[]){return {async all(){return {success:true,results:db.prepare(sql).all(...keys)}}}}}}} as unknown as D1Database;
 return {client,db};
}
test('each side compares its own destinations, shared centre once per side; codes alone do not create growth',async()=>{
 const {client,db}=seed();
 const brief=await readBrief(client,keys);
 const notes=zoneNotes(brief,'T2');
 assert.match(notes[0],/중국 \+1편/);
 assert.match(notes[0],/일본 △ 1편/);
 assert.match(notes[1],/일본 \+1편/);
 assert.match(notes[1],/중국 △ 1편/);
 assert.match(notes[2],/두 구역의 증감 방향이 다른 목적지/);
 assert.match(notes[3],/공통 중앙만 \+1편/);
 assert.equal(brief.days[0].flights?.T1?.zones?.routes.JP[0],1);
 const pre=await readBrief(client,['2026-12-17','2026-12-16','2026-12-10']);
 assert.match(zoneNotes(pre,'T2').join(' '),/통합 항공편 · 전일 대비\n동편·중앙 변동 없음/);
 assert.deepEqual(dailyZones(undefined,brief.days[0].flights?.T2?.zones),['구역별 목적지 증감 확인 중']);
 assert.ok(tracking('2027-12-16')&&!tracking('2027-12-17'));
 db.close();
});
test('January close compares full calendar months, daily means, cohort and four matching weekdays; partial months withheld',async()=>{
 const {client,db}=seed();
 const forecast=await readForecast(client,keys);
 assert.ok(forecast.month);
 assert.equal(forecast.month.days,31);
 assert.equal(forecast.month.baseDays,30);
 assert.match(forecast.baseline!,/4주 같은 요일/);
 const text=reportFor(await readBrief(client,keys),'T2',forecast).flat().map(x=>x.text).join('');
 assert.match(text,/12월 마감/);
 assert.match(text,/통합 전후 하루 평균/);
 assert.match(text,/60편 → 63편/);
 assert.match(text,/하루 평균 \+1편 미만/);
 assert.equal(monthNotes('2026-12-30','T1',forecast).length,0);
 assert.match(JSON.stringify(db.prepare('EXPLAIN QUERY PLAN '+monthZoneSQL).all('2026-11-01',day)),/SEARCH .*INDEX/);
 assert.match(JSON.stringify(db.prepare('EXPLAIN QUERY PLAN '+baseZoneSQL).all(...keys,day,day)),/SEARCH .*INDEX/);
 db.exec("DELETE FROM airport_daily_composition WHERE day='2026-11-01'");
 assert.equal(await readMonthZones(client,day),undefined);
 db.close();
});
