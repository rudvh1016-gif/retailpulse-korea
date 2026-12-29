import test from 'node:test';
import assert from 'node:assert/strict';
import {officialCalendarResponse} from '../app/api/airport/calendar/route';
import {periodCalendar} from '../lib/airport-period/calendar.mjs';
import {preparationEvents,preparationEventsOn} from '../lib/preparation-calendar';
import {OFFICIAL_DAYS} from '../lib/holiday-calendar';
test('2027 rest periods and makeup days match the annual notice across the calendar and briefing',async()=>{
 const asOf='2026-12-29';
 const value=await (await officialCalendarResponse(null,new Date(asOf+'T01:00:00Z'))).json();
 const year=periodCalendar(value,'CN','2027-02-05','2027-02-14',asOf);
 assert.equal(year.holidayDays,9);
 assert.deepEqual(year.workdays,['2027-02-14']);
 const preparation=preparationEvents(asOf,value.events,value.calendarReplacementScopes);
 for(const day of OFFICIAL_DAYS.filter(d=>d.country==='CN'&&d.start.startsWith('2027-'))){
  const result=periodCalendar(value,'CN',day.start,day.end,asOf);
  if(day.kind==='WORKING_DAY'){assert.deepEqual(result.workdays,[day.start]);assert.equal(result.holidayDays,0);}
  else {
   assert.deepEqual(result.events.map((e:{start:string;end:string})=>[e.start,e.end]),[[day.start,day.end]]);
   assert.equal(preparationEventsOn(preparation,day.end).filter(e=>e.country==='CN'&&e.kind==='public_holiday').length,1);
  }
 }
 assert.equal(periodCalendar(value,'CN','2028-01-01','2028-01-01',asOf).status,'unknown');
});
test('shared preparation API exposes reviewed rest intervals, workdays and explicit annual coverage',async()=>{
 const reply=await officialCalendarResponse(null,new Date('2026-10-28T00:00:00Z'));
 const value=await reply.json();
 const cn=periodCalendar(value,'CN','2026-09-24','2026-09-30','2026-10-28');
 assert.equal(cn.holidayDays,3);assert.equal(cn.events[0].dateKind,'announced_rest_interval');
 assert.deepEqual(periodCalendar(value,'CN','2026-09-20','2026-09-20','2026-10-28').workdays,['2026-09-20']);
 assert.equal(periodCalendar(value,'CN','2027-09-20','2027-09-20','2026-10-28').status,'unknown');
 assert.equal(periodCalendar(value,'JP','2026-09-28','2026-09-28','2026-10-28').status,'unknown');
 assert.equal(periodCalendar(value,'KR','2026-09-24','2026-09-30','2026-10-28').holidayDays,3);
 const preparation=preparationEvents('2026-10-28',value.events,value.calendarReplacementScopes);
 const rest=preparationEventsOn(preparation,'2026-09-25').find(e=>e.country==='CN')!;
 assert.equal(rest.scope,'전국 조정 휴무 구간');assert.match(rest.description_ko,/모든 날짜가 법정 공휴일이라는 뜻은 아닙니다/);
 assert.equal(rest.sourceURL,value.events.find((e:{country:string;start:string})=>e.country==='CN'&&e.start==='2026-09-25').sourceURL);
 assert.equal(preparationEventsOn(preparation,'2026-09-20').filter(e=>e.country==='CN').length,0);
 const nationalDay=preparationEventsOn(preparation,'2026-10-01').find(e=>e.country==='CN')!;
 assert.match(nationalDay.notes,/2026-09-20, 2026-10-10 \(휴일 아님\)/);
 assert.equal(preparationEventsOn(preparation,'2026-09-25').find(e=>e.country==='KR')!.scope,'전국 법정 공휴일');
 const fallback=preparationEventsOn(preparationEvents('2026-10-28'),'2026-09-25').find(e=>e.country==='CN')!;
 assert.equal(fallback.scope,'전국 휴일 일정');assert.match(fallback.description_ko,/구분은 확인 중/);
});
